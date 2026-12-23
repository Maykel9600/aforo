import { randomUUID } from 'node:crypto';
import {
  maintenanceSchema,
  type BookingView,
  type Page,
  type Problem,
  type SpaceView,
  type WaitlistEntryView,
} from '@aforo/contracts';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DATABASE_POOL } from '../src/tokens.js';
import { startHarness, type Harness } from './support/harness.js';

let h: Harness;
let venueId: string;
beforeAll(async () => {
  h = await startHarness();
  venueId = await h.addVenue();
});
afterAll(() => h.stop());

const signIn = async () => {
  const { id } = await h.addUser();
  return { id, token: (await h.addSession(id)).token };
};
const code = (response: { json: () => Problem }) => response.json().code;

it('60 peticiones HTTP simultáneas, recién arrancada la API: una reserva y 59 rechazos claros', async () => {
  const spaceId = await h.addSpace(venueId);
  const people = await Promise.all(Array.from({ length: 60 }, signIn));
  const body = { spaceId, attendees: 2, ...h.nextSlot() };
  // En un equipo saturado, esperar conexión más de 2 s da un 503 a propósito. Aquí se mide si la
  // respuesta es correcta, no si es rápida; un pool agotado por la propia API sigue fallando.
  h.app.get<pg.Pool>(DATABASE_POOL).options.connectionTimeoutMillis = 15_000;
  const responses = await Promise.all(
    people.map(({ token }) => h.call('POST', '/bookings', { token, body })),
  );
  const statuses = responses.map(({ statusCode }) => statusCode).sort();
  expect(statuses).toEqual([201, ...Array<number>(59).fill(409)]);
  const { rows } = await h.db.app.query(
    `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'mail.booking'`,
  );
  // Ningún rechazo deja un correo en cola.
  expect(rows).toEqual([{ n: 1 }]);
});

it('un conflicto propone alternativas con el formato del contrato', async () => {
  const spaceId = await h.addSpace(venueId);
  const body = { spaceId, attendees: 2, ...h.nextSlot() };
  await h.call('POST', '/bookings', { token: (await signIn()).token, body });
  const response = await h.call('POST', '/bookings', { token: (await signIn()).token, body });
  const problem = response.json<Problem>();
  expect(problem.code).toBe('slot_taken');
  expect(problem.alternatives?.length).toBeGreaterThan(0);
});

describe('clave de idempotencia', () => {
  it('es obligatoria y debe ser un UUID', async () => {
    const { token } = await signIn();
    const body = { spaceId: await h.addSpace(venueId), attendees: 1, ...h.nextSlot() };
    for (const key of ['', 'abc']) {
      const headers = { 'idempotency-key': key };
      const response = await h.call('POST', '/bookings', { token, body, headers });
      expect(response.statusCode).toBe(400);
      expect(response.json<Problem>().errors?.[0]?.path).toBe('Idempotency-Key');
    }
  });

  it('un reintento recibe la misma respuesta, señalada', async () => {
    const { token } = await signIn();
    const body = { spaceId: await h.addSpace(venueId), attendees: 1, ...h.nextSlot() };
    const headers = { 'idempotency-key': randomUUID() };
    const first = await h.call('POST', '/bookings', { token, body, headers });
    const retry = await h.call('POST', '/bookings', { token, body, headers });
    expect(first.headers['idempotency-replayed']).toBeUndefined();
    expect(retry.headers['idempotency-replayed']).toBe('true');
    expect(retry.statusCode).toBe(201);
    expect(retry.json()).toEqual(first.json());
  });
});

it.each([
  ['sin zona horaria', { startsAt: '2027-03-02T10:00:00' }],
  ['fecha imposible', { startsAt: '2027-02-30T10:00:00Z' }],
  ['cero asistentes', { attendees: 0 }],
  ['campo de más', { userId: randomUUID() }],
])('rechaza una reserva con %s', async (_name, change) => {
  const { token } = await signIn();
  const body = { spaceId: await h.addSpace(venueId), attendees: 1, ...h.nextSlot(), ...change };
  const response = await h.call('POST', '/bookings', { token, body });
  expect([response.statusCode, code(response)]).toEqual([400, 'validation_failed']);
});

it('la lista de espera completa: cancelar, recibir la oferta y aceptarla', async () => {
  const [holder, waiting] = [await signIn(), await signIn()];
  const times = { spaceId: await h.addSpace(venueId), attendees: 1, ...h.nextSlot() };
  const booked = await h.call('POST', '/bookings', { token: holder.token, body: times });
  await h.call('POST', '/waitlist', { token: waiting.token, body: { kind: 'space', ...times } });
  const { id } = booked.json<BookingView>();
  const cancelled = await h.call('POST', `/bookings/${id}/cancel`, { token: holder.token });
  expect(cancelled.json<BookingView>().status).toBe('cancelled');

  const entries = await h.call('GET', '/waitlist', { token: waiting.token });
  const [entry] = entries.json<WaitlistEntryView[]>();
  expect(entry?.status).toBe('offered');
  const accepted = await h.call('POST', `/waitlist/${entry?.id ?? ''}/accept`, {
    token: waiting.token,
  });
  expect(accepted.statusCode, accepted.body).toBe(201);
  const mine = await h.call('GET', '/bookings', { token: waiting.token });
  expect(mine.json<Page<BookingView>>().items.map((b) => b.id)).toEqual([
    accepted.json<BookingView>().id,
  ]);
});

it('gestionar una sede no exime de las reglas en las reservas propias', async () => {
  const manager = await signIn();
  await h.addManager(venueId, manager.id);
  const spaceId = await h.addSpace(venueId);
  const body = { spaceId, attendees: 1, ...h.nextSlot() };
  const { id } = (
    await h.call('POST', '/bookings', { token: manager.token, body })
  ).json<BookingView>();
  // Con 30 días de margen exigidos, cualquier cancelación es tardía.
  await h.db.app.query(
    `UPDATE bookings SET policy = '{"freeCancellationHours": 720}' WHERE id = $1`,
    [id],
  );
  const response = await h.call('POST', `/bookings/${id}/cancel`, { token: manager.token });
  expect(response.json<BookingView>().lateCancellation).toBe(true);
});

it('limita las reservas por cuenta y minuto', async () => {
  const { token } = await signIn();
  const body = { spaceId: randomUUID(), attendees: 1, ...h.nextSlot() };
  const statuses: number[] = [];
  for (let i = 0; i < 31; i++) {
    statuses.push((await h.call('POST', '/bookings', { token, body })).statusCode);
  }
  expect(statuses.slice(0, 30).every((status) => status === 404)).toBe(true);
  expect(statuses[30]).toBe(429);
});

describe('catálogo', () => {
  it('filtra por aforo y exige todo el equipamiento pedido', async () => {
    const venue = await h.addVenue();
    const [small, large] = [await h.addSpace(venue, 4), await h.addSpace(venue, 12)];
    await h.db.owner.query(
      `INSERT INTO equipment (code, name) VALUES ('proyector', 'Proyector'), ('pizarra', 'Pizarra')`,
    );
    await h.db.owner.query(
      `INSERT INTO space_equipment (space_id, equipment_id)
       SELECT $1::uuid, id FROM equipment UNION ALL
       SELECT $2::uuid, id FROM equipment WHERE code = 'pizarra'`,
      [large, small],
    );
    const find = async (query: string) => {
      const response = await h.call('GET', `/spaces?venueId=${venue}&${query}`);
      return response.json<Page<SpaceView>>().items.map(({ id }) => id);
    };
    expect(await find('minCapacity=5')).toEqual([large]);
    expect((await find('equipment=pizarra')).sort()).toEqual([small, large].sort());
    expect(await find('equipment=pizarra,proyector')).toEqual([large]);
    expect(await find('equipment=inexistente')).toEqual([]);
  });

  it.each(['from=2027-02-30', 'from=0001-01-01', 'from=2027-01-01&days=15', ''])(
    'rechaza la disponibilidad con «%s» sin llegar a la base de datos',
    async (query) => {
      const spaceId = await h.addSpace(venueId);
      const response = await h.call('GET', `/spaces/${spaceId}/availability?${query}`);
      expect(response.statusCode).toBe(400);
    },
  );

  it('la disponibilidad pública no incluye el motivo de un cierre', async () => {
    const manager = await signIn();
    await h.addManager(venueId, manager.id);
    const spaceId = await h.addSpace(venueId);
    const times = h.nextSlot();
    const created = await h.call('POST', `/spaces/${spaceId}/maintenance`, {
      token: manager.token,
      body: { note: 'motivo-privado', ...times },
    });
    expect(created.statusCode).toBe(201);
    expect(maintenanceSchema.parse(created.json())).toMatchObject({
      note: 'motivo-privado',
      ...times,
    });
    const from = times.startsAt.slice(0, 10);
    const response = await h.call('GET', `/spaces/${spaceId}/availability?from=${from}`);
    expect(response.json<{ days: { busy: unknown[] }[] }>().days[0]?.busy).toHaveLength(1);
    expect(response.body).not.toContain('motivo-privado');
  });
});

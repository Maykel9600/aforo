import { randomUUID } from 'node:crypto';
import { BookingEngine } from '@aforo/booking';
import {
  QUEUES,
  bookingMailOptions,
  createDatabase,
  hashToken,
  type AccountMailJob,
  type BookingMailJob,
} from '@aforo/db';
import { startTestDatabase, type TestDatabase } from '@aforo/db/testing';
import { createRegistry } from '@aforo/telemetry';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Message } from '../src/account-mail.js';
import { startWorker } from '../src/worker.js';

let db: TestDatabase;
let boss: Awaited<ReturnType<typeof startWorker>>;
const errors: unknown[] = [];
const outbox: Message[] = [];
let failNextMail = false;
const registry = createRegistry();

beforeAll(async () => {
  db = await startTestDatabase();
  boss = await startWorker({
    connectionString: db.appUrl,
    pool: db.app,
    log: pino({ level: 'silent' }),
    registry,
    publicOrigin: 'https://aforo.example',
    sendMail: (message) => {
      if (failNextMail) {
        failNextMail = false;
        return Promise.reject(new Error('SMTP caído'));
      }
      outbox.push(message);
      return Promise.resolve();
    },
  });
  boss.on('error', (error) => errors.push(error));
});
afterAll(async () => {
  await boss.stop({ graceful: false });
  await db.stop();
});

it('la purga encolada borra solo lo caducado, con el rol sin privilegios', async () => {
  await db.app.query(
    `WITH u AS (INSERT INTO users (email, display_name) VALUES ('a@example.test', 'A') RETURNING id)
     INSERT INTO idempotency_keys (user_id, key, request_hash, expires_at)
     SELECT u.id, uuidv7(), '\\x00', now() + d FROM u, (VALUES (interval '-1 hour'), (interval '1 hour')) v(d)`,
  );
  await boss.send(QUEUES.purgeExpired);
  await vi.waitFor(
    async () => {
      const { rows } = await db.app.query<{ alive: boolean }>(
        'SELECT expires_at > now() AS alive FROM idempotency_keys',
      );
      expect(rows).toEqual([{ alive: true }]);
    },
    { timeout: 15_000, interval: 250 },
  );
  expect(errors).toEqual([]);
});

it('deja programadas las tareas periódicas', async () => {
  const names = (await boss.getSchedules()).map(({ name }) => name).sort();
  expect(names).toEqual([QUEUES.settleOffers, QUEUES.purgeExpired].sort());
});

describe('correo de cuenta', () => {
  const addUser = (email: string, passwordHash: string | null) =>
    db.app.query('INSERT INTO users (email, display_name, password_hash) VALUES ($1, $2, $3)', [
      email,
      'http://malicioso.example',
      passwordHash,
    ]);
  const deliver = async (job: AccountMailJob) => {
    const id = await boss.send(QUEUES.accountMail, job);
    await vi.waitFor(
      async () => {
        const [state] = await boss.findJobs(QUEUES.accountMail, { id: id ?? '' });
        expect(state?.state).toBe('completed');
      },
      { timeout: 20_000, interval: 250 },
    );
    return outbox.filter((message) => message.to === job.email);
  };
  const hoursLeft = async (text: string) => {
    const token = /#token=([\w-]{43})\n/.exec(text)?.[1] ?? '';
    const { rows } = await db.app.query<{ hours: number }>(
      `SELECT round(extract(epoch FROM expires_at - now()) / 3600)::int AS hours
       FROM password_tokens WHERE token_hash = $1`,
      [hashToken(token)],
    );
    return rows[0]?.hours;
  };

  it('cuenta sin contraseña: enlace de activación de 24 horas, sin el nombre', async () => {
    await addUser('nueva@example.test', null);
    const [message] = await deliver({ email: 'nueva@example.test', reason: 'register' });
    expect(message?.subject).toContain('Activa');
    expect(message?.text).not.toContain('malicioso');
    expect(await hoursLeft(message?.text ?? '')).toBe(24);
  });

  it('registro con un correo ya activo: avisa sin enviar ningún enlace de contraseña', async () => {
    await addUser('activa@example.test', 'x');
    const [message] = await deliver({ email: 'activa@example.test', reason: 'register' });
    expect(message?.subject).toContain('Ya tienes');
    expect(message?.text).not.toContain('token');
  });

  it('recuperación: enlace de 1 hora', async () => {
    await addUser('olvido@example.test', 'x');
    const [message] = await deliver({ email: 'olvido@example.test', reason: 'password-link' });
    expect(await hoursLeft(message?.text ?? '')).toBe(1);
  });

  it('no escribe a direcciones sin cuenta', async () => {
    expect(await deliver({ email: 'nadie@example.test', reason: 'password-link' })).toEqual([]);
  });

  it('reintenta si el servidor de correo falla', async () => {
    await addUser('reintento@example.test', null);
    failNextMail = true;
    expect(await deliver({ email: 'reintento@example.test', reason: 'register' })).toHaveLength(1);
  });
});

describe('reservas y lista de espera', () => {
  const pending: BookingMailJob[] = [];
  let engine: BookingEngine;
  let spaceId: string;
  const people: Record<string, { userId: string; requestId: null }> = {};
  const caller = (name: string) => {
    const person = people[name];
    if (!person) throw new Error(name);
    return person;
  };
  const one = async (sql: string, values: unknown[] = []) => {
    const { rows } = await db.app.query<{ id: string }>(sql, values);
    return rows[0]?.id ?? '';
  };
  /** Mañana a las 10:00 UTC: la sede abre todo el día, así que la zona no importa. */
  const startsAt = new Date(Math.ceil(Date.now() / 86_400_000) * 86_400_000 + 34 * 3_600_000);
  const endsAt = new Date(startsAt.getTime() + 3_600_000);
  const mailTo = (name: string) =>
    outbox.filter(({ to }) => to === `${name}@example.test`).map(({ subject }) => subject);
  const flush = async () => {
    for (const job of pending.splice(0)) await boss.send(QUEUES.bookingMail, job);
  };
  const book = (name: string) =>
    engine.bookSpace(caller(name), { spaceId, startsAt, endsAt, attendees: 2 }, randomUUID());
  const wait = (name: string) =>
    engine.joinWaitlist(
      caller(name),
      { kind: 'space', spaceId, startsAt, endsAt, attendees: 2 },
      randomUUID(),
    );

  beforeAll(async () => {
    engine = new BookingEngine({
      db: createDatabase(db.app),
      now: () => new Date(),
      notify: (_tx, job) => {
        pending.push(job);
        return Promise.resolve();
      },
    });
    for (const name of ['titular', 'primera', 'segunda']) {
      const userId = await one(
        'INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id',
        [`${name}@example.test`, name],
      );
      people[name] = { userId, requestId: null };
    }
    const venueId = await one(
      `INSERT INTO venues (slug, name, city, address, timezone)
       VALUES ('canaria', 'Sede Canaria', 'Las Palmas', 'Calle 1', 'Atlantic/Canary') RETURNING id`,
    );
    await db.app.query(
      `INSERT INTO opening_hours (venue_id, weekday, opens_at, closes_at)
       SELECT $1, d, '00:00', '24:00' FROM generate_series(1, 7) d`,
      [venueId],
    );
    spaceId = await one(
      `INSERT INTO spaces (venue_id, slug, name, description, capacity, min_minutes, max_minutes, layout)
       VALUES ($1, 's', 'Sala Norte', '', 8, 30, 240,
               '{"version":1,"width":4,"depth":3,"height":3,"arrangements":[]}') RETURNING id`,
      [venueId],
    );
  });

  it('avisa de cada paso y, si la oferta vence, pasa a la siguiente persona', async () => {
    const { value } = await book('titular');
    await wait('primera');
    await wait('segunda');
    await flush();
    await vi.waitFor(
      () => {
        expect(mailTo('titular')).toEqual(['Reserva confirmada: Sala Norte']);
      },
      { timeout: 15_000, interval: 250 },
    );
    const text = outbox.find(({ to }) => to === 'titular@example.test')?.text ?? '';
    const local = new Intl.DateTimeFormat('es-ES', {
      timeZone: 'Atlantic/Canary',
      hour: '2-digit',
      minute: '2-digit',
    }).format(startsAt);
    expect(text).toContain(local);
    expect(text).toContain('Atlantic/Canary');

    await engine.cancelBooking(caller('titular'), value.id, { byVenue: false });
    await flush();
    await vi.waitFor(
      () => {
        expect(mailTo('titular')).toContain('Reserva cancelada: Sala Norte');
        expect(mailTo('primera')).toEqual(['Hay un hueco para ti: Sala Norte']);
      },
      { timeout: 15_000, interval: 250 },
    );
    expect(mailTo('segunda')).toEqual([]);

    // La oferta vence y esta vez es el propio worker quien la cierra, encola y avisa.
    await db.app.query(
      `UPDATE occupancies SET expires_at = now() - interval '1 second' WHERE kind = 'hold'`,
    );
    await db.app.query(
      `UPDATE waitlist_entries SET offer_expires_at = now() - interval '1 second' WHERE status = 'offered'`,
    );
    await boss.send(QUEUES.settleOffers);
    await vi.waitFor(
      () => {
        expect(mailTo('primera')).toContain('Tu oferta ha caducado: Sala Norte');
        expect(mailTo('segunda')).toEqual(['Hay un hueco para ti: Sala Norte']);
      },
      { timeout: 20_000, interval: 250 },
    );
    expect(errors).toEqual([]);
  });

  it('si la sede cancela un evento, avisa también a quien esperaba plaza', async () => {
    const from = new Date(startsAt.getTime() + 5 * 3_600_000);
    const event = await engine.createEvent(caller('titular'), spaceId, {
      title: 'Taller de prueba',
      description: '',
      capacity: 1,
      startsAt: from,
      endsAt: new Date(from.getTime() + 3_600_000),
    });
    await engine.bookEvent(caller('primera'), event.id, { seats: 1 }, randomUUID());
    await engine.joinWaitlist(
      caller('segunda'),
      { kind: 'event', eventId: event.id, seats: 1 },
      randomUUID(),
    );
    await engine.cancelEvent(caller('titular'), event.id);
    await flush();
    await vi.waitFor(
      () => {
        expect(mailTo('primera')).toContain('Reserva cancelada: Taller de prueba');
        expect(mailTo('segunda')).toContain('Evento cancelado: Taller de prueba');
      },
      { timeout: 15_000, interval: 250 },
    );
  });

  it('despacha una avalancha de correos sin pausas, y las ofertas antes que lo demás', async () => {
    const bookingId = await one(`SELECT id FROM bookings WHERE status = 'cancelled' LIMIT 1`);
    await boss.insert(
      QUEUES.bookingMail,
      Array.from({ length: 60 }, () => ({ data: { kind: 'booking-cancelled', bookingId } })),
    );
    await vi.waitFor(
      async () => {
        const left = await one(
          `SELECT count(*)::text AS id FROM pgboss.job WHERE name = 'mail.booking' AND state < 'completed'`,
        );
        expect(left).toBe('0');
      },
      { timeout: 10_000, interval: 100 },
    );
    expect(bookingMailOptions({ kind: 'waitlist-offered', entryId: '' }).priority).toBeGreaterThan(
      bookingMailOptions({ kind: 'booking-confirmed', bookingId: '' }).priority,
    );
  });

  it('no confirma una reserva que ya se canceló antes de enviar el aviso', async () => {
    const before = outbox.length;
    const bookingId = await one(
      `SELECT id FROM bookings WHERE status = 'cancelled' AND occupancy_id IS NOT NULL LIMIT 1`,
    );
    const id = await boss.send(QUEUES.bookingMail, { kind: 'booking-confirmed', bookingId });
    await vi.waitFor(
      async () => {
        const [job] = await boss.findJobs(QUEUES.bookingMail, { id: id ?? '' });
        expect(job?.state).toBe('completed');
      },
      { timeout: 15_000, interval: 250 },
    );
    expect(outbox).toHaveLength(before);
  });
});

it('mide las tareas y separa las que fallan', async () => {
  const text = await registry.metrics();
  const count = (queue: string, outcome: string) =>
    Number(
      new RegExp(
        `aforo_job_duration_seconds_count\\{queue="${queue}",outcome="${outcome}"\\} (\\d+)`,
      ).exec(text)?.[1],
    );
  expect(count(QUEUES.accountMail, 'ok')).toBeGreaterThan(0);
  expect(count(QUEUES.accountMail, 'error')).toBe(1);
  expect(text).toContain(`aforo_queue_jobs{queue="${QUEUES.bookingMail}",state="ready"}`);
  expect(text).toContain(`aforo_queue_oldest_job_seconds{queue="${QUEUES.bookingMail}"}`);
  expect(text).not.toContain('@example.test');
});

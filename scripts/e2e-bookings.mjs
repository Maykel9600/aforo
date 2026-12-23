// Reserva, competencia por una sala, lista de espera y avisos, a través del proxy.
// Necesita los datos de ejemplo y la SEED_PASSWORD con la que se crearon.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

if (existsSync('.env')) process.loadEnvFile('.env');
const base = process.env.BASE_URL ?? `http://localhost:${process.env.HTTP_PORT ?? 8080}`;
const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025';

const call = async (method, path, { body, cookie, key = randomUUID() } = {}) => {
  const response = await fetch(new URL(`/api${path}`, base), {
    method,
    headers: {
      origin: new URL(base).origin,
      'idempotency-key': key,
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    data: text ? JSON.parse(text) : null,
  };
};
const signIn = async (email) => {
  const { status, headers } = await call('POST', '/auth/login', {
    body: { email, password: process.env.SEED_PASSWORD },
  });
  assert.equal(status, 204, `${email} no puede entrar`);
  return headers.get('set-cookie').split(';', 1)[0];
};
const mailCount = async (to, subject) => {
  const query = encodeURIComponent(`to:${to} subject:"${subject}"`);
  const response = await fetch(`${mailpit}/api/v1/search?query=${query}`);
  return (await response.json()).messages_count;
};

/** Primer hueco de una hora, a partir de dentro de tres semanas. */
async function findSlot(space) {
  const from = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
  const { data } = await call('GET', `/spaces/${space.id}/availability?from=${from}&days=14`);
  const hour = 3_600_000;
  for (const { open, busy } of data.days) {
    for (const { startsAt, endsAt } of open) {
      for (let s = Date.parse(startsAt); s + hour <= Date.parse(endsAt); s += hour) {
        const blocked = s + hour + data.bufferMinutes * 60_000;
        if (!busy.some((b) => Date.parse(b.startsAt) < blocked && s < Date.parse(b.endsAt))) {
          return {
            startsAt: new Date(s).toISOString(),
            endsAt: new Date(s + hour).toISOString(),
          };
        }
      }
    }
  }
  throw new Error('No hay huecos');
}

const [first, second] = ['lucia.ferrer@example.test', 'admin@example.test'];
const [a, b] = [await signIn(first), await signIn(second)];
const { data: spaces } = await call('GET', '/spaces');
const space = spaces.items.find((s) => s.minMinutes <= 60 && s.maxMinutes >= 60);
const body = { spaceId: space.id, attendees: 1, ...(await findSlot(space)) };
const before = await mailCount(second, 'Hay un hueco');

const race = await Promise.all(
  Array.from({ length: 20 }, (_, i) => call('POST', '/bookings', { cookie: i % 2 ? a : b, body })),
);
const won = race.filter(({ status }) => status === 201);
assert.equal(won.length, 1);
assert.ok(race.every(({ status, data }) => status === 201 || data.code === 'slot_taken'));
console.log('ok     20 reservas simultáneas de la misma sala: una gana y 19 reciben slot_taken');

// Se deja la sala en manos de la primera cuenta, haya ganado quien haya ganado.
let booking = won[0].data;
if (race.indexOf(won[0]) % 2 === 0) {
  await call('POST', `/bookings/${booking.id}/cancel`, { cookie: b });
  booking = (await call('POST', '/bookings', { cookie: a, body })).data;
}
const key = randomUUID();
const entry = await call('POST', '/waitlist', { cookie: b, key, body: { kind: 'space', ...body } });
const retry = await call('POST', '/waitlist', { cookie: b, key, body: { kind: 'space', ...body } });
assert.equal(entry.status, 201);
assert.equal(retry.headers.get('idempotency-replayed'), 'true');
assert.equal(retry.data.id, entry.data.id);
console.log('ok     lista de espera, y un reintento no la duplica');

assert.equal((await call('GET', `/waitlist`, { cookie: a })).data.length, 0);
assert.equal((await call('POST', `/bookings/${booking.id}/cancel`, { cookie: a })).status, 200);
for (let i = 0; (await mailCount(second, 'Hay un hueco')) === before; i++) {
  assert.ok(i < 40, 'el aviso no ha llegado en 20 segundos');
  await sleep(500);
}
console.log('ok     al cancelar, la oferta llega por correo');

const accepted = await call('POST', `/waitlist/${entry.data.id}/accept`, { cookie: b });
assert.equal(accepted.status, 201);
const cancelled = await call('POST', `/bookings/${accepted.data.id}/cancel`, { cookie: b });
assert.equal(cancelled.data.lateCancellation, false);
console.log('ok     oferta aceptada, y reserva cancelada para no dejar rastro');

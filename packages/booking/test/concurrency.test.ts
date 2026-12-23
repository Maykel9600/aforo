import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { BookingError } from '../src/index.js';
import { NOW, slot, startEngine, type EngineHarness } from './support/engine.js';
import { findViolations } from './support/invariants.js';

let h: EngineHarness;
beforeAll(async () => {
  h = await startEngine();
});
beforeEach(() => {
  h.clock.now = NOW;
});
afterEach(async () => {
  await h.engine.settleExpiredOffers();
  expect(await findViolations(h.db.app, h.clock.now)).toEqual([]);
});
afterAll(() => h.stop());

/** Cuenta éxitos y rechazos por código. Un error que no sea de negocio hace fallar la prueba. */
async function tally(work: Promise<unknown>[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const result of await Promise.allSettled(work)) {
    let outcome = 'ok';
    if (result.status === 'rejected') {
      if (!(result.reason instanceof BookingError)) throw result.reason;
      outcome = result.reason.code;
    }
    counts[outcome] = (counts[outcome] ?? 0) + 1;
  }
  return counts;
}

it('100 personas quieren la misma sala a la vez: solo una la consigue', async () => {
  const [users, space] = [await h.addUsers(100), await h.addSpace()];
  expect(await tally(users.map((user) => h.book(user, space)))).toEqual({ ok: 1, slot_taken: 99 });
});

it('200 personas para 20 plazas: se venden exactamente 20', async () => {
  const [users, event] = [await h.addUsers(200), await h.addEvent(20)];
  expect(await tally(users.map((user) => h.seat(user, event)))).toEqual({ ok: 20, sold_out: 180 });
  expect(await h.seatsTaken(event)).toBe(20);
});

it('lo que ya está cogido se rechaza sin esperar a que se libere el bloqueo', async () => {
  const [space, event] = [await h.addSpace(), await h.addEvent(1)];
  await h.book(await h.addUser(), space);
  await h.seat(await h.addUser(), event);
  const [late, other] = await h.addUsers(2);
  const blocker = await h.db.app.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT 1 FROM spaces WHERE id = $1 FOR UPDATE', [space]);
    await blocker.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [event]);
    const started = performance.now();
    if (!late || !other) throw new Error('Faltan personas');
    expect(await tally([h.book(late, space), h.seat(other, event)])).toEqual({
      slot_taken: 1,
      sold_out: 1,
    });
    expect(performance.now() - started).toBeLessThan(1000);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
});

it('una persona lanza 30 reservas a la vez: no supera el máximo de 10', async () => {
  const user = await h.addUser();
  const spaces = await Promise.all(Array.from({ length: 30 }, () => h.addSpace()));
  expect(await tally(spaces.map((space) => h.book(user, space)))).toEqual({
    ok: 10,
    quota_exceeded: 20,
  });
});

it('20 envíos simultáneos con la misma clave crean una sola reserva', async () => {
  const [user, space, key] = [await h.addUser(), await h.addSpace(), randomUUID()];
  const results = await Promise.all(
    Array.from({ length: 20 }, () => h.book(user, space, undefined, key)),
  );
  expect(new Set(results.map(({ value }) => value.id)).size).toBe(1);
  expect(results.filter(({ replayed }) => !replayed)).toHaveLength(1);
});

it('cancelar 20 veces a la vez devuelve las plazas una sola vez', async () => {
  const [user, event] = [await h.addUser(), await h.addEvent(10)];
  await h.seat(await h.addUser(), event, 4);
  const { value } = await h.seat(user, event, 3);
  const cancel = () => h.engine.cancelBooking(user, value.id, { byVenue: false });
  await Promise.all(Array.from({ length: 20 }, cancel));
  expect(await h.seatsTaken(event)).toBe(4);
});

it('un hueco liberado va a la cola aunque 50 personas intenten colarse', async () => {
  const [holder, waiting, space] = [await h.addUser(), await h.addUser(), await h.addSpace()];
  const { value } = await h.book(holder, space);
  const entry = (await h.waitForSpace(waiting, space)).value;
  const intruders = await h.addUsers(50);
  const [, counts] = await Promise.all([
    h.engine.cancelBooking(holder, value.id, { byVenue: false }),
    tally(intruders.map((user) => h.book(user, space))),
  ]);
  expect(counts).toEqual({ slot_taken: 50 });
  await h.accept(waiting, entry.id);
});

it('aceptar, rechazar y caducar a la vez deja un único resultado', async () => {
  for (let i = 0; i < 10; i++) {
    const [holder, waiting, event] = [await h.addUser(), await h.addUser(), await h.addEvent(1)];
    const { value } = await h.seat(holder, event);
    const entry = (await h.waitForEvent(waiting, event)).value;
    await h.engine.cancelBooking(holder, value.id, { byVenue: false });
    h.advance(i % 2 === 0 ? 14 : 15);
    await tally([
      h.accept(waiting, entry.id),
      h.engine.leaveWaitlist(waiting, entry.id),
      h.engine.settleExpiredOffers(),
      h.accept(waiting, entry.id),
    ]);
    h.clock.now = NOW;
    expect(['accepted', 'cancelled', 'expired']).toContain(await h.entryStatus(entry.id));
  }
});

it('cancelar el evento mientras se vende no deja reservas vivas', async () => {
  const [users, event] = [await h.addUsers(60), await h.addEvent(20)];
  const sales = tally(users.map((user) => h.seat(user, event)));
  await h.engine.cancelEvent(h.manager, event);
  await sales;
  expect(await h.seatsTaken(event)).toBe(0);
});

/** Generador con semilla: un fallo se puede repetir con el mismo número. */
function randomFrom(seed: number) {
  let state = seed;
  return (max: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 8) % max;
  };
}

it.each([1, 2, 3])(
  '600 operaciones aleatorias, de 40 en 40, respetan los invariantes (semilla %i)',
  async (seed) => {
    const random = randomFrom(seed);
    const pick = <T>(list: readonly T[]): T => {
      const item = list[random(list.length)];
      if (item === undefined) throw new Error('Lista vacía');
      return item;
    };
    const users = await h.addUsers(15);
    const spaces = [await h.addSpace(15), await h.addSpace()];
    const events = [await h.addEvent(6), await h.addEvent(3), await h.addEvent(4)];
    const hours = ['10:00', '10:30', '11:00', '12:00'].map((from) => {
      const { startsAt } = slot(from, from);
      return { startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000) };
    });
    const mine = async (table: 'bookings' | 'waitlist_entries', userId: string) => {
      const { rows } = await h.db.app.query<{ id: string }>(
        `SELECT id FROM ${table} WHERE user_id = $1 AND status IN
           (${table === 'bookings' ? "'confirmed'" : "'waiting', 'offered'"}) ORDER BY id`,
        [userId],
      );
      return rows[0]?.id;
    };
    const totals: Record<string, number> = {};
    for (let batch = 0; batch < 15; batch++) {
      const work = Array.from({ length: 40 }, () => {
        const [user, space, event, times] = [pick(users), pick(spaces), pick(events), pick(hours)];
        const seats = 1 + random(3);
        switch (random(10)) {
          case 0:
          case 1:
            return h.book(user, space, times);
          case 2:
          case 3:
            return h.seat(user, event, seats);
          case 4:
            return h.waitForSpace(user, space, times);
          case 5:
            return h.waitForEvent(user, event, seats);
          case 6:
          case 7:
            return mine('bookings', user.userId).then((id) =>
              id === undefined ? undefined : h.engine.cancelBooking(user, id, { byVenue: false }),
            );
          case 8:
            return mine('waitlist_entries', user.userId).then((id) =>
              id === undefined ? undefined : h.accept(user, id),
            );
          default:
            return random(2) === 0
              ? h.engine.settleExpiredOffers()
              : mine('waitlist_entries', user.userId).then((id) =>
                  id === undefined ? undefined : h.engine.leaveWaitlist(user, id),
                );
        }
      });
      for (const [code, n] of Object.entries(await tally(work))) {
        totals[code] = (totals[code] ?? 0) + n;
      }
      expect(await findViolations(h.db.app)).toEqual([]);
      h.advance(random(12));
    }
    // Que la mezcla de verdad ejercite lo importante.
    const { rows } = await h.db.app.query<{ status: string }>(
      'SELECT DISTINCT status FROM waitlist_entries WHERE user_id = ANY($1)',
      [users.map(({ userId }) => userId)],
    );
    expect(rows.map(({ status }) => status)).toEqual(
      expect.arrayContaining(['accepted', 'expired', 'cancelled']),
    );
    expect(totals.ok).toBeGreaterThan(100);
  },
  60_000,
);

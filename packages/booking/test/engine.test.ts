import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, type Deps } from '../src/deps.js';
import { getAvailability, listEvents, listUserBookings } from '../src/index.js';
import { NOW, slot, startEngine, tuesday, type EngineHarness } from './support/engine.js';
import { findViolations } from './support/invariants.js';

let h: EngineHarness;
beforeAll(async () => {
  h = await startEngine();
});
beforeEach(() => {
  h.clock.now = NOW;
  h.mail.length = 0;
});
afterEach(async () => {
  expect(await findViolations(h.db.app)).toEqual([]);
});
afterAll(() => h.stop());

const failsWith = (code: string) => expect.objectContaining({ code }) as unknown;

describe('reservar una sala', () => {
  it('confirma, avisa y publica la hora límite de cancelación', async () => {
    const user = await h.addUser();
    const { value, replayed } = await h.book(user, await h.addSpace());
    expect(replayed).toBe(false);
    expect(value).toMatchObject({
      status: 'confirmed',
      event: null,
      startsAt: '2027-03-02T10:00:00.000Z',
      freeCancellationUntil: '2027-03-01T10:00:00.000Z',
    });
    expect(h.mail).toEqual([{ kind: 'booking-confirmed', bookingId: value.id }]);
  });

  it('si está ocupada, propone los huecos más cercanos contando la limpieza', async () => {
    const space = await h.addSpace(15);
    await h.book(await h.addUser(), space);
    await expect(h.book(await h.addUser(), space)).rejects.toMatchObject({
      code: 'slot_taken',
      details: {
        alternatives: [
          { startsAt: '2027-03-02T08:30:00.000Z', endsAt: '2027-03-02T09:30:00.000Z' },
          { startsAt: '2027-03-02T08:45:00.000Z', endsAt: '2027-03-02T09:45:00.000Z' },
          { startsAt: '2027-03-02T11:15:00.000Z', endsAt: '2027-03-02T12:15:00.000Z' },
        ],
      },
    });
  });

  it('las alternativas propuestas se pueden reservar', async () => {
    const space = await h.addSpace(15);
    await h.book(await h.addUser(), space);
    const error = await h.book(await h.addUser(), space).catch((e: unknown) => e);
    const { alternatives } = (error as { details: { alternatives: Record<string, string>[] } })
      .details;
    for (const { startsAt = '', endsAt = '' } of alternatives) {
      const user = await h.addUser();
      const times = { startsAt: new Date(startsAt), endsAt: new Date(endsAt) };
      const { value } = await h.book(user, space, times);
      await h.engine.cancelBooking(user, value.id, { byVenue: false });
    }
  });

  it('rechaza lo que incumple las reglas o no existe', async () => {
    const user = await h.addUser();
    const space = await h.addSpace();
    await expect(h.book(user, space, slot('05:00', '06:00'))).rejects.toEqual(
      failsWith('booking_rule'),
    );
    await expect(
      h.engine.bookSpace(
        user,
        { spaceId: space, attendees: 21, ...slot('10:00', '11:00') },
        randomUUID(),
      ),
    ).rejects.toEqual(failsWith('booking_rule'));
    await expect(h.book(user, randomUUID())).rejects.toEqual(failsWith('not_found'));
    await h.db.app.query('UPDATE spaces SET deleted_at = now() WHERE id = $1', [space]);
    await expect(h.book(user, space)).rejects.toEqual(failsWith('not_found'));
  });

  it('tres cancelaciones tardías reducen la antelación a 7 días', async () => {
    const user = await h.addUser();
    const farAway = {
      startsAt: new Date('2027-03-15T10:00:00Z'),
      endsAt: new Date('2027-03-15T11:00:00Z'),
    };
    const today = {
      startsAt: new Date('2027-03-01T15:00:00Z'),
      endsAt: new Date('2027-03-01T16:00:00Z'),
    };
    for (let i = 0; i < 3; i++) {
      const { value } = await h.book(user, await h.addSpace(), today);
      const cancelled = await h.engine.cancelBooking(user, value.id, { byVenue: false });
      expect(cancelled.lateCancellation).toBe(true);
    }
    await expect(h.book(user, await h.addSpace(), farAway)).rejects.toEqual(
      failsWith('booking_rule'),
    );
    await h.book(user, await h.addSpace());
    await h.book(await h.addUser(), await h.addSpace(), farAway);
  });
});

describe('idempotencia', () => {
  it('repetir la petición devuelve la misma reserva', async () => {
    const user = await h.addUser();
    const space = await h.addSpace();
    const key = randomUUID();
    const first = await h.book(user, space, undefined, key);
    const second = await h.book(user, space, undefined, key);
    expect(second).toEqual({ value: first.value, replayed: true });
    expect(h.mail).toHaveLength(1);
  });

  it('la misma clave con otros datos se rechaza; la de otra persona es independiente', async () => {
    const [user, space, key] = [await h.addUser(), await h.addSpace(), randomUUID()];
    await h.book(user, space, undefined, key);
    await expect(h.book(user, space, slot('12:00', '13:00'), key)).rejects.toEqual(
      failsWith('idempotency_key_reused'),
    );
    const other = await h.book(await h.addUser(), space, slot('12:00', '13:00'), key);
    expect(other.replayed).toBe(false);
  });

  it('un rechazo no consume la clave', async () => {
    const [holder, user, space, key] = [
      await h.addUser(),
      await h.addUser(),
      await h.addSpace(),
      randomUUID(),
    ];
    const taken = await h.book(holder, space);
    await expect(h.book(user, space, undefined, key)).rejects.toEqual(failsWith('slot_taken'));
    await h.engine.cancelBooking(holder, taken.value.id, { byVenue: false });
    expect((await h.book(user, space, undefined, key)).replayed).toBe(false);
  });

  it('pasadas 24 horas, la clave se puede volver a usar', async () => {
    const [user, space, key] = [await h.addUser(), await h.addSpace(), randomUUID()];
    await h.book(user, space, undefined, key);
    h.advance(24 * 60 + 1);
    const later = {
      startsAt: new Date('2027-03-04T10:00:00Z'),
      endsAt: new Date('2027-03-04T11:00:00Z'),
    };
    expect((await h.book(user, space, later, key)).replayed).toBe(false);
  });
});

describe('cancelar', () => {
  it('a tiempo no penaliza, libera la sala y es repetible', async () => {
    const [user, space] = [await h.addUser(), await h.addSpace()];
    const { value } = await h.book(user, space);
    const first = await h.engine.cancelBooking(user, value.id, { byVenue: false });
    expect(first).toMatchObject({ status: 'cancelled', lateCancellation: false });
    expect(await h.engine.cancelBooking(user, value.id, { byVenue: false })).toEqual(first);
    await h.book(await h.addUser(), space);
  });

  it('la sede puede cancelar tarde sin penalizar', async () => {
    const user = await h.addUser();
    const { value } = await h.book(user, await h.addSpace());
    h.clock.now = tuesday('09:00');
    const cancelled = await h.engine.cancelBooking(h.manager, value.id, { byVenue: true });
    expect(cancelled.lateCancellation).toBe(false);
  });

  it('no se puede una vez empezada', async () => {
    const user = await h.addUser();
    const { value } = await h.book(user, await h.addSpace());
    h.clock.now = tuesday('10:00');
    await expect(h.engine.cancelBooking(user, value.id, { byVenue: false })).rejects.toEqual(
      failsWith('not_cancellable'),
    );
  });
});

describe('lista de espera de una sala', () => {
  const crowded = async () => {
    const [holder, first, second, space] = [
      await h.addUser(),
      await h.addUser(),
      await h.addUser(),
      await h.addSpace(),
    ];
    const booking = (await h.book(holder, space)).value;
    const entries = [
      (await h.waitForSpace(first, space)).value,
      (await h.waitForSpace(second, space)).value,
    ] as const;
    return { holder, first, second, space, booking, entries };
  };

  it('al cancelar se ofrece a la primera persona, que acepta', async () => {
    const { holder, first, second, space, booking, entries } = await crowded();
    await h.engine.cancelBooking(holder, booking.id, { byVenue: false });
    expect(h.mail).toContainEqual({ kind: 'waitlist-offered', entryId: entries[0].id });
    // Nadie puede colarse: ni quien reserva directamente, ni quien va detrás en la cola.
    await expect(h.book(await h.addUser(), space)).rejects.toEqual(failsWith('slot_taken'));
    await expect(h.accept(second, entries[1].id)).rejects.toEqual(failsWith('offer_unavailable'));
    await expect(h.accept(second, entries[0].id)).rejects.toEqual(failsWith('not_found'));
    const { value } = await h.accept(first, entries[0].id);
    expect(value).toMatchObject({ status: 'confirmed', startsAt: booking.startsAt });
  });

  it('si la oferta caduca, pasa a la siguiente persona', async () => {
    const { holder, first, second, booking, entries } = await crowded();
    await h.engine.cancelBooking(holder, booking.id, { byVenue: false });
    h.advance(15);
    await expect(h.accept(first, entries[0].id)).rejects.toEqual(failsWith('offer_unavailable'));
    expect(await h.engine.settleExpiredOffers()).toEqual({ settled: 1 });
    expect(await h.entryStatus(entries[0].id)).toBe('expired');
    await h.accept(second, entries[1].id);
  });

  it('sin worker, una oferta vencida tampoco bloquea la sala', async () => {
    const [holder, waiting, space] = [await h.addUser(), await h.addUser(), await h.addSpace()];
    const { value } = await h.book(holder, space);
    await h.waitForSpace(waiting, space);
    await h.engine.cancelBooking(holder, value.id, { byVenue: false });
    h.advance(15);
    await h.book(await h.addUser(), space);
  });

  it('rechazar la oferta la pasa a la siguiente persona', async () => {
    const { holder, first, booking, entries } = await crowded();
    await h.engine.cancelBooking(holder, booking.id, { byVenue: false });
    await h.engine.leaveWaitlist(first, entries[0].id);
    expect(await h.entryStatus(entries[1].id)).toBe('offered');
  });

  it('no admite esperar por algo libre, ni dos veces por lo mismo', async () => {
    const { first, space } = await crowded();
    await expect(h.waitForSpace(first, space)).rejects.toEqual(failsWith('already_waiting'));
    await expect(h.waitForSpace(first, space, slot('12:00', '13:00'))).rejects.toEqual(
      failsWith('slot_available'),
    );
  });

  it('las esperas cuya franja ya empezó se cierran', async () => {
    const { entries } = await crowded();
    h.clock.now = tuesday('10:00');
    await h.engine.settleExpiredOffers();
    expect(await h.entryStatus(entries[0].id)).toBe('expired');
  });

  it('al liberar un cierre por mantenimiento también se ofrece', async () => {
    const [user, space] = [await h.addUser(), await h.addSpace()];
    const { id } = await h.engine.createMaintenance(h.manager, space, {
      note: 'Pintura',
      ...slot('10:00', '11:00'),
    });
    const entry = (await h.waitForSpace(user, space)).value;
    await h.engine.releaseMaintenance(h.manager, space, id);
    expect(await h.entryStatus(entry.id)).toBe('offered');
  });
});

describe('eventos', () => {
  it('vende hasta el aforo y no permite repetir', async () => {
    const [user, event] = [await h.addUser(), await h.addEvent(3)];
    await h.seat(user, event, 2);
    await expect(h.seat(user, event)).rejects.toEqual(failsWith('already_booked'));
    await expect(h.seat(await h.addUser(), event, 2)).rejects.toEqual(failsWith('sold_out'));
    await h.seat(await h.addUser(), event);
    expect(await h.seatsTaken(event)).toBe(3);
  });

  it('ofrece la plaza al primero cuya petición cabe y la reserva para él', async () => {
    const [holder, large, small, event] = [
      await h.addUser(),
      await h.addUser(),
      await h.addUser(),
      await h.addEvent(3),
    ];
    await h.seat(await h.addUser(), event, 2);
    const { value } = await h.seat(holder, event);
    const wantsTwo = (await h.waitForEvent(large, event, 2)).value;
    const wantsOne = (await h.waitForEvent(small, event)).value;
    await h.engine.cancelBooking(holder, value.id, { byVenue: false });
    expect(await h.entryStatus(wantsTwo.id)).toBe('waiting');
    await expect(h.seat(await h.addUser(), event)).rejects.toEqual(failsWith('sold_out'));
    await h.accept(small, wantsOne.id);
    expect(await h.seatsTaken(event)).toBe(3);
  });

  it('cancelar el evento cancela sus reservas, avisa y libera la sala', async () => {
    const [user, space] = [await h.addUser(), await h.addSpace()];
    const event = await h.addEvent(1, slot('10:00', '11:00'), space);
    const { value } = await h.seat(user, event);
    const entry = (await h.waitForEvent(await h.addUser(), event)).value;
    await h.engine.cancelEvent(h.manager, event);
    expect(h.mail).toContainEqual({ kind: 'booking-cancelled', bookingId: value.id });
    expect(h.mail).toContainEqual({ kind: 'waitlist-cancelled', entryId: entry.id });
    expect(await h.entryStatus(entry.id)).toBe('cancelled');
    await expect(h.seat(await h.addUser(), event)).rejects.toEqual(failsWith('booking_rule'));
    await h.book(await h.addUser(), space);
  });

  it('un evento no puede ocupar una sala reservada ni superar su aforo', async () => {
    const space = await h.addSpace();
    await h.book(await h.addUser(), space);
    await expect(h.addEvent(5, slot('10:30', '11:30'), space)).rejects.toEqual(
      failsWith('slot_taken'),
    );
    await expect(h.addEvent(21)).rejects.toEqual(failsWith('booking_rule'));
  });
});

describe('consultas', () => {
  it('pagina sin repetir ni saltar, también con horas iguales', async () => {
    const user = await h.addUser();
    const created: string[] = [];
    for (const from of ['10:00', '10:00', '10:00', '12:00', '14:00']) {
      const times = slot(from, `${String(Number(from.slice(0, 2)) + 1)}:00`);
      created.push((await h.book(user, await h.addSpace(), times)).value.id);
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listUserBookings(h.database, user.userId, 'upcoming', NOW, {
        cursor,
        limit: 2,
      });
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(5);
    expect([...seen].sort()).toEqual(created.sort());
  });

  it('un cursor manipulado se rechaza', async () => {
    await expect(listEvents(h.database, NOW, { cursor: 'x', limit: 5 })).rejects.toEqual(
      failsWith('validation_failed'),
    );
  });

  it('la disponibilidad sigue el cambio de hora y no revela quién ocupa', async () => {
    const space = await h.addSpace(15);
    await h.book(await h.addUser(), space);
    const view = await getAvailability(h.database, space, '2027-03-02', 1);
    expect(view.days).toEqual([
      {
        date: '2027-03-02',
        open: [{ startsAt: '2027-03-02T07:00:00.000Z', endsAt: '2027-03-02T20:00:00.000Z' }],
        busy: [{ startsAt: '2027-03-02T10:00:00.000Z', endsAt: '2027-03-02T11:15:00.000Z' }],
      },
    ]);
    const change = await getAvailability(h.database, space, '2027-03-27', 2);
    expect(change.days.map(({ open }) => open[0]?.startsAt)).toEqual([
      '2027-03-27T07:00:00.000Z',
      '2027-03-28T06:00:00.000Z',
    ]);
  });
});

describe('inTransaction', () => {
  const failing = (code: string, times: number) => {
    let calls = 0;
    const transaction = () =>
      ++calls <= times
        ? Promise.reject(new Error('envuelto', { cause: Object.assign(new Error(), { code }) }))
        : Promise.resolve('ok');
    return { deps: { db: { transaction } } as unknown as Deps, calls: () => calls };
  };
  it('repite tras un interbloqueo, con un máximo de tres intentos', async () => {
    const twice = failing('40P01', 2);
    expect(await inTransaction(twice.deps, () => Promise.resolve('ok'))).toBe('ok');
    const always = failing('40P01', 9);
    await expect(inTransaction(always.deps, () => Promise.resolve())).rejects.toThrow('envuelto');
    expect(always.calls()).toBe(3);
  });
  it('no repite otros errores', async () => {
    const overlap = failing('23P01', 1);
    await expect(inTransaction(overlap.deps, () => Promise.resolve())).rejects.toThrow();
    expect(overlap.calls()).toBe(1);
  });
});

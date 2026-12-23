import type {
  BookEventInput,
  BookSpaceInput,
  BookingView,
  CreateEventInput,
  CreateMaintenanceInput,
  EventView,
  JoinWaitlistInput,
  MaintenanceView,
  WaitlistEntryView,
} from '@aforo/contracts';
import { recordAudit, schema, type Transaction } from '@aforo/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { suggestAlternatives } from './availability.js';
import { inTransaction, type Caller, type Deps } from './deps.js';
import { MAX_WAITLIST_ENTRIES, freeCancellationUntil, type Range } from './domain/policy.js';
import { findBasicProblem } from './domain/slot-rules.js';
import { BookingError, postgresError, slotError } from './errors.js';
import { isPlainlySoldOut, isPlainlyTaken } from './early-rejection.js';
import { onceOnly, type Idempotent } from './idempotency.js';
import { lockEvent, lockSpace, lockUser, type LockedEvent } from './locks.js';
import { closeStaleEntries, findExpiredOffers, settleEvent, settleSpace } from './offers.js';
import { toRange } from './ranges.js';
import { assertNotInvolved, assertSlotAllowed, assertWithinQuota, isFree } from './rules.js';
import { getBooking, getEvent, getWaitlistEntry } from './views.js';

const { bookings, events, occupancies, waitlistEntries } = schema;

/** La gestión puede planificar con más antelación que el público. */
const SCHEDULE_ADVANCE_DAYS = 365;

const isOverlap = (error: unknown) => postgresError(error)?.constraint === 'occupancies_no_overlap';

export class BookingEngine {
  constructor(private readonly deps: Deps) {}

  bookSpace(caller: Caller, input: BookSpaceInput, key: string): Promise<Idempotent<BookingView>> {
    const { spaceId, attendees, ...range } = input;
    const { userId } = caller;
    return this.#withAlternatives(spaceId, range, async () => {
      const { db, now } = this.deps;
      if (await isPlainlyTaken(db, { userId, key, spaceId, range, now: now() })) {
        throw new BookingError('slot_taken');
      }
      return onceOnly(this.deps, caller, key, { operation: 'book-space', input }, async (tx) => {
        const now = this.deps.now();
        await lockUser(tx, caller.userId);
        const space = await lockSpace(tx, spaceId);
        await assertWithinQuota(tx, caller.userId, now);
        await assertSlotAllowed(tx, caller.userId, space, range, attendees, now);
        // Antes que esta petición van quienes ya esperaban un hueco que acaba de quedar libre.
        await settleSpace(this.deps, tx, space);
        const occupancyId = await this.#occupy(tx, space, range, 'booking');
        return this.#confirm(tx, caller, {
          occupancyId,
          ...range,
          seats: attendees,
          policy: { freeCancellationHours: space.freeCancellationHours },
        });
      });
    });
  }

  async bookEvent(
    caller: Caller,
    eventId: string,
    { seats }: BookEventInput,
    key: string,
  ): Promise<Idempotent<BookingView>> {
    const { db, now } = this.deps;
    const { userId } = caller;
    if (await isPlainlySoldOut(db, { userId, key, eventId, seats, now: now() })) {
      throw new BookingError('sold_out');
    }
    const request = { operation: 'book-event', input: { eventId, seats } };
    return onceOnly(this.deps, caller, key, request, async (tx) => {
      await lockUser(tx, caller.userId);
      const event = await lockEvent(tx, eventId);
      this.#assertOpen(event);
      await assertWithinQuota(tx, caller.userId, this.deps.now());
      await assertNotInvolved(tx, caller.userId, eventId);
      await settleEvent(this.deps, tx, event);
      const reserved = await tx
        .update(events)
        .set({ seatsTaken: sql`${events.seatsTaken} + ${seats}` })
        .where(
          and(eq(events.id, eventId), sql`${events.seatsTaken} + ${seats} <= ${events.capacity}`),
        )
        .returning({ id: events.id });
      if (reserved.length === 0) throw new BookingError('sold_out');
      return this.#confirm(tx, caller, {
        eventId,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        seats,
        policy: { freeCancellationHours: event.freeCancellationHours },
      });
    });
  }

  /** Cancelar dos veces devuelve lo mismo. `byVenue`: la sede cancela y no penaliza. */
  cancelBooking(
    caller: Caller,
    bookingId: string,
    { byVenue }: { byVenue: boolean },
  ): Promise<BookingView> {
    return inTransaction(this.deps, async (tx) => {
      const [target] = await tx
        .select({
          eventId: bookings.eventId,
          occupancyId: bookings.occupancyId,
          spaceId: occupancies.spaceId,
        })
        .from(bookings)
        .leftJoin(occupancies, eq(occupancies.id, bookings.occupancyId))
        .where(eq(bookings.id, bookingId));
      if (!target) throw new BookingError('not_found');
      const event = target.eventId === null ? null : await lockEvent(tx, target.eventId);
      const space = target.spaceId === null ? null : await lockSpace(tx, target.spaceId, true);

      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .for('update');
      if (!booking) throw new BookingError('not_found');
      if (booking.status === 'confirmed') {
        const now = this.deps.now();
        if (booking.startsAt <= now) throw new BookingError('not_cancellable');
        const late =
          !byVenue &&
          now > freeCancellationUntil(booking.startsAt, booking.policy.freeCancellationHours);
        await tx
          .update(bookings)
          .set({ status: 'cancelled', cancelledAt: now, lateCancellation: late })
          .where(eq(bookings.id, bookingId));
        if (event) {
          await tx
            .update(events)
            .set({ seatsTaken: sql`${events.seatsTaken} - ${booking.seats}` })
            .where(eq(events.id, event.id));
          await settleEvent(this.deps, tx, event);
        }
        if (space && booking.occupancyId !== null) {
          await this.#release(tx, booking.occupancyId);
          await settleSpace(this.deps, tx, space);
        }
        await this.#audit(tx, caller, 'booking.cancelled', 'booking', bookingId, { late, byVenue });
        await this.deps.notify(tx, { kind: 'booking-cancelled', bookingId });
      }
      return (await getBooking(tx, bookingId)).view;
    });
  }

  joinWaitlist(
    caller: Caller,
    input: JoinWaitlistInput,
    key: string,
  ): Promise<Idempotent<WaitlistEntryView>> {
    return onceOnly(this.deps, caller, key, { operation: 'join-waitlist', input }, async (tx) => {
      const now = this.deps.now();
      await lockUser(tx, caller.userId);
      const active = await tx.$count(
        waitlistEntries,
        and(
          eq(waitlistEntries.userId, caller.userId),
          inArray(waitlistEntries.status, ['waiting', 'offered']),
        ),
      );
      if (active >= MAX_WAITLIST_ENTRIES) throw new BookingError('quota_exceeded');

      let target: { eventId: string } | { spaceId: string; wanted: string };
      let seats: number;
      if (input.kind === 'event') {
        const event = await lockEvent(tx, input.eventId);
        this.#assertOpen(event);
        await assertNotInvolved(tx, caller.userId, event.id);
        if (input.seats > event.capacity) {
          throw new BookingError('booking_rule', {
            errors: [{ path: 'seats', message: 'El evento no tiene tantas plazas' }],
          });
        }
        const taken = await settleEvent(this.deps, tx, event);
        if (taken + input.seats <= event.capacity) throw new BookingError('slot_available');
        target = { eventId: event.id };
        seats = input.seats;
      } else {
        const space = await lockSpace(tx, input.spaceId);
        const range = { startsAt: input.startsAt, endsAt: input.endsAt };
        await assertSlotAllowed(tx, caller.userId, space, range, input.attendees, now);
        await settleSpace(this.deps, tx, space);
        if (await isFree(tx, space, range)) throw new BookingError('slot_available');
        target = { spaceId: space.id, wanted: toRange(range) };
        seats = input.attendees;
      }
      const [entry] = await tx
        .insert(waitlistEntries)
        // La hora real, no la de inicio de la transacción: el orden de la cola es el de llegada.
        .values({ userId: caller.userId, ...target, seats, createdAt: sql`clock_timestamp()` })
        .onConflictDoNothing()
        .returning({ id: waitlistEntries.id });
      if (!entry) throw new BookingError('already_waiting');
      await this.#audit(tx, caller, 'waitlist.joined', 'waitlist', entry.id);
      return (await getWaitlistEntry(tx, entry.id)).view;
    });
  }

  acceptOffer(caller: Caller, entryId: string, key: string): Promise<Idempotent<BookingView>> {
    const request = { operation: 'accept-offer', input: { entryId } };
    return onceOnly(this.deps, caller, key, request, async (tx) => {
      const now = this.deps.now();
      await lockUser(tx, caller.userId);
      const { entry, event, space } = await this.#lockEntry(tx, caller, entryId);
      if (entry.status !== 'offered' || !entry.offerExpiresAt || entry.offerExpiresAt <= now) {
        throw new BookingError('offer_unavailable');
      }
      await assertWithinQuota(tx, caller.userId, now);
      await tx
        .update(waitlistEntries)
        .set({ status: 'accepted' })
        .where(eq(waitlistEntries.id, entryId));
      await this.#audit(tx, caller, 'waitlist.accepted', 'waitlist', entryId);
      const { view } = await getWaitlistEntry(tx, entryId);
      const common = {
        startsAt: new Date(view.startsAt),
        endsAt: new Date(view.endsAt),
        seats: entry.seats,
      };
      if (event) {
        // Las plazas ya estaban contadas desde que se hizo la oferta.
        return this.#confirm(tx, caller, {
          ...common,
          eventId: event.id,
          policy: { freeCancellationHours: event.freeCancellationHours },
        });
      }
      if (!space || entry.offeredOccupancyId === null) throw new BookingError('offer_unavailable');
      await tx
        .update(occupancies)
        .set({ kind: 'booking', expiresAt: null })
        .where(eq(occupancies.id, entry.offeredOccupancyId));
      return this.#confirm(tx, caller, {
        ...common,
        occupancyId: entry.offeredOccupancyId,
        policy: { freeCancellationHours: space.freeCancellationHours },
      });
    });
  }

  /** Abandonar la cola o rechazar una oferta, que pasa a la siguiente persona. */
  leaveWaitlist(caller: Caller, entryId: string): Promise<void> {
    return inTransaction(this.deps, async (tx) => {
      const { entry, event, space } = await this.#lockEntry(tx, caller, entryId);
      if (entry.status === 'cancelled') return;
      if (entry.status !== 'waiting' && entry.status !== 'offered') {
        throw new BookingError('not_cancellable');
      }
      await tx
        .update(waitlistEntries)
        .set({ status: 'cancelled' })
        .where(eq(waitlistEntries.id, entryId));
      await this.#audit(tx, caller, 'waitlist.left', 'waitlist', entryId);
      if (entry.status === 'waiting') return;
      if (event) {
        await tx
          .update(events)
          .set({ seatsTaken: sql`${events.seatsTaken} - ${entry.seats}` })
          .where(eq(events.id, event.id));
        await settleEvent(this.deps, tx, event);
      }
      if (space && entry.offeredOccupancyId !== null) {
        await this.#release(tx, entry.offeredOccupancyId);
        await settleSpace(this.deps, tx, space);
      }
    });
  }

  createEvent(caller: Caller, spaceId: string, input: CreateEventInput): Promise<EventView> {
    const { startsAt, endsAt, ...details } = input;
    const range = { startsAt, endsAt };
    return this.#withAlternatives(spaceId, range, () =>
      inTransaction(this.deps, async (tx) => {
        const space = await lockSpace(tx, spaceId);
        this.#assertSchedulable(range);
        if (input.capacity > space.capacity) {
          throw new BookingError('booking_rule', {
            errors: [{ path: 'capacity', message: `El aforo es de ${space.capacity} personas` }],
          });
        }
        await settleSpace(this.deps, tx, space);
        const occupancyId = await this.#occupy(tx, space, range, 'event');
        const [event] = await tx
          .insert(events)
          .values({
            ...details,
            occupancyId,
            freeCancellationHours: space.freeCancellationHours,
          })
          .returning({ id: events.id });
        if (!event) throw new Error('El evento no se insertó');
        await this.#audit(tx, caller, 'event.created', 'event', event.id);
        return getEvent(tx, event.id);
      }),
    );
  }

  /** Cancela el evento con todas sus reservas y esperas, y libera la sala. */
  cancelEvent(caller: Caller, eventId: string): Promise<EventView> {
    return inTransaction(this.deps, async (tx) => {
      const event = await lockEvent(tx, eventId);
      if (event.status === 'scheduled') {
        const now = this.deps.now();
        if (event.startsAt <= now) throw new BookingError('not_cancellable');
        const space = await lockSpace(tx, event.spaceId, true);
        await tx
          .update(events)
          .set({ status: 'cancelled', seatsTaken: 0 })
          .where(eq(events.id, eventId));
        const cancelled = await tx
          .update(bookings)
          .set({ status: 'cancelled', cancelledAt: now })
          .where(and(eq(bookings.eventId, eventId), eq(bookings.status, 'confirmed')))
          .returning({ id: bookings.id });
        const waiting = await tx
          .update(waitlistEntries)
          .set({ status: 'cancelled' })
          .where(
            and(
              eq(waitlistEntries.eventId, eventId),
              inArray(waitlistEntries.status, ['waiting', 'offered']),
            ),
          )
          .returning({ id: waitlistEntries.id });
        await this.#release(tx, event.occupancyId);
        await settleSpace(this.deps, tx, space);
        await this.#audit(tx, caller, 'event.cancelled', 'event', eventId, {
          bookings: cancelled.length,
          waiting: waiting.length,
        });
        for (const { id } of cancelled) {
          await this.deps.notify(tx, { kind: 'booking-cancelled', bookingId: id });
        }
        for (const { id } of waiting) {
          await this.deps.notify(tx, { kind: 'waitlist-cancelled', entryId: id });
        }
      }
      return getEvent(tx, eventId);
    });
  }

  createMaintenance(
    caller: Caller,
    spaceId: string,
    { note, ...range }: CreateMaintenanceInput,
  ): Promise<MaintenanceView> {
    return this.#withAlternatives(spaceId, range, () =>
      inTransaction(this.deps, async (tx) => {
        const space = await lockSpace(tx, spaceId);
        this.#assertSchedulable(range);
        await settleSpace(this.deps, tx, space);
        const id = await this.#occupy(tx, space, range, 'maintenance', note);
        await this.#audit(tx, caller, 'maintenance.created', 'space', spaceId, {
          occupancyId: id,
        });
        return {
          id,
          startsAt: new Date(range.startsAt).toISOString(),
          endsAt: new Date(range.endsAt).toISOString(),
          note,
        };
      }),
    );
  }

  releaseMaintenance(caller: Caller, spaceId: string, occupancyId: string): Promise<void> {
    return inTransaction(this.deps, async (tx) => {
      const space = await lockSpace(tx, spaceId, true);
      const isThisOne = and(
        eq(occupancies.id, occupancyId),
        eq(occupancies.spaceId, spaceId),
        eq(occupancies.kind, 'maintenance'),
        eq(occupancies.status, 'active'),
      );
      if ((await tx.$count(occupancies, isThisOne)) === 0) throw new BookingError('not_found');
      await this.#release(tx, occupancyId);
      await settleSpace(this.deps, tx, space);
      await this.#audit(tx, caller, 'maintenance.released', 'space', spaceId, { occupancyId });
    });
  }

  /** Barrido periódico. Cada sala y evento va en su propia transacción. */
  async settleExpiredOffers(): Promise<{ settled: number }> {
    await closeStaleEntries(this.deps);
    const { spaceIds, eventIds } = await findExpiredOffers(this.deps);
    for (const id of eventIds) {
      await inTransaction(this.deps, async (tx) => {
        await settleEvent(this.deps, tx, await lockEvent(tx, id));
      });
    }
    for (const id of spaceIds) {
      await inTransaction(this.deps, async (tx) => {
        await settleSpace(this.deps, tx, await lockSpace(tx, id, true));
      });
    }
    return { settled: spaceIds.length + eventIds.length };
  }

  /** Traduce el rechazo de la base de datos. Las propuestas se buscan ya fuera de la transacción. */
  async #withAlternatives<T>(spaceId: string, range: Range, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const rejectedEarly = error instanceof BookingError && error.code === 'slot_taken';
      if (!rejectedEarly && !isOverlap(error)) throw error;
      const { db, now } = this.deps;
      const alternatives = await suggestAlternatives(db, spaceId, range, now());
      throw new BookingError('slot_taken', { alternatives });
    }
  }

  async #lockEntry(tx: Transaction, caller: Caller, entryId: string) {
    const isMine = and(eq(waitlistEntries.id, entryId), eq(waitlistEntries.userId, caller.userId));
    const [found] = await tx.select().from(waitlistEntries).where(isMine);
    if (!found) throw new BookingError('not_found');
    const event = found.eventId === null ? null : await lockEvent(tx, found.eventId);
    const space = found.spaceId === null ? null : await lockSpace(tx, found.spaceId, true);
    // Se vuelve a leer ya con el bloqueo: pudo caducar o aceptarse mientras se esperaba.
    const [entry] = await tx.select().from(waitlistEntries).where(isMine).for('update');
    if (!entry) throw new BookingError('not_found');
    return { entry, event, space };
  }

  async #occupy(
    tx: Transaction,
    space: { id: string; bufferMinutes: number },
    range: Range,
    kind: 'booking' | 'event' | 'maintenance',
    note?: string,
  ): Promise<string> {
    const [occupancy] = await tx
      .insert(occupancies)
      .values({
        spaceId: space.id,
        kind,
        during: toRange(range),
        bufferMinutes: space.bufferMinutes,
        note: note ?? null,
      })
      .returning({ id: occupancies.id });
    if (!occupancy) throw new Error('La ocupación no se insertó');
    return occupancy.id;
  }

  async #release(tx: Transaction, occupancyId: string): Promise<void> {
    await tx
      .update(occupancies)
      .set({ status: 'released', releasedAt: this.deps.now() })
      .where(eq(occupancies.id, occupancyId));
  }

  async #confirm(
    tx: Transaction,
    caller: Caller,
    values: Omit<typeof bookings.$inferInsert, 'userId'>,
  ): Promise<BookingView> {
    const [booking] = await tx
      .insert(bookings)
      .values({ ...values, userId: caller.userId })
      .returning({ id: bookings.id });
    if (!booking) throw new Error('La reserva no se insertó');
    await this.#audit(tx, caller, 'booking.created', 'booking', booking.id);
    await this.deps.notify(tx, { kind: 'booking-confirmed', bookingId: booking.id });
    return (await getBooking(tx, booking.id)).view;
  }

  #assertOpen(event: LockedEvent): void {
    if (event.status !== 'scheduled' || event.startsAt <= this.deps.now()) {
      throw new BookingError('booking_rule', {
        errors: [{ path: 'eventId', message: 'El evento ya no admite reservas' }],
      });
    }
  }

  #assertSchedulable(range: Range): void {
    const problem = findBasicProblem(range, this.deps.now(), SCHEDULE_ADVANCE_DAYS);
    if (problem) throw slotError(problem);
  }

  #audit(
    tx: Transaction,
    { userId, requestId }: Caller,
    action: Parameters<typeof recordAudit>[2]['action'],
    entity: Parameters<typeof recordAudit>[2]['entity'],
    entityId: string,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    return recordAudit(tx, { requestId }, { actorId: userId, action, entity, entityId, metadata });
  }
}

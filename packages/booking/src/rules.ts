import { schema, type Transaction } from '@aforo/db';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import {
  DAY_MS,
  LATE_CANCELLATIONS_WINDOW_DAYS,
  MAX_ACTIVE_BOOKINGS,
  maxAdvanceDays,
  type Range,
} from './domain/policy.js';
import { findSlotProblem } from './domain/slot-rules.js';
import { BookingError, slotError } from './errors.js';
import type { LockedSpace } from './locks.js';

const { bookings, openingHours, waitlistEntries } = schema;

const minutesOf = (time: string): number => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

/** Requiere el bloqueo del usuario: sin él, dos peticiones a la vez contarían lo mismo. */
export async function assertWithinQuota(tx: Transaction, userId: string, now: Date): Promise<void> {
  const active = await tx.$count(
    bookings,
    and(eq(bookings.userId, userId), eq(bookings.status, 'confirmed'), gt(bookings.endsAt, now)),
  );
  if (active >= MAX_ACTIVE_BOOKINGS) throw new BookingError('quota_exceeded');
}

export async function assertSlotAllowed(
  tx: Transaction,
  userId: string,
  space: LockedSpace,
  range: Range,
  attendees: number,
  now: Date,
): Promise<void> {
  if (attendees > space.capacity) {
    throw new BookingError('booking_rule', {
      errors: [{ path: 'attendees', message: `El aforo es de ${space.capacity} personas` }],
    });
  }
  const since = new Date(now.getTime() - LATE_CANCELLATIONS_WINDOW_DAYS * DAY_MS);
  const late = await tx.$count(
    bookings,
    and(
      eq(bookings.userId, userId),
      eq(bookings.lateCancellation, true),
      gt(bookings.cancelledAt, since),
    ),
  );
  const hours = await tx.select().from(openingHours).where(eq(openingHours.venueId, space.venueId));
  const problem = findSlotProblem(range, {
    now,
    advanceDays: maxAdvanceDays(late),
    minMinutes: space.minMinutes,
    maxMinutes: space.maxMinutes,
    timezone: space.timezone,
    openingHours: hours.map(({ weekday, opensAt, closesAt }) => ({
      weekday,
      opens: minutesOf(opensAt),
      closes: minutesOf(closesAt),
    })),
  });
  if (problem) throw slotError(problem);
}

export async function assertNotInvolved(
  tx: Transaction,
  userId: string,
  eventId: string,
): Promise<void> {
  const booked = await tx.$count(
    bookings,
    and(
      eq(bookings.userId, userId),
      eq(bookings.eventId, eventId),
      eq(bookings.status, 'confirmed'),
    ),
  );
  if (booked > 0) throw new BookingError('already_booked');
  const waiting = await tx.$count(
    waitlistEntries,
    and(
      eq(waitlistEntries.userId, userId),
      eq(waitlistEntries.eventId, eventId),
      inArray(waitlistEntries.status, ['waiting', 'offered']),
    ),
  );
  if (waiting > 0) throw new BookingError('already_waiting');
}

/** ¿Está libre la sala, contando el margen de limpieza posterior? */
export async function isFree(
  tx: Transaction,
  space: LockedSpace,
  { startsAt, endsAt }: Range,
): Promise<boolean> {
  const { rows } = await tx.execute<{ busy: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM occupancies
      WHERE space_id = ${space.id} AND status = 'active'
        AND blocked && tstzrange(${startsAt.toISOString()}::timestamptz,
          ${endsAt.toISOString()}::timestamptz + make_interval(mins => ${space.bufferMinutes}::int))
    ) AS busy`);
  return rows[0]?.busy === false;
}

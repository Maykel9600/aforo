export const SLOT_STEP_MINUTES = 15;
export const MAX_ADVANCE_DAYS = 90;
export const MAX_ACTIVE_BOOKINGS = 10;
export const MAX_WAITLIST_ENTRIES = 5;
export const OFFER_MINUTES = 15;

const LATE_CANCELLATIONS_LIMIT = 3;
export const LATE_CANCELLATIONS_WINDOW_DAYS = 30;
const RESTRICTED_ADVANCE_DAYS = 7;

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export interface Range {
  startsAt: Date;
  endsAt: Date;
}

/** Quien cancela tarde a menudo solo puede reservar con poca antelación. */
export const maxAdvanceDays = (recentLateCancellations: number): number =>
  recentLateCancellations >= LATE_CANCELLATIONS_LIMIT ? RESTRICTED_ADVANCE_DAYS : MAX_ADVANCE_DAYS;

export const freeCancellationUntil = (startsAt: Date, freeCancellationHours: number): Date =>
  new Date(startsAt.getTime() - freeCancellationHours * HOUR_MS);

/** La oferta nunca dura más allá del inicio de lo que se ofrece. */
export const offerExpiry = (now: Date, startsAt: Date): Date =>
  new Date(Math.min(now.getTime() + OFFER_MINUTES * MINUTE_MS, startsAt.getTime()));

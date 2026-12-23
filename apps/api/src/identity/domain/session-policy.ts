const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const SESSION_ABSOLUTE_MS = 30 * DAY;
export const SESSION_IDLE_MS = 7 * DAY;
/** `last_seen_at` se actualiza como mucho con esta frecuencia, para no escribir en cada petición. */
const TOUCH_EVERY_MS = 5 * MINUTE;

export interface SessionTimes {
  expiresAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
}

export function isSessionValid(session: SessionTimes, now: Date): boolean {
  return (
    session.revokedAt === null &&
    session.expiresAt > now &&
    now.getTime() - session.lastSeenAt.getTime() < SESSION_IDLE_MS
  );
}

export const shouldTouch = (session: SessionTimes, now: Date): boolean =>
  now.getTime() - session.lastSeenAt.getTime() >= TOUCH_EVERY_MS;

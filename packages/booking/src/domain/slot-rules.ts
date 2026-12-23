import { toLocalTime } from './local-time.js';
import { DAY_MS, MINUTE_MS, SLOT_STEP_MINUTES, type Range } from './policy.js';

export interface OpeningHours {
  weekday: number;
  /** Minutos desde las 00:00 locales; `closes` puede ser 1440. */
  opens: number;
  closes: number;
}

export type SlotProblem =
  'not_aligned' | 'in_past' | 'too_far' | 'too_short' | 'too_long' | 'outside_hours';

/** Reglas que cumple cualquier ocupación, también las que crea la gestión. */
export function findBasicProblem(
  { startsAt, endsAt }: Range,
  now: Date,
  advanceDays: number,
): SlotProblem | null {
  const step = SLOT_STEP_MINUTES * MINUTE_MS;
  if (startsAt.getTime() % step !== 0 || endsAt.getTime() % step !== 0) return 'not_aligned';
  if (endsAt <= startsAt) return 'too_short';
  if (startsAt <= now) return 'in_past';
  if (startsAt.getTime() - now.getTime() > advanceDays * DAY_MS) return 'too_far';
  return null;
}

export function findSlotProblem(
  range: Range,
  rules: {
    now: Date;
    advanceDays: number;
    minMinutes: number;
    maxMinutes: number;
    timezone: string;
    openingHours: readonly OpeningHours[];
  },
): SlotProblem | null {
  const basic = findBasicProblem(range, rules.now, rules.advanceDays);
  if (basic) return basic;
  // Duración real, no la que aparenta el reloj el día que cambia la hora.
  const minutes = (range.endsAt.getTime() - range.startsAt.getTime()) / MINUTE_MS;
  if (minutes < rules.minMinutes) return 'too_short';
  if (minutes > rules.maxMinutes) return 'too_long';

  const start = toLocalTime(range.startsAt, rules.timezone);
  // Se mira el último minuto ocupado: así, acabar a las 24:00 sigue siendo el mismo día.
  const last = toLocalTime(new Date(range.endsAt.getTime() - MINUTE_MS), rules.timezone);
  const open = rules.openingHours.some(
    ({ weekday, opens, closes }) =>
      weekday === start.weekday && opens <= start.minutes && last.minutes + 1 <= closes,
  );
  return open && start.date === last.date ? null : 'outside_hours';
}

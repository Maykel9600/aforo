import type { AvailabilityView, Slot } from '@aforo/contracts';

const MINUTE = 60_000;
const STEP = 30 * MINUTE;

export interface SlotOption extends Slot {
  free: boolean;
}

/** Duraciones que se ofrecen para una sala, de media en media hora. */
export function durations(minMinutes: number, maxMinutes: number): number[] {
  const options: number[] = [];
  for (let minutes = minMinutes; minutes <= maxMinutes; minutes += 30) options.push(minutes);
  return options;
}

/**
 * Horas de inicio de un día: cada media hora desde la apertura, más la primera hora libre tras cada
 * ocupación (que puede acabar en y cuarto por el margen de limpieza). La API tiene la última palabra.
 */
export function slotOptions(
  day: AvailabilityView['days'][number],
  { minutes, bufferMinutes, now }: { minutes: number; bufferMinutes: number; now: number },
): SlotOption[] {
  const busy = day.busy.map(({ startsAt, endsAt }) => [Date.parse(startsAt), Date.parse(endsAt)]);
  const starts = new Set<number>();
  for (const open of day.open) {
    const opens = Date.parse(open.startsAt);
    const lastStart = Date.parse(open.endsAt) - minutes * MINUTE;
    for (let start = opens; start <= lastStart; start += STEP) starts.add(start);
    for (const [, end = 0] of busy) {
      if (end > opens && end <= lastStart && end % (15 * MINUTE) === 0) starts.add(end);
    }
  }
  return [...starts]
    .filter((start) => start > now)
    .sort((a, b) => a - b)
    .map((start) => {
      const end = start + minutes * MINUTE;
      const blocked = end + bufferMinutes * MINUTE;
      return {
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(end).toISOString(),
        free: !busy.some(([from = 0, to = 0]) => start < to && from < blocked),
      };
    });
}

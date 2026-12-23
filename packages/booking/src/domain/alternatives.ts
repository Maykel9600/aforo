import { MINUTE_MS, SLOT_STEP_MINUTES, type Range } from './policy.js';

const overlaps = (a: Range, b: Range) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/** Huecos de la misma duración más próximos al solicitado, en orden cronológico. */
export function findAlternatives(
  wanted: Range,
  day: { open: readonly Range[]; busy: readonly Range[] },
  options: { bufferMinutes: number; now: Date; limit: number },
): Range[] {
  const duration = wanted.endsAt.getTime() - wanted.startsAt.getTime();
  const step = SLOT_STEP_MINUTES * MINUTE_MS;
  const found: Range[] = [];
  for (const { startsAt, endsAt } of day.open) {
    const first = Math.ceil(startsAt.getTime() / step) * step;
    for (let start = first; start + duration <= endsAt.getTime(); start += step) {
      const end = start + duration;
      const slot = { startsAt: new Date(start), endsAt: new Date(end) };
      const withBuffer = {
        startsAt: slot.startsAt,
        endsAt: new Date(end + options.bufferMinutes * MINUTE_MS),
      };
      if (slot.startsAt > options.now && !day.busy.some((busy) => overlaps(withBuffer, busy))) {
        found.push(slot);
      }
    }
  }
  const distance = (slot: Range) => Math.abs(slot.startsAt.getTime() - wanted.startsAt.getTime());
  return found
    .sort((a, b) => distance(a) - distance(b) || a.startsAt.getTime() - b.startsAt.getTime())
    .slice(0, options.limit)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

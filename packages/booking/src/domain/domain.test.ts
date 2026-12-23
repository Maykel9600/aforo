import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { findAlternatives } from './alternatives.js';
import { toLocalTime } from './local-time.js';
import { MINUTE_MS, freeCancellationUntil, maxAdvanceDays, offerExpiry } from './policy.js';
import { findSlotProblem } from './slot-rules.js';

const at = (iso: string) => new Date(iso);
const range = (from: string, to: string) => ({ startsAt: at(from), endsAt: at(to) });

const rules = {
  now: at('2027-03-01T00:00:00Z'),
  advanceDays: 90,
  minMinutes: 30,
  maxMinutes: 240,
  timezone: 'Europe/Madrid',
  openingHours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opens: 480, closes: 1260 })),
};

describe('findSlotProblem', () => {
  it.each([
    ['válida', '2027-03-08T09:00:00Z', '2027-03-08T10:00:00Z', null],
    ['justo al abrir (8:00 en Madrid)', '2027-03-08T07:00:00Z', '2027-03-08T08:00:00Z', null],
    ['15 min antes de abrir', '2027-03-08T06:45:00Z', '2027-03-08T07:45:00Z', 'outside_hours'],
    ['justo hasta el cierre', '2027-03-08T19:00:00Z', '2027-03-08T20:00:00Z', null],
    ['15 min tras el cierre', '2027-03-08T19:15:00Z', '2027-03-08T20:15:00Z', 'outside_hours'],
    ['en sábado', '2027-03-13T09:00:00Z', '2027-03-13T10:00:00Z', 'outside_hours'],
    ['sin alinear', '2027-03-08T09:05:00Z', '2027-03-08T10:05:00Z', 'not_aligned'],
    ['invertida', '2027-03-08T10:00:00Z', '2027-03-08T09:00:00Z', 'too_short'],
    ['pasada', '2027-02-22T09:00:00Z', '2027-02-22T10:00:00Z', 'in_past'],
    ['demasiado lejos', '2027-06-01T09:00:00Z', '2027-06-01T10:00:00Z', 'too_far'],
    ['corta', '2027-03-08T09:00:00Z', '2027-03-08T09:15:00Z', 'too_short'],
    ['larga', '2027-03-08T09:00:00Z', '2027-03-08T13:15:00Z', 'too_long'],
  ])('%s', (_name, from, to, expected) => {
    expect(findSlotProblem(range(from, to), rules)).toBe(expected);
  });

  it('tras el cambio de hora, las 8:00 de Madrid son otro instante', () => {
    // El 28 de marzo de 2027 Madrid pasa de UTC+1 a UTC+2.
    expect(
      findSlotProblem(range('2027-03-29T06:00:00Z', '2027-03-29T07:00:00Z'), rules),
    ).toBeNull();
    expect(findSlotProblem(range('2027-03-22T06:00:00Z', '2027-03-22T07:00:00Z'), rules)).toBe(
      'outside_hours',
    );
  });

  it('la noche del cambio cuenta la duración real, no la del reloj', () => {
    const allDay = { ...rules, openingHours: [{ weekday: 7, opens: 0, closes: 1440 }] };
    // De 1:00 a 3:00 en el reloj, pero solo pasa una hora.
    const spring = range('2027-03-28T00:00:00Z', '2027-03-28T01:00:00Z');
    expect(findSlotProblem(spring, { ...allDay, minMinutes: 60 })).toBeNull();
    expect(findSlotProblem(spring, { ...allDay, minMinutes: 75 })).toBe('too_short');
  });

  it('puede acabar a medianoche, pero no cruzarla', () => {
    const allDay = {
      ...rules,
      openingHours: [1, 2].map((weekday) => ({ weekday, opens: 0, closes: 1440 })),
    };
    expect(
      findSlotProblem(range('2027-03-08T22:00:00Z', '2027-03-08T23:00:00Z'), allDay),
    ).toBeNull();
    expect(findSlotProblem(range('2027-03-08T22:30:00Z', '2027-03-08T23:30:00Z'), allDay)).toBe(
      'outside_hours',
    );
  });
});

it('toLocalTime respeta zona y día de la semana', () => {
  expect(toLocalTime(at('2027-01-10T23:30:00Z'), 'Europe/Madrid')).toEqual({
    date: '2027-01-11',
    weekday: 1,
    minutes: 30,
  });
  expect(toLocalTime(at('2027-01-10T23:30:00Z'), 'Atlantic/Canary').weekday).toBe(7);
});

describe('políticas', () => {
  it('la tercera cancelación tardía reduce la antelación', () => {
    expect([0, 2, 3, 9].map(maxAdvanceDays)).toEqual([90, 90, 7, 7]);
  });
  it('la oferta dura 15 minutos o hasta el inicio', () => {
    const now = at('2027-01-11T10:00:00Z');
    expect(offerExpiry(now, at('2027-01-11T12:00:00Z'))).toEqual(at('2027-01-11T10:15:00Z'));
    expect(offerExpiry(now, at('2027-01-11T10:05:00Z'))).toEqual(at('2027-01-11T10:05:00Z'));
  });
  it('calcula el límite de cancelación gratuita', () => {
    expect(freeCancellationUntil(at('2027-01-11T10:00:00Z'), 24)).toEqual(
      at('2027-01-10T10:00:00Z'),
    );
  });
});

describe('findAlternatives', () => {
  const base = Date.parse('2027-01-11T08:00:00Z');
  const slotOf = (start: number, length: number) => ({
    startsAt: new Date(base + start * 15 * MINUTE_MS),
    endsAt: new Date(base + (start + length) * 15 * MINUTE_MS),
  });

  it('propone los huecos más cercanos', () => {
    const found = findAlternatives(
      slotOf(8, 4),
      { open: [slotOf(0, 24)], busy: [slotOf(8, 5)] },
      { bufferMinutes: 15, now: new Date(base - 1), limit: 2 },
    );
    expect(found).toEqual([slotOf(3, 4), slotOf(13, 4)]);
  });

  it('nunca propone un hueco ocupado, pasado, desalineado o fuera de horario', async () => {
    const slot = fc.tuple(fc.nat(50), fc.integer({ min: 1, max: 12 }));
    await fc.assert(
      fc.property(
        slot,
        fc.array(slot, { maxLength: 8 }),
        slot,
        fc.constantFrom(0, 10, 15, 45),
        fc.nat(40),
        (wanted, busySlots, open, bufferMinutes, nowStep) => {
          const now = slotOf(nowStep, 1).startsAt;
          const busy = busySlots.map(([s, l]) => slotOf(s, l));
          const opening = slotOf(open[0], open[1] * 3);
          const target = slotOf(...wanted);
          for (const s of findAlternatives(
            target,
            { open: [opening], busy },
            { bufferMinutes, now, limit: 3 },
          )) {
            const blockedEnd = s.endsAt.getTime() + bufferMinutes * MINUTE_MS;
            expect(s.startsAt > now).toBe(true);
            expect(s.startsAt >= opening.startsAt && s.endsAt <= opening.endsAt).toBe(true);
            expect(s.endsAt.getTime() - s.startsAt.getTime()).toBe(
              target.endsAt.getTime() - target.startsAt.getTime(),
            );
            expect(s.startsAt.getTime() % (15 * MINUTE_MS)).toBe(0);
            expect(
              busy.some((b) => s.startsAt < b.endsAt && b.startsAt.getTime() < blockedEnd),
            ).toBe(false);
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});

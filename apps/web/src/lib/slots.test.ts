import { describe, expect, it } from 'vitest';
import { durations, slotOptions } from './slots.js';

const at = (time: string) => `2026-12-28T${time}:00.000Z`;
const day = {
  date: '2026-12-28',
  open: [{ startsAt: at('09:00'), endsAt: at('13:00') }],
  // Reserva de 10:00 a 11:00 más 15 minutos de limpieza.
  busy: [{ startsAt: at('10:00'), endsAt: at('11:15') }],
};
const options = { minutes: 60, bufferMinutes: 15, now: Date.parse(at('08:00')) };
const summary = (result: ReturnType<typeof slotOptions>) =>
  result.map(({ startsAt, free }) => `${startsAt.slice(11, 16)}${free ? '' : ' ocupada'}`);

describe('slotOptions', () => {
  it('marca lo ocupado, cuenta la limpieza y añade la primera hora libre', () => {
    expect(summary(slotOptions(day, options))).toEqual([
      // De 9:00 a 10:00 no cabe: la limpieza pisaría la reserva de las 10:00.
      '09:00 ocupada',
      '09:30 ocupada',
      '10:00 ocupada',
      '10:30 ocupada',
      '11:00 ocupada',
      '11:15',
      '11:30',
      '12:00',
    ]);
  });

  it('no ofrece horas pasadas ni que acaben tras el cierre', () => {
    const late = slotOptions({ ...day, busy: [] }, { ...options, now: Date.parse(at('11:00')) });
    expect(summary(late)).toEqual(['11:30', '12:00']);
  });

  it('un día cerrado no tiene horas', () => {
    expect(slotOptions({ ...day, open: [] }, options)).toEqual([]);
  });
});

it('las duraciones van de media en media hora', () => {
  expect(durations(60, 150)).toEqual([60, 90, 120, 150]);
});

import { describe, expect, it } from 'vitest';
import { addDays, formatDuration, formatRange, formatTime, localDate, toInstant } from './time.js';

const MADRID = 'Europe/Madrid';
const CANARY = 'Atlantic/Canary';

describe('formato', () => {
  it('usa la hora de la sede', () => {
    const instant = '2026-12-28T09:00:00.000Z';
    expect(formatTime(instant, MADRID)).toBe('10:00');
    expect(formatTime(instant, CANARY)).toBe('09:00');
    expect(formatRange(instant, '2026-12-28T10:30:00.000Z', MADRID)).toBe(
      'Lunes, 28 de diciembre, de 10:00 a 11:30',
    );
  });

  it('la fecha local puede no ser la de UTC', () => {
    expect(localDate(new Date('2026-12-31T23:30:00Z'), MADRID)).toBe('2027-01-01');
    expect(localDate(new Date('2026-12-31T23:30:00Z'), CANARY)).toBe('2026-12-31');
  });

  it.each([
    [30, '30 min'],
    [60, '1 hora'],
    [90, '1 h 30 min'],
    [240, '4 horas'],
  ])('%i minutos', (minutes, text) => {
    expect(formatDuration(minutes)).toBe(text);
  });
});

describe('toInstant', () => {
  it.each([
    ['2026-12-28', '10:00', MADRID, '2026-12-28T09:00:00.000Z'],
    ['2026-07-01', '10:00', MADRID, '2026-07-01T08:00:00.000Z'],
    ['2026-07-01', '10:00', CANARY, '2026-07-01T09:00:00.000Z'],
    ['2027-03-28', '01:45', MADRID, '2027-03-28T00:45:00.000Z'],
    ['2027-03-28', '03:00', MADRID, '2027-03-28T01:00:00.000Z'],
  ])('%s %s en %s', (date, time, zone, instant) => {
    expect(toInstant(date, time, zone)).toBe(instant);
  });

  it('la hora que se salta al adelantar el reloj no existe', () => {
    expect(toInstant('2027-03-28', '02:30', MADRID)).toBeNull();
  });

  it('de la hora repetida al atrasarlo se toma la primera', () => {
    expect(toInstant('2026-10-25', '02:30', MADRID)).toBe('2026-10-25T00:30:00.000Z');
  });

  it('una entrada vacía no es un instante', () => {
    expect(toInstant('', '', MADRID)).toBeNull();
  });
});

it('addDays cruza meses y años sin depender de la zona', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
});

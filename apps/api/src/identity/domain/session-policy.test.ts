import { expect, it } from 'vitest';
import { isSessionValid, shouldTouch } from './session-policy.js';

const now = new Date('2027-01-11T12:00:00Z');
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
const valid = { expiresAt: ago(-1), lastSeenAt: ago(1), revokedAt: null };

it.each([
  ['vigente', valid, true],
  ['revocada', { ...valid, revokedAt: ago(1) }, false],
  ['caduca justo ahora', { ...valid, expiresAt: now }, false],
  ['7 días sin uso', { ...valid, lastSeenAt: ago(7 * 24) }, false],
  ['casi 7 días sin uso', { ...valid, lastSeenAt: ago(7 * 24 - 0.1) }, true],
])('sesión %s', (_name, session, expected) => {
  expect(isSessionValid(session, now)).toBe(expected);
});

it('actualiza el último uso como mucho cada 5 minutos', () => {
  expect(shouldTouch({ ...valid, lastSeenAt: ago(4.9 / 60) }, now)).toBe(false);
  expect(shouldTouch({ ...valid, lastSeenAt: ago(5 / 60) }, now)).toBe(true);
});

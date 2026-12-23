import { expect, it } from 'vitest';
import { takeAtLeast } from './take-at-least.js';

// El reloj de los temporizadores redondea al milisegundo: de ahí el margen.
it.each([
  ['un resultado', () => Promise.resolve('ok'), 'ok'],
  ['un error', () => Promise.reject(new Error('no')), 'no'],
])('%s inmediato espera al mínimo', async (_name, work, expected) => {
  const start = performance.now();
  const outcome = await takeAtLeast(80, work).catch((error: unknown) => (error as Error).message);
  expect(outcome).toBe(expected);
  expect(performance.now() - start).toBeGreaterThanOrEqual(78);
});

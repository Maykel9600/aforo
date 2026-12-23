import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Ejecuta `work` y no responde antes de `ms`, tanto si acaba bien como si falla.
 * Oculta diferencias de tiempo que revelarían si una cuenta existe.
 */
export async function takeAtLeast<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const [result] = await Promise.allSettled([work(), sleep(ms)]);
  if (result.status === 'rejected') throw result.reason;
  return result.value;
}

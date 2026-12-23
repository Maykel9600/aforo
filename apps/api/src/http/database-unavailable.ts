/** Sin conexión, sin conexiones libres o servidor que se está cerrando. */
const CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ETIMEDOUT',
  '53300',
  '57P01',
  '57P03',
]);
const MESSAGES = /^(timeout exceeded when trying to connect|Connection terminated)/;

/** Fallos pasajeros de PostgreSQL: repetir la petición con la misma clave es seguro. */
export function isDatabaseUnavailable(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ('code' in e && typeof e.code === 'string' && CODES.has(e.code)) return true;
    if (MESSAGES.test(e.message)) return true;
  }
  return false;
}

import { createHash } from 'node:crypto';
import { schema, type Transaction } from '@aforo/db';
import { and, eq, sql } from 'drizzle-orm';
import { inTransaction, type Caller, type Deps } from './deps.js';
import { DAY_MS } from './domain/policy.js';
import { BookingError } from './errors.js';

const { idempotencyKeys } = schema;

export interface Idempotent<T> {
  value: T;
  /** Verdadero si es la respuesta guardada de una petición anterior. */
  replayed: boolean;
}

/**
 * Ejecuta `work` una sola vez por usuario y clave. La clave y su resultado se confirman
 * con el propio cambio. Una petición repetida en paralelo espera a que termine la primera:
 * si acabó bien, recibe su respuesta; si falló, no dejó rastro y se intenta de nuevo.
 */
export function onceOnly<T extends object>(
  deps: Deps,
  { userId }: Caller,
  key: string,
  request: { operation: string; input: unknown },
  work: (tx: Transaction) => Promise<T>,
): Promise<Idempotent<T>> {
  const requestHash = createHash('sha256').update(JSON.stringify(request)).digest();
  const isThisKey = and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key));

  return inTransaction(deps, async (tx) => {
    const now = deps.now();
    const expiresAt = new Date(now.getTime() + DAY_MS);
    const claimed = await tx
      .insert(idempotencyKeys)
      .values({ userId, key, requestHash, expiresAt })
      .onConflictDoUpdate({
        target: [idempotencyKeys.userId, idempotencyKeys.key],
        set: { requestHash, expiresAt, responseBody: null },
        setWhere: sql`${idempotencyKeys.expiresAt} <= ${now.toISOString()}::timestamptz`,
      })
      .returning({ key: idempotencyKeys.key });

    if (claimed.length === 0) {
      const [stored] = await tx.select().from(idempotencyKeys).where(isThisKey);
      if (!stored?.requestHash.equals(requestHash)) {
        throw new BookingError('idempotency_key_reused');
      }
      return { value: stored.responseBody as T, replayed: true };
    }
    const value = await work(tx);
    await tx.update(idempotencyKeys).set({ responseBody: value }).where(isThisKey);
    return { value, replayed: false };
  });
}

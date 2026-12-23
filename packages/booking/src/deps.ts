import type { BookingMailJob, Database, Transaction } from '@aforo/db';
import { setTimeout as sleep } from 'node:timers/promises';
import { postgresError } from './errors.js';

export interface Deps {
  db: Database;
  /** Encola un aviso dentro de la transacción: si se deshace, no se envía. */
  notify: (tx: Transaction, job: BookingMailJob) => Promise<void>;
  now: () => Date;
}

export interface Caller {
  userId: string;
  requestId: string | null;
}

const RETRYABLE = new Set(['40P01', '40001']);
const MAX_ATTEMPTS = 3;

/** Repite la transacción completa si PostgreSQL la aborta por un interbloqueo. */
export async function inTransaction<T>(
  { db }: Deps,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work);
    } catch (error) {
      const code = postgresError(error)?.code;
      if (attempt === MAX_ATTEMPTS || code === undefined || !RETRYABLE.has(code)) throw error;
      await sleep(attempt * 20 + Math.random() * 30);
    }
  }
}

import type { Idempotent } from '@aforo/booking';
import type { FastifyReply } from 'fastify';

/** Señala con una cabecera que la respuesta es la de una petición anterior. */
export function unwrap<T>({ value, replayed }: Idempotent<T>, reply: FastifyReply): T {
  if (replayed) void reply.header('idempotency-replayed', 'true');
  return value;
}

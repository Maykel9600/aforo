import { z } from 'zod';
import { slotSchema } from './bookings.js';

export const problemCodes = [
  'validation_failed',
  'unauthenticated',
  'invalid_credentials',
  'invalid_token',
  'weak_password',
  'forbidden',
  'origin_not_allowed',
  'not_found',
  'conflict',
  'booking_rule',
  'slot_taken',
  'slot_available',
  'sold_out',
  'quota_exceeded',
  'already_booked',
  'already_waiting',
  'offer_unavailable',
  'not_cancellable',
  'idempotency_key_reused',
  'rate_limited',
  'unavailable',
  'request_error',
  'internal_error',
] as const;
export type ProblemCode = (typeof problemCodes)[number];

/** Error de la API (RFC 9457). `code` es estable; `title` puede cambiar. */
export const problemSchema = z.object({
  type: z.literal('about:blank'),
  title: z.string(),
  status: z.number().int(),
  code: z.enum(problemCodes),
  requestId: z.string(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  /** Huecos cercanos cuando la franja pedida está ocupada. */
  alternatives: z.array(slotSchema).optional(),
});
export type Problem = z.infer<typeof problemSchema>;

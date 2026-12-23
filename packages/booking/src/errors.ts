import type { Problem, ProblemCode, Slot } from '@aforo/contracts';
import type { SlotProblem } from './domain/slot-rules.js';

export type BookingErrorCode = Extract<
  ProblemCode,
  | 'not_found'
  | 'validation_failed'
  | 'booking_rule'
  | 'slot_taken'
  | 'slot_available'
  | 'sold_out'
  | 'quota_exceeded'
  | 'already_booked'
  | 'already_waiting'
  | 'offer_unavailable'
  | 'not_cancellable'
  | 'idempotency_key_reused'
>;

export class BookingError extends Error {
  constructor(
    readonly code: BookingErrorCode,
    readonly details: { errors?: Problem['errors']; alternatives?: Slot[] } = {},
  ) {
    super(code);
    this.name = 'BookingError';
  }
}

const SLOT_MESSAGES: Record<SlotProblem, string> = {
  not_aligned: 'Las franjas empiezan y acaban en múltiplos de 15 minutos',
  in_past: 'La franja ya ha empezado',
  too_far: 'Todavía no se puede reservar con tanta antelación',
  too_short: 'La franja es demasiado corta',
  too_long: 'La franja es demasiado larga',
  outside_hours: 'La franja está fuera del horario de la sede',
};

export const slotError = (problem: SlotProblem): BookingError =>
  new BookingError('booking_rule', {
    errors: [{ path: 'startsAt', message: SLOT_MESSAGES[problem] }],
  });

interface PostgresError {
  code: string;
  constraint?: string;
}

/** Drizzle envuelve los errores del driver: se busca el original en la cadena de causas. */
export function postgresError(error: unknown): PostgresError | null {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ('code' in e && typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) {
      return e as unknown as PostgresError;
    }
  }
  return null;
}

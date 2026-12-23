import type { Problem, ProblemCode } from '@aforo/contracts';

const DEFINITIONS = {
  validation_failed: [400, 'Los datos enviados no son válidos'],
  invalid_token: [400, 'El enlace no es válido o ha caducado'],
  weak_password: [400, 'La contraseña es demasiado fácil de adivinar'],
  unauthenticated: [401, 'Inicia sesión para continuar'],
  invalid_credentials: [401, 'El correo o la contraseña no son correctos'],
  forbidden: [403, 'No tienes permiso para hacer esto'],
  origin_not_allowed: [403, 'La petición no procede de esta aplicación'],
  not_found: [404, 'No encontrado'],
  conflict: [409, 'La operación entra en conflicto con el estado actual'],
  booking_rule: [422, 'La reserva no cumple las condiciones'],
  slot_taken: [409, 'Esa franja ya está ocupada'],
  slot_available: [409, 'Está disponible: puedes reservar sin esperar'],
  sold_out: [409, 'No quedan plazas suficientes'],
  quota_exceeded: [409, 'Has alcanzado el máximo permitido a la vez'],
  already_booked: [409, 'Ya tienes una reserva en este evento'],
  already_waiting: [409, 'Ya estás en esta lista de espera'],
  offer_unavailable: [409, 'La oferta ya no está disponible'],
  not_cancellable: [409, 'Ya no se puede cancelar'],
  idempotency_key_reused: [422, 'Esa clave de idempotencia ya se usó con otros datos'],
  rate_limited: [429, 'Demasiados intentos. Espera antes de volver a probar'],
  unavailable: [503, 'El servicio no está disponible en este momento'],
  request_error: [400, 'La petición no se puede procesar'],
  internal_error: [500, 'Ha ocurrido un error inesperado'],
} as const satisfies Record<ProblemCode, readonly [number, string]>;

/** Error previsto. Los servicios lo lanzan sin saber nada de HTTP más allá del código. */
export class AppError extends Error {
  constructor(
    readonly code: ProblemCode,
    readonly details: {
      errors?: Problem['errors'];
      alternatives?: Problem['alternatives'];
      retryAfterSeconds?: number;
    } = {},
  ) {
    super(code);
    this.name = 'AppError';
  }
}

export function toProblem(error: AppError, requestId: string, status?: number): Problem {
  const [defaultStatus, title] = DEFINITIONS[error.code];
  return {
    type: 'about:blank',
    title,
    status: status ?? defaultStatus,
    code: error.code,
    requestId,
    ...(error.details.errors ? { errors: error.details.errors } : {}),
    ...(error.details.alternatives ? { alternatives: error.details.alternatives } : {}),
  };
}

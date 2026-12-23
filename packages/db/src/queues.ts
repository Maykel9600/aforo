export const QUEUES = {
  purgeExpired: 'maintenance.purge-expired',
  accountMail: 'mail.account',
  bookingMail: 'mail.booking',
  settleOffers: 'booking.settle-offers',
} as const;
export const QUEUE_SCHEMA = 'pgboss';

/**
 * Pide un correo de cuenta. Lleva la dirección tal como se escribió, exista o no la
 * cuenta: la API hace siempre el mismo trabajo y no revela quién está registrado.
 * Tampoco lleva el token, que genera el worker y nunca se guarda en claro.
 */
export interface AccountMailJob {
  email: string;
  reason: 'register' | 'password-link';
}

/** Aviso sobre una reserva o una espera. El worker lee el estado actual al enviarlo. */
export type BookingMailJob =
  | { kind: 'booking-confirmed' | 'booking-cancelled'; bookingId: string }
  | { kind: 'waitlist-offered' | 'waitlist-expired' | 'waitlist-cancelled'; entryId: string };

/** Una oferta dura 15 minutos: se envía antes que los avisos sin fecha límite. */
export const bookingMailOptions = ({ kind }: BookingMailJob) => ({
  priority: kind === 'waitlist-offered' ? 1 : 0,
});

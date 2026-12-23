import { getBooking, getWaitlistEntry } from '@aforo/booking';
import type { BookingMailJob, Database } from '@aforo/db';
import type { Message, SendMail } from './account-mail.js';

interface Subject {
  venue: { name: string; timezone: string };
  space: { name: string };
  event: { title: string } | null;
  startsAt: string;
  endsAt: string;
}

const formatter = (timezone: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: timezone, ...options });

const dateTime = (iso: string, timezone: string) =>
  formatter(timezone, { dateStyle: 'full', timeStyle: 'short' }).format(new Date(iso));

/** Siempre en la hora de la sede, y diciendo cuál es: quien reserva puede estar en otra. */
function describe({ venue, space, event, startsAt, endsAt }: Subject): string {
  const end = formatter(venue.timezone, { timeStyle: 'short' }).format(new Date(endsAt));
  return [
    ...(event ? [event.title] : []),
    `${space.name}, ${venue.name}`,
    `${dateTime(startsAt, venue.timezone)} – ${end} (hora de ${venue.timezone})`,
  ].join('\n');
}

/**
 * El aviso se redacta con el estado actual, no con el de cuando se encoló: si entretanto
 * dejó de ser cierto (una reserva ya cancelada, una oferta ya vencida), no se envía.
 */
export function createBookingMailer(db: Database, publicOrigin: string, send: SendMail) {
  const compose = async (job: BookingMailJob): Promise<Message | null> => {
    if ('bookingId' in job) {
      const { email, view } = await getBooking(db, job.bookingId);
      const name = view.event?.title ?? view.space.name;
      if (job.kind === 'booking-cancelled') {
        return {
          to: email,
          subject: `Reserva cancelada: ${name}`,
          text: `Tu reserva se ha cancelado:\n\n${describe(view)}\n`,
        };
      }
      if (view.status !== 'confirmed') return null;
      const limit = dateTime(view.freeCancellationUntil, view.venue.timezone);
      const policy =
        new Date(view.freeCancellationUntil) > new Date()
          ? `Puedes cancelarla sin penalización hasta el ${limit}.`
          : 'Si la cancelas, contará como cancelación tardía.';
      return {
        to: email,
        subject: `Reserva confirmada: ${name}`,
        text: `Tu reserva está confirmada:\n\n${describe(view)}\n\n${policy}\n\n${publicOrigin}/reservas\n`,
      };
    }

    const { email, view } = await getWaitlistEntry(db, job.entryId);
    const name = view.event?.title ?? view.space.name;
    if (job.kind === 'waitlist-expired') {
      if (view.status !== 'expired') return null;
      return {
        to: email,
        subject: `Tu oferta ha caducado: ${name}`,
        text: `No la aceptaste a tiempo y ha pasado a la siguiente persona:\n\n${describe(view)}\n\nSi te sigue interesando, puedes volver a apuntarte.\n`,
      };
    }
    if (job.kind === 'waitlist-cancelled') {
      return {
        to: email,
        subject: `Evento cancelado: ${name}`,
        text: `La sede ha cancelado el evento y ya no estás en su lista de espera:\n\n${describe(view)}\n`,
      };
    }
    if (view.status !== 'offered' || view.offerExpiresAt === null) return null;
    if (new Date(view.offerExpiresAt) <= new Date()) return null;
    const until = dateTime(view.offerExpiresAt, view.venue.timezone);
    return {
      to: email,
      subject: `Hay un hueco para ti: ${name}`,
      text: `Se ha liberado lo que esperabas:\n\n${describe(view)}\n\nTe lo guardamos hasta el ${until}. Acéptalo aquí:\n\n${publicOrigin}/reservas\n`,
    };
  };

  return async (job: BookingMailJob): Promise<void> => {
    const message = await compose(job);
    if (message) await send(message);
  };
}

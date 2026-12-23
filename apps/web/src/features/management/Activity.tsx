import { type VenueView } from '@aforo/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { auditQuery } from '../../api/queries.js';
import { Loading } from '../../ui/Loading.js';
import { More } from '../../ui/More.js';
import { ErrorNotice } from '../../ui/Notice.js';

const ACTIONS: Record<string, string> = {
  'booking.created': 'Reserva creada',
  'booking.cancelled': 'Reserva cancelada',
  'event.created': 'Evento publicado',
  'event.cancelled': 'Evento cancelado',
  'maintenance.created': 'Sala bloqueada',
  'maintenance.released': 'Bloqueo retirado',
  'waitlist.joined': 'Alta en la lista de espera',
  'waitlist.left': 'Baja de la lista de espera',
  'waitlist.offered': 'Plaza ofrecida a la lista de espera',
  'waitlist.accepted': 'Oferta aceptada',
  'waitlist.expired': 'Oferta caducada',
  'venue.updated': 'Datos de la sede cambiados',
  'venue.manager_added': 'Persona añadida al equipo gestor',
  'venue.manager_removed': 'Persona retirada del equipo gestor',
};

export function Activity({ venue }: { venue: VenueView }) {
  const audit = useInfiniteQuery(auditQuery(venue.id));
  const entries = audit.data?.pages.flatMap(({ items }) => items);
  const format = new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: venue.timezone,
  });
  return (
    <section className="max-w-3xl">
      <h2 className="title-2 mb-6">Actividad</h2>
      {audit.error ? <ErrorNotice error={audit.error} /> : null}
      {audit.isPending ? <Loading count={4} className="h-10" /> : null}
      {entries?.length === 0 ? <p className="text-soft">Todavía no hay nada registrado.</p> : null}
      <ol className="grid gap-4">
        {entries?.map((entry) => (
          <li key={entry.id} className="flex flex-wrap justify-between gap-x-8">
            <span className="font-semibold">{ACTIONS[entry.action] ?? entry.action}</span>
            <time dateTime={entry.at} className="text-soft tabular-nums">
              {format.format(new Date(entry.at))}
            </time>
          </li>
        ))}
      </ol>
      <More query={audit} />
    </section>
  );
}

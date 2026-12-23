import type { EventView } from '@aforo/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { venuesQuery } from '../../api/queries.js';
import { describeDate, formatTimeRange, localDate } from '../../lib/time.js';
import { eventPhoto } from '../../media/photos.js';
import { groundOf } from '../../ui/ground.js';
import { Photo } from '../../ui/Photo.js';

export function seatsText({ seatsAvailable, status }: EventView): string {
  if (status === 'cancelled') return 'Cancelado';
  if (seatsAvailable <= 0) return 'Completo, con lista de espera';
  return seatsAvailable === 1 ? 'Queda 1 plaza' : `Quedan ${seatsAvailable} plazas`;
}

/** Tarjeta de un evento. La fecha manda: es lo primero que se busca. */
export function EventCard({
  event,
  wide = false,
  named = true,
  priority = false,
}: {
  event: EventView;
  /** Ocupa toda la fila, con la foto al lado. */
  wide?: boolean;
  named?: boolean;
  priority?: boolean;
}) {
  const { data: venues } = useQuery(venuesQuery);
  const { timezone } = event.venue;
  const { day, month, weekday } = describeDate(localDate(new Date(event.startsAt), timezone));
  const photo = eventPhoto(event.title);
  return (
    <li className={wide ? 'rise md:col-span-2' : 'rise'}>
      <Link
        to="/talleres/$id"
        params={{ id: event.id }}
        viewTransition={named}
        className={`panel group grid h-full overflow-hidden rounded-2xl ${
          wide ? 'md:grid-cols-[3fr_2fr]' : 'grid-rows-[auto_1fr]'
        }`}
      >
        <div
          data-ground={groundOf(venues?.find(({ id }) => id === event.venue.id))}
          className={`ground relative overflow-hidden ${wide ? 'aspect-[3/2] md:aspect-auto md:min-h-[26rem]' : 'aspect-[3/2]'}`}
        >
          {photo ? (
            <Photo
              photo={photo}
              alt=""
              priority={priority}
              sizes={wide ? '(min-width: 768px) 55vw, 72vw' : '(min-width: 768px) 45vw, 72vw'}
              transitionName={named ? `foto-${event.id}` : undefined}
              className="absolute inset-0 transition-transform duration-700 ease-out group-hover:scale-105"
            />
          ) : null}
          <p className="ground absolute bottom-0 left-0 rounded-tr-2xl px-6 pt-4 pb-5 leading-none">
            <span className="block text-6xl font-[760] tracking-[-0.04em] tabular-nums sm:text-7xl">
              {day}
            </span>
            <span className="mt-2 block font-semibold">
              {month}, {weekday}
            </span>
          </p>
        </div>
        <div className={`grid content-center p-6 sm:p-8 ${wide ? 'md:p-12' : ''}`}>
          <h3 className="title-2 group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">
            {event.title}
          </h3>
          <p className="mt-4">
            De {formatTimeRange(event.startsAt, event.endsAt, timezone)}, {event.space.name} (
            {event.venue.name})
          </p>
          <p className="mt-1 text-soft">{event.description}</p>
          <p className="mt-4 font-semibold text-green">{seatsText(event)}</p>
        </div>
      </Link>
    </li>
  );
}

import { useSuspenseQuery } from '@tanstack/react-query';
import { createLazyRoute, getRouteApi } from '@tanstack/react-router';
import { spaceQuery, venuesQuery } from '../../api/queries.js';
import { formatSize } from '../../lib/layout.js';
import { formatDuration } from '../../lib/time.js';
import { findPhoto } from '../../media/photos.js';
import { groundOf } from '../../ui/ground.js';
import { Photo } from '../../ui/Photo.js';
import { BookingPanel } from '../booking/BookingPanel.js';
import { RoomViewer } from './RoomViewer.js';

const route = getRouteApi('/salas/$id');

function SpacePage() {
  const { id } = route.useParams();
  const { data: space } = useSuspenseQuery(spaceQuery(id));
  const { data: venues } = useSuspenseQuery(venuesQuery);
  const venue = venues.find((candidate) => candidate.id === space.venueId);
  const photo = findPhoto(`space/${space.slug}`);

  return (
    <div data-page-ground={groundOf(venue)}>
      <div className="ground">
        <div className="page grid gap-x-12 gap-y-8 pt-6 pb-16 sm:pb-20 lg:grid-cols-[1fr_26rem]">
          <div className="min-w-0">
            <h1 className="title-1">{space.name}</h1>
            <p className="mt-4 text-xl">
              {space.venue.name}
              {venue ? `, ${venue.address}` : ''}
            </p>
            {photo ? (
              <Photo
                photo={photo}
                priority
                sizes="(min-width: 1312px) 780px, (min-width: 1024px) 60vw, 92vw"
                transitionName={`foto-${space.id}`}
                className="mt-8 aspect-[3/2] rounded-2xl"
              />
            ) : null}
            <p className="mt-8 max-w-prose text-xl">{space.description}</p>
            <dl className="mt-8 grid max-w-2xl gap-x-10 gap-y-5 sm:grid-cols-2">
              <div>
                <dt className="font-semibold">Capacidad y tamaño</dt>
                <dd>
                  Hasta {space.capacity} personas, {formatSize(space.size)}
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Duración</dt>
                <dd>
                  De {formatDuration(space.minMinutes)} a {formatDuration(space.maxMinutes)}
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Equipamiento</dt>
                <dd>{space.equipment.map(({ name }) => name).join(', ')}</dd>
              </div>
              <div>
                <dt className="font-semibold">Cancelación</dt>
                <dd>Libre hasta {formatDuration(space.freeCancellationHours * 60)} antes</dd>
              </div>
            </dl>
          </div>
          <BookingPanel key={space.id} space={space} />
        </div>
      </div>
      <section className="page py-16 sm:py-24">
        <h2 className="title-2 mb-6">Mira cómo queda la sala</h2>
        <RoomViewer key={space.id} space={space} />
      </section>
    </div>
  );
}

export const Route = createLazyRoute('/salas/$id')({ component: SpacePage });

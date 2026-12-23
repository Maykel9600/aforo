import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { eventsQuery, spacesQuery, venuesQuery } from '../../api/queries.js';
import { Loading } from '../../ui/Loading.js';
import { ErrorNotice } from '../../ui/Notice.js';
import { Hero } from './Hero.js';
import { PeopleFit } from './PeopleFit.js';
import { VenueBand } from './VenueBand.js';

const EventCard = lazy(() =>
  import('../events/EventCard.js').then((module) => ({ default: module.EventCard })),
);

const RULES = [
  [
    'La hora que quieres está ocupada',
    'Te enseñamos los huecos más cercanos. También puedes apuntarte: si se libera, te la guardamos 15 minutos y te escribimos.',
  ],
  [
    'Dos personas reservan a la vez',
    'Solo una se la queda. La otra lo sabe al momento y ve alternativas; nadie se encuentra la sala ocupada al llegar.',
  ],
  [
    'Tienes que cancelar',
    'Cada sala dice hasta cuándo es libre. Si cancelas tarde tres veces en un mes, durante un tiempo solo podrás reservar con una semana de antelación.',
  ],
  [
    'La sala necesita limpieza',
    'Entre una reserva y la siguiente se deja un margen. Las horas que ves libres ya lo tienen en cuenta.',
  ],
] as const;

export function HomePage() {
  const venues = useQuery(venuesQuery);
  const spaces = useQuery(spacesQuery());
  const events = useInfiniteQuery(eventsQuery);
  const upcoming = events.data?.pages[0]?.items.slice(0, 3);
  const error = venues.error ?? spaces.error;

  return (
    <>
      <Hero venues={venues.data} spaces={spaces.data?.items} />
      {error ? (
        <div className="page py-10">
          <ErrorNotice error={error} />
        </div>
      ) : null}

      {spaces.data ? (
        <PeopleFit spaces={spaces.data.items} />
      ) : spaces.isPending ? (
        <Loading className="h-[36rem] rounded-none" />
      ) : null}

      <section>
        <div className="page py-20 sm:py-28">
          <h2 className="title-2 rise max-w-[18ch]">Tres edificios, cada uno con su carácter</h2>
        </div>
        {venues.isPending ? <Loading count={3} className="h-[40rem] rounded-none" /> : null}
        <div>
          {venues.data?.map((venue) => (
            <VenueBand
              key={venue.id}
              venue={venue}
              spaces={spaces.data?.items.filter(({ venueId }) => venueId === venue.id) ?? []}
            />
          ))}
        </div>
      </section>

      <section className="page py-20 sm:py-28">
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
          <h2 className="title-2">Próximos talleres y charlas</h2>
          <Link to="/talleres" className="link py-2">
            Verlos todos
          </Link>
        </div>
        <div className="mt-10">
          {upcoming ? (
            <Suspense fallback={<Loading count={2} className="h-96" />}>
              <ul className="grid gap-6 md:grid-cols-2">
                {upcoming.map((event, index) => (
                  <EventCard key={event.id} event={event} wide={index === 0} named={false} />
                ))}
              </ul>
            </Suspense>
          ) : events.error ? (
            <ErrorNotice error={events.error} />
          ) : (
            <Loading count={2} className="h-96" />
          )}
        </div>
      </section>

      <section className="bg-mint py-20 sm:py-28">
        <div className="page grid gap-x-14 gap-y-10 lg:grid-cols-[1fr_2fr]">
          <h2 className="title-2">Qué pasa si…</h2>
          <dl className="grid gap-x-14 gap-y-12 md:grid-cols-2">
            {RULES.map(([question, answer]) => (
              <div key={question} className="rise">
                <dt className="title-3 font-bold">{question}</dt>
                <dd className="mt-2 max-w-prose">{answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}

import { useInfiniteQuery } from '@tanstack/react-query';
import { createLazyRoute } from '@tanstack/react-router';
import { eventsQuery } from '../../api/queries.js';
import { ErrorNotice } from '../../ui/Notice.js';
import { Loading } from '../../ui/Loading.js';
import { More } from '../../ui/More.js';
import { PageHead } from '../../ui/PageHead.js';
import { EventCard } from './EventCard.js';

function EventsPage() {
  const query = useInfiniteQuery(eventsQuery);
  const events = query.data?.pages.flatMap(({ items }) => items);
  return (
    <>
      <PageHead title="Talleres y charlas">
        <p className="mt-5 max-w-prose text-xl">
          Los organiza cada sede. Reservas de una a cuatro plazas y puedes cancelar.
        </p>
      </PageHead>
      <div className="page py-12 sm:py-16">
        <h2 className="sr-only">Próximos</h2>
        {query.error ? <ErrorNotice error={query.error} /> : null}
        {query.isPending ? <Loading count={3} className="h-96" /> : null}
        {events?.length === 0 ? <p>Ahora mismo no hay nada programado.</p> : null}
        <ul className="grid gap-6">
          {events?.map((event, index) => (
            <EventCard key={event.id} event={event} wide priority={index === 0} />
          ))}
        </ul>
        <More query={query} />
      </div>
    </>
  );
}

export const Route = createLazyRoute('/talleres')({ component: EventsPage });

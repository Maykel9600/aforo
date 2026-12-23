import {
  bookingSchema,
  MAX_EVENT_SEATS,
  waitlistEntrySchema,
  type EventView,
} from '@aforo/contracts';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createLazyRoute, getRouteApi, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { ApiError, request } from '../../api/client.js';
import { useIdempotentMutation } from '../../api/idempotent.js';
import { eventQuery, meQuery, queryClient, venuesQuery } from '../../api/queries.js';
import { formatDuration, formatRange } from '../../lib/time.js';
import { eventPhoto } from '../../media/photos.js';
import { groundOf } from '../../ui/ground.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';
import { Photo } from '../../ui/Photo.js';
import { useNow } from '../../ui/useNow.js';
import { seatsText } from './EventCard.js';

const route = getRouteApi('/talleres/$id');

function SeatsPanel({ event }: { event: EventView }) {
  const { data: me } = useQuery(meQuery);
  const now = useNow(30_000);
  const [seats, setSeats] = useState(1);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['event', event.id] });
    void queryClient.invalidateQueries({ queryKey: ['events'] });
    void queryClient.invalidateQueries({ queryKey: ['bookings'] });
    void queryClient.invalidateQueries({ queryKey: ['waitlist'] });
  };
  const onError = (error: Error) => {
    if (!(error instanceof ApiError)) return;
    if (error.code === 'unauthenticated') void queryClient.invalidateQueries(meQuery);
    if (error.code === 'sold_out' || error.code === 'slot_available') refresh();
  };
  const book = useIdempotentMutation(
    (input: { seats: number }, idempotencyKey) =>
      request('POST', `/events/${event.id}/bookings`, bookingSchema, {
        body: input,
        idempotencyKey,
      }),
    { onSuccess: refresh, onError },
  );
  const wait = useIdempotentMutation(
    (input: { seats: number }, idempotencyKey) =>
      request('POST', '/waitlist', waitlistEntrySchema, {
        body: { kind: 'event', eventId: event.id, ...input },
        idempotencyKey,
      }),
    { onSuccess: refresh, onError },
  );

  if (book.isSuccess || wait.isSuccess) {
    return (
      <div className="appear rounded-2xl bg-sun p-6 text-ink" role="status">
        <h2 className="title-2">{book.isSuccess ? 'Plaza reservada' : 'Estás en la lista'}</h2>
        <p className="mt-3">
          {book.isSuccess
            ? 'Te hemos enviado los detalles por correo.'
            : 'Si se liberan plazas te escribiremos, y tendrás 15 minutos para aceptarlas.'}
        </p>
        <Link to="/reservas" className="btn mt-6 bg-ink text-white">
          Ver mis reservas
        </Link>
      </div>
    );
  }

  const closed = event.status === 'cancelled' || Date.parse(event.startsAt) <= now;
  const full = seats > event.seatsAvailable;
  const pending = book.isPending || wait.isPending;
  const error = book.error ?? wait.error;
  return (
    <section aria-label="Reservar plaza" className="panel rounded-2xl p-6 sm:p-7">
      <p className="text-xl font-semibold">{seatsText(event)}</p>
      <p className="text-soft">{event.capacity} plazas en total</p>
      {closed ? (
        <Notice tone="error">
          <p>
            {event.status === 'cancelled'
              ? 'La sede ha cancelado este evento.'
              : 'Este evento ya ha empezado.'}
          </p>
        </Notice>
      ) : (
        <div className="mt-5 grid gap-4">
          <fieldset>
            <legend className="mb-2 font-semibold">Plazas</legend>
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: MAX_EVENT_SEATS }, (_, index) => index + 1).map((option) => (
                <button
                  key={option}
                  type="button"
                  className="choice"
                  aria-pressed={seats === option}
                  onClick={() => {
                    setSeats(option);
                    book.reset();
                    wait.reset();
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
          </fieldset>
          {error ? <ErrorNotice error={error} safeToRepeat /> : null}
          {me === null ? (
            <Link
              to="/entrar"
              search={{ volver: `/talleres/${event.id}` }}
              className="btn btn-primary"
            >
              {full ? 'Entrar para que te avisemos' : 'Entrar para reservar'}
            </Link>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={pending || !me}
              onClick={() => {
                (full ? wait : book).mutate({ seats });
              }}
            >
              {pending
                ? 'Enviando…'
                : full
                  ? 'Apuntarme a la lista de espera'
                  : seats === 1
                    ? 'Reservar 1 plaza'
                    : `Reservar ${seats} plazas`}
            </button>
          )}
          {full && event.seatsAvailable > 0 ? (
            <p className="text-base text-soft">No quedan tantas juntas. Con menos, entras ya.</p>
          ) : null}
        </div>
      )}
    </section>
  );
}

function EventPage() {
  const { id } = route.useParams();
  const { data: event } = useSuspenseQuery(eventQuery(id));
  const { data: venues } = useQuery(venuesQuery);
  const photo = eventPhoto(event.title);
  return (
    <div
      className="ground"
      data-page-ground={groundOf(venues?.find(({ id: venueId }) => venueId === event.venue.id))}
    >
      <div className="page grid gap-x-12 gap-y-8 pt-8 pb-20 lg:grid-cols-[1fr_24rem]">
        <div className="min-w-0">
          <h1 className="title-1">{event.title}</h1>
          <p className="mt-4 text-xl">
            {formatRange(event.startsAt, event.endsAt, event.venue.timezone)}
          </p>
          <p className="mt-1">
            {event.space.name}, {event.venue.name}
          </p>
          {photo ? (
            <Photo
              photo={photo}
              priority
              sizes="(min-width: 1024px) 60vw, 92vw"
              transitionName={`foto-${event.id}`}
              className="mt-8 aspect-[3/2] rounded-2xl"
            />
          ) : null}
          <p className="mt-8 max-w-prose text-xl whitespace-pre-line">{event.description}</p>
          <p className="mt-4 max-w-prose">
            Puedes cancelar sin penalización hasta{' '}
            {formatDuration(event.freeCancellationHours * 60)} antes.
          </p>
        </div>
        <div className="lg:pt-2">
          <SeatsPanel key={event.id} event={event} />
        </div>
      </div>
    </div>
  );
}

export const Route = createLazyRoute('/talleres/$id')({ component: EventPage });

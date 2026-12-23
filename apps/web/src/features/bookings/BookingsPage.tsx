import { bookingSchema, type BookingView, type WaitlistEntryView } from '@aforo/contracts';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { createLazyRoute, getRouteApi, Link } from '@tanstack/react-router';
import { command, request } from '../../api/client.js';
import { useIdempotentMutation } from '../../api/idempotent.js';
import { bookingsQuery, queryClient, waitlistQuery } from '../../api/queries.js';
import { countSeats } from '../../lib/seats.js';
import { formatRange, formatShortDay, formatTime } from '../../lib/time.js';
import { ConfirmDialog } from '../../ui/ConfirmDialog.js';
import { Loading } from '../../ui/Loading.js';
import { More } from '../../ui/More.js';
import { ErrorNotice } from '../../ui/Notice.js';
import { PageHead } from '../../ui/PageHead.js';
import { useNow } from '../../ui/useNow.js';

const route = getRouteApi('/signed-in/reservas');
type Item = Pick<BookingView, 'event' | 'space' | 'venue' | 'seats' | 'startsAt' | 'endsAt'>;

const nameOf = ({ event, space }: Item) => event?.title ?? space.name;
const refresh = () => {
  void queryClient.invalidateQueries({ queryKey: ['bookings'] });
  void queryClient.invalidateQueries({ queryKey: ['waitlist'] });
  void queryClient.invalidateQueries({ queryKey: ['availability'] });
  void queryClient.invalidateQueries({ queryKey: ['events'] });
  void queryClient.invalidateQueries({ queryKey: ['event'] });
};

function Summary({ item }: { item: Item }) {
  return (
    <div className="min-w-0">
      <h3 className="title-3 [overflow-wrap:anywhere]">
        {item.event ? (
          <Link to="/talleres/$id" params={{ id: item.event.id }} className="hover:underline">
            {nameOf(item)}
          </Link>
        ) : (
          <Link to="/salas/$id" params={{ id: item.space.id }} className="hover:underline">
            {nameOf(item)}
          </Link>
        )}
      </h3>
      <p>{formatRange(item.startsAt, item.endsAt, item.venue.timezone)}</p>
      <p className="text-soft">
        {item.event ? `${item.space.name}, ` : ''}
        {item.venue.name}, {countSeats(item)}
      </p>
    </div>
  );
}

function BookingRow({ booking }: { booking: BookingView }) {
  const now = useNow(60_000);
  const { timezone } = booking.venue;
  const cancel = useMutation({
    mutationFn: () => request('POST', `/bookings/${booking.id}/cancel`, bookingSchema),
    onSettled: refresh,
  });
  const free = Date.parse(booking.freeCancellationUntil) > now;
  const active = booking.status === 'confirmed' && Date.parse(booking.startsAt) > now;
  return (
    <li className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <Summary item={booking} />
        {active ? (
          <ConfirmDialog
            trigger={cancel.isPending ? 'Cancelando…' : 'Cancelar'}
            about={`${nameOf(booking)}, ${formatShortDay(booking.startsAt, timezone)}`}
            title={`¿Cancelar ${nameOf(booking)}?`}
            confirm="Cancelar la reserva"
            pending={cancel.isPending}
            onConfirm={() => {
              cancel.mutate();
            }}
          >
            <p>{formatRange(booking.startsAt, booking.endsAt, timezone)}.</p>
            <p className="mt-2">
              {free
                ? 'Todavía puedes hacerlo sin penalización.'
                : 'Ha pasado el plazo: contará como cancelación tardía. Con tres en un mes solo podrás reservar con una semana de antelación.'}
            </p>
          </ConfirmDialog>
        ) : null}
      </div>
      {active ? (
        <p className="text-base text-soft">
          {free
            ? `Cancelación libre hasta el ${formatShortDay(booking.freeCancellationUntil, timezone).toLowerCase()} a las ${formatTime(booking.freeCancellationUntil, timezone)}`
            : 'Cancelar ahora cuenta como cancelación tardía'}
        </p>
      ) : null}
      {booking.status === 'cancelled' ? (
        <p className="font-semibold text-clay">
          Cancelada{booking.lateCancellation ? ' fuera de plazo' : ''}
        </p>
      ) : null}
      {cancel.error ? <ErrorNotice error={cancel.error} /> : null}
    </li>
  );
}

const WAITLIST_STATUS: Record<WaitlistEntryView['status'], string> = {
  waiting: 'En espera. Te escribiremos si se libera.',
  offered: '',
  accepted: 'Aceptada',
  expired: 'La oferta caducó',
  cancelled: 'Ya no esperas',
};

function WaitlistRow({ entry }: { entry: WaitlistEntryView }) {
  const now = useNow(1000);
  const accept = useIdempotentMutation(
    (input: { id: string }, idempotencyKey) =>
      request('POST', `/waitlist/${input.id}/accept`, bookingSchema, { idempotencyKey }),
    { onSettled: refresh },
  );
  const leave = useMutation({
    mutationFn: () => command('DELETE', `/waitlist/${entry.id}`),
    onSettled: refresh,
  });
  const seconds = entry.offerExpiresAt
    ? Math.max(0, Math.floor((Date.parse(entry.offerExpiresAt) - now) / 1000))
    : 0;
  const offered = entry.status === 'offered' && seconds > 0;
  const error = accept.error ?? leave.error;
  return (
    <li className={offered ? 'rounded-xl bg-mint p-5' : ''}>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div>
          {offered ? (
            <p className="mb-2 font-semibold text-green">
              Es tuya si la aceptas. Quedan{' '}
              <span className="tabular-nums" role="timer">
                {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
              </span>
            </p>
          ) : null}
          <Summary item={entry} />
          {offered ? null : (
            <p className="mt-1 text-soft">
              {entry.status === 'offered' ? WAITLIST_STATUS.expired : WAITLIST_STATUS[entry.status]}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {offered ? (
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={accept.isPending}
              onClick={() => {
                accept.mutate({ id: entry.id });
              }}
            >
              {accept.isPending ? 'Aceptando…' : 'Aceptar'}
            </button>
          ) : null}
          {entry.status === 'waiting' || offered ? (
            <button
              type="button"
              className="btn btn-quiet btn-small"
              disabled={leave.isPending}
              onClick={() => {
                leave.mutate();
              }}
            >
              {offered ? 'No la quiero' : 'Dejar de esperar'}
            </button>
          ) : null}
        </div>
      </div>
      {error ? <ErrorNotice error={error} safeToRepeat /> : null}
    </li>
  );
}

function BookingsPage() {
  const { ver } = route.useSearch();
  const when = ver === 'pasadas' ? 'past' : 'upcoming';
  const bookings = useInfiniteQuery(bookingsQuery(when));
  const waitlist = useQuery(waitlistQuery);
  const items = bookings.data?.pages.flatMap((page) => page.items);
  const waiting = waitlist.data?.filter(
    ({ status }) => status === 'waiting' || status === 'offered',
  );

  return (
    <>
      <PageHead title="Mis reservas" />
      <div className="page py-12">
        <div className="grid gap-16 lg:grid-cols-[3fr_2fr]">
          <section>
            <h2 className="sr-only">Reservas</h2>
            <nav aria-label="Periodo" className="mb-8 flex gap-2">
              <Link
                to="/reservas"
                search={{}}
                activeOptions={{ exact: true, includeSearch: true }}
                className="choice inline-flex items-center px-4"
              >
                Próximas
              </Link>
              <Link
                to="/reservas"
                search={{ ver: 'pasadas' }}
                className="choice inline-flex items-center px-4"
              >
                Pasadas
              </Link>
            </nav>
            {bookings.error ? <ErrorNotice error={bookings.error} /> : null}
            {bookings.isPending ? <Loading count={3} className="h-20" /> : null}
            {items?.length === 0 ? (
              <div className="panel rounded-2xl p-8">
                <p className="title-3 font-bold">
                  {when === 'upcoming'
                    ? 'No tienes nada reservado'
                    : 'Aquí verás tus reservas pasadas'}
                </p>
                <Link to="/salas" className="btn btn-primary mt-5">
                  Buscar sala
                </Link>
              </div>
            ) : null}
            <ul className="grid gap-9">
              {items?.map((booking) => (
                <BookingRow key={booking.id} booking={booking} />
              ))}
            </ul>
            <More query={bookings} />
          </section>
          <section>
            <h2 className="title-2">Lista de espera</h2>
            <div className="mt-5">
              {waitlist.error ? <ErrorNotice error={waitlist.error} /> : null}
              {waitlist.isPending ? <Loading className="h-20" /> : null}
              {waiting?.length === 0 ? (
                <p className="text-soft">
                  No esperas nada. Si una hora está ocupada, puedes pedir que te avisemos desde la
                  propia sala.
                </p>
              ) : null}
              <ul className="grid gap-8">
                {waiting?.map((entry) => (
                  <WaitlistRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

export const Route = createLazyRoute('/signed-in/reservas')({ component: BookingsPage });

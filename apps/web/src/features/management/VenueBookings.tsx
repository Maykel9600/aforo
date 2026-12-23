import { bookingSchema, type VenueBookingView, type VenueView } from '@aforo/contracts';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { request } from '../../api/client.js';
import { venueBookingsQuery } from '../../api/queries.js';
import { countSeats } from '../../lib/seats.js';
import { formatRange, formatShortDay, formatTimeRange } from '../../lib/time.js';
import { ConfirmDialog } from '../../ui/ConfirmDialog.js';
import { Loading } from '../../ui/Loading.js';
import { More } from '../../ui/More.js';
import { ErrorNotice } from '../../ui/Notice.js';
import { refreshSchedule } from './refresh.js';

function BookingLine({
  booking,
  venueId,
  past,
}: {
  booking: VenueBookingView;
  venueId: string;
  past: boolean;
}) {
  const cancel = useMutation({
    mutationFn: () => request('POST', `/bookings/${booking.id}/cancel`, bookingSchema),
    onSettled: () => {
      refreshSchedule(venueId);
    },
  });
  const { timezone } = booking.venue;
  const what = booking.event?.title ?? booking.space.name;
  const active = booking.status === 'confirmed' && !past;
  return (
    <li className="grid grid-cols-[1fr_auto] items-start gap-x-6 gap-y-1 md:grid-cols-[9rem_1fr_1.4fr_7rem]">
      <div>
        <span className="block font-semibold">{formatShortDay(booking.startsAt, timezone)}</span>
        <span className="text-soft tabular-nums">
          {formatTimeRange(booking.startsAt, booking.endsAt, timezone)}
        </span>
      </div>
      <div className="col-start-1 md:col-start-auto">
        <span className="block font-semibold">{what}</span>
        <span className="text-soft">{countSeats(booking)}</span>
      </div>
      <div className="col-start-1 [overflow-wrap:anywhere] md:col-start-auto">
        <span className="block">{booking.user.displayName}</span>
        <span className="text-soft">{booking.user.email}</span>
      </div>
      <div className="col-start-2 row-start-1 text-right md:col-start-4">
        {active ? (
          <ConfirmDialog
            trigger="Cancelar"
            about={`${booking.user.displayName}, ${formatShortDay(booking.startsAt, timezone)}`}
            title={`¿Cancelar la reserva de ${booking.user.displayName}?`}
            confirm="Cancelar la reserva"
            pending={cancel.isPending}
            onConfirm={() => {
              cancel.mutate();
            }}
          >
            <p>
              {what}. {formatRange(booking.startsAt, booking.endsAt, timezone)}.
            </p>
            <p className="mt-2">Recibirá un correo. No le contará como cancelación tardía.</p>
          </ConfirmDialog>
        ) : null}
        {booking.status === 'cancelled' ? <span className="text-clay">Cancelada</span> : null}
        {cancel.error ? <ErrorNotice error={cancel.error} /> : null}
      </div>
    </li>
  );
}

export function VenueBookings({ venue }: { venue: VenueView }) {
  const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming');
  const bookings = useInfiniteQuery(venueBookingsQuery(venue.id, when));
  const items = bookings.data?.pages.flatMap((page) => page.items);
  return (
    <>
      <div role="group" aria-label="Periodo" className="mb-6 flex gap-2">
        {(['upcoming', 'past'] as const).map((option) => (
          <button
            key={option}
            type="button"
            className="choice px-4"
            aria-pressed={when === option}
            onClick={() => {
              setWhen(option);
            }}
          >
            {option === 'upcoming' ? 'Próximas' : 'Pasadas'}
          </button>
        ))}
      </div>
      {bookings.error ? <ErrorNotice error={bookings.error} /> : null}
      {bookings.isPending ? <Loading count={5} className="h-14" /> : null}
      {items?.length === 0 ? <p className="text-soft">No hay reservas.</p> : null}
      {items && items.length > 0 ? (
        <ul className="grid gap-8 md:gap-5">
          {items.map((booking) => (
            <BookingLine
              key={booking.id}
              booking={booking}
              venueId={venue.id}
              past={when === 'past'}
            />
          ))}
        </ul>
      ) : null}
      <More query={bookings} />
    </>
  );
}

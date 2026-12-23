import {
  bookingSchema,
  waitlistEntrySchema,
  type BookingView,
  type Slot,
  type SpaceDetailView,
} from '@aforo/contracts';
import { useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState } from 'react';
import { ApiError, request } from '../../api/client.js';
import { useIdempotentMutation } from '../../api/idempotent.js';
import { availabilityQuery, meQuery, queryClient } from '../../api/queries.js';
import { durations, slotOptions } from '../../lib/slots.js';
import {
  addDays,
  describeDate,
  differsFromViewer,
  formatDate,
  formatDuration,
  formatRange,
  formatTime,
  formatTimeRange,
  localDate,
} from '../../lib/time.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';
import { useNow } from '../../ui/useNow.js';

const route = getRouteApi('/salas/$id');
const WEEK = 7;
const MAX_WEEKS = 13;

const weekOf = (date: string, today: string): number => {
  const days = (Date.parse(date) - Date.parse(today)) / 86_400_000;
  return Math.min(MAX_WEEKS - 1, Math.max(0, Math.floor(days / WEEK)));
};

export function BookingPanel({ space }: { space: SpaceDetailView }) {
  const { timezone } = space.venue;
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const now = useNow(60_000);
  const today = localDate(new Date(now), timezone);
  const headingId = useId();
  const [week, setWeek] = useState(() => (search.dia ? weekOf(search.dia, today) : 0));
  const [done, setDone] = useState<BookingView | null>(null);

  const people = search.personas ?? Math.min(4, space.capacity);
  const minutes = Math.min(
    Math.max(search.minutos ?? Math.max(60, space.minMinutes), space.minMinutes),
    space.maxMinutes,
  );
  const from = addDays(today, week * WEEK);
  const { data, error, isPending } = useQuery(availabilityQuery(space.id, from, WEEK));

  const optionsOf = (date: string | undefined) => {
    const day = data?.days.find((candidate) => candidate.date === date);
    return day && data ? slotOptions(day, { minutes, bufferMinutes: data.bufferMinutes, now }) : [];
  };
  // Sin día elegido se propone el primero con hueco.
  const firstFree = data?.days.find(({ date }) => optionsOf(date).some(({ free }) => free))?.date;
  const inWeek = data?.days.some(({ date }) => date === search.dia);
  const day = inWeek ? search.dia : firstFree;
  const options = optionsOf(day);
  const chosen = options.find(({ startsAt }) => startsAt === search.hora);

  const update = (change: Partial<typeof search>) =>
    void navigate({
      search: (current) => ({ ...current, ...change }),
      replace: true,
      resetScroll: false,
    });

  if (done) {
    return (
      <Confirmation
        booking={done}
        onAgain={() => {
          setDone(null);
          update({ hora: undefined });
        }}
      />
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className="panel self-start rounded-2xl p-5 sm:p-6 lg:sticky lg:top-6"
    >
      <h2 id={headingId} className="title-3">
        Reservar
      </h2>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="labelled font-semibold">
          Personas
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={space.capacity}
            className="field font-normal"
            value={Number.isNaN(people) ? '' : people}
            onChange={(event) => {
              const value = event.target.valueAsNumber;
              if (value >= 1) update({ personas: Math.min(Math.floor(value), space.capacity) });
            }}
          />
        </label>
        <label className="labelled font-semibold">
          Duración
          <select
            className="field font-normal"
            value={minutes}
            onChange={(event) => {
              update({ minutos: Number(event.target.value) });
            }}
          >
            {durations(space.minMinutes, space.maxMinutes).map((option) => (
              <option key={option} value={option}>
                {formatDuration(option)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-5 flex items-center justify-between gap-2">
        <h3 className="font-semibold">Día</h3>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-quiet btn-small"
            disabled={week === 0}
            onClick={() => {
              setWeek(week - 1);
              update({ dia: undefined, hora: undefined });
            }}
          >
            Antes
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-small"
            disabled={week === MAX_WEEKS - 1}
            onClick={() => {
              setWeek(week + 1);
              update({ dia: undefined, hora: undefined });
            }}
          >
            Después
          </button>
        </div>
      </div>
      <div role="group" aria-label="Día" className="mt-2 grid grid-cols-7 gap-1.5">
        {Array.from({ length: WEEK }, (_, offset) => addDays(from, offset)).map((date) => {
          const { weekday, day: number, month } = describeDate(date);
          const open = data?.days.find((candidate) => candidate.date === date)?.open.length !== 0;
          return (
            <button
              key={date}
              type="button"
              className="choice grid place-content-center py-1.5 text-center"
              aria-pressed={date === day}
              disabled={!data || !open}
              onClick={() => {
                update({ dia: date, hora: undefined });
              }}
            >
              <span className="sr-only">
                {formatDate(date)}
                {open ? '' : ', cerrado'}
              </span>
              <span aria-hidden>
                <span className="block text-sm leading-tight font-normal">{weekday}</span>
                <span className="block text-lg leading-tight">{number}</span>
                <span className="block text-sm leading-tight font-normal">{month}</span>
              </span>
            </button>
          );
        })}
      </div>

      <h3 className="mt-5 font-semibold">
        Hora de inicio{day ? <span className="sr-only">, {formatDate(day)}</span> : null}
      </h3>
      {data && differsFromViewer(new Date(now).toISOString(), timezone) ? (
        <p className="text-base text-soft">
          Hora local de {space.venue.name}, distinta de la tuya.
        </p>
      ) : null}
      {/* Alto fijo: cambiar de día no mueve lo que hay debajo. */}
      <div className="mt-2 h-64 overflow-y-auto overscroll-contain rounded-lg p-1 -m-1">
        {error ? <ErrorNotice error={error} /> : null}
        {isPending ? (
          <div role="status">
            <span className="sr-only">Cargando horas…</span>
            <div aria-hidden className="skeleton h-60" />
          </div>
        ) : null}
        {data && options.length === 0 ? (
          <p className="py-6 text-soft">
            {day
              ? 'No quedan horas para esa duración. Prueba con otra o con otro día.'
              : 'Esta semana no quedan huecos. Prueba con la siguiente.'}
          </p>
        ) : null}
        <div role="group" aria-label="Hora de inicio" className="grid grid-cols-4 gap-1.5">
          {options.map((option) => (
            <button
              key={option.startsAt}
              type="button"
              className={`choice ${option.free ? '' : 'choice-taken'}`}
              aria-pressed={option.startsAt === chosen?.startsAt}
              onClick={() => {
                update({ dia: day, hora: option.startsAt });
              }}
            >
              <span>{formatTime(option.startsAt, timezone)}</span>
              {option.free ? null : <span className="sr-only">, ocupada</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5" aria-live="polite">
        {chosen ? (
          <ChosenSlot
            key={`${chosen.startsAt}|${chosen.endsAt}|${chosen.free ? 'libre' : 'ocupada'}`}
            space={space}
            slot={chosen}
            free={chosen.free}
            people={people}
            nearby={options.filter(({ free }) => free)}
            onPick={(slot) => {
              update({ hora: slot.startsAt });
            }}
            onDone={setDone}
          />
        ) : (
          <p className="text-soft">
            Elige una hora. Las tachadas están ocupadas: en ellas puedes pedir que te avisemos.
          </p>
        )}
      </div>
    </section>
  );
}

const distance = (a: Slot, b: Slot) => Math.abs(Date.parse(a.startsAt) - Date.parse(b.startsAt));

function ChosenSlot({
  space,
  slot,
  free,
  people,
  nearby,
  onPick,
  onDone,
}: {
  space: SpaceDetailView;
  slot: Slot;
  free: boolean;
  people: number;
  nearby: Slot[];
  onPick: (slot: Slot) => void;
  onDone: (booking: BookingView) => void;
}) {
  const { timezone } = space.venue;
  const { data: me } = useQuery(meQuery);
  const search = route.useSearch();
  const body = {
    spaceId: space.id,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    attendees: people,
  };
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['availability', space.id] });
  const onError = (error: Error) => {
    if (!(error instanceof ApiError)) return;
    if (error.code === 'unauthenticated') void queryClient.invalidateQueries(meQuery);
    // Se ha adelantado alguien: la agenda en pantalla ya no vale.
    if (error.code === 'slot_taken' || error.code === 'slot_available') void refresh();
  };
  const book = useIdempotentMutation(
    (input: typeof body, idempotencyKey) =>
      request('POST', '/bookings', bookingSchema, { body: input, idempotencyKey }),
    {
      onSuccess: (booking) => {
        onDone(booking);
        void refresh();
        void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      },
      onError,
    },
  );
  const wait = useIdempotentMutation(
    (input: typeof body, idempotencyKey) =>
      request('POST', '/waitlist', waitlistEntrySchema, {
        body: { kind: 'space', ...input },
        idempotencyKey,
      }),
    {
      onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['waitlist'] }),
      onError,
    },
  );

  const conflict = book.error instanceof ApiError && book.error.code === 'slot_taken';
  const alternatives =
    conflict && book.error instanceof ApiError && book.error.alternatives.length > 0
      ? book.error.alternatives
      : nearby
          .toSorted((a, b) => distance(a, slot) - distance(b, slot))
          .slice(0, 3)
          .toSorted((a, b) => a.startsAt.localeCompare(b.startsAt));
  const taken = !free || conflict;
  const pending = book.isPending || wait.isPending;

  return (
    <div className="appear grid gap-4">
      <p className="text-lg font-semibold">{formatRange(slot.startsAt, slot.endsAt, timezone)}</p>

      {taken ? (
        <div className="grid gap-3">
          <p role={conflict ? 'alert' : undefined}>
            {conflict ? 'Alguien acaba de reservar esta franja.' : 'Esta franja está ocupada.'}
            {alternatives.length > 0 ? ' Cerca hay hueco:' : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            {alternatives.map((option) => (
              <button
                key={option.startsAt}
                type="button"
                className="btn btn-quiet btn-small tabular-nums"
                onClick={() => {
                  onPick(option);
                }}
              >
                {formatTimeRange(option.startsAt, option.endsAt, timezone)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {book.error && !conflict ? <ErrorNotice error={book.error} safeToRepeat /> : null}
      {wait.error ? <ErrorNotice error={wait.error} safeToRepeat /> : null}

      {wait.isSuccess ? (
        <Notice tone="success" title="Te avisaremos por correo si se libera">
          <p>
            Tendrás 15 minutos para aceptarla. Puedes verlo en{' '}
            <Link to="/reservas" className="link">
              Mis reservas
            </Link>
            .
          </p>
        </Notice>
      ) : me === null ? (
        <div className="grid gap-2">
          <Link
            to="/entrar"
            search={{
              volver: `/salas/${space.id}?${new URLSearchParams({
                dia: search.dia ?? '',
                hora: slot.startsAt,
                personas: String(people),
                minutos: String((Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / 60_000),
              }).toString()}`,
            }}
            className="btn btn-primary"
          >
            {taken ? 'Entrar para que te avisemos' : 'Entrar y reservar'}
          </Link>
          <p className="text-base text-soft">Volverás aquí con la misma hora elegida.</p>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending || !me}
          onClick={() => {
            if (taken) wait.mutate(body);
            else book.mutate(body);
          }}
        >
          {pending
            ? 'Enviando…'
            : taken
              ? 'Avisarme si se libera'
              : `Reservar para ${people === 1 ? '1 persona' : `${people} personas`}`}
        </button>
      )}
    </div>
  );
}

function Confirmation({ booking, onAgain }: { booking: BookingView; onAgain: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { timezone } = booking.venue;
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const free = Date.parse(booking.freeCancellationUntil) > Date.parse(booking.createdAt);
  return (
    <section className="appear self-start rounded-2xl bg-sun p-6 text-ink lg:sticky lg:top-6">
      <h2 ref={heading} tabIndex={-1} className="title-2 outline-none">
        Reserva confirmada
      </h2>
      <p className="mt-4 text-xl font-semibold">{booking.space.name}</p>
      <p>
        {formatRange(booking.startsAt, booking.endsAt, timezone)}, para{' '}
        {booking.seats === 1 ? '1 persona' : `${booking.seats} personas`}.
      </p>
      <p className="mt-4">
        {free
          ? `Puedes cancelarla sin penalización hasta el ${formatRange(
              booking.freeCancellationUntil,
              booking.freeCancellationUntil,
              timezone,
            )
              .replace(/, de .*/, '')
              .toLowerCase()} a las ${formatTime(booking.freeCancellationUntil, timezone)}.`
          : 'Al ser tan pronto, cancelarla contará como cancelación tardía.'}
      </p>
      <p className="mt-2">Te hemos enviado los detalles por correo.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/reservas" className="btn bg-ink text-white">
          Ver mis reservas
        </Link>
        <button
          type="button"
          className="btn shadow-[inset_0_0_0_1.5px_currentColor]"
          onClick={onAgain}
        >
          Reservar otra hora
        </button>
      </div>
    </section>
  );
}

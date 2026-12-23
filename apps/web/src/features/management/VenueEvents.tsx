import { eventSchema, type EventView, type SpaceView, type VenueView } from '@aforo/contracts';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { request } from '../../api/client.js';
import { eventsQuery } from '../../api/queries.js';
import { formatRange } from '../../lib/time.js';
import { ConfirmDialog } from '../../ui/ConfirmDialog.js';
import { readText, SelectField, TextArea, TextField } from '../../ui/Field.js';
import { Loading } from '../../ui/Loading.js';
import { More } from '../../ui/More.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';
import { refreshSchedule } from './refresh.js';
import { RangeFields, FormError, readRange } from './RangeForm.js';

function EventLine({ event }: { event: EventView }) {
  const cancel = useMutation({
    mutationFn: () => request('POST', `/events/${event.id}/cancel`, eventSchema),
    onSettled: () => {
      refreshSchedule(event.venue.id);
    },
  });
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
      <div>
        <h3 className="title-3">
          <Link to="/talleres/$id" params={{ id: event.id }} className="hover:underline">
            {event.title}
          </Link>
        </h3>
        <p>{formatRange(event.startsAt, event.endsAt, event.venue.timezone)}</p>
        <p className="text-soft">
          {event.space.name}. Ocupadas {event.capacity - event.seatsAvailable} de {event.capacity}{' '}
          plazas.
        </p>
      </div>
      <ConfirmDialog
        trigger="Cancelar evento"
        about={event.title}
        title={`¿Cancelar ${event.title}?`}
        confirm="Cancelar el evento"
        pending={cancel.isPending}
        onConfirm={() => {
          cancel.mutate();
        }}
      >
        <p>
          Se cancelarán también sus reservas y se avisará por correo a cada persona. No se puede
          deshacer.
        </p>
      </ConfirmDialog>
      {cancel.error ? <ErrorNotice error={cancel.error} /> : null}
    </li>
  );
}

export function VenueEvents({ venue, spaces }: { venue: VenueView; spaces: SpaceView[] }) {
  const events = useInfiniteQuery(eventsQuery);
  const own = events.data?.pages
    .flatMap(({ items }) => items)
    .filter((event) => event.venue.id === venue.id);
  const create = useMutation({
    mutationFn: (data: FormData) =>
      Promise.resolve().then(() =>
        request('POST', `/spaces/${readText(data, 'space')}/events`, eventSchema, {
          body: {
            title: readText(data, 'title'),
            description: readText(data, 'description'),
            capacity: Number(readText(data, 'capacity')),
            ...readRange(data, venue),
          },
        }),
      ),
    onSuccess: () => {
      refreshSchedule(venue.id);
    },
  });
  return (
    <div className="grid gap-14 lg:grid-cols-[3fr_2fr]">
      <section>
        <h2 className="title-2 mb-6">Programados</h2>
        {events.error ? <ErrorNotice error={events.error} /> : null}
        {events.isPending ? <Loading count={2} className="h-20" /> : null}
        {own?.length === 0 ? <p className="text-soft">No hay eventos próximos.</p> : null}
        <ul className="grid gap-8">
          {own?.map((event) => (
            <EventLine key={event.id} event={event} />
          ))}
        </ul>
        <More query={events} />
      </section>
      <section>
        <h2 className="title-2 mb-6">Nuevo evento</h2>
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            create.mutate(new FormData(form), {
              onSuccess: () => {
                form.reset();
              },
            });
          }}
        >
          <TextField
            label="Título"
            name="title"
            minLength={3}
            maxLength={120}
            required
            error={create.error}
          />
          <TextArea
            label="Descripción"
            name="description"
            rows={3}
            maxLength={2000}
            error={create.error}
          />
          <SelectField label="Sala" name="space" required>
            {spaces.map(({ id, name, capacity }) => (
              <option key={id} value={id}>
                {name} (hasta {capacity})
              </option>
            ))}
          </SelectField>
          <RangeFields venue={venue} error={create.error} />
          <TextField
            label="Plazas"
            name="capacity"
            type="number"
            min={1}
            max={Math.max(1, ...spaces.map(({ capacity }) => capacity))}
            required
            error={create.error}
          />
          <FormError error={create.error} />
          {create.isSuccess ? <Notice tone="success" title="Evento publicado" /> : null}
          <button type="submit" className="btn btn-primary" disabled={create.isPending}>
            {create.isPending ? 'Publicando…' : 'Publicar evento'}
          </button>
        </form>
      </section>
    </div>
  );
}

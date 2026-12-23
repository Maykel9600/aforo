import { maintenanceSchema, type SpaceView, type VenueView } from '@aforo/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { command, request } from '../../api/client.js';
import { maintenanceQuery, queryClient } from '../../api/queries.js';
import { formatRange, formatShortDay } from '../../lib/time.js';
import { readText, SelectField, TextField } from '../../ui/Field.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';
import { refreshSchedule } from './refresh.js';
import { RangeFields, FormError, readRange } from './RangeForm.js';

function SpaceMaintenance({ venue, space }: { venue: VenueView; space: SpaceView }) {
  const blocks = useQuery(maintenanceQuery(space.id));
  const remove = useMutation({
    mutationFn: (id: string) => command('DELETE', `/spaces/${space.id}/maintenance/${id}`),
    onSettled: () => {
      refreshSchedule(venue.id);
      void queryClient.invalidateQueries({ queryKey: ['maintenance', space.id] });
    },
  });
  return (
    <section>
      <h3 className="title-3">{space.name}</h3>
      {blocks.error ? <ErrorNotice error={blocks.error} /> : null}
      {remove.error ? <ErrorNotice error={remove.error} /> : null}
      {blocks.data?.length === 0 ? <p className="mt-1 text-soft">Sin bloqueos.</p> : null}
      <ul className="mt-2 grid gap-4">
        {blocks.data?.map((block) => (
          <li key={block.id} className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p>{formatRange(block.startsAt, block.endsAt, venue.timezone)}</p>
              {block.note ? <p className="text-soft">{block.note}</p> : null}
            </div>
            <button
              type="button"
              className="btn btn-quiet btn-small"
              aria-label={`Quitar: ${space.name}, ${formatShortDay(block.startsAt, venue.timezone)}`}
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(block.id);
              }}
            >
              Quitar
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Maintenance({ venue, spaces }: { venue: VenueView; spaces: SpaceView[] }) {
  const create = useMutation({
    mutationFn: (data: FormData) =>
      Promise.resolve().then(() =>
        request('POST', `/spaces/${readText(data, 'space')}/maintenance`, maintenanceSchema, {
          body: { note: readText(data, 'note'), ...readRange(data, venue) },
        }),
      ),
    onSuccess: () => {
      refreshSchedule(venue.id);
      void queryClient.invalidateQueries({ queryKey: ['maintenance'] });
    },
  });
  return (
    <div className="grid gap-14 lg:grid-cols-[3fr_2fr]">
      <section className="grid content-start gap-8">
        <h2 className="title-2">Salas bloqueadas</h2>
        {spaces.map((space) => (
          <SpaceMaintenance key={space.id} venue={venue} space={space} />
        ))}
      </section>
      <section>
        <h2 className="title-2 mb-6">Bloquear una sala</h2>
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
          <SelectField label="Sala" name="space" required>
            {spaces.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
          <RangeFields venue={venue} error={create.error} />
          <TextField
            label="Motivo"
            name="note"
            maxLength={500}
            hint="Solo lo ve el equipo gestor."
            error={create.error}
          />
          <FormError error={create.error} />
          {create.isSuccess ? <Notice tone="success" title="Sala bloqueada" /> : null}
          <button type="submit" className="btn btn-primary" disabled={create.isPending}>
            {create.isPending ? 'Bloqueando…' : 'Bloquear'}
          </button>
        </form>
      </section>
    </div>
  );
}

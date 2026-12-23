import { type VenueView } from '@aforo/contracts';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { command } from '../../api/client.js';
import { managersQuery, queryClient, usersQuery } from '../../api/queries.js';
import { readText, SelectField } from '../../ui/Field.js';
import { Loading } from '../../ui/Loading.js';
import { ErrorNotice } from '../../ui/Notice.js';

export function Managers({ venue, isAdmin }: { venue: VenueView; isAdmin: boolean }) {
  const managers = useQuery(managersQuery(venue.id));
  const users = useInfiniteQuery({ ...usersQuery, enabled: isAdmin });
  const change = useMutation({
    mutationFn: ({ userId, add }: { userId: string; add: boolean }) =>
      command(add ? 'PUT' : 'DELETE', `/venues/${venue.id}/managers/${userId}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['venue', venue.id] }),
  });
  const current = new Set(managers.data?.map(({ userId }) => userId));
  const candidates = users.data?.pages
    .flatMap(({ items }) => items)
    .filter(({ id, active }) => active && !current.has(id));
  return (
    <div className="grid max-w-3xl gap-10">
      <section>
        <h2 className="title-2 mb-6">Gestionan {venue.name}</h2>
        {managers.error ? <ErrorNotice error={managers.error} /> : null}
        {managers.isPending ? <Loading className="h-16" /> : null}
        <ul className="grid gap-5">
          {managers.data?.map(({ userId, displayName, email }) => (
            <li key={userId} className="flex flex-wrap items-center justify-between gap-3">
              <div className="[overflow-wrap:anywhere]">
                <p className="font-semibold">{displayName}</p>
                <p className="text-soft">{email}</p>
              </div>
              {isAdmin ? (
                <button
                  type="button"
                  className="btn btn-quiet btn-small"
                  aria-label={`Quitar a ${displayName}`}
                  disabled={change.isPending}
                  onClick={() => {
                    change.mutate({ userId, add: false });
                  }}
                >
                  Quitar
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      {change.error ? <ErrorNotice error={change.error} /> : null}
      {isAdmin ? (
        <form
          className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            change.mutate({
              userId: readText(new FormData(event.currentTarget), 'user'),
              add: true,
            });
          }}
        >
          <SelectField label="Añadir a" name="user" required>
            <option value="">Elige una persona</option>
            {candidates?.map(({ id, displayName, email }) => (
              <option key={id} value={id}>
                {displayName} ({email})
              </option>
            ))}
          </SelectField>
          <button type="submit" className="btn btn-primary" disabled={change.isPending}>
            Añadir
          </button>
        </form>
      ) : (
        <p className="text-soft">Solo la administración puede cambiar el equipo.</p>
      )}
    </div>
  );
}

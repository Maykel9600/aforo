import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { command } from '../../api/client.js';
import { queryClient, usersQuery } from '../../api/queries.js';
import { ConfirmDialog } from '../../ui/ConfirmDialog.js';
import { Loading } from '../../ui/Loading.js';
import { More } from '../../ui/More.js';
import { ErrorNotice } from '../../ui/Notice.js';

export function Users({ myId }: { myId: string }) {
  const users = useInfiniteQuery(usersQuery);
  const change = useMutation({
    mutationFn: ({ id, role }: { id: string; role: 'member' | 'admin' }) =>
      command('PUT', `/users/${id}/role`, { body: { role } }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });
  return (
    <section className="max-w-3xl">
      <h2 className="title-2 mb-6">Usuarios</h2>
      {users.error ? <ErrorNotice error={users.error} /> : null}
      {change.error ? <ErrorNotice error={change.error} /> : null}
      {users.isPending ? <Loading count={5} className="h-14" /> : null}
      <ul className="grid gap-5">
        {users.data?.pages
          .flatMap(({ items }) => items)
          .map(({ id, displayName, email, role, active }) => (
            <li key={id} className="flex flex-wrap items-center justify-between gap-3">
              <div className="[overflow-wrap:anywhere]">
                <p className="font-semibold">
                  {displayName}
                  {active ? '' : ' (inactiva)'}
                </p>
                <p className="text-soft">
                  {email}, {role === 'admin' ? 'administración' : 'sin permisos especiales'}
                </p>
              </div>
              {id === myId ? null : (
                <ConfirmDialog
                  trigger={role === 'admin' ? 'Quitar administración' : 'Dar administración'}
                  about={displayName}
                  title={`¿Cambiar los permisos de ${displayName}?`}
                  confirm="Cambiar permisos"
                  pending={change.isPending}
                  onConfirm={() => {
                    change.mutate({ id, role: role === 'admin' ? 'member' : 'admin' });
                  }}
                >
                  <p>
                    {role === 'admin'
                      ? 'Dejará de poder gestionar todas las sedes y usuarios.'
                      : 'Podrá gestionar todas las sedes, sus reservas y los permisos de los demás.'}
                  </p>
                </ConfirmDialog>
              )}
            </li>
          ))}
      </ul>
      <More query={users} />
    </section>
  );
}

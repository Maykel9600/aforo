import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@aforo/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createLazyRoute, useRouter } from '@tanstack/react-router';
import { command } from '../../api/client.js';
import { meQuery, queryClient, sessionsQuery } from '../../api/queries.js';
import { readText, TextField } from '../../ui/Field.js';
import { Loading } from '../../ui/Loading.js';
import { PageHead } from '../../ui/PageHead.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';

const moment = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeStyle: 'short' });

/** Nombre aproximado del navegador, suficiente para reconocer una sesión propia. */
export function describeAgent(agent: string | null): string {
  if (!agent) return 'Dispositivo desconocido';
  const browser =
    [
      ['Edg/', 'Edge'],
      ['Firefox/', 'Firefox'],
      ['Chrome/', 'Chrome'],
      ['Safari/', 'Safari'],
    ].find(([mark = '']) => agent.includes(mark))?.[1] ?? 'Otro navegador';
  const system =
    [
      ['Android', 'Android'],
      ['iPhone', 'iPhone'],
      ['iPad', 'iPad'],
      ['Windows', 'Windows'],
      ['Mac OS', 'Mac'],
      ['Linux', 'Linux'],
    ].find(([mark = '']) => agent.includes(mark))?.[1] ?? null;
  return system ? `${browser} en ${system}` : browser;
}

function Sessions() {
  const sessions = useQuery(sessionsQuery);
  const close = useMutation({
    mutationFn: (id: string | null) =>
      command('DELETE', id === null ? '/me/sessions' : `/me/sessions/${id}`),
    onSettled: () => queryClient.invalidateQueries(sessionsQuery),
  });
  const others = sessions.data?.filter(({ current }) => !current) ?? [];
  return (
    <section>
      <h2 className="title-2">Sesiones abiertas</h2>
      <p className="mt-2 text-soft">Si no reconoces alguna, ciérrala y cambia la contraseña.</p>
      <div className="mt-5 grid gap-5">
        {sessions.error ? <ErrorNotice error={sessions.error} /> : null}
        {close.error ? <ErrorNotice error={close.error} /> : null}
        {sessions.isPending ? <Loading className="h-16" /> : null}
        <ul className="grid gap-5">
          {sessions.data?.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">
                  {describeAgent(session.userAgent)}
                  {session.current ? ' (esta)' : ''}
                </p>
                <p className="text-soft">
                  Último uso: {moment.format(new Date(session.lastSeenAt))}
                </p>
              </div>
              {session.current ? null : (
                <button
                  type="button"
                  className="btn btn-quiet btn-small"
                  disabled={close.isPending}
                  onClick={() => {
                    close.mutate(session.id);
                  }}
                >
                  Cerrar
                </button>
              )}
            </li>
          ))}
        </ul>
        {others.length > 1 ? (
          <button
            type="button"
            className="btn btn-quiet justify-self-start"
            disabled={close.isPending}
            onClick={() => {
              close.mutate(null);
            }}
          >
            Cerrar las demás
          </button>
        ) : null}
      </div>
    </section>
  );
}

function AccountPage() {
  const { data: me } = useQuery(meQuery);
  const router = useRouter();
  const change = useMutation({
    mutationFn: (body: { currentPassword: string; newPassword: string }) =>
      command('POST', '/me/password', { body }),
    onSuccess: () => queryClient.invalidateQueries(sessionsQuery),
  });
  const logout = useMutation({
    mutationFn: () => command('POST', '/auth/logout'),
    onSuccess: async () => {
      await router.navigate({ to: '/' });
      queryClient.clear();
      queryClient.setQueryData(meQuery.queryKey, null);
    },
  });
  if (!me) return null;
  return (
    <>
      <PageHead title={me.displayName}>
        <p className="mt-4 text-xl [overflow-wrap:anywhere]">{me.email}</p>
      </PageHead>
      <div className="page py-12">
        <button
          type="button"
          className="btn btn-quiet"
          disabled={logout.isPending}
          onClick={() => {
            logout.mutate();
          }}
        >
          Cerrar sesión
        </button>
        {logout.error ? <ErrorNotice error={logout.error} /> : null}

        <div className="mt-16 grid gap-16 lg:grid-cols-2">
          <Sessions />
          <section className="max-w-md">
            <h2 className="title-2">Cambiar la contraseña</h2>
            <form
              className="mt-5 grid gap-5"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                change.mutate(
                  {
                    currentPassword: readText(data, 'currentPassword'),
                    newPassword: readText(data, 'newPassword'),
                  },
                  {
                    onSuccess: () => {
                      form.reset();
                    },
                  },
                );
              }}
            >
              <TextField
                label="Contraseña actual"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                error={change.error}
              />
              <TextField
                label="Contraseña nueva"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
                hint={`Al menos ${PASSWORD_MIN_LENGTH} caracteres.`}
                required
                error={change.error}
              />
              {change.error ? <ErrorNotice error={change.error} /> : null}
              {change.isSuccess ? (
                <Notice tone="success" title="Contraseña cambiada">
                  <p>Hemos cerrado tus otras sesiones.</p>
                </Notice>
              ) : null}
              <button type="submit" className="btn btn-primary" disabled={change.isPending}>
                {change.isPending ? 'Guardando…' : 'Cambiar contraseña'}
              </button>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}

export const Route = createLazyRoute('/signed-in/cuenta')({ component: AccountPage });

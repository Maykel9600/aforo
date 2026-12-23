import { useMutation } from '@tanstack/react-query';
import { createLazyRoute, getRouteApi, Link, useRouter } from '@tanstack/react-router';
import { command } from '../../api/client.js';
import { queryClient } from '../../api/queries.js';
import { safeReturn } from '../../lib/return.js';
import { readText, TextField } from '../../ui/Field.js';
import { ErrorNotice } from '../../ui/Notice.js';
import { AuthLayout } from './AuthLayout.js';

const route = getRouteApi('/entrar');

function LoginPage() {
  const { volver } = route.useSearch();
  const router = useRouter();
  const login = useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      command('POST', '/auth/login', { body }),
    onSuccess: () => {
      // Nada de lo que hubiera en memoria pertenece con seguridad a esta persona.
      queryClient.clear();
      router.history.replace(safeReturn(volver));
    },
  });
  return (
    <AuthLayout title="Entrar">
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          login.mutate({ email: readText(data, 'email'), password: readText(data, 'password') });
        }}
      >
        <TextField label="Correo" name="email" type="email" autoComplete="username" required />
        <TextField
          label="Contraseña"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        {login.error ? <ErrorNotice error={login.error} /> : null}
        <button type="submit" className="btn btn-primary" disabled={login.isPending}>
          {login.isPending ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
      <p>
        <Link to="/cuenta/olvido" className="link">
          He olvidado la contraseña
        </Link>
      </p>
      <p>
        ¿Es tu primera vez?{' '}
        <Link to="/registro" className="link">
          Crear una cuenta
        </Link>
      </p>
    </AuthLayout>
  );
}

export const Route = createLazyRoute('/entrar')({ component: LoginPage });

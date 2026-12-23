import { useMutation } from '@tanstack/react-query';
import { createLazyRoute, Link } from '@tanstack/react-router';
import { command } from '../../api/client.js';
import { readText, TextField } from '../../ui/Field.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';
import { AuthLayout } from './AuthLayout.js';

function ForgotPage() {
  const send = useMutation({
    mutationFn: (email: string) => command('POST', '/auth/password-link', { body: { email } }),
  });
  return (
    <AuthLayout title="Cambiar la contraseña">
      {send.isSuccess ? (
        <Notice tone="success" title="Mira tu correo">
          <p>
            Si hay una cuenta con esa dirección, recibirás un enlace para elegir otra contraseña.
          </p>
        </Notice>
      ) : (
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            send.mutate(readText(new FormData(event.currentTarget), 'email'));
          }}
        >
          <TextField
            label="Correo"
            name="email"
            type="email"
            autoComplete="username"
            required
            error={send.error}
          />
          {send.error ? <ErrorNotice error={send.error} /> : null}
          <button type="submit" className="btn btn-primary" disabled={send.isPending}>
            {send.isPending ? 'Enviando…' : 'Enviarme el enlace'}
          </button>
        </form>
      )}
      <p>
        <Link to="/entrar" className="link">
          Volver a entrar
        </Link>
      </p>
    </AuthLayout>
  );
}

export const Route = createLazyRoute('/cuenta/olvido')({ component: ForgotPage });

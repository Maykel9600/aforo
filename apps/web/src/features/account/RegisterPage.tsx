import { useMutation } from '@tanstack/react-query';
import { createLazyRoute, Link } from '@tanstack/react-router';
import { command } from '../../api/client.js';
import { readText, TextField } from '../../ui/Field.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';
import { AuthLayout } from './AuthLayout.js';

function RegisterPage() {
  const register = useMutation({
    mutationFn: (body: { email: string; displayName: string }) =>
      command('POST', '/auth/register', { body }),
  });
  return (
    <AuthLayout title="Crear una cuenta">
      {register.isSuccess ? (
        // El mismo mensaje exista o no la cuenta: no se revela quién está registrado.
        <Notice tone="success" title="Mira tu correo">
          <p>Te hemos enviado un enlace para elegir la contraseña. Caduca en poco tiempo.</p>
        </Notice>
      ) : (
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            register.mutate({
              email: readText(data, 'email'),
              displayName: readText(data, 'displayName'),
            });
          }}
        >
          <TextField
            label="Nombre"
            name="displayName"
            autoComplete="name"
            minLength={2}
            maxLength={80}
            required
            error={register.error}
          />
          <TextField
            label="Correo"
            name="email"
            type="email"
            autoComplete="email"
            hint="Aquí te mandaremos el enlace para elegir la contraseña."
            required
            error={register.error}
          />
          {register.error ? <ErrorNotice error={register.error} /> : null}
          <button type="submit" className="btn btn-primary" disabled={register.isPending}>
            {register.isPending ? 'Enviando…' : 'Crear cuenta'}
          </button>
        </form>
      )}
      <p>
        ¿Ya tienes cuenta?{' '}
        <Link to="/entrar" className="link">
          Entrar
        </Link>
      </p>
    </AuthLayout>
  );
}

export const Route = createLazyRoute('/registro')({ component: RegisterPage });

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@aforo/contracts';
import { useMutation } from '@tanstack/react-query';
import { createLazyRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { command } from '../../api/client.js';
import { readText, TextField } from '../../ui/Field.js';
import { ErrorNotice, Notice } from '../../ui/Notice.js';
import { AuthLayout } from './AuthLayout.js';

function PasswordPage() {
  // El enlace del correo lleva el código tras `#`, que el navegador nunca envía al servidor.
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '',
  );
  useEffect(() => {
    // Tampoco se queda en el historial.
    if (token) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [token]);
  const save = useMutation({
    mutationFn: (password: string) =>
      command('POST', '/auth/password', { body: { token, password } }),
  });

  return (
    <AuthLayout title="Elige tu contraseña">
      {save.isSuccess ? (
        <Notice tone="success" title="Contraseña guardada">
          <p>
            Ya puedes{' '}
            <Link to="/entrar" className="link">
              entrar
            </Link>
            .
          </p>
        </Notice>
      ) : token === '' ? (
        <Notice tone="error" title="Falta el código del enlace">
          <p>
            Abre el enlace completo del correo o{' '}
            <Link to="/cuenta/olvido" className="link">
              pide uno nuevo
            </Link>
            .
          </p>
        </Notice>
      ) : (
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(readText(new FormData(event.currentTarget), 'password'));
          }}
        >
          <TextField
            label="Contraseña nueva"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            hint={`Al menos ${PASSWORD_MIN_LENGTH} caracteres. Una frase larga es buena idea.`}
            required
            error={save.error}
          />
          {save.error ? <ErrorNotice error={save.error} /> : null}
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar contraseña'}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}

export const Route = createLazyRoute('/cuenta/contrasena')({ component: PasswordPage });

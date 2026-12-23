import type { ReactNode } from 'react';
import { ApiError } from '../api/client.js';

const TONES = {
  info: 'bg-mint',
  success: 'bg-mint',
  error: 'bg-blush',
} as const;

export function Notice({
  tone = 'info',
  title,
  children,
}: {
  tone?: keyof typeof TONES;
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`appear rounded-lg px-4 py-3 ${TONES[tone]}`}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      {children}
    </div>
  );
}

/** Mensaje de cualquier fallo. `retried` añade que se puede repetir sin duplicar. */
export function ErrorNotice({ error, safeToRepeat }: { error: Error; safeToRepeat?: boolean }) {
  const known = error instanceof ApiError ? error : null;
  const details = known?.errors.map(({ message }) => message) ?? [];
  return (
    <Notice tone="error" title={known ? known.message : 'Algo ha fallado'}>
      {details.map((message) => (
        <p key={message}>{message}</p>
      ))}
      {known?.uncertain && safeToRepeat ? (
        <p>Puedes repetirlo con tranquilidad: aunque hubiera llegado, no se duplicará.</p>
      ) : null}
      {known?.requestId && known.uncertain ? (
        <p className="text-soft">Referencia: {known.requestId}</p>
      ) : null}
    </Notice>
  );
}

/** Reserva el sitio del contenido para que nada salte al llegar. */
export function Loading({ className = 'h-40', count = 1 }: { className?: string; count?: number }) {
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">Cargando…</span>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} aria-hidden className={`skeleton ${className}`} />
      ))}
    </div>
  );
}

import type { ReactNode } from 'react';

/** Cabecera de color de las pantallas sencillas. Sigue el color de la barra superior. */
export function PageHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="ground">
      <div className="page pt-8 pb-12 sm:pt-12 sm:pb-16">
        <h1 className="title-1 max-w-[18ch] [overflow-wrap:anywhere]">{title}</h1>
        {children}
      </div>
    </div>
  );
}

import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

export function MessagePage({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="ground">
      <div className="page py-20 sm:py-28">
        <h1 className="title-1 max-w-[16ch]">{title}</h1>
        <p className="mt-6 max-w-prose text-xl">{children}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          {action}
          <Link to="/salas" className="btn btn-sun">
            Ver las salas
          </Link>
        </div>
      </div>
    </div>
  );
}

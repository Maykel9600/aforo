import type { Me } from '@aforo/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { meQuery } from '../api/queries.js';

const NAV =
  'inline-flex min-h-11 items-center rounded-md px-1 text-base font-medium sm:px-2 hover:underline';
const ACTIVE = { className: 'underline decoration-2 underline-offset-8' };

const FOOTER_LINK = 'inline-flex min-h-11 items-center hover:underline hover:underline-offset-4';
const CITIES = [
  ['Madrid', 'madrid-imprenta'],
  ['Barcelona', 'barcelona-telar'],
  ['Las Palmas', 'las-palmas-muelle'],
] as const;

export const canManage = (me: Me): boolean => me.role === 'admin' || me.managedVenueIds.length > 0;

function Navigation() {
  const { data: me } = useQuery(meQuery);
  return (
    <nav
      aria-label="Principal"
      className="-mx-1 flex flex-wrap items-center gap-x-1.5 sm:-mx-2 sm:gap-x-4"
    >
      <Link to="/salas" className={NAV} activeProps={ACTIVE}>
        Salas
      </Link>
      <Link to="/talleres" className={NAV} activeProps={ACTIVE}>
        Talleres
      </Link>
      {me ? (
        <>
          <Link to="/reservas" className={NAV} activeProps={ACTIVE}>
            Mis reservas
          </Link>
          {canManage(me) ? (
            <Link to="/gestion" className={NAV} activeProps={ACTIVE}>
              Gestión
            </Link>
          ) : null}
          <Link to="/cuenta" className={NAV} activeProps={ACTIVE}>
            Cuenta
          </Link>
        </>
      ) : null}
      {me === null ? (
        <Link to="/entrar" className={NAV} activeProps={ACTIVE}>
          Entrar
        </Link>
      ) : null}
    </nav>
  );
}

export function Shell() {
  const main = useRef<HTMLElement>(null);
  const path = useRouterState({ select: (state) => state.resolvedLocation?.pathname });
  const previous = useRef(path);

  // Al cambiar de pantalla el foco pasa al contenido: si no, un lector no se entera.
  useEffect(() => {
    if (previous.current !== undefined && previous.current !== path) {
      main.current?.focus({ preventScroll: true });
    }
    previous.current = path;
  }, [path]);

  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#contenido"
        className="btn btn-primary fixed top-2 left-2 z-20 -translate-y-24 focus:translate-y-0"
      >
        Saltar al contenido
      </a>
      <header className="ground">
        <div className="page flex flex-wrap items-center justify-between gap-x-6 py-3">
          <Link to="/" className="py-1 text-2xl font-[760] tracking-[-0.03em]">
            Aforo
          </Link>
          <Navigation />
        </div>
      </header>
      <main id="contenido" ref={main} tabIndex={-1} className="flex-1 overflow-clip outline-none">
        <Outlet />
      </main>
      <footer className="bg-ink text-white">
        <div className="page grid gap-x-14 gap-y-10 py-14 sm:grid-cols-[2fr_1fr_1fr]">
          <div>
            <p className="text-4xl font-[760] tracking-[-0.03em]">Aforo</p>
            <p className="mt-4 max-w-[42ch]">
              Es un proyecto de demostración: las sedes y las direcciones no son reales.
            </p>
          </div>
          <ul className="grid content-start">
            {CITIES.map(([city, sede]) => (
              <li key={sede}>
                <Link to="/salas" search={{ sede }} className={FOOTER_LINK}>
                  Salas en {city}
                </Link>
              </li>
            ))}
          </ul>
          <ul className="grid content-start">
            <li>
              <Link to="/talleres" className={FOOTER_LINK}>
                Talleres y charlas
              </Link>
            </li>
            <li>
              <Link to="/reservas" className={FOOTER_LINK}>
                Mis reservas
              </Link>
            </li>
            <li>
              <Link to="/creditos" className={FOOTER_LINK}>
                Créditos de fotos y modelos
              </Link>
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}

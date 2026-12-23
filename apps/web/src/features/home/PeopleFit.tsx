import type { SpaceView } from '@aforo/contracts';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { formatSize } from '../../lib/layout.js';
import { rendersOf } from '../../media/renders.js';
import { RoomRender } from '../../ui/RoomRender.js';

/** Ancho con el que se ve una sala desde el ángulo de las imágenes, en metros. */
const seenWidth = ({ width, depth }: SpaceView['size']) => width * 0.85 + depth * 0.52;

/** Todas las salas a la misma escala. Al decir cuántas personas sois, quedan en pie las que sirven. */
export function PeopleFit({ spaces }: { spaces: SpaceView[] }) {
  const [people, setPeople] = useState(6);
  const id = useId();
  const rooms = spaces
    .flatMap((space) => {
      const render = rendersOf(space.slug)[0]?.render;
      return render ? [{ space, render }] : [];
    })
    .sort((a, b) => a.space.capacity - b.space.capacity);
  const largest = rooms.at(-1);
  const best = rooms.find(({ space }) => space.capacity >= people) ?? largest;
  if (!best || !largest) return null;
  const total = rooms.reduce((sum, { space }) => sum + seenWidth(space.size), 0);

  return (
    <section className="overflow-hidden bg-sun py-16 sm:py-24">
      <div className="page">
        <div className="grid items-end gap-x-14 gap-y-8 lg:grid-cols-2">
          <div>
            <h2 className="title-2">¿Cuántas personas sois?</h2>
            <label htmlFor={id} className="sr-only">
              Número de personas
            </label>
            <div className="mt-6 flex items-center gap-6">
              <output
                htmlFor={id}
                className="w-[2ch] text-7xl font-[760] tracking-[-0.04em] tabular-nums sm:text-8xl"
              >
                {people}
              </output>
              <input
                id={id}
                type="range"
                className="people"
                min={1}
                max={largest.space.capacity}
                value={people}
                onChange={(event) => {
                  setPeople(event.target.valueAsNumber);
                }}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5" role="status">
            <div>
              <p className="title-3 font-bold">{best.space.name} es la más ajustada</p>
              <p className="mt-1">
                Hasta {best.space.capacity} personas, {formatSize(best.space.size)}
              </p>
            </div>
            <Link to="/salas" search={{ personas: people }} className="btn bg-ink text-white">
              Ver las que sirven
            </Link>
          </div>
        </div>

        <RoomRender
          key={best.render.file}
          render={best.render}
          sizes="92vw"
          className="settle mx-auto mt-10 max-w-md sm:hidden"
        />
        <ul className="mt-16 hidden items-end gap-[1%] sm:flex">
          {rooms.map(({ space, render }) => {
            const share = seenWidth(space.size) / total;
            const fits = space.capacity >= people;
            return (
              <li key={space.id} style={{ width: `${share * 94}%` }}>
                <Link
                  to="/salas/$id"
                  params={{ id: space.id }}
                  search={{ personas: Math.min(people, space.capacity) }}
                  aria-label={`${space.name}, hasta ${space.capacity} personas`}
                  className={`block transition duration-500 ease-out ${
                    space.id === best.space.id
                      ? '-translate-y-6 scale-110'
                      : fits
                        ? 'hover:-translate-y-2'
                        : 'translate-y-3 scale-90 opacity-25'
                  }`}
                >
                  <RoomRender render={render} sizes={`${Math.round(share * 90) + 1}vw`} />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

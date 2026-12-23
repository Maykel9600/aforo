import type { SpaceView, VenueView } from '@aforo/contracts';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { formatSize } from '../../lib/layout.js';
import { findPhoto } from '../../media/photos.js';
import { rendersOf } from '../../media/renders.js';
import { groundOf } from '../../ui/ground.js';
import { Photo } from '../../ui/Photo.js';
import { RoomRender } from '../../ui/RoomRender.js';

const SIZES = '(min-width: 1024px) 50vw, 100vw';

/** Una sede: su foto a un lado y sus salas al otro. Al señalar una sala se ve su foto. */
export function VenueBand({ venue, spaces }: { venue: VenueView; spaces: SpaceView[] }) {
  const [seen, setSeen] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const photo = findPhoto(`venue/${venue.slug}`);
  const show = (slug: string | null) => {
    setCurrent(slug);
    if (slug) setSeen((slugs) => (slugs.includes(slug) ? slugs : [...slugs, slug]));
  };
  return (
    <section
      data-ground={groundOf(venue)}
      className="group/venue ground grid lg:min-h-[40rem] lg:grid-cols-2"
    >
      <div className="relative aspect-[3/2] overflow-hidden lg:aspect-auto lg:group-even/venue:order-2">
        {photo ? (
          <Photo photo={photo} alt="" sizes={SIZES} className="drift absolute inset-0" />
        ) : null}
        {seen.map((slug) => {
          const room = findPhoto(`space/${slug}`);
          return room ? (
            <Photo
              key={slug}
              photo={room}
              alt=""
              sizes={SIZES}
              className={`absolute inset-0 transition-opacity duration-500 ${
                current === slug ? 'opacity-100' : 'opacity-0'
              }`}
            />
          ) : null;
        })}
      </div>
      <div className="flex flex-col justify-center px-[clamp(1.25rem,4vw,3.5rem)] py-12 lg:px-[clamp(3rem,6vw,7rem)] lg:py-20">
        <h3 className="title-1">{venue.name}</h3>
        <p className="mt-3 text-xl">{venue.city}</p>
        <ul
          className="mt-8 grid"
          onPointerLeave={() => {
            show(null);
          }}
        >
          {spaces.map((space) => {
            const render = rendersOf(space.slug)[0]?.render;
            return (
              <li key={space.id}>
                <Link
                  to="/salas/$id"
                  params={{ id: space.id }}
                  className="group/room -mx-3 grid grid-cols-[6.5rem_1fr] items-center gap-x-5 rounded-xl px-3 py-2 transition-colors duration-200 hover:bg-white/12"
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'mouse') show(space.slug);
                  }}
                  onFocus={() => {
                    show(space.slug);
                  }}
                  onBlur={() => {
                    show(null);
                  }}
                >
                  <span className="block transition-transform duration-300 ease-out group-hover/room:scale-110">
                    {render ? <RoomRender render={render} sizes="104px" /> : null}
                  </span>
                  <span>
                    <span className="block text-xl font-semibold">{space.name}</span>
                    <span className="tabular-nums">
                      {space.capacity} personas, {formatSize(space.size)}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

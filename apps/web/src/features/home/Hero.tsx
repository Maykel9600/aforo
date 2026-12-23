import type { SpaceView, VenueView } from '@aforo/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { spaceQuery } from '../../api/queries.js';
import { ARRANGEMENT_NAMES } from '../../lib/layout.js';
import { rendersOf, type ArrangementKey } from '../../media/renders.js';
import { groundOf } from '../../ui/ground.js';
import { RoomRender } from '../../ui/RoomRender.js';
import { useMedia } from '../../ui/useMedia.js';
import { RoomCanvas, supportsWebGL } from '../spaces/RoomCanvas.js';
import { Finder } from './Finder.js';

/** Una sala por sede, todas con más de una distribución. */
const ROOMS = ['urdimbre', 'rotativa', 'cubierta'];
const nothing = () => undefined;

/** La escena en vivo llega cuando la página ya está servida, y solo donde sobra ancho y conexión. */
function useLiveScene(): boolean {
  const roomy = useMedia('(min-width: 1024px) and (pointer: fine)');
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!roomy) return;
    const { connection } = navigator as { connection?: { saveData?: boolean } };
    if (connection?.saveData || !supportsWebGL()) return;
    const timer = setTimeout(() => {
      setIdle(true);
    }, 600);
    return () => {
      clearTimeout(timer);
    };
  }, [roomy]);
  return roomy && idle;
}

function Stage({
  slug,
  arrangement,
  space,
  onFirstReady,
}: {
  slug: string;
  arrangement: ArrangementKey;
  space: SpaceView | undefined;
  onFirstReady: () => void;
}) {
  const live = useLiveScene();
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const wanted = live && !failed;
  const { data } = useQuery({ ...spaceQuery(space?.id ?? ''), enabled: wanted && Boolean(space) });
  const plan = data?.layout.arrangements.find(({ key }) => key === arrangement);
  const drawn = wanted && ready;
  const render = rendersOf(slug).find(({ key }) => key === arrangement)?.render;
  return (
    <div className="relative aspect-[16/10] lg:-my-4">
      {render && !drawn ? (
        <div key={render.file} className="settle absolute inset-0">
          <RoomRender
            render={render}
            framed
            priority
            alt={space ? `Maqueta de ${space.name}` : ''}
            sizes="(min-width: 1024px) 46vw, 66vw"
          />
        </div>
      ) : null}
      {wanted && data && plan ? (
        <div className={`absolute inset-0 ${drawn ? '' : 'opacity-0'}`}>
          <RoomCanvas
            staged
            fallback={null}
            layout={data.layout}
            arrangement={plan}
            info={data}
            highlighted={null}
            label={`Maqueta en 3D de ${data.name}. Las flechas la giran.`}
            onSelect={nothing}
            onFail={() => {
              setFailed(true);
            }}
            onReady={() => {
              setReady(true);
              onFirstReady();
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

export function Hero({
  venues,
  spaces,
}: {
  venues: VenueView[] | undefined;
  spaces: SpaceView[] | undefined;
}) {
  const [slug, setSlug] = useState(ROOMS[0] ?? '');
  const [chosen, setChosen] = useState<ArrangementKey | null>(null);
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)');
  const touched = useRef(false);
  const demo = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(demo.current);
    },
    [],
  );

  const options = rendersOf(slug);
  const arrangement = options.find(({ key }) => key === chosen)?.key ?? options[0]?.key;
  const space = spaces?.find((candidate) => candidate.slug === slug);
  const placeOf = (room: string) => {
    const venueId = spaces?.find((candidate) => candidate.slug === room)?.venueId;
    return venues?.find(({ id }) => id === venueId);
  };
  const act = () => {
    touched.current = true;
    clearTimeout(demo.current);
  };

  return (
    <section
      className="ground overflow-hidden"
      data-page-ground={slug === ROOMS[0] ? 'green' : groundOf(placeOf(slug))}
    >
      <div className="page grid items-center gap-x-6 gap-y-6 pt-4 pb-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,7fr)] lg:pt-0">
        <div className="relative z-10">
          <h1 className="title-hero">Reserva una sala por horas</h1>
          <p className="mt-5 max-w-[34ch] text-xl lg:mt-7">
            Para reuniones, clases y presentaciones en Madrid, Barcelona y Las Palmas.
          </p>
          <div
            role="group"
            aria-label="Ciudad"
            className="mt-6 flex min-h-11 flex-wrap gap-2 lg:mt-7"
          >
            {ROOMS.map((room) => {
              const place = placeOf(room);
              return place ? (
                <button
                  key={room}
                  type="button"
                  className="tab"
                  aria-pressed={room === slug}
                  onClick={() => {
                    act();
                    setSlug(room);
                    setChosen(null);
                  }}
                >
                  {place.city.replace(' de Gran Canaria', '')}
                </button>
              ) : null;
            })}
          </div>
        </div>

        <div className="-mx-4 lg:-mr-24 lg:-ml-28">
          {arrangement ? (
            <Stage
              key={slug}
              slug={slug}
              arrangement={arrangement}
              space={space}
              onFirstReady={() => {
                // Una sola vez y sin que nadie haya tocado nada: las sillas se recolocan solas.
                const next = options.find(({ key }) => key !== arrangement);
                if (touched.current || reducedMotion || !next) return;
                touched.current = true;
                demo.current = setTimeout(() => {
                  setChosen(next.key);
                }, 900);
              }}
            />
          ) : null}
          <div className="mt-2 flex min-h-11 flex-wrap items-center justify-center gap-x-5 gap-y-3 px-4">
            {space ? (
              <Link
                to="/salas/$id"
                params={{ id: space.id }}
                className="py-2 font-semibold underline underline-offset-4"
              >
                {space.name}, hasta {space.capacity} personas
              </Link>
            ) : null}
            <div role="group" aria-label="Distribución" className="flex gap-2">
              {options.map(({ key }) => (
                <button
                  key={key}
                  type="button"
                  className="tab"
                  aria-pressed={key === arrangement}
                  onClick={() => {
                    act();
                    setChosen(key);
                  }}
                >
                  {ARRANGEMENT_NAMES[key]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-2">
          <Finder venues={venues} />
        </div>
      </div>
    </section>
  );
}

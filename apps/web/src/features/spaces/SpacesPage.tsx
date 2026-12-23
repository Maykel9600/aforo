import type { SpaceView, VenueView } from '@aforo/contracts';
import { useQuery } from '@tanstack/react-query';
import { createLazyRoute, getRouteApi, Link } from '@tanstack/react-router';
import { availabilityQuery, spacesQuery, venuesQuery } from '../../api/queries.js';
import { findPhoto } from '../../media/photos.js';
import { rendersOf } from '../../media/renders.js';
import { formatSize } from '../../lib/layout.js';
import { slotOptions } from '../../lib/slots.js';
import { formatDate, formatTime, localDate } from '../../lib/time.js';
import { groundOf } from '../../ui/ground.js';
import { RoomRender } from '../../ui/RoomRender.js';
import { ErrorNotice } from '../../ui/Notice.js';
import { Loading } from '../../ui/Loading.js';
import { Photo } from '../../ui/Photo.js';
import { useNow } from '../../ui/useNow.js';

const EQUIPMENT = [
  ['screen', 'Pantalla 4K'],
  ['projector', 'Proyector'],
  ['whiteboard', 'Pizarra'],
  ['videoconference', 'Videoconferencia'],
  ['sound', 'Equipo de sonido'],
  ['accessible', 'Acceso sin escalones'],
  ['daylight', 'Luz natural'],
] as const;

const route = getRouteApi('/salas');
function DayStatus({ space, venue, day }: { space: SpaceView; venue: VenueView; day: string }) {
  const { data } = useQuery(availabilityQuery(space.id, day, 1));
  const now = useNow(60_000);
  const today = data?.days[0];
  let text = 'Consultando la agenda…';
  if (data && today) {
    const free = slotOptions(today, {
      minutes: space.minMinutes,
      bufferMinutes: data.bufferMinutes,
      now,
    }).find((slot) => slot.free);
    if (today.open.length === 0) text = 'Cerrada ese día';
    else if (free) text = `Libre desde las ${formatTime(free.startsAt, venue.timezone)}`;
    else text = 'Sin huecos ese día';
  }
  return (
    <p className="mt-2 justify-self-start rounded-lg bg-white px-3 py-1.5 font-semibold text-ink">
      {text}
    </p>
  );
}

function SpaceRow({
  space,
  venue,
  priority,
}: {
  space: SpaceView;
  venue: VenueView;
  priority: boolean;
}) {
  const { dia, personas } = route.useSearch();
  const photo = findPhoto(`space/${space.slug}`);
  const render = rendersOf(space.slug)[0]?.render;
  return (
    <li className="rise">
      <Link
        to="/salas/$id"
        params={{ id: space.id }}
        search={{ dia, personas }}
        viewTransition
        data-ground={groundOf(venue)}
        className="ground group grid overflow-hidden rounded-2xl lg:min-h-[27rem] lg:grid-cols-2"
      >
        <div className="relative aspect-[3/2] overflow-hidden lg:aspect-auto">
          {photo ? (
            <Photo
              photo={photo}
              alt=""
              priority={priority}
              // Menos de lo que ocupa en el móvil: con 800 píxeles sobra y llega antes.
              sizes="(min-width: 1024px) 46vw, 72vw"
              transitionName={`foto-${space.id}`}
              className="absolute inset-0 transition-transform duration-700 ease-out group-hover:scale-105"
            />
          ) : null}
        </div>
        <div className="grid grid-cols-1 content-between gap-6 p-6 sm:grid-cols-[1fr_minmax(0,14rem)] sm:p-8 xl:p-10">
          <div className="grid content-start gap-2">
            <h2 className="title-2 group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">
              {space.name}
            </h2>
            <p>
              {venue.name}, {venue.city}
            </p>
            <p className="mt-2 max-w-[36ch] text-xl">{space.description}</p>
            {dia ? <DayStatus space={space} venue={venue} day={dia} /> : null}
          </div>
          {render ? (
            <RoomRender
              render={render}
              sizes="(min-width: 640px) 224px, 60vw"
              className="hidden transition-transform duration-500 ease-out group-hover:scale-110 sm:block"
            />
          ) : null}
          <div className="self-end sm:col-span-2">
            <p className="text-xl font-semibold">
              Hasta {space.capacity} personas, {formatSize(space.size)}
            </p>
            <p className="mt-1">{space.equipment.map(({ name }) => name).join(', ')}</p>
          </div>
        </div>
      </Link>
    </li>
  );
}

function SpacesPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const now = useNow(60_000);
  const venues = useQuery(venuesQuery);
  const venue = venues.data?.find(({ slug }) => slug === search.sede);
  const spaces = useQuery({
    ...spacesQuery({
      venueId: venue?.id,
      minCapacity: search.personas,
      equipment: search.equipo,
    }),
    // Con una sede en la dirección hay que conocer antes su identificador.
    enabled: venues.isSuccess || !search.sede,
    placeholderData: (previous) => previous,
  });
  const selected = new Set(search.equipo?.split(','));
  const update = (change: Partial<typeof search>) =>
    void navigate({
      search: (current) => ({ ...current, ...change }),
      replace: true,
      resetScroll: false,
    });
  const error = venues.error ?? spaces.error;
  const total = spaces.data?.items.length;

  return (
    <>
      <div className="ground" data-page-ground={groundOf(venue)}>
        <div className="page pt-8 pb-10">
          <h1 className="title-1">Salas</h1>
          <form
            aria-label="Filtros"
            className="panel mt-8 grid grid-cols-2 gap-4 rounded-2xl p-4 sm:p-5 lg:grid-cols-[2fr_1fr_1fr]"
            onSubmit={(event) => {
              event.preventDefault();
            }}
          >
            <label className="labelled col-span-2 font-semibold lg:col-span-1">
              Dónde
              <select
                className="field font-normal"
                value={search.sede ?? ''}
                onChange={(event) => {
                  update({ sede: event.target.value || undefined });
                }}
              >
                <option value="">Todas las ciudades</option>
                {venues.data?.map(({ slug, name, city }) => (
                  <option key={slug} value={slug}>
                    {city}: {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="labelled font-semibold">
              Personas
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={1000}
                className="field font-normal"
                value={search.personas ?? ''}
                onChange={(event) => {
                  const value = event.target.valueAsNumber;
                  update({
                    personas: value >= 1 && value <= 10_000 ? Math.floor(value) : undefined,
                  });
                }}
              />
            </label>
            <label className="labelled font-semibold">
              Día
              <input
                type="date"
                min={localDate(new Date(now), 'Europe/Madrid')}
                className="field font-normal"
                value={search.dia ?? ''}
                onChange={(event) => {
                  update({ dia: event.target.value || undefined });
                }}
              />
            </label>
            <fieldset className="col-span-2 lg:col-span-3">
              <legend className="mb-2 font-semibold">Que tenga</legend>
              <div className="flex flex-wrap gap-2">
                {EQUIPMENT.map(([code, name]) => (
                  <label key={code} className="choice inline-flex cursor-pointer items-center px-3">
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={selected.has(code)}
                      onChange={(event) => {
                        const next = new Set(selected);
                        if (event.target.checked) next.add(code);
                        else next.delete(code);
                        update({ equipo: [...next].join(',') || undefined });
                      }}
                    />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
          </form>
        </div>
      </div>

      <div className="page py-8">
        <p role="status" className="mb-6 min-h-6 text-soft">
          {total === undefined
            ? ''
            : `${total === 1 ? '1 sala' : `${total} salas`}${
                search.dia ? ` para el ${formatDate(search.dia).toLowerCase()}` : ''
              }`}
        </p>
        {error ? <ErrorNotice error={error} /> : null}
        {spaces.isPending && !error ? <Loading count={3} className="h-[27rem]" /> : null}
        {total === 0 ? (
          <div className="panel rounded-2xl p-8">
            <h2 className="title-3">Ninguna sala cumple todo eso</h2>
            <p className="mt-2 text-soft">
              Prueba con menos personas o quita algo del equipamiento.
            </p>
            <button
              type="button"
              className="btn btn-quiet mt-5"
              onClick={() => {
                void navigate({ search: {}, replace: true });
              }}
            >
              Quitar los filtros
            </button>
          </div>
        ) : null}
        <ul className="grid gap-6">
          {spaces.data?.items.map((space, index) => {
            const place = venues.data?.find(({ id }) => id === space.venueId);
            return place ? (
              <SpaceRow key={space.id} space={space} venue={place} priority={index === 0} />
            ) : null;
          })}
        </ul>
      </div>
    </>
  );
}

export const Route = createLazyRoute('/salas')({ component: SpacesPage });

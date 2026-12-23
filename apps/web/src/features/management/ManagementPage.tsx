import { useQuery } from '@tanstack/react-query';
import { createLazyRoute, getRouteApi, Link } from '@tanstack/react-router';
import { meQuery, venuesQuery, spacesQuery } from '../../api/queries.js';
import { groundOf } from '../../ui/ground.js';
import { ErrorNotice } from '../../ui/Notice.js';
import { VenueBookings } from './VenueBookings.js';
import { VenueEvents } from './VenueEvents.js';
import { Maintenance } from './Maintenance.js';
import { Managers } from './Managers.js';
import { Activity } from './Activity.js';
import { Users } from './Users.js';

const route = getRouteApi('/signed-in/gestion');

const TABS = [
  [undefined, 'Reservas'],
  ['eventos', 'Eventos'],
  ['mantenimiento', 'Mantenimiento'],
  ['equipo', 'Equipo gestor'],
  ['actividad', 'Actividad'],
] as const;

function ManagementPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const { data: me } = useQuery(meQuery);
  const venues = useQuery(venuesQuery);
  const managed = venues.data?.filter(
    ({ id }) => me?.role === 'admin' || me?.managedVenueIds.includes(id),
  );
  const venue = managed?.find(({ id }) => id === search.sede) ?? managed?.[0];
  const spaces = useQuery({ ...spacesQuery({ venueId: venue?.id }), enabled: venue !== undefined });
  if (!me) return null;
  const isAdmin = me.role === 'admin';
  const rooms = spaces.data?.items ?? [];

  return (
    <>
      <div
        className="ground"
        data-page-ground={groundOf(search.ver === 'usuarios' ? undefined : venue)}
      >
        <div className="page flex flex-wrap items-end justify-between gap-6 pt-8 pb-10">
          <h1 className="title-1">{search.ver === 'usuarios' ? 'Gestión' : venue?.name}</h1>
          {managed && managed.length > 1 && search.ver !== 'usuarios' ? (
            <label className="labelled font-semibold">
              Sede
              <select
                className="field font-normal"
                value={venue?.id}
                onChange={(event) => {
                  void navigate({
                    search: (current) => ({ ...current, sede: event.target.value }),
                    replace: true,
                  });
                }}
              >
                {managed.map(({ id, name, city }) => (
                  <option key={id} value={id}>
                    {name} ({city})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>
      <div className="page pb-12">
        <nav aria-label="Gestión" className="mt-8 mb-12 flex flex-wrap gap-2">
          {[...TABS, ...(isAdmin ? ([['usuarios', 'Usuarios']] as const) : [])].map(
            ([key, name]) => (
              <Link
                key={name}
                to="/gestion"
                search={{ sede: search.sede, ver: key }}
                activeOptions={{ exact: true, includeSearch: true }}
                className="choice inline-flex items-center px-4"
              >
                {name}
              </Link>
            ),
          )}
        </nav>
        {venues.error ? <ErrorNotice error={venues.error} /> : null}
        {search.ver === 'usuarios' && isAdmin ? <Users myId={me.id} /> : null}
        {venue ? (
          <div key={venue.id}>
            {search.ver === undefined ? <VenueBookings venue={venue} /> : null}
            {search.ver === 'eventos' ? <VenueEvents venue={venue} spaces={rooms} /> : null}
            {search.ver === 'mantenimiento' ? <Maintenance venue={venue} spaces={rooms} /> : null}
            {search.ver === 'equipo' ? <Managers venue={venue} isAdmin={isAdmin} /> : null}
            {search.ver === 'actividad' ? <Activity venue={venue} /> : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

export const Route = createLazyRoute('/signed-in/gestion')({ component: ManagementPage });

import {
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  redirect,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { z } from 'zod';
import { ApiError } from './api/client.js';
import {
  eventQuery,
  eventsQuery,
  load,
  meQuery,
  queryClient,
  spaceQuery,
  spacesQuery,
  venuesQuery,
} from './api/queries.js';
import { HomePage } from './features/home/HomePage.js';
import { MessagePage } from './ui/MessagePage.js';
import { canManage, Shell } from './ui/Shell.js';

const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);
const people = optional(z.coerce.number().int().min(1).max(10_000));
const date = optional(z.iso.date());

/** Adelanta una petición. Si falla, la pantalla la repite y muestra el error. */
const warm = (loading: Promise<unknown>) => void loading.catch(() => undefined);

const root = createRootRoute({
  component: Shell,
  notFoundComponent: () => (
    <MessagePage title="Esta página no existe">
      Puede que el enlace esté mal escrito o que lo que buscas ya no esté disponible.
    </MessagePage>
  ),
});

const home = createRoute({ getParentRoute: () => root, path: '/', component: HomePage });

const spaces = createRoute({
  getParentRoute: () => root,
  path: '/salas',
  validateSearch: z.object({
    sede: optional(z.string().max(60)),
    personas: people,
    equipo: optional(z.string().regex(/^[a-z]+(,[a-z]+){0,9}$/)),
    dia: date,
  }),
  loaderDeps: ({ search: { sede, personas, equipo } }) => ({ sede, personas, equipo }),
  // Se piden a la vez que el código de la pantalla, sin esperarlos.
  loader: ({ deps: { sede, personas, equipo } }) => {
    warm(load(venuesQuery));
    if (!sede) warm(load(spacesQuery({ minCapacity: personas, equipment: equipo })));
  },
}).lazy(() => import('./features/spaces/SpacesPage.js').then((page) => page.Route));

/** Trae el recurso antes de mostrar la ficha; un identificador desconocido es un 404. */
async function loadOr404<T>(load: Promise<T>): Promise<T> {
  try {
    return await load;
  } catch (error) {
    if (error instanceof ApiError && ['not_found', 'validation_failed'].includes(error.code)) {
      // TanStack Router usa excepciones que no son `Error`.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw notFound();
    }
    throw error;
  }
}

const space = createRoute({
  getParentRoute: () => root,
  path: '/salas/$id',
  validateSearch: z.object({
    dia: date,
    personas: people,
    minutos: optional(z.coerce.number().int().min(15).max(1440)),
    hora: optional(z.iso.datetime()),
  }),
  loader: ({ params }) => loadOr404(Promise.all([load(spaceQuery(params.id)), load(venuesQuery)])),
}).lazy(() => import('./features/spaces/SpacePage.js').then((page) => page.Route));

const events = createRoute({
  getParentRoute: () => root,
  path: '/talleres',
  loader: () => {
    warm(queryClient.infiniteQuery(eventsQuery));
  },
}).lazy(() => import('./features/events/EventsPage.js').then((page) => page.Route));
const event = createRoute({
  getParentRoute: () => root,
  path: '/talleres/$id',
  loader: ({ params }) => loadOr404(load(eventQuery(params.id))),
}).lazy(() => import('./features/events/EventPage.js').then((page) => page.Route));

const back = z.object({ volver: optional(z.string().max(500)) });
const login = createRoute({
  getParentRoute: () => root,
  path: '/entrar',
  validateSearch: back,
}).lazy(() => import('./features/account/LoginPage.js').then((page) => page.Route));
const register = createRoute({ getParentRoute: () => root, path: '/registro' }).lazy(() =>
  import('./features/account/RegisterPage.js').then((page) => page.Route),
);
const forgot = createRoute({ getParentRoute: () => root, path: '/cuenta/olvido' }).lazy(() =>
  import('./features/account/ForgotPage.js').then((page) => page.Route),
);
const password = createRoute({ getParentRoute: () => root, path: '/cuenta/contrasena' }).lazy(() =>
  import('./features/account/PasswordPage.js').then((page) => page.Route),
);
const credits = createRoute({ getParentRoute: () => root, path: '/creditos' }).lazy(() =>
  import('./features/home/CreditsPage.js').then((page) => page.Route),
);

/** Pantallas con sesión. La API vuelve a comprobarlo todo: esto solo evita mostrar errores. */
const signedIn = createRoute({
  getParentRoute: () => root,
  id: 'signed-in',
  beforeLoad: async ({ location }) => {
    const me = await load(meQuery);
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    if (!me) throw redirect({ to: '/entrar', search: { volver: location.href } });
    return { me };
  },
});
const bookings = createRoute({
  getParentRoute: () => signedIn,
  path: '/reservas',
  validateSearch: z.object({ ver: optional(z.enum(['pasadas'])) }),
}).lazy(() => import('./features/bookings/BookingsPage.js').then((page) => page.Route));
const account = createRoute({ getParentRoute: () => signedIn, path: '/cuenta' }).lazy(() =>
  import('./features/account/AccountPage.js').then((page) => page.Route),
);
const management = createRoute({
  getParentRoute: () => signedIn,
  path: '/gestion',
  validateSearch: z.object({
    sede: optional(z.uuid()),
    ver: optional(z.enum(['eventos', 'mantenimiento', 'equipo', 'actividad', 'usuarios'])),
  }),
  beforeLoad: ({ context }) => {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    if (!canManage(context.me)) throw notFound();
  },
}).lazy(() => import('./features/management/ManagementPage.js').then((page) => page.Route));

function RouteError({ error, reset }: ErrorComponentProps) {
  return (
    <MessagePage
      title="No hemos podido cargar esta página"
      action={
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            reset();
            void router.invalidate();
          }}
        >
          Volver a intentarlo
        </button>
      }
    >
      {error instanceof ApiError ? error.message : 'Ha ocurrido un error inesperado.'}
    </MessagePage>
  );
}

export const router = createRouter({
  routeTree: root.addChildren([
    home,
    spaces,
    space,
    events,
    event,
    login,
    register,
    forgot,
    password,
    credits,
    signedIn.addChildren([bookings, account, management]),
  ]),
  defaultPreload: 'intent',
  // TanStack Query decide qué está al día.
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
  defaultErrorComponent: RouteError,
  defaultPendingMs: 400,
  defaultPendingComponent: () => (
    <div className="page py-12" role="status">
      <span className="sr-only">Cargando…</span>
      <div aria-hidden className="skeleton h-[60svh]" />
    </div>
  ),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

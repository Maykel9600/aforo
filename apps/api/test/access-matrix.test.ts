import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDocument } from './openapi/document.js';
import { OPERATIONS } from './openapi/operations.js';
import { PASSWORD, startHarness, type CallOptions, type Harness } from './support/harness.js';

/**
 * Quién puede llamar a cada endpoint. Un endpoint sin fila aquí hace fallar la última
 * prueba: no se puede publicar una ruta sin decidir su acceso.
 */
const document = buildDocument() as {
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
};
const ROLES = ['anonymous', 'member', 'otherManager', 'manager', 'admin'] as const;
type RoleName = (typeof ROLES)[number];
type Statuses = readonly [number, number, number, number, number];

interface Row {
  route: string;
  expect: Statuses;
  body?: () => unknown;
  before?: () => Promise<unknown>;
  query?: string;
}

const everyone = (status: number): Statuses => [status, status, status, status, status];
const signedIn = (status: number): Statuses => [401, status, status, status, status];
const ownManager = (status: number): Statuses => [401, 403, 403, status, status];
const adminOnly = (status: number): Statuses => [401, 403, 403, 403, status];

let h: Harness;
let n = 0;
let venueId: string;
let targetId: string;
let foreignSessionId: string;
let spaceId: string;
const ids = { eventId: '', bookingId: '', entryId: '', occupancyId: '' };
const userIds: Partial<Record<RoleName, string>> = {};
const email = () => `matriz${String(++n)}@example.test`;

const ROWS: Row[] = [
  { route: 'GET /api/health/live', expect: everyone(200) },
  { route: 'GET /api/health/ready', expect: everyone(200) },
  {
    route: 'POST /api/auth/register',
    expect: everyone(202),
    body: () => ({ email: email(), displayName: 'Alguien' }),
  },
  {
    route: 'POST /api/auth/password-link',
    expect: everyone(202),
    body: () => ({ email: email() }),
  },
  {
    route: 'POST /api/auth/password',
    expect: everyone(400),
    body: () => ({ token: 'x'.repeat(43), password: PASSWORD }),
  },
  {
    route: 'POST /api/auth/login',
    expect: everyone(401),
    body: () => ({ email: email(), password: PASSWORD }),
  },
  { route: 'POST /api/auth/logout', expect: everyone(204) },
  { route: 'GET /api/me', expect: signedIn(200) },
  {
    route: 'POST /api/me/password',
    expect: signedIn(400),
    body: () => ({ currentPassword: 'no es esta', newPassword: PASSWORD }),
  },
  { route: 'GET /api/me/sessions', expect: signedIn(200) },
  { route: 'DELETE /api/me/sessions', expect: signedIn(204) },
  // La sesión es de otra persona: ni siquiera un administrador sabe que existe.
  { route: 'DELETE /api/me/sessions/:id', expect: signedIn(404) },
  { route: 'GET /api/users', expect: adminOnly(200) },
  { route: 'PUT /api/users/:id/role', expect: adminOnly(204), body: () => ({ role: 'member' }) },
  { route: 'GET /api/venues', expect: everyone(200) },
  { route: 'GET /api/venues/:id', expect: everyone(200) },
  { route: 'PATCH /api/venues/:id', expect: ownManager(200), body: () => ({ name: 'Nuevo' }) },
  { route: 'GET /api/venues/:id/managers', expect: ownManager(200) },
  { route: 'PUT /api/venues/:id/managers/:userId', expect: adminOnly(204) },
  {
    route: 'DELETE /api/venues/:id/managers/:userId',
    expect: adminOnly(204),
    before: () => h.addManager(venueId, targetId),
  },
  { route: 'GET /api/venues/:id/audit', expect: ownManager(200) },
  { route: 'GET /api/venues/:id/bookings', expect: ownManager(200) },
  { route: 'GET /api/spaces', expect: everyone(200) },
  { route: 'GET /api/spaces/:id', expect: everyone(200) },
  {
    route: 'GET /api/spaces/:id/availability',
    query: '?from=2027-03-02',
    expect: everyone(200),
  },
  {
    route: 'POST /api/spaces/:id/events',
    expect: ownManager(201),
    body: () => ({ title: 'Taller', description: '', capacity: 5, ...h.nextSlot() }),
  },
  { route: 'GET /api/spaces/:id/maintenance', expect: ownManager(200) },
  {
    route: 'POST /api/spaces/:id/maintenance',
    expect: ownManager(201),
    body: () => ({ note: 'Pintura', ...h.nextSlot() }),
  },
  {
    route: 'DELETE /api/spaces/:id/maintenance/:occupancyId',
    expect: ownManager(204),
    before: async () => {
      ids.occupancyId = await h.addMaintenance(spaceId);
    },
  },
  { route: 'GET /api/events', expect: everyone(200) },
  { route: 'GET /api/events/:id', expect: everyone(200) },
  { route: 'POST /api/events/:id/bookings', expect: signedIn(201), body: () => ({ seats: 1 }) },
  {
    route: 'POST /api/events/:id/cancel',
    expect: ownManager(200),
    before: async () => {
      ids.eventId = await h.addEvent(spaceId);
    },
  },
  {
    route: 'POST /api/bookings',
    expect: signedIn(201),
    body: () => ({ spaceId, attendees: 1, ...h.nextSlot() }),
  },
  { route: 'GET /api/bookings', expect: signedIn(200) },
  // La reserva es de otra persona: quien no la gestiona no sabe que existe.
  { route: 'GET /api/bookings/:id', expect: [401, 404, 404, 200, 200] },
  { route: 'POST /api/bookings/:id/cancel', expect: [401, 404, 404, 200, 200] },
  { route: 'GET /api/waitlist', expect: signedIn(200) },
  {
    route: 'POST /api/waitlist',
    expect: signedIn(409), // está libre: llegar hasta aquí ya demuestra el acceso
    body: () => ({ kind: 'space', spaceId, attendees: 1, ...h.nextSlot() }),
  },
  // La espera es de otra persona, y nadie puede actuar en su nombre.
  { route: 'POST /api/waitlist/:id/accept', expect: signedIn(404) },
  { route: 'DELETE /api/waitlist/:id', expect: signedIn(404) },
];

beforeAll(async () => {
  h = await startHarness();
  venueId = await h.addVenue();
  const otherVenueId = await h.addVenue();
  spaceId = await h.addSpace(venueId);
  ids.eventId = await h.addEvent(spaceId);
  targetId = (await h.addUser()).id;
  foreignSessionId = (await h.addSession(targetId)).id;
  const { token } = await h.addSession(targetId);
  const times = h.nextSlot();
  const booked = await h.call('POST', '/bookings', {
    token,
    body: { spaceId, attendees: 1, ...times },
  });
  ids.bookingId = booked.json<{ id: string }>().id;
  const waiting = await h.addUser();
  const joined = await h.call('POST', '/waitlist', {
    token: (await h.addSession(waiting.id)).token,
    body: { kind: 'space', spaceId, attendees: 1, ...times },
  });
  ids.entryId = joined.json<{ id: string }>().id;
  for (const role of ROLES) {
    if (role === 'anonymous') continue;
    userIds[role] = (await h.addUser({ role: role === 'admin' ? 'admin' : 'member' })).id;
  }
  await h.addManager(venueId, userIds.manager ?? '');
  await h.addManager(otherVenueId, userIds.otherManager ?? '');
});
afterAll(() => h.stop());

describe.each(ROWS)('$route', (row) => {
  it.each(ROLES.map((role, i) => [role, row.expect[i]] as const))(
    '%s → %i',
    async (role, status) => {
      await row.before?.();
      const [method = '', path = ''] = row.route.split(' ');
      const url = path
        .replace('/api', '')
        .replace('sessions/:id', `sessions/${foreignSessionId}`)
        .replace('users/:id', `users/${targetId}`)
        .replace(':userId', targetId)
        .replace(':occupancyId', ids.occupancyId)
        .replace('spaces/:id', `spaces/${spaceId}`)
        .replace('events/:id', `events/${ids.eventId}`)
        .replace('bookings/:id', `bookings/${ids.bookingId}`)
        .replace('waitlist/:id', `waitlist/${ids.entryId}`)
        .replace(':id', venueId);
      const options: CallOptions = row.body ? { body: row.body() } : {};
      const userId = userIds[role];
      if (userId) options.token = (await h.addSession(userId)).token;
      const response = await h.call(method as 'GET', url + (row.query ?? ''), options);
      expect(response.statusCode, response.body).toBe(status);
      expect(response.headers['cache-control']).toBe('no-store');

      // Lo que responde es lo que dice docs/openapi.json.
      const documented = path.replace(/:(\w+)/g, '{$1}');
      const operation = OPERATIONS[`${method} ${documented}`];
      const { responses } = document.paths[documented]?.[method.toLowerCase()] ?? {};
      expect(Object.keys(responses ?? {})).toContain(String(status));
      const [success, schema] = operation?.ok ?? [];
      if (status === success) {
        if (schema) schema.parse(response.json());
        else expect(response.body).toBe('');
      }
      if (role === 'anonymous') {
        expect(response.body.includes('"unauthenticated"')).toBe(operation?.public !== true);
      }
    },
  );
});

it('todos los endpoints tienen su fila en la matriz y en OpenAPI', () => {
  const routes = [...h.routes].sort();
  expect(ROWS.map((row) => row.route).sort()).toEqual(routes);
  const documented = Object.keys(OPERATIONS).map((route) => route.replace(/\{(\w+)\}/g, ':$1'));
  expect(documented.sort()).toEqual(routes);
});

it('ninguna denegación tuvo efecto: la sesión ajena sigue activa', async () => {
  const { rows } = await h.db.app.query('SELECT revoked_at FROM auth_sessions WHERE id = $1', [
    foreignSessionId,
  ]);
  expect(rows).toEqual([{ revoked_at: null }]);
});

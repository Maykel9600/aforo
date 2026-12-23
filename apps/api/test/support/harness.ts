import { randomUUID } from 'node:crypto';
import { generateToken, hashPassword, hashToken } from '@aforo/db';
import { startTestDatabase } from '@aforo/db/testing';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { RouteOptions } from 'fastify';
import { GenericContainer, Wait } from 'testcontainers';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/config.js';
import { SESSION_COOKIE } from '../../src/identity/http/cookie.js';

const VALKEY_IMAGE =
  'valkey/valkey:9.2.2-alpine@sha256:63acba13b60aa26caba528dd1db935fc635607daf043cd49f76162187059784c';
export const ORIGIN = 'https://aforo.example';
export const PASSWORD = 'barco verde sobre lino';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface CallOptions {
  token?: string | null;
  body?: unknown;
  ip?: string;
  headers?: Record<string, string>;
}

export async function startHarness() {
  const [db, cache] = await Promise.all([
    startTestDatabase(),
    new GenericContainer(VALKEY_IMAGE)
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage('Ready to accept connections'))
      .start(),
  ]);
  const routes: string[] = [];
  const apps: NestFastifyApplication[] = [];
  const passwordHash = await hashPassword(PASSWORD);

  const start = async (cacheUrl: string) => {
    const app = await createApp(
      loadConfig({
        DATABASE_URL: db.appUrl,
        CACHE_URL: cacheUrl,
        PUBLIC_ORIGIN: ORIGIN,
        LOG_LEVEL: 'silent',
      }),
    );
    app
      .getHttpAdapter()
      .getInstance()
      .addHook('onRoute', ({ method, url }: RouteOptions) => {
        if (apps.length > 0) return;
        for (const m of [method].flat()) if (m !== 'HEAD') routes.push(`${m} ${url}`);
      });
    await app.init();
    apps.push(app);
    return app;
  };
  const app = await start(`redis://${cache.getHost()}:${String(cache.getMappedPort(6379))}`);

  let counter = 0;
  /** Cada petición sale de una IP distinta, salvo que la prueba fije una. */
  const call = (
    method: Method,
    url: string,
    { token, body, ip, headers }: CallOptions = {},
    target = app,
  ) => {
    const n = ++counter;
    return target.inject({
      method,
      url: `/api${url}`,
      headers: {
        origin: ORIGIN,
        'x-forwarded-for':
          ip ?? `10.${String((n >> 16) & 255)}.${String((n >> 8) & 255)}.${String(n & 255)}`,
        ...(token ? { cookie: `${SESSION_COOKIE}=${token}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });
  };

  const insert = async (sql: string, values: unknown[]) => {
    const { rows } = await db.app.query<{ id: string }>(sql, values);
    if (!rows[0]) throw new Error('Se esperaba una fila');
    return rows[0].id;
  };

  const addOccupancy = (spaceId: string, kind: 'event' | 'maintenance') => {
    const { startsAt, endsAt } = nextSlot();
    return insert(
      `INSERT INTO occupancies (space_id, kind, during)
       VALUES ($1, $2, tstzrange($3, $4)) RETURNING id`,
      [spaceId, kind, startsAt, endsAt],
    );
  };
  let slots = 0;
  /** Una hora distinta cada vez, desde pasado mañana, para que las pruebas no choquen. */
  const nextSlot = () => {
    const hour = 3_600_000;
    const start = Math.ceil(Date.now() / hour) * hour + (48 + slots++) * hour;
    return {
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(start + hour).toISOString(),
    };
  };

  return {
    app,
    db,
    call,
    nextSlot,
    addSpace: (venueId: string, capacity = 10) =>
      insert(
        `INSERT INTO spaces (venue_id, slug, name, description, capacity, min_minutes, max_minutes, layout)
         VALUES ($1, $2, 'Sala', '', $3, 30, 240,
                 '{"version":1,"width":4,"depth":3,"height":3,"arrangements":[{"key":"open","items":[]}]}') RETURNING id`,
        [venueId, `sala-${String(++counter)}`, capacity],
      ),
    addMaintenance: (spaceId: string) => addOccupancy(spaceId, 'maintenance'),
    addEvent: async (spaceId: string, capacity = 10) =>
      insert(
        `INSERT INTO events (occupancy_id, title, description, capacity)
         VALUES ($1, 'Taller', '', $2) RETURNING id`,
        [await addOccupancy(spaceId, 'event'), capacity],
      ),
    start,
    routes,
    addUser: async (options: { role?: 'member' | 'admin'; active?: boolean } = {}) => {
      const email = `persona${String(++counter)}@example.test`;
      const id = await insert(
        `INSERT INTO users (email, display_name, role, password_hash) VALUES ($1, 'Persona', $2, $3) RETURNING id`,
        [email, options.role ?? 'member', options.active === false ? null : passwordHash],
      );
      return { id, email };
    },
    /** Abierta día y noche. */
    addVenue: async () => {
      const id = await insert(
        `INSERT INTO venues (slug, name, city, address, timezone)
         VALUES ($1, 'Sede', 'Madrid', 'Calle 1', 'Etc/UTC') RETURNING id`,
        [`sede-${String(++counter)}`],
      );
      await db.app.query(
        `INSERT INTO opening_hours (venue_id, weekday, opens_at, closes_at)
         SELECT $1, d, '00:00', '24:00' FROM generate_series(1, 7) d`,
        [id],
      );
      return id;
    },
    addManager: (venueId: string, userId: string) =>
      db.app.query(
        'INSERT INTO venue_memberships (venue_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [venueId, userId],
      ),
    addSession: async (userId: string) => {
      const token = generateToken();
      const id = await insert(
        `INSERT INTO auth_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, now() + interval '1 day') RETURNING id`,
        [userId, hashToken(token)],
      );
      return { id, token };
    },
    addPasswordLink: async (userId: string, validity = '1 hour') => {
      const token = generateToken();
      await insert(
        `INSERT INTO password_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, now() + $3::interval) RETURNING id`,
        [userId, hashToken(token), validity],
      );
      return token;
    },
    stop: async () => {
      await Promise.all(apps.map((instance) => instance.close()));
      await Promise.all([db.stop(), cache.stop()]);
    },
  };
}
export type Harness = Awaited<ReturnType<typeof startHarness>>;

export function sessionCookie(response: { headers: Record<string, unknown> }) {
  const raw = response.headers['set-cookie'];
  const header = typeof raw === 'string' ? raw : '';
  return { header, token: new RegExp(`${SESSION_COOKIE}=([\\w-]+)`).exec(header)?.[1] ?? null };
}

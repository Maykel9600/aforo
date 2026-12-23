// Prueba de carga en un proyecto de Compose aparte, que se borra al terminar.
//   node scripts/load.mjs           uso normal, reservas y 200 personas por una misma sala
//   node scripts/load.mjs limite    consultas cada vez más rápidas, para ver dónde está el techo
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
// Las mismas reglas que comprueban las pruebas de concurrencia.
import { findViolations } from '../packages/booking/test/support/invariants.ts';

const K6 =
  'grafana/k6:2.4.0@sha256:d41bb79cd8de5a7ad619b53570e3712633e8bff0937010a5c6c57a4747e7a276';
const PROJECT = 'aforo-carga';
const USERS = 1000;
const mode = process.argv[2] ?? 'normal';
if (!['normal', 'limite'].includes(mode)) throw new Error(`Modo desconocido: ${mode}`);

const env = { ...process.env, PUBLIC_ORIGIN: 'http://localhost', LOG_LEVEL: 'warn' };
const compose = (...args) => [
  'compose',
  '-p',
  PROJECT,
  '-f',
  'compose.yaml',
  '-f',
  'compose.load.yaml',
  ...args,
];
const run = (args, options = {}) =>
  execFileSync('docker', args, { env, encoding: 'utf8', maxBuffer: 1 << 26, ...options });
const sql = (text) =>
  run(
    compose(
      'exec',
      '-T',
      'db',
      'psql',
      '-U',
      'aforo_owner',
      'aforo',
      '-qtAX',
      '-v',
      'ON_ERROR_STOP=1',
    ),
    { input: text },
  ).trim();
const pool = {
  query: async (text) => ({ rowCount: Number(sql(`SELECT count(*) FROM (${text}) AS filas;`)) }),
};

const data = mkdtempSync(join(tmpdir(), 'aforo-carga-'));
try {
  console.log('Preparando un entorno limpio...');
  run(compose('up', '--build', '--wait', 'api', 'worker', 'mailpit'), { stdio: 'pipe' });
  run(compose('run', '--rm', '-e', 'ALLOW_SEED=true', 'migrate', 'node', 'dist/cli/seed.js'), {
    stdio: 'pipe',
  });

  const sessions = Array.from({ length: USERS }, () => randomBytes(32).toString('base64url'));
  const hashes = sessions.map((t) => `('${createHash('sha256').update(t).digest('hex')}')`);
  // 57 salas y 100.000 reservas pasadas: con la base de datos casi vacía todo parece rápido.
  const [spaceIds, eventId] = JSON.parse(
    sql(`
      CREATE TEMP TABLE claves (n int GENERATED ALWAYS AS IDENTITY, hash text);
      INSERT INTO claves (hash) VALUES ${hashes.join(',')};
      INSERT INTO users (email, display_name)
        SELECT 'carga' || n || '@example.test', 'Carga ' || n FROM claves;
      INSERT INTO auth_sessions (user_id, token_hash, expires_at)
        SELECT u.id, decode(c.hash, 'hex'), now() + interval '1 day'
        FROM claves c JOIN users u ON u.email = 'carga' || c.n || '@example.test';
      INSERT INTO spaces (venue_id, slug, name, description, capacity, min_minutes, max_minutes,
                          buffer_minutes, layout)
        SELECT venue_id, slug || '-' || n, name || ' ' || n, description, capacity, 60, 240, 15, layout
        FROM (SELECT * FROM spaces ORDER BY slug LIMIT 5) s, generate_series(1, 10) n;
      CREATE TEMP TABLE pasado AS
        SELECT s.id AS space_id, uuidv7() AS occupancy_id, uuidv7() AS booking_id,
               date_trunc('hour', now()) - n * interval '2 hours' - interval '1 year' AS starts_at,
               (SELECT id FROM users WHERE email = 'carga' || (1 + n % ${USERS}) || '@example.test') AS user_id
        FROM spaces s, generate_series(1, 1755) n;
      INSERT INTO occupancies (id, space_id, kind, during)
        SELECT occupancy_id, space_id, 'booking', tstzrange(starts_at, starts_at + interval '1 hour') FROM pasado;
      INSERT INTO bookings (id, user_id, occupancy_id, starts_at, ends_at, policy)
        SELECT booking_id, user_id, occupancy_id, starts_at, starts_at + interval '1 hour',
               '{"freeCancellationHours":24}' FROM pasado;
      INSERT INTO audit_log (actor_id, action, entity, entity_id)
        SELECT user_id, 'booking.created', 'booking', id FROM bookings;
      WITH sala AS (SELECT id FROM spaces WHERE slug = 'rotativa'),
           o AS (INSERT INTO occupancies (space_id, kind, during)
                 SELECT id, 'event', tstzrange(date_trunc('day', now()) + interval '80 days 10 hours',
                                               date_trunc('day', now()) + interval '80 days 12 hours')
                 FROM sala RETURNING id)
        INSERT INTO events (occupancy_id, title, description, capacity)
        SELECT id, 'Taller de carga', '', 20 FROM o;
      ANALYZE;
      SELECT json_build_array(
        (SELECT json_agg(id) FROM spaces WHERE slug LIKE '%-%'),
        (SELECT id FROM events WHERE title = 'Taller de carga'));`),
  );
  const before = await findViolations(pool);
  if (before.length > 0)
    throw new Error(`Los datos de partida no son válidos: ${before.join('; ')}`);

  // Una hora que el resto de la prueba no toca: el primer martes tras cuatro días.
  const start = new Date(Date.now() + 4 * 86_400_000);
  while (start.getUTCDay() !== 2) start.setUTCDate(start.getUTCDate() + 1);
  start.setUTCHours(15, 0, 0, 0);
  const space = {
    spaceId: spaceIds[0],
    attendees: 1,
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 3_600_000).toISOString(),
  };
  writeFileSync(
    join(data, 'datos.json'),
    JSON.stringify({ sessions, spaces: spaceIds, stampede: { space, eventId } }),
  );

  console.log('Cargando...');
  const k6 = spawnSync(
    'docker',
    [
      ...['run', '--rm', '--network', `${PROJECT}_backend`],
      ...[
        '-e',
        `MODO=${mode}`,
        '-e',
        `ORIGIN=${env.PUBLIC_ORIGIN}`,
        '-e',
        'K6_NO_USAGE_REPORT=true',
      ],
      ...['-v', `${resolve('infra/k6')}:/k6:ro`, '-v', `${data}:/datos:ro`],
      ...[K6, 'run', '--quiet', '--no-color', '/k6/carga.js'],
    ],
    { stdio: 'inherit' },
  );

  const problems = await findViolations(pool);
  if (mode === 'normal') {
    if (k6.status !== 0) problems.push('k6 no cumple algún umbral');
    const winners = Number(
      sql(`SELECT count(*) FROM bookings b JOIN occupancies o ON o.id = b.occupancy_id
           WHERE o.space_id = '${space.spaceId}' AND b.starts_at = '${space.startsAt}'
             AND b.status = 'confirmed';`),
    );
    if (winners !== 1) problems.push(`la sala disputada tiene ${winners} reservas`);
    const started = Date.now();
    const pending = () =>
      Number(
        sql(`SELECT count(*) FROM pgboss.job WHERE name = 'mail.booking' AND state < 'completed';`),
      );
    let left = pending();
    const total = left;
    while (left > 0 && Date.now() - started < 60_000) {
      await sleep(1000);
      left = pending();
    }
    const seconds = Math.round((Date.now() - started) / 1000);
    console.log(`Correos sin enviar al acabar: ${total}; ${seconds} s después: ${left}`);
    if (left > 0) problems.push('la cola de correo no se vacía en un minuto');
  }
  const errors = run(compose('logs', 'api', '--no-log-prefix'))
    .split('\n')
    .filter((line) => line.includes('"level":50'));
  if (errors.length > 0)
    problems.push(`${errors.length} errores en la API: ${errors[0].slice(0, 400)}`);

  if (problems.length > 0) {
    console.error(`FALLO  ${problems.join('\n       ')}`);
    process.exitCode = 1;
  } else console.log('ok     sin solapes, sin plazas de más y sin errores en la API');
} finally {
  rmSync(data, { recursive: true, force: true });
  // Solo borra lo de este proyecto, que se ha creado arriba.
  if (process.env.CONSERVAR)
    console.log(`Se conserva: docker compose -p ${PROJECT} down --volumes`);
  else run(compose('down', '--volumes'), { stdio: 'pipe' });
}

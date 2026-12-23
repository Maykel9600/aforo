import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateDatabase } from '../src/migrate.js';
import { DEFAULT_REFERENCE_DATE, seedDatabase } from '../src/seed/index.js';
import { startTestDatabase, type TestDatabase } from '../src/testing.js';

const TABLES = [
  'users',
  'venues',
  'venue_memberships',
  'opening_hours',
  'spaces',
  'equipment',
  'space_equipment',
  'occupancies',
  'events',
  'bookings',
  'waitlist_entries',
];
const options = { referenceDate: DEFAULT_REFERENCE_DATE, password: 'only-for-tests' };

let db: TestDatabase;
let first: pg.Client;
let second: pg.Client;

async function fingerprint(client: pg.Client) {
  const result: Record<string, unknown> = {};
  for (const table of TABLES) {
    const { rows } = await client.query<{ total: number; hash: string }>(
      `SELECT count(*)::int AS total, md5(string_agg(t::text, '|' ORDER BY t::text)) AS hash FROM ${table} t`,
    );
    result[table] = rows[0];
  }
  return result;
}

beforeAll(async () => {
  db = await startTestDatabase();
  await db.owner.query('CREATE DATABASE second');
  const url = new URL(db.options.ownerUrl);
  url.pathname = '/second';
  await migrateDatabase({ ...db.options, ownerUrl: url.href });
  first = new pg.Client({ connectionString: db.options.ownerUrl });
  second = new pg.Client({ connectionString: url.href });
  await Promise.all([first.connect(), second.connect()]);
  await seedDatabase(first, options);
  await seedDatabase(second, options);
});
afterAll(async () => {
  await Promise.all([first.end(), second.end()]);
  await db.stop();
});

describe('seed', () => {
  it('genera exactamente los mismos datos en dos bases vacías', async () => {
    const data = await fingerprint(first);
    expect(await fingerprint(second)).toEqual(data);
    for (const table of TABLES) expect(data[table], table).not.toMatchObject({ total: 0 });
  });

  it('no hace nada si ya hay datos', async () => {
    const before = await fingerprint(first);
    expect(await seedDatabase(first, options)).toBe('skipped');
    expect(await fingerprint(first)).toEqual(before);
  });

  it('las plazas ocupadas coinciden con las reservas confirmadas', async () => {
    const { rows } = await first.query(
      `SELECT e.id FROM events e LEFT JOIN bookings b ON b.event_id = e.id AND b.status = 'confirmed'
       GROUP BY e.id HAVING coalesce(sum(b.seats), 0) <> e.seats_taken`,
    );
    expect(rows).toEqual([]);
  });

  it('toda ocupación cae dentro del horario local de su sede', async () => {
    const { rows } = await first.query(
      `SELECT o.id FROM occupancies o JOIN spaces s ON s.id = o.space_id JOIN venues v ON v.id = s.venue_id
       WHERE NOT EXISTS (SELECT 1 FROM opening_hours h WHERE h.venue_id = v.id
         AND h.weekday = extract(isodow FROM lower(o.during) AT TIME ZONE v.timezone)
         AND (lower(o.during) AT TIME ZONE v.timezone)::time >= h.opens_at
         AND (upper(o.during) AT TIME ZONE v.timezone)::time <= h.closes_at)`,
    );
    expect(rows).toEqual([]);
  });

  it('rechaza una fecha de referencia que no sea lunes', async () => {
    await expect(seedDatabase(first, { referenceDate: '2027-01-12' })).rejects.toThrow('lunes');
  });
});

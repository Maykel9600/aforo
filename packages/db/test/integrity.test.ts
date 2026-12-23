import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateDatabase } from '../src/migrate.js';
import { startTestDatabase, type TestDatabase } from '../src/testing.js';

let db: TestDatabase;
let userId: string;
let venueId: string;

const LAYOUT = { version: 1, width: 4, depth: 3, height: 3, arrangements: [] };

const one = async (pool: pg.Pool, sql: string, values: unknown[] = []) => {
  const { rows } = await pool.query<{ id: string }>(sql, values);
  const row = rows[0];
  if (!row) throw new Error('Se esperaba una fila');
  return row.id;
};

let spaceCount = 0;
/** Cada prueba usa su propia sala, así no se estorban entre sí. */
const newSpace = () =>
  one(
    db.app,
    `INSERT INTO spaces (venue_id, slug, name, description, capacity, min_minutes, max_minutes, layout)
     VALUES ($1, $2, 'Sala', '', 8, 30, 240, $3) RETURNING id`,
    [venueId, `sala-${String(++spaceCount)}`, LAYOUT],
  );

const occupy = (spaceId: string, during: string, buffer = 0, kind = 'booking') =>
  one(
    db.app,
    `INSERT INTO occupancies (space_id, kind, during, buffer_minutes, expires_at)
     VALUES ($1, $2::occupancy_kind, $3, $4, CASE WHEN $2 = 'hold' THEN now() END) RETURNING id`,
    [spaceId, kind, during, buffer],
  );

const slot = (from: string, to: string) => `[2027-01-11 ${from}+00,2027-01-11 ${to}+00)`;
const failsWith = (code: string) => expect.objectContaining({ code }) as unknown;

beforeAll(async () => {
  db = await startTestDatabase();
  userId = await one(
    db.app,
    `INSERT INTO users (email, display_name) VALUES ('ana@example.test', 'Ana') RETURNING id`,
  );
  venueId = await one(
    db.app,
    `INSERT INTO venues (slug, name, city, address, timezone)
     VALUES ('centro', 'Centro', 'Madrid', 'Calle 1', 'Europe/Madrid') RETURNING id`,
  );
});
afterAll(() => db.stop());

describe('ocupación de salas', () => {
  it.each(['booking', 'hold', 'event', 'maintenance'])(
    'rechaza una reserva que se solapa con: %s',
    async (kind) => {
      const space = await newSpace();
      await occupy(space, slot('10:00', '11:00'), 0, kind);
      await expect(occupy(space, slot('10:30', '11:30'))).rejects.toEqual(failsWith('23P01'));
    },
  );

  it('acepta franjas contiguas y la misma franja en otra sala', async () => {
    const space = await newSpace();
    await occupy(space, slot('10:00', '11:00'));
    await occupy(space, slot('11:00', '12:00'));
    await occupy(await newSpace(), slot('10:00', '11:00'));
  });

  it('respeta el margen de limpieza, incluso si se intenta falsear', async () => {
    const space = await newSpace();
    const id = await occupy(space, slot('10:00', '11:00'), 15);
    await db.app.query(`UPDATE occupancies SET blocked = 'empty' WHERE id = $1`, [id]);
    await expect(occupy(space, slot('11:14', '12:00'))).rejects.toEqual(failsWith('23P01'));
    await occupy(space, slot('11:15', '12:00'));
  });

  it('una ocupación liberada deja libre la franja', async () => {
    const space = await newSpace();
    const id = await occupy(space, slot('10:00', '11:00'));
    await db.app.query(
      `UPDATE occupancies SET status = 'released', released_at = now() WHERE id = $1`,
      [id],
    );
    await occupy(space, slot('10:00', '11:00'));
  });

  it.each([
    ['vacío', 'empty'],
    ['sin fin', '[2027-01-11 10:00+00,)'],
    ['infinito', '[2027-01-11 10:00+00,infinity)'],
    ['con extremo superior incluido', '[2027-01-11 10:00+00,2027-01-11 11:00+00]'],
  ])('rechaza un intervalo %s', async (_name, during) => {
    await expect(occupy(await newSpace(), during)).rejects.toEqual(failsWith('23514'));
  });

  it('con 200 inserciones simultáneas solo entra una', async () => {
    const space = await newSpace();
    const results = await Promise.allSettled(
      Array.from({ length: 200 }, () => occupy(space, slot('10:00', '11:00'))),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const { rows } = await db.app.query('SELECT 1 FROM occupancies WHERE space_id = $1', [space]);
    expect(rows).toHaveLength(1);
  });
});

describe('plazas de eventos', () => {
  it('200 peticiones a un evento de 20 plazas ocupan exactamente 20', async () => {
    const occupancy = await occupy(await newSpace(), slot('10:00', '11:00'), 0, 'event');
    const event = await one(
      db.app,
      `INSERT INTO events (occupancy_id, title, description, capacity)
       VALUES ($1, 'Taller', '', 20) RETURNING id`,
      [occupancy],
    );
    const attempts = await Promise.all(
      Array.from({ length: 200 }, () =>
        db.app.query(
          `UPDATE events SET seats_taken = seats_taken + 1
           WHERE id = $1 AND seats_taken + 1 <= capacity RETURNING seats_taken`,
          [event],
        ),
      ),
    );
    expect(attempts.filter((a) => a.rowCount === 1)).toHaveLength(20);
    await expect(
      db.app.query('UPDATE events SET seats_taken = 21 WHERE id = $1', [event]),
    ).rejects.toEqual(failsWith('23514'));
  });
});

describe('permisos del rol de ejecución', () => {
  it.each([
    ['modificar la auditoría', `UPDATE audit_log SET action = 'x'`],
    ['borrar la auditoría', 'DELETE FROM audit_log'],
    ['vaciar la auditoría', 'TRUNCATE audit_log'],
    ['borrar reservas', 'DELETE FROM bookings'],
    ['borrar usuarios', 'DELETE FROM users'],
    ['crear tablas', 'CREATE TABLE intruder (id int)'],
    ['quitar la constraint', 'ALTER TABLE occupancies DROP CONSTRAINT occupancies_no_overlap'],
  ])('no puede %s', async (_name, sql) => {
    await expect(db.app.query(sql)).rejects.toEqual(failsWith('42501'));
  });

  it('puede añadir entradas de auditoría', async () => {
    await one(
      db.app,
      `INSERT INTO audit_log (actor_id, action, entity, entity_id)
       VALUES ($1, 'user.created', 'user', $1) RETURNING id`,
      [userId],
    );
  });
});

describe('datos maestros', () => {
  it('no admite dos cuentas activas con el mismo correo, aunque cambien mayúsculas', async () => {
    await expect(
      db.app.query(`INSERT INTO users (email, display_name) VALUES ('ANA@example.test', 'Otra')`),
    ).rejects.toEqual(failsWith('23505'));
  });

  it('rechaza una zona horaria inexistente', async () => {
    await expect(
      db.app.query(`UPDATE venues SET timezone = 'Europe/Atlantis' WHERE id = $1`, [venueId]),
    ).rejects.toEqual(failsWith('22023'));
  });

  it('actualiza updated_at en cada cambio', async () => {
    const { rows } = await db.app.query<{ ok: boolean }>(
      `UPDATE venues SET name = 'Centro 2' WHERE id = $1 RETURNING updated_at > created_at AS ok`,
      [venueId],
    );
    expect(rows[0]?.ok).toBe(true);
  });
});

it('migrar de nuevo no cambia nada', async () => {
  const applied = async () => {
    const { rows } = await db.owner.query<{ hash: string }>(
      'SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id',
    );
    return rows;
  };
  const before = await applied();
  await migrateDatabase(db.options);
  expect(await applied()).toEqual(before);
});

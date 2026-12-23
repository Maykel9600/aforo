import type pg from 'pg';
import { hashPassword } from '../passwords.js';
import { EQUIPMENT, EVENTS, PEOPLE, VENUES } from './catalog.js';
import { createRandom, stableId } from './deterministic.js';
import { buildLayout } from './layouts.js';

export interface SeedOptions {
  /** Lunes a partir del cual se generan los datos (AAAA-MM-DD). */
  referenceDate: string;
  /** Contraseña común de las cuentas de ejemplo. Sin ella, no pueden iniciar sesión. */
  password?: string | undefined;
}
export const DEFAULT_REFERENCE_DATE = '2027-01-11';
const DAYS = 12;

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const isoWeekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const slugify = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll(' ', '.');

/** Inserta los datos de ejemplo una sola vez. Mismas opciones, mismos datos. */
export async function seedDatabase(
  client: pg.ClientBase,
  { referenceDate, password }: SeedOptions,
): Promise<'seeded' | 'skipped'> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate) || Number.isNaN(Date.parse(referenceDate))) {
    throw new Error('La fecha de referencia debe tener el formato AAAA-MM-DD');
  }
  if (isoWeekday(referenceDate) !== 1) throw new Error('La fecha de referencia debe ser un lunes');

  await client.query('BEGIN');
  try {
    // Dos ejecuciones simultáneas se ordenan: la segunda verá los datos y no hará nada.
    await client.query('SELECT pg_advisory_xact_lock(727002)');
    const { rowCount } = await client.query('SELECT 1 FROM venues LIMIT 1');
    if (rowCount) {
      await client.query('ROLLBACK');
      return 'skipped';
    }
    await insertAll(client, referenceDate, password);
    await client.query('COMMIT');
    return 'seeded';
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function insertAll(
  client: pg.ClientBase,
  monday: string,
  password: string | undefined,
): Promise<void> {
  const random = createRandom(20_270_111);
  const createdAt = `${addDays(monday, -30)}T09:00:00Z`;
  const insert = async (table: string, row: Record<string, unknown>) => {
    const columns = Object.keys(row);
    await client.query(
      `INSERT INTO ${table} (${columns.join(', ')})
       VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(row),
    );
  };
  const audited = { created_at: createdAt, updated_at: createdAt };

  const addUser = async (key: string, name: string, role: 'member' | 'admin' = 'member') => {
    const id = stableId(`user:${key}`);
    await insert('users', {
      id,
      email: `${key}@example.test`,
      display_name: name,
      role,
      // Sal fija por usuario: el seed debe producir siempre los mismos datos.
      password_hash:
        password === undefined
          ? null
          : await hashPassword(password, Buffer.from(id.replaceAll('-', ''), 'hex')),
      ...audited,
    });
    return id;
  };
  await addUser('admin', 'Administración', 'admin');
  const members: string[] = [];
  for (const name of PEOPLE) members.push(await addUser(slugify(name), name));

  for (const [code, name] of EQUIPMENT) {
    await insert('equipment', { id: stableId(`equipment:${code}`), code, name });
  }

  /** Convierte hora local de la sede en instantes, dejando el cambio de hora a PostgreSQL. */
  const occupy = async (o: {
    key: string;
    spaceId: string;
    timezone: string;
    day: string;
    from: number;
    to: number;
    buffer: number;
    kind: 'booking' | 'event' | 'maintenance';
  }) => {
    const id = stableId(`occupancy:${o.key}`);
    const { rows } = await client.query<{ starts_at: Date; ends_at: Date }>(
      `INSERT INTO occupancies (id, space_id, kind, during, buffer_minutes, created_at)
       VALUES ($1, $2, $3, tstzrange($4::timestamp AT TIME ZONE $6, $5::timestamp AT TIME ZONE $6), $7, $8)
       RETURNING lower(during) AS starts_at, upper(during) AS ends_at`,
      [
        id,
        o.spaceId,
        o.kind,
        `${o.day} ${clock(o.from)}`,
        `${o.day} ${clock(o.to)}`,
        o.timezone,
        o.buffer,
        createdAt,
      ],
    );
    const row = rows[0];
    if (!row) throw new Error('La ocupación no se insertó');
    return { id, starts_at: row.starts_at, ends_at: row.ends_at };
  };

  for (const venue of VENUES) {
    const venueId = stableId(`venue:${venue.slug}`);
    const { slug, name, city, address, timezone } = venue;
    await insert('venues', { id: venueId, slug, name, city, address, timezone, ...audited });
    const managerId = await addUser(`gestion.${slug}`, `Gestión ${name}`);
    await insert('venue_memberships', {
      user_id: managerId,
      venue_id: venueId,
      created_at: createdAt,
    });
    for (const weekday of venue.weekdays) {
      await insert('opening_hours', {
        id: stableId(`hours:${slug}:${weekday}`),
        venue_id: venueId,
        weekday,
        opens_at: clock(venue.hours[0] * 60),
        closes_at: clock(venue.hours[1] * 60),
      });
    }

    for (const space of venue.spaces) {
      const spaceKey = `${slug}:${space.slug}`;
      const spaceId = stableId(`space:${spaceKey}`);
      const [width, depth] = space.size;
      await insert('spaces', {
        id: spaceId,
        venue_id: venueId,
        slug: space.slug,
        name: space.name,
        description: space.description,
        capacity: space.capacity,
        min_minutes: space.minutes[0],
        max_minutes: space.minutes[1],
        buffer_minutes: space.buffer,
        free_cancellation_hours: space.freeCancellationHours,
        layout: buildLayout(
          { width, depth, seats: space.capacity, equipment: space.equipment },
          space.arrangements,
        ),
        ...audited,
      });
      for (const code of space.equipment) {
        await insert('space_equipment', {
          space_id: spaceId,
          equipment_id: stableId(`equipment:${code}`),
        });
      }

      const eventDays = new Set<number>();
      for (const event of EVENTS) {
        if (event.venue !== slug || event.space !== space.slug) continue;
        eventDays.add(event.day);
        const key = `event:${spaceKey}:${event.day}`;
        const occupancy = await occupy({
          key,
          spaceId,
          timezone,
          day: addDays(monday, event.day),
          from: event.hour * 60,
          to: (event.hour + event.hours) * 60,
          buffer: space.buffer,
          kind: 'event',
        });
        const eventId = stableId(key);
        await insert('events', {
          id: eventId,
          occupancy_id: occupancy.id,
          title: event.title,
          description: event.description,
          capacity: event.capacity,
          seats_taken: event.seats,
          free_cancellation_hours: space.freeCancellationHours,
          ...audited,
        });
        for (const [i, userId] of members.entries()) {
          if (i < event.seats) {
            await insert('bookings', {
              id: stableId(`booking:${key}:${i}`),
              user_id: userId,
              event_id: eventId,
              starts_at: occupancy.starts_at,
              ends_at: occupancy.ends_at,
              policy: { freeCancellationHours: space.freeCancellationHours },
              ...audited,
            });
          } else if (event.seats === event.capacity) {
            await insert('waitlist_entries', {
              id: stableId(`waitlist:${key}:${i}`),
              user_id: userId,
              event_id: eventId,
              ...audited,
            });
          }
        }
      }

      for (let offset = 0; offset < DAYS; offset++) {
        const day = addDays(monday, offset);
        if (eventDays.has(offset) || !venue.weekdays.includes(isoWeekday(day))) continue;
        // Una franja de mantenimiento por sala; el resto del día, reservas sueltas.
        const maintenance = offset === 8;
        const closes = venue.hours[1] * 60;
        let cursor = venue.hours[0] * 60 + random.int(0, 4) * 30;
        for (let n = 0; ; n++) {
          const duration = maintenance ? 120 : space.minutes[0] * random.int(1, 3);
          if (cursor + duration > closes) break;
          const key = `${spaceKey}:${offset}:${n}`;
          const base = {
            key,
            spaceId,
            timezone,
            day,
            from: cursor,
            to: cursor + duration,
            buffer: space.buffer,
          };
          if (maintenance) {
            await occupy({ ...base, kind: 'maintenance' });
            break;
          }
          if (random.chance(0.45)) {
            const occupancy = await occupy({ ...base, kind: 'booking' });
            await insert('bookings', {
              id: stableId(`booking:${key}`),
              user_id: random.pick(members),
              occupancy_id: occupancy.id,
              starts_at: occupancy.starts_at,
              ends_at: occupancy.ends_at,
              policy: { freeCancellationHours: space.freeCancellationHours },
              ...audited,
            });
          }
          cursor = Math.ceil((cursor + duration + space.buffer) / 30) * 30 + random.int(0, 3) * 30;
        }
      }
    }
  }
}

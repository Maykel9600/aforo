import type { AvailabilityView, Slot } from '@aforo/contracts';
import { schema, type Database } from '@aforo/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { findAlternatives } from './domain/alternatives.js';
import { toLocalTime } from './domain/local-time.js';
import type { Range } from './domain/policy.js';
import { BookingError } from './errors.js';

const { spaces, venues } = schema;

const toSlot = ({ startsAt, endsAt }: Range): Slot => ({
  startsAt: startsAt.toISOString(),
  endsAt: endsAt.toISOString(),
});
const toDates = ({ startsAt, endsAt }: Slot): Range => ({
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
});

/** Horario y ocupación por día local. PostgreSQL resuelve zonas y cambios de hora. */
export async function getAvailability(
  db: Database,
  spaceId: string,
  from: string,
  days: number,
): Promise<AvailabilityView> {
  const [space] = await db
    .select({ bufferMinutes: spaces.bufferMinutes, timezone: venues.timezone })
    .from(spaces)
    .innerJoin(venues, and(eq(venues.id, spaces.venueId), isNull(venues.deletedAt)))
    .where(and(eq(spaces.id, spaceId), isNull(spaces.deletedAt)));
  if (!space) throw new BookingError('not_found');

  interface Row extends Record<string, unknown> {
    date: string;
    open: { s: string; e: string }[];
    busy: { s: string; e: string }[];
  }
  const { rows } = await db.execute<Row>(sql`
    WITH days AS (
      SELECT d::date AS day,
             d::timestamp AT TIME ZONE ${space.timezone} AS starts,
             (d + interval '1 day')::timestamp AT TIME ZONE ${space.timezone} AS ends
      FROM generate_series(${from}::date::timestamp,
                           ${from}::date + ${days - 1}::int, interval '1 day') d
    )
    SELECT to_char(day, 'YYYY-MM-DD') AS date,
      coalesce((
        SELECT json_agg(json_build_object(
                 's', (day + h.opens_at) AT TIME ZONE ${space.timezone},
                 'e', (day + h.closes_at) AT TIME ZONE ${space.timezone}) ORDER BY h.opens_at)
        FROM opening_hours h JOIN spaces s ON s.venue_id = h.venue_id
        WHERE s.id = ${spaceId} AND h.weekday = extract(isodow FROM day)
      ), '[]') AS open,
      coalesce((
        SELECT json_agg(json_build_object('s', lower(o.blocked), 'e', upper(o.blocked))
                        ORDER BY o.blocked)
        FROM occupancies o
        WHERE o.space_id = ${spaceId} AND o.status = 'active'
          AND o.blocked && tstzrange(starts, ends)
      ), '[]') AS busy
    FROM days ORDER BY day`);

  const normalize = (ranges: { s: string; e: string }[]) =>
    ranges.map(({ s, e }) => toSlot({ startsAt: new Date(s), endsAt: new Date(e) }));
  return {
    ...space,
    days: rows.map((row) => ({
      date: row.date,
      open: normalize(row.open),
      busy: normalize(row.busy),
    })),
  };
}

export async function suggestAlternatives(
  db: Database,
  spaceId: string,
  wanted: Range,
  now: Date,
): Promise<Slot[]> {
  const [space] = await db
    .select({ timezone: venues.timezone })
    .from(spaces)
    .innerJoin(venues, eq(venues.id, spaces.venueId))
    .where(eq(spaces.id, spaceId));
  if (!space) return [];
  const { date } = toLocalTime(wanted.startsAt, space.timezone);
  const { days, bufferMinutes } = await getAvailability(db, spaceId, date, 1);
  const day = days[0] ?? { open: [], busy: [] };
  return findAlternatives(
    wanted,
    { open: day.open.map(toDates), busy: day.busy.map(toDates) },
    { bufferMinutes, now, limit: 3 },
  ).map(toSlot);
}

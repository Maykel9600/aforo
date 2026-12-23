import type { Database } from '@aforo/db';
import { sql, type SQL } from 'drizzle-orm';
import type { Range } from './domain/policy.js';

/*
 * Un vistazo antes de ponerse a la cola. Cuando cientos de personas piden lo mismo, quienes
 * llegan tarde reciben la respuesta con una sola consulta, sin ocupar una conexión mientras
 * esperan un bloqueo que otras peticiones también necesitan.
 *
 * Solo sirve para decir que no, y solo cuando no hay duda: si las hay (una petición
 * repetida, una oferta vencida), decide el camino normal, con bloqueos y restricciones.
 */

const isNewRequest = (userId: string, key: string): SQL => sql`NOT EXISTS (
  SELECT 1 FROM idempotency_keys WHERE user_id = ${userId} AND key = ${key})`;

async function isTrue(db: Database, condition: SQL): Promise<boolean> {
  const { rows } = await db.execute<{ yes: boolean }>(sql`SELECT (${condition}) AS yes`);
  return rows[0]?.yes === true;
}

export async function isPlainlyTaken(
  db: Database,
  request: { userId: string; key: string; spaceId: string; range: Range; now: Date },
): Promise<boolean> {
  const { userId, key, spaceId, now } = request;
  const { startsAt, endsAt } = request.range;
  if (endsAt <= startsAt) return false;
  return isTrue(
    db,
    sql`${isNewRequest(userId, key)} AND EXISTS (
      SELECT 1 FROM spaces s JOIN occupancies o ON o.space_id = s.id
        JOIN venues v ON v.id = s.venue_id AND v.deleted_at IS NULL
      WHERE s.id = ${spaceId} AND s.deleted_at IS NULL AND o.status = 'active'
        AND (o.expires_at IS NULL OR o.expires_at > ${now.toISOString()}::timestamptz)
        AND o.blocked && tstzrange(${startsAt.toISOString()}::timestamptz,
          ${endsAt.toISOString()}::timestamptz + make_interval(mins => s.buffer_minutes)))`,
  );
}

export async function isPlainlySoldOut(
  db: Database,
  request: { userId: string; key: string; eventId: string; seats: number; now: Date },
): Promise<boolean> {
  const { userId, key, eventId, seats, now } = request;
  return isTrue(
    db,
    sql`${isNewRequest(userId, key)}
      AND EXISTS (SELECT 1 FROM events WHERE id = ${eventId} AND status = 'scheduled'
        AND seats_taken + ${seats}::int > capacity)
      AND NOT EXISTS (SELECT 1 FROM bookings
        WHERE event_id = ${eventId} AND user_id = ${userId} AND status = 'confirmed')
      AND NOT EXISTS (SELECT 1 FROM waitlist_entries WHERE event_id = ${eventId} AND (
        (status IN ('waiting', 'offered') AND user_id = ${userId})
        OR (status = 'offered' AND offer_expires_at <= ${now.toISOString()}::timestamptz)))`,
  );
}

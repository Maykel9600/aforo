import { schema, type Transaction } from '@aforo/db';
import { and, eq, isNull } from 'drizzle-orm';
import { BookingError } from './errors.js';
import { rangeEnd, rangeStart } from './ranges.js';

const { events, occupancies, spaces, users, venues } = schema;

/*
 * Orden obligatorio: usuario → evento → sala → resto de filas. Quien necesite varios
 * los pide en ese orden; así no hay ciclos. Ordenan el trabajo y dan respuestas claras,
 * pero la garantía contra solapes y sobreventa son las constraints de la base de datos.
 */

/** Serializa las reservas de una persona, para que sus límites se cuenten bien. */
export async function lockUser(tx: Transaction, userId: string): Promise<void> {
  const [user] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .for('no key update');
  if (!user) throw new BookingError('not_found');
}

export async function lockEvent(tx: Transaction, eventId: string) {
  const [event] = await tx.select().from(events).where(eq(events.id, eventId)).for('no key update');
  if (!event) throw new BookingError('not_found');
  const [place] = await tx
    .select({
      spaceId: occupancies.spaceId,
      venueId: spaces.venueId,
      startsAt: rangeStart(occupancies.during),
      endsAt: rangeEnd(occupancies.during),
    })
    .from(occupancies)
    .innerJoin(spaces, eq(spaces.id, occupancies.spaceId))
    .where(eq(occupancies.id, event.occupancyId));
  if (!place) throw new BookingError('not_found');
  return { ...event, ...place };
}
export type LockedEvent = Awaited<ReturnType<typeof lockEvent>>;

/** Una sala borrada no admite reservas, pero sus reservas existentes sí se pueden cancelar. */
export async function lockSpace(tx: Transaction, spaceId: string, allowDeleted = false) {
  const [space] = await tx
    .select()
    .from(spaces)
    .where(and(eq(spaces.id, spaceId), allowDeleted ? undefined : isNull(spaces.deletedAt)))
    .for('no key update');
  if (!space) throw new BookingError('not_found');
  const [venue] = await tx
    .select({ timezone: venues.timezone, deletedAt: venues.deletedAt })
    .from(venues)
    .where(eq(venues.id, space.venueId));
  if (!venue || (venue.deletedAt !== null && !allowDeleted)) throw new BookingError('not_found');
  return { ...space, timezone: venue.timezone };
}
export type LockedSpace = Awaited<ReturnType<typeof lockSpace>>;

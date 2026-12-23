import type {
  BookingView,
  EventView,
  MaintenanceView,
  VenueBookingView,
  WaitlistEntryView,
} from '@aforo/contracts';
import { schema, type Database, type Transaction } from '@aforo/db';
import { and, asc, desc, eq, gt, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { freeCancellationUntil } from './domain/policy.js';
import { BookingError } from './errors.js';
import { rangeEnd, rangeStart } from './ranges.js';

const { bookings, events, occupancies, spaces, users, venues, waitlistEntries } = schema;
type Reader = Database | Transaction;

const PLACE = {
  venueId: venues.id,
  venueName: venues.name,
  timezone: venues.timezone,
  spaceId: spaces.id,
  spaceName: spaces.name,
};
interface PlaceRow {
  venueId: string;
  venueName: string;
  timezone: string;
  spaceId: string;
  spaceName: string;
}
const toPlace = (row: PlaceRow) => ({
  venue: { id: row.venueId, name: row.venueName, timezone: row.timezone },
  space: { id: row.spaceId, name: row.spaceName },
});

export interface TimeCursor {
  at: Date;
  id: string;
}
const encodeCursor = ({ at, id }: TimeCursor) =>
  Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');

export function decodeCursor(cursor: string): TimeCursor {
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)\|([\da-f-]{36})$/.exec(
    Buffer.from(cursor, 'base64url').toString(),
  );
  const [, at, id] = match ?? [];
  if (at === undefined || id === undefined || Number.isNaN(Date.parse(at))) {
    throw new BookingError('validation_failed', {
      errors: [{ path: 'cursor', message: 'No es válido' }],
    });
  }
  return { at: new Date(at), id };
}

export interface PageRequest {
  cursor?: string | undefined;
  limit: number;
}
function toTimePage<Row extends { id: string; startsAt: Date }, View>(
  rows: Row[],
  limit: number,
  toView: (row: Row) => View,
) {
  const last = rows[limit - 1];
  return {
    items: rows.slice(0, limit).map(toView),
    nextCursor:
      rows.length > limit && last ? encodeCursor({ at: last.startsAt, id: last.id }) : null,
  };
}

const selectBookings = (db: Reader) =>
  db
    .select({
      id: bookings.id,
      userId: bookings.userId,
      status: bookings.status,
      ...PLACE,
      eventId: events.id,
      eventTitle: events.title,
      seats: bookings.seats,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      policy: bookings.policy,
      cancelledAt: bookings.cancelledAt,
      lateCancellation: bookings.lateCancellation,
      createdAt: bookings.createdAt,
      userName: users.displayName,
      userEmail: users.email,
    })
    .from(bookings)
    .innerJoin(users, eq(users.id, bookings.userId))
    .leftJoin(events, eq(events.id, bookings.eventId))
    .innerJoin(
      occupancies,
      eq(occupancies.id, sql`coalesce(${bookings.occupancyId}, ${events.occupancyId})`),
    )
    .innerJoin(spaces, eq(spaces.id, occupancies.spaceId))
    .innerJoin(venues, eq(venues.id, spaces.venueId))
    .$dynamic();
type BookingRow = Awaited<ReturnType<typeof selectBookings>>[number];

const toBookingView = (row: BookingRow): BookingView => ({
  id: row.id,
  status: row.status,
  ...toPlace(row),
  event:
    row.eventId !== null && row.eventTitle !== null
      ? { id: row.eventId, title: row.eventTitle }
      : null,
  seats: row.seats,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  freeCancellationUntil: freeCancellationUntil(
    row.startsAt,
    row.policy.freeCancellationHours,
  ).toISOString(),
  cancelledAt: row.cancelledAt?.toISOString() ?? null,
  lateCancellation: row.lateCancellation,
  createdAt: row.createdAt.toISOString(),
});

/** Devuelve también dueño y sede, que quien llama necesita para autorizar. */
export async function getBooking(db: Reader, id: string) {
  const [row] = await selectBookings(db).where(eq(bookings.id, id));
  if (!row) throw new BookingError('not_found');
  return { userId: row.userId, email: row.userEmail, view: toBookingView(row) };
}

const orderedBookings = (
  db: Reader,
  filter: SQL,
  when: 'upcoming' | 'past',
  now: Date,
  { cursor, limit }: PageRequest,
) => {
  const after = cursor === undefined ? null : decodeCursor(cursor);
  const upcoming = when === 'upcoming';
  const position = sql`(${bookings.startsAt}, ${bookings.id})`;
  const from = after && sql`(${after.at.toISOString()}::timestamptz, ${after.id}::uuid)`;
  const direction = upcoming ? asc : desc;
  return selectBookings(db)
    .where(
      and(
        filter,
        upcoming ? gt(bookings.endsAt, now) : lte(bookings.endsAt, now),
        from ? (upcoming ? sql`${position} > ${from}` : sql`${position} < ${from}`) : undefined,
      ),
    )
    .orderBy(direction(bookings.startsAt), direction(bookings.id))
    .limit(limit + 1);
};

export const listUserBookings = async (
  db: Reader,
  userId: string,
  when: 'upcoming' | 'past',
  now: Date,
  page: PageRequest,
) =>
  toTimePage(
    await orderedBookings(db, eq(bookings.userId, userId), when, now, page),
    page.limit,
    toBookingView,
  );

export const listVenueBookings = async (
  db: Reader,
  venueId: string,
  when: 'upcoming' | 'past',
  now: Date,
  page: PageRequest,
) =>
  toTimePage(
    await orderedBookings(db, eq(venues.id, venueId), when, now, page),
    page.limit,
    (row): VenueBookingView => ({
      ...toBookingView(row),
      user: { id: row.userId, displayName: row.userName, email: row.userEmail },
    }),
  );

const selectEvents = (db: Reader) =>
  db
    .select({
      id: events.id,
      status: events.status,
      ...PLACE,
      title: events.title,
      description: events.description,
      capacity: events.capacity,
      seatsTaken: events.seatsTaken,
      startsAt: rangeStart(occupancies.during),
      endsAt: rangeEnd(occupancies.during),
      freeCancellationHours: events.freeCancellationHours,
    })
    .from(events)
    .innerJoin(occupancies, eq(occupancies.id, events.occupancyId))
    .innerJoin(spaces, eq(spaces.id, occupancies.spaceId))
    .innerJoin(venues, eq(venues.id, spaces.venueId))
    .$dynamic();
type EventRow = Awaited<ReturnType<typeof selectEvents>>[number];

const toEventView = ({ seatsTaken, ...row }: EventRow): EventView => ({
  id: row.id,
  status: row.status,
  ...toPlace(row),
  title: row.title,
  description: row.description,
  capacity: row.capacity,
  seatsAvailable: row.capacity - seatsTaken,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  freeCancellationHours: row.freeCancellationHours,
});

export async function getEvent(db: Reader, id: string): Promise<EventView> {
  const [row] = await selectEvents(db).where(eq(events.id, id));
  if (!row) throw new BookingError('not_found');
  return toEventView(row);
}

/** Eventos programados que aún no han empezado. */
export async function listEvents(
  db: Reader,
  now: Date,
  { venueId, cursor, limit }: PageRequest & { venueId?: string | undefined },
) {
  const after = cursor === undefined ? null : decodeCursor(cursor);
  const start = sql`lower(${occupancies.during})`;
  const rows = await selectEvents(db)
    .where(
      and(
        eq(events.status, 'scheduled'),
        eq(occupancies.kind, 'event'),
        sql`${start} > ${now.toISOString()}::timestamptz`,
        venueId === undefined ? undefined : eq(venues.id, venueId),
        after
          ? sql`(${start}, ${events.id}) > (${after.at.toISOString()}::timestamptz, ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(asc(start), asc(events.id))
    .limit(limit + 1);
  return toTimePage(rows, limit, toEventView);
}

const eventOccupancy = alias(occupancies, 'event_occupancy');

const selectEntries = (db: Reader) =>
  db
    .select({
      id: waitlistEntries.id,
      userId: waitlistEntries.userId,
      userEmail: users.email,
      status: waitlistEntries.status,
      ...PLACE,
      eventId: events.id,
      eventTitle: events.title,
      seats: waitlistEntries.seats,
      startsAt: rangeStart(sql`coalesce(${waitlistEntries.wanted}, ${eventOccupancy.during})`),
      endsAt: rangeEnd(sql`coalesce(${waitlistEntries.wanted}, ${eventOccupancy.during})`),
      offerExpiresAt: waitlistEntries.offerExpiresAt,
      createdAt: waitlistEntries.createdAt,
    })
    .from(waitlistEntries)
    .innerJoin(users, eq(users.id, waitlistEntries.userId))
    .leftJoin(events, eq(events.id, waitlistEntries.eventId))
    .leftJoin(eventOccupancy, eq(eventOccupancy.id, events.occupancyId))
    .innerJoin(
      spaces,
      eq(spaces.id, sql`coalesce(${waitlistEntries.spaceId}, ${eventOccupancy.spaceId})`),
    )
    .innerJoin(venues, eq(venues.id, spaces.venueId))
    .$dynamic();
type EntryRow = Awaited<ReturnType<typeof selectEntries>>[number];

const toEntryView = (row: EntryRow): WaitlistEntryView => ({
  id: row.id,
  status: row.status,
  ...toPlace(row),
  event:
    row.eventId !== null && row.eventTitle !== null
      ? { id: row.eventId, title: row.eventTitle }
      : null,
  seats: row.seats,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  offerExpiresAt: row.offerExpiresAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

export async function getWaitlistEntry(db: Reader, id: string) {
  const [row] = await selectEntries(db).where(eq(waitlistEntries.id, id));
  if (!row) throw new BookingError('not_found');
  return { userId: row.userId, email: row.userEmail, view: toEntryView(row) };
}

/** Esperas en curso: en cola o con una oferta vigente. */
export async function listActiveEntries(
  db: Reader,
  userId: string,
  now: Date,
): Promise<WaitlistEntryView[]> {
  const rows = await selectEntries(db)
    .where(
      and(
        eq(waitlistEntries.userId, userId),
        inArray(waitlistEntries.status, ['waiting', 'offered']),
        or(eq(waitlistEntries.status, 'waiting'), gt(waitlistEntries.offerExpiresAt, now)),
      ),
    )
    .orderBy(asc(waitlistEntries.createdAt), asc(waitlistEntries.id));
  return rows.map(toEntryView);
}

/** Cierres de una sala que aún no han terminado. */
export async function listMaintenance(
  db: Reader,
  spaceId: string,
  now: Date,
): Promise<MaintenanceView[]> {
  const rows = await db
    .select({
      id: occupancies.id,
      startsAt: rangeStart(occupancies.during),
      endsAt: rangeEnd(occupancies.during),
      note: occupancies.note,
    })
    .from(occupancies)
    .where(
      and(
        eq(occupancies.spaceId, spaceId),
        eq(occupancies.kind, 'maintenance'),
        eq(occupancies.status, 'active'),
        sql`upper(${occupancies.during}) > ${now.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(sql`lower(${occupancies.during})`);
  return rows.map(({ id, startsAt, endsAt, note }) => ({
    id,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    note: note ?? '',
  }));
}

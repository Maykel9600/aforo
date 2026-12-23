import { randomUUID } from 'node:crypto';
import { createDatabase, type BookingMailJob } from '@aforo/db';
import { startTestDatabase } from '@aforo/db/testing';
import { BookingEngine, type Caller } from '../../src/index.js';

const LAYOUT = { version: 1, width: 4, depth: 3, height: 3, arrangements: [] };
const MINUTE = 60_000;

/** Lunes a las 9:00 en Madrid. La sede abre todos los días de 8:00 a 21:00. */
export const NOW = new Date('2027-03-01T08:00:00Z');
/** Hora UTC del martes siguiente; con el horario de invierno, Madrid va una hora por delante. */
export const tuesday = (time: string) => new Date(`2027-03-02T${time}:00Z`);
export const slot = (from: string, to: string) => ({
  startsAt: tuesday(from),
  endsAt: tuesday(to),
});

export async function startEngine() {
  const db = await startTestDatabase();
  const clock = { now: NOW };
  const mail: BookingMailJob[] = [];
  const database = createDatabase(db.app);
  const engine = new BookingEngine({
    db: database,
    now: () => clock.now,
    notify: (_tx, job) => {
      mail.push(job);
      return Promise.resolve();
    },
  });

  const ids = async (sql: string, values: unknown[]) => {
    const { rows } = await db.app.query<{ id: string }>(sql, values);
    return rows.map(({ id }) => id);
  };
  const one = async (sql: string, values: unknown[]) => {
    const [id] = await ids(sql, values);
    if (id === undefined) throw new Error('Se esperaba una fila');
    return id;
  };
  const venueId = await one(
    `INSERT INTO venues (slug, name, city, address, timezone)
     VALUES ('centro', 'Centro', 'Madrid', 'Calle 1', 'Europe/Madrid') RETURNING id`,
    [],
  );
  await db.app.query(
    `INSERT INTO opening_hours (venue_id, weekday, opens_at, closes_at)
     SELECT $1, d, '08:00', '21:00' FROM generate_series(1, 7) d`,
    [venueId],
  );

  const addUsers = async (count: number): Promise<Caller[]> => {
    const created = await ids(
      `INSERT INTO users (email, display_name)
       SELECT $1 || n || '@example.test', 'Persona' FROM generate_series(1, $2::int) n RETURNING id`,
      [randomUUID(), count],
    );
    return created.map((userId) => ({ userId, requestId: null }));
  };
  const addUser = async (): Promise<Caller> => {
    const [user] = await addUsers(1);
    if (!user) throw new Error('Se esperaba un usuario');
    return user;
  };
  const addSpace = (buffer = 0) =>
    one(
      `INSERT INTO spaces (venue_id, slug, name, description, capacity, min_minutes, max_minutes,
                           buffer_minutes, layout)
       VALUES ($1, $2, 'Sala', '', 20, 30, 240, $3, $4) RETURNING id`,
      [venueId, randomUUID(), buffer, LAYOUT],
    );
  const manager = await addUser();

  return {
    db,
    database,
    engine,
    clock,
    mail,
    venueId,
    manager,
    addUser,
    addUsers,
    addSpace,
    addEvent: async (capacity: number, times = slot('10:00', '11:00'), spaceId?: string) => {
      const event = await engine.createEvent(manager, spaceId ?? (await addSpace()), {
        title: 'Taller',
        description: '',
        capacity,
        ...times,
      });
      return event.id;
    },
    book: (user: Caller, spaceId: string, times = slot('10:00', '11:00'), key = randomUUID()) =>
      engine.bookSpace(user, { spaceId, attendees: 2, ...times }, key),
    seat: (user: Caller, eventId: string, seats = 1, key = randomUUID()) =>
      engine.bookEvent(user, eventId, { seats }, key),
    waitForSpace: (user: Caller, spaceId: string, times = slot('10:00', '11:00')) =>
      engine.joinWaitlist(user, { kind: 'space', spaceId, attendees: 2, ...times }, randomUUID()),
    waitForEvent: (user: Caller, eventId: string, seats = 1) =>
      engine.joinWaitlist(user, { kind: 'event', eventId, seats }, randomUUID()),
    accept: (user: Caller, entryId: string) => engine.acceptOffer(user, entryId, randomUUID()),
    advance: (minutes: number) => {
      clock.now = new Date(clock.now.getTime() + minutes * MINUTE);
    },
    entryStatus: async (id: string) => {
      const { rows } = await db.app.query<{ status: string }>(
        'SELECT status FROM waitlist_entries WHERE id = $1',
        [id],
      );
      return rows[0]?.status;
    },
    seatsTaken: async (eventId: string) => {
      const { rows } = await db.app.query<{ n: number }>(
        'SELECT seats_taken AS n FROM events WHERE id = $1',
        [eventId],
      );
      return rows[0]?.n;
    },
    stop: () => db.stop(),
  };
}
export type EngineHarness = Awaited<ReturnType<typeof startEngine>>;

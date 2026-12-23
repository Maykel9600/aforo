import type { SpaceLayout } from '@aforo/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  inet,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const tstzrange = customType<{ data: string }>({ dataType: () => 'tstzrange' });
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);
const instant = () => timestamp({ withTimezone: true });
const createdAt = () => instant().notNull().defaultNow();
/** `updated_at` lo mantiene un trigger; ver la migración 0001. */
const lifecycle = () => ({
  createdAt: createdAt(),
  updatedAt: instant().notNull().defaultNow(),
  deletedAt: instant(),
});

export const platformRole = pgEnum('platform_role', ['member', 'admin']);
export const occupancyKind = pgEnum('occupancy_kind', ['booking', 'hold', 'event', 'maintenance']);
export const occupancyStatus = pgEnum('occupancy_status', ['active', 'released']);
export const eventStatus = pgEnum('event_status', ['scheduled', 'cancelled']);
export const bookingStatus = pgEnum('booking_status', ['confirmed', 'cancelled']);
export const waitlistStatus = pgEnum('waitlist_status', [
  'waiting',
  'offered',
  'accepted',
  'expired',
  'cancelled',
]);

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text().notNull(),
    displayName: text().notNull(),
    /** Nulo: la cuenta todavía no tiene contraseña y no puede iniciar sesión. */
    passwordHash: text(),
    role: platformRole().notNull().default('member'),
    ...lifecycle(),
  },
  (t) => [
    uniqueIndex('users_email_unique')
      .on(sql`lower(${t.email})`)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    /** SHA-256 del token; el token en claro nunca se guarda. */
    tokenHash: bytea().notNull().unique(),
    createdAt: createdAt(),
    lastSeenAt: instant().notNull().defaultNow(),
    expiresAt: instant().notNull(),
    revokedAt: instant(),
    userAgent: text(),
    ip: inet(),
  },
  (t) => [
    index('auth_sessions_user_idx').on(t.userId),
    index('auth_sessions_expires_idx').on(t.expiresAt),
    check('auth_sessions_hash_length', sql`octet_length(${t.tokenHash}) = 32`),
  ],
);

/** Enlaces para elegir contraseña, tanto al activar la cuenta como al recuperarla. */
export const passwordTokens = pgTable(
  'password_tokens',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    /** SHA-256 del token enviado por correo. */
    tokenHash: bytea().notNull().unique(),
    createdAt: createdAt(),
    expiresAt: instant().notNull(),
    usedAt: instant(),
  },
  (t) => [
    index('password_tokens_user_idx').on(t.userId),
    index('password_tokens_expires_idx').on(t.expiresAt),
    check('password_tokens_hash_length', sql`octet_length(${t.tokenHash}) = 32`),
  ],
);

export const venues = pgTable('venues', {
  id: id(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  city: text().notNull(),
  address: text().notNull(),
  /** Nombre IANA; un trigger comprueba que PostgreSQL lo conoce. */
  timezone: text().notNull(),
  ...lifecycle(),
});

export const venueMemberships = pgTable(
  'venue_memberships',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id),
    venueId: uuid()
      .notNull()
      .references(() => venues.id),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.venueId] }),
    index('venue_memberships_venue_idx').on(t.venueId),
  ],
);

export const openingHours = pgTable(
  'opening_hours',
  {
    id: id(),
    venueId: uuid()
      .notNull()
      .references(() => venues.id),
    /** ISO: 1 = lunes, 7 = domingo. */
    weekday: smallint().notNull(),
    opensAt: time().notNull(),
    closesAt: time().notNull(),
  },
  (t) => [
    unique('opening_hours_slot_unique').on(t.venueId, t.weekday, t.opensAt),
    check('opening_hours_weekday', sql`${t.weekday} BETWEEN 1 AND 7`),
    check('opening_hours_order', sql`${t.closesAt} > ${t.opensAt}`),
  ],
);

export const spaces = pgTable(
  'spaces',
  {
    id: id(),
    venueId: uuid()
      .notNull()
      .references(() => venues.id),
    slug: text().notNull(),
    name: text().notNull(),
    description: text().notNull(),
    capacity: integer().notNull(),
    minMinutes: integer().notNull(),
    maxMinutes: integer().notNull(),
    bufferMinutes: integer().notNull().default(0),
    freeCancellationHours: integer().notNull().default(24),
    layout: jsonb().$type<SpaceLayout>().notNull(),
    ...lifecycle(),
  },
  (t) => [
    unique('spaces_slug_unique').on(t.venueId, t.slug),
    check('spaces_capacity', sql`${t.capacity} > 0`),
    check('spaces_duration', sql`${t.minMinutes} > 0 AND ${t.maxMinutes} >= ${t.minMinutes}`),
    check('spaces_buffer', sql`${t.bufferMinutes} BETWEEN 0 AND 240`),
    check('spaces_cancellation', sql`${t.freeCancellationHours} >= 0`),
  ],
);

export const equipment = pgTable('equipment', {
  id: id(),
  code: text().notNull().unique(),
  name: text().notNull(),
});

export const spaceEquipment = pgTable(
  'space_equipment',
  {
    spaceId: uuid()
      .notNull()
      .references(() => spaces.id),
    equipmentId: uuid()
      .notNull()
      .references(() => equipment.id),
    quantity: integer().notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.spaceId, t.equipmentId] }),
    index('space_equipment_equipment_idx').on(t.equipmentId),
    check('space_equipment_quantity', sql`${t.quantity} > 0`),
  ],
);

/**
 * Todo lo que ocupa una sala pasa por aquí, de modo que una única constraint
 * (`occupancies_no_overlap`, migración 0001) cubre todos los cruces.
 */
export const occupancies = pgTable(
  'occupancies',
  {
    id: id(),
    spaceId: uuid()
      .notNull()
      .references(() => spaces.id),
    kind: occupancyKind().notNull(),
    status: occupancyStatus().notNull().default('active'),
    during: tstzrange().notNull(),
    bufferMinutes: integer().notNull().default(0),
    /** `during` más el margen. Lo calcula un trigger: cualquier valor recibido se ignora. */
    blocked: tstzrange()
      .notNull()
      .default(sql`'empty'::tstzrange`),
    expiresAt: instant(),
    /** Motivo de un cierre por mantenimiento; solo lo ve la gestión. */
    note: text(),
    createdAt: createdAt(),
    releasedAt: instant(),
  },
  (t) => [
    index('occupancies_expiring_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'active' AND ${t.kind} = 'hold'`),
    index('occupancies_events_start_idx')
      .on(sql`lower(${t.during})`)
      .where(sql`${t.kind} = 'event'`),
    check(
      'occupancies_during_shape',
      sql`NOT isempty(${t.during}) AND lower_inc(${t.during}) AND NOT upper_inc(${t.during}) AND isfinite(lower(${t.during})) AND isfinite(upper(${t.during})) AND NOT lower_inf(${t.during}) AND NOT upper_inf(${t.during})`,
    ),
    check('occupancies_buffer', sql`${t.bufferMinutes} BETWEEN 0 AND 240`),
    check('occupancies_hold_expires', sql`(${t.kind} = 'hold') = (${t.expiresAt} IS NOT NULL)`),
    check(
      'occupancies_released_at',
      sql`(${t.status} = 'released') = (${t.releasedAt} IS NOT NULL)`,
    ),
  ],
);

export const events = pgTable(
  'events',
  {
    id: id(),
    occupancyId: uuid()
      .notNull()
      .unique()
      .references(() => occupancies.id),
    title: text().notNull(),
    description: text().notNull(),
    capacity: integer().notNull(),
    seatsTaken: integer().notNull().default(0),
    status: eventStatus().notNull().default('scheduled'),
    freeCancellationHours: integer().notNull().default(24),
    createdAt: createdAt(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (t) => [
    check('events_capacity', sql`${t.capacity} > 0`),
    check('events_seats', sql`${t.seatsTaken} BETWEEN 0 AND ${t.capacity}`),
    check('events_cancellation', sql`${t.freeCancellationHours} >= 0`),
  ],
);

export interface CancellationPolicy {
  freeCancellationHours: number;
}

export const bookings = pgTable(
  'bookings',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    occupancyId: uuid()
      .unique()
      .references(() => occupancies.id),
    eventId: uuid().references(() => events.id),
    seats: integer().notNull().default(1),
    status: bookingStatus().notNull().default('confirmed'),
    /** Copia inmutable del horario: cambiar de hora es cancelar y reservar de nuevo. */
    startsAt: instant().notNull(),
    endsAt: instant().notNull(),
    /** Política vigente al reservar; cambios posteriores no la alteran. */
    policy: jsonb().$type<CancellationPolicy>().notNull(),
    cancelledAt: instant(),
    lateCancellation: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (t) => [
    index('bookings_user_cursor_idx').on(t.userId, t.startsAt, t.id),
    index('bookings_event_idx').on(t.eventId),
    uniqueIndex('bookings_event_user_unique')
      .on(t.eventId, t.userId)
      .where(sql`${t.status} = 'confirmed'`),
    check('bookings_target', sql`num_nonnulls(${t.occupancyId}, ${t.eventId}) = 1`),
    check('bookings_seats', sql`${t.seats} > 0`),
    check('bookings_order', sql`${t.endsAt} > ${t.startsAt}`),
    check(
      'bookings_cancelled_at',
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} IS NOT NULL)`,
    ),
    check('bookings_late', sql`NOT ${t.lateCancellation} OR ${t.status} = 'cancelled'`),
  ],
);

export const waitlistEntries = pgTable(
  'waitlist_entries',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    spaceId: uuid().references(() => spaces.id),
    wanted: tstzrange(),
    eventId: uuid().references(() => events.id),
    seats: integer().notNull().default(1),
    status: waitlistStatus().notNull().default('waiting'),
    /** Retención de sala que respalda la oferta; en eventos se retienen plazas. */
    offeredOccupancyId: uuid()
      .unique()
      .references(() => occupancies.id),
    offerExpiresAt: instant(),
    createdAt: createdAt(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (t) => [
    index('waitlist_event_queue_idx')
      .on(t.eventId, t.createdAt, t.id)
      .where(sql`${t.status} = 'waiting'`),
    index('waitlist_space_queue_idx')
      .on(t.spaceId, t.createdAt, t.id)
      .where(sql`${t.status} = 'waiting'`),
    index('waitlist_user_idx').on(t.userId),
    // Una misma persona no puede esperar dos veces lo mismo.
    uniqueIndex('waitlist_event_user_unique')
      .on(t.eventId, t.userId)
      .where(sql`${t.eventId} IS NOT NULL AND ${t.status} IN ('waiting', 'offered')`),
    uniqueIndex('waitlist_space_user_unique')
      .on(t.spaceId, t.userId, t.wanted)
      .where(sql`${t.spaceId} IS NOT NULL AND ${t.status} IN ('waiting', 'offered')`),
    index('waitlist_offer_expiry_idx')
      .on(t.offerExpiresAt)
      .where(sql`${t.status} = 'offered'`),
    check('waitlist_target', sql`num_nonnulls(${t.spaceId}, ${t.eventId}) = 1`),
    check('waitlist_wanted', sql`(${t.spaceId} IS NULL) = (${t.wanted} IS NULL)`),
    check('waitlist_seats', sql`${t.seats} > 0`),
    check('waitlist_offer', sql`${t.status} <> 'offered' OR ${t.offerExpiresAt} IS NOT NULL`),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id),
    key: uuid().notNull(),
    requestHash: bytea().notNull(),
    responseBody: jsonb(),
    createdAt: createdAt(),
    expiresAt: instant().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.key] }),
    index('idempotency_keys_expires_idx').on(t.expiresAt),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigint({ mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
    at: createdAt(),
    /** Nulo cuando actúa el sistema (worker). */
    actorId: uuid().references(() => users.id),
    action: text().notNull(),
    entity: text().notNull(),
    entityId: uuid().notNull(),
    requestId: text(),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    index('audit_log_entity_idx').on(t.entity, t.entityId, t.at),
    index('audit_log_actor_idx').on(t.actorId, t.at),
  ],
);

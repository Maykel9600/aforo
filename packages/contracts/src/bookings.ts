import { z } from 'zod';
import { spaceLayoutSchema } from './layout.js';

export const MAX_EVENT_SEATS = 4;

/** Con zona explícita (`Z` o desplazamiento): una hora ambigua no se acepta. */
const instantInput = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const instant = z.iso.datetime();
const seats = z.number().int().min(1).max(MAX_EVENT_SEATS);
const day = z.iso.date();

export const bookSpaceSchema = z.strictObject({
  spaceId: z.uuid(),
  startsAt: instantInput,
  endsAt: instantInput,
  attendees: z.number().int().min(1).max(10_000),
});
export type BookSpaceInput = z.infer<typeof bookSpaceSchema>;

export const bookEventSchema = z.strictObject({ seats });
export type BookEventInput = z.infer<typeof bookEventSchema>;

export const joinWaitlistSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('space'),
    spaceId: z.uuid(),
    startsAt: instantInput,
    endsAt: instantInput,
    attendees: z.number().int().min(1).max(10_000),
  }),
  z.strictObject({ kind: z.literal('event'), eventId: z.uuid(), seats }),
]);
export type JoinWaitlistInput = z.infer<typeof joinWaitlistSchema>;

export const createEventSchema = z.strictObject({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(2000),
  startsAt: instantInput,
  endsAt: instantInput,
  capacity: z.number().int().min(1).max(10_000),
});
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const createMaintenanceSchema = z.strictObject({
  startsAt: instantInput,
  endsAt: instantInput,
  note: z.string().trim().max(500),
});
export type CreateMaintenanceInput = z.infer<typeof createMaintenanceSchema>;

export const slotSchema = z.object({ startsAt: instant, endsAt: instant });
export type Slot = z.infer<typeof slotSchema>;

const placeSchema = {
  venue: z.object({ id: z.uuid(), name: z.string(), timezone: z.string() }),
  space: z.object({ id: z.uuid(), name: z.string() }),
};

export const bookingSchema = z.object({
  id: z.uuid(),
  status: z.enum(['confirmed', 'cancelled']),
  ...placeSchema,
  /** Nulo en las reservas de sala. */
  event: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  seats: z.number().int(),
  startsAt: instant,
  endsAt: instant,
  freeCancellationUntil: instant,
  cancelledAt: instant.nullable(),
  lateCancellation: z.boolean(),
  createdAt: instant,
});
export type BookingView = z.infer<typeof bookingSchema>;

export const venueBookingSchema = bookingSchema.extend({
  user: z.object({ id: z.uuid(), displayName: z.string(), email: z.string() }),
});
export type VenueBookingView = z.infer<typeof venueBookingSchema>;

export const waitlistEntrySchema = z.object({
  id: z.uuid(),
  status: z.enum(['waiting', 'offered', 'accepted', 'expired', 'cancelled']),
  ...placeSchema,
  event: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  seats: z.number().int(),
  startsAt: instant,
  endsAt: instant,
  offerExpiresAt: instant.nullable(),
  createdAt: instant,
});
export type WaitlistEntryView = z.infer<typeof waitlistEntrySchema>;

export const eventSchema = z.object({
  id: z.uuid(),
  status: z.enum(['scheduled', 'cancelled']),
  ...placeSchema,
  title: z.string(),
  description: z.string(),
  capacity: z.number().int(),
  seatsAvailable: z.number().int(),
  startsAt: instant,
  endsAt: instant,
  freeCancellationHours: z.number().int(),
});
export type EventView = z.infer<typeof eventSchema>;

export const spaceSchema = z.object({
  id: z.uuid(),
  venueId: z.uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  capacity: z.number().int(),
  minMinutes: z.number().int(),
  maxMinutes: z.number().int(),
  bufferMinutes: z.number().int(),
  freeCancellationHours: z.number().int(),
  /** Metros, tomados del plano. Permiten comparar salas sin descargar el plano entero. */
  size: z.object({ width: z.number(), depth: z.number() }),
  equipment: z.array(z.object({ code: z.string(), name: z.string() })),
});
export type SpaceView = z.infer<typeof spaceSchema>;
export const spaceDetailSchema = spaceSchema.extend({
  venue: z.object({ id: z.uuid(), name: z.string(), timezone: z.string() }),
  layout: spaceLayoutSchema,
});
export type SpaceDetailView = z.infer<typeof spaceDetailSchema>;

export const maintenanceSchema = z.object({
  id: z.uuid(),
  startsAt: instant,
  endsAt: instant,
  note: z.string(),
});
export type MaintenanceView = z.infer<typeof maintenanceSchema>;

/** `busy` incluye el margen de limpieza y no dice quién ocupa ni por qué. */
export const availabilitySchema = z.object({
  timezone: z.string(),
  bufferMinutes: z.number().int(),
  days: z.array(z.object({ date: day, open: z.array(slotSchema), busy: z.array(slotSchema) })),
});
export type AvailabilityView = z.infer<typeof availabilitySchema>;

const limit = z.coerce.number().int().min(1).max(100).default(25);
const timeCursor = z.string().max(120).optional();

export const spacesQuerySchema = z.strictObject({
  venueId: z.uuid().optional(),
  minCapacity: z.coerce.number().int().min(1).optional(),
  equipment: z
    .string()
    .regex(/^[a-z]+(,[a-z]+){0,9}$/)
    .transform((value) => [...new Set(value.split(','))])
    .optional(),
  cursor: z.uuid().optional(),
  limit,
});
export type SpacesQuery = z.infer<typeof spacesQuerySchema>;

export const availabilityQuerySchema = z.strictObject({
  // Fuera de este margen PostgreSQL podría no admitir la fecha.
  from: day.refine((date) => date >= '2000-01-01' && date < '2100-01-01', 'Fuera de rango'),
  days: z.coerce.number().int().min(1).max(14).default(1),
});
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

export const bookingsQuerySchema = z.strictObject({
  when: z.enum(['upcoming', 'past']).default('upcoming'),
  cursor: timeCursor,
  limit,
});
export type BookingsQuery = z.infer<typeof bookingsQuerySchema>;

export const eventsQuerySchema = z.strictObject({
  venueId: z.uuid().optional(),
  cursor: timeCursor,
  limit,
});
export type EventsQuery = z.infer<typeof eventsQuerySchema>;

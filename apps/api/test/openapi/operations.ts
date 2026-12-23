import {
  auditEntrySchema,
  availabilityQuerySchema,
  availabilitySchema,
  bookEventSchema,
  bookSpaceSchema,
  bookingSchema,
  bookingsQuerySchema,
  changePasswordSchema,
  changeRoleSchema,
  createEventSchema,
  createMaintenanceSchema,
  eventSchema,
  eventsQuerySchema,
  idPageQuerySchema,
  joinWaitlistSchema,
  loginSchema,
  maintenanceSchema,
  managerSchema,
  meSchema,
  readinessSchema,
  registerSchema,
  requestPasswordLinkSchema,
  sequencePageQuerySchema,
  sessionSchema,
  setPasswordSchema,
  spaceDetailSchema,
  spaceSchema,
  spacesQuerySchema,
  updateVenueSchema,
  userSchema,
  venueBookingSchema,
  venueSchema,
  waitlistEntrySchema,
  type ProblemCode,
} from '@aforo/contracts';
import { z } from 'zod';

export interface Operation {
  tag: string;
  summary: string;
  /** Código de éxito y cuerpo; sin esquema, la respuesta va vacía. */
  ok: readonly [status: number, body?: z.ZodType];
  public?: boolean;
  query?: z.ZodObject;
  body?: z.ZodType;
  /** Exige `Idempotency-Key`. */
  idempotent?: boolean;
  /** Los propios de la operación; los comunes se añaden al generar el documento. */
  problems?: ProblemCode[];
}

const page = (item: z.ZodType) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

const forbidden: ProblemCode[] = ['forbidden'];
const booking = { ok: [201, bookingSchema], idempotent: true } as const;

/** Una entrada por ruta. `openapi.test.ts` falla si falta o sobra alguna. */
export const OPERATIONS: Record<string, Operation> = {
  'GET /api/health/live': {
    tag: 'Estado',
    summary: 'El proceso responde',
    public: true,
    ok: [200, z.object({ status: z.literal('live') })],
  },
  'GET /api/health/ready': {
    tag: 'Estado',
    summary: 'La base de datos y el contador de peticiones responden; si no, 503',
    public: true,
    ok: [200, readinessSchema],
  },
  'POST /api/auth/register': {
    tag: 'Acceso',
    summary: 'Crear una cuenta. Responde lo mismo si el correo ya estaba registrado',
    public: true,
    body: registerSchema,
    ok: [202],
  },
  'POST /api/auth/password-link': {
    tag: 'Acceso',
    summary: 'Pedir un enlace para elegir contraseña. No revela si la cuenta existe',
    public: true,
    body: requestPasswordLinkSchema,
    ok: [202],
  },
  'POST /api/auth/password': {
    tag: 'Acceso',
    summary: 'Elegir contraseña con el enlace recibido. Cierra las sesiones abiertas',
    public: true,
    body: setPasswordSchema,
    ok: [204],
    problems: ['invalid_token', 'weak_password'],
  },
  'POST /api/auth/login': {
    tag: 'Acceso',
    summary: 'Iniciar sesión. Devuelve la cookie de sesión',
    public: true,
    body: loginSchema,
    ok: [204],
    problems: ['invalid_credentials'],
  },
  'POST /api/auth/logout': {
    tag: 'Acceso',
    summary: 'Cerrar la sesión actual, si la hay',
    public: true,
    ok: [204],
  },
  'GET /api/me': {
    tag: 'Mi cuenta',
    summary: 'Quién soy y qué sedes gestiono',
    ok: [200, meSchema],
  },
  'POST /api/me/password': {
    tag: 'Mi cuenta',
    summary: 'Cambiar la contraseña. Renueva esta sesión y cierra las demás',
    body: changePasswordSchema,
    ok: [204],
    problems: ['weak_password'],
  },
  'GET /api/me/sessions': {
    tag: 'Mi cuenta',
    summary: 'Sesiones abiertas',
    ok: [200, z.array(sessionSchema)],
  },
  'DELETE /api/me/sessions': {
    tag: 'Mi cuenta',
    summary: 'Cerrar todas las sesiones salvo la actual',
    ok: [204],
  },
  'DELETE /api/me/sessions/{id}': {
    tag: 'Mi cuenta',
    summary: 'Cerrar una sesión propia',
    ok: [204],
  },
  'GET /api/users': {
    tag: 'Administración',
    summary: 'Cuentas. Solo administración',
    query: idPageQuerySchema,
    ok: [200, page(userSchema)],
    problems: forbidden,
  },
  'PUT /api/users/{id}/role': {
    tag: 'Administración',
    summary: 'Cambiar el rol de una cuenta que no sea la propia. Solo administración',
    body: changeRoleSchema,
    ok: [204],
    problems: ['forbidden', 'conflict'],
  },
  'GET /api/venues': {
    tag: 'Sedes',
    summary: 'Todas las sedes',
    public: true,
    ok: [200, z.array(venueSchema)],
  },
  'GET /api/venues/{id}': {
    tag: 'Sedes',
    summary: 'Una sede',
    public: true,
    ok: [200, venueSchema],
  },
  'PATCH /api/venues/{id}': {
    tag: 'Sedes',
    summary: 'Cambiar nombre o dirección. Gestión de la sede',
    body: updateVenueSchema,
    ok: [200, venueSchema],
    problems: forbidden,
  },
  'GET /api/venues/{id}/managers': {
    tag: 'Sedes',
    summary: 'Quién gestiona la sede. Gestión de la sede',
    ok: [200, z.array(managerSchema)],
    problems: forbidden,
  },
  'PUT /api/venues/{id}/managers/{userId}': {
    tag: 'Administración',
    summary: 'Añadir a alguien a la gestión de la sede. Solo administración',
    ok: [204],
    problems: forbidden,
  },
  'DELETE /api/venues/{id}/managers/{userId}': {
    tag: 'Administración',
    summary: 'Quitar a alguien de la gestión de la sede. Solo administración',
    ok: [204],
    problems: forbidden,
  },
  'GET /api/venues/{id}/audit': {
    tag: 'Sedes',
    summary: 'Registro de cambios. Gestión de la sede',
    query: sequencePageQuerySchema,
    ok: [200, page(auditEntrySchema)],
    problems: forbidden,
  },
  'GET /api/venues/{id}/bookings': {
    tag: 'Sedes',
    summary: 'Reservas de la sede, con quién reservó. Gestión de la sede',
    query: bookingsQuerySchema,
    ok: [200, page(venueBookingSchema)],
    problems: forbidden,
  },
  'GET /api/spaces': {
    tag: 'Salas',
    summary: 'Salas, con filtros por sede, aforo y equipamiento',
    public: true,
    query: spacesQuerySchema,
    ok: [200, page(spaceSchema)],
  },
  'GET /api/spaces/{id}': {
    tag: 'Salas',
    summary: 'Una sala, con su plano',
    public: true,
    ok: [200, spaceDetailSchema],
  },
  'GET /api/spaces/{id}/availability': {
    tag: 'Salas',
    summary: 'Horario y ocupación por día. No dice quién ocupa',
    public: true,
    query: availabilityQuerySchema,
    ok: [200, availabilitySchema],
  },
  'POST /api/spaces/{id}/events': {
    tag: 'Eventos',
    summary: 'Convocar un evento. Gestión de la sede',
    body: createEventSchema,
    ok: [201, eventSchema],
    problems: ['forbidden', 'booking_rule', 'slot_taken'],
  },
  'GET /api/spaces/{id}/maintenance': {
    tag: 'Salas',
    summary: 'Cierres previstos. Gestión de la sede',
    ok: [200, z.array(maintenanceSchema)],
    problems: forbidden,
  },
  'POST /api/spaces/{id}/maintenance': {
    tag: 'Salas',
    summary: 'Cerrar la sala por mantenimiento. Gestión de la sede',
    body: createMaintenanceSchema,
    ok: [201, maintenanceSchema],
    problems: ['forbidden', 'booking_rule', 'slot_taken'],
  },
  'DELETE /api/spaces/{id}/maintenance/{occupancyId}': {
    tag: 'Salas',
    summary: 'Quitar un cierre. Gestión de la sede',
    ok: [204],
    problems: forbidden,
  },
  'GET /api/events': {
    tag: 'Eventos',
    summary: 'Próximos eventos',
    public: true,
    query: eventsQuerySchema,
    ok: [200, page(eventSchema)],
  },
  'GET /api/events/{id}': {
    tag: 'Eventos',
    summary: 'Un evento y sus plazas libres',
    public: true,
    ok: [200, eventSchema],
  },
  'POST /api/events/{id}/bookings': {
    tag: 'Eventos',
    summary: 'Reservar plazas',
    body: bookEventSchema,
    ...booking,
    problems: ['booking_rule', 'sold_out', 'quota_exceeded', 'already_booked', 'already_waiting'],
  },
  'POST /api/events/{id}/cancel': {
    tag: 'Eventos',
    summary: 'Cancelar un evento y todas sus reservas. Gestión de la sede',
    ok: [200, eventSchema],
    problems: ['forbidden', 'not_cancellable'],
  },
  'POST /api/bookings': {
    tag: 'Reservas',
    summary: 'Reservar una sala. Si está ocupada, `alternatives` propone huecos cercanos',
    body: bookSpaceSchema,
    ...booking,
    problems: ['booking_rule', 'slot_taken', 'quota_exceeded'],
  },
  'GET /api/bookings': {
    tag: 'Reservas',
    summary: 'Mis reservas',
    query: bookingsQuerySchema,
    ok: [200, page(bookingSchema)],
  },
  'GET /api/bookings/{id}': {
    tag: 'Reservas',
    summary: 'Una reserva propia o de una sede que gestiono. Las demás dan 404',
    ok: [200, bookingSchema],
  },
  'POST /api/bookings/{id}/cancel': {
    tag: 'Reservas',
    summary: 'Cancelar. Repetirlo devuelve lo mismo',
    ok: [200, bookingSchema],
    problems: ['forbidden', 'not_cancellable'],
  },
  'GET /api/waitlist': {
    tag: 'Lista de espera',
    summary: 'Mis esperas activas',
    ok: [200, z.array(waitlistEntrySchema)],
  },
  'POST /api/waitlist': {
    tag: 'Lista de espera',
    summary: 'Esperar a que se libere una sala o plazas de un evento',
    body: joinWaitlistSchema,
    idempotent: true,
    ok: [201, waitlistEntrySchema],
    problems: [
      'booking_rule',
      'slot_available',
      'quota_exceeded',
      'already_booked',
      'already_waiting',
    ],
  },
  'POST /api/waitlist/{id}/accept': {
    tag: 'Lista de espera',
    summary: 'Aceptar una oferta antes de que venza',
    ...booking,
    problems: ['offer_unavailable', 'quota_exceeded'],
  },
  'DELETE /api/waitlist/{id}': {
    tag: 'Lista de espera',
    summary: 'Dejar la lista o rechazar la oferta',
    ok: [204],
  },
};

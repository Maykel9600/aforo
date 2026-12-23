import {
  auditEntrySchema,
  availabilitySchema,
  bookingSchema,
  eventSchema,
  maintenanceSchema,
  managerSchema,
  meSchema,
  problemSchema,
  readinessSchema,
  sessionSchema,
  slotSchema,
  spaceDetailSchema,
  spaceLayoutSchema,
  spaceSchema,
  userSchema,
  venueBookingSchema,
  venueSchema,
  waitlistEntrySchema,
  type ProblemCode,
} from '@aforo/contracts';
import { z } from 'zod';
import { AppError, toProblem } from '../../src/http/problem.js';
import { SESSION_COOKIE } from '../../src/identity/http/cookie.js';
import { OPERATIONS, type Operation } from './operations.js';

type Json = Record<string, unknown>;

/** Lo que tiene nombre propio en el documento. Lo demás se describe donde se usa. */
const NAMED = {
  Problem: problemSchema,
  Slot: slotSchema,
  Booking: bookingSchema,
  VenueBooking: venueBookingSchema,
  WaitlistEntry: waitlistEntrySchema,
  Event: eventSchema,
  Space: spaceSchema,
  SpaceDetail: spaceDetailSchema,
  SpaceLayout: spaceLayoutSchema,
  Maintenance: maintenanceSchema,
  Availability: availabilitySchema,
  Venue: venueSchema,
  Manager: managerSchema,
  AuditEntry: auditEntrySchema,
  Me: meSchema,
  Session: sessionSchema,
  User: userSchema,
  Readiness: readinessSchema,
};

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

/** JSON Schema de lo que se envía o de lo que se recibe, sin metadatos de generación. */
function toSchemas(schemas: Record<string, z.ZodType>, io: 'input' | 'output') {
  const registry = z.registry<{ id: string }>();
  for (const [id, schema] of Object.entries(schemas)) registry.add(schema, { id });
  const result = z.toJSONSchema(registry, {
    io,
    uri: (id) => ref(id).$ref,
    // `format` ya lo dice; la expresión regular equivalente solo estorba al leer.
    override: ({ jsonSchema }) => {
      if (jsonSchema.format) delete jsonSchema.pattern;
    },
  });
  return Object.fromEntries(
    Object.entries(result.schemas).map(([id, schema]) => [
      id,
      Object.fromEntries(Object.entries(schema).filter(([key]) => !/^\$(schema|id)$/.test(key))),
    ]),
  );
}

const describeOne = (schema: z.ZodType, io: 'input' | 'output'): Json => {
  const known = Object.entries(NAMED).find(([, named]) => (named as z.ZodType) === schema);
  if (known) return ref(known[0]);
  return toSchemas({ ...NAMED, Actual: schema }, io).Actual ?? {};
};

function parameters(path: string, { query, idempotent }: Operation): Json[] {
  const inPath = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  }));
  const { properties = {}, required = [] } = (query ? describeOne(query, 'input') : {}) as {
    properties?: Json;
    required?: string[];
  };
  const inQuery = Object.entries(properties).map(([name, schema]) => ({
    name,
    in: 'query',
    required: required.includes(name),
    schema,
  }));
  const key = {
    name: 'Idempotency-Key',
    in: 'header',
    required: true,
    description: 'Un UUID por intención. Repetir la petición con la misma clave no la duplica.',
    schema: { type: 'string', format: 'uuid' },
  };
  return [...inPath, ...inQuery, ...(idempotent ? [key] : [])];
}

/** Los errores que cualquier operación de su clase puede devolver. */
function problemsOf(method: string, path: string, operation: Operation): ProblemCode[] {
  if (path.startsWith('/api/health')) return [];
  const { body, query, idempotent } = operation;
  const takesInput = Boolean(body ?? query ?? idempotent) || path.includes('{');
  return [
    ...(takesInput ? (['validation_failed'] as const) : []),
    ...(operation.public ? [] : (['unauthenticated'] as const)),
    ...(method === 'GET' ? [] : (['origin_not_allowed'] as const)),
    ...(path.includes('{') ? (['not_found'] as const) : []),
    ...(operation.idempotent ? (['idempotency_key_reused'] as const) : []),
    ...(operation.problems ?? []),
    'rate_limited',
    'unavailable',
  ];
}

function responses(method: string, path: string, operation: Operation): Json {
  const byStatus: Partial<Record<string, string[]>> = {};
  for (const code of problemsOf(method, path, operation)) {
    const { status, title } = toProblem(new AppError(code), '');
    (byStatus[status] ??= []).push(`\`${code}\`: ${title}`);
  }
  const [status, body] = operation.ok;
  return {
    [status]: {
      description: 'Correcto',
      ...(operation.idempotent
        ? {
            headers: {
              'Idempotency-Replayed': {
                description: 'Presente si es la respuesta guardada de un intento anterior',
                schema: { type: 'string', const: 'true' },
              },
            },
          }
        : {}),
      ...(body ? { content: { 'application/json': { schema: describeOne(body, 'output') } } } : {}),
    },
    ...(path === '/api/health/ready'
      ? {
          503: {
            description: 'Falta alguna dependencia',
            content: { 'application/json': { schema: ref('Readiness') } },
          },
        }
      : {}),
    ...Object.fromEntries(
      Object.entries(byStatus).map(([code, lines]) => [
        code,
        {
          description: (lines ?? []).join('\n\n'),
          content: { 'application/problem+json': { schema: ref('Problem') } },
        },
      ]),
    ),
  };
}

export function buildDocument(): Json {
  const paths: Record<string, Json> = {};
  for (const [route, operation] of Object.entries(OPERATIONS)) {
    const [method = '', path = ''] = route.split(' ');
    const params = parameters(path, operation);
    (paths[path] ??= {})[method.toLowerCase()] = {
      tags: [operation.tag],
      summary: operation.summary,
      ...(operation.public ? { security: [] } : {}),
      ...(params.length > 0 ? { parameters: params } : {}),
      ...(operation.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: describeOne(operation.body, 'input') } },
            },
          }
        : {}),
      responses: responses(method, path, operation),
    };
  }
  return {
    openapi: '3.1.1',
    info: {
      title: 'Aforo',
      version: '1',
      description:
        'Reservas de salas y eventos. Las escrituras deben llevar la cabecera `Origin` de la ' +
        'aplicación. Los errores siguen el RFC 9457; `code` es estable y `title` puede cambiar.',
    },
    servers: [{ url: 'http://localhost:8080' }],
    security: [{ session: [] }],
    paths,
    components: {
      securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE } },
      schemas: toSchemas(NAMED, 'output'),
    },
  };
}

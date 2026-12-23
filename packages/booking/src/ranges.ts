import { schema } from '@aforo/db';
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Range } from './domain/policy.js';

/** Cualquier columna timestamptz sirve para decodificar: solo aporta la conversión a Date. */
const asDate = schema.bookings.startsAt;

export const rangeStart = (range: SQLWrapper): SQL<Date> => sql`lower(${range})`.mapWith(asDate);
export const rangeEnd = (range: SQLWrapper): SQL<Date> => sql`upper(${range})`.mapWith(asDate);

export const toRange = ({ startsAt, endsAt }: Range): string =>
  `[${startsAt.toISOString()},${endsAt.toISOString()})`;

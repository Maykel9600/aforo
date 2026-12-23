import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export type Database = NodePgDatabase<typeof schema>;

export const createDatabase = (pool: pg.Pool): Database =>
  drizzle(pool, { schema, casing: 'snake_case' });

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

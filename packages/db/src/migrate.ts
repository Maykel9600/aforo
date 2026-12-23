import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { QUEUES, QUEUE_SCHEMA } from './queues.js';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
/** Impide que dos procesos migren a la vez. */
const MIGRATION_LOCK = 727_001;

export interface MigrateOptions {
  /** Conexión del propietario del esquema, no la de la aplicación. */
  ownerUrl: string;
  /** Contraseña que recibirá el rol de ejecución `aforo_app`. */
  appPassword: string;
}

export async function migrateDatabase({ ownerUrl, appPassword }: MigrateOptions): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK]);
    await migrate(drizzle(client), { migrationsFolder });
    await migrateQueue(ownerUrl);
    await client.query(`GRANT USAGE ON SCHEMA ${QUEUE_SCHEMA} TO aforo_app`);
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${QUEUE_SCHEMA} TO aforo_app`,
    );
    await client.query(`GRANT USAGE ON ALL SEQUENCES IN SCHEMA ${QUEUE_SCHEMA} TO aforo_app`);
    await client.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${QUEUE_SCHEMA} TO aforo_app`);
    // ALTER ROLE no admite parámetros; escapeLiteral evita la inyección.
    await client.query(`ALTER ROLE aforo_app LOGIN PASSWORD ${client.escapeLiteral(appPassword)}`);
  } finally {
    await client.end();
  }
}

/** Crea el esquema de pg-boss como propietario: el worker no tiene permisos de DDL. */
async function migrateQueue(connectionString: string): Promise<void> {
  const boss = new PgBoss({
    connectionString,
    schema: QUEUE_SCHEMA,
    supervise: false,
    schedule: false,
  });
  const errors: Error[] = [];
  boss.on('error', (error) => errors.push(error));
  await boss.start();
  try {
    for (const queue of Object.values(QUEUES)) {
      await boss.createQueue(queue, { retryLimit: 5, retryBackoff: true });
    }
  } finally {
    await boss.stop({ graceful: false });
  }
  if (errors[0]) throw errors[0];
}

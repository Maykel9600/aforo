import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { migrateDatabase } from './migrate.js';

export const POSTGRES_IMAGE =
  'postgres:18.7-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5';

/**
 * `pool.end()` termina antes de que se cierren sus conexiones. Si PostgreSQL se apaga entonces,
 * les envía un error que nadie recoge y la ejecución falla con todas las pruebas en verde.
 */
async function waitForDisconnections(connectionString: string): Promise<void> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  for (let attempt = 0; attempt < 100; attempt++) {
    const { rows } = await client.query<{ open: number }>(
      `SELECT count(*)::int AS open FROM pg_stat_activity
       WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()`,
    );
    if (rows[0]?.open === 0) break;
    await sleep(50);
  }
  await client.end();
}

/** PostgreSQL efímero y migrado, con un pool por rol. Solo para pruebas. */
export async function startTestDatabase() {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase('aforo')
    .withUsername('aforo_owner')
    .withCommand(['postgres', '-c', 'max_connections=120', '-c', 'fsync=off'])
    .start();
  const ownerUrl = container.getConnectionUri();
  const options = { ownerUrl, appPassword: 'only-for-tests' };
  await migrateDatabase(options);
  const url = new URL(ownerUrl);
  url.username = 'aforo_app';
  url.password = options.appPassword;
  const owner = new pg.Pool({ connectionString: ownerUrl, max: 5 });
  const app = new pg.Pool({ connectionString: url.href, max: 50 });
  return {
    owner,
    app,
    appUrl: url.href,
    options,
    stop: async () => {
      await Promise.all([owner.end(), app.end()]);
      await waitForDisconnections(ownerUrl);
      await container.stop();
    },
  };
}
export type TestDatabase = Awaited<ReturnType<typeof startTestDatabase>>;

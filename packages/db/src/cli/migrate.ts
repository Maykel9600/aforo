import { migrateDatabase } from '../migrate.js';
import { requireEnv } from './env.js';

await migrateDatabase({
  ownerUrl: requireEnv('DATABASE_OWNER_URL'),
  appPassword: requireEnv('APP_DB_PASSWORD'),
});
console.log('Migraciones aplicadas');

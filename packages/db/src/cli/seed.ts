import pg from 'pg';
import { DEFAULT_REFERENCE_DATE, seedDatabase } from '../seed/index.js';
import { requireEnv } from './env.js';

if (process.env['NODE_ENV'] === 'production' && process.env['ALLOW_SEED'] !== 'true') {
  throw new Error('El seed está bloqueado en producción. Use ALLOW_SEED=true si es intencionado.');
}
const client = new pg.Client({ connectionString: requireEnv('DATABASE_OWNER_URL') });
await client.connect();
try {
  const referenceDate = process.env['SEED_REFERENCE_DATE'] ?? DEFAULT_REFERENCE_DATE;
  const result = await seedDatabase(client, {
    referenceDate,
    // Sin esta variable, o vacía, las cuentas de ejemplo no pueden iniciar sesión.
    password: process.env['SEED_PASSWORD'] || undefined,
  });
  console.log(result === 'seeded' ? 'Datos de ejemplo insertados' : 'Ya había datos: sin cambios');
} finally {
  await client.end();
}

// Ejecuta la colección de Bruno contra la aplicación en marcha, con los datos de ejemplo.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const base = process.env.BASE_URL ?? `http://localhost:${process.env.HTTP_PORT ?? 8080}`;
const { status } = spawnSync(
  `npx --yes @usebruno/cli@4.4.0 run -r --bail --env local --env-var base=${new URL(base).origin}`,
  { cwd: 'bruno', shell: true, stdio: 'inherit' },
);
process.exitCode = status ?? 1;

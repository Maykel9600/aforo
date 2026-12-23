// Copia de seguridad que se comprueba sola: se restaura en una base vacía y se comparan
// los datos. Una copia que nadie ha restaurado no es una copia.
//   node scripts/backup.mjs [carpeta]
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const folder = process.argv[2] ?? 'backups';
mkdirSync(folder, { recursive: true });
const file = join(folder, `aforo-${new Date().toISOString().replace(/[:.]/g, '-')}.dump`);
const docker = (args, options = {}) =>
  execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 1 << 28, ...options });
const source = ['compose', 'exec', '-T', 'db'];
const asOwner = ['-U', 'aforo_owner', '-d', 'aforo'];

/** Filas y resumen del contenido de cada tabla de la aplicación. */
const DIGEST = `
  SELECT format('SELECT %L, count(*), md5(coalesce(string_agg(t::text, E''\\n'' ORDER BY t::text), ''''))
                 FROM public.%I t', tablename, tablename)
  FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename \\gexec`;
const digest = (exec) =>
  docker([...exec, 'psql', ...asOwner, '-qtAX', '-v', 'ON_ERROR_STOP=1'], { input: DIGEST }).trim();

// Con descriptores de archivo, no con ">": PowerShell 5 estropea los datos binarios.
const output = openSync(file, 'wx', 0o600);
const dump = spawnSync('docker', [...source, 'pg_dump', ...asOwner, '--format=custom'], {
  stdio: ['ignore', output, 'inherit'],
});
closeSync(output);
if (dump.status !== 0) {
  rmSync(file);
  throw new Error('pg_dump ha fallado: no se ha guardado ninguna copia');
}
console.log(`Copia: ${file} (${Math.ceil(statSync(file).size / 1024)} kB)`);

const image = docker(['compose', 'config', '--images', 'db']).trim();
const target = `aforo-restauracion-${randomBytes(4).toString('hex')}`;
docker(
  ['run', '--detach', '--rm', '--network', 'none', '--name', target]
    .concat(['-e', 'POSTGRES_USER=aforo_owner', '-e', 'POSTGRES_DB=aforo'])
    .concat(['-e', `POSTGRES_PASSWORD=${randomBytes(24).toString('hex')}`, image]),
);
try {
  const copy = ['exec', '-i', target];
  const isReady = () =>
    spawnSync('docker', ['exec', target, 'pg_isready', '-h', '127.0.0.1', ...asOwner]).status === 0;
  for (let i = 0; !isReady(); i++) {
    assert.ok(i < 60, 'la base de datos vacía no arranca');
    await sleep(500);
  }
  docker([...copy, 'createuser', '-U', 'aforo_owner', 'aforo_app']);
  const input = openSync(file, 'r');
  const restore = spawnSync(
    'docker',
    [...copy, 'pg_restore', ...asOwner, '--exit-on-error', '--single-transaction'],
    { stdio: [input, 'inherit', 'inherit'] },
  );
  closeSync(input);
  assert.equal(restore.status, 0, 'pg_restore ha fallado');
  const [original, restored] = [digest(source), digest(copy)];
  assert.ok(original.length > 0);
  // Si alguien ha escrito mientras tanto, esta diferencia es normal: hay que repetirla.
  assert.equal(restored, original, 'la copia no coincide con la base de datos');
  const lines = restored.split('\n');
  const rows = lines.reduce((sum, line) => sum + Number(line.split('|')[1]), 0);
  console.log(`ok     restaurada y comparada: ${lines.length} tablas, ${rows} filas`);
} finally {
  docker(['stop', target]);
}

import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../.env', import.meta.url);
const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
// Hexadecimal: puede ir dentro de una URL sin escaparse.
const withSecrets = (text) =>
  text.replace(/=change-me$/gm, () => `=${randomBytes(24).toString('hex')}`);
const nameOf = (line) => /^([A-Z_]+)=/.exec(line)?.[1];

if (!existsSync(target)) {
  writeFileSync(target, withSecrets(example), { mode: 0o600, flag: 'wx' });
  console.log('.env creado con secretos aleatorios');
} else {
  const present = new Set(readFileSync(target, 'utf8').split(/\r?\n/).map(nameOf));
  const missing = example
    .split('\n')
    .filter((line) => nameOf(line) !== undefined && !present.has(nameOf(line)));
  if (missing.length > 0) appendFileSync(target, `\n${withSecrets(missing.join('\n'))}\n`);
  console.log(
    missing.length > 0
      ? `.env ya existía. Añadido: ${missing.map(nameOf).join(', ')}`
      : '.env ya existe y está completo',
  );
}

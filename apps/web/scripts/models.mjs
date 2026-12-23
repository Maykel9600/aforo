// Modela los muebles con Blender (media/blender/muebles.py) y los prepara para la web.
//
// Se guardan como .gltf con archivos sueltos: un .glb obligaría a permitir `blob:` en la CSP, y
// Meshopt, `'wasm-unsafe-eval'`. Con la geometría cuantizada no hace falta ninguno de los dos.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

const root = join(import.meta.dirname, '..');
const output = join(root, 'src', 'scene', 'models');
const cli = join(root, 'node_modules', '@gltf-transform', 'cli', 'bin', 'cli.js');

/** Hace falta Blender 5.3. Se busca en BLENDER_EXE, en su carpeta de Windows y en el PATH. */
const installed = 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe';
const blender = process.env.BLENDER_EXE ?? (existsSync(installed) ? installed : 'blender');

const work = await mkdtemp(join(tmpdir(), 'aforo-muebles-'));
try {
  const log = execFileSync(
    blender,
    [
      '--background',
      '--factory-startup',
      '--python-exit-code',
      '1',
      '--python',
      join(root, 'media', 'blender', 'muebles.py'),
      '--',
      work,
    ],
    { encoding: 'utf8' },
  );
  console.log(log.match(/^PIEZA .*$/gm)?.join('\n'));

  let current = join(work, 'furniture.gltf');
  const step = (name, command, ...options) => {
    const next = join(work, `${name}.glb`);
    execFileSync(process.execPath, [cli, command, current, next, ...options], { stdio: 'pipe' });
    current = next;
  };
  step('1', 'weld');
  // La paleta es de colores exactos: sin pérdida. La veta del roble admite compresión.
  step('2', 'webp', '--pattern', '{palette,surface}*', '--lossless', 'true');
  step('3', 'webp', '--pattern', 'oak*', '--quality', '88');
  step('4', 'quantize');
  await mkdir(join(work, 'final'));
  const final = join(work, 'final', 'furniture.gltf');
  execFileSync(process.execPath, [cli, 'copy', current, final], { stdio: 'pipe' });

  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  const gltf = JSON.parse(await readFile(final, 'utf8'));
  for (const [index, resource] of [...gltf.buffers, ...gltf.images].entries()) {
    const file = `furniture-${index}.${resource.uri.split('.').at(-1)}`;
    await writeFile(join(output, file), await readFile(join(work, 'final', resource.uri)));
    resource.uri = file;
  }
  await writeFile(join(output, 'furniture.gltf'), JSON.stringify(gltf));
  await sharp(join(work, 'floor.png')).webp({ quality: 86 }).toFile(join(output, 'floor.webp'));
} finally {
  await rm(work, { recursive: true, force: true });
}

let total = 0;
for (const file of await readdir(output)) {
  const { size } = await stat(join(output, file));
  total += size;
  console.log(`  ${file}  ${(size / 1000).toFixed(1)} kB`);
}
console.log(`Total: ${Math.round(total / 1000)} kB`);

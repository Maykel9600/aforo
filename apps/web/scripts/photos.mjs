// Genera las versiones web de las fotos a partir de los originales aprobados.
//
// StockSnap no permite descargas automáticas: hay que bajar cada original desde su página
// (campo `source`) y guardarlo como `media/originals/<id>.jpg`. Con `--pin` anota los SHA-256.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

// 1120 cubre un móvil corriente a todo el ancho (unos 1000 píxeles reales).
const WIDTHS = [480, 800, 1120, 1600];
const root = join(import.meta.dirname, '..');
const manifestPath = join(root, 'media', 'photos.json');
const output = join(root, 'src', 'media', 'photos');
const photos = JSON.parse(await readFile(manifestPath, 'utf8'));
const pin = process.argv.includes('--pin');

const files = new Map();
const missing = [];
for (const photo of photos) {
  photo.source ??= `https://stocksnap.io/photo/${photo.slug}-${photo.id}`;
  photo.license ??= 'CC0-1.0';
  const path = join(root, 'media', 'originals', `${photo.id}.jpg`);
  const data = await readFile(path).catch(() => null);
  if (!data) {
    missing.push(`${photo.id}.jpg  ${photo.source}`);
    continue;
  }
  const sha256 = createHash('sha256').update(data).digest('hex');
  if (pin) photo.sha256 = sha256;
  else if (photo.sha256 !== sha256) throw new Error(`${photo.id}.jpg no es el original aprobado`);
  files.set(photo.id, data);
}
if (missing.length > 0) {
  console.error(`Faltan originales en media/originals:\n${missing.join('\n')}`);
  process.exit(1);
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const catalog = {};
let total = 0;
for (const photo of photos) {
  const original = sharp(files.get(photo.id)).rotate();
  const base = photo.key.replace('/', '-');
  let height = 0;
  for (const width of WIDTHS) {
    const resized = original.clone().resize({ width });
    const [avif] = await Promise.all([
      resized
        .clone()
        .avif({ quality: 52, effort: 5 })
        .toFile(join(output, `${base}-${width}.avif`)),
      resized
        .clone()
        .webp({ quality: 74, effort: 5 })
        .toFile(join(output, `${base}-${width}.webp`)),
    ]);
    height = avif.height;
    total += avif.size + (await stat(join(output, `${base}-${width}.webp`))).size;
  }
  const blur = await original.clone().resize({ width: 20 }).webp({ quality: 40 }).toBuffer();
  catalog[photo.key] = {
    file: base,
    width: WIDTHS.at(-1),
    height,
    alt: photo.alt,
    author: photo.author,
    source: photo.source,
    blur: `data:image/webp;base64,${blur.toString('base64')}`,
  };
}
await writeFile(join(root, 'src', 'media', 'photos.json'), `${JSON.stringify(catalog, null, 2)}\n`);
if (pin) await writeFile(manifestPath, `${JSON.stringify(photos, null, 2)}\n`);
console.log(
  `${photos.length} fotos, ${WIDTHS.length * 2} versiones cada una, ${Math.round(total / 1024)} kB`,
);

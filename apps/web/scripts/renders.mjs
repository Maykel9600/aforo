// Fotografía cada sala 3D, sin fondo, para las pantallas que no cargan la escena.
// Necesita la web en marcha: node scripts/renders.mjs [http://localhost:5173]
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const base = process.argv[2] ?? 'http://localhost:5173';
const WIDTHS = [400, 800, 1200];
const NAMES = { meeting: 'Reunión', classroom: 'Aula', theatre: 'Teatro' };
const root = join(import.meta.dirname, '..');
const output = join(root, 'src', 'media', 'renders');

const { items } = await (await fetch(`${base}/api/spaces?limit=100`)).json();
const browser = await chromium.launch({
  args: ['--use-angle=default', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const shots = [];
const queue = [...items];
const work = async () => {
  for (let space = queue.pop(); space; space = queue.pop()) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 3,
      reducedMotion: 'reduce',
    });
    await page.goto(`${base}/salas/${space.id}`);
    const { layout } = await (await fetch(`${base}/api/spaces/${space.id}`)).json();
    await page.getByRole('heading', { name: 'Mira cómo queda la sala' }).scrollIntoViewIfNeeded();
    const scene = page.getByRole('application');
    await scene.scrollIntoViewIfNeeded();
    await page.waitForLoadState('networkidle');
    await page.addStyleTag({
      content:
        '*, ::before, ::after { background: transparent !important; box-shadow: none !important }' +
        '[aria-label="Acercar"], [aria-label="Alejar"] { display: none !important }',
    });
    for (const { key } of layout.arrangements) {
      const button = page.getByRole('button', { name: NAMES[key], exact: true });
      if (await button.isVisible()) await button.click();
      await page.waitForTimeout(700);
      shots.push({
        name: `${space.slug}-${key}`,
        png: await scene.screenshot({ omitBackground: true }),
      });
    }
    await page.close();
  }
};
await Promise.all([work(), work(), work()]);
await browser.close();

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const catalog = {};
let total = 0;
const round = (value) => Math.round(value * 1e4) / 1e4;
await Promise.all(
  shots.map(async ({ name, png }) => {
    const frame = await sharp(png).metadata();
    const { data, info } = await sharp(png)
      .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 4 })
      .png()
      .toBuffer({ resolveWithObject: true });
    for (const width of WIDTHS) {
      const resized = sharp(data).resize({ width });
      for (const [format, options] of [
        ['avif', { quality: 58, effort: 5 }],
        ['webp', { quality: 80, alphaQuality: 90, effort: 5 }],
      ]) {
        const file = join(output, `${name}-${width}.${format}`);
        const { size } = await resized.clone().toFormat(format, options).toFile(file);
        total += size;
      }
    }
    catalog[name] = {
      width: info.width,
      height: info.height,
      // Sitio que ocupa la sala dentro del encuadre de la escena, para poner una encima de la otra.
      box: {
        left: round(-info.trimOffsetLeft / frame.width),
        top: round(-info.trimOffsetTop / frame.height),
        width: round(info.width / frame.width),
        height: round(info.height / frame.height),
      },
    };
  }),
);
const sorted = Object.fromEntries(Object.entries(catalog).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(join(root, 'src', 'media', 'renders.json'), `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`${shots.length} salas, ${Math.round(total / 1024)} kB en total`);

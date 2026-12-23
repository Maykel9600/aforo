import type { Page } from '@playwright/test';
import { expect, spaceNamed, test } from './support.js';

/** Cuenta las llamadas de dibujo por fotograma sin tocar el código de la aplicación. */
const countDraws = (page: Page) =>
  page.addInitScript(() => {
    const stats = { frame: 0, max: 0, frames: 0 };
    Object.assign(window, { stats });
    const prototype = WebGL2RenderingContext.prototype;
    for (const name of [
      'drawElements',
      'drawArrays',
      'drawElementsInstanced',
      'drawArraysInstanced',
    ] as const) {
      const original = Reflect.get(prototype, name) as (...values: unknown[]) => void;
      Object.assign(prototype, {
        [name](this: WebGL2RenderingContext, ...values: unknown[]) {
          if (stats.frame === 0) {
            stats.frames++;
            requestAnimationFrame(() => (stats.frame = 0));
          }
          stats.max = Math.max(stats.max, ++stats.frame);
          original.apply(this, values);
        },
      });
    }
  });
const readStats = (page: Page) =>
  page.evaluate(() => (window as unknown as { stats: { max: number; frames: number } }).stats);

const openRoom = async (page: Page, path: string) => {
  await page.goto(path);
  await page.getByRole('heading', { name: 'Mira cómo queda la sala' }).scrollIntoViewIfNeeded();
};
const scene = (page: Page) => page.getByRole('application', { name: /^Vista en 3D/ });

test('carga solo al acercarse, dentro de su presupuesto', async ({ page, request }) => {
  await countDraws(page);
  const { id } = await spaceNamed(request, 'Auditorio Rotativa');
  const requested: string[] = [];
  page.on('request', (sent) => requested.push(sent.url()));
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto(`/salas/${id}`);
  await page.waitForLoadState('networkidle');
  expect(requested.filter((url) => /RoomScene|\.gltf|\.bin/.test(url))).toEqual([]);

  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  let bytes = 0;
  session.on('Network.loadingFinished', ({ encodedDataLength }) => (bytes += encodedDataLength));
  await page.getByRole('heading', { name: 'Mira cómo queda la sala' }).scrollIntoViewIfNeeded();
  await scene(page).scrollIntoViewIfNeeded();
  await expect(scene(page).locator('canvas')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  const { max } = await readStats(page);
  test.info().annotations.push({
    type: 'escena',
    description: `${Math.round(bytes / 1000)} kB, ${max} llamadas de dibujo`,
  });
  expect(bytes).toBeGreaterThan(100_000);
  expect(bytes).toBeLessThan(2_500_000);
  expect(max).toBeGreaterThan(0);
  expect(max).toBeLessThanOrEqual(100);
});

test('en reposo no dibuja, y responde al teclado y a los botones', async ({ page, request }) => {
  await countDraws(page);
  const { id } = await spaceNamed(request, 'Auditorio Rotativa');
  await openRoom(page, `/salas/${id}`);
  await expect(scene(page).locator('canvas')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const rest = async () => {
    let before = -1;
    await expect
      .poll(
        async () => {
          const { frames } = await readStats(page);
          const still = frames === before;
          before = frames;
          return still;
        },
        { intervals: [600], timeout: 20_000 },
      )
      .toBe(true);
    return before;
  };
  const quiet = await rest();
  await scene(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await readStats(page)).frames).toBeGreaterThan(quiet);
  const afterKey = await rest();
  await page.getByRole('button', { name: 'Aula', exact: true }).click();
  await expect(page.getByRole('button', { name: /filas de mesas/ })).toBeVisible();
  await expect.poll(async () => (await readStats(page)).frames).toBeGreaterThan(afterKey);
  await rest();
});

test('con movimiento reducido llega sin recorrido', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await countDraws(page);
  const { id } = await spaceNamed(request, 'Auditorio Rotativa');
  await openRoom(page, `/salas/${id}`);
  await expect(scene(page).locator('canvas')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  const before = (await readStats(page)).frames;
  await page.getByRole('button', { name: 'Aula', exact: true }).click();
  await page.waitForTimeout(1000);
  const frames = (await readStats(page)).frames - before;
  expect(frames).toBeGreaterThan(0);
  expect(frames).toBeLessThanOrEqual(6);
});

test('sin WebGL enseña el plano y lo dice', async ({ page, request }) => {
  await page.addInitScript(() => {
    const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (
      ...values: unknown[]
    ) => unknown;
    Object.assign(HTMLCanvasElement.prototype, {
      getContext(this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type.startsWith('webgl')) return null;
        return original.call(this, type, ...rest);
      },
    });
  });
  const { id } = await spaceNamed(request, 'Sala Tipos');
  await openRoom(page, `/salas/${id}`);
  await expect(page.getByRole('img', { name: /^Plano de Sala Tipos/ })).toBeVisible();
  await expect(page.getByText('La vista 3D no está disponible en este navegador')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vista 3D' })).toBeDisabled();
});

test('si la tarjeta gráfica falla a mitad, pasa al plano', async ({ page, request }) => {
  const { id } = await spaceNamed(request, 'Sala Tipos');
  await openRoom(page, `/salas/${id}`);
  const canvas = scene(page).locator('canvas');
  await expect(canvas).toBeVisible();
  await page.waitForLoadState('networkidle');
  await canvas.evaluate((element: HTMLCanvasElement) => {
    element.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  await expect(page.getByRole('img', { name: /^Plano de Sala Tipos/ })).toBeVisible();
});

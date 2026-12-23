import { devices } from '@playwright/test';
import { expect, test } from './support.js';

test('la portada cambia de sala, de color y de distribución', async ({ page }) => {
  await page.goto('/');
  const header = page.getByRole('banner');
  const colour = () => header.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect(
    page.getByRole('link', { name: 'Sala Urdimbre, hasta 12 personas' }).first(),
  ).toBeVisible();
  const before = await colour();
  await page.getByRole('button', { name: 'Madrid' }).click();
  await expect(
    page.getByRole('link', { name: 'Auditorio Rotativa, hasta 60 personas' }).first(),
  ).toBeVisible();
  await expect.poll(colour).not.toBe(before);
  const classroom = page.getByRole('button', { name: 'Aula', exact: true });
  await classroom.click();
  await expect(classroom).toHaveAttribute('aria-pressed', 'true');
});

test('el número de personas lleva a las salas en las que caben', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('slider', { name: 'Número de personas' }).fill('25');
  await expect(page.getByText('Sala Cubierta es la más ajustada')).toBeVisible();
  await page.getByRole('link', { name: 'Ver las que sirven' }).click();
  await expect(page).toHaveURL(/personas=25/);
  await expect(page.getByText('2 salas')).toBeVisible();
});

test('un móvil ve la portada sin descargar la escena 3D', async ({ browser, baseURL }) => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  const context = await browser.newContext({
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
    ...(baseURL ? { baseURL } : {}),
  });
  const page = await context.newPage();
  const requested: string[] = [];
  page.on('request', (sent) => requested.push(sent.url()));
  await page.goto('/');
  await expect(page.getByRole('img', { name: 'Maqueta de Sala Urdimbre' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  expect(requested.filter((url) => /RoomScene|\.gltf|\.bin/.test(url))).toEqual([]);
  await context.close();
});

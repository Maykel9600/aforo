import { randomUUID } from 'node:crypto';
import { expect, freeHour, sessionFile, spaceNamed, test } from './support.js';

const hour = (instant: string) =>
  new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Madrid',
  }).format(new Date(instant));

test.describe('gestor', () => {
  test.use({ storageState: sessionFile('gestor') });

  test('bloquea una sala, la libera y no puede cambiar el equipo', async ({ page, request }) => {
    const slot = await freeHour(request, await spaceNamed(request, 'Sala Tipos'), 56);
    const note = `Pintura ${randomUUID().slice(0, 8)}`;
    await page.goto('/gestion');
    await page.getByRole('link', { name: 'Mantenimiento' }).click();
    // Solo una pestaña marcada.
    await expect(page.locator('nav[aria-label="Gestión"] [aria-current="page"]')).toHaveText([
      'Mantenimiento',
    ]);
    await page.getByLabel('Sala', { exact: true }).selectOption({ label: 'Sala Tipos' });
    await page.getByLabel('Día').fill(slot.date);
    await page.getByLabel('Empieza').fill(hour(slot.startsAt));
    await page.getByLabel('Acaba').fill(hour(slot.endsAt));
    await page.getByLabel('Motivo').fill(note);
    await page.getByRole('button', { name: 'Bloquear' }).click();

    const block = page.getByRole('listitem').filter({ hasText: note });
    await expect(block).toBeVisible();
    // La misma franja otra vez: la API la rechaza y se explica.
    await page.getByLabel('Sala', { exact: true }).selectOption({ label: 'Sala Tipos' });
    await page.getByLabel('Día').fill(slot.date);
    await page.getByLabel('Empieza').fill(hour(slot.startsAt));
    await page.getByLabel('Acaba').fill(hour(slot.endsAt));
    await page.getByRole('button', { name: 'Bloquear' }).click();
    await expect(page.getByRole('alert')).toContainText('ya está ocupada');

    await block.getByRole('button', { name: /^Quitar/ }).click();
    await expect(block).toHaveCount(0);

    await page.getByRole('link', { name: 'Equipo gestor' }).click();
    await expect(page.getByText('Solo la administración puede cambiar el equipo.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Usuarios' })).toHaveCount(0);
  });

  test('publica un evento y lo cancela', async ({ page, request }) => {
    const slot = await freeHour(request, await spaceNamed(request, 'Auditorio Rotativa'), 63);
    const title = `Charla ${randomUUID().slice(0, 8)}`;
    await page.goto('/gestion?ver=eventos');
    await page.getByLabel('Título').fill(title);
    await page.getByLabel('Sala', { exact: true }).selectOption({ index: 0 });
    const room = page.getByLabel('Sala', { exact: true });
    await room.selectOption(
      await room.locator('option', { hasText: 'Rotativa' }).getAttribute('value'),
    );
    await page.getByLabel('Día').fill(slot.date);
    await page.getByLabel('Empieza').fill(hour(slot.startsAt));
    await page.getByLabel('Acaba').fill(hour(slot.endsAt));
    await page.getByLabel('Plazas').fill('12');
    await page.getByRole('button', { name: 'Publicar evento' }).click();
    await expect(page.getByText('Evento publicado')).toBeVisible();

    await page.getByRole('button', { name: `Cancelar evento: ${title}` }).click();
    await page.getByRole('button', { name: 'Cancelar el evento' }).click();
    await expect(page.getByRole('heading', { name: title })).toHaveCount(0);
  });
});

test.describe('sin permisos', () => {
  test.use({ storageState: sessionFile('persona') });

  test('la gestión no se ofrece ni se abre', async ({ page }) => {
    await page.goto('/gestion');
    await expect(page.getByRole('link', { name: 'Gestión' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Mantenimiento' })).toHaveCount(0);
  });
});

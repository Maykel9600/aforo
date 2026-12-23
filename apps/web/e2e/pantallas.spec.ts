import AxeBuilder from '@axe-core/playwright';
import type { EventView, Page } from '@aforo/contracts';
import { expect, get, sessionFile, settle, spaceNamed, test, type Account } from './support.js';

const PAGES: [name: string, path: string, account?: Account][] = [
  ['portada', '/'],
  ['salas', '/salas?personas=6'],
  ['sala', 'sala'],
  ['talleres', '/talleres'],
  ['taller', 'taller'],
  ['entrar', '/entrar'],
  ['registro', '/registro'],
  ['olvido', '/cuenta/olvido'],
  ['contrasena', '/cuenta/contrasena'],
  ['creditos', '/creditos'],
  ['no-existe', '/no/existe'],
  ['reservas', '/reservas', 'persona'],
  ['reservas-pasadas', '/reservas?ver=pasadas', 'persona'],
  ['cuenta', '/cuenta', 'persona'],
  ['gestion', '/gestion', 'gestor'],
  ['gestion-eventos', '/gestion?ver=eventos', 'gestor'],
  ['gestion-mantenimiento', '/gestion?ver=mantenimiento', 'gestor'],
  ['gestion-equipo', '/gestion?ver=equipo', 'admin'],
  ['gestion-actividad', '/gestion?ver=actividad', 'admin'],
  ['gestion-usuarios', '/gestion?ver=usuarios', 'admin'],
];

for (const [name, path, account] of PAGES) {
  test.describe(name, () => {
    if (account) test.use({ storageState: sessionFile(account) });

    test('es accesible y cabe en la pantalla', async ({ page, request }, info) => {
      let url = path;
      if (path === 'sala') url = `/salas/${(await spaceNamed(request, 'Auditorio Rotativa')).id}`;
      if (path === 'taller') {
        const { items } = await get<Page<EventView>>(request, '/events');
        url = `/talleres/${items[0]?.id ?? ''}`;
      }
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await settle(page);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, 'desplazamiento horizontal').toBeLessThanOrEqual(0);

      // Con todo a la vista: lo diferido también cuenta.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 500) {
          window.scrollTo(0, y);
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
        window.scrollTo(0, 0);
      });
      await settle(page);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      expect(
        violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(' | ')}`),
      ).toEqual([]);

      if (process.env.CAPTURAS) {
        await page.screenshot({
          path: `${process.env.CAPTURAS}/${info.project.name}-${name}.png`,
          fullPage: true,
        });
      }
    });
  });
}

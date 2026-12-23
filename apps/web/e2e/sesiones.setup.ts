import { existsSync } from 'node:fs';
import { expect, test as setup } from '@playwright/test';
import { ACCOUNTS, seedPassword, sessionFile, type Account } from './support.js';

for (const account of Object.keys(ACCOUNTS) as Account[]) {
  setup(`entrar como ${account}`, async ({ page, browser, baseURL }) => {
    // Repetir las pruebas no debe agotar el límite de intentos de entrada.
    if (existsSync(sessionFile(account))) {
      const saved = await browser.newContext({
        storageState: sessionFile(account),
        ...(baseURL ? { baseURL } : {}),
      });
      const active = (await saved.request.get('/api/me')).ok();
      await saved.close();
      if (active) return;
    }
    await page.goto('/entrar');
    await page.getByLabel('Correo').fill(ACCOUNTS[account]);
    await page.getByLabel('Contraseña').fill(seedPassword());
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Mis reservas' })).toBeVisible();
    await page.context().storageState({ path: sessionFile(account) });
  });
}

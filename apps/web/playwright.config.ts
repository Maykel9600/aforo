import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Contraseña de las cuentas de ejemplo y puerto, los mismos con los que arrancó Docker.
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  // Las pruebas comparten cuentas y agenda: en serie dentro de cada archivo, en paralelo entre ellos.
  // En CI, de una en una: sin tarjeta gráfica, cada escena 3D ocupa todo el procesador.
  workers: process.env.CI ? 1 : 3,
  timeout: process.env.CI ? 90_000 : 45_000,
  // La velocidad se comprueba en `medidas`; aquí, una máquina lenta no debe parecer un fallo.
  expect: { timeout: process.env.CI ? 20_000 : 5_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.BASE_URL ?? `http://localhost:${process.env.HTTP_PORT ?? '8080'}`,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'sesiones', testMatch: '*.setup.ts' },
    {
      name: 'escritorio',
      testIgnore: /medidas/,
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['sesiones'],
    },
    {
      name: 'movil',
      testMatch: 'pantallas.spec.ts',
      use: { ...devices['Pixel 7'] },
      dependencies: ['sesiones'],
    },
    {
      // Aparte y sin nada más en marcha: mide tiempos.
      name: 'medidas',
      testMatch: 'medidas.spec.ts',
      use: { ...devices['Pixel 7'] },
      dependencies: ['escritorio', 'movil'],
    },
  ],
});

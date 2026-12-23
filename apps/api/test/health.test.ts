import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/config.js';

// Puerto 1: nadie escucha, así que ambas dependencias están caídas de verdad.
describe('salud con las dependencias caídas', () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await createApp({
      ...loadConfig({
        DATABASE_URL: 'postgresql://x:x@127.0.0.1:1/x',
        CACHE_URL: 'redis://127.0.0.1:1',
        PUBLIC_ORIGIN: 'http://localhost:8080',
      }),
      LOG_LEVEL: 'silent',
    });
    await app.init();
  });
  afterAll(() => app.close());

  it('live responde 200', async () => {
    const response = await app.inject('/api/health/live');
    expect(response.statusCode).toBe(200);
  });

  it('ready responde 503 e indica qué falla, sin detalles internos', async () => {
    const response = await app.inject('/api/health/ready');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'unavailable',
      dependencies: { database: 'down', cache: 'down' },
    });
  });

  it('una consulta sin base de datos es un 503 que invita a reintentar, no un error interno', async () => {
    const response = await app.inject('/api/venues');
    expect(response.statusCode).toBe(503);
    expect(response.headers['retry-after']).toBe('5');
    expect(response.json()).toMatchObject({ code: 'unavailable' });
  });

  it('envía cabeceras de seguridad y no revela la tecnología', async () => {
    const { headers } = await app.inject('/api/health/live');
    expect(headers['content-security-policy']).toContain("default-src 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-powered-by']).toBeUndefined();
  });
});

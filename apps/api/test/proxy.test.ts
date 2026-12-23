import { expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/config.js';

it('usa la IP que añade el proxy e ignora las que falsifica el cliente', async () => {
  const app = await createApp({
    ...loadConfig({
      DATABASE_URL: 'postgresql://x:x@127.0.0.1:1/x',
      CACHE_URL: 'redis://127.0.0.1:1',
      PUBLIC_ORIGIN: 'http://localhost:8080',
    }),
    LOG_LEVEL: 'silent',
  });
  const seen: string[] = [];
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', (request, _reply, done) => {
      seen.push(request.ip);
      done();
    });
  await app.init();
  await app.inject({
    url: '/api/health/live',
    headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' },
  });
  await app.close();
  expect(seen).toEqual(['203.0.113.9']);
});

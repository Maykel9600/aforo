// Comprueba el sistema desplegado desde fuera, a través del proxy.
import assert from 'node:assert/strict';

const base = process.env.BASE_URL ?? `http://localhost:${process.env.HTTP_PORT ?? 8080}`;
const get = (path) => fetch(new URL(path, base), { signal: AbortSignal.timeout(5000) });

const checks = {
  'la API está lista, con BD y caché': async () => {
    const response = await get('/api/health/ready');
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).dependencies, { database: 'up', cache: 'up' });
  },
  'la web se sirve con CSP estricta y sin cabecera Server': async () => {
    const { status, headers } = await get('/');
    assert.equal(status, 200);
    assert.match(headers.get('content-security-policy'), /script-src 'self';/);
    assert.doesNotMatch(headers.get('content-security-policy'), /unsafe/);
    assert.equal(headers.get('server'), null);
  },
  'una ruta interna de la web devuelve la aplicación': async () => {
    const response = await get('/reservas/123');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /id="root"/);
  },
  'los recursos se cachean y sus source maps no se publican': async () => {
    const script = /\/assets\/[\w-]+\.js/.exec(await (await get('/')).text())?.[0];
    assert.ok(script);
    assert.match((await get(script)).headers.get('cache-control'), /immutable/);
    assert.equal((await get(`${script}.map`)).status, 404);
  },
  'una ruta desconocida de la API es 404 y no devuelve HTML': async () => {
    const response = await get('/api/no-existe');
    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type'), /json/);
  },
};

let failed = 0;
for (const [name, run] of Object.entries(checks)) {
  try {
    await run();
    console.log(`ok     ${name}`);
  } catch (error) {
    failed++;
    console.error(`FALLO  ${name}\n       ${error.message}`);
  }
}
process.exitCode = failed ? 1 : 0;

// Recorre el ciclo completo de una cuenta a través del proxy, con correo real (Mailpit).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const base = process.env.BASE_URL ?? `http://localhost:${process.env.HTTP_PORT ?? 8080}`;
const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const email = `e2e-${randomBytes(6).toString('hex')}@example.test`;
const password = randomBytes(16).toString('hex');

const call = (method, path, { body, cookie } = {}) =>
  fetch(new URL(`/api${path}`, base), {
    method,
    headers: {
      origin: new URL(base).origin,
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(5000),
  });
const cookieOf = (response) => response.headers.get('set-cookie')?.split(';', 1)[0];

async function waitForMail() {
  for (let attempt = 0; attempt < 40; attempt++) {
    const query = encodeURIComponent(`to:${email}`);
    const { messages } = await (await fetch(`${mailpit}/api/v1/search?query=${query}`)).json();
    if (messages.length > 0) {
      return (await fetch(`${mailpit}/api/v1/message/${messages[0].ID}`)).json();
    }
    await sleep(500);
  }
  throw new Error('El correo no ha llegado en 20 segundos');
}

const registered = await call('POST', '/auth/register', {
  body: { email, displayName: 'Prueba' },
});
assert.equal(registered.status, 202);
const token = /#token=([\w-]{43})/.exec((await waitForMail()).Text)?.[1];
assert.ok(token, 'el correo contiene el enlace');
console.log('ok     registro y correo de activación');

const body = { token, password };
assert.equal((await call('POST', '/auth/password', { body })).status, 204);
assert.equal((await call('POST', '/auth/password', { body })).status, 400);
console.log('ok     el enlace funciona una sola vez');

const entered = await call('POST', '/auth/login', { body: { email, password } });
assert.equal(entered.status, 204);
const cookie = cookieOf(entered);
const me = await call('GET', '/me', { cookie });
assert.equal((await me.json()).email, email);
console.log('ok     inicio de sesión');

assert.equal((await call('GET', '/users', { cookie })).status, 403);
assert.equal((await call('POST', '/auth/logout', { cookie })).status, 204);
assert.equal((await call('GET', '/me', { cookie })).status, 401);
console.log('ok     permisos y cierre de sesión');

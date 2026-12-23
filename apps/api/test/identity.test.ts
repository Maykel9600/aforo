import type { Problem } from '@aforo/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ORIGIN, PASSWORD, sessionCookie, startHarness, type Harness } from './support/harness.js';

const NEW_PASSWORD = 'nieve lenta en marzo';
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h.stop());

const login = (email: string, password = PASSWORD, options = {}) =>
  h.call('POST', '/auth/login', { body: { email, password }, ...options });
const statusOfMe = async (token: string | null) =>
  (await h.call('GET', '/me', { token })).statusCode;
const setPassword = (token: string, password = NEW_PASSWORD) =>
  h.call('POST', '/auth/password', { body: { token, password } });
const code = (response: { json: () => unknown }) => (response.json() as Problem).code;

describe('registro', () => {
  it('responde igual para un correo nuevo y uno existente, y no altera la cuenta', async () => {
    const existing = await h.addUser();
    const register = (email: string) =>
      h.call('POST', '/auth/register', { body: { email, displayName: 'Intruso' } });
    const [fresh, repeated] = [
      await register('nuevo@example.test'),
      await register(existing.email),
    ];
    expect([fresh.statusCode, fresh.body]).toEqual([202, '']);
    expect([repeated.statusCode, repeated.body]).toEqual([202, '']);

    const { rows } = await h.db.app.query('SELECT display_name FROM users WHERE id = $1', [
      existing.id,
    ]);
    expect(rows).toEqual([{ display_name: 'Persona' }]);
    const { rows: jobs } = await h.db.app.query<{ data: unknown }>(
      `SELECT data FROM pgboss.job WHERE name = 'mail.account' ORDER BY created_on`,
    );
    expect(jobs.map((job) => job.data)).toEqual([
      { email: 'nuevo@example.test', reason: 'register' },
      { email: existing.email, reason: 'register' },
    ]);
  });

  it('no permite asignarse un rol', async () => {
    const response = await h.call('POST', '/auth/register', {
      body: { email: 'jefe@example.test', displayName: 'Jefe', role: 'admin' },
    });
    expect(code(response)).toBe('validation_failed');
  });
});

describe('enlace de contraseña', () => {
  it('activa la cuenta y permite entrar', async () => {
    const user = await h.addUser({ active: false });
    expect((await login(user.email)).statusCode).toBe(401);
    expect((await setPassword(await h.addPasswordLink(user.id))).statusCode).toBe(204);
    expect((await login(user.email, NEW_PASSWORD)).statusCode).toBe(204);
  });

  it('usado dos veces a la vez, solo funciona una', async () => {
    const link = await h.addPasswordLink((await h.addUser()).id);
    const responses = await Promise.all([setPassword(link), setPassword(link)]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([204, 400]);
  });

  it('usar uno invalida los demás, sin interbloqueos', async () => {
    const user = await h.addUser();
    const links = await Promise.all([1, 2, 3, 4].map(() => h.addPasswordLink(user.id)));
    const responses = await Promise.all(links.map((link) => setPassword(link)));
    expect(responses.map((r) => r.statusCode).sort()).toEqual([204, 400, 400, 400]);
  });

  it('caducado no sirve', async () => {
    const link = await h.addPasswordLink((await h.addUser()).id, '-1 second');
    expect(code(await setPassword(link))).toBe('invalid_token');
  });

  it('una contraseña débil no gasta el enlace', async () => {
    const link = await h.addPasswordLink((await h.addUser()).id);
    expect(code(await setPassword(link, 'aaaaaaaaaaaaaaa'))).toBe('weak_password');
    expect((await setPassword(link)).statusCode).toBe(204);
  });

  it('cierra las sesiones abiertas', async () => {
    const user = await h.addUser();
    const { token } = await h.addSession(user.id);
    await setPassword(await h.addPasswordLink(user.id));
    expect(await statusOfMe(token)).toBe(401);
  });
});

describe('inicio de sesión', () => {
  it('entrega una cookie protegida', async () => {
    const { header, token } = sessionCookie(await login((await h.addUser()).email));
    expect(header).toMatch(/^__Host-aforo_session=[\w-]{43}; /);
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) {
      expect(header).toContain(attribute);
    }
    expect(header).not.toContain('Domain');
    expect(await statusOfMe(token)).toBe(200);
  });

  it('acepta el correo con otras mayúsculas', async () => {
    const { email } = await h.addUser();
    expect((await login(email.toUpperCase())).statusCode).toBe(204);
  });

  it('no distingue entre correo inexistente, contraseña errónea y cuenta sin activar', async () => {
    const inactive = await h.addUser({ active: false });
    const answers = await Promise.all([
      login('nadie@example.test'),
      login((await h.addUser()).email, 'equivocada'),
      login(inactive.email),
    ]);
    const visible = answers.map((r) => ({ ...r.json<Problem>(), requestId: '' }));
    expect(visible[0]).toMatchObject({ status: 401, code: 'invalid_credentials' });
    expect(visible[1]).toEqual(visible[0]);
    expect(visible[2]).toEqual(visible[0]);
  });

  it('rota la sesión: el token anterior deja de valer', async () => {
    const { email } = await h.addUser();
    const { token: first } = sessionCookie(await login(email));
    const { token: second } = sessionCookie(await login(email, PASSWORD, { token: first }));
    expect(second).not.toBe(first);
    expect(await statusOfMe(first)).toBe(401);
    expect(await statusOfMe(second)).toBe(200);
  });

  it('ninguna sesión con la clave antigua sobrevive a un cambio simultáneo', async () => {
    for (let round = 0; round < 10; round++) {
      const user = await h.addUser();
      const link = await h.addPasswordLink(user.id);
      const [entered, changed] = await Promise.all([login(user.email), setPassword(link)]);
      expect(changed.statusCode).toBe(204);
      expect(await statusOfMe(sessionCookie(entered).token)).toBe(401);
    }
  });

  it('cerrar sesión invalida el token en el servidor', async () => {
    const { token } = await h.addSession((await h.addUser()).id);
    expect((await h.call('POST', '/auth/logout', { token })).statusCode).toBe(204);
    expect(await statusOfMe(token)).toBe(401);
  });

  it('una cuenta borrada pierde el acceso al momento', async () => {
    const user = await h.addUser();
    const { token } = await h.addSession(user.id);
    await h.db.app.query('UPDATE users SET deleted_at = now() WHERE id = $1', [user.id]);
    expect(await statusOfMe(token)).toBe(401);
    expect((await login(user.email)).statusCode).toBe(401);
  });
});

describe('cambio de contraseña', () => {
  it('cierra todas las sesiones y entrega una nueva', async () => {
    const user = await h.addUser();
    const [current, other] = [await h.addSession(user.id), await h.addSession(user.id)];
    const response = await h.call('POST', '/me/password', {
      token: current.token,
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(response.statusCode).toBe(204);
    expect(await statusOfMe(current.token)).toBe(401);
    expect(await statusOfMe(other.token)).toBe(401);
    expect(await statusOfMe(sessionCookie(response).token)).toBe(200);
  });
});

describe('fuerza bruta', () => {
  it('bloquea esa cuenta desde esa IP, sin dejar fuera a su dueño', async () => {
    const { email } = await h.addUser();
    const ip = '198.51.100.7';
    for (let i = 0; i < 5; i++) {
      expect((await login(email, 'equivocada', { ip })).statusCode).toBe(401);
    }
    const blocked = await login(email, PASSWORD, { ip });
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(800);
    expect((await login(email, PASSWORD, { ip: '198.51.100.8' })).statusCode).toBe(204);
  });

  it('cambiar de dirección dentro del mismo /64 IPv6 no evita el límite', async () => {
    const { email } = await h.addUser();
    const attempts = [];
    for (let i = 1; i <= 6; i++) {
      attempts.push(
        (await login(email, 'equivocada', { ip: `2001:db8:7:7::${String(i)}` })).statusCode,
      );
    }
    expect(attempts).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('el límite de correos no revela si la cuenta existe', async () => {
    const { email } = await h.addUser();
    for (const address of [email, 'fantasma@example.test']) {
      const statuses = [];
      for (let i = 0; i < 4; i++) {
        const r = await h.call('POST', '/auth/password-link', { body: { email: address } });
        statuses.push(r.statusCode);
      }
      expect(statuses).toEqual([202, 202, 202, 429]);
    }
  });

  it('con Valkey caído no se puede entrar, pero el resto funciona', async () => {
    const app = await h.start('redis://127.0.0.1:1');
    const { email } = await h.addUser();
    const body = { email, password: PASSWORD };
    expect((await h.call('POST', '/auth/login', { body }, app)).statusCode).toBe(503);
    expect((await h.call('GET', '/venues', {}, app)).statusCode).toBe(200);
  });
});

describe('peticiones de otros sitios', () => {
  it.each([
    ['otro origen', 'https://malicioso.example'],
    ['origen nulo', 'null'],
    ['subdominio', 'https://x.aforo.example'],
    ['prefijo engañoso', `${ORIGIN}.malicioso.example`],
    ['sin origen', ''],
  ])('rechaza una escritura con %s', async (_name, origin) => {
    const { token } = await h.addSession((await h.addUser()).id);
    const response = await h.call('POST', '/auth/logout', { token, headers: { origin } });
    expect(code(response)).toBe('origin_not_allowed');
    expect(await statusOfMe(token)).toBe(200);
  });

  it.each(['application/x-www-form-urlencoded', 'text/plain', 'multipart/form-data; boundary=x'])(
    'no interpreta cuerpos %s',
    async (type) => {
      const response = await h.call('POST', '/auth/login', {
        body: { email: 'a@example.test', password: PASSWORD },
        headers: { 'content-type': type },
      });
      expect(response.statusCode).toBe(415);
      expect(response.headers['content-type']).toContain('application/problem+json');
    },
  );

  it('no concede CORS a nadie', async () => {
    const response = await h.call('GET', '/venues', {
      headers: { origin: 'https://otro.example' },
    });
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('errores', () => {
  it('indican el campo sin repetir el valor recibido', async () => {
    const response = await login('no-es-un-correo-secreto', 'clave-secreta');
    expect(response.json<Problem>().errors).toMatchObject([{ path: 'email' }]);
    expect(response.body).not.toContain('secret');
  });

  it('un JSON mal formado es un 400 sin detalles internos', async () => {
    const response = await h.call('POST', '/auth/login', {
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(400);
    expect(code(response)).toMatch(/request_error|validation_failed/);
  });
});

describe('administración', () => {
  it('cambiar el rol cierra las sesiones y queda en la auditoría', async () => {
    const [admin, target] = [await h.addUser({ role: 'admin' }), await h.addUser()];
    const { token } = await h.addSession(target.id);
    const response = await h.call('PUT', `/users/${target.id}/role`, {
      token: (await h.addSession(admin.id)).token,
      body: { role: 'admin' },
    });
    expect(response.statusCode).toBe(204);
    expect(await statusOfMe(token)).toBe(401);
    const { rows } = await h.db.app.query(
      `SELECT actor_id, metadata, request_id IS NOT NULL AS traced FROM audit_log
       WHERE action = 'user.role_changed' AND entity_id = $1`,
      [target.id],
    );
    expect(rows).toEqual([
      { actor_id: admin.id, metadata: { from: 'member', to: 'admin' }, traced: true },
    ]);
  });

  it('dos administradores que se degradan a la vez: siempre queda uno', async () => {
    for (let round = 0; round < 5; round++) {
      await h.db.app.query(`UPDATE users SET role = 'member'`);
      const [a, b] = [await h.addUser({ role: 'admin' }), await h.addUser({ role: 'admin' })];
      const [sa, sb] = [await h.addSession(a.id), await h.addSession(b.id)];
      const body = { role: 'member' };
      await Promise.all([
        h.call('PUT', `/users/${b.id}/role`, { token: sa.token, body }),
        h.call('PUT', `/users/${a.id}/role`, { token: sb.token, body }),
      ]);
      const { rows } = await h.db.app.query(`SELECT 1 FROM users WHERE role = 'admin'`);
      expect(rows).toHaveLength(1);
    }
  });

  it('nadie cambia su propio rol', async () => {
    const admin = await h.addUser({ role: 'admin' });
    const response = await h.call('PUT', `/users/${admin.id}/role`, {
      token: (await h.addSession(admin.id)).token,
      body: { role: 'member' },
    });
    expect(code(response)).toBe('conflict');
  });

  it('retirar a un gestor tiene efecto en su sesión abierta', async () => {
    const [admin, manager] = [await h.addUser({ role: 'admin' }), await h.addUser()];
    const venue = await h.addVenue();
    await h.addManager(venue, manager.id);
    const { token } = await h.addSession(manager.id);
    const rename = () => h.call('PATCH', `/venues/${venue}`, { token, body: { name: 'Otro' } });
    expect((await rename()).statusCode).toBe(200);
    await h.call('DELETE', `/venues/${venue}/managers/${manager.id}`, {
      token: (await h.addSession(admin.id)).token,
    });
    expect((await rename()).statusCode).toBe(403);
  });

  it('la paginación recorre todos los usuarios sin repetir ni saltar', async () => {
    const admin = await h.addUser({ role: 'admin' });
    const { token } = await h.addSession(admin.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `&cursor=${cursor}` : '';
      const response = await h.call('GET', `/users?limit=7${query}`, { token });
      const page = response.json<{ items: { id: string }[]; nextCursor: string | null }>();
      seen.push(...page.items.map((user) => user.id));
      cursor = page.nextCursor;
    } while (cursor);
    const { rows } = await h.db.app.query<{ id: string }>(
      'SELECT id FROM users WHERE deleted_at IS NULL ORDER BY id',
    );
    expect(seen).toEqual(rows.map((row) => row.id));
  });
});

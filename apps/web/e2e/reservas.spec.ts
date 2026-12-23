import { randomUUID } from 'node:crypto';
import {
  ACCOUNTS,
  cancelBookings,
  expect,
  freeHour,
  seedPassword,
  send,
  sessionFile,
  slotUrl,
  spaceNamed,
  test,
} from './support.js';

const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const base = (url: string | undefined): string => url ?? '';

async function linkFor(email: string): Promise<string> {
  const query = encodeURIComponent(`to:${email}`);
  for (let attempt = 0; attempt < 40; attempt++) {
    const found = (await (await fetch(`${mailpit}/api/v1/search?query=${query}`)).json()) as {
      messages: { ID: string }[];
    };
    const [message] = found.messages;
    if (message) {
      const { Text } = (await (await fetch(`${mailpit}/api/v1/message/${message.ID}`)).json()) as {
        Text: string;
      };
      const link = /https?:\/\/\S+#token=\S+/.exec(Text)?.[0];
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('El correo no ha llegado');
}

// Aquí se prueba la reserva, no la escena: con el plano no compiten por el procesador.
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    localStorage.setItem('aforo:vista-sala', 'plan');
  }),
);

test('una persona nueva se da de alta, reserva y cancela', async ({ page, request }) => {
  const email = `nueva-${randomUUID()}@example.test`;
  const password = randomUUID();
  const space = await spaceNamed(request, 'Sala Urdimbre');
  const slot = await freeHour(request, space, 28);

  await page.goto('/registro');
  await page.getByLabel('Nombre').fill('Persona Nueva');
  await page.getByLabel('Correo').fill(email);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Mira tu correo')).toBeVisible();

  const link = new URL(await linkFor(email));
  await page.goto(link.pathname + link.hash);
  await page.getByLabel('Contraseña nueva').fill(password);
  // El código no se queda en la barra de direcciones ni en el historial.
  expect(page.url()).not.toContain('token');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.getByText('Contraseña guardada')).toBeVisible();

  await page.goto(slotUrl(space, slot));
  await page.getByRole('link', { name: 'Entrar y reservar' }).click();
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();

  await page.getByRole('button', { name: 'Reservar para 2 personas' }).click();
  await expect(page.getByRole('heading', { name: 'Reserva confirmada' })).toBeFocused();
  await page.getByRole('link', { name: 'Ver mis reservas' }).click();

  await expect(page.getByRole('heading', { name: 'Sala Urdimbre' })).toBeVisible();
  await page.getByRole('button', { name: /^Cancelar: Sala Urdimbre/ }).click();
  await expect(page.getByRole('dialog')).toContainText('sin penalización');
  await page.getByRole('button', { name: 'Cancelar la reserva' }).click();
  await expect(page.getByText('Cancelada', { exact: true })).toBeVisible();
});

test.describe('con sesión', () => {
  test.use({ storageState: sessionFile('persona') });

  test('si se adelanta otra persona, ofrece otras horas y la lista de espera', async ({
    page,
    browser,
    request,
    baseURL,
  }) => {
    const space = await spaceNamed(request, 'Sala Bitácora');
    const slot = await freeHour(request, space, 35);
    const other = await browser.newContext({
      storageState: sessionFile('admin'),
      baseURL: base(baseURL),
    });

    await page.goto(slotUrl(space, slot));
    const book = page.getByRole('button', { name: 'Reservar para 2 personas' });
    await expect(book).toBeEnabled();
    const { startsAt, endsAt } = slot;
    await send(other.request, base(baseURL), '/bookings', {
      spaceId: space.id,
      startsAt,
      endsAt,
      attendees: 1,
    });
    await book.click();
    await expect(page.getByText(/^(Alguien acaba|Esta franja está)/)).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^\d\d:\d\d a \d\d:\d\d$/ }).first(),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Avisarme si se libera' }).click();
    await expect(page.getByText('Te avisaremos por correo si se libera')).toBeVisible();

    expect(await cancelBookings(other.request, base(baseURL), startsAt)).toBe(1);
    await other.close();
    await page.goto('/reservas');
    await page.getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('button', { name: /^Cancelar: Sala Bitácora/ })).toBeVisible();
    expect(await cancelBookings(page.request, base(baseURL), startsAt)).toBe(1);
  });

  test('repetir tras un corte de red no duplica la reserva', async ({ page, request, baseURL }) => {
    const space = await spaceNamed(request, 'Aula Lanzadera');
    const slot = await freeHour(request, space, 42);
    const keys: (string | undefined)[] = [];
    await page.route('**/api/bookings', async (route) => {
      keys.push(route.request().headers()['idempotency-key']);
      // El primer intento llega y se guarda, pero la respuesta se pierde.
      if (keys.length === 1) {
        await route.fetch();
        await route.abort('connectionreset');
      } else {
        await route.continue();
      }
    });
    await page.goto(slotUrl(space, slot));
    const book = page.getByRole('button', { name: 'Reservar para 2 personas' });
    await book.click();
    await expect(page.getByRole('alert')).toContainText('no se duplicará');
    await book.click();
    await expect(page.getByRole('heading', { name: 'Reserva confirmada' })).toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(await cancelBookings(page.request, base(baseURL), slot.startsAt)).toBe(1);
  });
});

test.describe('sesión caducada', () => {
  test.use({ storageState: sessionFile('gestor') });

  test('al volver a entrar sigue elegida la misma hora', async ({ page, request }) => {
    const space = await spaceNamed(request, 'Sala Cubierta');
    const slot = await freeHour(request, space, 49);
    await page.goto(slotUrl(space, slot));
    const book = page.getByRole('button', { name: 'Reservar para 2 personas' });
    await expect(book).toBeEnabled();
    await page.context().clearCookies();
    await book.click();
    await page.getByRole('link', { name: 'Entrar y reservar' }).click();
    await page.getByLabel('Correo').fill(ACCOUNTS.gestor);
    await page.getByLabel('Contraseña').fill(seedPassword());
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(book).toBeEnabled();
    expect(new URL(page.url()).searchParams.get('hora')).toBe(slot.startsAt);
  });
});

test.describe('desde otro huso horario', () => {
  test.use({ timezoneId: 'Pacific/Auckland' });

  test('las horas son las de la sede, y se avisa', async ({ page, request }) => {
    const space = await spaceNamed(request, 'Sala Bitácora');
    const slot = await freeHour(request, space, 21);
    await page.goto(slotUrl(space, slot));
    const local = new Intl.DateTimeFormat('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Atlantic/Canary',
    }).format(new Date(slot.startsAt));
    await expect(page.getByRole('button', { name: local, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByText('Hora local de El Muelle, distinta de la tuya.')).toBeVisible();
  });
});

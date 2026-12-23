import { randomUUID } from 'node:crypto';
import type { AvailabilityView, BookingView, Page, SpaceView } from '@aforo/contracts';
import { expect, test as base, type APIRequestContext, type Page as Tab } from '@playwright/test';

export const ACCOUNTS = {
  persona: 'lucia.ferrer@example.test',
  gestor: 'gestion.madrid-imprenta@example.test',
  admin: 'admin@example.test',
} as const;
export type Account = keyof typeof ACCOUNTS;
export const sessionFile = (account: Account): string => `e2e/.auth/${account}.json`;
export const seedPassword = (): string => {
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error('Falta SEED_PASSWORD: la crea `pnpm setup:env`');
  return password;
};

/** Escritura directa a la API, para preparar lo que hace otra persona. */
export async function send(
  request: APIRequestContext,
  baseURL: string,
  path: string,
  data?: object,
): Promise<unknown> {
  const response = await request.post(`/api${path}`, {
    headers: { origin: new URL(baseURL).origin, 'idempotency-key': randomUUID() },
    ...(data ? { data } : {}),
  });
  expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
  return response.json();
}

export async function get<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(`/api${path}`);
  expect(response.ok(), path).toBe(true);
  return (await response.json()) as T;
}

export async function spaceNamed(request: APIRequestContext, name: string): Promise<SpaceView> {
  const { items } = await get<Page<SpaceView>>(request, '/spaces');
  const space = items.find((candidate) => candidate.name === name);
  if (!space) throw new Error(`No existe ${name}: faltan los datos de ejemplo`);
  return space;
}

const HOUR = 3_600_000;
/** Primera hora libre a partir de `days` días. Cada prueba usa una sala o semana distinta. */
export async function freeHour(request: APIRequestContext, space: SpaceView, days: number) {
  const from = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const agenda = await get<AvailabilityView>(
    request,
    `/spaces/${space.id}/availability?from=${from}&days=7`,
  );
  for (const { date, open, busy } of agenda.days) {
    for (const hours of open) {
      const end = Date.parse(hours.endsAt);
      for (let start = Date.parse(hours.startsAt); start + HOUR <= end; start += HOUR) {
        const until = start + HOUR + agenda.bufferMinutes * 60_000;
        const taken = busy.some(
          (slot) => Date.parse(slot.startsAt) < until && start < Date.parse(slot.endsAt),
        );
        if (!taken) {
          return {
            date,
            startsAt: new Date(start).toISOString(),
            endsAt: new Date(start + HOUR).toISOString(),
          };
        }
      }
    }
  }
  throw new Error('No hay huecos esa semana');
}

export const slotUrl = (space: SpaceView, slot: { date: string; startsAt: string }): string =>
  `/salas/${space.id}?${new URLSearchParams({
    dia: slot.date,
    hora: slot.startsAt,
    personas: '2',
    minutos: '60',
  }).toString()}`;

export const cancelBookings = async (
  request: APIRequestContext,
  baseURL: string,
  startsAt: string,
): Promise<number> => {
  const { items } = await get<Page<BookingView>>(request, '/bookings?when=upcoming&limit=50');
  const own = items.filter((item) => item.startsAt === startsAt && item.status === 'confirmed');
  for (const { id } of own) await send(request, baseURL, `/bookings/${id}/cancel`);
  return own.length;
};

/** Falla si la página incumple la CSP, lanza un error o recibe un 5xx. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        // El navegador anota como error cualquier 4xx, también los esperados.
        const expected = message.text().startsWith('Failed to load resource');
        if (message.type() === 'error' && !expected) problems.push(message.text());
      });
      page.on('response', (response) => {
        if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`);
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export const settle = async (page: Tab): Promise<void> => {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
};
export { expect };

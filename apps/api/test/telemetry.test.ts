import { InMemorySpanExporter, startTracing } from '@aforo/telemetry';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Metrics } from '../src/telemetry/metrics.js';
import { startHarness, type Harness } from './support/harness.js';

const exporter = new InMemorySpanExporter();
let stopTracing: () => Promise<void>;
let h: Harness;
let app: Awaited<ReturnType<Harness['start']>>;

beforeAll(async () => {
  stopTracing = startTracing({
    service: 'prueba',
    exporter,
  });
  h = await startHarness();
  // Con el contador de peticiones caído: el límite general deja pasar.
  app = await h.start('redis://127.0.0.1:1');
});
afterAll(async () => {
  await h.stop();
  await stopTracing();
});

const metric = async (name: string) =>
  (await app.get(Metrics).registry.metrics())
    .split('\n')
    .filter((line) => line.startsWith(name) && !line.includes('_bucket'));

it('una reserva deja una sola traza: petición, SQL y tarea en cola, sin datos personales', async () => {
  const { id, email } = await h.addUser();
  const { token } = await h.addSession(id);
  const spaceId = await h.addSpace(await h.addVenue());
  const foreign = 'a'.repeat(32);
  const response = await h.call('POST', '/bookings', {
    token,
    body: { spaceId, attendees: 1, ...h.nextSlot() },
    headers: { traceparent: `00-${foreign}-${'b'.repeat(16)}-01` },
  });
  expect(response.statusCode).toBe(201);

  const request = await vi.waitFor(
    () => {
      const found = exporter.getFinishedSpans().find(({ name }) => name === 'POST /api/bookings');
      if (!found) throw new Error('Aún no se ha exportado');
      return found;
    },
    { timeout: 15_000, interval: 250 },
  );
  const { traceId } = request.spanContext();
  expect(traceId).not.toBe(foreign);
  expect(request.attributes).toMatchObject({
    'http.route': '/api/bookings',
    'http.response.status_code': 201,
  });
  const inTrace = exporter
    .getFinishedSpans()
    .filter((span) => span.spanContext().traceId === traceId);
  const text = JSON.stringify(inTrace.map(({ name, attributes }) => ({ name, attributes })));
  expect(text).toMatch(/insert into .+bookings/i);
  for (const secret of [email, id, token, spaceId]) expect(text).not.toContain(secret);

  const { rows } = await h.db.app.query<{ job: string }>(
    `SELECT to_jsonb(j)::text AS job FROM pgboss.job j WHERE name = 'mail.booking'`,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]?.job).toContain(traceId);
});

it('las rutas inventadas comparten una sola serie', async () => {
  for (const path of ['/a', '/b?correo=x@example.test', '/spaces/1/c']) {
    expect((await h.call('GET', path, {}, app)).statusCode).toBe(404);
  }
  expect(await metric('http_request_duration_seconds_count')).toEqual([
    'http_request_duration_seconds_count{method="GET",route="desconocida",status="404"} 3',
  ]);
  expect(await metric('aforo_problems_total')).toEqual([
    'aforo_problems_total{code="not_found"} 3',
  ]);
});

it('si el contador de peticiones no responde, queda constancia', async () => {
  await h.call('GET', '/venues', {}, app);
  const [line = ''] = await metric('aforo_rate_limiter_failures_total');
  expect(Number(line.split(' ')[1])).toBeGreaterThan(0);
});

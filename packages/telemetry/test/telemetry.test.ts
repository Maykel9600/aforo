import type { AddressInfo } from 'node:net';
import { trace } from '@opentelemetry/api';
import { afterEach, expect, it } from 'vitest';
import { Counter, createRegistry, serveMetrics, startTracing, traceFields } from '../src/index.js';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const run of cleanup.splice(0)) await run();
});

it('sirve las métricas en su ruta y nada más', async () => {
  const registry = createRegistry();
  new Counter({ name: 'prueba_total', help: 'Prueba', registers: [registry] }).inc();
  const server = serveMetrics(registry, 0);
  cleanup.push(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  const response = await fetch(`${base}/metrics`);
  expect(response.headers.get('content-type')).toContain('text/plain');
  expect(await response.text()).toMatch(/^prueba_total 1$/m);
  expect((await fetch(`${base}/`)).status).toBe(404);
});

it('sin receptor no hay trazas', async () => {
  cleanup.push(startTracing({ service: 'prueba' }));
  trace.getTracer('prueba').startActiveSpan('nada', (span) => {
    expect(span.isRecording()).toBe(false);
    expect(traceFields()).toEqual({});
  });
  await Promise.resolve();
});

it('con el receptor caído el trabajo no espera, y el cierre acaba pronto', async () => {
  const stop = startTracing({ service: 'prueba', endpoint: 'http://127.0.0.1:1' });
  const started = performance.now();
  trace.getTracer('prueba').startActiveSpan('trabajo', (span) => {
    expect(traceFields().traceId).toBe(span.spanContext().traceId);
    span.end();
  });
  expect(performance.now() - started).toBeLessThan(100);
  await stop().catch(() => undefined);
  expect(performance.now() - started).toBeLessThan(10_000);
});

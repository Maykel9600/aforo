import { createServer, type Server } from 'node:http';
import { Registry, collectDefaultMetrics } from '@prometheus-io/client';

export { Counter, Gauge, Histogram, type Registry } from '@prometheus-io/client';

/** Registro propio, no el global: cada aplicación de prueba tiene el suyo. */
export function createRegistry(): Registry {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  return registry;
}

/** Puerto aparte del servicio: solo lo alcanza Prometheus, por la red interna. */
export function serveMetrics(registry: Registry, port: number): Server {
  return createServer((request, response) => {
    if (request.url !== '/metrics') {
      response.writeHead(404).end();
      return;
    }
    registry.metrics().then(
      (body) => response.writeHead(200, { 'content-type': registry.contentType }).end(body),
      () => response.writeHead(500).end(),
    );
  }).listen(port);
}

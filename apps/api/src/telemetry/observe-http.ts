import {
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  context,
  trace,
  type Span,
} from '@opentelemetry/api';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Metrics } from './metrics.js';

/** Las sondas de Docker llegan cada pocos segundos y falsearían las latencias. */
const isProbe = (request: FastifyRequest) => request.url.startsWith('/api/health/');

/** La plantilla, no la URL: con direcciones inventadas se crearían series sin límite. */
const routeOf = (request: FastifyRequest) => request.routeOptions.url ?? 'desconocida';

/** Un span y una medida por petición. */
export function observeHttp(fastify: FastifyInstance, metrics: Metrics): void {
  const tracer = trace.getTracer('aforo-api');
  const spans = new WeakMap<FastifyRequest, Span>();

  fastify.addHook('onRequest', (request, _reply, done) => {
    if (isProbe(request)) {
      done();
      return;
    }
    const route = routeOf(request);
    const span = tracer.startSpan(
      `${request.method} ${route}`,
      {
        kind: SpanKind.SERVER,
        attributes: {
          'http.request.method': request.method,
          'http.route': route,
          'aforo.request_id': request.id,
        },
      },
      // Raíz a propósito: un "traceparent" de fuera permitiría escribir en trazas ajenas.
      ROOT_CONTEXT,
    );
    spans.set(request, span);
    done();
  });

  // Aquí ya se ha leído el cuerpo, cuyos eventos perderían el contexto activo.
  fastify.addHook('preHandler', (request, _reply, done) => {
    const span = spans.get(request);
    if (span) context.with(trace.setSpan(ROOT_CONTEXT, span), done);
    else done();
  });

  fastify.addHook('onResponse', (request, reply, done) => {
    if (!isProbe(request)) {
      const { statusCode } = reply;
      metrics.request(request.method, routeOf(request), statusCode, reply.elapsedTime / 1000);
      const span = spans.get(request);
      span?.setAttribute('http.response.status_code', statusCode);
      if (statusCode >= 500) span?.setStatus({ code: SpanStatusCode.ERROR });
      span?.end();
    }
    done();
  });
}

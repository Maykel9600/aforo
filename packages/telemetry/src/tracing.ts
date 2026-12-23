import { createRequire } from 'node:module';
import { context, isSpanContextValid, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
  TracerProvider,
  type SpanExporter,
} from '@opentelemetry/sdk-trace';

export interface TracingOptions {
  service: string;
  /** Receptor OTLP por HTTP. Sin él no se registra nada y las trazas no cuestan nada. */
  endpoint?: string | undefined;
  sampleRatio?: number;
  /** Solo para pruebas. */
  exporter?: SpanExporter;
}

/** Devuelve la función que envía lo pendiente y cierra. */
export function startTracing(options: TracingOptions): () => Promise<void> {
  const { service, endpoint, sampleRatio = 1 } = options;
  const exporter =
    options.exporter ??
    (endpoint === undefined
      ? undefined
      : new OTLPTraceExporter({ url: new URL('/v1/traces', endpoint).href, timeoutMillis: 3000 }));
  if (!exporter) return () => Promise.resolve();

  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': service }),
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(sampleRatio) }),
    // Por lotes y con cola acotada: si el receptor no responde se pierden trazas, no peticiones.
    spanProcessors: [new BatchSpanProcessor({ exporter })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);

  // Sin `enhancedDatabaseReporting`: se guarda el texto SQL, nunca los valores.
  const instrumentation = new PgInstrumentation({
    requireParentSpan: true,
    ignoreConnectSpans: false,
  });
  instrumentation.setTracerProvider(provider);
  instrumentation.enable();
  // La instrumentación actúa al cargar "pg" con require; el módulo es el mismo que con import.
  createRequire(import.meta.url)('pg');

  return () => provider.shutdown();
}

/** Para unir cada línea del log con su traza. */
export function traceFields(): { traceId?: string } {
  const current = trace.getActiveSpan()?.spanContext();
  return current && isSpanContextValid(current) ? { traceId: current.traceId } : {};
}

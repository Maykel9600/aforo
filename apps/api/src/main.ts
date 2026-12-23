import { serveMetrics, startTracing } from '@aforo/telemetry';
import { createApp } from './app.js';
import { loadConfig } from './config/config.js';
import { Metrics } from './telemetry/metrics.js';

const config = loadConfig(process.env);
const stopTracing = startTracing({
  service: 'aforo-api',
  endpoint: config.OTEL_EXPORTER_OTLP_ENDPOINT,
  sampleRatio: config.TRACE_SAMPLE_RATIO,
});
const app = await createApp(config);
const metrics = serveMetrics(app.get(Metrics).registry, config.METRICS_PORT);
app
  .getHttpAdapter()
  .getInstance()
  .addHook('onClose', async () => {
    metrics.close();
    // Perder las últimas trazas no debe impedir un cierre limpio.
    await stopTracing().catch(() => undefined);
  });
await app.listen(config.PORT, '0.0.0.0');

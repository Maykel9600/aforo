import { createServer } from 'node:http';
import nodemailer from 'nodemailer';
import pg from 'pg';
import { pino } from 'pino';
import { createRegistry, serveMetrics, startTracing, traceFields } from '@aforo/telemetry';
import { loadConfig } from './config.js';
import { MAIL_CONNECTIONS, startWorker } from './worker.js';

const config = loadConfig(process.env);
const log = pino({ level: config.LOG_LEVEL, base: { service: 'worker' }, mixin: traceFields });
const stopTracing = startTracing({
  service: 'aforo-worker',
  endpoint: config.OTEL_EXPORTER_OTLP_ENDPOINT,
  sampleRatio: config.TRACE_SAMPLE_RATIO,
});
const registry = createRegistry();
const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 4,
  connectionTimeoutMillis: 2000,
  application_name: 'aforo-worker',
});
pool.on('error', (err) => {
  log.error({ err }, 'Conexión perdida');
});

// Con una URL, nodemailer solo lee las opciones que van dentro de ella.
const smtp = new URL(config.SMTP_URL);
for (const [name, value] of Object.entries({
  pool: 'true',
  maxConnections: MAIL_CONNECTIONS,
  // Por defecto esperaría minutos: mejor fallar pronto y que la cola reintente.
  dnsTimeout: 10_000,
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 30_000,
})) {
  smtp.searchParams.set(name, String(value));
}
const transport = nodemailer.createTransport(smtp.href, { from: config.MAIL_FROM });

const boss = await startWorker({
  connectionString: config.DATABASE_URL,
  pool,
  log,
  registry,
  publicOrigin: config.PUBLIC_ORIGIN,
  sendMail: (message) => transport.sendMail(message),
});
const health = createServer((_request, response) => {
  pool.query('SELECT 1').then(
    () => response.writeHead(200).end(),
    () => response.writeHead(503).end(),
  );
}).listen(config.HEALTH_PORT, '127.0.0.1');
const metrics = serveMetrics(registry, config.METRICS_PORT);
log.info('Worker en marcha');

const shutdown = async () => {
  health.close();
  metrics.close();
  await boss.stop({ graceful: true, timeout: 8000 });
  transport.close();
  await pool.end();
  await stopTracing().catch(() => undefined);
};
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    shutdown().catch((err: unknown) => {
      log.error({ err }, 'Cierre con errores');
      process.exitCode = 1;
    });
  });
}

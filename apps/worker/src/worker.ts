import { BookingEngine } from '@aforo/booking';
import {
  QUEUES,
  QUEUE_SCHEMA,
  bookingMailOptions,
  createDatabase,
  type AccountMailJob,
  type BookingMailJob,
} from '@aforo/db';
import { Gauge, Histogram, type Registry } from '@aforo/telemetry';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { PgBoss, fromDrizzle, type Job } from 'pg-boss';
import type { Logger } from 'pino';
import { createAccountMailer, type SendMail } from './account-mail.js';
import { createBookingMailer } from './booking-mail.js';
import { purgeExpired } from './purge.js';

export interface WorkerOptions {
  connectionString: string;
  pool: pg.Pool;
  log: Logger;
  registry: Registry;
  publicOrigin: string;
  sendMail: SendMail;
}

/**
 * Mientras haya correo no se hace pausa entre tareas: con el valor inicial saldría uno cada
 * dos segundos. De uno en uno, para que un fallo no repita los que ya se enviaron.
 */
export const MAIL_CONNECTIONS = 4;
const MAIL_DELIVERY = {
  localConcurrency: MAIL_CONNECTIONS,
  batchSize: 1,
  burstWhenBatchFull: true,
  pollingIntervalSeconds: 1,
};

/** Mide cada tarea y publica cuántas esperan o han agotado sus reintentos. */
function observeJobs(boss: PgBoss, registry: Registry) {
  const duration = new Histogram({
    name: 'aforo_job_duration_seconds',
    help: 'Duración de las tareas, por cola y resultado',
    labelNames: ['queue', 'outcome'],
    buckets: [0.01, 0.05, 0.1, 0.5, 1, 5, 15, 60],
    registers: [registry],
  });
  // pg-boss recuenta cada minuto. Sin base de datos se omite, en vez de dar un dato viejo.
  const queues = () => boss.getQueues(Object.values(QUEUES)).catch(() => []);
  new Gauge({
    name: 'aforo_queue_jobs',
    help: 'Tareas listas para procesar y tareas que agotaron sus reintentos',
    labelNames: ['queue', 'state'],
    registers: [registry],
    async collect() {
      const current = await queues();
      this.reset();
      for (const { name, readyCount, failedCount } of current) {
        this.set({ queue: name, state: 'ready' }, readyCount);
        this.set({ queue: name, state: 'failed' }, failedCount);
      }
    },
  });
  new Gauge({
    name: 'aforo_queue_oldest_job_seconds',
    help: 'Tiempo que lleva esperando la tarea más antigua',
    labelNames: ['queue'],
    registers: [registry],
    async collect() {
      const current = await queues();
      this.reset();
      for (const queue of current) this.set({ queue: queue.name }, queue.readyOldestSeconds ?? 0);
    },
  });
  return <T>(queue: string, handle: (jobs: Job<T>[]) => Promise<void>) =>
    async (jobs: Job<T>[]): Promise<void> => {
      const stop = duration.startTimer({ queue });
      try {
        await handle(jobs);
        stop({ outcome: 'ok' });
      } catch (error) {
        stop({ outcome: 'error' });
        throw error;
      }
    };
}

export async function startWorker(options: WorkerOptions) {
  const { connectionString, pool, log } = options;
  // El esquema lo crea la migración: este rol no tiene permisos de DDL.
  const boss = new PgBoss({
    connectionString,
    schema: QUEUE_SCHEMA,
    migrate: false,
    createSchema: false,
    application_name: 'aforo-worker',
    openTelemetry: { propagateContext: true },
  });
  boss.on('error', (err) => {
    log.error({ err }, 'Error de la cola');
  });
  await boss.start();
  const timed = observeJobs(boss, options.registry);
  await boss.work(
    QUEUES.purgeExpired,
    timed(QUEUES.purgeExpired, async () => {
      log.info(await purgeExpired(pool), 'Purga completada');
    }),
  );
  const mailAccount = createAccountMailer(pool, options.publicOrigin, options.sendMail);
  await boss.work<AccountMailJob>(
    QUEUES.accountMail,
    MAIL_DELIVERY,
    // Un fallo lanza y pg-boss reintenta con espera creciente.
    timed(QUEUES.accountMail, async (jobs) => {
      for (const job of jobs) await mailAccount(job.data);
    }),
  );
  const db = createDatabase(pool);
  const mailBooking = createBookingMailer(db, options.publicOrigin, options.sendMail);
  await boss.work<BookingMailJob>(
    QUEUES.bookingMail,
    MAIL_DELIVERY,
    timed(QUEUES.bookingMail, async (jobs) => {
      for (const job of jobs) await mailBooking(job.data);
    }),
  );
  const engine = new BookingEngine({
    db,
    now: () => new Date(),
    notify: async (tx, job) => {
      await boss.send(QUEUES.bookingMail, job, {
        ...bookingMailOptions(job),
        db: fromDrizzle(tx, sql),
      });
    },
  });
  await boss.work(
    QUEUES.settleOffers,
    timed(QUEUES.settleOffers, async () => {
      const result = await engine.settleExpiredOffers();
      if (result.settled > 0) log.info(result, 'Ofertas vencidas cerradas');
    }),
  );
  await boss.schedule(QUEUES.purgeExpired, '17 * * * *');
  await boss.schedule(QUEUES.settleOffers, '* * * * *');
  return boss;
}

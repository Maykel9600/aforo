import {
  QUEUES,
  QUEUE_SCHEMA,
  bookingMailOptions,
  type AccountMailJob,
  type BookingMailJob,
  type Transaction,
} from '@aforo/db';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { PgBoss, fromDrizzle } from 'pg-boss';
import type { Config } from '../config/config.js';
import { CONFIG } from '../tokens.js';

const DAY_SECONDS = 86_400;

/** Encola dentro de la transacción de quien llama: sin commit, no hay tarea. */
@Injectable()
export class JobQueue {
  #boss: Promise<PgBoss> | undefined;

  /**
   * Conexión propia. La cola se consulta a sí misma mientras quien llama retiene otra
   * conexión en su transacción: con un pool compartido, una avalancha lo agotaría y
   * todos esperarían a todos.
   */
  readonly #pool: pg.Pool;

  constructor(@Inject(CONFIG) config: Config) {
    this.#pool = new pg.Pool({
      connectionString: config.DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 5000,
      statement_timeout: 5000,
      application_name: 'aforo-api-queue',
    });
    // Una conexión inactiva que se cae se repone sola en el siguiente uso.
    this.#pool.on('error', () => undefined);
  }

  async sendAccountMail(tx: Transaction, job: AccountMailJob): Promise<void> {
    const boss = await this.#connect();
    await boss.send(QUEUES.accountMail, job, {
      db: fromDrizzle(tx, sql),
      // La tarea contiene un correo: no se conserva más de lo necesario.
      deleteAfterSeconds: DAY_SECONDS,
    });
  }

  async sendBookingMail(tx: Transaction, job: BookingMailJob): Promise<void> {
    const boss = await this.#connect();
    await boss.send(QUEUES.bookingMail, job, {
      ...bookingMailOptions(job),
      db: fromDrizzle(tx, sql),
    });
  }

  async stop(): Promise<void> {
    const boss = await this.#boss?.catch(() => undefined);
    await boss?.stop({ graceful: false });
    await this.#pool.end();
  }

  /** Se conecta al primer uso, para que la API arranque aunque la BD esté caída. */
  #connect(): Promise<PgBoss> {
    this.#boss ??= this.#start().catch((error: unknown) => {
      this.#boss = undefined;
      throw error;
    });
    return this.#boss;
  }

  async #start(): Promise<PgBoss> {
    const boss = new PgBoss({
      db: { executeSql: (text, values) => this.#pool.query(text, values) },
      schema: QUEUE_SCHEMA,
      migrate: false,
      createSchema: false,
      supervise: false,
      schedule: false,
      // La tarea guarda la traza de quien la encola y el worker la continúa.
      openTelemetry: { propagateContext: true },
    });
    await boss.start();
    return boss;
  }
}

import {
  Global,
  Inject,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import { createDatabase } from '@aforo/db';
import pg from 'pg';
import type { Config } from './config/config.js';
import { JobQueue } from './jobs/job-queue.js';
import { CACHE, CONFIG, DATABASE, DATABASE_POOL } from './tokens.js';

@Global()
@Module({})
export class InfrastructureModule implements OnApplicationShutdown {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(CACHE) private readonly cache: Redis,
    @Inject(JobQueue) private readonly jobs: JobQueue,
  ) {}

  static register(config: Config, onError: (source: string, error: Error) => void): DynamicModule {
    return {
      module: InfrastructureModule,
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: DATABASE, inject: [DATABASE_POOL], useFactory: createDatabase },
        JobQueue,
        {
          provide: DATABASE_POOL,
          useFactory: () => {
            const pool = new pg.Pool({
              connectionString: config.DATABASE_URL,
              // Siempre abiertas: abrir una cuesta unos 10 ms y depende del DNS.
              min: 2,
              max: 10,
              connectionTimeoutMillis: 2000,
              statement_timeout: 10_000,
              application_name: 'aforo-api',
            });
            // Sin este manejador, una conexión inactiva que se cae termina el proceso.
            pool.on('error', (error) => {
              onError('database', error);
            });
            return pool;
          },
        },
        {
          provide: CACHE,
          useFactory: () => {
            const cache = new Redis(config.CACHE_URL, {
              maxRetriesPerRequest: 1,
              // Más que lo que tarda en fallar el DNS (hasta 10 s) si el contenedor no existe.
              // Con menos, cada reintento dejaría una búsqueda pendiente; con cuatro se
              // agotan los hilos de Node y tampoco se puede conectar con PostgreSQL.
              connectTimeout: 12_000,
              commandTimeout: 1000,
              enableOfflineQueue: false,
            });
            cache.on('error', (error: Error) => {
              onError('cache', error);
            });
            return cache;
          },
        },
      ],
      exports: [CONFIG, DATABASE, DATABASE_POOL, CACHE, JobQueue],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    this.cache.disconnect();
    await this.jobs.stop();
    await this.pool.end();
  }
}

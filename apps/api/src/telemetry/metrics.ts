import type { ProblemCode } from '@aforo/contracts';
import { Counter, Gauge, Histogram, createRegistry } from '@aforo/telemetry';
import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { DATABASE_POOL } from '../tokens.js';

@Injectable()
export class Metrics {
  readonly registry = createRegistry();

  readonly #requests = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duración de las peticiones, por ruta declarada y estado',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [this.registry],
  });
  readonly #problems = new Counter({
    name: 'aforo_problems_total',
    help: 'Respuestas de error por código: slot_taken, rate_limited, internal_error...',
    labelNames: ['code'],
    registers: [this.registry],
  });
  readonly #limiterFailures = new Counter({
    name: 'aforo_rate_limiter_failures_total',
    help: 'Veces que no se pudo consultar el contador de peticiones',
    registers: [this.registry],
  });

  constructor(@Inject(DATABASE_POOL) pool: pg.Pool) {
    new Gauge({
      name: 'aforo_db_pool_connections',
      help: 'Conexiones a la base de datos y peticiones que esperan una',
      labelNames: ['state'],
      registers: [this.registry],
      collect() {
        this.set({ state: 'busy' }, pool.totalCount - pool.idleCount);
        this.set({ state: 'idle' }, pool.idleCount);
        this.set({ state: 'waiting' }, pool.waitingCount);
      },
    });
  }

  request(method: string, route: string, status: number, seconds: number): void {
    this.#requests.observe({ method, route, status }, seconds);
  }
  problem(code: ProblemCode): void {
    this.#problems.inc({ code });
  }
  limiterFailure(): void {
    this.#limiterFailures.inc();
  }
}

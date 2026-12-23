import type { Readiness } from '@aforo/contracts';
import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import { Public } from '../access/http/guards.js';
import { CACHE, DATABASE_POOL } from '../tokens.js';

const CHECK_TIMEOUT_MS = 2500;

async function check(probe: () => Promise<unknown>): Promise<'up' | 'down'> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<'down'>((resolve) => {
    timer = setTimeout(() => {
      resolve('down');
    }, CHECK_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      probe().then(
        () => 'up' as const,
        () => 'down' as const,
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

@Public()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pick<pg.Pool, 'query'>,
    @Inject(CACHE) private readonly cache: Pick<Redis, 'ping'>,
  ) {}

  /** El proceso responde. No consulta dependencias: reiniciarlo no las arreglaría. */
  @Get('live')
  live() {
    return { status: 'live' };
  }

  @Get('ready')
  async ready(@Res({ passthrough: true }) reply: FastifyReply): Promise<Readiness> {
    const [database, cache] = await Promise.all([
      check(() => this.pool.query('SELECT 1')),
      check(() => this.cache.ping()),
    ]);
    const ready = database === 'up' && cache === 'up';
    if (!ready) void reply.status(503);
    return { status: ready ? 'ready' : 'unavailable', dependencies: { database, cache } };
  }
}

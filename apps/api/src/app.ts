import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { BookingEngine } from '@aforo/booking';
import type { Database } from '@aforo/db';
import { traceFields } from '@aforo/telemetry';
import { OriginGuard, RequestLimitGuard, SessionGuard } from './access/http/guards.js';
import { Bookings } from './bookings/application/bookings.js';
import { BookingsController } from './bookings/http/bookings.controller.js';
import { EventsController } from './bookings/http/events.controller.js';
import { WaitlistController } from './bookings/http/waitlist.controller.js';
import type { Config } from './config/config.js';
import { HealthController } from './health/health.controller.js';
import { ProblemFilter } from './http/problem.filter.js';
import { Accounts } from './identity/application/accounts.js';
import { Sessions } from './identity/application/sessions.js';
import { AuthController } from './identity/http/auth.controller.js';
import { MeController } from './identity/http/me.controller.js';
import { InfrastructureModule } from './infrastructure.module.js';
import { JobQueue } from './jobs/job-queue.js';
import { RateLimiter } from './rate-limit/rate-limiter.js';
import { Spaces } from './spaces/application/spaces.js';
import { SpacesController } from './spaces/http/spaces.controller.js';
import { Metrics } from './telemetry/metrics.js';
import { observeHttp } from './telemetry/observe-http.js';
import { DATABASE } from './tokens.js';
import { Users } from './users/application/users.js';
import { UsersController } from './users/http/users.controller.js';
import { Venues } from './venues/application/venues.js';
import { VenuesController } from './venues/http/venues.controller.js';

@Module({
  controllers: [
    HealthController,
    AuthController,
    MeController,
    UsersController,
    VenuesController,
    SpacesController,
    EventsController,
    BookingsController,
    WaitlistController,
  ],
  providers: [
    Accounts,
    Bookings,
    {
      provide: BookingEngine,
      inject: [DATABASE, JobQueue],
      useFactory: (db: Database, jobs: JobQueue) =>
        new BookingEngine({
          db,
          notify: (tx, job) => jobs.sendBookingMail(tx, job),
          now: () => new Date(),
        }),
    },
    Metrics,
    RateLimiter,
    Sessions,
    Spaces,
    Users,
    Venues,
    { provide: APP_FILTER, useClass: ProblemFilter },
    // Se ejecutan en este orden: primero lo barato.
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useClass: RequestLimitGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
})
class AppModule {
  static register(...args: Parameters<typeof InfrastructureModule.register>): DynamicModule {
    return { module: AppModule, imports: [InfrastructureModule.register(...args)] };
  }
}

export async function createApp(config: Config): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    // Solo Caddy llega a la API, por la red interna: se confía en un único salto.
    trustProxy: (_address, hop) => hop === 0,
    bodyLimit: 64 * 1024,
    genReqId: () => randomUUID(),
    logger: {
      level: config.LOG_LEVEL,
      mixin: traceFields,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      serializers: {
        // La ruta va sin query string, que podría llevar datos personales.
        req: (req: { method: string; url: string }) => ({
          method: req.method,
          path: req.url.split('?', 1)[0],
        }),
      },
    },
  });
  const logger = adapter.getInstance().log;
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(config, (source, error) => {
      logger.error({ source, err: error }, 'Error de infraestructura');
    }),
    adapter,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest declara sus opciones como clase, pero espera un literal
    { logger: ['error', 'warn'], abortOnError: false, bodyParser: false },
  );
  // Solo JSON: un formulario de otra web no puede enviar este tipo sin permiso de CORS.
  const fastify = adapter.getInstance();
  observeHttp(fastify, app.get(Metrics));
  fastify.removeContentTypeParser('text/plain');
  fastify.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) void reply.header('cache-control', 'no-store');
    done(null, payload);
  });
  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  return app;
}

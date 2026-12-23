import {
  Inject,
  Injectable,
  SetMetadata,
  createParamDecorator,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import type { RequestContext } from '@aforo/db';
import type { Config } from '../../config/config.js';
import { AppError } from '../../http/problem.js';
import { Sessions, type Authentication, type Client } from '../../identity/application/sessions.js';
import { readSessionToken } from '../../identity/http/cookie.js';
import { clientKey } from '../../rate-limit/client-key.js';
import { RateLimiter } from '../../rate-limit/rate-limiter.js';
import { CONFIG } from '../../tokens.js';

declare module 'fastify' {
  interface FastifyRequest {
    authentication?: Authentication;
  }
}

const PUBLIC = 'aforo:public';
/** Sin este decorador, toda ruta exige sesión. */
export const Public = () => SetMetadata(PUBLIC, true);

const requestOf = (context: ExecutionContext) =>
  context.switchToHttp().getRequest<FastifyRequest>();

export const CurrentAuth = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { authentication } = requestOf(context);
  if (!authentication) throw new AppError('unauthenticated');
  return authentication;
});

export const CurrentClient = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Client => {
    const request = requestOf(context);
    return { ip: request.ip, userAgent: request.headers['user-agent'] ?? null };
  },
);

export const CurrentContext = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestContext => ({
    requestId: requestOf(context).id,
  }),
);

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Obligatoria al reservar: sin ella, un reintento por mala conexión reservaría dos veces. */
export const IdempotencyKey = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const key = requestOf(context).headers['idempotency-key'];
    if (typeof key === 'string' && UUID.test(key)) return key.toLowerCase();
    throw new AppError('validation_failed', {
      errors: [{ path: 'Idempotency-Key', message: 'Envía un UUID distinto por cada operación' }],
    });
  },
);

@Injectable()
export class RequestLimitGuard implements CanActivate {
  constructor(@Inject(RateLimiter) private readonly limiter: RateLimiter) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await this.limiter.hit('request', clientKey(requestOf(context).ip));
    return true;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** CSRF: los navegadores envían `Origin` en toda escritura; se exige que sea el nuestro. */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  canActivate(context: ExecutionContext): boolean {
    const { method, headers } = requestOf(context);
    if (!SAFE_METHODS.has(method) && headers.origin !== this.config.PUBLIC_ORIGIN) {
      throw new AppError('origin_not_allowed');
    }
    return true;
  }
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const request = requestOf(context);
    const token = readSessionToken(request);
    const authentication = token ? await this.sessions.authenticate(token) : null;
    if (!authentication) throw new AppError('unauthenticated');
    request.authentication = authentication;
    return true;
  }
}

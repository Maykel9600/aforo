import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { AppError } from '../http/problem.js';
import { Metrics } from '../telemetry/metrics.js';
import { CACHE } from '../tokens.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

interface Limit {
  max: number;
  windowSeconds: number;
  /** Qué hacer si no hay contador: rechazar (acceso a cuentas) o dejar pasar (resto). */
  onFailure: 'reject' | 'allow';
}

export const LIMITS = {
  request: { max: 300, windowSeconds: MINUTE, onFailure: 'allow' },
  loginIp: { max: 30, windowSeconds: 15 * MINUTE, onFailure: 'reject' },
  /** Límite estricto: solo afecta a quien prueba esa cuenta desde esa IP. */
  loginAccountIp: { max: 5, windowSeconds: 15 * MINUTE, onFailure: 'reject' },
  /** Más holgado, para que un tercero no bloquee fácilmente la cuenta de otro. */
  loginAccount: { max: 50, windowSeconds: HOUR, onFailure: 'reject' },
  mailIp: { max: 10, windowSeconds: HOUR, onFailure: 'reject' },
  mailAccount: { max: 3, windowSeconds: HOUR, onFailure: 'reject' },
  setPasswordIp: { max: 10, windowSeconds: 15 * MINUTE, onFailure: 'reject' },
  changePassword: { max: 5, windowSeconds: 15 * MINUTE, onFailure: 'reject' },
  /** Por cuenta. Si falla el contador se deja pasar: el máximo de reservas lo garantiza la BD. */
  bookingUser: { max: 30, windowSeconds: MINUTE, onFailure: 'allow' },
} as const satisfies Record<string, Limit>;
export type LimitName = keyof typeof LIMITS;

// Incrementar y fijar la caducidad en un solo paso: si el proceso cayera entre
// ambos, el contador quedaría sin caducidad y bloquearía al cliente para siempre.
const HIT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}`;

/** Las claves van con hash: Valkey no almacena correos ni direcciones IP. */
const keyFor = (name: LimitName, subject: string) =>
  `rl:${name}:${createHash('sha256').update(subject).digest('base64url')}`;

@Injectable()
export class RateLimiter {
  constructor(
    @Inject(CACHE) private readonly cache: Redis,
    @Inject(Metrics) private readonly metrics: Metrics,
  ) {}

  /** Cuenta un intento y lanza `rate_limited` si supera el máximo. */
  async hit(name: LimitName, subject: string): Promise<void> {
    const limit = LIMITS[name];
    let count: number;
    let ttl: number;
    try {
      [count, ttl] = (await this.cache.eval(
        HIT,
        1,
        keyFor(name, subject),
        limit.windowSeconds,
      )) as [number, number];
    } catch {
      this.metrics.limiterFailure();
      if (limit.onFailure === 'allow') return;
      throw new AppError('unavailable', { retryAfterSeconds: 10 });
    }
    if (count > limit.max) {
      throw new AppError('rate_limited', { retryAfterSeconds: Math.max(1, ttl) });
    }
  }

  async reset(name: LimitName, subject: string): Promise<void> {
    // Si falla, el contador caduca solo.
    await this.cache.del(keyFor(name, subject)).catch(() => undefined);
  }
}

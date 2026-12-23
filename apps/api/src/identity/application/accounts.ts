import type {
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  RequestPasswordLinkInput,
  SetPasswordInput,
} from '@aforo/contracts';
import {
  generateToken,
  hashPassword,
  hashToken,
  schema,
  verifyPassword,
  type Database,
  type Transaction,
} from '@aforo/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Actor } from '../../access/domain/policies.js';
import { recordAudit, type RequestContext } from '@aforo/db';
import { AppError } from '../../http/problem.js';
import { JobQueue } from '../../jobs/job-queue.js';
import { clientKey } from '../../rate-limit/client-key.js';
import { RateLimiter } from '../../rate-limit/rate-limiter.js';
import { DATABASE } from '../../tokens.js';
import { findPasswordProblem } from '../domain/password-policy.js';
import { takeAtLeast } from './take-at-least.js';
import { Sessions, type Client } from './sessions.js';

const { passwordTokens, users } = schema;

/** Por encima de lo que tarda el caso más lento, para que todos parezcan iguales. */
const UNIFORM_MS = 250;

const PASSWORD_PROBLEMS = {
  contains_email: 'No puede contener tu correo',
  too_repetitive: 'Usa más caracteres distintos',
};

@Injectable()
export class Accounts {
  /** Hash que nunca coincide: iguala el tiempo de respuesta si la cuenta no existe. */
  readonly #decoyHash = hashPassword(generateToken());

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(JobQueue) private readonly jobs: JobQueue,
  ) {}

  /** Responde igual exista o no la cuenta; el correo explica cada caso. */
  async register(input: RegisterInput, client: Client, context: RequestContext): Promise<void> {
    await this.#limitMail(input.email, client);
    await takeAtLeast(UNIFORM_MS, () => this.#register(input, context));
  }

  async #register(input: RegisterInput, context: RequestContext): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values(input)
        .onConflictDoNothing()
        .returning({ id: users.id });
      if (created) {
        await recordAudit(tx, context, {
          actorId: created.id,
          action: 'user.registered',
          entity: 'user',
          entityId: created.id,
        });
      }
      await this.jobs.sendAccountMail(tx, { email: input.email, reason: 'register' });
    });
  }

  async requestPasswordLink({ email }: RequestPasswordLinkInput, client: Client): Promise<void> {
    await this.#limitMail(email, client);
    await takeAtLeast(UNIFORM_MS, () =>
      this.db.transaction((tx) =>
        this.jobs.sendAccountMail(tx, { email, reason: 'password-link' }),
      ),
    );
  }

  /** Consume un enlace de un solo uso. Cierra todas las sesiones anteriores. */
  async setPassword(
    { token, password }: SetPasswordInput,
    client: Client,
    context: RequestContext,
  ): Promise<void> {
    await this.limiter.hit('setPasswordIp', clientKey(client.ip));
    const usable = and(
      eq(passwordTokens.tokenHash, hashToken(token)),
      isNull(passwordTokens.usedAt),
      gt(passwordTokens.expiresAt, sql`now()`),
    );
    await this.db.transaction(async (tx) => {
      const [found] = await tx
        .select({ userId: passwordTokens.userId })
        .from(passwordTokens)
        .where(usable);
      if (!found) throw new AppError('invalid_token');
      // Primero el usuario y después sus enlaces: dos enlaces a la vez no se interbloquean.
      const [user] = await tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(and(eq(users.id, found.userId), isNull(users.deletedAt)))
        .for('update');
      const consumed = await tx
        .update(passwordTokens)
        .set({ usedAt: sql`now()` })
        .where(usable)
        .returning({ id: passwordTokens.id });
      if (!user || consumed.length === 0) throw new AppError('invalid_token');

      // Si la contraseña no vale, la transacción se deshace y el enlace sigue sirviendo.
      await this.#storePassword(tx, user, password, 'password');
      await recordAudit(tx, context, {
        actorId: user.id,
        action: 'user.password_set',
        entity: 'user',
        entityId: user.id,
      });
    });
  }

  async login(
    { email, password }: LoginInput,
    client: Client,
    presentedToken: string | null,
    context: RequestContext,
  ): Promise<string> {
    const ip = clientKey(client.ip);
    const accountIp = `${email}|${ip}`;
    await this.limiter.hit('loginIp', ip);
    await this.limiter.hit('loginAccountIp', accountIp);
    await this.limiter.hit('loginAccount', email);
    const user = await takeAtLeast(UNIFORM_MS, () =>
      this.#checkCredentials(email, password, context),
    );

    const token = await this.db.transaction(async (tx) => {
      // La contraseña pudo cambiar mientras se verificaba: esa sesión no debe nacer.
      const [current] = await tx
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(and(eq(users.id, user.id), isNull(users.deletedAt)))
        .for('share');
      if (current?.passwordHash !== user.passwordHash) throw new AppError('invalid_credentials');
      if (presentedToken) await this.sessions.revokeToken(tx, presentedToken);
      await recordAudit(tx, context, {
        actorId: user.id,
        action: 'user.login',
        entity: 'user',
        entityId: user.id,
      });
      return this.sessions.create(tx, user.id, client);
    });
    await this.limiter.reset('loginAccountIp', accountIp);
    return token;
  }

  async #checkCredentials(
    email: string,
    password: string,
    context: RequestContext,
  ): Promise<{ id: string; passwordHash: string }> {
    const [user] = await this.db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(sql`lower(${users.email})`, email), isNull(users.deletedAt)));
    const passwordHash = user?.passwordHash ?? null;
    const matches = await verifyPassword(passwordHash ?? (await this.#decoyHash), password);

    if (!user || passwordHash === null || !matches) {
      if (user) {
        await this.db.transaction((tx) =>
          recordAudit(tx, context, {
            actorId: null,
            action: 'user.login_failed',
            entity: 'user',
            entityId: user.id,
          }),
        );
      }
      throw new AppError('invalid_credentials');
    }

    return { id: user.id, passwordHash };
  }

  async logout(token: string): Promise<void> {
    await this.sessions.revokeToken(this.db, token);
  }

  /** Cierra todas las sesiones, también la actual, y devuelve una nueva. */
  async changePassword(
    actor: Actor,
    { currentPassword, newPassword }: ChangePasswordInput,
    client: Client,
    context: RequestContext,
  ): Promise<string> {
    await this.limiter.hit('changePassword', actor.userId);
    return this.db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
        .from(users)
        .where(and(eq(users.id, actor.userId), isNull(users.deletedAt)))
        .for('update');
      if (!user?.passwordHash) throw new AppError('unauthenticated');
      if (!(await verifyPassword(user.passwordHash, currentPassword))) {
        throw new AppError('validation_failed', {
          errors: [{ path: 'currentPassword', message: 'No es correcta' }],
        });
      }
      await this.#storePassword(tx, user, newPassword, 'newPassword');
      await recordAudit(tx, context, {
        actorId: user.id,
        action: 'user.password_changed',
        entity: 'user',
        entityId: user.id,
      });
      return this.sessions.create(tx, user.id, client);
    });
  }

  /** Guarda la contraseña e invalida todo lo que dependía de la anterior. */
  async #storePassword(
    tx: Transaction,
    user: { id: string; email: string },
    password: string,
    field: string,
  ): Promise<void> {
    const problem = findPasswordProblem(password, user.email);
    if (problem) {
      throw new AppError('weak_password', {
        errors: [{ path: field, message: PASSWORD_PROBLEMS[problem] }],
      });
    }
    await tx
      .update(users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(users.id, user.id));
    await tx
      .update(passwordTokens)
      .set({ usedAt: sql`now()` })
      .where(and(eq(passwordTokens.userId, user.id), isNull(passwordTokens.usedAt)));
    await this.sessions.revokeAll(tx, user.id);
  }

  async #limitMail(email: string, client: Client): Promise<void> {
    await this.limiter.hit('mailIp', clientKey(client.ip));
    await this.limiter.hit('mailAccount', email);
  }
}

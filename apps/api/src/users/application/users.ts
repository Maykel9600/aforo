import type { IdPageQuery, Page, Role, UserView } from '@aforo/contracts';
import { schema, type Database } from '@aforo/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import { can, type Actor } from '../../access/domain/policies.js';
import { recordAudit, type RequestContext } from '@aforo/db';
import { toPage } from '../../http/page.js';
import { AppError } from '../../http/problem.js';
import { Sessions } from '../../identity/application/sessions.js';
import { DATABASE } from '../../tokens.js';

const { users } = schema;

@Injectable()
export class Users {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  async list(actor: Actor, { cursor, limit }: IdPageQuery): Promise<Page<UserView>> {
    if (!can(actor, 'users.read')) throw new AppError('forbidden');
    const rows = await this.db
      .select()
      .from(users)
      .where(and(isNull(users.deletedAt), cursor ? gt(users.id, cursor) : undefined))
      .orderBy(asc(users.id))
      .limit(limit + 1);
    return toPage(rows, limit, (row) => ({
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      role: row.role,
      active: row.passwordHash !== null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async changeRole(
    actor: Actor,
    userId: string,
    role: Role,
    context: RequestContext,
  ): Promise<void> {
    if (!can(actor, 'users.role.change')) throw new AppError('forbidden');
    // Nadie cambia su propio rol: así siempre queda al menos un administrador.
    if (userId === actor.userId) throw new AppError('conflict');
    await this.db.transaction(async (tx) => {
      // Se bloquean todos los administradores, siempre en el mismo orden. Si dos se
      // degradan mutuamente, el segundo descubre aquí que ya no lo es.
      const admins = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'admin'), isNull(users.deletedAt)))
        .orderBy(asc(users.id))
        .for('update');
      if (!admins.some((admin) => admin.id === actor.userId)) throw new AppError('forbidden');

      const [target] = await tx
        .select({ role: users.role })
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .for('update');
      if (!target) throw new AppError('not_found');
      if (target.role === role) return;
      await tx.update(users).set({ role }).where(eq(users.id, userId));
      await this.sessions.revokeAll(tx, userId);
      await recordAudit(tx, context, {
        actorId: actor.userId,
        action: 'user.role_changed',
        entity: 'user',
        entityId: userId,
        metadata: { from: target.role, to: role },
      });
    });
  }
}

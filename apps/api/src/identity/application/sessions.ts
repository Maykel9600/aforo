import type { Me, SessionView } from '@aforo/contracts';
import { generateToken, hashToken, schema, type Database, type Transaction } from '@aforo/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Actor } from '../../access/domain/policies.js';
import { AppError } from '../../http/problem.js';
import { DATABASE } from '../../tokens.js';
import { SESSION_ABSOLUTE_MS, isSessionValid, shouldTouch } from '../domain/session-policy.js';

const { authSessions, users, venueMemberships } = schema;

export interface Client {
  ip: string;
  userAgent: string | null;
}
export interface Authentication {
  actor: Actor;
  sessionId: string;
  me: Me;
}

@Injectable()
export class Sessions {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(tx: Transaction, userId: string, client: Client): Promise<string> {
    const token = generateToken();
    await tx.insert(authSessions).values({
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + SESSION_ABSOLUTE_MS),
      userAgent: client.userAgent?.slice(0, 300) ?? null,
      ip: client.ip,
    });
    return token;
  }

  /** Rol y sedes se leen en cada petición: quitar un permiso tiene efecto inmediato. */
  async authenticate(token: string): Promise<Authentication | null> {
    const [row] = await this.db
      .select({
        sessionId: authSessions.id,
        expiresAt: authSessions.expiresAt,
        lastSeenAt: authSessions.lastSeenAt,
        revokedAt: authSessions.revokedAt,
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        managedVenueIds: sql<string[]>`ARRAY(
          SELECT ${venueMemberships.venueId}::text FROM ${venueMemberships}
          WHERE ${venueMemberships.userId} = ${users.id} ORDER BY 1)`,
      })
      .from(authSessions)
      .innerJoin(users, and(eq(users.id, authSessions.userId), isNull(users.deletedAt)))
      .where(eq(authSessions.tokenHash, hashToken(token)));
    const now = new Date();
    if (!row || !isSessionValid(row, now)) return null;
    if (shouldTouch(row, now)) {
      await this.db
        .update(authSessions)
        .set({ lastSeenAt: now })
        .where(eq(authSessions.id, row.sessionId));
    }
    const { id, email, displayName, role, managedVenueIds } = row;
    return {
      sessionId: row.sessionId,
      actor: { userId: id, role, managedVenueIds },
      me: { id, email, displayName, role, managedVenueIds },
    };
  }

  async list({ actor, sessionId }: Authentication): Promise<SessionView[]> {
    const now = new Date();
    const rows = await this.db
      .select()
      .from(authSessions)
      .where(and(eq(authSessions.userId, actor.userId), isNull(authSessions.revokedAt)))
      .orderBy(desc(authSessions.lastSeenAt));
    return rows
      .filter((row) => isSessionValid(row, now))
      .map((row) => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        userAgent: row.userAgent,
        current: row.id === sessionId,
      }));
  }

  /** La sesión de otra persona responde igual que una inexistente. */
  async revokeOwn(actor: Actor, sessionId: string): Promise<void> {
    const revoked = await this.db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(authSessions.id, sessionId),
          eq(authSessions.userId, actor.userId),
          isNull(authSessions.revokedAt),
        ),
      )
      .returning({ id: authSessions.id });
    if (revoked.length === 0) throw new AppError('not_found');
  }

  async revokeOthers({ actor, sessionId }: Authentication): Promise<void> {
    await this.db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(authSessions.userId, actor.userId),
          ne(authSessions.id, sessionId),
          isNull(authSessions.revokedAt),
        ),
      );
  }

  async revokeAll(tx: Transaction, userId: string): Promise<void> {
    await tx
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
  }

  async revokeToken(tx: Transaction | Database, token: string): Promise<void> {
    await tx
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(authSessions.tokenHash, hashToken(token)), isNull(authSessions.revokedAt)));
  }
}

import type {
  AuditEntryView,
  ManagerView,
  Page,
  SequencePageQuery,
  UpdateVenueInput,
  VenueView,
} from '@aforo/contracts';
import { schema, type Database, type Transaction } from '@aforo/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull, lt } from 'drizzle-orm';
import { can, type Actor } from '../../access/domain/policies.js';
import { recordAudit, type RequestContext } from '@aforo/db';
import { toPage } from '../../http/page.js';
import { AppError } from '../../http/problem.js';
import { DATABASE } from '../../tokens.js';

const { auditLog, users, venueMemberships, venues } = schema;

const VENUE_COLUMNS = {
  id: venues.id,
  slug: venues.slug,
  name: venues.name,
  city: venues.city,
  address: venues.address,
  timezone: venues.timezone,
};

@Injectable()
export class Venues {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  list(): Promise<VenueView[]> {
    return this.db
      .select(VENUE_COLUMNS)
      .from(venues)
      .where(isNull(venues.deletedAt))
      .orderBy(asc(venues.name));
  }

  async get(id: string, db: Database | Transaction = this.db): Promise<VenueView> {
    const [venue] = await db
      .select(VENUE_COLUMNS)
      .from(venues)
      .where(and(eq(venues.id, id), isNull(venues.deletedAt)));
    if (!venue) throw new AppError('not_found');
    return venue;
  }

  async update(
    actor: Actor,
    id: string,
    input: UpdateVenueInput,
    context: RequestContext,
  ): Promise<VenueView> {
    if (!can(actor, 'venue.update', id)) return this.#deny(id);
    const changes = {
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.address === undefined ? {} : { address: input.address }),
    };
    return this.db.transaction(async (tx) => {
      await this.get(id, tx);
      await tx.update(venues).set(changes).where(eq(venues.id, id));
      await recordAudit(tx, context, {
        actorId: actor.userId,
        action: 'venue.updated',
        entity: 'venue',
        entityId: id,
        metadata: { changes },
      });
      return this.get(id, tx);
    });
  }

  async listManagers(actor: Actor, id: string): Promise<ManagerView[]> {
    if (!can(actor, 'venue.managers.read', id)) return this.#deny(id);
    await this.get(id);
    return this.db
      .select({ userId: users.id, displayName: users.displayName, email: users.email })
      .from(venueMemberships)
      .innerJoin(users, and(eq(users.id, venueMemberships.userId), isNull(users.deletedAt)))
      .where(eq(venueMemberships.venueId, id))
      .orderBy(asc(users.displayName));
  }

  async addManager(
    actor: Actor,
    id: string,
    userId: string,
    context: RequestContext,
  ): Promise<void> {
    if (!can(actor, 'venue.managers.change')) return this.#deny(id);
    await this.db.transaction(async (tx) => {
      await this.get(id, tx);
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .for('share');
      if (!user) throw new AppError('not_found');
      const added = await tx
        .insert(venueMemberships)
        .values({ venueId: id, userId })
        .onConflictDoNothing()
        .returning();
      if (added.length > 0) await this.#auditManager(tx, actor, id, userId, 'added', context);
    });
  }

  async removeManager(
    actor: Actor,
    id: string,
    userId: string,
    context: RequestContext,
  ): Promise<void> {
    if (!can(actor, 'venue.managers.change')) return this.#deny(id);
    await this.db.transaction(async (tx) => {
      await this.get(id, tx);
      const removed = await tx
        .delete(venueMemberships)
        .where(and(eq(venueMemberships.venueId, id), eq(venueMemberships.userId, userId)))
        .returning();
      if (removed.length === 0) throw new AppError('not_found');
      await this.#auditManager(tx, actor, id, userId, 'removed', context);
    });
  }

  async listAudit(
    actor: Actor,
    id: string,
    { cursor, limit }: SequencePageQuery,
  ): Promise<Page<AuditEntryView>> {
    if (!can(actor, 'venue.audit.read', id)) return this.#deny(id);
    await this.get(id);
    const rows = await this.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entity, 'venue'),
          eq(auditLog.entityId, id),
          cursor ? lt(auditLog.id, BigInt(cursor)) : undefined,
        ),
      )
      .orderBy(desc(auditLog.id))
      .limit(limit + 1);
    return toPage(rows, limit, (row) => ({
      id: row.id.toString(),
      at: row.at.toISOString(),
      actorId: row.actorId,
      action: row.action,
      metadata: row.metadata,
    }));
  }

  /** Las sedes son públicas: se distingue entre inexistente (404) y sin permiso (403). */
  async #deny(id: string): Promise<never> {
    await this.get(id);
    throw new AppError('forbidden');
  }

  #auditManager(
    tx: Transaction,
    actor: Actor,
    venueId: string,
    userId: string,
    change: 'added' | 'removed',
    context: RequestContext,
  ): Promise<void> {
    return recordAudit(tx, context, {
      actorId: actor.userId,
      action: `venue.manager_${change}`,
      entity: 'venue',
      entityId: venueId,
      metadata: { userId },
    });
  }
}

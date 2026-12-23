import { recordAudit, schema, type Transaction } from '@aforo/db';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Deps } from './deps.js';
import { offerExpiry } from './domain/policy.js';
import type { LockedEvent, LockedSpace } from './locks.js';
import { rangeEnd, rangeStart, toRange } from './ranges.js';
import { isFree } from './rules.js';

const { events, occupancies, waitlistEntries } = schema;

/*
 * "Asentar" una sala o un evento: caducar sus ofertas vencidas y ofrecer lo que quede
 * libre a quien espera. Se hace en toda escritura y en el barrido del worker, siempre
 * con la sala o el evento bloqueados. Así el resultado no depende de que haya un worker.
 */

async function markExpired(deps: Deps, tx: Transaction, entryIds: string[]): Promise<void> {
  for (const entryId of entryIds) {
    await recordAudit(
      tx,
      { requestId: null },
      {
        actorId: null,
        action: 'waitlist.expired',
        entity: 'waitlist',
        entityId: entryId,
      },
    );
    await deps.notify(tx, { kind: 'waitlist-expired', entryId });
  }
}

async function markOffered(
  deps: Deps,
  tx: Transaction,
  entryId: string,
  offer: { offerExpiresAt: Date; offeredOccupancyId?: string },
): Promise<void> {
  await tx
    .update(waitlistEntries)
    .set({ status: 'offered', ...offer })
    .where(eq(waitlistEntries.id, entryId));
  await recordAudit(
    tx,
    { requestId: null },
    {
      actorId: null,
      action: 'waitlist.offered',
      entity: 'waitlist',
      entityId: entryId,
    },
  );
  await deps.notify(tx, { kind: 'waitlist-offered', entryId });
}

export async function settleSpace(deps: Deps, tx: Transaction, space: LockedSpace): Promise<void> {
  const now = deps.now();
  const released = await tx
    .update(occupancies)
    .set({ status: 'released', releasedAt: now })
    .where(
      and(
        eq(occupancies.spaceId, space.id),
        eq(occupancies.status, 'active'),
        eq(occupancies.kind, 'hold'),
        lte(occupancies.expiresAt, now),
      ),
    )
    .returning({ id: occupancies.id });
  if (released.length > 0) {
    const expired = await tx
      .update(waitlistEntries)
      .set({ status: 'expired' })
      .where(
        and(
          eq(waitlistEntries.status, 'offered'),
          inArray(
            waitlistEntries.offeredOccupancyId,
            released.map(({ id }) => id),
          ),
        ),
      )
      .returning({ id: waitlistEntries.id });
    await markExpired(
      deps,
      tx,
      expired.map(({ id }) => id),
    );
  }
  if (space.deletedAt !== null) return;

  const queue = await tx
    .select({
      id: waitlistEntries.id,
      startsAt: rangeStart(waitlistEntries.wanted),
      endsAt: rangeEnd(waitlistEntries.wanted),
    })
    .from(waitlistEntries)
    .where(
      and(
        eq(waitlistEntries.spaceId, space.id),
        eq(waitlistEntries.status, 'waiting'),
        sql`lower(${waitlistEntries.wanted}) > ${now.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(waitlistEntries.createdAt), asc(waitlistEntries.id));
  // En orden de llegada; cada oferta ocupa la sala y cuenta para las siguientes.
  for (const entry of queue) {
    if (!(await isFree(tx, space, entry))) continue;
    const offerExpiresAt = offerExpiry(now, entry.startsAt);
    const [hold] = await tx
      .insert(occupancies)
      .values({
        spaceId: space.id,
        kind: 'hold',
        during: toRange(entry),
        bufferMinutes: space.bufferMinutes,
        expiresAt: offerExpiresAt,
      })
      .returning({ id: occupancies.id });
    if (hold)
      await markOffered(deps, tx, entry.id, { offerExpiresAt, offeredOccupancyId: hold.id });
  }
}

/** Devuelve las plazas ocupadas tras asentar, contando las ofertas vigentes. */
export async function settleEvent(
  deps: Deps,
  tx: Transaction,
  event: LockedEvent,
): Promise<number> {
  const now = deps.now();
  const expired = await tx
    .update(waitlistEntries)
    .set({ status: 'expired' })
    .where(
      and(
        eq(waitlistEntries.eventId, event.id),
        eq(waitlistEntries.status, 'offered'),
        lte(waitlistEntries.offerExpiresAt, now),
      ),
    )
    .returning({ id: waitlistEntries.id, seats: waitlistEntries.seats });
  await markExpired(
    deps,
    tx,
    expired.map(({ id }) => id),
  );

  const [current] = await tx
    .select({ seatsTaken: events.seatsTaken })
    .from(events)
    .where(eq(events.id, event.id));
  const before = current?.seatsTaken ?? event.seatsTaken;
  let taken = before - expired.reduce((sum, { seats }) => sum + seats, 0);

  if (event.status === 'scheduled' && event.startsAt > now && taken < event.capacity) {
    const queue = await tx
      .select({ id: waitlistEntries.id, seats: waitlistEntries.seats })
      .from(waitlistEntries)
      .where(and(eq(waitlistEntries.eventId, event.id), eq(waitlistEntries.status, 'waiting')))
      .orderBy(asc(waitlistEntries.createdAt), asc(waitlistEntries.id));
    const offerExpiresAt = offerExpiry(now, event.startsAt);
    for (const entry of queue) {
      if (taken + entry.seats > event.capacity) continue;
      taken += entry.seats;
      await markOffered(deps, tx, entry.id, { offerExpiresAt });
    }
  }
  if (taken !== before) {
    await tx.update(events).set({ seatsTaken: taken }).where(eq(events.id, event.id));
  }
  return taken;
}

/** Esperas cuya franja ya ha empezado: nadie podrá ofrecerles nada. */
export async function closeStaleEntries(deps: Deps): Promise<void> {
  const now = deps.now().toISOString();
  await deps.db.execute(sql`
    UPDATE waitlist_entries SET status = 'expired'
    WHERE status = 'waiting' AND (
      lower(wanted) <= ${now}::timestamptz
      OR event_id IN (
        SELECT e.id FROM events e JOIN occupancies o ON o.id = e.occupancy_id
        WHERE lower(o.during) <= ${now}::timestamptz))`);
}

export async function findExpiredOffers(deps: Deps) {
  const rows = await deps.db
    .select({ spaceId: waitlistEntries.spaceId, eventId: waitlistEntries.eventId })
    .from(waitlistEntries)
    .where(
      and(eq(waitlistEntries.status, 'offered'), lte(waitlistEntries.offerExpiresAt, deps.now())),
    );
  const present = (ids: (string | null)[]) => [...new Set(ids.filter((id) => id !== null))];
  return {
    spaceIds: present(rows.map(({ spaceId }) => spaceId)),
    eventIds: present(rows.map(({ eventId }) => eventId)),
  };
}

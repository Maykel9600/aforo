import type { Transaction } from './client.js';
import { auditLog } from './schema.js';

export type AuditAction =
  | 'user.registered'
  | 'user.password_set'
  | 'user.password_changed'
  | 'user.login'
  | 'user.login_failed'
  | 'user.role_changed'
  | 'venue.updated'
  | 'venue.manager_added'
  | 'venue.manager_removed'
  | 'booking.created'
  | 'booking.cancelled'
  | 'event.created'
  | 'event.cancelled'
  | 'maintenance.created'
  | 'maintenance.released'
  | 'waitlist.joined'
  | 'waitlist.left'
  | 'waitlist.offered'
  | 'waitlist.accepted'
  | 'waitlist.expired';

export interface RequestContext {
  /** Nulo cuando actúa el worker. */
  requestId: string | null;
}

/** Se escribe en la misma transacción que el cambio: o quedan los dos o ninguno. */
export async function recordAudit(
  tx: Transaction,
  context: RequestContext,
  entry: {
    actorId: string | null;
    action: AuditAction;
    entity: 'user' | 'venue' | 'booking' | 'event' | 'space' | 'waitlist';
    entityId: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.insert(auditLog).values({ ...entry, requestId: context.requestId });
}

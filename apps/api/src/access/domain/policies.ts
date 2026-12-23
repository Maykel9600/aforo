export interface Actor {
  userId: string;
  role: 'member' | 'admin';
  managedVenueIds: readonly string[];
}

/** Acciones sobre una sede concreta. */
export type VenueAction =
  | 'venue.update'
  | 'venue.managers.read'
  | 'venue.audit.read'
  | 'venue.bookings.read'
  | 'venue.bookings.cancel'
  | 'venue.schedule.change';
/** Acciones sobre toda la plataforma. */
export type PlatformAction = 'venue.managers.change' | 'users.read' | 'users.role.change';

const VENUE_MANAGER_ACTIONS: ReadonlySet<string> = new Set<VenueAction>([
  'venue.update',
  'venue.managers.read',
  'venue.audit.read',
  'venue.bookings.read',
  'venue.bookings.cancel',
  'venue.schedule.change',
]);

/** Denegación por defecto: solo se permite lo que está escrito aquí. */
export function can(actor: Actor, action: VenueAction, venueId: string): boolean;
export function can(actor: Actor, action: PlatformAction): boolean;
export function can(actor: Actor, action: VenueAction | PlatformAction, venueId?: string): boolean {
  if (actor.role === 'admin') return true;
  return (
    venueId !== undefined &&
    VENUE_MANAGER_ACTIONS.has(action) &&
    actor.managedVenueIds.includes(venueId)
  );
}

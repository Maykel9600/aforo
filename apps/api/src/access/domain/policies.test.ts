import { describe, expect, it } from 'vitest';
import { can, type Actor } from './policies.js';

const member: Actor = { userId: 'u1', role: 'member', managedVenueIds: [] };
const manager: Actor = { ...member, managedVenueIds: ['own'] };
const admin: Actor = { ...member, role: 'admin' };

describe('can', () => {
  it.each(['venue.update', 'venue.managers.read', 'venue.audit.read'] as const)(
    '%s: gestor en su sede y administrador; nadie más',
    (action) => {
      expect(can(member, action, 'own')).toBe(false);
      expect(can(manager, action, 'own')).toBe(true);
      expect(can(manager, action, 'other')).toBe(false);
      expect(can(admin, action, 'other')).toBe(true);
    },
  );

  it.each(['venue.managers.change', 'users.read', 'users.role.change'] as const)(
    '%s: solo administración',
    (action) => {
      expect(can(member, action)).toBe(false);
      expect(can(manager, action)).toBe(false);
      expect(can(admin, action)).toBe(true);
    },
  );

  it('un gestor no gana acciones de plataforma por indicar su sede', () => {
    const forged = 'users.role.change' as unknown as 'venue.update';
    expect(can(manager, forged, 'own')).toBe(false);
  });
});

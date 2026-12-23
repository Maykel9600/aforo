import { z } from 'zod';

export const venueSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  city: z.string(),
  address: z.string(),
  timezone: z.string(),
});
export type VenueView = z.infer<typeof venueSchema>;

export const updateVenueSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(120).optional(),
    address: z.string().trim().min(5).max(200).optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), 'No hay cambios');
export type UpdateVenueInput = z.infer<typeof updateVenueSchema>;

export const managerSchema = z.object({
  userId: z.uuid(),
  displayName: z.string(),
  email: z.string(),
});
export type ManagerView = z.infer<typeof managerSchema>;

export const auditEntrySchema = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  actorId: z.uuid().nullable(),
  action: z.string(),
  metadata: z.record(z.string(), z.unknown()),
});
export type AuditEntryView = z.infer<typeof auditEntrySchema>;

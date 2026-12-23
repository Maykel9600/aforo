import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const emailSchema = z
  .string()
  .trim()
  .max(254)
  .transform((value) => value.toLowerCase())
  .pipe(z.email());
/** Límite de tamaño, no de calidad: eso lo decide el dominio al crear la contraseña. */
const passwordInput = z.string().min(1).max(512);
const newPassword = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);
const secretToken = z.string().regex(/^[\w-]{43}$/);

export const roleSchema = z.enum(['member', 'admin']);
export type Role = z.infer<typeof roleSchema>;

export const registerSchema = z.strictObject({
  email: emailSchema,
  displayName: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .'’-]*$/u, 'Contiene caracteres no permitidos'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const requestPasswordLinkSchema = z.strictObject({ email: emailSchema });
export type RequestPasswordLinkInput = z.infer<typeof requestPasswordLinkSchema>;

export const setPasswordSchema = z.strictObject({ token: secretToken, password: newPassword });
export type SetPasswordInput = z.infer<typeof setPasswordSchema>;

export const loginSchema = z.strictObject({ email: emailSchema, password: passwordInput });
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.strictObject({
  currentPassword: passwordInput,
  newPassword,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const changeRoleSchema = z.strictObject({ role: roleSchema });
export type ChangeRoleInput = z.infer<typeof changeRoleSchema>;

export const meSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  role: roleSchema,
  managedVenueIds: z.array(z.uuid()),
});
export type Me = z.infer<typeof meSchema>;

export const sessionSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  userAgent: z.string().nullable(),
  current: z.boolean(),
});
export type SessionView = z.infer<typeof sessionSchema>;

export const userSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  role: roleSchema,
  active: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type UserView = z.infer<typeof userSchema>;

import { z } from 'zod';

const limit = z.coerce.number().int().min(1).max(100).default(25);

export const idPageQuerySchema = z.strictObject({ cursor: z.uuid().optional(), limit });
export type IdPageQuery = z.infer<typeof idPageQuerySchema>;

export const sequencePageQuerySchema = z.strictObject({
  cursor: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
  limit,
});
export type SequencePageQuery = z.infer<typeof sequencePageQuerySchema>;

export interface Page<T> {
  items: T[];
  /** Nulo en la última página. */
  nextCursor: string | null;
}

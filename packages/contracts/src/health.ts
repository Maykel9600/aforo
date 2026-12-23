import { z } from 'zod';

export const dependencyStatus = z.enum(['up', 'down']);

export const readinessSchema = z.object({
  status: z.enum(['ready', 'unavailable']),
  dependencies: z.object({ database: dependencyStatus, cache: dependencyStatus }),
});
export type Readiness = z.infer<typeof readinessSchema>;

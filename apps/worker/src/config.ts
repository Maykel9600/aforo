import { z } from 'zod';

export const loadConfig = (env: NodeJS.ProcessEnv) =>
  z
    .object({
      DATABASE_URL: z
        .url({ protocol: /^postgres(ql)?$/ })
        .refine(
          (url) => env['NODE_ENV'] !== 'production' || !url.includes('change-me'),
          'conserva un secreto de ejemplo',
        ),
      PUBLIC_ORIGIN: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin),
      SMTP_URL: z
        .url({ protocol: /^smtps?$/ })
        .refine(
          (url) => env['NODE_ENV'] !== 'production' || !url.includes('change-me'),
          'conserva un secreto de ejemplo',
        ),
      MAIL_FROM: z.string().min(3),
      HEALTH_PORT: z.coerce.number().int().default(3001),
      METRICS_PORT: z.coerce.number().int().default(9464),
      OTEL_EXPORTER_OTLP_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
      TRACE_SAMPLE_RATIO: z.coerce.number().min(0).max(1).default(1),
      LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    })
    .parse(env);

import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  METRICS_PORT: z.coerce.number().int().min(1).max(65_535).default(9464),
  /** Receptor de trazas. Sin él, no se generan. */
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  TRACE_SAMPLE_RATIO: z.coerce.number().min(0).max(1).default(1),
  CACHE_URL: z.url({ protocol: /^rediss?$/ }),
  /** Origen desde el que se sirve la web: el único autorizado a enviar escrituras. */
  PUBLIC_ORIGIN: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin),
});
export type Config = z.infer<typeof schema>;

/** Marcador de `.env.example`: nunca debe llegar a producción. */
const PLACEHOLDER = 'change-me';

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Solo nombres y motivos: el valor podría contener una contraseña.
    const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Configuración no válida\n${issues.join('\n')}`);
  }
  const config = result.data;
  if (config.NODE_ENV === 'production') {
    for (const name of ['DATABASE_URL', 'CACHE_URL'] as const) {
      if (config[name].includes(PLACEHOLDER)) {
        throw new Error(`${name} conserva un secreto de ejemplo`);
      }
    }
  }
  const { protocol, hostname } = new URL(config.PUBLIC_ORIGIN);
  if (config.NODE_ENV === 'production' && protocol !== 'https:' && hostname !== 'localhost') {
    throw new Error('PUBLIC_ORIGIN debe usar https en producción');
  }
  return config;
}

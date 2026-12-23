import { problemSchema, type Problem, type ProblemCode } from '@aforo/contracts';
import type { ZodType } from 'zod';

type Code = ProblemCode | 'network' | 'unexpected';

const OWN_MESSAGES = {
  network: 'No hay conexión con el servicio. Comprueba tu red y vuelve a intentarlo.',
  unexpected: 'El servicio ha respondido algo que no esperábamos. Vuelve a intentarlo.',
};

export class ApiError extends Error {
  readonly code: Code;
  readonly errors: NonNullable<Problem['errors']>;
  readonly alternatives: NonNullable<Problem['alternatives']>;
  readonly requestId: string | null;

  constructor(problem: Problem | 'network' | 'unexpected') {
    super(typeof problem === 'string' ? OWN_MESSAGES[problem] : problem.title);
    this.name = 'ApiError';
    const details = typeof problem === 'string' ? null : problem;
    this.code = typeof problem === 'string' ? problem : problem.code;
    this.errors = details?.errors ?? [];
    this.alternatives = details?.alternatives ?? [];
    this.requestId = details?.requestId ?? null;
  }

  /** No sabemos si la petición llegó a aplicarse: se puede repetir con la misma clave. */
  get uncertain(): boolean {
    return ['network', 'unexpected', 'unavailable', 'internal_error'].includes(this.code);
  }
}

interface Options {
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

async function send(method: string, path: string, options: Options): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError('network');
  }
  if (response.ok) return response;
  const problem = problemSchema.safeParse(await response.json().catch(() => null));
  throw new ApiError(problem.success ? problem.data : 'unexpected');
}

/** Petición con respuesta: se valida con el contrato antes de usarla. */
export async function request<T>(
  method: string,
  path: string,
  schema: ZodType<T>,
  options: Options = {},
): Promise<T> {
  const response = await send(method, path, options);
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiError('unexpected');
  return parsed.data;
}

/** Petición sin cuerpo de respuesta. */
export async function command(method: string, path: string, options: Options = {}): Promise<void> {
  await send(method, path, options);
}

export function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

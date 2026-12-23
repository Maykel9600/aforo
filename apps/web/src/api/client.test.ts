import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, command, query, request } from './client.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

const respond = (response: Response | Error) => {
  const mock = vi.fn<typeof fetch>();
  if (response instanceof Error) mock.mockRejectedValue(response);
  else mock.mockResolvedValue(response);
  vi.stubGlobal('fetch', mock);
  return mock;
};
const failure = async (promise: Promise<unknown>) => {
  const error: unknown = await promise.catch((e: unknown) => e);
  if (!(error instanceof ApiError)) throw new Error('Se esperaba un ApiError');
  return error;
};
const problem = {
  type: 'about:blank',
  title: 'Esa franja ya está ocupada',
  status: 409,
  code: 'slot_taken',
  requestId: 'r1',
  alternatives: [{ startsAt: '2026-12-28T09:00:00.000Z', endsAt: '2026-12-28T10:00:00.000Z' }],
};

describe('request', () => {
  it('devuelve el error de la API con sus alternativas', async () => {
    respond(Response.json(problem, { status: 409 }));
    const error = await failure(request('POST', '/bookings', z.object({})));
    expect(error).toMatchObject({ code: 'slot_taken', message: problem.title, uncertain: false });
    expect(error.alternatives).toHaveLength(1);
  });

  it.each([
    ['sin red', new TypeError('failed'), 'network'],
    ['página de error del proxy', new Response('<h1>502</h1>', { status: 502 }), 'unexpected'],
    ['respuesta que no cumple el contrato', Response.json({ otra: 1 }), 'unexpected'],
  ])('%s: resultado incierto', async (_, response, code) => {
    respond(response);
    const error = await failure(request('GET', '/x', z.object({ id: z.string() })));
    expect(error).toMatchObject({ code, uncertain: true });
  });

  it('una petición cancelada no se convierte en error de red', async () => {
    const controller = new AbortController();
    controller.abort();
    respond(new DOMException('cancelada', 'AbortError'));
    const error: unknown = await command('GET', '/x', { signal: controller.signal }).catch(
      (e: unknown) => e,
    );
    expect(error).not.toBeInstanceOf(ApiError);
  });

  it('envía la clave de idempotencia', async () => {
    const mock = respond(new Response(null, { status: 204 }));
    await command('POST', '/x', { body: { a: 1 }, idempotencyKey: 'k' });
    expect(mock.mock.calls[0]?.[1]?.headers).toEqual({
      'content-type': 'application/json',
      'idempotency-key': 'k',
    });
  });
});

it('query omite lo vacío y codifica el resto', () => {
  expect(query({ a: 1, b: undefined, c: '', d: 'x y' })).toBe('?a=1&d=x+y');
  expect(query({})).toBe('');
});

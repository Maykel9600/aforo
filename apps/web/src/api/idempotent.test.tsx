import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { ApiError } from './client.js';
import { useIdempotentMutation } from './idempotent.js';

function setup() {
  const send = vi.fn<(input: { seats: number }, key: string) => Promise<string>>();
  const client = new QueryClient();
  const { result } = renderHook(() => useIdempotentMutation(send), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const run = (seats: number) =>
    act(() => result.current.mutateAsync({ seats }).catch(() => undefined));
  return { send, run, keys: () => send.mock.calls.map(([, key]) => key) };
}

it('sin respuesta, repite con la misma clave; después de una respuesta, con otra', async () => {
  const { send, run, keys } = setup();
  send.mockRejectedValueOnce(new ApiError('network')).mockResolvedValue('bien');
  await run(1);
  await run(1);
  await run(1);
  const [first, second, third] = keys();
  expect(second).toBe(first);
  expect(third).not.toBe(first);
});

it('si cambian los datos, cambia la clave', async () => {
  const { send, run, keys } = setup();
  send.mockRejectedValue(new ApiError('network'));
  await run(1);
  await run(2);
  expect(new Set(keys()).size).toBe(2);
});

it('un rechazo definitivo no se repite con la misma clave', async () => {
  const { send, run, keys } = setup();
  send.mockRejectedValue(
    new ApiError({
      type: 'about:blank',
      title: 'Ocupada',
      status: 409,
      code: 'slot_taken',
      requestId: 'prueba',
    }),
  );
  await run(1);
  await run(1);
  expect(new Set(keys()).size).toBe(2);
});

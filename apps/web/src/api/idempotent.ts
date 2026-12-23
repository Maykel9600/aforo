import { useMutation, type UseMutationOptions } from '@tanstack/react-query';
import { useRef } from 'react';
import { ApiError } from './client.js';

/**
 * Escritura que se puede reintentar sin duplicar. Mientras no haya una respuesta definitiva, los
 * mismos datos se envían con la misma clave: si el primer intento llegó, la API devuelve su resultado.
 */
export function useIdempotentMutation<Input, Output>(
  send: (input: Input, idempotencyKey: string) => Promise<Output>,
  options: Omit<UseMutationOptions<Output, Error, Input>, 'mutationFn'> = {},
) {
  const pending = useRef<{ payload: string; key: string } | null>(null);
  return useMutation({
    ...options,
    mutationFn: async (input: Input) => {
      const payload = JSON.stringify(input);
      if (pending.current?.payload !== payload) {
        pending.current = { payload, key: crypto.randomUUID() };
      }
      try {
        const result = await send(input, pending.current.key);
        pending.current = null;
        return result;
      } catch (error) {
        if (!(error instanceof ApiError && error.uncertain)) pending.current = null;
        throw error;
      }
    },
  });
}

import {
  auditEntrySchema,
  availabilitySchema,
  bookingSchema,
  eventSchema,
  maintenanceSchema,
  managerSchema,
  meSchema,
  sessionSchema,
  spaceDetailSchema,
  spaceSchema,
  userSchema,
  venueBookingSchema,
  venueSchema,
  waitlistEntrySchema,
  type Page,
} from '@aforo/contracts';
import {
  infiniteQueryOptions,
  QueryClient,
  queryOptions,
  type QueryKey,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { z, type ZodType } from 'zod';
import { ApiError, query, request } from './client.js';

const page = <T>(item: ZodType<T>): ZodType<Page<T>> =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failures, error) => failures < 2 && error instanceof ApiError && error.uncertain,
    },
    // Sin conexión interesa ver el fallo, no una petición en pausa que se envíe sola más tarde.
    mutations: { networkMode: 'always' },
  },
});

/** Lo que haya en memoria, sea cual sea su antigüedad, o una petición si no hay nada. */
export const load = <T, K extends QueryKey>(options: UseQueryOptions<T, Error, T, K>): Promise<T> =>
  queryClient.query({ ...options, staleTime: 'static' });

/** Nulo cuando no hay sesión. */
export const meQuery = queryOptions({
  queryKey: ['me'],
  staleTime: 5 * 60_000,
  queryFn: ({ signal }) =>
    request('GET', '/me', meSchema, { signal }).catch((error: unknown) => {
      if (error instanceof ApiError && error.code === 'unauthenticated') return null;
      throw error;
    }),
});

export const sessionsQuery = queryOptions({
  queryKey: ['me', 'sessions'],
  queryFn: ({ signal }) => request('GET', '/me/sessions', z.array(sessionSchema), { signal }),
});

export const venuesQuery = queryOptions({
  queryKey: ['venues'],
  staleTime: 10 * 60_000,
  queryFn: ({ signal }) => request('GET', '/venues', z.array(venueSchema), { signal }),
});

export interface SpaceFilters {
  venueId?: string | undefined;
  minCapacity?: number | undefined;
  equipment?: string | undefined;
}
export const spacesQuery = (filters: SpaceFilters = {}) =>
  queryOptions({
    queryKey: ['spaces', filters],
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) =>
      request('GET', `/spaces${query({ ...filters, limit: 100 })}`, page(spaceSchema), { signal }),
  });

export const spaceQuery = (id: string) =>
  queryOptions({
    queryKey: ['space', id],
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => request('GET', `/spaces/${id}`, spaceDetailSchema, { signal }),
  });

export const availabilityQuery = (spaceId: string, from: string, days: number) =>
  queryOptions({
    queryKey: ['availability', spaceId, from, days],
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    queryFn: ({ signal }) =>
      request(
        'GET',
        `/spaces/${spaceId}/availability${query({ from, days })}`,
        availabilitySchema,
        { signal },
      ),
  });

export const eventsQuery = infiniteQueryOptions({
  queryKey: ['events'],
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last: Page<unknown>) => last.nextCursor ?? undefined,
  queryFn: ({ signal, pageParam }) =>
    request('GET', `/events${query({ cursor: pageParam })}`, page(eventSchema), { signal }),
});

export const eventQuery = (id: string) =>
  queryOptions({
    queryKey: ['event', id],
    queryFn: ({ signal }) => request('GET', `/events/${id}`, eventSchema, { signal }),
  });

export const bookingsQuery = (when: 'upcoming' | 'past') =>
  infiniteQueryOptions({
    queryKey: ['bookings', when],
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: Page<unknown>) => last.nextCursor ?? undefined,
    queryFn: ({ signal, pageParam }) =>
      request('GET', `/bookings${query({ when, cursor: pageParam })}`, page(bookingSchema), {
        signal,
      }),
  });

export const waitlistQuery = queryOptions({
  queryKey: ['waitlist'],
  // Las ofertas duran 15 minutos: hay que enterarse aunque la pestaña lleve rato abierta.
  refetchInterval: 30_000,
  queryFn: ({ signal }) => request('GET', '/waitlist', z.array(waitlistEntrySchema), { signal }),
});

export const venueBookingsQuery = (venueId: string, when: 'upcoming' | 'past') =>
  infiniteQueryOptions({
    queryKey: ['venue', venueId, 'bookings', when],
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: Page<unknown>) => last.nextCursor ?? undefined,
    queryFn: ({ signal, pageParam }) =>
      request(
        'GET',
        `/venues/${venueId}/bookings${query({ when, cursor: pageParam })}`,
        page(venueBookingSchema),
        { signal },
      ),
  });

export const maintenanceQuery = (spaceId: string) =>
  queryOptions({
    queryKey: ['maintenance', spaceId],
    queryFn: ({ signal }) =>
      request('GET', `/spaces/${spaceId}/maintenance`, z.array(maintenanceSchema), { signal }),
  });

export const managersQuery = (venueId: string) =>
  queryOptions({
    queryKey: ['venue', venueId, 'managers'],
    queryFn: ({ signal }) =>
      request('GET', `/venues/${venueId}/managers`, z.array(managerSchema), { signal }),
  });

export const auditQuery = (venueId: string) =>
  infiniteQueryOptions({
    queryKey: ['venue', venueId, 'audit'],
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: Page<unknown>) => last.nextCursor ?? undefined,
    queryFn: ({ signal, pageParam }) =>
      request(
        'GET',
        `/venues/${venueId}/audit${query({ cursor: pageParam })}`,
        page(auditEntrySchema),
        { signal },
      ),
  });

export const usersQuery = infiniteQueryOptions({
  queryKey: ['users'],
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last: Page<unknown>) => last.nextCursor ?? undefined,
  queryFn: ({ signal, pageParam }) =>
    request('GET', `/users${query({ cursor: pageParam })}`, page(userSchema), { signal }),
});

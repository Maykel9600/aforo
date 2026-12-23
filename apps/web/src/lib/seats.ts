import type { BookingView } from '@aforo/contracts';

/** «1 persona» en una sala, «2 plazas» en un evento. */
export const countSeats = ({ event, seats }: Pick<BookingView, 'event' | 'seats'>): string => {
  const [one, many] = event ? ['plaza', 'plazas'] : ['persona', 'personas'];
  return `${seats} ${seats === 1 ? one : many}`;
};

import { queryClient } from '../../api/queries.js';

export const refreshSchedule = (venueId: string) => {
  void queryClient.invalidateQueries({ queryKey: ['venue', venueId] });
  void queryClient.invalidateQueries({ queryKey: ['availability'] });
  void queryClient.invalidateQueries({ queryKey: ['events'] });
};

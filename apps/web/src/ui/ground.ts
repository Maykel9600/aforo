/** Color de fondo de cada sede; el resto de la web usa el verde oscuro de la marca. */
export type Ground = 'brick' | 'green' | 'sea' | 'deep';

const GROUNDS: Record<string, Ground> = {
  'madrid-imprenta': 'brick',
  'barcelona-telar': 'green',
  'las-palmas-muelle': 'sea',
};
export const groundOf = (venue: { slug: string } | undefined): Ground =>
  (venue && GROUNDS[venue.slug]) ?? 'deep';

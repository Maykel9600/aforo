import catalog from './photos.json';

export type PhotoKey = keyof typeof catalog;
export type PhotoData = (typeof catalog)[PhotoKey];

/** Vite añade el hash a cada archivo; aquí se recupera su URL definitiva. */
const urls = import.meta.glob<string>('./photos/*.{avif,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
});

const WIDTHS = [480, 800, 1120, 1600];

export const srcSet = (photo: PhotoData, format: 'avif' | 'webp'): string =>
  WIDTHS.map(
    (width) => `${urls[`./photos/${photo.file}-${width}.${format}`] ?? ''} ${width}w`,
  ).join(', ');
export const fallbackSrc = (photo: PhotoData): string =>
  urls[`./photos/${photo.file}-1120.webp`] ?? '';

/** Nulo si no hay foto: quien la pide muestra una alternativa, nunca un hueco roto. */
export const findPhoto = (key: string): PhotoData | null =>
  key in catalog ? catalog[key as PhotoKey] : null;

const EVENT_PHOTOS: Record<string, PhotoKey> = {
  'Taller de cerámica': 'event/ceramica',
  'Introducción a la fotografía': 'event/fotografia',
  'Charla: ciudades y mar': 'event/mar',
};
/** Los eventos los crea cada sede y no llevan imagen: solo los de ejemplo tienen una asignada. */
export const eventPhoto = (title: string): PhotoData | null => {
  const key = EVENT_PHOTOS[title];
  return key ? catalog[key] : null;
};

export const allPhotos: PhotoData[] = Object.values(catalog);

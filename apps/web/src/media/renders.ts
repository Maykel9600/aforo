import type { Arrangement } from '../lib/layout.js';
import catalog from './renders.json';

export type RenderKey = keyof typeof catalog;
export type ArrangementKey = Arrangement['key'];
export type RenderData = (typeof catalog)[RenderKey] & { file: RenderKey };

const urls = import.meta.glob<string>('./renders/*.{avif,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
});
const WIDTHS = [400, 800, 1200];

export const renderSrcSet = ({ file }: RenderData, format: 'avif' | 'webp'): string =>
  WIDTHS.map((width) => `${urls[`./renders/${file}-${width}.${format}`] ?? ''} ${width}w`).join(
    ', ',
  );
export const renderSrc = ({ file }: RenderData): string => urls[`./renders/${file}-800.webp`] ?? '';

/** Distribuciones de una sala que tienen imagen; vacío si es una sala creada después. */
export const rendersOf = (slug: string): { key: ArrangementKey; render: RenderData }[] =>
  (['meeting', 'theatre', 'classroom', 'open'] as const).flatMap((key) => {
    const file = `${slug}-${key}`;
    return file in catalog
      ? [{ key, render: { ...catalog[file as RenderKey], file: file as RenderKey } }]
      : [];
  });

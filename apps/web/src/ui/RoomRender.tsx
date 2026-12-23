import type { CSSProperties } from 'react';
import { renderSrc, renderSrcSet, type RenderData } from '../media/renders.js';

const percent = (value: number) => `${value * 100}%`;

/** Imagen de una sala 3D sin fondo: el color lo pone quien la usa. */
export function RoomRender({
  render,
  sizes,
  priority = false,
  framed = false,
  alt = '',
  className = '',
}: {
  render: RenderData;
  sizes: string;
  priority?: boolean;
  /** La coloca justo donde la dibujaría la escena 3D en ese mismo hueco. */
  framed?: boolean;
  alt?: string;
  className?: string;
}) {
  const { left, top, width } = render.box;
  const place: CSSProperties | undefined = framed
    ? { position: 'absolute', left: percent(left), top: percent(top), width: percent(width) }
    : undefined;
  return (
    <picture className={`block ${className}`} style={place}>
      <source type="image/avif" srcSet={renderSrcSet(render, 'avif')} sizes={sizes} />
      <source type="image/webp" srcSet={renderSrcSet(render, 'webp')} sizes={sizes} />
      <img
        src={renderSrc(render)}
        width={render.width}
        height={render.height}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        className="h-auto w-full"
      />
    </picture>
  );
}

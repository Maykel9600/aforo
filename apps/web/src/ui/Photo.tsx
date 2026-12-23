import { useState } from 'react';
import { fallbackSrc, srcSet, type PhotoData } from '../media/photos.js';

interface Props {
  photo: PhotoData;
  sizes: string;
  /** Solo para la imagen principal de la pantalla. */
  priority?: boolean;
  /** Vacío si el texto de al lado ya dice lo mismo. */
  alt?: string;
  className?: string;
  transitionName?: string | undefined;
}

/** Foto con sus versiones, sitio reservado y una miniatura borrosa mientras llega. */
export function Photo({ photo, sizes, priority, alt, className = '', transitionName }: Props) {
  const [loaded, setLoaded] = useState(false);
  return (
    <picture
      className={`block overflow-hidden bg-wall bg-cover bg-center ${className}`}
      style={{
        backgroundImage: `url(${photo.blur})`,
        ...(transitionName ? { viewTransitionName: transitionName } : {}),
      }}
    >
      <source type="image/avif" srcSet={srcSet(photo, 'avif')} sizes={sizes} />
      <source type="image/webp" srcSet={srcSet(photo, 'webp')} sizes={sizes} />
      <img
        src={fallbackSrc(photo)}
        width={photo.width}
        height={photo.height}
        alt={alt ?? photo.alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        className={`size-full object-cover transition-opacity duration-300 ${
          loaded || priority ? 'opacity-100' : 'opacity-0'
        }`}
        ref={(element) => {
          if (element?.complete) setLoaded(true);
        }}
        onLoad={() => {
          setLoaded(true);
        }}
      />
    </picture>
  );
}

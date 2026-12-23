import { expect, it } from 'vitest';
import { allPhotos, fallbackSrc, srcSet } from './photos.js';

it('cada foto tiene todas sus versiones, su texto alternativo y su sitio reservado', () => {
  expect(allPhotos).toHaveLength(13);
  for (const photo of allPhotos) {
    expect(fallbackSrc(photo)).not.toBe('');
    for (const format of ['avif', 'webp'] as const) {
      const versions = srcSet(photo, format).split(', ');
      expect(versions).toHaveLength(4);
      for (const version of versions) expect(version).toMatch(/\S+\.(avif|webp)\S* \d+w$/);
    }
    expect(photo.alt).not.toBe('');
    expect(photo.width / photo.height).toBeGreaterThan(0);
  }
});

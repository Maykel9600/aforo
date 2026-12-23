import { describe, expect, it } from 'vitest';
import { spaceLayoutSchema } from './layout.js';

const chair = { id: 'c1', model: 'chair', x: 1, z: 1, rotation: 0, width: 0.5, depth: 0.5 };
const layout = (items: unknown[]) => ({
  version: 1,
  width: 4,
  depth: 3,
  height: 2.8,
  arrangements: [{ key: 'meeting', items }],
});

describe('spaceLayoutSchema', () => {
  it('acepta un plano válido', () => {
    expect(spaceLayoutSchema.safeParse(layout([chair])).success).toBe(true);
  });
  it.each([
    ['pieza fuera de la sala', [{ ...chair, x: 4.1 }]],
    ['identificadores repetidos', [chair, chair]],
    ['campos desconocidos', [{ ...chair, onClick: 'alert(1)' }]],
    ['modelo desconocido', [{ ...chair, model: 'http://example.test/x.glb' }]],
  ])('rechaza: %s', (_name, items) => {
    expect(spaceLayoutSchema.safeParse(layout(items)).success).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { VENUES } from '../src/seed/catalog.js';
import { buildLayout } from '../src/seed/layouts.js';

const rooms = VENUES.flatMap(({ spaces }) => spaces);

describe.each(rooms)('distribuciones de $name', ({ size, capacity, equipment, arrangements }) => {
  const [width, depth] = size;
  const layout = buildLayout({ width, depth, seats: capacity, equipment }, arrangements);

  it.each(layout.arrangements)('$key: caben todas las personas sin pisarse', ({ items }) => {
    const chairs = items.filter(({ model }) => model === 'chair');
    expect(chairs).toHaveLength(capacity);
    for (const [i, a] of chairs.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(a.width / 2);
      expect(a.x).toBeLessThanOrEqual(width - a.width / 2);
      expect(a.z).toBeGreaterThanOrEqual(a.depth / 2);
      expect(a.z).toBeLessThanOrEqual(depth - a.depth / 2);
      for (const b of chairs.slice(i + 1)) {
        expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))).toBeGreaterThanOrEqual(0.5);
      }
    }
  });

  it('la pizarra está en el plano solo si la sala tiene una', () => {
    for (const { items } of layout.arrangements) {
      expect(items.some(({ model }) => model === 'whiteboard')).toBe(
        equipment.includes('whiteboard'),
      );
    }
  });
});

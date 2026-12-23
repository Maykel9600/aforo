import { expect, it } from 'vitest';
import { describeArrangement, formatSize } from './layout.js';

const item = (id: string, model: 'chair' | 'table' | 'screen', width = 0.5) => ({
  id,
  model,
  x: 1,
  z: 1,
  rotation: 0,
  width,
  depth: 0.5,
});

it('describe el mobiliario y usa el nombre del equipo de la sala', () => {
  const groups = describeArrangement(
    {
      key: 'meeting',
      items: [
        item('p', 'screen', 1.8),
        item('t', 'table', 2.8),
        item('c1', 'chair'),
        item('c2', 'chair'),
      ],
    },
    [{ code: 'projector', name: 'Proyector' }],
  );
  expect(groups.map(({ title, detail }) => `${title}: ${detail}`)).toEqual([
    'Proyector: 1,8 m de ancho, en la pared del fondo',
    '1 mesa: 2,8 × 0,5 m',
    '2 sillas: Alrededor de la mesa',
  ]);
});

it('las medidas usan coma decimal', () => {
  expect(formatSize({ width: 5.5, depth: 4 })).toBe('5,5 × 4 m');
});

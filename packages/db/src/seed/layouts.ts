import { spaceLayoutSchema, type FurnitureItem, type SpaceLayout } from '@aforo/contracts';

export type ArrangementKey = SpaceLayout['arrangements'][number]['key'];
interface Room {
  width: number;
  depth: number;
  seats: number;
  equipment: readonly string[];
}

const CHAIR = 0.5;
const round = (value: number) => Math.round(value * 100) / 100;
const chair = (index: number, x: number, z: number, rotation: number): FurnitureItem => ({
  id: `chair-${index}`,
  model: 'chair',
  x: round(x),
  z: round(z),
  rotation,
  width: CHAIR,
  depth: CHAIR,
});

/** Mesa central con sillas a ambos lados. */
function meeting({ width, depth, seats }: Room): FurnitureItem[] {
  const perSide = Math.ceil(seats / 2);
  const length = Math.min(perSide * 0.7, width - 1.2);
  const items: FurnitureItem[] = [
    {
      id: 'table',
      model: 'table',
      x: round(width / 2),
      z: round(depth / 2),
      rotation: 0,
      width: round(length),
      depth: 1.1,
    },
  ];
  for (let i = 0; i < seats; i++) {
    const far = i >= perSide;
    const x = (width - length) / 2 + (length / perSide) * ((i % perSide) + 0.5);
    items.push(chair(i + 1, x, depth / 2 + (far ? 0.9 : -0.9), far ? 180 : 0));
  }
  return items;
}

const AISLE = 1.2;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Filas mirando a la pantalla; en aula, cada fila lleva mesas delante. Las salas anchas dejan un
 * pasillo central, y las filas se reparten por el fondo disponible.
 */
function rows({ width, depth, seats }: Room, withDesks: boolean): FurnitureItem[] {
  const spacing = withDesks ? 0.75 : 0.6;
  const [closest, widest] = withDesks ? [1.4, 1.7] : [0.9, 1.2];
  const first = withDesks ? clamp(depth * 0.26, 1.9, 2.6) : clamp(depth * 0.32, 2, 3);
  const aisle = width >= 8 ? AISLE : 0;
  const fits = Math.max(1, Math.floor((width - 1.2 - aisle) / spacing));
  const perRow = aisle > 0 ? fits - (fits % 2) : fits;
  const maxRows = Math.max(1, Math.floor((depth - first - 0.7) / closest) + 1);
  const total = Math.min(seats, perRow * maxRows);
  const count = Math.ceil(total / perRow);
  const pitch = clamp((depth - first - 1) / Math.max(1, count - 1), closest, widest);
  const items: FurnitureItem[] = [];
  for (let row = 0; row < count; row++) {
    const inRow = Math.min(perRow, total - row * perRow);
    const z = first + row * pitch;
    // Un bloque centrado o dos, uno a cada lado del pasillo.
    const left = aisle > 0 ? Math.ceil(inRow / 2) : inRow;
    const blocks =
      aisle > 0
        ? [
            { size: left, start: width / 2 - aisle / 2 - left * spacing },
            { size: inRow - left, start: width / 2 + aisle / 2 },
          ]
        : [{ size: left, start: width / 2 - (left * spacing) / 2 }];
    for (const [block, { size, start }] of blocks.entries()) {
      if (size === 0) continue;
      if (withDesks) {
        items.push({
          id: `desk-${row + 1}-${block + 1}`,
          model: 'desk',
          x: round(start + (size * spacing) / 2),
          z: round(z - 0.55),
          rotation: 0,
          width: round(size * spacing),
          depth: 0.5,
        });
      }
      for (let i = 0; i < size; i++) {
        const index = row * perRow + (block === 0 ? 0 : left) + i + 1;
        items.push(chair(index, start + (i + 0.5) * spacing, z, 180));
      }
    }
  }
  return items;
}

/** Lo que no cambia con la distribución: pantalla, pizarra y planta. */
function fixtures({ width, depth, equipment }: Room): FurnitureItem[] {
  const projected = equipment.includes('projector');
  const items: FurnitureItem[] = [
    {
      id: 'screen',
      model: 'screen',
      x: round(width / 2),
      z: 0.1,
      rotation: 0,
      width: round(projected ? Math.min(3.4, width * 0.3) : Math.min(1.8, width * 0.36)),
      depth: 0.1,
    },
    {
      id: 'plant',
      model: 'plant',
      x: round(width - 0.4),
      z: round(depth - 0.4),
      rotation: 0,
      width: 0.5,
      depth: 0.5,
    },
  ];
  if (equipment.includes('whiteboard')) {
    // Con luz natural, la pared izquierda es la de las ventanas.
    const right = equipment.includes('daylight');
    items.push({
      id: 'whiteboard',
      model: 'whiteboard',
      x: round(right ? width - 0.1 : 0.1),
      z: round(right ? depth * 0.38 : depth / 2),
      rotation: right ? 270 : 90,
      width: 1.8,
      depth: 0.1,
    });
  }
  return items;
}

export function buildLayout(room: Room, keys: readonly ArrangementKey[]): SpaceLayout {
  const { width, depth } = room;
  return spaceLayoutSchema.parse({
    version: 1,
    width,
    depth,
    height: 3,
    arrangements: keys.map((key) => ({
      key,
      items: [
        ...fixtures(room),
        ...(key === 'theatre' || key === 'classroom'
          ? rows(room, key === 'classroom')
          : meeting(room)),
      ],
    })),
  });
}

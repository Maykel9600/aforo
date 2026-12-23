import type { SpaceLayout } from '@aforo/contracts';
import { BufferAttribute, BufferGeometry, Color } from 'three';

/** Paredes por el lado del plano en el que están: al fondo, la de la pantalla. */
export const SIDES = ['back', 'left', 'front', 'right'] as const;
export type Side = (typeof SIDES)[number];
export const TURN: Record<Side, number> = {
  back: 0,
  left: Math.PI / 2,
  front: Math.PI,
  right: -Math.PI / 2,
};
export const WALL = 0.12;

/** Una pieza colgada mira hacia dentro, así que su giro dice de qué pared cuelga. */
export const sideOf = (rotation: number): Side =>
  SIDES[Math.round((((rotation % 360) + 360) % 360) / 90) % 4] ?? 'back';

export const lengthOf = ({ width, depth }: SpaceLayout, side: Side) =>
  side === 'back' || side === 'front' ? width : depth;

/** Punto de la cara interior de una pared, a `along` metros de la esquina noroeste. */
export function onWall(
  { width, depth }: SpaceLayout,
  side: Side,
  along: number,
  height: number,
): [number, number, number] {
  if (side === 'back') return [along, height, 0];
  if (side === 'front') return [along, height, depth];
  return [side === 'left' ? 0 : width, height, along];
}

/** La cámara ve la cara interior de una pared si está del lado de dentro. Origen: centro de la sala. */
export function facesCamera(
  side: Side,
  { width, depth }: SpaceLayout,
  camera: { x: number; z: number },
): boolean {
  if (side === 'back') return camera.z > -depth / 2;
  if (side === 'front') return camera.z < depth / 2;
  if (side === 'left') return camera.x > -width / 2;
  return camera.x < width / 2;
}

/** Separa las dos mitades de un mueble hasta la medida pedida: los cantos no se deforman. */
export function stretched(
  source: BufferGeometry,
  axes: { x?: number; y?: number; z?: number },
  uvPerMetre = 0,
): BufferGeometry {
  const geometry = source.clone();
  const position = geometry.getAttribute('position') as BufferAttribute;
  const uv = geometry.getAttribute('uv') as BufferAttribute;
  const [x = 0, y = 0, z = 0] = [axes.x, axes.y, axes.z];
  const half = (value: number, extra: number) =>
    Math.abs(value) < 1e-4 ? 0 : (Math.sign(value) * extra) / 2;
  for (let i = 0; i < position.count; i++) {
    const [dx, dy, dz] = [
      half(position.getX(i), x),
      half(position.getY(i), y),
      half(position.getZ(i), z),
    ];
    position.setXYZ(i, position.getX(i) + dx, position.getY(i) + dy, position.getZ(i) + dz);
    // La veta sigue midiendo lo mismo: X es el largo y Z, el fondo.
    if (uvPerMetre) uv.setXY(i, uv.getX(i) + dx * uvPerMetre, uv.getY(i) - dz * uvPerMetre);
  }
  geometry.computeBoundingSphere();
  return geometry;
}

interface Hole {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Acumula rectángulos con color en cada vértice. */
class Quads {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];

  add(
    corners: readonly (readonly [number, number, number])[],
    normal: readonly [number, number, number],
    colors: readonly Color[],
    uvs: readonly (readonly [number, number])[] = [],
  ) {
    const first = this.position.length / 3;
    corners.forEach((corner, i) => {
      this.position.push(...corner);
      this.normal.push(...normal);
      this.color.push(...(colors[i % colors.length] ?? new Color()).toArray());
      this.uv.push(...(uvs[i] ?? [0, 0]));
    });
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    const attribute = (values: number[], size: number) =>
      new BufferAttribute(new Float32Array(values), size);
    geometry.setAttribute('position', attribute(this.position, 3));
    geometry.setAttribute('normal', attribute(this.normal, 3));
    geometry.setAttribute('color', attribute(this.color, 3));
    geometry.setAttribute('uv', attribute(this.uv, 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Los rincones reciben menos luz: es lo que asienta la sala. */
const corner = (distance: number, strength: number) =>
  1 - strength * Math.exp(-Math.max(0, distance) / 0.28);
const NEAR = [0, 0.06, 0.16, 0.32, 0.6, 1];
function breaks(length: number, extra: number[] = []): number[] {
  const points = [
    ...NEAR.filter((d) => d < length / 2),
    ...NEAR.filter((d) => d < length / 2).map((d) => length - d),
    ...extra,
  ].sort((a, b) => a - b);
  return points.filter((point, i) => i === 0 || point - (points[i - 1] ?? 0) > 1e-3);
}

/**
 * Pared con huecos. Mira hacia +Z, con la cara interior en Z = 0 y el suelo en Y = 0. El corte de
 * arriba va en oscuro, como en una maqueta en sección.
 */
export function wallGeometry(
  length: number,
  height: number,
  overhang: number,
  holes: readonly Hole[],
  colors: { wall: string; cut: string },
): BufferGeometry {
  const quads = new Quads();
  const cut = [new Color(colors.cut)];
  const base = new Color(colors.wall);
  const inside = (x: number, y: number) =>
    holes.some(
      (hole) => x > hole.x && x < hole.x + hole.width && y > hole.y && y < hole.y + hole.height,
    );
  const xs = breaks(
    length,
    holes.flatMap(({ x, width }) => [x, x + width]),
  );
  const ys = breaks(
    height,
    holes.flatMap(({ y, height: tall }) => [y, y + tall]),
  );
  const shade = (x: number, y: number) =>
    base.clone().multiplyScalar(corner(y, 0.34) * corner(x, 0.26) * corner(length - x, 0.26));
  const at = (x: number) => x - length / 2;
  for (const [i, x0] of xs.slice(0, -1).entries()) {
    for (const [j, y0] of ys.slice(0, -1).entries()) {
      const x1 = xs[i + 1] ?? length;
      const y1 = ys[j + 1] ?? height;
      if (inside((x0 + x1) / 2, (y0 + y1) / 2)) continue;
      quads.add(
        [
          [at(x0), y0, 0],
          [at(x1), y0, 0],
          [at(x1), y1, 0],
          [at(x0), y1, 0],
        ],
        [0, 0, 1],
        [shade(x0, y0), shade(x1, y0), shade(x1, y1), shade(x0, y1)],
      );
      quads.add(
        [
          [at(x1), y0, -WALL],
          [at(x0), y0, -WALL],
          [at(x0), y1, -WALL],
          [at(x1), y1, -WALL],
        ],
        [0, 0, -1],
        [base],
      );
    }
  }
  const left = -length / 2 - overhang;
  const right = length / 2 + overhang;
  if (overhang > 0) {
    // Los extremos cierran la esquina con la pared vecina.
    for (const [x0, x1] of [
      [left, -length / 2],
      [length / 2, right],
    ] as const) {
      quads.add(
        [
          [x0, 0, 0],
          [x1, 0, 0],
          [x1, height, 0],
          [x0, height, 0],
        ],
        [0, 0, 1],
        [base],
      );
      quads.add(
        [
          [x1, 0, -WALL],
          [x0, 0, -WALL],
          [x0, height, -WALL],
          [x1, height, -WALL],
        ],
        [0, 0, -1],
        [base],
      );
    }
  }
  quads.add(
    [
      [left, height, 0],
      [right, height, 0],
      [right, height, -WALL],
      [left, height, -WALL],
    ],
    [0, 1, 0],
    cut,
  );
  quads.add(
    [
      [right, 0, 0],
      [right, 0, -WALL],
      [right, height, -WALL],
      [right, height, 0],
    ],
    [1, 0, 0],
    [base],
  );
  quads.add(
    [
      [left, 0, -WALL],
      [left, 0, 0],
      [left, height, 0],
      [left, height, -WALL],
    ],
    [-1, 0, 0],
    [base],
  );
  for (const hole of holes) {
    const [x0, x1, y0, y1] = [at(hole.x), at(hole.x + hole.width), hole.y, hole.y + hole.height];
    quads.add(
      [
        [x0, y0, 0],
        [x1, y0, 0],
        [x1, y0, -WALL],
        [x0, y0, -WALL],
      ],
      [0, 1, 0],
      [base],
    );
    quads.add(
      [
        [x0, y1, -WALL],
        [x1, y1, -WALL],
        [x1, y1, 0],
        [x0, y1, 0],
      ],
      [0, -1, 0],
      [base],
    );
    quads.add(
      [
        [x0, y0, 0],
        [x0, y0, -WALL],
        [x0, y1, -WALL],
        [x0, y1, 0],
      ],
      [1, 0, 0],
      [base],
    );
    quads.add(
      [
        [x1, y0, -WALL],
        [x1, y0, 0],
        [x1, y1, 0],
        [x1, y1, -WALL],
      ],
      [-1, 0, 0],
      [base],
    );
  }
  return quads.build();
}

/** Suelo con los bordes en penumbra. La textura va en metros y girada: espiga paralela a la sala. */
export function floorGeometry(width: number, depth: number, tile: number): BufferGeometry {
  const quads = new Quads();
  // Sigue por debajo de las paredes, para que no asome una junta.
  const xs = [-WALL, ...breaks(width), width + WALL];
  const zs = [-WALL, ...breaks(depth), depth + WALL];
  const shade = (x: number, z: number) =>
    new Color(1, 1, 1).multiplyScalar(
      corner(x, 0.3) * corner(width - x, 0.3) * corner(z, 0.3) * corner(depth - z, 0.3),
    );
  const uv = (x: number, z: number) =>
    [((x - z) * Math.SQRT1_2) / tile, ((x + z) * Math.SQRT1_2) / tile] as const;
  for (const [i, x0] of xs.slice(0, -1).entries()) {
    for (const [j, z0] of zs.slice(0, -1).entries()) {
      const x1 = xs[i + 1] ?? width;
      const z1 = zs[j + 1] ?? depth;
      const corners = [
        [x0, z1],
        [x1, z1],
        [x1, z0],
        [x0, z0],
      ] as const;
      quads.add(
        corners.map(([x, z]) => [x, 0, z] as const),
        [0, 1, 0],
        corners.map(([x, z]) => shade(x, z)),
        corners.map(([x, z]) => uv(x, z)),
      );
    }
  }
  return quads.build();
}

/** Panel de listones verticales, centrado en X y apoyado en Z = 0. */
export function slatGeometry(
  width: number,
  height: number,
  pitch: number,
  uvPerMetre: number,
): BufferGeometry {
  const [slat, relief] = [pitch * 0.68, 0.026];
  const quads = new Quads();
  const count = Math.max(1, Math.floor(width / pitch));
  const dark = [new Color(0.2, 0.17, 0.14)];
  const front = [new Color(1, 1, 1)];
  const side = [new Color(0.5, 0.47, 0.44)];
  const half = (count * pitch) / 2;
  quads.add(
    [
      [-half, 0, 0.004],
      [half, 0, 0.004],
      [half, height, 0.004],
      [-half, height, 0.004],
    ],
    [0, 0, 1],
    dark,
  );
  for (let i = 0; i < count; i++) {
    const x0 = -half + i * pitch + (pitch - slat) / 2;
    const x1 = x0 + slat;
    // Cada listón toma otra zona de la veta.
    const v = i * 0.381;
    const uvs = [
      [0, v],
      [0, v + slat * uvPerMetre],
      [height * uvPerMetre, v + slat * uvPerMetre],
      [height * uvPerMetre, v],
    ] as const;
    quads.add(
      [
        [x0, 0, relief],
        [x1, 0, relief],
        [x1, height, relief],
        [x0, height, relief],
      ],
      [0, 0, 1],
      front,
      uvs,
    );
    quads.add(
      [
        [x1, 0, relief],
        [x1, 0, 0],
        [x1, height, 0],
        [x1, height, relief],
      ],
      [1, 0, 0],
      side,
      uvs,
    );
    quads.add(
      [
        [x0, 0, 0],
        [x0, 0, relief],
        [x0, height, relief],
        [x0, height, 0],
      ],
      [-1, 0, 0],
      side,
      uvs,
    );
  }
  quads.add(
    [
      [-half, height, relief],
      [half, height, relief],
      [half, height, 0],
      [-half, height, 0],
    ],
    [0, 1, 0],
    side,
  );
  return quads.build();
}

/** Ventanas repartidas por la pared izquierda, en las medidas de esa pared. */
export function windowsFor(length: number, height: number): Hole[] {
  const count = Math.max(1, Math.round(length / 2.2));
  const width = Math.min(1.5, length / count - 0.55);
  const sill = 0.5;
  const tall = Math.min(2, height - sill - 0.4);
  return Array.from({ length: count }, (_, i) => ({
    x: (length / count) * (i + 0.5) - width / 2,
    y: sill,
    width,
    height: tall,
  }));
}

import type { SpaceLayout } from '@aforo/contracts';
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { facesCamera, SIDES, WALL, type Side } from './geometry.js';

/** Parte del encuadre que ocupa la sala: deja aire alrededor. */
const FILL = 0.92;
/** Altura a la que mira la cámara, como parte de la altura de la sala. */
export const CENTRE = 0.32;

export interface Framing {
  distance: number;
  /** Cuánto hay que desplazar la cámara, en metros, para que la sala quede centrada. */
  right: number;
  up: number;
}

/**
 * Encuadre en el que la sala entera cabe justa y centrada desde un ángulo. Cuentan las cuatro esquinas
 * del suelo y las de arriba de las paredes que se ven desde ahí.
 */
export function frameRoom(
  layout: SpaceLayout,
  { azimuth, polar }: { azimuth: number; polar: number },
  camera: Pick<PerspectiveCamera, 'fov' | 'aspect'>,
): Framing {
  const back = new Vector3().setFromSphericalCoords(1, polar, azimuth);
  const right = new Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
  const up = new Vector3().crossVectors(back, right);
  const vertical = Math.tan(MathUtils.degToRad(camera.fov / 2)) * FILL;
  const horizontal = vertical * camera.aspect;
  const seen = new Set<Side>(
    SIDES.filter((side) => facesCamera(side, layout, { x: back.x * 100, z: back.z * 100 })),
  );
  const target = layout.height * CENTRE;
  const points: { x: number; y: number; z: number }[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const walls: Side[] = [sx < 0 ? 'left' : 'right', sz < 0 ? 'back' : 'front'];
      const tall = walls.some((side) => seen.has(side));
      for (const y of tall ? [-0.16, layout.height] : [-0.16]) {
        const point = new Vector3(
          sx * (layout.width / 2 + WALL),
          y - target,
          sz * (layout.depth / 2 + WALL),
        );
        points.push({ x: point.dot(right), y: point.dot(up), z: point.dot(back) });
      }
    }
  }
  // Un punto entra si |x - centro| <= (distancia - z) · tangente. Por cada eje, los dos puntos más
  // exigentes fijan la distancia; el centro queda en medio de ambos.
  const solve = (axis: 'x' | 'y', tangent: number) => {
    const high = Math.max(...points.map((point) => point[axis] + point.z * tangent));
    const low = Math.max(...points.map((point) => -point[axis] + point.z * tangent));
    return { distance: (high + low) / (2 * tangent), centre: (high - low) / 2 };
  };
  const across = solve('x', horizontal);
  const along = solve('y', vertical);
  return {
    distance: Math.max(across.distance, along.distance),
    right: across.centre,
    up: along.centre,
  };
}

const FRONTAL: Record<Side, number> = {
  back: 0.3,
  left: Math.PI / 2 - 0.35,
  front: Math.PI + 0.3,
  right: -Math.PI / 2 + 0.35,
};

/** Ángulo más cercano al actual desde el que se ve bien una pared; si ya se ve, no cambia. */
export function azimuthTowards(side: Side, azimuth: number): number {
  const turn = Math.PI * 2;
  const away = MathUtils.euclideanModulo(FRONTAL[side] - azimuth + Math.PI, turn) - Math.PI;
  return Math.abs(away) < 0.9 ? azimuth : azimuth + away;
}

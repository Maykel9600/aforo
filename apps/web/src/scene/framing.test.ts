import type { SpaceLayout } from '@aforo/contracts';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CENTRE, frameRoom } from './framing.js';
import { facesCamera, SIDES } from './geometry.js';

const room = (width: number, depth: number): SpaceLayout => ({
  version: 1,
  width,
  depth,
  height: 3,
  arrangements: [],
});

describe.each([
  [3.5, 3.2],
  [12, 10],
])('encuadre de una sala de %s × %s m', (width, depth) => {
  it.each([
    [0.55, 16 / 10],
    [2.4, 4 / 3],
    [-1.2, 0.7],
  ])('cabe entera y centrada con giro %s y proporción %s', (azimuth, aspect) => {
    const layout = room(width, depth);
    const camera = new PerspectiveCamera(30, aspect, 0.5, 500);
    const frame = frameRoom(layout, { azimuth, polar: 0.95 }, camera);
    const target = new Vector3(0, layout.height * CENTRE, 0);
    camera.position.setFromSphericalCoords(frame.distance, 0.95, azimuth).add(target);
    camera.lookAt(target);
    camera.translateX(frame.right);
    camera.translateY(frame.up);
    camera.updateMatrixWorld();
    // Las esquinas del suelo y las de arriba de las paredes que se ven desde ahí.
    const seen = SIDES.filter((side) => facesCamera(side, layout, camera.position));
    const corners = [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((z) => {
        const tall = seen.some((side) =>
          [x < 0 ? 'left' : 'right', z < 0 ? 'back' : 'front'].includes(side),
        );
        return (tall ? [0, layout.height] : [0]).map((y) =>
          new Vector3((x * width) / 2, y, (z * depth) / 2).project(camera),
        );
      }),
    );
    for (const { x, y } of corners) {
      expect(Math.abs(x)).toBeLessThan(1);
      expect(Math.abs(y)).toBeLessThan(1);
    }
    // Llena casi todo el encuadre en alguna dirección.
    const span = (values: number[]) => Math.max(...values) - Math.min(...values);
    expect(
      Math.max(span(corners.map(({ x }) => x)), span(corners.map(({ y }) => y))),
    ).toBeGreaterThan(1.5);
  });
});

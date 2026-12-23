import type { SpaceLayout } from '@aforo/contracts';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { frameRoom } from './framing.js';
import { Pace } from './pace.js';

export interface CameraGoal {
  azimuth: number;
  polar: number;
  /** 1 encuadra la sala entera; menos, se acerca. */
  zoom: number;
}
export const INITIAL_GOAL: CameraGoal = { azimuth: 0.55, polar: 0.95, zoom: 1 };

const LIMITS = { polar: [0.15, 1.42], zoom: [0.45, 1.25] } as const;
export function moveGoal(goal: CameraGoal, change: Partial<CameraGoal>): void {
  goal.azimuth += change.azimuth ?? 0;
  goal.polar = MathUtils.clamp(goal.polar + (change.polar ?? 0), ...LIMITS.polar);
  goal.zoom = MathUtils.clamp(goal.zoom * (change.zoom ?? 1), ...LIMITS.zoom);
}

/** Al entrar, la cámara llega desde un poco más arriba y más lejos. */
const ARRIVAL: CameraGoal = {
  azimuth: INITIAL_GOAL.azimuth + 0.22,
  polar: INITIAL_GOAL.polar - 0.2,
  zoom: 1.12,
};
const SPEED = 9;
/** Al señalar una pieza, la cámara se acerca a ella. */
const CLOSE = 0.66;
const SLOW_FRAME = 1 / 38;

/**
 * Lleva la cámara hacia su objetivo. El objetivo puede cambiar en cualquier momento, así que ningún
 * movimiento hay que esperarlo. Solo pide fotogramas mientras queda recorrido.
 */
export function CameraRig({
  goal,
  focus,
  close,
  layout,
  reducedMotion,
  arrives,
}: {
  goal: RefObject<CameraGoal>;
  focus: readonly [number, number, number];
  close: boolean;
  layout: SpaceLayout;
  reducedMotion: boolean;
  /** Entra con un pequeño recorrido en vez de aparecer ya en su sitio. */
  arrives: boolean;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const setDpr = useThree((state) => state.setDpr);
  const current = useRef({
    ...(reducedMotion || !arrives ? INITIAL_GOAL : ARRIVAL),
    close: close ? 1 : 0,
  });
  const look = useRef(new Vector3(...focus));
  const pace = useRef(new Pace());
  const slowFrames = useRef(0);
  const arrival = useRef(arrives ? 0 : 1);
  const [x, y, z] = focus;

  useEffect(() => {
    invalidate();
  }, [invalidate, x, y, z, close]);

  useFrame(({ camera, viewport }, delta) => {
    const now = current.current;
    const step = pace.current.step(delta);
    // La llegada es más lenta que la respuesta a los controles.
    arrival.current = Math.min(1, arrival.current + step / 1.1);
    const speed = MathUtils.lerp(3.2, SPEED, arrival.current);
    const approach = (from: number, to: number) =>
      reducedMotion ? to : MathUtils.damp(from, to, speed, step);
    now.azimuth = approach(now.azimuth, goal.current.azimuth);
    now.polar = approach(now.polar, goal.current.polar);
    now.zoom = approach(now.zoom, goal.current.zoom);
    now.close = approach(now.close, close ? 1 : 0);
    look.current.set(
      approach(look.current.x, x),
      approach(look.current.y, y),
      approach(look.current.z, z),
    );

    if (!(camera instanceof PerspectiveCamera)) return;
    const frame = frameRoom(layout, now, camera);
    const distance = frame.distance * now.zoom * MathUtils.lerp(1, CLOSE, now.close);
    // Al acercarse, el centro deja de ser el de la sala y pasa a ser la pieza.
    const pan = (1 - now.close) * MathUtils.clamp((now.zoom - 0.45) / 0.55, 0, 1);
    const target = look.current.clone();
    camera.position.setFromSphericalCoords(distance, now.polar, now.azimuth).add(target);
    camera.lookAt(target);
    camera.translateX(frame.right * pan);
    camera.translateY(frame.up * pan);

    const remaining =
      Math.abs(now.azimuth - goal.current.azimuth) +
      Math.abs(now.polar - goal.current.polar) +
      Math.abs(now.zoom - goal.current.zoom) +
      Math.abs(now.close - (close ? 1 : 0)) +
      look.current.distanceTo({ x, y, z });
    if (remaining < 0.001) {
      pace.current.rest();
      slowFrames.current = 0;
      return;
    }
    // Si el equipo no llega, se baja la resolución antes que la fluidez.
    slowFrames.current = delta > SLOW_FRAME && delta < 0.5 ? slowFrames.current + 1 : 0;
    if (slowFrames.current > 12 && viewport.dpr > 0.75) {
      setDpr(Math.max(0.75, viewport.dpr * 0.75));
      slowFrames.current = 0;
    }
    invalidate();
  });
  return null;
}

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  MathUtils,
  Plane,
  Vector3,
  type Camera,
  type Group,
  type Material,
  type MeshStandardMaterial,
  type WebGLRenderer,
} from 'three';
import { Pace } from './pace.js';

/** Todo lo que entra o sale lo hace por el suelo: lo que queda por debajo no se dibuja. */
export const ABOVE_FLOOR = [new Plane(new Vector3(0, 1, 0), 0)];
const HIGHLIGHT = '#c4552f';

/** Las sombras solo se recalculan cuando se mueve algo; girar la cámara no las cambia. */
export const refreshShadows = (gl: WebGLRenderer) => {
  gl.shadowMap.autoUpdate = false;
  gl.shadowMap.needsUpdate = true;
};

/**
 * Sube desde el suelo cuando `shown` lo pide y se hunde cuando no. Se puede cambiar de idea a mitad.
 * `onProgress` recibe 0 (oculto) a 1 (en su sitio).
 */
export function Rise({
  height,
  shown,
  reducedMotion,
  onProgress,
  onGone,
  children,
}: {
  height: number;
  shown: (camera: Camera) => boolean;
  reducedMotion: boolean;
  onProgress?: (progress: number) => void;
  onGone?: () => void;
  children: ReactNode;
}) {
  const group = useRef<Group>(null);
  const progress = useRef<number | null>(null);
  const pace = useRef(new Pace());
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
  }, [shown, invalidate]);
  useFrame(({ camera, gl }, delta) => {
    if (!group.current) return;
    const goal = shown(camera) ? 1 : 0;
    const from = progress.current;
    if (from === goal) return;
    let next = reducedMotion ? goal : MathUtils.damp(from ?? 0, goal, 8, pace.current.step(delta));
    if (Math.abs(next - goal) < 0.002) next = goal;
    progress.current = next;
    group.current.position.y = (next - 1) * height;
    group.current.visible = next > 0;
    onProgress?.(next);
    refreshShadows(gl);
    if (next === goal) {
      pace.current.rest();
      if (goal === 0) onGone?.();
    } else {
      invalidate();
    }
  });
  return (
    <group ref={group} visible={false}>
      {children}
    </group>
  );
}

/**
 * Copia de un material para una pieza: se recorta a ras de suelo y se ilumina al señalarla.
 * La copia comparte texturas y programa con el original, así que apenas cuesta.
 */
export function useMaterial(source: MeshStandardMaterial, glowing = false): MeshStandardMaterial {
  const glow = useRef(0);
  const pace = useRef(new Pace());
  const material = useMemo(() => {
    const copy = source.clone();
    copy.clippingPlanes = ABOVE_FLOOR;
    copy.emissive.set(HIGHLIGHT);
    copy.emissiveIntensity = 0;
    return copy;
  }, [source]);
  useDispose(material);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
  }, [glowing, invalidate]);
  useFrame((_, delta) => {
    const goal = glowing ? 1 : 0;
    if (glow.current === goal) return;
    const next = MathUtils.damp(glow.current, goal, 14, pace.current.step(delta));
    glow.current = Math.abs(next - goal) < 0.01 ? goal : next;
    // El color propio se apaga a la vez que se enciende el de aviso: sumados darían un tono sucio.
    material.color.setScalar(1 - 0.72 * glow.current);
    material.emissiveIntensity = 0.62 * glow.current;
    if (glow.current === goal) pace.current.rest();
    else invalidate();
  });
  return material;
}

export function useDispose(resource: Pick<Material, 'dispose'>) {
  useEffect(
    () => () => {
      resource.dispose();
    },
    [resource],
  );
}

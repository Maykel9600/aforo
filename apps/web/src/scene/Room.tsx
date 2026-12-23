import type { SpaceLayout } from '@aforo/contracts';
import { useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  Color,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Camera,
  type DirectionalLight,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { assetUrl, partsOf, useFurniture, type PieceName } from './assets.js';
import {
  facesCamera,
  floorGeometry,
  lengthOf,
  onWall,
  stretched,
  TURN,
  WALL,
  wallGeometry,
  windowsFor,
  type Side,
} from './geometry.js';
import { refreshShadows, Rise, useDispose, useMaterial } from './motion.js';

const INK = '#14211d';
const WHITE = '#f6f7f4';
/** Metros de suelo que cubre la textura. */
const FLOOR_TILE = 2.08;

/** Luz ambiente de un interior neutro. Se calcula al vuelo: no descarga nada. */
export function Ambience({ daylight }: { daylight: boolean }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    const generator = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = generator.fromScene(room, 0.04);
    scene.environment = target.texture;
    room.dispose();
    generator.dispose();
    invalidate();
    return () => {
      scene.environment = null;
      target.dispose();
    };
  }, [gl, scene, invalidate]);
  useEffect(() => {
    scene.environmentIntensity = daylight ? 0.62 : 0.5;
    invalidate();
  }, [scene, daylight, invalidate]);
  return (
    <hemisphereLight args={['#f4f8ff', '#e6d6bf', daylight ? 1.3 : 0.9]} position={[0, 1, 0]} />
  );
}

/**
 * Una sola luz con sombra. Con luz natural es el sol, que entra por las ventanas de la izquierda;
 * sin ella, una luz suave desde arriba.
 */
export function KeyLight({ layout, daylight }: { layout: SpaceLayout; daylight: boolean }) {
  // La sombra abarca la sala entera, techo incluido: lo que quedase fuera saldría iluminado.
  const radius = Math.hypot(layout.width / 2 + WALL, layout.depth / 2 + WALL, layout.height + 0.1);
  const light = useRef<DirectionalLight>(null);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const direction = daylight ? [-1.5, 1.42, -0.62] : [0.55, 1.9, 0.8];
  useEffect(() => {
    const camera = light.current?.shadow.camera;
    if (!camera) return;
    camera.left = camera.bottom = -radius;
    camera.right = camera.top = radius;
    camera.near = 0.1;
    camera.far = radius * 5;
    camera.updateProjectionMatrix();
    refreshShadows(gl);
    invalidate();
  }, [radius, daylight, gl, invalidate]);
  return (
    <directionalLight
      ref={light}
      position={[
        (direction[0] ?? 0) * radius,
        (direction[1] ?? 0) * radius,
        (direction[2] ?? 0) * radius,
      ]}
      color={daylight ? '#ffe6c4' : '#fff6ea'}
      intensity={daylight ? 4.2 : 2}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.025}
      shadow-radius={daylight ? 2.5 : 5}
    />
  );
}

export function Floor({ layout: { width, depth } }: { layout: SpaceLayout }) {
  const loaded = useLoader(TextureLoader, assetUrl('floor.webp'));
  const gl = useThree((state) => state.gl);
  const material = useMemo(() => {
    const map = loaded.clone();
    map.wrapS = map.wrapT = RepeatWrapping;
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    return new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.52 });
  }, [loaded, gl]);
  const geometry = useMemo(() => floorGeometry(width, depth, FLOOR_TILE), [width, depth]);
  useDispose(geometry);
  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material],
  );
  const outer = WALL * 2 + 0.06;
  return (
    <>
      <mesh geometry={geometry} material={material} receiveShadow />
      <mesh position={[width / 2, -0.081, depth / 2]}>
        <boxGeometry args={[width + outer, 0.16, depth + outer]} />
        <meshStandardMaterial color={INK} roughness={0.8} />
      </mesh>
    </>
  );
}

/** Impide que el sol entre por donde habría techo y pared. No se ve: solo hace sombra. */
export function SunBlocker({ layout }: { layout: SpaceLayout }) {
  const { width, depth, height } = layout;
  const material = useMemo(
    () => new MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    [],
  );
  const wall = useMemo(
    () => wallGeometry(depth, height, WALL, windowsFor(depth, height), { wall: WHITE, cut: INK }),
    [depth, height],
  );
  useDispose(material);
  useDispose(wall);
  return (
    <>
      <mesh
        geometry={wall}
        material={material}
        position={[0, 0, depth / 2]}
        rotation={[0, TURN.left, 0]}
        castShadow
      />
      <mesh material={material} position={[width / 2, height + 0.05, depth / 2]} castShadow>
        <boxGeometry args={[width + WALL * 2, 0.1, depth + WALL * 2]} />
      </mesh>
      <mesh material={material} position={[width / 2, height / 2, -WALL / 2]} castShadow>
        <boxGeometry args={[width + WALL * 2, height, WALL]} />
      </mesh>
    </>
  );
}

/** Pieza de Blender tal cual, colocada en la escena. */
export function Fixed({
  name,
  position,
  turn = 0,
  size,
}: {
  name: PieceName;
  position: readonly [number, number, number];
  turn?: number;
  /** Cuánto se estira respecto a su medida original. */
  size?: { x?: number; y?: number };
}) {
  const furniture = useFurniture();
  return (
    <group position={position} rotation={[0, turn, 0]}>
      {partsOf(furniture, name).map((part) => (
        <FixedPart key={part.material} part={part} x={size?.x} y={size?.y} />
      ))}
    </group>
  );
}
function FixedPart({
  part,
  x = 0,
  y = 0,
}: {
  part: ReturnType<typeof partsOf>[number];
  x?: number | undefined;
  y?: number | undefined;
}) {
  const { materials } = useFurniture();
  const source = materials.get(part.material);
  if (!source) throw new Error(`Falta el material ${part.material}`);
  const material = useMaterial(source);
  const geometry = useMemo(() => stretched(part.geometry, { x, y }), [part, x, y]);
  useDispose(geometry);
  return <mesh geometry={geometry} material={material} castShadow receiveShadow />;
}

/** Pared con lo que cuelga de ella. Si va a tapar la vista, se hunde en el suelo. */
export function Wall({
  side,
  layout,
  daylight,
  reducedMotion,
  children,
}: {
  side: Side;
  layout: SpaceLayout;
  daylight: boolean;
  reducedMotion: boolean;
  children?: ReactNode;
}) {
  const { width, depth, height } = layout;
  const length = lengthOf(layout, side);
  // Ventanas y puerta son orientativas: los datos dicen si hay luz natural, no dónde.
  const windows = useMemo(
    () => (side === 'left' && daylight ? windowsFor(length, height) : []),
    [side, daylight, length, height],
  );
  const geometry = useMemo(
    () =>
      wallGeometry(length, height, side === 'back' || side === 'front' ? WALL : 0, windows, {
        wall: WHITE,
        cut: INK,
      }),
    [length, height, side, windows],
  );
  useDispose(geometry);
  const base = useMemo(
    () =>
      new MeshStandardMaterial({ vertexColors: true, roughness: 0.94, color: new Color(1, 1, 1) }),
    [],
  );
  useDispose(base);
  const material = useMaterial(base);
  const shown = useMemo(
    () => (camera: Camera) => facesCamera(side, { ...layout, width, depth }, camera.position),
    [side, layout, width, depth],
  );
  return (
    <Rise height={height + 0.02} shown={shown} reducedMotion={reducedMotion}>
      <mesh
        geometry={geometry}
        material={material}
        position={onWall(layout, side, length / 2, 0)}
        rotation={[0, TURN[side], 0]}
        receiveShadow
      />
      {windows.map((hole) => (
        <Fixed
          key={hole.x}
          name="window"
          turn={TURN.left}
          position={onWall(
            layout,
            'left',
            length - hole.x - hole.width / 2,
            hole.y + hole.height / 2,
          )}
          size={{ x: hole.width - 1.5, y: hole.height - 2 }}
        />
      ))}
      {side === 'right' ? (
        <Fixed name="door" turn={TURN.right} position={onWall(layout, 'right', depth - 1.25, 0)} />
      ) : null}
      {children}
    </Rise>
  );
}

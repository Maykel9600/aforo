import type { FurnitureItem, SpaceLayout, SpaceView } from '@aforo/contracts';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { CanvasTexture, Color, MeshStandardMaterial, SRGBColorSpace } from 'three';
import type { FurnitureModel } from '../lib/layout.js';
import { partsOf, useFurniture, type PieceName } from './assets.js';
import { onWall, sideOf, slatGeometry, stretched, TURN } from './geometry.js';
import { ABOVE_FLOOR, useDispose, useMaterial } from './motion.js';

/** Medidas con las que se modelaron en Blender. */
const SCREEN = { width: 1.8, height: 1.0125 };
const BOARD = { width: 1.8, height: 1.1 };

export interface RoomInfo {
  name: string;
  capacity: number;
  equipment: SpaceView['equipment'];
}
interface Props {
  item: FurnitureItem;
  layout: SpaceLayout;
  info: RoomInfo;
  highlighted: FurnitureModel | null;
  onClick: (event: ThreeEvent<MouseEvent>) => void;
}

const has = ({ equipment }: RoomInfo, code: string) => equipment.some((one) => one.code === code);
export const isProjected = (info: RoomInfo) => has(info, 'projector') && !has(info, 'screen');

/** Lo que enseña la pantalla: el nombre de la sala y cuánta gente cabe. */
function useSlide({ name, capacity }: RoomInfo, projected: boolean) {
  const invalidate = useThree((state) => state.invalidate);
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [1024, 576];
    const made = new CanvasTexture(canvas);
    made.colorSpace = SRGBColorSpace;
    made.anisotropy = 4;
    return made;
  }, []);
  useDispose(texture);
  useEffect(() => {
    let current = true;
    const draw = () => {
      const canvas = texture.image;
      const context = canvas.getContext('2d');
      if (!current || !context) return;
      const { width, height } = canvas;
      context.fillStyle = projected ? '#f3f6f4' : '#0a4a3c';
      context.fillRect(0, 0, width, height);
      const font = (weight: number, size: number) =>
        `${weight} ${size}px 'Public Sans Variable', system-ui, sans-serif`;
      let size = 132;
      context.font = font(740, size);
      const widest = context.measureText(name).width;
      if (widest > width - 144) size *= (width - 144) / widest;
      context.font = font(740, size);
      context.textBaseline = 'alphabetic';
      context.fillStyle = projected ? '#14211d' : '#ffffff';
      context.fillText(name, 68, height - 158);
      context.font = font(520, 54);
      context.fillStyle = projected ? '#0c5a49' : '#bfe0d2';
      context.fillText(`Hasta ${capacity} personas`, 72, height - 74);
      texture.needsUpdate = true;
      invalidate();
    };
    draw();
    // Si la letra aún no había llegado, se repite con ella.
    void document.fonts.load("740 100px 'Public Sans Variable'").then(draw);
    return () => {
      current = false;
    };
  }, [texture, name, capacity, projected, invalidate]);
  return texture;
}

function Piece({
  name,
  glowing,
  position = [0, 0, 0],
  x = 0,
  y = 0,
}: {
  name: PieceName;
  glowing: boolean;
  position?: [number, number, number];
  x?: number;
  y?: number;
}) {
  const furniture = useFurniture();
  const [part] = partsOf(furniture, name);
  const source = furniture.materials.get('paint');
  if (!part || !source) throw new Error(`Falta el mueble ${name}`);
  const material = useMaterial(source, glowing);
  const geometry = useMemo(() => stretched(part.geometry, { x, y }), [part, x, y]);
  useDispose(geometry);
  return (
    <mesh geometry={geometry} material={material} position={position} castShadow receiveShadow />
  );
}

/** Pantalla o proyector, según lo que tenga la sala, con el resto del equipo que la acompaña. */
export function Screen({ item, layout, info, highlighted, onClick }: Props) {
  const projected = isProjected(info);
  const slide = useSlide(info, projected);
  const glowing = highlighted === 'screen';
  const { width } = item;
  const height = (width * 9) / 16;
  const centre = Math.max(1.55, height / 2 + 0.72);
  const side = sideOf(item.rotation);
  const along = side === 'back' || side === 'front' ? item.x : item.z;
  const [x, y] = [width - SCREEN.width, height - SCREEN.height];
  const image = useMemo(
    () =>
      new MeshStandardMaterial({
        color: new Color(0, 0, 0),
        clippingPlanes: ABOVE_FLOOR,
        roughness: projected ? 0.9 : 0.25,
        emissive: new Color(1, 1, 1),
        emissiveMap: slide,
        emissiveIntensity: projected ? 0.92 : 1,
      }),
    [slide, projected],
  );
  useDispose(image);
  return (
    <group
      position={onWall(layout, side, along, centre)}
      rotation={[0, TURN[side], 0]}
      onClick={onClick}
    >
      <group position={[0, 0, 0.028]}>
        <Piece name={projected ? 'projection' : 'screen'} glowing={glowing} x={x} y={y} />
        <mesh position={[0, 0, projected ? 0.0545 : 0.0635]} material={image}>
          <planeGeometry args={[width, height]} />
        </mesh>
        {has(info, 'videoconference') ? (
          <Piece name="camera" glowing={glowing} position={[0, -height / 2 - 0.09, 0]} />
        ) : null}
        {projected ? (
          <Piece name="projector" glowing={glowing} position={[0, height / 2 + 0.24, 0]} />
        ) : null}
      </group>
      {has(info, 'sound')
        ? [-1, 1].map((end) => (
            <Piece
              key={end}
              name="speaker"
              glowing={glowing}
              position={[end * (width / 2 + 0.95), 0.25, 0]}
            />
          ))
        : null}
    </group>
  );
}

export function Whiteboard({ item, layout, highlighted, onClick }: Props) {
  const side = sideOf(item.rotation);
  const along = side === 'back' || side === 'front' ? item.x : item.z;
  const height = Math.min(1.2, item.width * 0.6);
  return (
    <group
      position={onWall(layout, side, along, 1.55)}
      rotation={[0, TURN[side], 0]}
      onClick={onClick}
    >
      <Piece
        name="board"
        glowing={highlighted === 'whiteboard'}
        x={item.width - BOARD.width}
        y={height - BOARD.height}
      />
    </group>
  );
}

/** Listones de roble detrás de la pantalla: centran la vista en la pared principal. */
export function SlatPanel({ item, layout }: { item: FurnitureItem; layout: SpaceLayout }) {
  const { materials } = useFurniture();
  const oak = materials.get('oak');
  if (!oak) throw new Error('Falta el material oak');
  const material = useMaterial(oak);
  const width = Math.min(layout.width, item.width + 1.1);
  // De lejos, unos listones finos harían aguas: en las salas grandes son más anchos.
  const pitch = Math.max(0.065, layout.width * 0.0105);
  const geometry = useMemo(
    () => slatGeometry(width, layout.height, pitch, 1 / 1.2),
    [width, layout.height, pitch],
  );
  useDispose(geometry);
  const side = sideOf(item.rotation);
  const along = side === 'back' || side === 'front' ? item.x : item.z;
  return (
    <mesh
      geometry={geometry}
      material={material}
      position={onWall(layout, side, along, 0)}
      rotation={[0, TURN[side], 0]}
      receiveShadow
    />
  );
}

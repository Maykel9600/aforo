import type { FurnitureItem, SpaceLayout } from '@aforo/contracts';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CanvasTexture,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Mesh,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Arrangement, FurnitureModel } from '../lib/layout.js';
import { partsOf, useFurniture, type MaterialName } from './assets.js';
import { stretched } from './geometry.js';
import { refreshShadows, Rise, useMaterial } from './motion.js';
import { Pace } from './pace.js';

/** Medidas con las que se modelaron en Blender: el plano manda y el mueble se ajusta. */
const CHAIR_WIDTH = 0.5;
const PLANT_WIDTH = 0.6;
const TABLE = { width: 2, depth: 1, height: 0.742, oakPerMetre: 1 / 1.2 };

type Select = (model: FurnitureModel) => void;
interface PieceProps {
  highlighted: FurnitureModel | null;
  onSelect: Select;
  reducedMotion: boolean;
}

/** Un toque selecciona; arrastrar para girar, no. */
export const select =
  (onSelect: Select, model: FurnitureModel) => (event: ThreeEvent<MouseEvent>) => {
    // Lo que se ha hundido en el suelo sigue ahí, pero nadie lo ve.
    for (let object: Object3D | null = event.eventObject; object; object = object.parent) {
      if (!object.visible) return;
    }
    event.stopPropagation();
    if (event.delta <= 6) onSelect(model);
  };

/** Mancha suave que hace de sombra de contacto: une cada mueble con el suelo. */
function useContact(opacity: number): MeshBasicMaterial {
  const material = useMemo(() => {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    const pixels = context?.createImageData(size, size);
    if (context && pixels) {
      const fade = (value: number) => MathUtils.smoothstep(1 - Math.abs(value), 0, 0.75);
      for (let i = 0; i < size * size; i++) {
        const x = (((i % size) + 0.5) / size) * 2 - 1;
        const y = ((Math.floor(i / size) + 0.5) / size) * 2 - 1;
        pixels.data[i * 4 + 3] = 255 * fade(x) * fade(y);
      }
      context.putImageData(pixels, 0, 0);
    }
    return new MeshBasicMaterial({
      map: new CanvasTexture(canvas),
      color: '#1a120a',
      transparent: true,
      depthWrite: false,
      opacity,
    });
  }, [opacity]);
  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material],
  );
  return material;
}
const FLAT = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

const chairsOf = ({ items }: Arrangement) =>
  items.filter(({ model }) => model === 'chair' || model === 'armchair');

interface Seat {
  x: number;
  z: number;
  lift: number;
  rotation: number;
  scale: number;
  /** Segundos que faltan para que salga: no arrancan todas a la vez. */
  wait: number;
}

/**
 * Todas las sillas en una sola llamada de dibujo. Al cambiar de distribución se levantan, van a su
 * sitio y se posan, en oleada desde la pantalla. Si se cambia a mitad, siguen desde donde están.
 */
export function Chairs({
  layout,
  arrangement,
  highlighted,
  onSelect,
  reducedMotion,
}: PieceProps & { layout: SpaceLayout; arrangement: Arrangement }) {
  const furniture = useFurniture();
  const [part] = partsOf(furniture, 'chair');
  const paint = furniture.materials.get('paint');
  if (!part || !paint) throw new Error('El modelo de la silla no tiene la forma esperada');
  const material = useMaterial(paint, highlighted === 'chair' || highlighted === 'armchair');
  const contact = useContact(0.5);
  const capacity = Math.max(1, ...layout.arrangements.map((option) => chairsOf(option).length));
  const targets = useMemo(() => chairsOf(arrangement), [arrangement]);
  const mesh = useRef<InstancedMesh>(null);
  const shade = useRef<InstancedMesh>(null);
  const seats = useRef<Seat[]>([]);
  const settled = useRef(false);
  const pace = useRef(new Pace());
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    settled.current = false;
    seats.current.forEach((seat, i) => {
      seat.wait = Math.min(i * 0.007, 0.28);
    });
    // El efecto puede llegar después del fotograma que pidió React: hace falta otro.
    invalidate();
  }, [targets, invalidate]);

  useFrame(({ gl }, delta) => {
    if (!mesh.current || !shade.current || settled.current) return;
    const step = pace.current.step(delta);
    const pose = new Object3D();
    let moving = false;
    for (let i = 0; i < capacity; i++) {
      const target = targets[i];
      const from = seats.current[i];
      const goal: Seat = {
        x: target?.x ?? from?.x ?? 0,
        z: target?.z ?? from?.z ?? 0,
        lift: 0,
        rotation: MathUtils.degToRad(target?.rotation ?? 0),
        scale: target ? target.width / CHAIR_WIDTH : 0,
        wait: 0,
      };
      let next = goal;
      // La primera vez aparecen ya colocadas.
      if (from && !reducedMotion) {
        const wait = Math.max(0, from.wait - step);
        if (wait > 0) {
          next = { ...from, wait };
          moving = true;
        } else {
          const away = Math.hypot(goal.x - from.x, goal.z - from.z);
          next = {
            x: MathUtils.damp(from.x, goal.x, 6.5, step),
            z: MathUtils.damp(from.z, goal.z, 6.5, step),
            // Cuanto más lejos va, más se levanta; al llegar, se posa.
            lift: MathUtils.damp(from.lift, Math.min(0.85, away * 0.75), 13, step),
            rotation: MathUtils.damp(from.rotation, goal.rotation, 6.5, step),
            scale: MathUtils.damp(from.scale, goal.scale, 10, step),
            wait: 0,
          };
          const rest =
            Math.abs(next.x - goal.x) +
            Math.abs(next.z - goal.z) +
            next.lift +
            Math.abs(next.rotation - goal.rotation) +
            Math.abs(next.scale - goal.scale);
          if (rest < 0.004) next = goal;
          else moving = true;
        }
      }
      seats.current[i] = next;
      pose.position.set(next.x, next.lift, next.z);
      pose.rotation.y = next.rotation;
      pose.scale.setScalar(next.scale);
      pose.updateMatrix();
      mesh.current.setMatrixAt(i, pose.matrix);
      // En el aire, la sombra se encoge.
      pose.position.y = 0.004;
      pose.scale.setScalar(next.scale * 0.86 * Math.max(0, 1 - next.lift * 1.3));
      pose.updateMatrix();
      shade.current.setMatrixAt(i, pose.matrix);
    }
    mesh.current.instanceMatrix.needsUpdate = true;
    shade.current.instanceMatrix.needsUpdate = true;
    refreshShadows(gl);
    if (moving) {
      invalidate();
    } else {
      settled.current = true;
      pace.current.rest();
      // El puntero usa esta esfera.
      mesh.current.computeBoundingSphere();
    }
  });

  return (
    <>
      <instancedMesh
        ref={mesh}
        args={[part.geometry, material, capacity]}
        frustumCulled={false}
        castShadow
        receiveShadow
        onClick={select(onSelect, 'chair')}
      />
      <instancedMesh ref={shade} args={[FLAT, contact, capacity]} frustumCulled={false} />
    </>
  );
}

/** Mesas de más de esta longitud se montan con varias, como en una sala de verdad. */
const LONGEST = { table: 2.6, desk: 1.8 };

/** Une todas las mesas de una distribución: dos mallas, por muchas que haya. */
function useTables(items: readonly FurnitureItem[]) {
  const furniture = useFurniture();
  const built = useMemo(() => {
    const byMaterial = new Map<MaterialName, BufferGeometry[]>();
    const spots: Matrix4[] = [];
    const up = new Vector3(0, 1, 0);
    for (const item of items) {
      const turn = new Quaternion().setFromAxisAngle(up, MathUtils.degToRad(item.rotation));
      const count = Math.ceil(item.width / LONGEST[item.model === 'table' ? 'table' : 'desk']);
      const width = item.width / count;
      for (const { material, geometry } of partsOf(furniture, 'table')) {
        const one = stretched(
          geometry,
          { x: width - 0.006 - TABLE.width, z: item.depth - TABLE.depth },
          material === 'oak' ? TABLE.oakPerMetre : 0,
        );
        for (let i = 0; i < count; i++) {
          const offset = new Vector3((i - (count - 1) / 2) * width, 0, 0).applyQuaternion(turn);
          const copy = one.clone();
          copy.applyMatrix4(
            new Matrix4().compose(
              offset.add(new Vector3(item.x, 0, item.z)),
              turn,
              new Vector3(1, 1, 1),
            ),
          );
          const list = byMaterial.get(material) ?? [];
          list.push(copy);
          byMaterial.set(material, list);
        }
        one.dispose();
      }
      spots.push(
        new Matrix4().compose(
          new Vector3(item.x, 0.003, item.z),
          turn,
          new Vector3(item.width + 0.5, 1, item.depth + 0.5),
        ),
      );
    }
    const merge = (name: MaterialName) => {
      const parts = byMaterial.get(name) ?? [];
      const merged = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      return merged;
    };
    const shade = mergeGeometries(spots.map((spot) => FLAT.clone().applyMatrix4(spot)));
    return { paint: merge('paint'), oak: merge('oak'), shade };
  }, [items, furniture]);
  useEffect(
    () => () => {
      for (const geometry of Object.values(built)) geometry.dispose();
    },
    [built],
  );
  return built;
}

function TableSet({
  items,
  present,
  onGone,
  highlighted,
  onSelect,
  reducedMotion,
}: PieceProps & { items: readonly FurnitureItem[]; present: boolean; onGone: () => void }) {
  const { materials } = useFurniture();
  const [paint, oak] = [materials.get('paint'), materials.get('oak')];
  if (!paint || !oak) throw new Error('Faltan los materiales de la mesa');
  const model = items[0]?.model ?? 'table';
  const frame = useMaterial(paint, highlighted === model);
  const top = useMaterial(oak, highlighted === model);
  const contact = useContact(0.42);
  const { paint: legs, oak: board, shade } = useTables(items);
  const shadow = useRef<Mesh>(null);
  const shown = useMemo(() => () => present, [present]);
  return (
    <>
      <Rise
        height={TABLE.height + 0.02}
        shown={shown}
        reducedMotion={reducedMotion}
        onGone={onGone}
        onProgress={(progress) => {
          contact.opacity = 0.42 * progress ** 3;
          if (shadow.current) shadow.current.visible = progress > 0;
        }}
      >
        <group onClick={select(onSelect, model)}>
          <mesh geometry={legs} material={frame} castShadow receiveShadow />
          <mesh geometry={board} material={top} castShadow receiveShadow />
        </group>
      </Rise>
      <mesh ref={shadow} geometry={shade} material={contact} visible={false} />
    </>
  );
}

const tablesOf = ({ items }: Arrangement) =>
  items.filter(({ model }) => model === 'table' || model === 'desk');

/** Mesas de la distribución elegida. Las de la anterior se hunden mientras suben las nuevas. */
export function Tables({ arrangement, ...rest }: PieceProps & { arrangement: Arrangement }) {
  const [sets, setSets] = useState<readonly Arrangement[]>([arrangement]);
  if (!sets.includes(arrangement)) setSets([...sets, arrangement]);
  return sets.map((set) => {
    const items = tablesOf(set);
    if (items.length === 0) return null;
    return (
      <TableGroup
        key={set.key}
        set={set}
        present={set === arrangement}
        onGone={() => {
          setSets((current) => current.filter((one) => one !== set));
        }}
        {...rest}
      />
    );
  });
}
function TableGroup({
  set,
  ...rest
}: PieceProps & { set: Arrangement; present: boolean; onGone: () => void }) {
  const items = useMemo(() => tablesOf(set), [set]);
  return <TableSet items={items} {...rest} />;
}

export function Plant({
  item,
  highlighted,
  onSelect,
}: Omit<PieceProps, 'reducedMotion'> & { item: FurnitureItem }) {
  const furniture = useFurniture();
  const [part] = partsOf(furniture, 'plant');
  const foliage = furniture.materials.get('foliage');
  if (!part || !foliage) throw new Error('Falta la planta');
  const material = useMaterial(foliage, highlighted === 'plant');
  const contact = useContact(0.5);
  const scale = item.width / PLANT_WIDTH;
  return (
    <group
      position={[item.x, 0, item.z]}
      rotation={[0, 0.6, 0]}
      scale={scale}
      onClick={select(onSelect, 'plant')}
    >
      <mesh geometry={part.geometry} material={material} castShadow receiveShadow />
      <mesh geometry={FLAT} material={contact} position={[0, 0.004, 0]} scale={[0.62, 1, 0.62]} />
    </group>
  );
}

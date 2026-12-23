import { useLoader } from '@react-three/fiber';
import {
  BufferAttribute,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  type BufferGeometry,
  type Texture,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

const files = import.meta.glob<string>('./models/*', {
  eager: true,
  query: '?url',
  import: 'default',
});
const byName = new Map(
  Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]),
);
export const assetUrl = (name: string): string => {
  const url = byName.get(name);
  if (!url) throw new Error(`Falta el recurso 3D ${name}`);
  return url;
};

// Un .gltf cita sus archivos por el nombre original; aquí se cambian por los que llevan hash.
const manager = new LoadingManager();
manager.setURLModifier((url) => byName.get(url.slice(url.lastIndexOf('/') + 1)) ?? url);
const gltfLoader = new GLTFLoader(manager);

export type PieceName =
  | 'chair'
  | 'table'
  | 'plant'
  | 'door'
  | 'screen'
  | 'projection'
  | 'projector'
  | 'camera'
  | 'speaker'
  | 'board'
  | 'window';
/** Los tres materiales que salen de Blender: `paint` lleva todos los colores en una paleta. */
export type MaterialName = 'paint' | 'oak' | 'foliage';
export interface Part {
  material: MaterialName;
  geometry: BufferGeometry;
}
export interface Furniture {
  pieces: ReadonlyMap<PieceName, readonly Part[]>;
  materials: ReadonlyMap<MaterialName, MeshStandardMaterial>;
}

/** Pasa la geometría cuantizada a metros, para poder estirarla y unirla con otras. */
function inMetres(mesh: Mesh): BufferGeometry {
  const geometry = mesh.geometry.clone();
  for (const name of ['position', 'normal', 'uv']) {
    const source = geometry.getAttribute(name);
    const values = new Float32Array(source.count * source.itemSize);
    for (let i = 0; i < source.count; i++) {
      for (let k = 0; k < source.itemSize; k++) {
        values[i * source.itemSize + k] = source.getComponent(i, k);
      }
    }
    geometry.setAttribute(name, new BufferAttribute(values, source.itemSize));
  }
  return geometry.applyMatrix4(mesh.matrixWorld);
}

const ready = new WeakMap<GLTF, Furniture>();
function prepare(gltf: GLTF): Furniture {
  gltf.scene.updateMatrixWorld(true);
  const pieces = new Map<PieceName, Part[]>();
  const materials = new Map<MaterialName, MeshStandardMaterial>();
  gltf.scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const mesh = object as Mesh;
    const { material } = mesh;
    if (!(material instanceof MeshStandardMaterial)) return;
    if (material.name !== 'oak') {
      for (const map of [material.map, material.metalnessMap, material.roughnessMap]) {
        exactColours(map);
      }
    }
    materials.set(material.name as MaterialName, material);
    // Con dos materiales, el cargador crea un grupo con el nombre del mueble y dos mallas dentro.
    const owner = object.parent === gltf.scene ? object : object.parent;
    const name = owner?.name as PieceName;
    const parts = pieces.get(name) ?? [];
    parts.push({ material: material.name as MaterialName, geometry: inMetres(mesh) });
    pieces.set(name, parts);
  });
  return { pieces, materials };
}

/** La paleta son casillas de color: promediarlas mezclaría muebles distintos. */
function exactColours(texture: Texture | null) {
  if (!texture) return;
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = NearestFilter;
}

/** Muebles y materiales, compartidos por toda la escena. */
export function useFurniture(): Furniture {
  const gltf = useLoader(gltfLoader, assetUrl('furniture.gltf'));
  let furniture = ready.get(gltf);
  if (!furniture) {
    furniture = prepare(gltf);
    ready.set(gltf, furniture);
  }
  return furniture;
}

export function partsOf(furniture: Furniture, name: PieceName): readonly Part[] {
  const parts = furniture.pieces.get(name);
  if (!parts) throw new Error(`Falta el mueble ${name}`);
  return parts;
}

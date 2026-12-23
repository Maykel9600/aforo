import type { FurnitureItem, SpaceLayout, SpaceView } from '@aforo/contracts';

export type Arrangement = SpaceLayout['arrangements'][number];
export type FurnitureModel = FurnitureItem['model'];

export const ARRANGEMENT_NAMES: Record<Arrangement['key'], string> = {
  meeting: 'Reunión',
  theatre: 'Teatro',
  classroom: 'Aula',
  open: 'Diáfana',
};

const number = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
export const metres = (value: number): string => number.format(value);
export const formatSize = ({ width, depth }: { width: number; depth: number }): string =>
  `${metres(width)} × ${metres(depth)} m`;

export interface FurnitureGroup {
  model: FurnitureModel;
  title: string;
  detail: string;
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Qué hay en una distribución, en palabras. La usan el plano, la escena 3D y los lectores. */
export function describeArrangement(
  { items }: Arrangement,
  equipment: SpaceView['equipment'],
): FurnitureGroup[] {
  const byModel = Map.groupBy(items, ({ model }) => model);
  const display = equipment.find(({ code }) => code === 'projector' || code === 'screen');
  const describe: Record<FurnitureModel, (group: FurnitureItem[]) => [string, string]> = {
    screen: ([item]) => [
      display?.name ?? 'Pantalla',
      `${metres(item?.width ?? 0)} m de ancho, en la pared del fondo`,
    ],
    whiteboard: ([item]) => ['Pizarra', `${metres(item?.width ?? 0)} m de ancho`],
    table: (group) => [
      count(group.length, 'mesa', 'mesas'),
      group.map((item) => formatSize(item)).join(', '),
    ],
    desk: (group) => [
      // Con pasillo central, cada fila son dos mesas.
      count(new Set(group.map(({ z }) => z)).size, 'fila de mesas', 'filas de mesas'),
      `Fondo de ${metres(group[0]?.depth ?? 0)} m para escribir`,
    ],
    chair: (group) => [
      count(group.length, 'silla', 'sillas'),
      byModel.has('table') ? 'Alrededor de la mesa' : 'Mirando a la pantalla',
    ],
    armchair: (group) => [count(group.length, 'butaca', 'butacas'), 'Para descansar'],
    plant: (group) => [count(group.length, 'planta', 'plantas'), 'Junto a la pared'],
  };
  return [...byModel].map(([model, group]) => {
    const [title, detail] = describe[model](group);
    return { model, title, detail };
  });
}

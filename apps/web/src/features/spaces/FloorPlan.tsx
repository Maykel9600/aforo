import type { FurnitureItem, SpaceLayout } from '@aforo/contracts';
import type { Arrangement, FurnitureModel } from '../../lib/layout.js';

function Piece({ item, active }: { item: FurnitureItem; active: boolean }) {
  const { model, x, z, rotation, width, depth } = item;
  const fill = active ? 'fill-blush stroke-clay' : 'fill-white stroke-ink';
  return (
    <g transform={`translate(${x} ${z}) rotate(${-rotation})`} strokeWidth={0.03} className={fill}>
      {model === 'plant' ? (
        <circle r={width / 2} className={active ? '' : 'fill-mint'} />
      ) : (
        <rect
          x={-width / 2}
          y={-depth / 2}
          width={width}
          height={depth}
          rx={model === 'chair' || model === 'armchair' ? 0.12 : 0.04}
          className={model === 'screen' && !active ? 'fill-ink' : ''}
        />
      )}
      {model === 'chair' || model === 'armchair' ? (
        // Respaldo: indica hacia dónde mira la silla.
        <rect
          x={-width / 2}
          y={-depth / 2}
          width={width}
          height={0.1}
          rx={0.05}
          className={active ? 'fill-clay' : 'fill-ink'}
        />
      ) : null}
    </g>
  );
}

/** Plano de la sala visto desde arriba. Su descripción en texto va aparte, en la lista de piezas. */
export function FloorPlan({
  layout,
  arrangement,
  highlighted,
  label,
}: {
  layout: SpaceLayout;
  arrangement: Arrangement;
  highlighted: FurnitureModel | null;
  label: string;
}) {
  const margin = 0.35;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-margin} ${-margin} ${layout.width + margin * 2} ${layout.depth + margin * 2}`}
      className="size-full"
    >
      <rect
        width={layout.width}
        height={layout.depth}
        strokeWidth={0.12}
        className="fill-mint/50 stroke-ink"
      />
      {arrangement.items.map((item) => (
        <Piece key={item.id} item={item} active={item.model === highlighted} />
      ))}
    </svg>
  );
}

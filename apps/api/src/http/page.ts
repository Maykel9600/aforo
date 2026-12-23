import type { Page } from '@aforo/contracts';

/** Recibe `limit + 1` filas: la sobrante solo indica que hay otra página. */
export function toPage<Row, Item extends { id: string }>(
  rows: Row[],
  limit: number,
  toItem: (row: Row) => Item,
): Page<Item> {
  const items = rows.slice(0, limit).map(toItem);
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
}

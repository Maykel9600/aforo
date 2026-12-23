import { z } from 'zod';

export const furnitureModels = [
  'table',
  'desk',
  'chair',
  'armchair',
  'screen',
  'whiteboard',
  'plant',
] as const;

const metres = z.number().positive().max(100);

const furnitureItem = z.strictObject({
  id: z.string().min(1).max(40),
  model: z.enum(furnitureModels),
  /** Centro de la pieza, en metros desde la esquina noroeste. */
  x: z.number().nonnegative(),
  z: z.number().nonnegative(),
  rotation: z.number().min(0).lt(360),
  width: metres,
  depth: metres,
});

/** Plano de una sala. Alimenta tanto la escena 3D como el plano SVG accesible. */
export const spaceLayoutSchema = z
  .strictObject({
    version: z.literal(1),
    width: metres,
    depth: metres,
    height: metres,
    arrangements: z
      .array(
        z.strictObject({
          key: z.enum(['meeting', 'theatre', 'classroom', 'open']),
          items: z.array(furnitureItem).max(400),
        }),
      )
      .min(1),
  })
  .superRefine((layout, ctx) => {
    layout.arrangements.forEach((arrangement, a) => {
      const ids = new Set<string>();
      arrangement.items.forEach((item, i) => {
        const path = ['arrangements', a, 'items', i];
        if (item.x > layout.width || item.z > layout.depth) {
          ctx.addIssue({ code: 'custom', path, message: 'La pieza está fuera de la sala' });
        }
        if (ids.has(item.id)) {
          ctx.addIssue({
            code: 'custom',
            path: [...path, 'id'],
            message: 'Identificador repetido',
          });
        }
        ids.add(item.id);
      });
    });
  });

export type SpaceLayout = z.infer<typeof spaceLayoutSchema>;
export type FurnitureItem = z.infer<typeof furnitureItem>;

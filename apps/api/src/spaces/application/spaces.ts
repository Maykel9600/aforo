import type { Page, SpaceDetailView, SpaceView, SpacesQuery } from '@aforo/contracts';
import { schema, type Database } from '@aforo/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, gte, isNull, sql } from 'drizzle-orm';
import { toPage } from '../../http/page.js';
import { AppError } from '../../http/problem.js';
import { DATABASE } from '../../tokens.js';

const { equipment, spaceEquipment, spaces, venues } = schema;

const SPACE_COLUMNS = {
  id: spaces.id,
  venueId: spaces.venueId,
  slug: spaces.slug,
  name: spaces.name,
  description: spaces.description,
  capacity: spaces.capacity,
  minMinutes: spaces.minMinutes,
  maxMinutes: spaces.maxMinutes,
  bufferMinutes: spaces.bufferMinutes,
  freeCancellationHours: spaces.freeCancellationHours,
  size: sql<SpaceView['size']>`json_build_object(
    'width', ${spaces.layout}->'width', 'depth', ${spaces.layout}->'depth')`,
  equipment: sql<SpaceView['equipment']>`coalesce((
    SELECT json_agg(json_build_object('code', e.code, 'name', e.name) ORDER BY e.name)
    FROM ${spaceEquipment} se JOIN ${equipment} e ON e.id = se.equipment_id
    WHERE se.space_id = ${spaces.id}), '[]')`,
};

const inOpenVenue = and(eq(venues.id, spaces.venueId), isNull(venues.deletedAt));

@Injectable()
export class Spaces {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async list(query: SpacesQuery): Promise<Page<SpaceView>> {
    const { venueId, minCapacity, equipment: codes, cursor, limit } = query;
    const rows = await this.db
      .select(SPACE_COLUMNS)
      .from(spaces)
      .innerJoin(venues, inOpenVenue)
      .where(
        and(
          isNull(spaces.deletedAt),
          venueId === undefined ? undefined : eq(spaces.venueId, venueId),
          minCapacity === undefined ? undefined : gte(spaces.capacity, minCapacity),
          cursor === undefined ? undefined : gt(spaces.id, cursor),
          // Debe tener todo lo pedido, no solo alguna cosa.
          codes === undefined
            ? undefined
            : sql`(SELECT count(*) FROM ${spaceEquipment} se
                   JOIN ${equipment} e ON e.id = se.equipment_id
                   WHERE se.space_id = ${spaces.id}
                     AND e.code IN ${codes}) = ${codes.length}`,
        ),
      )
      .orderBy(asc(spaces.id))
      .limit(limit + 1);
    return toPage(rows, limit, (row) => row);
  }

  async get(id: string): Promise<SpaceDetailView> {
    const [row] = await this.db
      .select({
        ...SPACE_COLUMNS,
        layout: spaces.layout,
        venue: { id: venues.id, name: venues.name, timezone: venues.timezone },
      })
      .from(spaces)
      .innerJoin(venues, inOpenVenue)
      .where(and(eq(spaces.id, id), isNull(spaces.deletedAt)));
    if (!row) throw new AppError('not_found');
    return row;
  }
}

import type pg from 'pg';

/** Cada consulta devuelve las filas que incumplen la regla: lo correcto es ninguna. */
const ALWAYS = {
  'ocupaciones activas que se solapan': `
    SELECT a.id FROM occupancies a JOIN occupancies b
      ON a.space_id = b.space_id AND a.id < b.id AND a.blocked && b.blocked
    WHERE a.status = 'active' AND b.status = 'active'`,
  'plazas que no cuadran con reservas y ofertas': `
    SELECT e.id FROM events e WHERE e.seats_taken <>
      coalesce((SELECT sum(seats) FROM bookings WHERE event_id = e.id AND status = 'confirmed'), 0) +
      coalesce((SELECT sum(seats) FROM waitlist_entries WHERE event_id = e.id AND status = 'offered'), 0)`,
  'reservas de sala sin su ocupación, o canceladas que la conservan': `
    SELECT b.id FROM bookings b JOIN occupancies o ON o.id = b.occupancy_id
    WHERE (b.status = 'confirmed') <> (o.status = 'active') OR o.kind <> 'booking'
       OR o.during <> tstzrange(b.starts_at, b.ends_at)`,
  'retenciones sin oferta': `
    SELECT o.id FROM occupancies o WHERE o.kind = 'hold' AND o.status = 'active' AND NOT EXISTS (
      SELECT 1 FROM waitlist_entries w WHERE w.offered_occupancy_id = o.id
        AND w.status = 'offered' AND w.wanted = o.during AND w.offer_expires_at = o.expires_at)`,
  'ofertas de sala sin retención': `
    SELECT w.id FROM waitlist_entries w WHERE w.space_id IS NOT NULL AND w.status = 'offered'
      AND NOT EXISTS (SELECT 1 FROM occupancies o WHERE o.id = w.offered_occupancy_id
        AND o.kind = 'hold' AND o.status = 'active')`,
  'reservas de evento repetidas o en un evento cancelado': `
    SELECT b.event_id FROM bookings b JOIN events e ON e.id = b.event_id
    WHERE b.status = 'confirmed' GROUP BY b.event_id, b.user_id, e.status
    HAVING count(*) > 1 OR e.status = 'cancelled'`,
  'reservas sin exactamente un registro de auditoría': `
    SELECT b.id FROM bookings b LEFT JOIN audit_log a
      ON a.entity = 'booking' AND a.entity_id = b.id AND a.action = 'booking.created'
    GROUP BY b.id HAVING count(a.id) <> 1`,
};

/** Solo se exige tras un barrido: hasta entonces puede haber ofertas vencidas. */
const AFTER_SWEEP = {
  'plazas libres con alguien esperándolas': `
    SELECT w.id FROM waitlist_entries w JOIN events e ON e.id = w.event_id
      JOIN occupancies o ON o.id = e.occupancy_id
    WHERE w.status = 'waiting' AND lower(o.during) > $1::timestamptz
      AND e.seats_taken + w.seats <= e.capacity`,
  'salas libres con alguien esperándolas': `
    SELECT w.id FROM waitlist_entries w JOIN spaces s ON s.id = w.space_id
    WHERE w.status = 'waiting' AND lower(w.wanted) > $1::timestamptz AND NOT EXISTS (
      SELECT 1 FROM occupancies o WHERE o.space_id = w.space_id AND o.status = 'active'
        AND o.blocked && tstzrange(lower(w.wanted),
              upper(w.wanted) + make_interval(mins => s.buffer_minutes)))`,
  'ofertas vencidas sin cerrar': `
    SELECT id FROM waitlist_entries WHERE status = 'offered' AND offer_expires_at <= $1::timestamptz`,
};

export async function findViolations(pool: pg.Pool, sweptAt?: Date): Promise<string[]> {
  const checks: [string, string, unknown[]][] = [
    ...Object.entries(ALWAYS).map(([name, sql]): [string, string, unknown[]] => [name, sql, []]),
    ...(sweptAt
      ? Object.entries(AFTER_SWEEP).map(([name, sql]): [string, string, unknown[]] => [
          name,
          sql,
          [sweptAt],
        ])
      : []),
  ];
  const results = await Promise.all(
    checks.map(async ([name, sql, values]) => {
      const { rowCount } = await pool.query(sql, values);
      return rowCount ? [`${name}: ${String(rowCount)}`] : [];
    }),
  );
  return results.flat();
}

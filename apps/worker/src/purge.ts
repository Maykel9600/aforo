import type pg from 'pg';

/** Borra lo que ya no sirve: claves de idempotencia, sesiones y enlaces caducados. */
export async function purgeExpired(pool: pg.Pool) {
  const keys = await pool.query('DELETE FROM idempotency_keys WHERE expires_at < now()');
  const sessions = await pool.query('DELETE FROM auth_sessions WHERE expires_at < now()');
  const links = await pool.query('DELETE FROM password_tokens WHERE expires_at < now()');
  return {
    passwordLinks: links.rowCount ?? 0,
    idempotencyKeys: keys.rowCount ?? 0,
    sessions: sessions.rowCount ?? 0,
  };
}

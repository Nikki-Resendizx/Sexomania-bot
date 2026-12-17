// Sesiones por usuario en D1 (binding SESSIONS_DB), TTL 30 minutos.
// Sin D1 no hay fallback en memoria: /health lo reporta como error claro.

const TTL_MS = 30 * 60 * 1000;
let tableReady = false;

async function ensureTable(db) {
  if (tableReady) return;
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS sessions (user_id TEXT PRIMARY KEY, data TEXT NOT NULL, expires_at INTEGER NOT NULL)'
  ).run();
  tableReady = true;
}

export function createSessions(env) {
  const db = env.SESSIONS_DB || null;
  return {
    configured: Boolean(db),
    async get(userId) {
      if (!db) return null;
      await ensureTable(db);
      const row = await db.prepare('SELECT data, expires_at FROM sessions WHERE user_id = ?')
        .bind(String(userId)).first();
      if (!row) return null;
      if (Number(row.expires_at) < Date.now()) {
        await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(String(userId)).run();
        return null;
      }
      try { return JSON.parse(row.data); } catch { return null; }
    },
    async set(userId, data) {
      if (!db) throw new Error('Falta el binding D1 SESSIONS_DB');
      await ensureTable(db);
      await db.prepare(
        'INSERT INTO sessions (user_id, data, expires_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at'
      ).bind(String(userId), JSON.stringify(data ?? {}), Date.now() + TTL_MS).run();
    },
    async clear(userId) {
      if (!db) return;
      await ensureTable(db);
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(String(userId)).run();
    }
  };
}

export async function initDb(db: D1Database) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS monitors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'http',
      url TEXT NOT NULL,
      interval_seconds INTEGER NOT NULL DEFAULT 60,
      retention_days INTEGER NOT NULL DEFAULT 30,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_status_code INTEGER,
      last_response_time_ms INTEGER,
      last_error TEXT,
      last_checked_at TEXT,
      webhook_url TEXT,
      notify_enabled INTEGER NOT NULL DEFAULT 0,
      notify_on_4xx INTEGER NOT NULL DEFAULT 0,
      region TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monitor_id INTEGER NOT NULL,
      status_code INTEGER,
      response_time_ms INTEGER,
      error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (monitor_id) REFERENCES monitors(id)
    )`),
    // composite index so range/cleanup queries seek instead of scanning a monitor's whole history
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_checks_monitor_created ON checks(monitor_id, created_at)`),
    // the homepage strip query filters by time across every monitor, so it needs
    // a time-major index; otherwise SQLite scans the whole monitor-major index
    // (i.e. the full 30-day history) even for a 1-hour range.
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_checks_created_monitor ON checks(created_at, monitor_id)`),
    db.prepare(`DROP INDEX IF EXISTS idx_checks_monitor_id`),
    db.prepare(`DROP INDEX IF EXISTS idx_checks_created_at`),
    // permanent incident archive: unlike `checks`, rows here are never purged
    db.prepare(`CREATE TABLE IF NOT EXISTS incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monitor_id INTEGER NOT NULL,
      status_code INTEGER,
      response_time_ms INTEGER,
      error TEXT,
      resolved_at TEXT,
      duration_seconds INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (monitor_id) REFERENCES monitors(id)
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_incidents_monitor_created ON incidents(monitor_id, created_at DESC)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`),
  ]);

  // Cheap gate: the default seeds and legacy column back-fills below only
  // matter once per database. Without it every cold start pays ~13 extra D1
  // round trips (the ALTERs are guaranteed to fail once the columns exist),
  // which shows up as a slow first request after an isolate recycle. Bump the
  // version literal when adding another one-shot back-fill.
  const marked = await db
    .prepare("SELECT value FROM settings WHERE key = 'schema_version'")
    .first<{ value: string }>();
  if (marked) return;

  await db.batch([
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('interval_seconds', '60')"),
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('retention_days', '30')"),
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('webhook_url', '')"),
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('site_name', '')"),
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('site_description', '')"),
  ]);

  try { await db.prepare("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'").run(); } catch {}
  try { await db.prepare("ALTER TABLE monitors ADD COLUMN type TEXT NOT NULL DEFAULT 'http'").run(); } catch {}
  try { await db.prepare("ALTER TABLE monitors ADD COLUMN webhook_url TEXT").run(); } catch {}
  try { await db.prepare("ALTER TABLE monitors ADD COLUMN notify_enabled INTEGER NOT NULL DEFAULT 0").run(); } catch {}
  try { await db.prepare("ALTER TABLE monitors ADD COLUMN notify_on_4xx INTEGER NOT NULL DEFAULT 0").run(); } catch {}
  try { await db.prepare("ALTER TABLE monitors ADD COLUMN region TEXT").run(); } catch {}
  try { await db.prepare("ALTER TABLE incidents ADD COLUMN resolved_at TEXT").run(); } catch {}
  try { await db.prepare("ALTER TABLE incidents ADD COLUMN duration_seconds INTEGER").run(); } catch {}

  // Written last so an interrupted first run simply repeats the block.
  await db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('schema_version', '2')").run();
}

import { verifySession } from "../auth";
import { getSettings } from "./settings";
import { parseRange } from "../range";
import { isRegionId } from "../regions";

interface Monitor {
  id: number;
  slug: string;
  name: string;
  type: string;
  url: string;
  enabled: number;
  last_status_code: number | null;
  last_response_time_ms: number | null;
  last_error: string | null;
  last_checked_at: string | null;
  notify_enabled: number;
  notify_on_4xx: number;
  region: string | null;
  created_at: string;
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// The dashboard asks for per-monitor log counts on every visit; counting a
// large `checks` table is a full scan. The counts only feed a "N logs" label,
// so a short-lived per-isolate cache is plenty and is dropped on writes.
let statsCache: { at: number; data: unknown } | null = null;
const STATS_TTL = 30_000;

function invalidateStats() {
  statsCache = null;
}

function slugify(name: string): string {
  let slug = name
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!slug) slug = `monitor-${Date.now()}`;
  return slug;
}

async function requireAuth(request: Request, db: D1Database): Promise<Response | null> {
  const session = await verifySession(request, db);
  if (!session) return json({ error: "Unauthorized" }, 401);
  if (session.role !== "admin") return json({ error: "Admin access required" }, 403);
  return null;
}

async function resolveSlug(db: D1Database, name: string, customSlug?: string, currentId?: number): Promise<string | null> {
  let slug = customSlug ?? slugify(name);
  if (!slug) return null;
  slug = slug.replace(/[^a-z0-9\u4e00-\u9fff-]/g, "-").replace(/^-|-$/g, "");
  if (!slug) return null;
  const existing = await db
    .prepare("SELECT id FROM monitors WHERE slug = ? AND id != ?")
    .bind(slug, currentId ?? -1)
    .first<{ id: number }>();
  if (existing) {
    if (customSlug) return null;
    slug = `${slug}-${Date.now()}`;
  }
  return slug;
}

export async function handleMonitors(
  request: Request,
  env: Env
): Promise<Response> {
  const url = new URL(request.url);
  const db = env.DB;

  const authErr = await requireAuth(request, db);
  if (authErr) return authErr;

  const match = url.pathname.match(/^\/api\/monitors(?:\/(\d+))?$/);
  if (!match) return json({ error: "Not found" }, 404);

  const id = match[1] ? parseInt(match[1]) : null;

  if (request.method === "GET") {
    if (id) {
      const monitor = await db
        .prepare("SELECT * FROM monitors WHERE id = ?")
        .bind(id)
        .first<Monitor>();
      if (!monitor) return json({ error: "Not found" }, 404);
      return json(monitor);
    }
    const monitors = await db
      .prepare("SELECT * FROM monitors ORDER BY created_at DESC")
      .all<Monitor>();
    return json(monitors.results);
  }

  if (request.method === "POST" && !id) {
    const body = await request.json<{
      name: string;
      url: string;
      type?: string;
      slug?: string;
      notify_enabled?: number;
      notify_on_4xx?: number;
      region?: string | null;
    }>();
    if (!body.name || !body.url) return json({ error: "name and url are required" }, 400);

    const type = body.type ?? "http";
    if (!["http", "tcp"].includes(type)) return json({ error: "type must be http or tcp" }, 400);

    const region = body.region || null;
    if (region && !isRegionId(region)) return json({ error: "invalid region" }, 400);

    if (type === "tcp") {
      const i = body.url.lastIndexOf(":");
      if (i === -1 || i === 0 || i === body.url.length - 1)
        return json({ error: "url must be host:port for tcp monitors" }, 400);
    }

    const slug = await resolveSlug(db, body.name, body.slug);
    if (!slug) return json({ error: "slug invalid or already taken" }, 400);

    const result = await db
      .prepare("INSERT INTO monitors (slug, name, type, url, notify_enabled, notify_on_4xx, region) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(slug, body.name, type, body.url, body.notify_enabled ?? 0, body.notify_on_4xx ?? 0, region)
      .run();
    invalidateStats();
    const monitor = await db
      .prepare("SELECT * FROM monitors WHERE id = ?")
      .bind(result.meta.last_row_id)
      .first<Monitor>();
    return json(monitor, 201);
  }

  if (request.method === "PUT" && id) {
    const existing = await db.prepare("SELECT * FROM monitors WHERE id = ?").bind(id).first<Monitor>();
    if (!existing) return json({ error: "Not found" }, 404);

    const body = await request.json<{
      name?: string; url?: string; type?: string; slug?: string;
      enabled?: number; notify_enabled?: number; notify_on_4xx?: number;
      region?: string | null;
    }>();

    const name = body.name ?? existing.name;
    const type = body.type ?? existing.type;
    const urlVal = body.url ?? existing.url;
    const region = body.region === undefined ? existing.region : (body.region || null);

    if (type && !["http", "tcp"].includes(type)) return json({ error: "type must be http or tcp" }, 400);
    if (region && !isRegionId(region)) return json({ error: "invalid region" }, 400);

    if (type === "tcp") {
      const i = urlVal.lastIndexOf(":");
      if (i === -1 || i === 0 || i === urlVal.length - 1)
        return json({ error: "url must be host:port for tcp monitors" }, 400);
    }
    let slug = existing.slug;
    if (body.slug !== undefined || (body.name && body.name !== existing.name)) {
      const resolved = await resolveSlug(db, name, body.slug, id);
      if (!resolved) return json({ error: "slug invalid or already taken" }, 400);
      slug = resolved;
    }

    await db
      .prepare("UPDATE monitors SET slug=?, name=?, type=?, url=?, enabled=?, notify_enabled=?, notify_on_4xx=?, region=? WHERE id=?")
      .bind(slug, name, type, urlVal, body.enabled ?? existing.enabled, body.notify_enabled ?? existing.notify_enabled, body.notify_on_4xx ?? existing.notify_on_4xx, region, id)
      .run();
    invalidateStats();

    const monitor = await db
      .prepare("SELECT * FROM monitors WHERE id = ?")
      .bind(id)
      .first<Monitor>();
    return json(monitor);
  }

  if (request.method === "DELETE" && id) {
    await db.prepare("DELETE FROM checks WHERE monitor_id = ?").bind(id).run();
    await db.prepare("DELETE FROM monitors WHERE id = ?").bind(id).run();
    invalidateStats();
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, 405);
}

export async function handleChecks(
  request: Request,
  env: Env
): Promise<Response> {
  const url = new URL(request.url);
  const db = env.DB;

  const authErr = await requireAuth(request, db);
  if (authErr) return authErr;

  const monitorId = url.searchParams.get("monitor_id");
  if (!monitorId) return json({ error: "monitor_id required" }, 400);

  const conf = parseRange(url.searchParams.get("range"));

  // ponytail: uptime is derived from the same result set — avoids a second full-range scan
  let checks;
  let total = 0;
  let up = 0;
  if (conf && conf.bucket != null) {
    const b = conf.bucket;
    checks = await db.prepare(
      `SELECT
        datetime((strftime('%s', created_at) / CAST(? AS INTEGER)) * CAST(? AS INTEGER), 'unixepoch') AS created_at,
        ROUND(AVG(response_time_ms)) AS response_time_ms,
        ROUND(AVG(status_code)) AS status_code,
        CASE WHEN COUNT(status_code) = 0 AND COUNT(error) > 0 THEN 'down' ELSE NULL END AS error,
        COUNT(*) AS n,
        SUM(CASE WHEN error IS NULL AND status_code >= 200 AND status_code < 400 THEN 1 ELSE 0 END) AS up
      FROM checks
      WHERE monitor_id = ? AND created_at >= datetime('now', ?)
      GROUP BY (strftime('%s', created_at) / CAST(? AS INTEGER))
      ORDER BY (strftime('%s', created_at) / CAST(? AS INTEGER))`
    )
      .bind(b, b, parseInt(monitorId), conf.modifier, b, b)
      .all();
    for (const c of checks.results as Array<{ n: number; up: number }>) {
      total += c.n;
      up += c.up;
    }
  } else if (conf) {
    checks = await db.prepare(
      `SELECT * FROM checks WHERE monitor_id = ? AND created_at >= datetime('now', ?) ORDER BY created_at ASC LIMIT 2000`
    )
      .bind(parseInt(monitorId), conf.modifier)
      .all();
    const rows = checks.results as Array<{ status_code: number | null; error: string | null }>;
    total = rows.length;
    up = rows.filter((c) => c.error == null && c.status_code != null && c.status_code >= 200 && c.status_code < 400).length;
  } else {
    const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "100"), 500);
    checks = await db.prepare(
      `SELECT * FROM checks WHERE monitor_id = ? ORDER BY created_at DESC LIMIT ?`
    )
      .bind(parseInt(monitorId), limit)
      .all();
    const rows = checks.results as Array<{ status_code: number | null; error: string | null }>;
    total = rows.length;
    up = rows.filter((c) => c.error == null && c.status_code != null && c.status_code >= 200 && c.status_code < 400).length;
  }

  return json({
    checks: checks.results,
    uptime_pct: total > 0 ? Math.round((up / total) * 10000) / 100 : null,
  });
}

export async function handleCheckStats(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const db = env.DB;

  const session = await verifySession(request, db);
  if (!session || session.role !== "admin") return json({ error: "Unauthorized" }, 401);

  if (url.pathname === "/api/checks/stats" && request.method === "GET") {
    if (statsCache && Date.now() - statsCache.at < STATS_TTL) {
      return json(statsCache.data);
    }
    const stats = await db.prepare(`
      SELECT m.id, m.name,
        COUNT(c.id) as log_count,
        MIN(c.created_at) as oldest_log
      FROM monitors m
      LEFT JOIN checks c ON c.monitor_id = m.id
      GROUP BY m.id
      ORDER BY m.name
    `).all();
    statsCache = { at: Date.now(), data: stats.results };
    return json(stats.results);
  }

  if (url.pathname === "/api/checks/purge" && request.method === "POST") {
    const body = await request.json<{ monitor_id?: number }>();
    invalidateStats();
    const settings = await getSettings(db);
    if (body.monitor_id) {
      const result = await db.prepare(
        "DELETE FROM checks WHERE monitor_id = ? AND created_at < datetime('now', ?)"
      ).bind(body.monitor_id, `-${settings.retention_days} days`).run();
      return json({ deleted: result.meta.changes });
    }
    const monitors = await db.prepare("SELECT id FROM monitors").all<{ id: number }>();
    let total = 0;
    for (const m of monitors.results) {
      const result = await db.prepare(
        "DELETE FROM checks WHERE monitor_id = ? AND created_at < datetime('now', ?)"
      ).bind(m.id, `-${settings.retention_days} days`).run();
      total += result.meta.changes;
    }
    return json({ deleted: total });
  }

  return json({ error: "Not found" }, 404);
}

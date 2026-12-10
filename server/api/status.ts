import { parseRange, parseStripRange } from "../range";
import { getSettings } from "./settings";

interface StripBucket {
  bucket: string;
  from_at: string;
  to_at: string;
  status_code: number | null;
  response_time_ms: number | null;
  error: string | null;
  failures: number;
  warns: number;
  n: number;
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

async function listPayload(url: URL, env: Env) {
  const strip = parseStripRange(url.searchParams.get("range"));
  const [monitors, announcements, settings, buckets] = await Promise.all([
    env.DB.prepare(
      `SELECT m.id, m.slug, m.name, m.type, m.url,
        m.last_status_code, m.last_response_time_ms, m.last_error, m.last_checked_at,
        (SELECT i.created_at FROM incidents i
          WHERE i.monitor_id = m.id AND i.resolved_at IS NULL
          ORDER BY i.created_at DESC LIMIT 1) AS incident_started_at
      FROM monitors m WHERE m.enabled = 1 ORDER BY m.name`
    ).all(),
    env.DB.prepare("SELECT id, title, content, created_at FROM announcements WHERE active = 1 ORDER BY created_at DESC").all(),
    getSettings(env.DB),
    // One grouped scan across every enabled monitor; the composite index on
    // (monitor_id, created_at) keeps the per-monitor range seek cheap.
    // CAST(? AS INTEGER) is required: D1 binds JS numbers as REAL, and a REAL
    // divisor turns the epoch division into float math (one group per row).
    env.DB.prepare(
      `SELECT c.monitor_id AS monitor_id,
        datetime((strftime('%s', c.created_at) / CAST(? AS INTEGER)) * CAST(? AS INTEGER), 'unixepoch') AS bucket,
        MIN(c.created_at) AS from_at,
        MAX(c.created_at) AS to_at,
        ROUND(AVG(c.status_code)) AS status_code,
        ROUND(AVG(c.response_time_ms)) AS response_time_ms,
        SUBSTR(MIN(CASE WHEN c.error IS NOT NULL THEN c.error END), 1, 120) AS error,
        SUM(CASE WHEN c.error IS NOT NULL OR c.status_code IS NULL OR c.status_code >= 500 THEN 1 ELSE 0 END) AS failures,
        SUM(CASE WHEN c.status_code >= 400 AND c.status_code < 500 THEN 1 ELSE 0 END) AS warns,
        COUNT(*) AS n
      FROM checks c JOIN monitors m ON m.id = c.monitor_id
      WHERE m.enabled = 1 AND c.created_at >= datetime('now', ?)
      GROUP BY c.monitor_id, (strftime('%s', c.created_at) / CAST(? AS INTEGER))
      ORDER BY c.monitor_id, bucket`
    )
      .bind(strip.bucket, strip.bucket, strip.modifier, strip.bucket)
      .all<StripBucket & { monitor_id: number }>(),
  ]);

  const byMonitor = new Map<number, StripBucket[]>();
  for (const row of buckets.results) {
    const { monitor_id, ...bucket } = row;
    let list = byMonitor.get(monitor_id);
    if (!list) byMonitor.set(monitor_id, (list = []));
    list.push(bucket);
  }

  return {
    monitors: (monitors.results as Array<Record<string, unknown>>).map((m) => ({
      ...m,
      lights: byMonitor.get(m.id as number) ?? [],
    })),
    announcements: announcements.results,
    site: {
      name: settings.site_name,
      description: settings.site_description,
      timezone: settings.timezone,
    },
  };
}

export async function handleStatus(
  request: Request,
  env: Env
): Promise<Response> {
  const url = new URL(request.url);
  const slug = url.pathname.replace(/^\/api\/status\/?/, "");

  if (!slug) {
    // 60s edge cache matches the status page's poll interval and keeps the
    // widest range (30d x N monitors) from hitting D1 on every visitor.
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const cacheKey = new Request(url.toString());
    try {
      const hit = await cache?.match(cacheKey);
      if (hit) return hit;
    } catch { /* cache unavailable (e.g. cold local run) — fall through */ }

    const res = json(await listPayload(url, env), 200, { "Cache-Control": "public, max-age=60" });
    try { await cache?.put(cacheKey, res.clone()); } catch { /* best-effort */ }
    return res;
  }

  const monitor = await env.DB.prepare(
    "SELECT * FROM monitors WHERE slug = ? AND enabled = 1"
  )
    .bind(slug)
    .first();

  if (!monitor) return json({ error: "Not found" }, 404);

  const range = parseRange(url.searchParams.get("range"));

  // ponytail: uptime is derived from the chart query itself — one range scan per poll, not two
  let recentChecks;
  let total = 0;
  let up = 0;
  if (range && range.bucket != null) {
    const b = range.bucket;
    // CAST(? AS INTEGER) keeps the bucket division integral — D1 binds numbers
    // as REAL, which would otherwise yield one group per check.
    recentChecks = await env.DB.prepare(
      `SELECT
        datetime((strftime('%s', created_at) / CAST(? AS INTEGER)) * CAST(? AS INTEGER), 'unixepoch') AS created_at,
        ROUND(AVG(response_time_ms)) AS response_time_ms,
        ROUND(AVG(status_code)) AS status_code,
        CASE WHEN COUNT(status_code) = 0 AND COUNT(error) > 0 THEN 'down' ELSE NULL END AS error,
        SUM(CASE WHEN error IS NOT NULL OR status_code IS NULL OR status_code >= 500 THEN 1 ELSE 0 END) AS failures,
        SUM(CASE WHEN status_code >= 400 AND status_code < 500 THEN 1 ELSE 0 END) AS warns,
        COUNT(*) AS n,
        SUM(CASE WHEN error IS NULL AND status_code >= 200 AND status_code < 400 THEN 1 ELSE 0 END) AS up
      FROM checks
      WHERE monitor_id = ? AND created_at >= datetime('now', ?)
      GROUP BY (strftime('%s', created_at) / CAST(? AS INTEGER))
      ORDER BY (strftime('%s', created_at) / CAST(? AS INTEGER))`
    )
      .bind(b, b, monitor.id as number, range.modifier, b, b)
      .all();
    for (const c of recentChecks.results as Array<{ n: number; up: number }>) {
      total += c.n;
      up += c.up;
    }
  } else {
    const timeFilter = range ? ` AND created_at >= datetime('now', ?)` : "";
    const order = range ? "ASC" : "DESC";
    const limit = range ? 2000 : 50;
    const rangeBind = range
      ? [monitor.id as number, range.modifier]
      : [monitor.id as number];
    recentChecks = await env.DB.prepare(
      `SELECT status_code, response_time_ms, error, created_at FROM checks WHERE monitor_id = ?${timeFilter} ORDER BY created_at ${order} LIMIT ${limit}`
    )
      .bind(...rangeBind)
      .all();
    const rows = recentChecks.results as Array<{ status_code: number | null; error: string | null }>;
    total = rows.length;
    up = rows.filter((c) => c.error == null && c.status_code != null && c.status_code >= 200 && c.status_code < 400).length;
  }

  // Permanent incident archive is never subject to retention pruning.
  const [incidents, settings] = await Promise.all([
    env.DB.prepare(
      "SELECT id, status_code, response_time_ms, error, resolved_at, duration_seconds, created_at FROM incidents WHERE monitor_id = ? ORDER BY created_at DESC LIMIT 200"
    )
      .bind(monitor.id as number)
      .all(),
    getSettings(env.DB),
  ]);

  const result = {
    ...monitor,
    recent_checks: recentChecks.results,
    incidents: incidents.results,
    site: {
      name: settings.site_name,
      description: settings.site_description,
      timezone: settings.timezone,
    },
    uptime_pct: total > 0 ? Math.round((up / total) * 10000) / 100 : null,
  } as Record<string, unknown>;
  delete result.webhook_url;
  return json(result);
}

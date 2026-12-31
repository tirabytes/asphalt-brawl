/**
 * Leaderboard API for Asphalt Brawl.
 * GET  /api/scores?mode=&level=&limit=
 * POST /api/scores  { name, mode, level, score, distance_km }
 *
 * Binding: D1 as `DB` (set in Cloudflare Pages dashboard).
 */

const MAX_BODY_BYTES = 2048;
const RATE_LIMIT_SECONDS = 5;
const NAME_MIN = 1;
const NAME_MAX = 16;
const SCORE_MIN = 0;
const SCORE_MAX = 10_000_000;
const DIST_MIN = 0;
const DIST_MAX = 50_000;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;

/** @type {Record<string, string[]>} */
const MODE_LEVELS = {
  arcade: ["coast", "desert", "neon"],
  endless: ["endless"],
};

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

/**
 * @param {number} status
 * @param {unknown} body
 */
function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/**
 * Same-origin only: require Origin or Referer to match this host.
 * No Access-Control-Allow-Origin header is set (no wildcard CORS).
 * @param {Request} request
 */
function assertSameOrigin(request) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (origin) {
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      return false;
    }
    return parsed.host === url.host;
  }

  const referer = request.headers.get("Referer");
  if (referer) {
    let parsed;
    try {
      parsed = new URL(referer);
    } catch {
      return false;
    }
    return parsed.host === url.host;
  }

  // Non-browser clients (curl) with neither header: allow GET for local testing;
  // POST always needs Origin/Referer from the page's fetch().
  return request.method === "GET";
}

/**
 * Strip control chars and trim; enforce length.
 * @param {unknown} raw
 */
function sanitizeName(raw) {
  if (typeof raw !== "string") return null;
  // Remove C0 controls, DEL, and C1 controls; collapse internal whitespace lightly by trim only
  const cleaned = raw.replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim();
  if (cleaned.length < NAME_MIN || cleaned.length > NAME_MAX) return null;
  return cleaned;
}

/**
 * @param {unknown} mode
 * @param {unknown} level
 */
function validateModeLevel(mode, level) {
  if (typeof mode !== "string" || typeof level !== "string") return null;
  const levels = MODE_LEVELS[mode];
  if (!levels || !levels.includes(level)) return null;
  return { mode, level };
}

/**
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 */
function asInt(value, min, max) {
  if (typeof value === "boolean") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (n < min || n > max) return null;
  return n;
}

/**
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 */
function asFiniteNumber(value, min, max) {
  if (typeof value === "boolean") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < min || n > max) return null;
  return n;
}

/**
 * Hash client IP with a fixed pepper so raw IPs are never stored.
 * @param {string} ip
 */
async function hashIp(ip) {
  const data = new TextEncoder().encode(`asphalt-brawl|${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * @param {Request} request
 */
function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "local"
  );
}

/**
 * @param {import("@cloudflare/workers-types").EventContext} context
 */
export async function onRequestGet(context) {
  const { request, env } = context;

  if (!assertSameOrigin(request)) {
    return json(403, { error: "forbidden" });
  }

  if (!env.DB) {
    return json(503, { error: "database unavailable" });
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") || "";
  const level = url.searchParams.get("level") || "";
  const pair = validateModeLevel(mode, level);
  if (!pair) {
    return json(400, {
      error: "invalid mode or level",
      allowed: MODE_LEVELS,
    });
  }

  let limit = Number(url.searchParams.get("limit") || DEFAULT_LIMIT);
  if (!Number.isFinite(limit) || limit < 1) limit = DEFAULT_LIMIT;
  limit = Math.min(MAX_LIMIT, Math.floor(limit));

  let rows;
  try {
    rows = await env.DB.prepare(
      `SELECT name, mode, level, score, distance_km, created_at
       FROM scores
       WHERE mode = ? AND level = ?
       ORDER BY score DESC, created_at ASC
       LIMIT ?`
    )
      .bind(pair.mode, pair.level, limit)
      .all();
  } catch {
    return json(503, { error: "database unavailable" });
  }

  return json(200, {
    mode: pair.mode,
    level: pair.level,
    scores: rows.results || [],
  });
}

/**
 * @param {import("@cloudflare/workers-types").EventContext} context
 */
export async function onRequestPost(context) {
  const { request, env } = context;

  if (!assertSameOrigin(request)) {
    return json(403, { error: "forbidden" });
  }

  if (!env.DB) {
    return json(503, { error: "database unavailable" });
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return json(415, { error: "expected application/json" });
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    return json(413, { error: "body too large" });
  }

  let rawText;
  try {
    rawText = await request.text();
  } catch {
    return json(400, { error: "invalid body" });
  }
  if (rawText.length > MAX_BODY_BYTES) {
    return json(413, { error: "body too large" });
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return json(400, { error: "invalid json" });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json(400, { error: "invalid payload" });
  }

  const name = sanitizeName(body.name);
  if (!name) {
    return json(400, {
      error: `name must be ${NAME_MIN}–${NAME_MAX} characters after trimming`,
    });
  }

  const pair = validateModeLevel(body.mode, body.level);
  if (!pair) {
    return json(400, { error: "invalid mode or level", allowed: MODE_LEVELS });
  }

  const score = asInt(body.score, SCORE_MIN, SCORE_MAX);
  if (score === null) {
    return json(400, {
      error: `score must be an integer from ${SCORE_MIN} to ${SCORE_MAX}`,
    });
  }

  const distanceKm = asFiniteNumber(body.distance_km, DIST_MIN, DIST_MAX);
  if (distanceKm === null) {
    return json(400, {
      error: `distance_km must be a number from ${DIST_MIN} to ${DIST_MAX}`,
    });
  }

  const ipHash = await hashIp(clientIp(request));

  let recent;
  try {
    recent = await env.DB.prepare(
      `SELECT created_at FROM scores
       WHERE ip_hash = ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
      .bind(ipHash)
      .first();
  } catch {
    return json(503, { error: "database unavailable" });
  }

  if (recent && recent.created_at) {
    const lastMs = Date.parse(String(recent.created_at));
    if (Number.isFinite(lastMs)) {
      const elapsed = (Date.now() - lastMs) / 1000;
      if (elapsed < RATE_LIMIT_SECONDS) {
        return json(429, {
          error: "too many submissions",
          retry_after_seconds: Math.ceil(RATE_LIMIT_SECONDS - elapsed),
        });
      }
    }
  }

  let result;
  try {
    result = await env.DB.prepare(
      `INSERT INTO scores (name, mode, level, score, distance_km, ip_hash)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(name, pair.mode, pair.level, score, distanceKm, ipHash)
      .run();
  } catch {
    return json(503, { error: "database unavailable" });
  }

  if (!result.success) {
    return json(500, { error: "failed to save score" });
  }

  return json(201, {
    ok: true,
    name,
    mode: pair.mode,
    level: pair.level,
    score,
    distance_km: distanceKm,
  });
}

/**
 * Reject CORS preflight — same-origin only, no wildcard ACAO.
 * @param {import("@cloudflare/workers-types").EventContext} context
 */
export async function onRequestOptions() {
  return new Response(null, { status: 405, headers: { allow: "GET, POST" } });
}

-- Asphalt Brawl leaderboard schema (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,
  level TEXT NOT NULL,
  score INTEGER NOT NULL,
  distance_km REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ip_hash TEXT NOT NULL
);

-- Leaderboard: top scores for a mode+level
CREATE INDEX IF NOT EXISTS idx_scores_leaderboard
  ON scores (mode, level, score DESC, created_at DESC);

-- Rate limiting: recent submissions by hashed IP
CREATE INDEX IF NOT EXISTS idx_scores_ip_created
  ON scores (ip_hash, created_at DESC);

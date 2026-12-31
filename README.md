# Asphalt Brawl

Original Road Rash–style motorcycle brawler. Arcade levels and Endless mode, thumb-friendly touch controls, keyboard/mouse support. **No Road Rash assets, names, or artwork** — this is an original game.

## Play

Open the deployed site (or local Pages dev) and hit **START**.

### Modes

- **Arcade** — three levels: Sunset Coast (2.0 km), Desert Run (2.6 km), Neon Night (3.2 km)
- **Endless** — ride until you wreck

### Features

- Power-ups from **600 m**, then about every **550 m**: health, boost, shield, Power Fist, armour, score surge, overdrive, and Second Wind
- Stepped throttle, rival AI, and road layout tuned for the current Snow build
- End-of-run **name entry** posts to the shared leaderboard (same UI as the game; no second popup)

### Controls

- **Touch:** on-screen LEFT/RIGHT, steering slider, HIT, GAS/BRAKE
- **Keyboard:** arrows / WASD to steer and throttle, Space / F to hit
- **Mouse:** move to steer, click to hit
- Fullscreen toggle in the HUD; phone-playable with large touch targets

When a run ends (finish or wreck), enter a **name** once — scores go to `POST /api/scores` and the board loads from `GET /api/scores`, with a session-only fallback if the API is offline.

## Repo layout

| Path | Purpose |
|------|---------|
| `public/` | Static site (game + headers). **Pages output directory.** |
| `public/index.html` | Self-contained Snow game build (inlined engine/assets) + minimal API hooks |
| `public/leaderboard.js` | Wires the game’s name-entry UI to `/api/scores` |
| `public/_headers` | CSP, nosniff, frame denial, referrer policy |
| `functions/api/scores.js` | Pages Function — GET/POST leaderboard |
| `migrations/0001_init.sql` | D1 schema for `scores` |

**No build step.** Cloudflare Pages settings:

- **Build command:** _(leave empty)_
- **Build output directory:** `public`
- **Production branch:** `main`
- **D1 binding name:** `DB` (create the database and bind it in the Pages dashboard yourself)

Do not commit real Cloudflare account/resource IDs.

## D1 migration

Schema file: **`migrations/0001_init.sql`**

Table: `scores (id, name, mode, level, score, distance_km, created_at, ip_hash)` with indexes for leaderboard queries and rate limiting. Only a **hashed** client IP is stored (never the raw IP).

No schema change is required for the Snow build integration.

Apply to your remote D1 (from a machine logged into Wrangler), after creating the DB and noting its name:

```bash
npx wrangler d1 execute <YOUR_D1_DATABASE_NAME> --remote --file=migrations/0001_init.sql
```

Or run the SQL in the Cloudflare dashboard → D1 → your database → Console.

## Local development

Requires Node.js and network access for `npx wrangler`.

```bash
# Start Pages + Functions; D1 binding `DB` comes from wrangler.toml (local placeholder id)
npx wrangler pages dev public --persist-to=.wrangler/state

# Apply schema to that same local D1 (use --persist-to so it matches pages dev)
npx wrangler d1 execute asphalt-brawl --local --persist-to=.wrangler/state --file=migrations/0001_init.sql
```

Then open the printed `http://127.0.0.1:…` URL. Play a short run, submit a name on the end screen, and confirm the board updates. Invalid names/modes and rapid repeat POSTs should be rejected by the API.

`wrangler.toml` at the repo root is for **local dev only** (placeholder D1 id, no real account ids, no `pages_build_output_dir`). Production D1 binding stays in the Pages dashboard.

## Leaderboard API

- `GET /api/scores?mode=arcade|endless&level=coast|desert|neon|endless&limit=10` (limit capped at 20)
- `POST /api/scores` JSON: `{ "name", "mode", "level", "score", "distance_km" }`

Server-side checks: trimmed name length 1–16, control characters stripped, mode/level whitelist, numeric bounds, ~2 KB body limit, one submission per hashed IP every few seconds. Same-origin only (no CORS wildcards). Names are rendered with `textContent` in the UI.

### Game integration

The Snow build’s `endGame(finished)` shows `#endOverlay` with the built-in name form and tables. A small hook calls `window.__asphaltOnRunEnd({ score, distanceKm, mode, level, finished, ko })`. `leaderboard.js` wraps `submitScore` / `applyLevel` so that one form posts to the API and the same tables show remote top scores (session fallback if the API fails).

## Free tier

Static Pages + Pages Functions + one D1 database. No R2 in v1.

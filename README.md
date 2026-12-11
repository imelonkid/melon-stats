<div align="center">

<img src="apps/admin/public/apple-touch-icon.png" width="68" height="68" alt="Melon Stats Logo" />

# Melon Stats

**Lightweight, cookie-free, self-hosted web analytics & download tracker for static websites.**

Single Docker container · SQLite WAL · Dual-port isolation · `< 1.2 KB` tracker script

<p>
  <a href="README.md"><strong>English</strong></a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p>
  <img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-10b981.svg" />
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22%20LTS-339933.svg" />
  <img alt="Storage: SQLite WAL" src="https://img.shields.io/badge/Storage-SQLite%20WAL-2563eb.svg" />
  <img alt="Cookie-Free" src="https://img.shields.io/badge/Privacy-Cookie--Free-0ea5e9.svg" />
</p>

</div>

---

## Why Melon Stats?

Static blogs, documentation sites, and product landing pages rarely need heavy analytics stacks like ClickHouse or PostgreSQL. Yet static logs alone miss client-side installer downloads hosted on CDNs or object storage.

**Melon Stats** is built to solve one problem cleanly: give you an instant, privacy-friendly overview of daily **PV / UV**, top pages, referrers, OS breakdown, and **file download clicks** across all your static sites—running in a single ~40 MB Node.js + SQLite container.

## Key Features

| Feature | Details |
|---|---|
| **Dual-Port Physical Isolation** | **Collect port (`9101`)** only serves `GET /s.js`, `POST /e` (`204`), and `GET /health` (write-only). **Admin port (`9102`)** serves the dashboard UI & `/api/v1/*` APIs and can stay strictly behind your private reverse proxy or SSO gateway. |
| **Cookie-Free Privacy** | Computes daily unique visitors via `sha256(secret + YYYY-MM-DD + site + ip + ua)`—no cookies, no raw IP persisted, no consent banners required. |
| **Zero-Friction Download Tracking** | Add `data-track="download"` to any link or button. Events are sent via `navigator.sendBeacon`, accurately counting CDN / S3 / OSS direct installer downloads without blocking navigation. |
| **Automatic Data Tiering** | Raw events (`events`) auto-prune after **90 days**; hourly snapshots (`hourly_stats`) after **30 days**; daily rollups (`daily_*`) are kept **forever** with nightly reconciliation and `PRAGMA incremental_vacuum`. |
| **Clean Real-Time Dashboard** | Vue 3 + Element Plus UI with multi-site overview, per-site drill-down, interactive SVG trend charts, dark/light theme, **built-in i18n (English & Simplified Chinese)**, and optional **3s / 10s / 30s partial auto-refresh** (updates charts & tables in place without reloading the page). |
| **Dynamic Runtime Config** | Optionally watch a YAML config file (`RUNTIME_CONFIG_FILE`) to hot-reload site allowlists, retention windows, and log levels without restarting the container. |

## Architecture

```text
  Visitor Browser
        │  Same-origin proxy: GET /_a/s.js & POST /_a/e (ad-block resilient)
        ▼
  Edge Reverse Proxy (Nginx / Caddy / OpenResty)
        │  rate limit + body <= 4 KB + X-Real-IP
        ▼
 ┌──────────────────────────────────────────────────────────┐
 │  melon-stats (Single Container · SQLite WAL · ~50 MB)    │
 │   ├─ :9101  Collect API (write-only: /s.js, /e, /health) │
 │   └─ :9102  Admin UI & Query API (/api/v1/*, /health)    │
 └──────────────────────────────────────────────────────────┘
        ▲
        │  Protected by your reverse proxy / SSO / VPN (never exposed publicly)
  Dashboard Viewer
```

## Quick Start

### Docker Compose (Recommended)

```bash
git clone https://github.com/imelonkid/melon-stats.git
cd melon-stats
cp .env.example .env
# Edit .env and set a strong VISITOR_SALT_SECRET + your ALLOWED_SITES
docker compose -f deploy/docker-compose.yml up -d --build
```

- **Collect endpoint**: `http://127.0.0.1:9101` (`/s.js`, `/e`, `/health`)
- **Dashboard & API**: `http://127.0.0.1:9102`

### Local Development

Requires Node.js >= 20 (22 LTS recommended) and pnpm 10:

```bash
cp .env.example .env
pnpm install
pnpm dev:server   # Starts dual-port Fastify server (9101 / 9102)
pnpm dev:admin    # Starts Vue 3 Vite dev server (proxies /api -> 9102)
```

Run tests and production build:

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Integrating a Static Website

### 1. Proxy `/_a/s.js` and `/_a/e` on Your Edge Server

Serving the script and collector from the same origin avoids CORS issues and prevents ad-blockers from dropping analytics requests.

**Nginx / OpenResty example:**

```nginx
limit_req_zone $binary_remote_addr zone=stats_collect:10m rate=10r/s;

location = /_a/s.js {
    proxy_pass http://127.0.0.1:9101/s.js;
    add_header Cache-Control "public, max-age=3600";
}

location = /_a/e {
    limit_req zone=stats_collect burst=20 nodelay;
    client_max_body_size 4k;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_pass http://127.0.0.1:9101/e;
}
```

### 2. Add the `< 1.2 KB` Script Tag

```html
<script defer src="/_a/s.js" data-site="example.com"></script>
```

> Supports multi-page static sites and SPAs (`history.pushState` / `popstate`) automatically. Localhost traffic is ignored by default unless `data-allow-local` is set.

### 3. Track File / Installer Downloads

Add `data-track="download"` to any `<a>` or `<button>`:

```html
<a
  href="https://cdn.example.com/releases/MyApp-1.0.0-arm64.dmg"
  data-track="download"
  data-track-name="MyApp-1.0.0-arm64.dmg"
  data-track-platform="macOS"
  data-track-version="v1.0.0"
>
  Download for macOS
</a>
```

If `data-track-name` is omitted, Melon Stats automatically extracts the filename from `href`.

## Data Tiering & Retention

| Layer | Tables | Default Retention | Purpose |
|---|---|---|---|
| **Raw Events** | `events` | 90 days | Today's near-real-time metrics, bot auditing, rollup recomputation |
| **Hourly Snapshots** | `hourly_stats` | 30 days | Hourly trend chart for `Today` view |
| **Daily Rollups** | `daily_site_stats`, `daily_page_stats`, `daily_download_stats`, `daily_referrer_stats`, `daily_os_stats` | Permanent | Fast 7d / 30d / multi-year aggregation with minimal disk footprint |

A built-in daily maintenance job finalizes yesterday's rollups, prunes expired raw/hourly records, and runs `PRAGMA incremental_vacuum` to keep the SQLite file compact.

## Configuration

All environment variables are documented in [`.env.example`](.env.example):

| Variable | Default | Description |
|---|---|---|
| `APP_ENV` | `dev` | `dev` or `prod`. In `prod`, `VISITOR_SALT_SECRET` (>= 16 chars) and `ALLOWED_SITES` are strictly enforced. |
| `COLLECT_PORT` | `9101` | Write-only collection port (`/s.js`, `/e`, `/health`). |
| `ADMIN_PORT` | `9102` | Dashboard UI and read-only query API port. |
| `DATA_DIR` | `./data` | Directory where `melon-stats.db` (SQLite WAL) is stored. |
| `VISITOR_SALT_SECRET` | — | Random secret used to derive daily visitor hashes. Rotating it does not affect historical daily rollups. |
| `ALLOWED_SITES` | — | Comma-separated domain allowlist (e.g. `blog.example.com,app.example.com`). |
| `RUNTIME_CONFIG_FILE` | — | Optional YAML config path watched every 15s for hot-reloading allowlist, retention days, and log level. |
| `EVENT_RETENTION_DAYS` | `90` | Days to keep raw `events`. |
| `HOURLY_RETENTION_DAYS` | `30` | Days to keep `hourly_stats`. |
| `TRUSTED_USER_HEADER` | — | Optional reverse-proxy auth header (e.g. `X-Forwarded-User`). When set, `/api/v1/*` requires this header. |
| `TRUSTED_NAME_HEADER` | — | Optional display-name header forwarded by your auth proxy. |
| `TRUSTED_ROLE_HEADER` | — | Optional role header forwarded by your auth proxy. |
| `LOG_LEVEL` | `info` | Structured JSON stdout log level (`debug` / `info` / `warn` / `error`). |

## Admin Query API (`:9102`)

| Endpoint | Description |
|---|---|
| `GET /health` | Health check returning `{"ok": true, "version": "...", "db": "ok"}` |
| `GET /api/v1/sites?range=today\|7d\|30d` | Multi-site KPIs, trend series, ranked site table, top downloads & referrers |
| `GET /api/v1/sites/:site?range=today\|7d\|30d` | Single-site drill-down: trend, top pages, download breakdown, referrers & OS |
| `GET /api/v1/summary?days=7` | Compact multi-site summary for embedding in external dashboards |
| `GET /api/v1/me` | Current authenticated identity (if proxy auth is enabled) and active runtime config |

## License

[MIT](LICENSE)

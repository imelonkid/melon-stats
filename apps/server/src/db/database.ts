import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export type StatsDb = Database.Database;

export function openStatsDatabase(dataDir: string): StatsDb {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'melon-stats.db');
  const db = new Database(dbPath);

  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('auto_vacuum = INCREMENTAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  applyMigrations(db);
  return db;
}

function applyMigrations(db: StatsDb): void {
  db.exec(`
    -- 1. 原始明细层（默认保留 90 天）
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      day TEXT NOT NULL,
      hour TEXT NOT NULL,
      site TEXT NOT NULL,
      type TEXT NOT NULL,
      path TEXT NOT NULL,
      referrer_host TEXT NOT NULL,
      visitor_hash TEXT NOT NULL,
      os TEXT NOT NULL,
      download_name TEXT NOT NULL DEFAULT '',
      download_platform TEXT NOT NULL DEFAULT '',
      download_version TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_events_day_site ON events(day, site);
    CREATE INDEX IF NOT EXISTS idx_events_hour_site ON events(hour, site);
    CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);

    -- 2. 小时快照层（默认保留 30 天）
    CREATE TABLE IF NOT EXISTS hourly_stats (
      hour TEXT NOT NULL,
      site TEXT NOT NULL,
      day TEXT NOT NULL,
      pv INTEGER NOT NULL DEFAULT 0,
      uv INTEGER NOT NULL DEFAULT 0,
      downloads INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (hour, site)
    );
    CREATE INDEX IF NOT EXISTS idx_hourly_day ON hourly_stats(day);

    -- 3. 日结快照层（永久保留）
    CREATE TABLE IF NOT EXISTS daily_site_stats (
      day TEXT NOT NULL,
      site TEXT NOT NULL,
      pv INTEGER NOT NULL DEFAULT 0,
      uv INTEGER NOT NULL DEFAULT 0,
      downloads INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, site)
    );
    CREATE INDEX IF NOT EXISTS idx_daily_site_site_day ON daily_site_stats(site, day);

    CREATE TABLE IF NOT EXISTS daily_page_stats (
      day TEXT NOT NULL,
      site TEXT NOT NULL,
      path TEXT NOT NULL,
      pv INTEGER NOT NULL DEFAULT 0,
      uv INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, site, path)
    );

    CREATE TABLE IF NOT EXISTS daily_download_stats (
      day TEXT NOT NULL,
      site TEXT NOT NULL,
      name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '',
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, site, name, platform, version)
    );

    CREATE TABLE IF NOT EXISTS daily_referrer_stats (
      day TEXT NOT NULL,
      site TEXT NOT NULL,
      host TEXT NOT NULL,
      uv INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, site, host)
    );

    CREATE TABLE IF NOT EXISTS daily_os_stats (
      day TEXT NOT NULL,
      site TEXT NOT NULL,
      os TEXT NOT NULL,
      uv INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, site, os)
    );

    CREATE TABLE IF NOT EXISTS meta_kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

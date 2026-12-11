import type { AppConfig } from '../config.js';
import type { StructuredLogger } from '../logger.js';
import { formatLocalDay, shiftDay } from '../utils/visitor.js';
import type { StatsDb } from './database.js';

export interface EventRecord {
  ts: number;
  day: string;
  hour: string;
  site: string;
  type: 'pv' | 'download';
  path: string;
  referrerHost: string;
  visitorHash: string;
  os: string;
  downloadName: string;
  downloadPlatform: string;
  downloadVersion: string;
}

export class RollupState {
  private dirtyDays = new Set<string>();
  private lastRollupAt = new Map<string, number>();

  markDirty(day: string): void {
    this.dirtyDays.add(day);
  }

  flushIfNeeded(db: StatsDb, day: string, minIntervalMs = 2000): boolean {
    if (!this.dirtyDays.has(day)) return false;
    const now = Date.now();
    const last = this.lastRollupAt.get(day) ?? 0;
    if (minIntervalMs > 0 && now - last < minIntervalMs) return false;
    rollupDay(db, day);
    this.dirtyDays.delete(day);
    this.lastRollupAt.set(day, now);
    return true;
  }

  flushAllDirty(db: StatsDb): string[] {
    const days = Array.from(this.dirtyDays);
    for (const d of days) {
      rollupDay(db, d);
      this.dirtyDays.delete(d);
      this.lastRollupAt.set(d, Date.now());
    }
    return days;
  }
}

export function insertEvent(db: StatsDb, ev: EventRecord, rollupState?: RollupState): void {
  const stmt = db.prepare(`
    INSERT INTO events (
      ts, day, hour, site, type, path, referrer_host, visitor_hash, os,
      download_name, download_platform, download_version
    ) VALUES (
      @ts, @day, @hour, @site, @type, @path, @referrerHost, @visitorHash, @os,
      @downloadName, @downloadPlatform, @downloadVersion
    )
  `);
  stmt.run(ev);
  rollupState?.markDirty(ev.day);
}

/**
 * 对指定自然日执行全量精确汇总（幂等覆盖 hourly_stats 与 5 张 daily_* 快照表）
 */
export function rollupDay(db: StatsDb, day: string): void {
  const runTx = db.transaction((targetDay: string) => {
    // 1. 小时快照
    db.prepare(`DELETE FROM hourly_stats WHERE day = ?`).run(targetDay);
    db.prepare(`
      INSERT INTO hourly_stats (hour, site, day, pv, uv, downloads)
      SELECT
        hour,
        site,
        day,
        SUM(CASE WHEN type = 'pv' THEN 1 ELSE 0 END) AS pv,
        COUNT(DISTINCT visitor_hash) AS uv,
        SUM(CASE WHEN type = 'download' THEN 1 ELSE 0 END) AS downloads
      FROM events
      WHERE day = ?
      GROUP BY hour, site, day
    `).run(targetDay);

    // 2. 站点日结快照
    db.prepare(`DELETE FROM daily_site_stats WHERE day = ?`).run(targetDay);
    db.prepare(`
      INSERT INTO daily_site_stats (day, site, pv, uv, downloads)
      SELECT
        day,
        site,
        SUM(CASE WHEN type = 'pv' THEN 1 ELSE 0 END) AS pv,
        COUNT(DISTINCT visitor_hash) AS uv,
        SUM(CASE WHEN type = 'download' THEN 1 ELSE 0 END) AS downloads
      FROM events
      WHERE day = ?
      GROUP BY day, site
    `).run(targetDay);

    // 3. 页面日结快照
    db.prepare(`DELETE FROM daily_page_stats WHERE day = ?`).run(targetDay);
    db.prepare(`
      INSERT INTO daily_page_stats (day, site, path, pv, uv)
      SELECT
        day,
        site,
        path,
        COUNT(*) AS pv,
        COUNT(DISTINCT visitor_hash) AS uv
      FROM events
      WHERE day = ? AND type = 'pv'
      GROUP BY day, site, path
    `).run(targetDay);

    // 4. 下载日结快照
    db.prepare(`DELETE FROM daily_download_stats WHERE day = ?`).run(targetDay);
    db.prepare(`
      INSERT INTO daily_download_stats (day, site, name, platform, version, count)
      SELECT
        day,
        site,
        download_name AS name,
        download_platform AS platform,
        download_version AS version,
        COUNT(*) AS count
      FROM events
      WHERE day = ? AND type = 'download' AND download_name != ''
      GROUP BY day, site, download_name, download_platform, download_version
    `).run(targetDay);

    // 5. 来源日结快照（按 PV 独立访客）
    db.prepare(`DELETE FROM daily_referrer_stats WHERE day = ?`).run(targetDay);
    db.prepare(`
      INSERT INTO daily_referrer_stats (day, site, host, uv)
      SELECT
        day,
        site,
        referrer_host AS host,
        COUNT(DISTINCT visitor_hash) AS uv
      FROM events
      WHERE day = ? AND type = 'pv'
      GROUP BY day, site, referrer_host
    `).run(targetDay);

    // 6. 系统日结快照
    db.prepare(`DELETE FROM daily_os_stats WHERE day = ?`).run(targetDay);
    db.prepare(`
      INSERT INTO daily_os_stats (day, site, os, uv)
      SELECT
        day,
        site,
        os,
        COUNT(DISTINCT visitor_hash) AS uv
      FROM events
      WHERE day = ?
      GROUP BY day, site, os
    `).run(targetDay);
  });

  runTx(day);
}

export interface CleanupResult {
  eventsDeleted: number;
  hourlyDeleted: number;
  eventCutoffDay: string;
  hourlyCutoffDay: string;
}

/**
 * 清理超期的原始明细（默认 90 天）与小时快照（默认 30 天），日结快照永久保留
 */
export function cleanupOldData(
  db: StatsDb,
  today: string,
  eventRetentionDays: number,
  hourlyRetentionDays: number
): CleanupResult {
  const eventCutoffDay = shiftDay(today, -eventRetentionDays);
  const hourlyCutoffDay = shiftDay(today, -hourlyRetentionDays);

  const evRes = db.prepare(`DELETE FROM events WHERE day < ?`).run(eventCutoffDay);
  const hrRes = db.prepare(`DELETE FROM hourly_stats WHERE day < ?`).run(hourlyCutoffDay);

  if (evRes.changes > 0 || hrRes.changes > 0) {
    db.pragma('incremental_vacuum(200)');
  }

  return {
    eventsDeleted: evRes.changes,
    hourlyDeleted: hrRes.changes,
    eventCutoffDay,
    hourlyCutoffDay
  };
}

function getMeta(db: StatsDb, key: string): string | null {
  const row = db.prepare(`SELECT value FROM meta_kv WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

function setMeta(db: StatsDb, key: string, value: string): void {
  db.prepare(
    `INSERT INTO meta_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export function runDailyFinalizeIfNeeded(
  db: StatsDb,
  cfg: AppConfig,
  logger: StructuredLogger,
  now: Date = new Date()
): boolean {
  const today = formatLocalDay(now);
  const yesterday = shiftDay(today, -1);
  const lastFinalized = getMeta(db, 'last_finalized_day');
  if (lastFinalized === yesterday) return false;

  rollupDay(db, yesterday);
  const cleaned = cleanupOldData(
    db,
    today,
    cfg.runtime.eventRetentionDays,
    cfg.runtime.hourlyRetentionDays
  );
  setMeta(db, 'last_finalized_day', yesterday);
  logger.info('daily rollup finalized and old records cleaned', {
    event: 'rollup.daily_finalized',
    finalized_day: yesterday,
    events_deleted: cleaned.eventsDeleted,
    hourly_deleted: cleaned.hourlyDeleted,
    event_cutoff_day: cleaned.eventCutoffDay,
    hourly_cutoff_day: cleaned.hourlyCutoffDay
  });
  return true;
}

export function startMaintenanceScheduler(
  db: StatsDb,
  cfg: AppConfig,
  rollupState: RollupState,
  logger: StructuredLogger,
  intervalMs = 60_000
): () => void {
  // 启动时确保昨日已日结
  try {
    runDailyFinalizeIfNeeded(db, cfg, logger);
  } catch (err) {
    logger.error('initial daily finalize failed', {
      event: 'rollup.init_failed',
      err: { type: (err as Error).name, message: (err as Error).message }
    });
  }

  const timer = setInterval(() => {
    try {
      rollupState.flushAllDirty(db);
      runDailyFinalizeIfNeeded(db, cfg, logger);
    } catch (err) {
      logger.error('maintenance scheduler tick failed', {
        event: 'rollup.tick_failed',
        err: { type: (err as Error).name, message: (err as Error).message }
      });
    }
  }, intervalMs);

  timer.unref();
  return () => clearInterval(timer);
}

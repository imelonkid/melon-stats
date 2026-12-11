import { formatLocalDay, listDaysRange, shiftDay } from '../utils/visitor.js';
import type { StatsDb } from './database.js';
import type { RollupState } from './rollup.js';

export type StatsRange = 'today' | '7d' | '30d';

export interface SeriesPoint {
  label: string;
  fullLabel: string;
  pv: number;
  uv: number;
  downloads: number;
}

export interface SiteOverviewRow {
  site: string;
  pv: number;
  uv: number;
  downloads: number;
  conversionRate: number;
  sparkline: number[];
}

export interface DownloadItem {
  site: string;
  name: string;
  platform: string;
  version: string;
  count: number;
}

export interface ReferrerItem {
  host: string;
  uv: number;
}

export interface PageItem {
  path: string;
  pv: number;
  uv: number;
}

export interface OsItem {
  os: string;
  uv: number;
}

export interface OverviewResponse {
  range: StatsRange;
  today: string;
  totals: {
    pv: number;
    uv: number;
    downloads: number;
    activeSites: number;
    registeredSites: number;
    conversionRate: number;
    delta: {
      pv: number | null;
      uv: number | null;
      downloads: number | null;
    };
  };
  series: SeriesPoint[];
  sites: SiteOverviewRow[];
  topDownloads: DownloadItem[];
  topReferrers: ReferrerItem[];
}

export interface SiteDetailResponse {
  site: string;
  range: StatsRange;
  today: string;
  totals: {
    pv: number;
    uv: number;
    downloads: number;
    pvPerUv: number;
    conversionRate: number;
    delta: {
      pv: number | null;
      uv: number | null;
      downloads: number | null;
    };
  };
  series: SeriesPoint[];
  pages: PageItem[];
  downloads: DownloadItem[];
  referrers: ReferrerItem[];
  os: OsItem[];
}

export interface SummaryResponse {
  days: number;
  from: string;
  to: string;
  totals: { pv: number; uv: number; downloads: number };
  sites: Array<{ site: string; pv: number; uv: number; downloads: number }>;
}

export function parseRange(raw: unknown): StatsRange {
  if (raw === 'today' || raw === '7d' || raw === '30d') return raw;
  return '7d';
}

function calcDelta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

function getWindowBounds(range: StatsRange, today: string): {
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  daysCount: number;
} {
  if (range === 'today') {
    const yesterday = shiftDay(today, -1);
    return { from: today, to: today, prevFrom: yesterday, prevTo: yesterday, daysCount: 1 };
  }
  const daysCount = range === '7d' ? 7 : 30;
  const from = shiftDay(today, -(daysCount - 1));
  const prevTo = shiftDay(from, -1);
  const prevFrom = shiftDay(prevTo, -(daysCount - 1));
  return { from, to: today, prevFrom, prevTo, daysCount };
}

function buildHourlySeries(db: StatsDb, day: string, site?: string): SeriesPoint[] {
  const rows = (
    site
      ? db
          .prepare(
            `SELECT hour, pv, uv, downloads FROM hourly_stats WHERE day = ? AND site = ?`
          )
          .all(day, site)
      : db
          .prepare(
            `SELECT hour, SUM(pv) AS pv, SUM(uv) AS uv, SUM(downloads) AS downloads
             FROM hourly_stats WHERE day = ? GROUP BY hour`
          )
          .all(day)
  ) as Array<{ hour: string; pv: number; uv: number; downloads: number }>;

  const byHour = new Map(rows.map((r) => [r.hour, r]));
  const points: SeriesPoint[] = [];
  for (let h = 0; h < 24; h++) {
    const hh = String(h).padStart(2, '0');
    const key = `${day}T${hh}`;
    const r = byHour.get(key);
    points.push({
      label: `${hh}:00`,
      fullLabel: `${day} ${hh}:00`,
      pv: r?.pv ?? 0,
      uv: r?.uv ?? 0,
      downloads: r?.downloads ?? 0
    });
  }
  return points;
}

function buildDailySeries(db: StatsDb, today: string, count: number, site?: string): SeriesPoint[] {
  const days = listDaysRange(today, count);
  const from = days[0];
  const rows = (
    site
      ? db
          .prepare(
            `SELECT day, pv, uv, downloads FROM daily_site_stats
             WHERE site = ? AND day BETWEEN ? AND ?`
          )
          .all(site, from, today)
      : db
          .prepare(
            `SELECT day, SUM(pv) AS pv, SUM(uv) AS uv, SUM(downloads) AS downloads
             FROM daily_site_stats WHERE day BETWEEN ? AND ? GROUP BY day`
          )
          .all(from, today)
  ) as Array<{ day: string; pv: number; uv: number; downloads: number }>;

  const byDay = new Map(rows.map((r) => [r.day, r]));
  return days.map((d) => {
    const r = byDay.get(d);
    return {
      label: d.slice(5),
      fullLabel: d,
      pv: r?.pv ?? 0,
      uv: r?.uv ?? 0,
      downloads: r?.downloads ?? 0
    };
  });
}

function sumSiteWindow(
  db: StatsDb,
  from: string,
  to: string,
  site?: string
): { pv: number; uv: number; downloads: number } {
  const row = (
    site
      ? db
          .prepare(
            `SELECT COALESCE(SUM(pv), 0) AS pv, COALESCE(SUM(uv), 0) AS uv, COALESCE(SUM(downloads), 0) AS downloads
             FROM daily_site_stats WHERE site = ? AND day BETWEEN ? AND ?`
          )
          .get(site, from, to)
      : db
          .prepare(
            `SELECT COALESCE(SUM(pv), 0) AS pv, COALESCE(SUM(uv), 0) AS uv, COALESCE(SUM(downloads), 0) AS downloads
             FROM daily_site_stats WHERE day BETWEEN ? AND ?`
          )
          .get(from, to)
  ) as { pv: number; uv: number; downloads: number };
  return row;
}

export function getOverview(
  db: StatsDb,
  range: StatsRange,
  allowedSites: Set<string>,
  rollupState?: RollupState,
  now: Date = new Date()
): OverviewResponse {
  const today = formatLocalDay(now);
  rollupState?.flushIfNeeded(db, today, 2000);

  const bounds = getWindowBounds(range, today);
  const current = sumSiteWindow(db, bounds.from, bounds.to);
  const previous = sumSiteWindow(db, bounds.prevFrom, bounds.prevTo);

  const series =
    range === 'today'
      ? buildHourlySeries(db, today)
      : buildDailySeries(db, today, bounds.daysCount);

  const siteAggRows = db
    .prepare(
      `SELECT site, SUM(pv) AS pv, SUM(uv) AS uv, SUM(downloads) AS downloads
       FROM daily_site_stats WHERE day BETWEEN ? AND ? GROUP BY site`
    )
    .all(bounds.from, bounds.to) as Array<{
    site: string;
    pv: number;
    uv: number;
    downloads: number;
  }>;

  const siteMap = new Map(siteAggRows.map((r) => [r.site, r]));
  // 把白名单内暂无数据的站点也补进列表，方便观察全量静态站
  const allSiteNames = new Set<string>([...allowedSites, ...siteMap.keys()]);

  // 7 天 sparkline 数据
  const sparkDays = listDaysRange(today, 7);
  const sparkRows = db
    .prepare(
      `SELECT site, day, pv FROM daily_site_stats WHERE day BETWEEN ? AND ?`
    )
    .all(sparkDays[0], today) as Array<{ site: string; day: string; pv: number }>;
  const sparkMap = new Map<string, Map<string, number>>();
  for (const sr of sparkRows) {
    let m = sparkMap.get(sr.site);
    if (!m) {
      m = new Map();
      sparkMap.set(sr.site, m);
    }
    m.set(sr.day, sr.pv);
  }

  const sites: SiteOverviewRow[] = Array.from(allSiteNames)
    .map((site) => {
      const r = siteMap.get(site);
      const pv = r?.pv ?? 0;
      const uv = r?.uv ?? 0;
      const downloads = r?.downloads ?? 0;
      const sm = sparkMap.get(site);
      return {
        site,
        pv,
        uv,
        downloads,
        conversionRate: uv > 0 ? Number((downloads / uv).toFixed(4)) : 0,
        sparkline: sparkDays.map((d) => sm?.get(d) ?? 0)
      };
    })
    .sort((a, b) => b.pv - a.pv || a.site.localeCompare(b.site));

  const topDownloads = db
    .prepare(
      `SELECT site, name, platform, version, SUM(count) AS count
       FROM daily_download_stats
       WHERE day BETWEEN ? AND ?
       GROUP BY site, name, platform, version
       ORDER BY count DESC
       LIMIT 10`
    )
    .all(bounds.from, bounds.to) as DownloadItem[];

  const topReferrers = db
    .prepare(
      `SELECT host, SUM(uv) AS uv
       FROM daily_referrer_stats
       WHERE day BETWEEN ? AND ?
       GROUP BY host
       ORDER BY uv DESC
       LIMIT 10`
    )
    .all(bounds.from, bounds.to) as ReferrerItem[];

  const activeSites = sites.filter((s) => s.pv > 0 || s.downloads > 0).length;

  return {
    range,
    today,
    totals: {
      pv: current.pv,
      uv: current.uv,
      downloads: current.downloads,
      activeSites,
      registeredSites: allSiteNames.size,
      conversionRate: current.uv > 0 ? Number((current.downloads / current.uv).toFixed(4)) : 0,
      delta: {
        pv: calcDelta(current.pv, previous.pv),
        uv: calcDelta(current.uv, previous.uv),
        downloads: calcDelta(current.downloads, previous.downloads)
      }
    },
    series,
    sites,
    topDownloads,
    topReferrers
  };
}

export function getSiteDetail(
  db: StatsDb,
  site: string,
  range: StatsRange,
  rollupState?: RollupState,
  now: Date = new Date()
): SiteDetailResponse {
  const today = formatLocalDay(now);
  rollupState?.flushIfNeeded(db, today, 2000);

  const bounds = getWindowBounds(range, today);
  const current = sumSiteWindow(db, bounds.from, bounds.to, site);
  const previous = sumSiteWindow(db, bounds.prevFrom, bounds.prevTo, site);

  const series =
    range === 'today'
      ? buildHourlySeries(db, today, site)
      : buildDailySeries(db, today, bounds.daysCount, site);

  const pages = db
    .prepare(
      `SELECT path, SUM(pv) AS pv, SUM(uv) AS uv
       FROM daily_page_stats
       WHERE site = ? AND day BETWEEN ? AND ?
       GROUP BY path
       ORDER BY pv DESC
       LIMIT 20`
    )
    .all(site, bounds.from, bounds.to) as PageItem[];

  const downloads = db
    .prepare(
      `SELECT site, name, platform, version, SUM(count) AS count
       FROM daily_download_stats
       WHERE site = ? AND day BETWEEN ? AND ?
       GROUP BY site, name, platform, version
       ORDER BY count DESC
       LIMIT 20`
    )
    .all(site, bounds.from, bounds.to) as DownloadItem[];

  const referrers = db
    .prepare(
      `SELECT host, SUM(uv) AS uv
       FROM daily_referrer_stats
       WHERE site = ? AND day BETWEEN ? AND ?
       GROUP BY host
       ORDER BY uv DESC
       LIMIT 15`
    )
    .all(site, bounds.from, bounds.to) as ReferrerItem[];

  const os = db
    .prepare(
      `SELECT os, SUM(uv) AS uv
       FROM daily_os_stats
       WHERE site = ? AND day BETWEEN ? AND ?
       GROUP BY os
       ORDER BY uv DESC`
    )
    .all(site, bounds.from, bounds.to) as OsItem[];

  return {
    site,
    range,
    today,
    totals: {
      pv: current.pv,
      uv: current.uv,
      downloads: current.downloads,
      pvPerUv: current.uv > 0 ? Number((current.pv / current.uv).toFixed(2)) : 0,
      conversionRate: current.uv > 0 ? Number((current.downloads / current.uv).toFixed(4)) : 0,
      delta: {
        pv: calcDelta(current.pv, previous.pv),
        uv: calcDelta(current.uv, previous.uv),
        downloads: calcDelta(current.downloads, previous.downloads)
      }
    },
    series,
    pages,
    downloads,
    referrers,
    os
  };
}

export function getSummary(
  db: StatsDb,
  days: number,
  rollupState?: RollupState,
  now: Date = new Date()
): SummaryResponse {
  const safeDays = Math.min(Math.max(Math.floor(days) || 7, 1), 365);
  const today = formatLocalDay(now);
  rollupState?.flushIfNeeded(db, today, 2000);
  const from = shiftDay(today, -(safeDays - 1));

  const totals = sumSiteWindow(db, from, today);
  const sites = db
    .prepare(
      `SELECT site, SUM(pv) AS pv, SUM(uv) AS uv, SUM(downloads) AS downloads
       FROM daily_site_stats
       WHERE day BETWEEN ? AND ?
       GROUP BY site
       ORDER BY pv DESC`
    )
    .all(from, today) as Array<{ site: string; pv: number; uv: number; downloads: number }>;

  return { days: safeDays, from, to: today, totals, sites };
}

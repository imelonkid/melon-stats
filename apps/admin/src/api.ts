import axios from 'axios';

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

export interface OverviewData {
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

export interface SiteDetailData {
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

export interface MeData {
  user: string;
  name: string;
  role: string;
  ssoEnabled: boolean;
  version: string;
  runtime: {
    allowedSites: string[];
    eventRetentionDays: number;
    hourlyRetentionDays: number;
    configSource: string;
    configLoadedAt: string;
  };
}

interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  traceId: string;
}

const http = axios.create({
  baseURL: '/api/v1',
  timeout: 10000
});

async function unwrap<T>(promise: Promise<{ data: ApiEnvelope<T> }>): Promise<T> {
  const res = await promise;
  if (res.data.code !== 0) {
    throw new Error(res.data.message || 'API error');
  }
  return res.data.data;
}

export const api = {
  getMe: () => unwrap<MeData>(http.get('/me')),
  getOverview: (range: StatsRange) => unwrap<OverviewData>(http.get('/sites', { params: { range } })),
  getSiteDetail: (site: string, range: StatsRange) =>
    unwrap<SiteDetailData>(http.get(`/sites/${encodeURIComponent(site)}`, { params: { range } }))
};

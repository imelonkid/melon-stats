import { createHash } from 'node:crypto';

const BOT_UA_RE =
  /bot|crawl|spider|slurp|mediapartners|facebookexternalhit|bingpreview|bytespider|petalbot|semrush|ahrefs|mj12bot|dotbot|yandex|baiduspider|sogou|360spider|headlesschrome|phantomjs|puppeteer|playwright|lighthouse|curl\/|wget\/|python-requests|go-http-client|httpie|scrapy|uptimerobot|gatus|pingdom|statuscake|datadog/i;

export function isBotUserAgent(ua: string): boolean {
  const trimmed = ua.trim();
  if (!trimmed || trimmed.length < 8) return true;
  return BOT_UA_RE.test(trimmed);
}

/**
 * 口径 A：无 Cookie 日盐去重哈希（每日自动轮换，不落盘明文 IP）
 */
export function computeDailyVisitorHash(
  secret: string,
  day: string,
  site: string,
  ip: string,
  ua: string
): string {
  return createHash('sha256')
    .update(`${secret}|${day}|${site}|${ip}|${ua}`)
    .digest('hex')
    .slice(0, 24);
}

export function parseOs(ua: string): string {
  if (/iphone|ipad|ipod|ios/i.test(ua)) return 'iOS';
  if (/android/i.test(ua)) return 'Android';
  if (/mac os x|macintosh/i.test(ua)) return 'macOS';
  if (/windows nt/i.test(ua)) return 'Windows';
  if (/linux|x11/i.test(ua)) return 'Linux';
  return '其他';
}

export function normalizeSite(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[:/].*$/, '');
  if (!cleaned || cleaned.length > 120 || !/^[a-z0-9.-]+$/.test(cleaned)) return '';
  return cleaned;
}

export function normalizePath(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const cleaned = raw.trim().split(/[?#]/)[0] || '/';
  const withSlash = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return withSlash.slice(0, 200);
}

export function normalizeReferrerHost(raw: unknown, currentSite: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return '直接访问';
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || host === currentSite.replace(/^www\./, '')) {
      return '直接访问';
    }
    return host.slice(0, 120);
  } catch {
    return '直接访问';
  }
}

export function normalizeLabel(raw: unknown, fallback: string, maxLen = 120): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[\r\n\t]+/g, ' ');
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function getDateParts(date: Date, timeZone = process.env.TZ || 'Asia/Shanghai'): {
  year: string;
  month: string;
  day: string;
  hour: string;
} {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23'
  });
  const parts = fmt.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const rawHour = pick('hour');
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: rawHour === '24' ? '00' : rawHour
  };
}

export function formatLocalDay(date: Date = new Date()): string {
  const p = getDateParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

export function formatLocalHour(date: Date = new Date()): string {
  const p = getDateParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}`;
}

export function shiftDay(dayStr: string, offsetDays: number): string {
  const [y, m, d] = dayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function listDaysRange(endDay: string, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(shiftDay(endDay, -i));
  }
  return out;
}

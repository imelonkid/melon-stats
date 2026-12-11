import { randomBytes } from 'node:crypto';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

const SENSITIVE_KEY_RE =
  /^(password|pwd|token|access_token|refresh_token|authorization|cookie|secret|code|id_card|openid|unionid|session_key)$/i;

const PHONE_RE = /(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g;

function maskString(val: string): string {
  return val.replace(PHONE_RE, '$1****$2');
}

export function sanitizeValue(val: unknown, depth = 0): unknown {
  if (depth > 6) return '[truncated]';
  if (typeof val === 'string') return maskString(val);
  if (Array.isArray(val)) return val.map((item) => sanitizeValue(item, depth + 1));
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '***';
      } else if (/^(phone|mobile)$/i.test(k) && typeof v === 'string') {
        out[k] = maskString(v);
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }
  return val;
}

export function normalizeTraceId(headerVal?: string | string[]): string {
  const raw = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (raw && /^[a-f0-9]{32}$/i.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return randomBytes(16).toString('hex');
}

export class StructuredLogger {
  private level: LogLevel;
  private readonly service: string;
  private readonly version: string;

  constructor(opts: { level?: LogLevel; service?: string; version?: string } = {}) {
    this.level = opts.level ?? 'info';
    this.service = opts.service ?? (process.env.OTEL_SERVICE_NAME || 'melon-stats');
    this.version = opts.version ?? (process.env.APP_VERSION || 'dev');
  }

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  getLevel(): LogLevel {
    return this.level;
  }

  log(level: LogLevel, msg: string, fields: Record<string, unknown> = {}): void {
    if (LEVEL_RANK[level] < LEVEL_RANK[this.level]) return;
    const record: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      service: this.service,
      version: this.version,
      msg: maskString(msg),
      ...(sanitizeValue(fields) as Record<string, unknown>)
    };
    process.stdout.write(JSON.stringify(record) + '\n');
  }

  debug(msg: string, fields?: Record<string, unknown>): void {
    this.log('debug', msg, fields);
  }

  info(msg: string, fields?: Record<string, unknown>): void {
    this.log('info', msg, fields);
  }

  warn(msg: string, fields?: Record<string, unknown>): void {
    this.log('warn', msg, fields);
  }

  error(msg: string, fields?: Record<string, unknown>): void {
    this.log('error', msg, fields);
  }
}

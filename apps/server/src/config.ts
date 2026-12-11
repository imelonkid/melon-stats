import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { LogLevel, StructuredLogger } from './logger.js';

export interface RuntimeSettings {
  allowedSites: Set<string>;
  eventRetentionDays: number;
  hourlyRetentionDays: number;
  logLevel: LogLevel;
  trustedUserHeader: string;
  trustedNameHeader: string;
  trustedRoleHeader: string;
  configSource: 'env' | 'runtime_file';
  configLoadedAt: string;
}

export interface AppConfig {
  appEnv: 'dev' | 'prod';
  appVersion: string;
  host: string;
  collectPort: number;
  adminPort: number;
  dataDir: string;
  visitorSaltSecret: string;
  runtimeConfigFile: string;
  runtime: RuntimeSettings;
}

const VALID_LOG_LEVELS = new Set<LogLevel>(['debug', 'info', 'warn', 'error']);

export function parseSiteList(raw: unknown): Set<string> {
  const result = new Set<string>();
  const push = (item: string) => {
    const cleaned = item.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (cleaned && /^[a-z0-9.-]+$/.test(cleaned)) {
      result.add(cleaned);
    }
  };
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') push(item);
    }
  } else if (typeof raw === 'string') {
    for (const part of raw.split(/[\s,;]+/)) {
      if (part) push(part);
    }
  }
  return result;
}

function parsePositiveInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (Number.isFinite(n) && n >= min && n <= max) return Math.floor(n);
  return fallback;
}

function parseLogLevel(raw: unknown, fallback: LogLevel): LogLevel {
  const s = String(raw ?? '').trim().toLowerCase() as LogLevel;
  return VALID_LOG_LEVELS.has(s) ? s : fallback;
}

function parseHeaderName(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  return /^[a-z0-9-]+$/.test(s) ? s : '';
}

function parseRuntimeRecord(
  rec: Record<string, unknown>,
  base: RuntimeSettings,
  source: 'env' | 'runtime_file'
): RuntimeSettings {
  return {
    allowedSites:
      rec.ALLOWED_SITES !== undefined ? parseSiteList(rec.ALLOWED_SITES) : new Set(base.allowedSites),
    eventRetentionDays:
      rec.EVENT_RETENTION_DAYS !== undefined
        ? parsePositiveInt(rec.EVENT_RETENTION_DAYS, base.eventRetentionDays, 7, 3650)
        : base.eventRetentionDays,
    hourlyRetentionDays:
      rec.HOURLY_RETENTION_DAYS !== undefined
        ? parsePositiveInt(rec.HOURLY_RETENTION_DAYS, base.hourlyRetentionDays, 1, 365)
        : base.hourlyRetentionDays,
    logLevel:
      rec.LOG_LEVEL !== undefined ? parseLogLevel(rec.LOG_LEVEL, base.logLevel) : base.logLevel,
    trustedUserHeader:
      rec.TRUSTED_USER_HEADER !== undefined
        ? parseHeaderName(rec.TRUSTED_USER_HEADER)
        : base.trustedUserHeader,
    trustedNameHeader:
      rec.TRUSTED_NAME_HEADER !== undefined
        ? parseHeaderName(rec.TRUSTED_NAME_HEADER)
        : base.trustedNameHeader,
    trustedRoleHeader:
      rec.TRUSTED_ROLE_HEADER !== undefined
        ? parseHeaderName(rec.TRUSTED_ROLE_HEADER)
        : base.trustedRoleHeader,
    configSource: source,
    configLoadedAt: new Date().toISOString()
  };
}

export function loadInitialConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const appEnv: 'dev' | 'prod' = env.APP_ENV === 'prod' ? 'prod' : 'dev';
  const visitorSaltSecret = (env.VISITOR_SALT_SECRET || '').trim();
  if (appEnv === 'prod' && visitorSaltSecret.length < 16) {
    throw new Error('VISITOR_SALT_SECRET must be at least 16 characters in prod mode');
  }

  const baseRuntime: RuntimeSettings = {
    allowedSites: parseSiteList(env.ALLOWED_SITES ?? ''),
    eventRetentionDays: parsePositiveInt(env.EVENT_RETENTION_DAYS, 90, 7, 3650),
    hourlyRetentionDays: parsePositiveInt(env.HOURLY_RETENTION_DAYS, 30, 1, 365),
    logLevel: parseLogLevel(env.LOG_LEVEL, 'info'),
    trustedUserHeader: parseHeaderName(env.TRUSTED_USER_HEADER),
    trustedNameHeader: parseHeaderName(env.TRUSTED_NAME_HEADER),
    trustedRoleHeader: parseHeaderName(env.TRUSTED_ROLE_HEADER),
    configSource: 'env',
    configLoadedAt: new Date().toISOString()
  };

  const runtimeConfigFile = (env.RUNTIME_CONFIG_FILE || '').trim();
  const cfg: AppConfig = {
    appEnv,
    appVersion: (env.APP_VERSION || 'dev').trim(),
    host: (env.HOST || '127.0.0.1').trim(),
    collectPort: parsePositiveInt(env.COLLECT_PORT, 9101, 1, 65535),
    adminPort: parsePositiveInt(env.ADMIN_PORT, 9102, 1, 65535),
    dataDir: path.resolve(env.DATA_DIR || './data'),
    visitorSaltSecret: visitorSaltSecret || 'dev-local-salt-not-for-prod',
    runtimeConfigFile,
    runtime: baseRuntime
  };

  if (runtimeConfigFile && fs.existsSync(runtimeConfigFile)) {
    const raw = fs.readFileSync(runtimeConfigFile, 'utf8');
    const parsed = YAML.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      cfg.runtime = parseRuntimeRecord(parsed as Record<string, unknown>, baseRuntime, 'runtime_file');
    }
  }

  return cfg;
}

export function startRuntimeConfigWatcher(
  cfg: AppConfig,
  logger: StructuredLogger,
  intervalMs = 15_000
): () => void {
  if (!cfg.runtimeConfigFile) return () => {};
  const filePath = cfg.runtimeConfigFile;
  let lastMtimeMs = 0;

  try {
    if (fs.existsSync(filePath)) {
      lastMtimeMs = fs.statSync(filePath).mtimeMs;
    }
  } catch {
    // ignore initial stat error
  }

  const baseCopy = { ...cfg.runtime, allowedSites: new Set(cfg.runtime.allowedSites) };

  const timer = setInterval(() => {
    try {
      if (!fs.existsSync(filePath)) return;
      const stat = fs.statSync(filePath);
      if (stat.mtimeMs === lastMtimeMs) return;
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = YAML.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('runtime config must be a YAML mapping');
      }
      cfg.runtime = parseRuntimeRecord(parsed as Record<string, unknown>, baseCopy, 'runtime_file');
      logger.setLevel(cfg.runtime.logLevel);
      lastMtimeMs = stat.mtimeMs;
      logger.info('runtime config reloaded', {
        event: 'config.reloaded',
        allowed_sites_count: cfg.runtime.allowedSites.size,
        event_retention_days: cfg.runtime.eventRetentionDays,
        hourly_retention_days: cfg.runtime.hourlyRetentionDays,
        log_level: cfg.runtime.logLevel
      });
    } catch (err) {
      logger.error('failed to reload runtime config, keeping previous valid config', {
        event: 'config.reload_failed',
        err: { type: (err as Error).name, message: (err as Error).message }
      });
    }
  }, intervalMs);

  timer.unref();
  return () => clearInterval(timer);
}

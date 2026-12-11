import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config.js';
import type { StatsDb } from '../db/database.js';
import { insertEvent, type RollupState } from '../db/rollup.js';
import type { StructuredLogger } from '../logger.js';
import {
  computeDailyVisitorHash,
  formatLocalDay,
  formatLocalHour,
  isBotUserAgent,
  normalizeLabel,
  normalizePath,
  normalizeReferrerHost,
  normalizeSite,
  parseOs
} from '../utils/visitor.js';
import { TRACKER_SCRIPT } from '../utils/tracker.js';

interface CollectPayload {
  t?: unknown;
  s?: unknown;
  p?: unknown;
  r?: unknown;
  n?: unknown;
  m?: {
    platform?: unknown;
    version?: unknown;
  };
}

function getClientIp(req: FastifyRequest): string {
  const xRealIp = req.headers['x-real-ip'];
  if (typeof xRealIp === 'string' && xRealIp.trim()) return xRealIp.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || '0.0.0.0';
}

function isSiteAllowed(site: string, cfg: AppConfig): boolean {
  if (cfg.runtime.allowedSites.size === 0) {
    return cfg.appEnv === 'dev';
  }
  return cfg.runtime.allowedSites.has(site);
}

export function registerCollectRoutes(
  app: FastifyInstance,
  deps: {
    cfg: AppConfig;
    db: StatsDb;
    rollupState: RollupState;
    logger: StructuredLogger;
  }
): void {
  const { cfg, db, rollupState, logger } = deps;

  // 兼容 navigator.sendBeacon 可能发出的 text/plain JSON 负载
  app.addContentTypeParser(
    'text/plain',
    { parseAs: 'string', bodyLimit: 4096 },
    (_req, body, done) => {
      try {
        done(null, JSON.parse(body as string));
      } catch {
        done(null, null);
      }
    }
  );

  app.get('/health', async () => ({
    ok: true,
    version: cfg.appVersion,
    role: 'collect'
  }));

  app.get('/s.js', async (_req, reply) => {
    reply
      .header('Content-Type', 'application/javascript; charset=utf-8')
      .header('Cache-Control', 'public, max-age=3600')
      .send(TRACKER_SCRIPT);
  });

  app.post('/e', { bodyLimit: 4096 }, async (req, reply) => {
    const body = req.body as CollectPayload | null;
    if (!body || typeof body !== 'object') {
      return reply.code(204).send();
    }

    const type = body.t === 'download' ? 'download' : body.t === 'pv' ? 'pv' : null;
    if (!type) return reply.code(204).send();

    const site = normalizeSite(body.s);
    if (!site || !isSiteAllowed(site, cfg)) {
      logger.debug('dropped event for disallowed site', {
        event: 'collect.site_rejected',
        site: site || '(empty)'
      });
      return reply.code(204).send();
    }

    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
    if (isBotUserAgent(ua)) {
      return reply.code(204).send();
    }

    const now = new Date();
    const day = formatLocalDay(now);
    const hour = formatLocalHour(now);
    const ip = getClientIp(req);
    const visitorHash = computeDailyVisitorHash(cfg.visitorSaltSecret, day, site, ip, ua);
    const path = normalizePath(body.p);
    const referrerHost = normalizeReferrerHost(body.r, site);
    const os = parseOs(ua);

    const downloadName =
      type === 'download' ? normalizeLabel(body.n, 'download', 160) : '';
    const downloadPlatform =
      type === 'download' ? normalizeLabel(body.m?.platform, '', 64) : '';
    const downloadVersion =
      type === 'download' ? normalizeLabel(body.m?.version, '', 48) : '';

    insertEvent(
      db,
      {
        ts: now.getTime(),
        day,
        hour,
        site,
        type,
        path,
        referrerHost,
        visitorHash,
        os,
        downloadName,
        downloadPlatform,
        downloadVersion
      },
      rollupState
    );

    return reply.code(204).send();
  });
}

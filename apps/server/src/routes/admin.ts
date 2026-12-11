import fs from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config.js';
import type { StatsDb } from '../db/database.js';
import { getOverview, getSiteDetail, getSummary, parseRange } from '../db/queries.js';
import { rollupDay, type RollupState } from '../db/rollup.js';
import { formatLocalDay, normalizeSite } from '../utils/visitor.js';

function readHeader(req: FastifyRequest, name: string): string {
  if (!name) return '';
  const raw = req.headers[name];
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) return '';
  try {
    return decodeURIComponent(val).trim();
  } catch {
    return val.trim();
  }
}

function okResponse<T>(reply: FastifyReply, traceId: string, data: T): void {
  reply.send({ code: 0, message: 'ok', data, traceId });
}

function errResponse(
  reply: FastifyReply,
  statusCode: number,
  code: number,
  message: string,
  traceId: string
): void {
  reply.code(statusCode).send({ code, message, data: null, traceId });
}

export function registerAdminRoutes(
  app: FastifyInstance,
  deps: {
    cfg: AppConfig;
    db: StatsDb;
    rollupState: RollupState;
    staticDir?: string;
  }
): void {
  const { cfg, db, rollupState, staticDir } = deps;

  app.get('/health', async () => {
    db.prepare('SELECT 1').get();
    return {
      ok: true,
      version: cfg.appVersion,
      role: 'admin',
      db: 'ok'
    };
  });

  // 可选：当配置了 TRUSTED_USER_HEADER 时，校验内网反向代理透传的身份头
  app.addHook('preHandler', async (req, reply) => {
    if (!req.url.startsWith('/api/v1/')) return;
    const userHeader = cfg.runtime.trustedUserHeader;
    if (!userHeader) return;
    const user = readHeader(req, userHeader);
    if (!user) {
      errResponse(reply, 401, 40101, 'missing trusted gateway identity header', req.traceId);
      return reply;
    }
  });

  app.get('/api/v1/me', async (req, reply) => {
    const user = readHeader(req, cfg.runtime.trustedUserHeader) || 'local';
    const name = readHeader(req, cfg.runtime.trustedNameHeader) || user;
    const role = readHeader(req, cfg.runtime.trustedRoleHeader) || 'admin';
    okResponse(reply, req.traceId, {
      user,
      name,
      role,
      ssoEnabled: Boolean(cfg.runtime.trustedUserHeader),
      version: cfg.appVersion,
      runtime: {
        allowedSites: Array.from(cfg.runtime.allowedSites).sort(),
        eventRetentionDays: cfg.runtime.eventRetentionDays,
        hourlyRetentionDays: cfg.runtime.hourlyRetentionDays,
        configSource: cfg.runtime.configSource,
        configLoadedAt: cfg.runtime.configLoadedAt
      }
    });
  });

  app.get('/api/v1/sites', async (req, reply) => {
    const q = req.query as { range?: string };
    const range = parseRange(q.range);
    const data = getOverview(db, range, cfg.runtime.allowedSites, rollupState);
    okResponse(reply, req.traceId, data);
  });

  app.get('/api/v1/sites/:site', async (req, reply) => {
    const params = req.params as { site: string };
    const q = req.query as { range?: string };
    const site = normalizeSite(params.site);
    if (!site) {
      return errResponse(reply, 400, 40001, 'invalid site domain', req.traceId);
    }
    const range = parseRange(q.range);
    const data = getSiteDetail(db, site, range, rollupState);
    okResponse(reply, req.traceId, data);
  });

  app.get('/api/v1/summary', async (req, reply) => {
    const q = req.query as { days?: string };
    const days = Number.parseInt(q.days ?? '7', 10);
    const data = getSummary(db, days, rollupState);
    okResponse(reply, req.traceId, data);
  });

  app.post('/api/v1/admin/rollup', async (req, reply) => {
    const body = (req.body ?? {}) as { day?: string };
    const day =
      typeof body.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.day)
        ? body.day
        : formatLocalDay();
    rollupDay(db, day);
    okResponse(reply, req.traceId, { day, rolledUp: true });
  });

  // 静态挂载 Vue 3 构建产物（内网看板）
  if (staticDir && fs.existsSync(staticDir)) {
    app.register(fastifyStatic, {
      root: staticDir,
      prefix: '/',
      index: 'index.html'
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return errResponse(reply, 404, 40400, 'not found', req.traceId);
      }
      const indexPath = path.join(staticDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        return reply.type('text/html; charset=utf-8').send(fs.readFileSync(indexPath));
      }
      return errResponse(reply, 404, 40400, 'not found', req.traceId);
    });
  }
}

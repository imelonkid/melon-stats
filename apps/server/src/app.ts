import Fastify, { type FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';
import type { StatsDb } from './db/database.js';
import type { RollupState } from './db/rollup.js';
import { normalizeTraceId, type StructuredLogger } from './logger.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerCollectRoutes } from './routes/collect.js';

declare module 'fastify' {
  interface FastifyRequest {
    traceId: string;
    startedAt: number;
  }
}

function createBaseFastify(logger: StructuredLogger, role: 'collect' | 'admin'): FastifyInstance {
  const app = Fastify({ logger: false, trustProxy: true });

  app.addHook('onRequest', async (req, reply) => {
    req.traceId = normalizeTraceId(req.headers['x-request-id']);
    req.startedAt = Date.now();
    reply.header('X-Request-Id', req.traceId);
  });

  app.addHook('onResponse', async (req, reply) => {
    const durationMs = Date.now() - req.startedAt;
    const rawPath = req.url.split('?')[0];
    const isHealth = rawPath === '/health';
    const level = reply.statusCode >= 500 ? 'error' : isHealth ? 'debug' : 'info';
    logger.log(level, `${req.method} ${rawPath} ${reply.statusCode} ${durationMs}ms`, {
      event: 'http.request',
      trace_id: req.traceId,
      port_role: role,
      http: {
        method: req.method,
        route: req.routeOptions?.url || rawPath,
        path: rawPath,
        status: reply.statusCode,
        duration_ms: durationMs
      }
    });
  });

  app.setErrorHandler((err, req, reply) => {
    const e = err as Error & { statusCode?: number };
    const status = e.statusCode && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500;
    logger.error(e.message || 'unhandled error', {
      event: 'http.error',
      trace_id: req.traceId,
      port_role: role,
      err: {
        type: e.name || 'Error',
        message: (e.message || '').slice(0, 300),
        stack: status >= 500 ? (e.stack || '').slice(0, 2000) : undefined
      }
    });
    reply.code(status).send({
      code: status >= 500 ? 50000 : status * 100,
      message: status >= 500 ? 'internal server error' : e.message,
      data: null,
      traceId: req.traceId
    });
  });

  return app;
}

export function buildCollectApp(deps: {
  cfg: AppConfig;
  db: StatsDb;
  rollupState: RollupState;
  logger: StructuredLogger;
}): FastifyInstance {
  const app = createBaseFastify(deps.logger, 'collect');
  registerCollectRoutes(app, deps);
  return app;
}

export function buildAdminApp(deps: {
  cfg: AppConfig;
  db: StatsDb;
  rollupState: RollupState;
  logger: StructuredLogger;
  staticDir?: string;
}): FastifyInstance {
  const app = createBaseFastify(deps.logger, 'admin');
  registerAdminRoutes(app, deps);
  return app;
}

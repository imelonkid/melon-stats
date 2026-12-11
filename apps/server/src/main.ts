import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAdminApp, buildCollectApp } from './app.js';
import { loadInitialConfig, startRuntimeConfigWatcher } from './config.js';
import { openStatsDatabase } from './db/database.js';
import { RollupState, startMaintenanceScheduler } from './db/rollup.js';
import { StructuredLogger } from './logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function bootstrap(): Promise<void> {
  const cfg = loadInitialConfig();
  const logger = new StructuredLogger({
    level: cfg.runtime.logLevel,
    version: cfg.appVersion
  });

  const db = openStatsDatabase(cfg.dataDir);
  const rollupState = new RollupState();

  const staticDir = path.resolve(__dirname, '../../admin/dist');
  const collectApp = buildCollectApp({ cfg, db, rollupState, logger });
  const adminApp = buildAdminApp({ cfg, db, rollupState, logger, staticDir });

  const stopConfigWatch = startRuntimeConfigWatcher(cfg, logger);
  const stopMaintenance = startMaintenanceScheduler(db, cfg, rollupState, logger);

  await collectApp.listen({ host: cfg.host, port: cfg.collectPort });
  await adminApp.listen({ host: cfg.host, port: cfg.adminPort });

  logger.info('melon-stats dual-port server started', {
    event: 'server.started',
    app_env: cfg.appEnv,
    collect_port: cfg.collectPort,
    admin_port: cfg.adminPort,
    allowed_sites_count: cfg.runtime.allowedSites.size,
    event_retention_days: cfg.runtime.eventRetentionDays,
    hourly_retention_days: cfg.runtime.hourlyRetentionDays,
    config_source: cfg.runtime.configSource
  });

  const shutdown = async (signal: string) => {
    logger.info(`received ${signal}, shutting down gracefully`, { event: 'server.shutdown' });
    stopConfigWatch();
    stopMaintenance();
    try {
      rollupState.flushAllDirty(db);
    } catch {
      // ignore flush error on exit
    }
    await Promise.allSettled([collectApp.close(), adminApp.close()]);
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  process.stderr.write(`Fatal startup error: ${(err as Error).stack || String(err)}\n`);
  process.exit(1);
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildAdminApp, buildCollectApp } from '../app.js';
import { loadInitialConfig, type AppConfig } from '../config.js';
import { openStatsDatabase, type StatsDb } from '../db/database.js';
import { cleanupOldData, insertEvent, rollupDay, RollupState } from '../db/rollup.js';
import { sanitizeValue, StructuredLogger } from '../logger.js';
import { computeDailyVisitorHash, formatLocalDay, shiftDay } from '../utils/visitor.js';

describe('melon-stats server', () => {
  let tmpDir: string;
  let db: StatsDb;
  let cfg: AppConfig;
  let rollupState: RollupState;
  let logger: StructuredLogger;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'melon-stats-test-'));
    cfg = loadInitialConfig({
      APP_ENV: 'prod',
      APP_VERSION: 'v0.1.0-test',
      DATA_DIR: tmpDir,
      VISITOR_SALT_SECRET: 'unit-test-secret-must-be-long-enough',
      ALLOWED_SITES: 'alpha.example.com,beta.example.com',
      LOG_LEVEL: 'error'
    });
    db = openStatsDatabase(tmpDir);
    rollupState = new RollupState();
    logger = new StructuredLogger({ level: 'error', version: cfg.appVersion });
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces dual-port physical isolation and exposes /health version', async () => {
    const collectApp = buildCollectApp({ cfg, db, rollupState, logger });
    const adminApp = buildAdminApp({ cfg, db, rollupState, logger });

    const cHealth = await collectApp.inject({ method: 'GET', url: '/health' });
    expect(cHealth.statusCode).toBe(200);
    expect(cHealth.json()).toMatchObject({ ok: true, version: 'v0.1.0-test', role: 'collect' });

    const aHealth = await adminApp.inject({ method: 'GET', url: '/health' });
    expect(aHealth.statusCode).toBe(200);
    expect(aHealth.json()).toMatchObject({ ok: true, version: 'v0.1.0-test', role: 'admin', db: 'ok' });

    // 采集端口绝不暴露查询接口
    const cAdmin = await collectApp.inject({ method: 'GET', url: '/api/v1/sites' });
    expect(cAdmin.statusCode).toBe(404);

    // 看板端口不接受写入
    const aCollect = await adminApp.inject({ method: 'POST', url: '/e', payload: { t: 'pv' } });
    expect(aCollect.statusCode).toBe(404);

    const scriptRes = await collectApp.inject({ method: 'GET', url: '/s.js' });
    expect(scriptRes.statusCode).toBe(200);
    expect(scriptRes.body.length).toBeLessThan(1500);
    expect(scriptRes.body).toContain('data-track="download"');

    await collectApp.close();
    await adminApp.close();
  });

  it('collects PV & download (including text/plain sendBeacon), filters bots and non-whitelisted sites', async () => {
    const collectApp = buildCollectApp({ cfg, db, rollupState, logger });
    const adminApp = buildAdminApp({ cfg, db, rollupState, logger });
    const browserUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15';

    // 同访客两次 PV → 2 PV, 1 UV
    for (const p of ['/', '/guide?utm=1']) {
      const r = await collectApp.inject({
        method: 'POST',
        url: '/e',
        headers: {
          'content-type': 'application/json',
          'user-agent': browserUa,
          'x-real-ip': '198.51.100.7'
        },
        payload: { t: 'pv', s: 'alpha.example.com', p, r: 'https://github.com/imelonkid' }
      });
      expect(r.statusCode).toBe(204);
    }

    // 另一访客通过 text/plain (sendBeacon) 上报下载事件
    const dlRes = await collectApp.inject({
      method: 'POST',
      url: '/e',
      headers: {
        'content-type': 'text/plain;charset=UTF-8',
        'user-agent': browserUa,
        'x-real-ip': '198.51.100.8'
      },
      payload: JSON.stringify({
        t: 'download',
        s: 'alpha.example.com',
        p: '/',
        n: 'App-1.2.0-arm64.dmg',
        m: { platform: 'macOS', version: 'v1.2.0' }
      })
    });
    expect(dlRes.statusCode).toBe(204);

    // Bot UA 应被丢弃
    await collectApp.inject({
      method: 'POST',
      url: '/e',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)',
        'x-real-ip': '198.51.100.9'
      },
      payload: { t: 'pv', s: 'alpha.example.com', p: '/' }
    });

    // 非白名单站点应被丢弃
    await collectApp.inject({
      method: 'POST',
      url: '/e',
      headers: {
        'content-type': 'application/json',
        'user-agent': browserUa,
        'x-real-ip': '198.51.100.10'
      },
      payload: { t: 'pv', s: 'evil.example.org', p: '/' }
    });

    // 强制落盘汇总并校验看板 API
    rollupState.flushAllDirty(db);

    const overviewRes = await adminApp.inject({ method: 'GET', url: '/api/v1/sites?range=today' });
    expect(overviewRes.statusCode).toBe(200);
    const overview = overviewRes.json().data;
    expect(overview.totals.pv).toBe(2);
    expect(overview.totals.uv).toBe(2);
    expect(overview.totals.downloads).toBe(1);
    expect(overview.sites.map((s: { site: string }) => s.site)).toContain('alpha.example.com');
    expect(overview.sites.map((s: { site: string }) => s.site)).toContain('beta.example.com');
    expect(overview.sites.map((s: { site: string }) => s.site)).not.toContain('evil.example.org');

    const detailRes = await adminApp.inject({
      method: 'GET',
      url: '/api/v1/sites/alpha.example.com?range=today'
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json().data;
    expect(detail.pages).toHaveLength(2);
    expect(detail.pages.map((p: { path: string }) => p.path)).toContain('/guide');
    expect(detail.downloads).toHaveLength(1);
    expect(detail.downloads[0]).toMatchObject({
      name: 'App-1.2.0-arm64.dmg',
      platform: 'macOS',
      version: 'v1.2.0',
      count: 1
    });
    expect(detail.referrers[0]).toMatchObject({ host: 'github.com', uv: 1 });
    expect(detail.os[0]).toMatchObject({ os: 'macOS', uv: 2 });

    await collectApp.close();
    await adminApp.close();
  });

  it('rotates daily visitor hash and retains daily snapshots after pruning 90d events & 30d hourly stats', () => {
    const h1 = computeDailyVisitorHash('sec', '2026-12-10', 'a.cn', '1.1.1.1', 'UA');
    const h2 = computeDailyVisitorHash('sec', '2026-12-11', 'a.cn', '1.1.1.1', 'UA');
    expect(h1).not.toBe(h2);

    const today = formatLocalDay();
    const oldDay = shiftDay(today, -100);
    const recentDay = shiftDay(today, -10);

    for (const d of [oldDay, recentDay]) {
      insertEvent(db, {
        ts: Date.now(),
        day: d,
        hour: `${d}T10`,
        site: 'alpha.example.com',
        type: 'pv',
        path: '/',
        referrerHost: '直接访问',
        visitorHash: computeDailyVisitorHash('sec', d, 'alpha.example.com', '1.1.1.1', 'UA'),
        os: 'macOS',
        downloadName: '',
        downloadPlatform: '',
        downloadVersion: ''
      });
      rollupDay(db, d);
    }

    const res = cleanupOldData(db, today, 90, 30);
    expect(res.eventsDeleted).toBe(1);
    expect(res.hourlyDeleted).toBe(1);

    // 100 天前原始明细与小时快照已删，但日结快照永久保留
    const evOld = db.prepare('SELECT COUNT(*) AS c FROM events WHERE day = ?').get(oldDay) as { c: number };
    const hrOld = db.prepare('SELECT COUNT(*) AS c FROM hourly_stats WHERE day = ?').get(oldDay) as { c: number };
    const dailyOld = db
      .prepare('SELECT pv, uv FROM daily_site_stats WHERE day = ? AND site = ?')
      .get(oldDay, 'alpha.example.com') as { pv: number; uv: number } | undefined;

    expect(evOld.c).toBe(0);
    expect(hrOld.c).toBe(0);
    expect(dailyOld).toEqual({ pv: 1, uv: 1 });
  });

  it('enforces trusted gateway identity header when configured and sanitizes sensitive logs', async () => {
    cfg.runtime.trustedUserHeader = 'x-auth-user';
    cfg.runtime.trustedNameHeader = 'x-auth-name';
    const adminApp = buildAdminApp({ cfg, db, rollupState, logger });

    const unauth = await adminApp.inject({ method: 'GET', url: '/api/v1/me' });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json().traceId).toMatch(/^[a-f0-9]{32}$/);

    const auth = await adminApp.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: {
        'x-auth-user': 'alice',
        'x-auth-name': encodeURIComponent('爱丽丝')
      }
    });
    expect(auth.statusCode).toBe(200);
    expect(auth.json().data).toMatchObject({ user: 'alice', name: '爱丽丝', ssoEnabled: true });

    const sanitized = sanitizeValue({
      password: 'secret-value',
      phone: '13812345678',
      nested: { token: 'abc', note: 'call 13987654321' }
    });
    expect(sanitized).toEqual({
      password: '***',
      phone: '138****5678',
      nested: { token: '***', note: 'call 139****4321' }
    });

    await adminApp.close();
  });
});

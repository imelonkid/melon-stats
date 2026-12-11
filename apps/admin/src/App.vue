<template>
  <div class="page-shell">
    <!-- 顶部栏 -->
    <header class="topbar">
      <button type="button" class="brand" @click="selectSite('all')">
        <img src="/favicon-64x64.png" alt="Melon Stats" class="brand-logo" width="34" height="34" />
        <div class="brand-text">
          <div class="brand-row">
            <span class="brand-name">Melon Stats</span>
            <span class="ms-pill ms-pill-success">
              <span class="live-dot" :class="{ 'is-pulsing': autoRefreshSec > 0 }" />
              {{ autoRefreshSec > 0 ? `实时 · ${autoRefreshSec}s` : 'Self-Hosted' }}
            </span>
          </div>
          <div class="brand-sub">轻量无 Cookie 静态站点统计</div>
        </div>
      </button>

      <div class="topbar-actions">
        <el-button size="small" @click="snippetOpen = true">埋点接入</el-button>
        <el-button size="small" @click="toggleTheme">{{ isDark ? '浅色' : '深色' }}</el-button>
        <div v-if="me" class="user-badge" :title="`version: ${me.version}`">
          <span class="avatar">{{ (me.name || me.user).slice(0, 1).toUpperCase() }}</span>
          <span class="user-name">{{ me.name || me.user }}</span>
          <span v-if="me.ssoEnabled" class="user-tag">SSO</span>
        </div>
      </div>
    </header>

    <!-- 控制栏：站点切换 + 时间范围 -->
    <section class="toolbar">
      <div class="toolbar-left">
        <el-button v-if="selectedSite !== 'all'" size="small" @click="selectSite('all')">
          ← 全部站点
        </el-button>
        <el-select
          v-model="selectedSite"
          size="small"
          style="width: 240px"
          @change="loadData"
        >
          <el-option :label="`全部静态站点 (${allSiteOptions.length})`" value="all" />
          <el-option v-for="s in allSiteOptions" :key="s" :label="s" :value="s" />
        </el-select>
        <span class="toolbar-note">
          {{ selectedSite === 'all' ? '全量静态站点汇总（日去重口径）' : `${selectedSite} 单站详情` }}
        </span>
      </div>

      <div class="toolbar-right">
        <el-radio-group v-model="range" size="small" @change="loadData()">
          <el-radio-button value="today">今日</el-radio-button>
          <el-radio-button value="7d">近 7 天</el-radio-button>
          <el-radio-button value="30d">近 30 天</el-radio-button>
        </el-radio-group>

        <div class="refresh-group" title="仅局部刷新指标、趋势图与表格，不重载页面">
          <el-select
            v-model="autoRefreshSec"
            size="small"
            style="width: 112px"
            @change="onAutoRefreshChange"
          >
            <el-option :value="0" label="自动刷新: 关" />
            <el-option :value="3" label="每 3 秒刷新" />
            <el-option :value="10" label="每 10 秒刷新" />
            <el-option :value="30" label="每 30 秒刷新" />
          </el-select>
          <el-button size="small" :loading="loading" @click="loadData()">刷新</el-button>
        </div>
        <span v-if="lastUpdatedText" class="updated-at tabular-nums" :title="syncing ? '正在局部更新...' : '上次局部刷新时间'">
          <span class="sync-dot" :class="{ 'is-active': syncing || autoRefreshSec > 0 }" />
          {{ lastUpdatedText }}
        </span>
      </div>
    </section>

    <el-alert v-if="errorMsg" :title="errorMsg" type="error" :closable="false" show-icon />

    <!-- KPI 指标卡 -->
    <section class="kpi-grid">
      <div v-for="card in kpiCards" :key="card.label" class="ms-card kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">
            <span v-if="card.dot" class="dot" :style="{ background: card.dot }" />
            {{ card.label }}
          </span>
          <span class="ms-pill" :class="card.badgeClass">{{ card.badgeText }}</span>
        </div>
        <div class="kpi-value tabular-nums">{{ card.value }}</div>
        <div class="kpi-sub">{{ card.sub }}</div>
      </div>
    </section>

    <!-- 主趋势图 -->
    <TrendChart
      :title="selectedSite === 'all' ? '全站访问与下载趋势' : `${selectedSite} · 访问与下载趋势`"
      :subtitle="chartSubtitle"
      :series="currentSeries"
    />

    <!-- 总览视图 -->
    <template v-if="selectedSite === 'all' && overview">
      <section class="ms-card table-card">
        <div class="table-header">
          <div>
            <h2 class="section-title">各静态站点表现</h2>
            <p class="section-sub">点击任意站点行，下钻查看页面路径与安装包下载明细</p>
          </div>
          <div class="table-controls">
            <el-input
              v-model="searchQuery"
              size="small"
              clearable
              placeholder="筛选域名..."
              style="width: 180px"
            />
            <el-select v-model="sortBy" size="small" style="width: 120px">
              <el-option label="按 PV 排序" value="pv" />
              <el-option label="按 UV 排序" value="uv" />
              <el-option label="按下载排序" value="downloads" />
            </el-select>
          </div>
        </div>

        <div class="table-scroll">
          <table class="sites-table">
            <thead>
              <tr>
                <th>站点域名</th>
                <th class="num">PV</th>
                <th class="num">UV</th>
                <th class="num">下载</th>
                <th class="num hide-sm">下载率</th>
                <th class="num hide-sm">7 日走势</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="!filteredSites.length">
                <td colspan="6" class="empty-cell">暂无站点数据</td>
              </tr>
              <tr
                v-for="row in filteredSites"
                :key="row.site"
                class="site-row"
                @click="selectSite(row.site)"
              >
                <td>
                  <span class="site-domain">{{ row.site }}</span>
                </td>
                <td class="num tabular-nums strong">{{ fmtNum(row.pv) }}</td>
                <td class="num tabular-nums muted">{{ fmtNum(row.uv) }}</td>
                <td class="num tabular-nums" :class="{ strong: row.downloads > 0, muted: row.downloads === 0 }">
                  {{ row.downloads > 0 ? fmtNum(row.downloads) : '—' }}
                </td>
                <td class="num tabular-nums muted hide-sm">
                  {{ row.downloads > 0 ? fmtPct(row.conversionRate) : '—' }}
                </td>
                <td class="num hide-sm">
                  <svg width="68" height="22" class="spark">
                    <polyline
                      fill="none"
                      stroke="var(--ms-chart-1)"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      :points="sparkPoints(row.sparkline)"
                    />
                  </svg>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="two-col">
        <div class="ms-card panel-card">
          <div class="panel-head">
            <h3 class="section-title">安装包下载排行</h3>
            <span class="panel-meta">点击埋点统计</span>
          </div>
          <BarList :items="globalDownloadBars" tone="chart-3" empty-text="当前时间范围暂无下载事件" />
        </div>
        <div class="ms-card panel-card">
          <div class="panel-head">
            <h3 class="section-title">主要访问来源</h3>
            <span class="panel-meta">按日独立访客 UV</span>
          </div>
          <BarList :items="globalReferrerBars" tone="chart-2" />
        </div>
      </section>
    </template>

    <!-- 单站下钻视图 -->
    <template v-else-if="selectedSite !== 'all' && detail">
      <section class="two-col">
        <div class="ms-card panel-card">
          <div class="panel-head">
            <h3 class="section-title">热门页面路径</h3>
            <span class="panel-meta">PV / UV</span>
          </div>
          <BarList :items="detailPageBars" tone="chart-1" />
        </div>
        <div class="ms-card panel-card">
          <div class="panel-head">
            <h3 class="section-title">下载事件明细</h3>
            <span class="panel-meta">文件 / 平台 / 版本</span>
          </div>
          <BarList :items="detailDownloadBars" tone="chart-3" empty-text="该站点当前时间范围无下载事件" />
        </div>
      </section>

      <section class="two-col">
        <div class="ms-card panel-card">
          <div class="panel-head">
            <h3 class="section-title">流量来源 Referrer</h3>
            <span class="panel-meta">独立访客 UV</span>
          </div>
          <BarList :items="detailReferrerBars" tone="chart-2" />
        </div>
        <div class="ms-card panel-card">
          <div class="panel-head">
            <h3 class="section-title">访客系统分布</h3>
            <span class="panel-meta">基于 UA 解析</span>
          </div>
          <div v-if="!detail.os.length" class="empty-cell">当前时间范围暂无记录</div>
          <div v-else class="os-list">
            <div v-for="(item, idx) in detail.os" :key="item.os" class="os-item">
              <div class="os-row">
                <span class="os-name">{{ item.os }}</span>
                <span class="tabular-nums muted">
                  <strong class="strong">{{ fmtNum(item.uv) }}</strong>
                  ({{ osPercent(item.uv) }}%)
                </span>
              </div>
              <div class="os-track">
                <div
                  class="os-fill"
                  :style="{ width: `${osPercent(item.uv)}%`, background: osColors[idx % osColors.length] }"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </template>

    <!-- 页脚 -->
    <footer class="footer">
      <span>
        明细留存 {{ me?.runtime.eventRetentionDays ?? 90 }} 天 · 小时快照 {{ me?.runtime.hourlyRetentionDays ?? 30 }} 天 · 日结永久
      </span>
      <span v-if="me">版本 {{ me.version }} · 配置源 {{ me.runtime.configSource }}</span>
    </footer>

    <SnippetModal v-model="snippetOpen" :site="selectedSite" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { api, type MeData, type OverviewData, type SiteDetailData, type StatsRange } from './api';
import BarList, { type BarRowItem } from './components/BarList.vue';
import SnippetModal from './components/SnippetModal.vue';
import TrendChart from './components/TrendChart.vue';

const AUTO_REFRESH_KEY = 'ms-auto-refresh-sec';

const selectedSite = ref<string>('all');
const range = ref<StatsRange>('7d');
const loading = ref(false);
const syncing = ref(false);
const autoRefreshSec = ref<number>(0);
const lastUpdatedText = ref('');
const errorMsg = ref('');
const snippetOpen = ref(false);
const searchQuery = ref('');
const sortBy = ref<'pv' | 'uv' | 'downloads'>('pv');

const me = ref<MeData | null>(null);
const overview = ref<OverviewData | null>(null);
const detail = ref<SiteDetailData | null>(null);

let refreshTimer: number | null = null;
let inFlight = false;

const isDark = ref(false);
const osColors = ['var(--ms-chart-1)', 'var(--ms-chart-2)', 'var(--ms-chart-3)', 'var(--ms-chart-4)'];

function applyTheme(dark: boolean) {
  isDark.value = dark;
  document.documentElement.classList.toggle('dark', dark);
}

function toggleTheme() {
  applyTheme(!isDark.value);
  localStorage.setItem('ms-theme', isDark.value ? 'dark' : 'light');
}

const fmtNum = (n: number) => n.toLocaleString('zh-CN');
const fmtPct = (n: number) => `${(n * 100).toFixed(1)}%`;

function deltaBadge(delta: number | null): { text: string; cls: string } {
  if (delta === null) return { text: '新增', cls: 'ms-pill-primary' };
  if (delta === 0) return { text: '持平', cls: 'ms-pill-muted' };
  return {
    text: `${delta > 0 ? '+' : ''}${delta}%`,
    cls: delta > 0 ? 'ms-pill-success' : 'ms-pill-warning'
  };
}

const allSiteOptions = computed(() => {
  const set = new Set<string>(me.value?.runtime.allowedSites ?? []);
  overview.value?.sites.forEach((s) => set.add(s.site));
  return Array.from(set).sort();
});

const rangeCompareText = computed(() =>
  range.value === 'today' ? '较昨日' : range.value === '7d' ? '较上 7 天' : '较上 30 天'
);

const chartSubtitle = computed(() =>
  range.value === 'today'
    ? '今日按小时统计（00:00 – 23:00），悬停查看各时段明细'
    : `近 ${range.value === '7d' ? '7' : '30'} 天按日统计，点击右侧图例可开关曲线`
);

const currentSeries = computed(() =>
  selectedSite.value === 'all' ? (overview.value?.series ?? []) : (detail.value?.series ?? [])
);

const kpiCards = computed(() => {
  if (selectedSite.value === 'all' && overview.value) {
    const t = overview.value.totals;
    const dPv = deltaBadge(t.delta.pv);
    const dUv = deltaBadge(t.delta.uv);
    const dDl = deltaBadge(t.delta.downloads);
    return [
      { label: '页面浏览量 PV', dot: 'var(--ms-chart-1)', value: fmtNum(t.pv), badgeText: dPv.text, badgeClass: dPv.cls, sub: rangeCompareText.value },
      { label: '独立访客 UV', dot: 'var(--ms-chart-2)', value: fmtNum(t.uv), badgeText: dUv.text, badgeClass: dUv.cls, sub: '无 Cookie 日盐去重' },
      { label: '安装包下载', dot: 'var(--ms-chart-3)', value: fmtNum(t.downloads), badgeText: dDl.text, badgeClass: dDl.cls, sub: `整体下载率 ${fmtPct(t.conversionRate)}` },
      { label: '活跃站点', dot: '', value: `${t.activeSites} / ${t.registeredSites}`, badgeText: me.value?.ssoEnabled ? 'SSO' : '在线', badgeClass: 'ms-pill-success', sub: '已接入统计的静态站点' }
    ];
  }
  if (selectedSite.value !== 'all' && detail.value) {
    const t = detail.value.totals;
    const dPv = deltaBadge(t.delta.pv);
    const dUv = deltaBadge(t.delta.uv);
    const dDl = deltaBadge(t.delta.downloads);
    return [
      { label: '页面浏览量 PV', dot: 'var(--ms-chart-1)', value: fmtNum(t.pv), badgeText: dPv.text, badgeClass: dPv.cls, sub: rangeCompareText.value },
      { label: '独立访客 UV', dot: 'var(--ms-chart-2)', value: fmtNum(t.uv), badgeText: dUv.text, badgeClass: dUv.cls, sub: '无 Cookie 日盐去重' },
      { label: '安装包下载', dot: 'var(--ms-chart-3)', value: fmtNum(t.downloads), badgeText: dDl.text, badgeClass: dDl.cls, sub: `下载转化率 ${fmtPct(t.conversionRate)}` },
      { label: '人均浏览页数', dot: '', value: `${t.pvPerUv} 页`, badgeText: 'PV / UV', badgeClass: 'ms-pill-primary', sub: `${detail.value.site}` }
    ];
  }
  return [];
});

const filteredSites = computed(() => {
  const list = overview.value?.sites ?? [];
  const q = searchQuery.value.trim().toLowerCase();
  return [...list]
    .filter((s) => !q || s.site.toLowerCase().includes(q))
    .sort((a, b) => b[sortBy.value] - a[sortBy.value] || a.site.localeCompare(b.site));
});

const globalDownloadBars = computed<BarRowItem[]>(() =>
  (overview.value?.topDownloads ?? []).map((d) => ({
    title: d.name,
    sub: [d.site, d.platform, d.version].filter(Boolean).join(' · '),
    value: d.count,
    suffix: '次'
  }))
);

const globalReferrerBars = computed<BarRowItem[]>(() =>
  (overview.value?.topReferrers ?? []).map((r) => ({
    title: r.host,
    value: r.uv,
    suffix: 'UV'
  }))
);

const detailPageBars = computed<BarRowItem[]>(() =>
  (detail.value?.pages ?? []).map((p) => ({
    title: p.path,
    value: p.pv,
    suffix: `/ ${fmtNum(p.uv)} UV`
  }))
);

const detailDownloadBars = computed<BarRowItem[]>(() =>
  (detail.value?.downloads ?? []).map((d) => ({
    title: d.name,
    sub: [d.platform, d.version].filter(Boolean).join(' · ') || '默认下载事件',
    value: d.count,
    suffix: '次'
  }))
);

const detailReferrerBars = computed<BarRowItem[]>(() =>
  (detail.value?.referrers ?? []).map((r) => ({
    title: r.host,
    value: r.uv,
    suffix: 'UV'
  }))
);

function osPercent(uv: number): number {
  const sum = (detail.value?.os ?? []).reduce((a, b) => a + b.uv, 0);
  return sum > 0 ? Math.round((uv / sum) * 100) : 0;
}

function sparkPoints(vals: number[]): string {
  const max = Math.max(...vals, 1);
  const min = Math.min(...vals, 0);
  const w = 68;
  const h = 22;
  return vals
    .map((v, i) => {
      const x = (i / Math.max(vals.length - 1, 1)) * w;
      const y = h - 2 - ((v - min) / Math.max(max - min, 1)) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function formatClock(d: Date): string {
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function stopAutoRefresh() {
  if (refreshTimer !== null) {
    window.clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

function startAutoRefresh() {
  stopAutoRefresh();
  if (autoRefreshSec.value <= 0) return;
  refreshTimer = window.setInterval(() => {
    if (document.hidden) return;
    void loadData({ silent: true });
  }, autoRefreshSec.value * 1000);
}

function onAutoRefreshChange(val: number) {
  autoRefreshSec.value = val;
  localStorage.setItem(AUTO_REFRESH_KEY, String(val));
  startAutoRefresh();
  if (val > 0) {
    void loadData({ silent: true });
  }
}

function handleVisibilityChange() {
  if (!document.hidden && autoRefreshSec.value > 0) {
    void loadData({ silent: true });
  }
}

function selectSite(site: string) {
  selectedSite.value = site;
  void loadData();
}

async function loadData(opts: { silent?: boolean } = {}) {
  if (opts.silent && inFlight) return;
  inFlight = true;
  if (opts.silent) {
    syncing.value = true;
  } else {
    loading.value = true;
  }
  const reqSite = selectedSite.value;
  const reqRange = range.value;
  try {
    if (reqSite === 'all') {
      const next = await api.getOverview(reqRange);
      if (selectedSite.value === reqSite && range.value === reqRange) {
        overview.value = next;
      }
    } else {
      const next = await api.getSiteDetail(reqSite, reqRange);
      if (selectedSite.value === reqSite && range.value === reqRange) {
        detail.value = next;
      }
    }
    errorMsg.value = '';
    lastUpdatedText.value = formatClock(new Date());
  } catch (err) {
    errorMsg.value = `加载统计数据失败：${(err as Error).message}`;
  } finally {
    inFlight = false;
    loading.value = false;
    syncing.value = false;
  }
}

onMounted(async () => {
  const saved = localStorage.getItem('ms-theme');
  const preferDark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(preferDark);

  const savedRefresh = Number.parseInt(localStorage.getItem(AUTO_REFRESH_KEY) || '0', 10);
  if ([0, 3, 10, 30].includes(savedRefresh)) {
    autoRefreshSec.value = savedRefresh;
  }
  document.addEventListener('visibilitychange', handleVisibilityChange);

  try {
    me.value = await api.getMe();
  } catch {
    // ignore me error, main loadData will surface auth/network error
  }
  await loadData();
  startAutoRefresh();
});

onBeforeUnmount(() => {
  stopAutoRefresh();
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});
</script>

<style scoped>
.page-shell {
  max-width: 1120px;
  margin: 0 auto;
  padding: 20px 18px 36px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--ms-border);
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  background: transparent;
  border: 0;
  padding: 0;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.brand-logo {
  display: block;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
}
.brand-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.brand-name {
  font-size: 15px;
  font-weight: 600;
}
.brand-sub {
  font-size: 12px;
  color: var(--ms-muted);
}
.live-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ms-success);
}
.live-dot.is-pulsing {
  animation: ms-pulse 1.8s ease-in-out infinite;
}
@keyframes ms-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(0.82); }
}
.refresh-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.updated-at {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--ms-muted);
}
.sync-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ms-border);
  transition: background-color 180ms ease;
}
.sync-dot.is-active {
  background: var(--ms-success);
}
.topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.user-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px 3px 5px;
  border-radius: 999px;
  border: 1px solid var(--ms-border);
  background: var(--ms-card);
  font-size: 12px;
}
.avatar {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--ms-primary) 14%, transparent);
  color: var(--ms-primary);
  font-weight: 600;
}
.user-name {
  font-weight: 500;
}
.user-tag {
  color: var(--ms-muted);
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.toolbar-left,
.toolbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.toolbar-note {
  font-size: 12px;
  color: var(--ms-muted);
}
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.kpi-card {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.kpi-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.kpi-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ms-muted);
  font-weight: 500;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
}
.kpi-value {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.kpi-sub {
  font-size: 12px;
  color: var(--ms-muted);
}
.table-card {
  overflow: hidden;
}
.table-header {
  padding: 14px 18px;
  border-bottom: 1px solid var(--ms-border);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.table-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}
.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.section-sub {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--ms-muted);
}
.table-scroll {
  overflow-x: auto;
}
.sites-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.sites-table th {
  padding: 10px 16px;
  text-align: left;
  font-size: 12px;
  font-weight: 500;
  color: var(--ms-muted);
  border-bottom: 1px solid var(--ms-border);
}
.sites-table td {
  padding: 12px 16px;
  border-bottom: 1px solid var(--ms-border);
}
.sites-table tbody tr:last-child td {
  border-bottom: 0;
}
.site-row {
  cursor: pointer;
  transition: background-color 120ms ease;
}
.site-row:hover {
  background: color-mix(in srgb, var(--ms-text) 3%, transparent);
}
.site-domain {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  font-weight: 500;
}
.num {
  text-align: right !important;
}
.strong {
  font-weight: 600;
  color: var(--ms-text);
}
.muted {
  color: var(--ms-muted);
}
.empty-cell {
  text-align: center;
  padding: 28px 12px;
  font-size: 12px;
  color: var(--ms-muted);
}
.spark {
  vertical-align: middle;
}
.two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.panel-card {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.panel-meta {
  font-size: 12px;
  color: var(--ms-muted);
}
.os-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.os-row {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  margin-bottom: 4px;
}
.os-name {
  font-weight: 500;
}
.os-track {
  height: 8px;
  border-radius: 999px;
  background: var(--ms-subtle);
  overflow: hidden;
}
.os-fill {
  height: 100%;
  border-radius: 999px;
}
.footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--ms-muted);
  padding-top: 6px;
}

@media (max-width: 900px) {
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .two-col {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 600px) {
  .hide-sm {
    display: none;
  }
}
</style>

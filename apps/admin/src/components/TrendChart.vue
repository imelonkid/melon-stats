<template>
  <div class="ms-card p-5 space-y-4">
    <div class="chart-header">
      <div>
        <h2 class="chart-title">{{ title }}</h2>
        <p class="chart-sub">{{ subtitle }}</p>
      </div>
      <div class="legend-group">
        <button
          v-for="item in legendDefs"
          :key="item.key"
          type="button"
          class="legend-btn"
          :class="{ 'is-off': !visible[item.key] }"
          @click="toggleSeries(item.key)"
        >
          <span class="dot" :style="{ background: item.color }" />
          <span>{{ item.label }}</span>
        </button>
      </div>
    </div>

    <div ref="wrapRef" class="chart-wrap" @mouseleave="hoverIdx = -1">
      <svg :viewBox="`0 0 ${width} ${height}`" class="chart-svg" :height="height">
        <defs>
          <linearGradient
            v-for="item in legendDefs"
            :key="item.key"
            :id="`grad-${item.key}`"
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop offset="0%" :stop-color="item.color" stop-opacity="0.18" />
            <stop offset="100%" :stop-color="item.color" stop-opacity="0" />
          </linearGradient>
        </defs>

        <!-- 水平网格线 -->
        <g v-for="g in yTicks" :key="g.val">
          <line
            :x1="pad.left"
            :y1="g.y"
            :x2="width - pad.right"
            :y2="g.y"
            stroke="var(--ms-border)"
            :stroke-dasharray="g.val === 0 ? undefined : '3 3'"
            stroke-width="1"
          />
          <text
            :x="pad.left - 8"
            :y="g.y + 4"
            text-anchor="end"
            fill="var(--ms-muted)"
            font-size="12"
            class="tabular-nums"
          >
            {{ g.label }}
          </text>
        </g>

        <!-- X 轴标签 -->
        <text
          v-for="t in xTicks"
          :key="t.index"
          :x="t.x"
          :y="height - 8"
          text-anchor="middle"
          fill="var(--ms-muted)"
          font-size="12"
          class="tabular-nums"
        >
          {{ t.label }}
        </text>

        <!-- 面积与平滑曲线 -->
        <template v-for="item in legendDefs" :key="`path-${item.key}`">
          <template v-if="visible[item.key] && series.length > 1">
            <path :d="areaPath(item.key)" :fill="`url(#grad-${item.key})`" />
            <path
              :d="linePath(item.key)"
              fill="none"
              :stroke="item.color"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </template>
        </template>

        <!-- 悬停指示线与圆点 -->
        <g v-if="hoverIdx >= 0 && series[hoverIdx]">
          <line
            :x1="xFor(hoverIdx)"
            :y1="pad.top"
            :x2="xFor(hoverIdx)"
            :y2="pad.top + plotH"
            stroke="var(--ms-border)"
            stroke-width="1.2"
            stroke-dasharray="3 3"
          />
          <template v-for="item in legendDefs" :key="`dot-${item.key}`">
            <circle
              v-if="visible[item.key]"
              :cx="xFor(hoverIdx)"
              :cy="yFor(series[hoverIdx][item.key])"
              r="4.5"
              fill="var(--ms-card)"
              :stroke="item.color"
              stroke-width="2.4"
            />
          </template>
        </g>

        <!-- 交互热区 -->
        <rect
          v-for="(_, idx) in series"
          :key="`hit-${idx}`"
          :x="hitRect(idx).x"
          :y="pad.top"
          :width="hitRect(idx).w"
          :height="plotH"
          fill="transparent"
          style="cursor: crosshair"
          @mouseenter="hoverIdx = idx"
        />
      </svg>

      <!-- 悬浮 Tooltip -->
      <div
        v-if="hoverIdx >= 0 && series[hoverIdx]"
        class="chart-tooltip"
        :style="{ left: `${tooltipLeft}px` }"
      >
        <div class="tip-title">{{ series[hoverIdx].fullLabel }}</div>
        <div class="tip-row">
          <span class="tip-label"><span class="dot" style="background: var(--ms-chart-1)" />PV</span>
          <span class="tip-val tabular-nums">{{ formatNumber(series[hoverIdx].pv) }}</span>
        </div>
        <div class="tip-row">
          <span class="tip-label"><span class="dot" style="background: var(--ms-chart-2)" />UV</span>
          <span class="tip-val tabular-nums">{{ formatNumber(series[hoverIdx].uv) }}</span>
        </div>
        <div class="tip-row">
          <span class="tip-label"><span class="dot" style="background: var(--ms-chart-3)" />{{ t('tooltipDownloads') }}</span>
          <span class="tip-val tabular-nums">{{ formatNumber(series[hoverIdx].downloads) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { SeriesPoint } from '../api';
import { useI18n } from '../i18n';

type SeriesKey = 'pv' | 'uv' | 'downloads';

const props = defineProps<{
  title: string;
  subtitle: string;
  series: SeriesPoint[];
}>();

const { t, formatNumber } = useI18n();

const legendDefs = computed<Array<{ key: SeriesKey; label: string; color: string }>>(() => [
  { key: 'pv', label: t('legendPv'), color: 'var(--ms-chart-1)' },
  { key: 'uv', label: t('legendUv'), color: 'var(--ms-chart-2)' },
  { key: 'downloads', label: t('legendDownloads'), color: 'var(--ms-chart-3)' }
]);

const visible = reactive<Record<SeriesKey, boolean>>({
  pv: true,
  uv: true,
  downloads: true
});

const wrapRef = ref<HTMLElement | null>(null);
const width = ref(720);
const height = 240;
const pad = { top: 18, right: 16, bottom: 32, left: 46 };
const hoverIdx = ref(-1);

const plotW = computed(() => Math.max(width.value - pad.left - pad.right, 100));
const plotH = height - pad.top - pad.bottom;

const niceMax = computed(() => {
  const keys = (Object.keys(visible) as SeriesKey[]).filter((k) => visible[k]);
  let maxVal = 4;
  for (const p of props.series) {
    for (const k of keys) {
      if (p[k] > maxVal) maxVal = p[k];
    }
  }
  const mag = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const step = Math.max(mag / 2, 1);
  return Math.ceil((maxVal * 1.15) / step) * step;
});

function xFor(i: number): number {
  if (props.series.length <= 1) return pad.left + plotW.value / 2;
  return pad.left + (i / (props.series.length - 1)) * plotW.value;
}

function yFor(v: number): number {
  return pad.top + plotH - (v / Math.max(niceMax.value, 1)) * plotH;
}

const yTicks = computed(() => {
  const count = 4;
  const out: Array<{ val: number; y: number; label: string }> = [];
  for (let i = 0; i <= count; i++) {
    const val = Math.round((niceMax.value / count) * i);
    out.push({
      val,
      y: Number(yFor(val).toFixed(1)),
      label: val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(val)
    });
  }
  return out;
});

const xTicks = computed(() => {
  const len = props.series.length;
  if (!len) return [];
  const maxTicks = width.value < 500 ? 5 : 8;
  const step = Math.max(1, Math.ceil((len - 1) / (maxTicks - 1)));
  const out: Array<{ index: number; x: number; label: string }> = [];
  for (let i = 0; i < len; i++) {
    if (i % step === 0 || i === len - 1) {
      if (i === len - 1 && out.length > 0 && i - out[out.length - 1].index < step * 0.5) continue;
      out.push({ index: i, x: Number(xFor(i).toFixed(1)), label: props.series[i].label });
    }
  }
  return out;
});

function linePath(key: SeriesKey): string {
  const coords = props.series.map((p, i) => [xFor(i), yFor(p[key])]);
  if (coords.length < 2) return '';
  let d = `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const [x0, y0] = coords[i];
    const [x1, y1] = coords[i + 1];
    const cx = (x0 + x1) / 2;
    d += ` C ${cx.toFixed(1)} ${y0.toFixed(1)}, ${cx.toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

function areaPath(key: SeriesKey): string {
  const line = linePath(key);
  if (!line) return '';
  const baseY = (pad.top + plotH).toFixed(1);
  return `${line} L ${xFor(props.series.length - 1).toFixed(1)} ${baseY} L ${xFor(0).toFixed(1)} ${baseY} Z`;
}

function hitRect(idx: number): { x: number; w: number } {
  const colW = plotW.value / Math.max(props.series.length - 1, 1);
  const x = idx === 0 ? pad.left : xFor(idx) - colW / 2;
  const w = idx === 0 || idx === props.series.length - 1 ? colW / 2 : colW;
  return { x: Number(x.toFixed(1)), w: Number(Math.max(w, 8).toFixed(1)) };
}

const tooltipLeft = computed(() => {
  if (hoverIdx.value < 0) return 0;
  const x = xFor(hoverIdx.value);
  const tipW = 164;
  return x + 14 + tipW > width.value ? Math.max(8, x - tipW - 14) : x + 14;
});

function toggleSeries(key: SeriesKey) {
  const activeCount = (Object.values(visible) as boolean[]).filter(Boolean).length;
  if (visible[key] && activeCount === 1) return;
  visible[key] = !visible[key];
}

let ro: ResizeObserver | null = null;
onMounted(() => {
  if (!wrapRef.value) return;
  width.value = Math.max(wrapRef.value.clientWidth || 720, 300);
  ro = new ResizeObserver((entries) => {
    const w = entries[0]?.contentRect.width;
    if (w && w > 0) width.value = Math.max(Math.round(w), 300);
  });
  ro.observe(wrapRef.value);
});
onBeforeUnmount(() => ro?.disconnect());
</script>

<style scoped>
.p-5 {
  padding: 18px 20px;
}
.space-y-4 > * + * {
  margin-top: 14px;
}
.chart-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.chart-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.chart-sub {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--ms-muted);
}
.legend-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.legend-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--ms-border);
  background: transparent;
  color: var(--ms-text);
  font-size: 12px;
  cursor: pointer;
  transition: opacity 120ms ease;
}
.legend-btn.is-off {
  opacity: 0.42;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  display: inline-block;
}
.chart-wrap {
  position: relative;
  width: 100%;
  user-select: none;
}
.chart-svg {
  display: block;
  width: 100%;
  overflow: visible;
}
.chart-tooltip {
  position: absolute;
  top: 8px;
  z-index: 20;
  pointer-events: none;
  min-width: 152px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ms-card);
  border: 1px solid var(--ms-border);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
  font-size: 12px;
}
.tip-title {
  font-weight: 600;
  margin-bottom: 6px;
}
.tip-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 3px;
}
.tip-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ms-muted);
}
.tip-val {
  font-weight: 600;
}
</style>

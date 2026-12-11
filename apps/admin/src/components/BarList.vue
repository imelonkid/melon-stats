<template>
  <div v-if="!items.length" class="empty-box">{{ resolvedEmptyText }}</div>
  <div v-else class="bar-list">
    <div v-for="(item, idx) in items" :key="idx" class="bar-row">
      <div class="bar-bg" :style="{ width: `${pct(item.value)}%`, background: barColor }" />
      <div class="bar-left">
        <div class="bar-title">{{ item.title }}</div>
        <div v-if="item.sub" class="bar-sub">{{ item.sub }}</div>
      </div>
      <div class="bar-right tabular-nums">
        <strong>{{ formatNumber(item.value) }}</strong>
        <span v-if="item.suffix" class="bar-suffix">{{ item.suffix }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../i18n';

export interface BarRowItem {
  title: string;
  sub?: string;
  value: number;
  suffix?: string;
}

const props = withDefaults(
  defineProps<{
    items: BarRowItem[];
    tone?: 'chart-1' | 'chart-2' | 'chart-3';
    emptyText?: string;
  }>(),
  {
    tone: 'chart-1'
  }
);

const { t, formatNumber } = useI18n();
const resolvedEmptyText = computed(() => props.emptyText || t('emptyRecords'));

const maxVal = computed(() => Math.max(...props.items.map((i) => i.value), 1));
const barColor = computed(() => `color-mix(in srgb, var(--ms-${props.tone}) 15%, transparent)`);

function pct(val: number): string {
  return Math.max((val / maxVal.value) * 100, 3).toFixed(1);
}
</script>

<style scoped>
.empty-box {
  padding: 28px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--ms-muted);
}
.bar-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.bar-row {
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  padding: 8px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}
.bar-bg {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 8px;
}
.bar-left,
.bar-right {
  position: relative;
  z-index: 1;
}
.bar-left {
  min-width: 0;
  flex: 1;
}
.bar-title {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bar-sub {
  margin-top: 2px;
  color: var(--ms-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bar-right {
  flex-shrink: 0;
  white-space: nowrap;
}
.bar-suffix {
  margin-left: 4px;
  color: var(--ms-muted);
}
</style>

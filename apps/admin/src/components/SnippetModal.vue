<template>
  <el-dialog
    :model-value="modelValue"
    title="静态站点接入方式"
    width="560px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <p class="hint">经边缘反代同域挂载 <code>/_a/*</code>，无跨域、防拦截、零 Cookie。</p>

    <div class="block">
      <div class="label">1. 在页面 &lt;head&gt; 引入采集脚本（&lt; 1.5KB）</div>
      <pre class="code">{{ scriptSnippet }}</pre>
    </div>

    <div class="block">
      <div class="label">2. 给下载按钮添加声明式属性（自动走 sendBeacon）</div>
      <pre class="code">{{ downloadSnippet }}</pre>
    </div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">关闭</el-button>
      <el-button type="primary" @click="copyAll">复制接入代码</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ElMessage } from 'element-plus';

const props = defineProps<{
  modelValue: boolean;
  site: string;
}>();

defineEmits<{
  'update:modelValue': [val: boolean];
}>();

const targetSite = computed(() => (props.site && props.site !== 'all' ? props.site : 'example.com'));

const scriptSnippet = computed(
  () => `<script defer src="/_a/s.js" data-site="${targetSite.value}"><\/script>`
);

const downloadSnippet = computed(
  () => `<a href="https://cdn.example.com/releases/App-1.0.0.dmg"
   data-track="download"
   data-track-name="App-1.0.0-arm64.dmg"
   data-track-platform="macOS"
   data-track-version="v1.0.0">
  下载 macOS 版
</a>`
);

async function copyAll() {
  try {
    await navigator.clipboard.writeText(`${scriptSnippet.value}\n\n${downloadSnippet.value}`);
    ElMessage.success('已复制到剪贴板');
  } catch {
    ElMessage.warning('复制失败，请手动复制');
  }
}
</script>

<style scoped>
.hint {
  margin: 0 0 14px;
  font-size: 12px;
  color: var(--ms-muted);
}
.block {
  margin-bottom: 14px;
}
.label {
  font-size: 12px;
  font-weight: 500;
  color: var(--ms-muted);
  margin-bottom: 6px;
}
.code {
  margin: 0;
  padding: 12px;
  border-radius: 8px;
  background: var(--ms-subtle);
  border: 1px solid var(--ms-border);
  font-size: 12px;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
</style>

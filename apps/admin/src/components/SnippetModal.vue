<template>
  <el-dialog
    :model-value="modelValue"
    :title="t('snippetTitle')"
    width="560px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <p class="hint">{{ t('snippetHint', { path: '/_a/*' }) }}</p>

    <div class="block">
      <div class="label">{{ t('snippetStep1') }}</div>
      <pre class="code">{{ scriptSnippet }}</pre>
    </div>

    <div class="block">
      <div class="label">{{ t('snippetStep2') }}</div>
      <pre class="code">{{ downloadSnippet }}</pre>
    </div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">{{ t('snippetClose') }}</el-button>
      <el-button type="primary" @click="copyAll">{{ t('snippetCopy') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ElMessage } from 'element-plus';
import { useI18n } from '../i18n';

const props = defineProps<{
  modelValue: boolean;
  site: string;
}>();

defineEmits<{
  'update:modelValue': [val: boolean];
}>();

const { t } = useI18n();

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
  ${t('snippetDownloadBtnText')}
</a>`
);

async function copyAll() {
  try {
    await navigator.clipboard.writeText(`${scriptSnippet.value}\n\n${downloadSnippet.value}`);
    ElMessage.success(t('snippetCopyOk'));
  } catch {
    ElMessage.warning(t('snippetCopyFail'));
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

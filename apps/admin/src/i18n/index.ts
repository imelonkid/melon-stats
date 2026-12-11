import { computed, ref } from 'vue';
import enEl from 'element-plus/es/locale/lang/en';
import zhCnEl from 'element-plus/es/locale/lang/zh-cn';
import { LOCALE_OPTIONS, messages, type Locale, type MessageKey } from './messages';

export { LOCALE_OPTIONS, type Locale, type MessageKey };

const LOCALE_STORAGE_KEY = 'ms-locale';

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  if (saved === 'en' || saved === 'zh-CN') return saved;
  const nav = (window.navigator.language || '').toLowerCase();
  return nav.startsWith('zh') ? 'zh-CN' : 'en';
}

const locale = ref<Locale>(detectInitialLocale());

function syncDocumentMeta(loc: Locale) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = loc;
  document.title = messages[loc].pageTitle;
}

syncDocumentMeta(locale.value);

export function setLocale(next: Locale) {
  if (locale.value === next) return;
  locale.value = next;
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
  }
  syncDocumentMeta(next);
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const dict = messages[locale.value];
  let out: string = dict[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
}

export function formatNumber(n: number): string {
  return n.toLocaleString(locale.value === 'zh-CN' ? 'zh-CN' : 'en-US');
}

export function formatReferrer(host: string): string {
  if (host === '直接访问' || host === 'Direct') return t('directReferrer');
  return host;
}

export function formatOs(os: string): string {
  if (os === '其他' || os === 'Other') return t('otherOs');
  return os;
}

const elLocale = computed(() => (locale.value === 'zh-CN' ? zhCnEl : enEl));
const currentLocaleOption = computed(
  () => LOCALE_OPTIONS.find((o) => o.code === locale.value) ?? LOCALE_OPTIONS[0]
);

export function useI18n() {
  return {
    locale,
    elLocale,
    localeOptions: LOCALE_OPTIONS,
    currentLocaleOption,
    setLocale,
    t,
    formatNumber,
    formatReferrer,
    formatOs
  };
}

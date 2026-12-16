<script setup lang="ts">
// Refactoring UI 约束简报：
// - 内容层级：卡片头部为功能标题与总开关；弹窗态下提供一个次级描边按钮触发当前 X 页翻译；底部分隔线下显示目标语言状态与进入二级详情页入口。
// - 令牌来源：全部使用 entrypoints/popup/theme.css 语义变量（border-border-strong / text-accent-text / text-muted-text），字重仅 400/600，间距为 4px 倍数。
import { computed, ref, onBeforeUnmount } from 'vue'
import {
  KeyTranslateArticleStudioEnabled,
  KeyTranslateTargetLang,
  KeyTranslateTweetEnabled,
  defaultPreferences,
} from '../../../../storage-keys'
import { TRANSLATE_MSG } from '../../../../shared/translate/messages'
import { useI18n } from '../../composables/useI18n'
import { useStorageKey } from '../../composables/useStorageKey'
import { useStorageSnapshot } from '../../composables/useStorageSnapshot'
import { useSettingsSurface } from '../../modules'
import FeatureCard from '../ui/FeatureCard.vue'
import SwitchToggle from '../ui/SwitchToggle.vue'

defineEmits<{ open: [] }>()

const { t, featureText } = useI18n()
const surface = useSettingsSurface()
const { value: enabled, setValue: setEnabled } = useStorageKey(KeyTranslateTweetEnabled)
const snapshot = useStorageSnapshot([KeyTranslateTargetLang, KeyTranslateArticleStudioEnabled])

const notice = ref('')
const noticeIsError = ref(false)
let noticeTimer: ReturnType<typeof setTimeout> | null = null

const LANG_LABEL_KEYS: Record<string, string> = {
  'zh-CN': 'translate.lang.zhCN',
  'zh-TW': 'translate.lang.zhTW',
  en: 'translate.lang.en',
  ja: 'translate.lang.ja',
  ko: 'translate.lang.ko',
  es: 'translate.lang.es',
  fr: 'translate.lang.fr',
  de: 'translate.lang.de',
}

const targetLangLabel = computed(() => {
  const code = String(snapshot[KeyTranslateTargetLang] || defaultPreferences[KeyTranslateTargetLang])
  const key = LANG_LABEL_KEYS[code]
  return key ? t(key as any) : code
})

const articleOn = computed(() => snapshot[KeyTranslateArticleStudioEnabled] !== 'off')

function showNotice(message: string, isError = false) {
  notice.value = message
  noticeIsError.value = isError
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    notice.value = ''
  }, 2600)
}

function isXUrl(url?: string): boolean {
  if (!url) return false
  try {
    const host = new URL(url).hostname
    return host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com' || host === 'pro.x.com'
  } catch {
    return false
  }
}

async function triggerCurrentPage() {
  try {
    const tabs = await browser.tabs?.query?.({ active: true, currentWindow: true })
    const tab = tabs?.[0]
    if (!tab?.id || !isXUrl(tab.url)) {
      showNotice(t('translate.notXTab'), true)
      return
    }
    const res = await browser.tabs.sendMessage(tab.id, { type: TRANSLATE_MSG.TOGGLE_PAGE_TRANSLATION })
    if (res?.ok) {
      showNotice(t('translate.toggleCurrentPageTriggered'))
    } else {
      showNotice(t('translate.triggerFailed'), true)
    }
  } catch {
    showNotice(t('translate.triggerFailed'), true)
  }
}

onBeforeUnmount(() => {
  if (noticeTimer) clearTimeout(noticeTimer)
})
</script>

<template>
  <FeatureCard
    feature-id="immersiveTranslate"
    :details-label="t('translate.details')"
    details-as="page"
    @open-details="$emit('open')"
  >
    <template #control>
      <SwitchToggle
        :model-value="enabled"
        :label="featureText('immersiveTranslate', 'label')"
        @update:model-value="setEnabled"
      />
    </template>

    <template #status>
      <template v-if="enabled">
        {{ t('translate.statusEnabled', { lang: targetLangLabel }) }}
        <span v-if="articleOn"> · {{ t('translate.statusArticleOn') }}</span>
      </template>
      <template v-else>{{ t('translate.statusPaused') }}</template>
    </template>

    <div v-if="surface === 'popup' && enabled" class="flex flex-col gap-2">
      <button
        type="button"
        class="self-start min-h-8 px-3 rounded-control text-xs font-semibold whitespace-nowrap text-accent-text border border-border-strong hover:bg-sunken-bg cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
        @click="triggerCurrentPage"
      >
        {{ t('translate.toggleCurrentPage') }}
      </button>
      <p
        v-if="notice"
        class="text-xs leading-normal"
        :class="noticeIsError ? 'text-danger' : 'text-success'"
        role="status"
      >
        {{ notice }}
      </p>
    </div>
  </FeatureCard>
</template>

<script setup lang="ts">
// Refactoring UI 约束简报：
// - 内容层级：顶部说明语音识别与翻译服务依赖（跳转链接为文字按钮，不抢焦点）；中部按「字幕与转写行为」与「字幕外观」两卡分区；底部为「字幕缓存」清空区（text-danger + dialog 二次确认）。
// - 令牌来源：全部使用 entrypoints/popup/theme.css 语义变量（bg-card-bg / bg-sunken-bg / border-border-strong / bg-accent-track / bg-accent / text-warning / text-danger / text-success），字重仅 400/600。
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'
import { getStorage, setStorage } from '../../../../content-scripts/utilities/storage'
import { TranslateExtensionClient } from '../../../../shared/translate/extension-client'
import { hasMatchingAsrApiKey, type ASRProvider } from '../../../../shared/translate/types'
import {
  KeyAiServiceModel,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrEnabled,
  KeyAsrModel,
  KeyAsrProvider,
  KeySubtitleAutoTranslate,
  KeySubtitleBgOpacity,
  KeySubtitleDisplayMode,
  KeySubtitleEnabled,
  KeySubtitleFontSize,
  KeySubtitlePreparationMode,
  KeySubtitleSourceLang,
  KeyTranslateModel,
  defaultPreferences,
} from '../../../../storage-keys'
import { useI18n } from '../../composables/useI18n'
import { useStorageKey } from '../../composables/useStorageKey'
import { useStorageSnapshot } from '../../composables/useStorageSnapshot'
import { useModuleNavigation } from '../../module-navigation'
import AiServiceLink from '../ui/AiServiceLink.vue'
import FeatureCard from '../ui/FeatureCard.vue'
import GroupLabel from '../ui/GroupLabel.vue'
import SubRow from '../ui/SubRow.vue'
import SwitchToggle from '../ui/SwitchToggle.vue'
import ToggleGroupControl from '../ui/ToggleGroupControl.vue'

const { t } = useI18n()
const navigate = useModuleNavigation()

const { value: subtitleEnabled, setValue: setSubtitleEnabled } = useStorageKey(KeySubtitleEnabled)
const { value: autoTranslate, setValue: setAutoTranslate } = useStorageKey(KeySubtitleAutoTranslate)

const snapshot = useStorageSnapshot([
  KeyAiServiceModel,
  KeyTranslateModel,
  KeyAsrEnabled,
  KeyAsrProvider,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrModel,
])

const effectiveTranslateModel = computed(() => {
  const override = String(snapshot[KeyTranslateModel] ?? '').trim()
  return override || String(snapshot[KeyAiServiceModel] || defaultPreferences[KeyAiServiceModel])
})

const asrEnabled = computed(() => snapshot[KeyAsrEnabled] !== 'off')
const asrProvider = computed<ASRProvider>(() => {
  const raw = String(snapshot[KeyAsrProvider] || defaultPreferences[KeyAsrProvider])
  return raw === 'openai' || raw === 'openrouter' ? raw : 'groq'
})
const asrProviderLabel = computed(() => {
  if (asrProvider.value === 'openai') return t('asr.providerOpenai')
  if (asrProvider.value === 'openrouter') return t('asr.providerOpenrouter')
  return t('asr.providerGroq')
})
const asrModel = computed(() => String(snapshot[KeyAsrModel] || defaultPreferences[KeyAsrModel]))
const asrReady = computed(() =>
  hasMatchingAsrApiKey({
    asrProvider: asrProvider.value,
    asrApiKey: String(snapshot[KeyAsrApiKey] ?? ''),
    asrApiKeyProvider: snapshot[KeyAsrApiKeyProvider]
      ? (String(snapshot[KeyAsrApiKeyProvider]) as ASRProvider)
      : undefined,
  }),
)

const fontSize = ref(Number(defaultPreferences[KeySubtitleFontSize]))
const bgOpacityPercent = ref(Math.round(Number(defaultPreferences[KeySubtitleBgOpacity]) * 100))
const sourceLang = ref(String(defaultPreferences[KeySubtitleSourceLang]))
const clearing = ref(false)
const cacheNotice = ref('')
const confirmDialog = ref<HTMLDialogElement | null>(null)
let noticeTimer: ReturnType<typeof setTimeout> | null = null

const displayModeOptions = computed(() => [
  { value: 'bilingual', label: t('subtitles.modeBilingual') },
  { value: 'target-only', label: t('subtitles.modeTargetOnly') },
  { value: 'source-only', label: t('subtitles.modeSourceOnly') },
])

const prepModeOptions = computed(() => [
  { value: 'complete', label: t('subtitles.prepComplete') },
  { value: 'realtime', label: t('subtitles.prepRealtime') },
])

const sourceLangOptions = computed(() => [
  { value: 'auto', label: t('subtitles.sourceAuto') },
  { value: 'en', label: t('translate.lang.en') },
  { value: 'zh', label: t('translate.lang.zhCN') },
  { value: 'ja', label: t('translate.lang.ja') },
  { value: 'ko', label: t('translate.lang.ko') },
  { value: 'es', label: t('translate.lang.es') },
  { value: 'fr', label: t('translate.lang.fr') },
  { value: 'de', label: t('translate.lang.de') },
])

async function onFontSizeChange(values: number[] | undefined) {
  const next = values?.[0]
  if (next === undefined || next === fontSize.value) return
  fontSize.value = next
  await setStorage({ [KeySubtitleFontSize]: next })
}

async function onOpacityChange(values: number[] | undefined) {
  const next = values?.[0]
  if (next === undefined || next === bgOpacityPercent.value) return
  bgOpacityPercent.value = next
  await setStorage({ [KeySubtitleBgOpacity]: Number((next / 100).toFixed(2)) })
}

async function onSourceLangChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  sourceLang.value = value
  await setStorage({ [KeySubtitleSourceLang]: value })
}

async function clearCacheConfirmed() {
  if (clearing.value) return
  clearing.value = true
  try {
    await TranslateExtensionClient.clearSubtitlesCache()
    cacheNotice.value = t('subtitles.cacheCleared')
    if (noticeTimer) clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => {
      cacheNotice.value = ''
    }, 2600)
  } finally {
    clearing.value = false
    confirmDialog.value?.close()
  }
}

onMounted(async () => {
  const stored = await getStorage([
    KeySubtitleFontSize,
    KeySubtitleBgOpacity,
    KeySubtitleSourceLang,
  ])
  const storedFont = Number(stored[KeySubtitleFontSize])
  if (Number.isFinite(storedFont)) fontSize.value = Math.min(28, Math.max(14, Math.round(storedFont)))
  const storedOpacity = Number(stored[KeySubtitleBgOpacity])
  if (Number.isFinite(storedOpacity)) {
    bgOpacityPercent.value = Math.min(100, Math.max(20, Math.round(storedOpacity * 100)))
  }
  if (typeof stored[KeySubtitleSourceLang] === 'string' && stored[KeySubtitleSourceLang]) {
    sourceLang.value = stored[KeySubtitleSourceLang] as string
  }
})

onBeforeUnmount(() => {
  if (noticeTimer) clearTimeout(noticeTimer)
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <FeatureCard :title="t('subtitles.asrStatusTitle')">
      <template #control>
        <SwitchToggle
          :model-value="subtitleEnabled"
          :label="t('feature.videoSubtitles.label')"
          @update:model-value="setSubtitleEnabled"
        />
      </template>

      <div class="flex flex-col items-start gap-1">
        <p v-if="!asrEnabled" class="text-xs leading-normal text-muted-text">
          {{ t('subtitles.asrDisabled') }}
        </p>
        <p v-else-if="asrReady" class="text-xs leading-normal text-muted-text break-all">
          {{ t('subtitles.asrConfigured', { provider: asrProviderLabel, model: asrModel }) }}
        </p>
        <p v-else class="text-xs leading-normal text-warning">
          {{ t('subtitles.asrUnconfigured') }}
        </p>
        <button
          type="button"
          class="min-h-6 text-xs font-semibold text-accent-text rounded-control hover:bg-accent-subtle cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          @click="navigate('settings')"
        >
          {{ t('subtitles.goAsrSettings') }}
        </button>
      </div>

      <div class="pt-3 border-t border-border">
        <AiServiceLink :model="effectiveTranslateModel" />
      </div>
    </FeatureCard>

    <FeatureCard :title="t('subtitles.sectionBehavior')">
      <SubRow
        :title="t('subtitles.displayMode')"
        :description="t('subtitles.displayModeDesc')"
      >
        <ToggleGroupControl :storage-key="KeySubtitleDisplayMode" :options="displayModeOptions" />
      </SubRow>

      <SubRow
        :title="t('subtitles.autoTranslate')"
        :description="t('subtitles.autoTranslateDesc')"
      >
        <SwitchToggle
          :model-value="autoTranslate"
          :label="t('subtitles.autoTranslate')"
          @update:model-value="setAutoTranslate"
        />
      </SubRow>

      <SubRow
        :title="t('subtitles.preparationMode')"
        :description="t('subtitles.preparationModeDesc')"
      >
        <ToggleGroupControl :storage-key="KeySubtitlePreparationMode" :options="prepModeOptions" />
      </SubRow>

      <SubRow
        :title="t('subtitles.sourceLang')"
        :description="t('subtitles.sourceLangDesc')"
      >
        <select
          :value="sourceLang"
          :aria-label="t('subtitles.sourceLang')"
          class="h-8 px-2 rounded-control border border-border-strong bg-sunken-bg text-xs text-text outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring cursor-pointer"
          @change="onSourceLangChange"
        >
          <option v-for="opt in sourceLangOptions" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </SubRow>
    </FeatureCard>

    <FeatureCard :title="t('subtitles.sectionAppearance')">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-4">
          <p class="text-sm leading-tight text-text">{{ t('subtitles.fontSize') }}</p>
          <span class="text-xs font-mono font-semibold text-text whitespace-nowrap">{{ fontSize }}px</span>
        </div>
        <p class="text-xs leading-normal text-muted-text">{{ t('subtitles.fontSizeDesc') }}</p>
        <SliderRoot
          :model-value="[fontSize]"
          :min="14"
          :max="28"
          :step="1"
          :aria-label="t('subtitles.fontSize')"
          class="relative flex items-center select-none touch-none w-full h-5 cursor-pointer"
          @update:model-value="onFontSizeChange"
        >
          <SliderTrack class="bg-accent-track relative flex-grow rounded-full h-1">
            <SliderRange class="absolute bg-accent rounded-full h-full" />
          </SliderTrack>
          <SliderThumb class="block w-4 h-4 rounded-full bg-accent shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-accent-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card-bg" />
        </SliderRoot>
      </div>

      <div class="flex flex-col gap-2 pt-3 border-t border-border">
        <div class="flex items-center justify-between gap-4">
          <p class="text-sm leading-tight text-text">{{ t('subtitles.bgOpacity') }}</p>
          <span class="text-xs font-mono font-semibold text-text whitespace-nowrap">{{ bgOpacityPercent }}%</span>
        </div>
        <p class="text-xs leading-normal text-muted-text">{{ t('subtitles.bgOpacityDesc') }}</p>
        <SliderRoot
          :model-value="[bgOpacityPercent]"
          :min="20"
          :max="100"
          :step="5"
          :aria-label="t('subtitles.bgOpacity')"
          class="relative flex items-center select-none touch-none w-full h-5 cursor-pointer"
          @update:model-value="onOpacityChange"
        >
          <SliderTrack class="bg-accent-track relative flex-grow rounded-full h-1">
            <SliderRange class="absolute bg-accent rounded-full h-full" />
          </SliderTrack>
          <SliderThumb class="block w-4 h-4 rounded-full bg-accent shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-accent-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card-bg" />
        </SliderRoot>
      </div>
    </FeatureCard>

    <GroupLabel>{{ t('subtitles.cacheGroup') }}</GroupLabel>
    <div class="p-4 bg-card-bg rounded-card flex flex-col gap-3">
      <p class="text-xs text-secondary-text leading-normal">{{ t('subtitles.cacheDesc') }}</p>
      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          :disabled="clearing"
          class="self-start min-h-8 text-xs font-semibold whitespace-nowrap text-danger rounded-control px-2 outline-none focus-visible:ring-2 focus-visible:ring-accent-ring disabled:opacity-50 cursor-pointer"
          @click="confirmDialog?.showModal()"
        >
          {{ t('subtitles.clearCache') }}
        </button>
        <span v-if="cacheNotice" class="text-xs text-success" role="status">{{ cacheNotice }}</span>
      </div>
    </div>
  </div>

  <dialog
    ref="confirmDialog"
    class="m-auto max-w-sm w-full p-6 bg-card-bg text-text border border-border-strong rounded-card"
    :aria-label="t('subtitles.clearCacheTitle')"
  >
    <h3 class="text-base font-semibold">{{ t('subtitles.clearCacheTitle') }}</h3>
    <p class="text-sm text-secondary-text mt-3 leading-normal">
      {{ t('subtitles.clearCacheNote') }}
    </p>
    <div class="flex justify-end gap-4 mt-4">
      <button
        autofocus
        type="button"
        class="min-h-8 px-2 text-sm rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent-ring cursor-pointer"
        @click="confirmDialog?.close()"
      >
        {{ t('common.cancel') }}
      </button>
      <button
        type="button"
        :disabled="clearing"
        class="min-h-8 px-2 text-sm text-danger rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent-ring cursor-pointer"
        @click="clearCacheConfirmed"
      >
        {{ t('subtitles.clearCache') }}
      </button>
    </div>
  </dialog>
</template>

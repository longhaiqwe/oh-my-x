<script setup lang="ts">
// Refactoring UI 约束简报：
// - 内容层级：标题 + 开关位于卡片顶部；底部状态行概括当前字幕显示模式与语音识别配置状态，并提供二级详情入口。
// - 令牌来源：全部使用 entrypoints/popup/theme.css 语义变量，字重仅 400/600。
import { computed } from 'vue'
import {
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrProvider,
  KeySubtitleDisplayMode,
  KeySubtitleEnabled,
  defaultPreferences,
} from '../../../../storage-keys'
import { hasMatchingAsrApiKey, type ASRProvider } from '../../../../shared/translate/types'
import { useI18n } from '../../composables/useI18n'
import { useStorageKey } from '../../composables/useStorageKey'
import { useStorageSnapshot } from '../../composables/useStorageSnapshot'
import FeatureCard from '../ui/FeatureCard.vue'
import SwitchToggle from '../ui/SwitchToggle.vue'

defineEmits<{ open: [] }>()

const { t, featureText } = useI18n()
const { value: enabled, setValue: setEnabled } = useStorageKey(KeySubtitleEnabled)
const snapshot = useStorageSnapshot([
  KeySubtitleDisplayMode,
  KeyAsrProvider,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
])

const modeLabel = computed(() => {
  const mode = String(snapshot[KeySubtitleDisplayMode] || defaultPreferences[KeySubtitleDisplayMode])
  if (mode === 'target-only') return t('subtitles.modeTargetOnly')
  if (mode === 'source-only') return t('subtitles.modeSourceOnly')
  return t('subtitles.modeBilingual')
})

const provider = computed<ASRProvider>(() => {
  const raw = String(snapshot[KeyAsrProvider] || defaultPreferences[KeyAsrProvider])
  return raw === 'openai' || raw === 'openrouter' ? raw : 'groq'
})

const providerLabel = computed(() => {
  if (provider.value === 'openai') return t('asr.providerOpenai')
  if (provider.value === 'openrouter') return t('asr.providerOpenrouter')
  return t('asr.providerGroq')
})

const asrReady = computed(() =>
  hasMatchingAsrApiKey({
    asrProvider: provider.value,
    asrApiKey: String(snapshot[KeyAsrApiKey] ?? ''),
    asrApiKeyProvider: snapshot[KeyAsrApiKeyProvider]
      ? (String(snapshot[KeyAsrApiKeyProvider]) as ASRProvider)
      : undefined,
  }),
)
</script>

<template>
  <FeatureCard
    feature-id="videoSubtitles"
    :details-label="t('subtitles.details')"
    details-as="page"
    @open-details="$emit('open')"
  >
    <template #control>
      <SwitchToggle
        :model-value="enabled"
        :label="featureText('videoSubtitles', 'label')"
        @update:model-value="setEnabled"
      />
    </template>

    <template #status>
      <template v-if="!enabled">{{ t('subtitles.statusPaused') }}</template>
      <template v-else-if="asrReady">
        {{ t('subtitles.statusReady', { mode: modeLabel, provider: providerLabel }) }}
      </template>
      <template v-else>
        {{ t('subtitles.statusNeedAsr', { mode: modeLabel }) }}
      </template>
    </template>
  </FeatureCard>
</template>

<script setup lang="ts">
// Refactoring UI 约束简报：
// - 内容层级：卡片头部开关控制 ASR 总启用状态；供应商切换采用分段按钮组；底端「授权并保存」作为卡片主操作（bg-accent text-on-accent）；隐私与模型说明保持三级弱化（text-muted-text）。
// - 令牌来源：全部使用 entrypoints/popup/theme.css 语义变量（bg-sunken-bg / border-border-strong / bg-accent-subtle / text-accent-subtle-text / text-warning / text-danger / text-success），字重仅 400/600。
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { getStorage, setStorage } from '../../../../content-scripts/utilities/storage'
import { TranslateExtensionClient } from '../../../../shared/translate/extension-client'
import { asrPermissionOrigin } from '../../../../shared/translate/transcription-api'
import {
  OPENROUTER_ASR_MODELS,
  OPENROUTER_NEMOTRON_MODEL,
  type ASRProvider,
} from '../../../../shared/translate/types'
import {
  KeyAsrApiHost,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrChunkSeconds,
  KeyAsrEnabled,
  KeyAsrModel,
  KeyAsrProvider,
  defaultPreferences,
} from '../../../../storage-keys'
import { useI18n } from '../../composables/useI18n'
import { useStorageKey } from '../../composables/useStorageKey'
import FeatureCard from '../ui/FeatureCard.vue'
import SwitchToggle from '../ui/SwitchToggle.vue'

const { t, featureText } = useI18n()
const { value: enabled, setValue: setEnabled } = useStorageKey(KeyAsrEnabled)

const provider = ref<ASRProvider>('groq')
const apiKey = ref('')
const savedKeyProvider = ref<ASRProvider | undefined>(undefined)
const apiHost = ref('')
const model = ref(String(defaultPreferences[KeyAsrModel]))
const chunkSeconds = ref(Number(defaultPreferences[KeyAsrChunkSeconds]))
const showApiKey = ref(false)
const saving = ref(false)
const testing = ref(false)
const statusText = ref('')
const statusIsError = ref(false)
let noticeTimer: ReturnType<typeof setTimeout> | null = null

const providerOptions = computed<{ id: ASRProvider; label: string }[]>(() => [
  { id: 'groq', label: t('asr.providerGroq') },
  { id: 'openai', label: t('asr.providerOpenai') },
  { id: 'openrouter', label: t('asr.providerOpenrouter') },
])

const openRouterModels = computed(() =>
  OPENROUTER_ASR_MODELS.map((item) => ({
    id: item.value,
    label: t(item.labelKey),
    hint: t(item.hintKey),
  })),
)

const activeOpenRouterHint = computed(() => {
  const matched = openRouterModels.value.find((m) => m.id === model.value)
  return matched?.hint ?? t('asr.hintNemotron')
})

const apiKeyPlaceholder = computed(() => {
  if (provider.value === 'groq') return 'gsk_...'
  if (provider.value === 'openrouter') return 'sk-or-...'
  return 'sk-...'
})

const hostPlaceholder = computed(() =>
  provider.value === 'openai' ? 'https://api.openai.com/v1' : 'https://api.groq.com/openai/v1',
)

const providerName = (p: ASRProvider) => {
  if (p === 'openai') return t('asr.providerOpenai')
  if (p === 'openrouter') return t('asr.providerOpenrouter')
  return t('asr.providerGroq')
}

const keyMismatchProvider = computed<string | null>(() => {
  if (!apiKey.value.trim()) return null
  if (savedKeyProvider.value && savedKeyProvider.value !== provider.value) {
    return providerName(savedKeyProvider.value)
  }
  return null
})

function showNotice(msg: string, isError = false) {
  statusText.value = msg
  statusIsError.value = isError
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    statusText.value = ''
  }, isError ? 6000 : 3200)
}

function defaultModelFor(next: ASRProvider): string {
  if (next === 'openai') return 'whisper-1'
  if (next === 'openrouter') return OPENROUTER_NEMOTRON_MODEL
  return 'whisper-large-v3-turbo'
}

function selectProvider(next: ASRProvider) {
  if (provider.value === next) return
  provider.value = next
  model.value = defaultModelFor(next)
  chunkSeconds.value = next === 'openrouter' ? 5 : 12
  statusText.value = ''
}

function onOpenRouterModelChange(event: Event) {
  const nextModel = (event.target as HTMLSelectElement).value
  model.value = nextModel
  chunkSeconds.value = nextModel === OPENROUTER_NEMOTRON_MODEL ? 5 : 12
}

async function persistConfig(trimmedKey: string): Promise<{ ok: boolean; finalModel: string; finalHost: string }> {
  const normalizedChunk = Math.min(30, Math.max(5, Math.round(Number(chunkSeconds.value) || 12)))
  chunkSeconds.value = normalizedChunk
  const finalModel = model.value.trim() || defaultModelFor(provider.value)
  model.value = finalModel
  const finalHost = provider.value === 'openrouter' ? '' : apiHost.value.trim()
  apiHost.value = finalHost

  const saved = await setStorage({
    [KeyAsrProvider]: provider.value,
    [KeyAsrApiKey]: trimmedKey,
    [KeyAsrApiKeyProvider]: provider.value,
    [KeyAsrApiHost]: finalHost,
    [KeyAsrModel]: finalModel,
    [KeyAsrChunkSeconds]: normalizedChunk,
  })
  if (saved) savedKeyProvider.value = provider.value
  return { ok: saved, finalModel, finalHost }
}

async function authorizeAndSave() {
  if (saving.value || testing.value) return
  const trimmedKey = apiKey.value.trim()
  if (!trimmedKey) {
    showNotice(t('asr.needKey'), true)
    return
  }

  let origin: string
  try {
    origin = asrPermissionOrigin(provider.value, provider.value === 'openrouter' ? '' : apiHost.value)
  } catch (error) {
    showNotice(error instanceof Error ? error.message : t('asr.notGranted'), true)
    return
  }

  saving.value = true
  statusText.value = ''
  statusIsError.value = false

  try {
    // 必须作为点击事件后的首个异步调用以保留用户手势
    const requestPermission = browser.permissions?.request
    const granted = requestPermission ? await requestPermission({ origins: [origin] }) : true
    if (!granted) {
      showNotice(t('asr.notGranted'), true)
      return
    }

    const { ok } = await persistConfig(trimmedKey)
    if (!ok) {
      showNotice(t('asr.saveFailed'), true)
      return
    }
    showNotice(t('asr.saved'))
  } catch (error) {
    showNotice(error instanceof Error ? error.message : t('asr.saveFailed'), true)
  } finally {
    saving.value = false
  }
}

async function testConnection() {
  if (testing.value || saving.value) return
  const trimmedKey = apiKey.value.trim()
  if (!trimmedKey) {
    showNotice(t('asr.needKey'), true)
    return
  }

  const finalHost = provider.value === 'openrouter' ? '' : apiHost.value.trim()
  let origin: string
  try {
    origin = asrPermissionOrigin(provider.value, finalHost)
  } catch (error) {
    showNotice(error instanceof Error ? error.message : t('asr.notGranted'), true)
    return
  }

  testing.value = true
  statusText.value = ''
  statusIsError.value = false

  try {
    // 必须作为点击事件后的首个异步调用以保留用户手势
    const requestPermission = browser.permissions?.request
    const granted = requestPermission ? await requestPermission({ origins: [origin] }) : true
    if (!granted) {
      showNotice(t('asr.notGranted'), true)
      return
    }

    const finalModel = model.value.trim() || defaultModelFor(provider.value)
    const result = await TranslateExtensionClient.testAsrConnection({
      provider: provider.value,
      apiKey: trimmedKey,
      apiHost: finalHost,
      model: finalModel,
    })
    const { ok } = await persistConfig(trimmedKey)
    if (!ok) {
      showNotice(t('asr.saveFailed'), true)
      return
    }
    showNotice(t('asr.testSuccess', { model: result.model || finalModel, ms: result.durationMs }))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showNotice(t('asr.testFailed', { error: message }), true)
  } finally {
    testing.value = false
  }
}

onMounted(async () => {
  const stored = await getStorage([
    KeyAsrProvider,
    KeyAsrApiKey,
    KeyAsrApiKeyProvider,
    KeyAsrApiHost,
    KeyAsrModel,
    KeyAsrChunkSeconds,
  ])
  const storedProvider = String(stored[KeyAsrProvider] || defaultPreferences[KeyAsrProvider])
  provider.value = storedProvider === 'openai' || storedProvider === 'openrouter'
    ? storedProvider
    : 'groq'
  if (typeof stored[KeyAsrApiKey] === 'string') {
    apiKey.value = stored[KeyAsrApiKey] as string
  }
  const storedKeyProv = stored[KeyAsrApiKeyProvider]
  if (storedKeyProv === 'groq' || storedKeyProv === 'openai' || storedKeyProv === 'openrouter') {
    savedKeyProvider.value = storedKeyProv
  }
  if (typeof stored[KeyAsrApiHost] === 'string') {
    apiHost.value = stored[KeyAsrApiHost] as string
  }
  if (typeof stored[KeyAsrModel] === 'string' && stored[KeyAsrModel]) {
    model.value = stored[KeyAsrModel] as string
  } else {
    model.value = defaultModelFor(provider.value)
  }
  const storedChunk = Number(stored[KeyAsrChunkSeconds])
  if (Number.isFinite(storedChunk)) {
    chunkSeconds.value = Math.min(30, Math.max(5, Math.round(storedChunk)))
  }
})

onBeforeUnmount(() => {
  if (noticeTimer) clearTimeout(noticeTimer)
})
</script>

<template>
  <FeatureCard feature-id="asrService">
    <template #control>
      <SwitchToggle
        :model-value="enabled"
        :label="featureText('asrService', 'label')"
        @update:model-value="setEnabled"
      />
    </template>

    <p class="text-xs text-muted-text leading-normal">{{ t('asr.privacy') }}</p>

    <div v-if="enabled" class="flex flex-col gap-3">
      <div class="flex flex-col gap-1">
        <span class="text-xs font-semibold text-secondary-text">{{ t('asr.provider') }}</span>
        <div class="flex flex-wrap gap-2" role="group" :aria-label="t('asr.provider')">
          <button
            v-for="opt in providerOptions"
            :key="opt.id"
            type="button"
            :data-asr-provider="opt.id"
            :aria-pressed="provider === opt.id"
            class="h-7 px-3 rounded-control border text-xs whitespace-nowrap cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            :class="provider === opt.id
              ? 'border-accent bg-accent-subtle text-accent-subtle-text font-semibold'
              : 'border-border-strong bg-sunken-bg text-secondary-text hover:text-text'"
            @click="selectProvider(opt.id)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <div class="flex flex-col gap-1">
        <div class="flex items-center justify-between">
          <label for="asr-api-key" class="text-xs font-semibold text-secondary-text">
            {{ t('asr.apiKeyLabel') }}
          </label>
          <button
            type="button"
            class="min-h-6 px-1 rounded-control text-xs text-secondary-text hover:text-text hover:bg-sunken-bg cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            @click="showApiKey = !showApiKey"
          >
            {{ showApiKey ? t('common.hide') : t('common.show') }}
          </button>
        </div>
        <input
          id="asr-api-key"
          v-model="apiKey"
          :type="showApiKey ? 'text' : 'password'"
          class="w-full h-8 px-3 rounded-control border border-border-strong bg-sunken-bg text-xs placeholder:text-muted-text focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring outline-none font-mono text-text"
          :placeholder="apiKeyPlaceholder"
        />
        <p v-if="keyMismatchProvider" class="text-xs leading-normal text-warning">
          {{ t('asr.apiKeyMismatch', { provider: keyMismatchProvider }) }}
        </p>
      </div>

      <div v-if="provider === 'openrouter'" class="flex flex-col gap-1">
        <label for="asr-openrouter-model" class="text-xs font-semibold text-secondary-text">
          {{ t('asr.model') }}
        </label>
        <select
          id="asr-openrouter-model"
          :value="model"
          class="w-full h-8 px-2 rounded-control border border-border-strong bg-sunken-bg text-xs text-text outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring cursor-pointer"
          @change="onOpenRouterModelChange"
        >
          <option v-for="m in openRouterModels" :key="m.id" :value="m.id">
            {{ m.label }}
          </option>
        </select>
        <p class="text-xs text-muted-text leading-normal">{{ activeOpenRouterHint }}</p>
      </div>

      <template v-else>
        <div class="flex flex-col gap-1">
          <label for="asr-model" class="text-xs font-semibold text-secondary-text">
            {{ t('asr.model') }}
          </label>
          <input
            id="asr-model"
            v-model="model"
            type="text"
            class="w-full h-8 px-3 rounded-control border border-border-strong bg-sunken-bg text-xs placeholder:text-muted-text focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring outline-none font-mono text-text"
            :placeholder="defaultModelFor(provider)"
          />
        </div>

        <div class="flex flex-col gap-1">
          <label for="asr-api-host" class="text-xs font-semibold text-secondary-text">
            {{ t('asr.apiHost') }}
          </label>
          <input
            id="asr-api-host"
            v-model="apiHost"
            type="text"
            class="w-full h-8 px-3 rounded-control border border-border-strong bg-sunken-bg text-xs placeholder:text-muted-text focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring outline-none font-mono text-text"
            :placeholder="hostPlaceholder"
          />
          <p class="text-xs text-muted-text leading-normal">{{ t('asr.apiHostDesc') }}</p>
        </div>
      </template>

      <div class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <label for="asr-chunk-seconds" class="block text-xs font-semibold text-secondary-text">
            {{ t('asr.chunkSeconds') }}
          </label>
          <p class="text-xs text-muted-text leading-normal">{{ t('asr.chunkSecondsDesc') }}</p>
        </div>
        <input
          id="asr-chunk-seconds"
          v-model.number="chunkSeconds"
          type="number"
          min="5"
          max="30"
          step="1"
          class="w-20 h-8 px-2 rounded-control border border-border-strong bg-sunken-bg text-xs font-mono text-text outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring shrink-0"
        />
      </div>

      <div class="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          :disabled="saving || testing"
          class="h-8 px-3 rounded-control text-xs font-semibold whitespace-nowrap bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          @click="authorizeAndSave"
        >
          {{ saving ? t('asr.saving') : t('asr.saveAndAuthorize') }}
        </button>
        <button
          type="button"
          data-action="test-asr"
          :disabled="saving || testing"
          class="h-8 px-3 rounded-control text-xs font-semibold whitespace-nowrap border border-border-strong bg-sunken-bg text-secondary-text hover:text-text hover:border-accent disabled:opacity-50 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          @click="testConnection"
        >
          {{ testing ? t('asr.testing') : t('asr.test') }}
        </button>
        <span
          v-if="statusText"
          class="text-xs leading-normal"
          :class="statusIsError ? 'text-danger' : 'text-success'"
          role="status"
        >
          {{ statusText }}
        </span>
      </div>
    </div>
  </FeatureCard>
</template>

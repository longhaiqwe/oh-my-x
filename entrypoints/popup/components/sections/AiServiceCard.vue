<script setup lang="ts">
// Refactoring UI 约束简报：
// - 内容层级：主操作仅保留底部「授权并测试连接」（bg-accent）；服务预设与字段标签为次级；隐私/预设提示与显示切换为三级（text-muted-text）。
// - 令牌来源：全部使用 entrypoints/popup/theme.css 语义变量（bg-sunken-bg / border-border-strong / bg-accent-subtle / text-accent-subtle-text），字重仅用 400 与 600，间距均为 4px 倍数。
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { requestAiPermission, sendAiRequest } from '../../../../shared/ai-request'
import {
  AI_SERVICE_PRESETS,
  aiServiceHostKey,
  aiServiceProfileKey,
  matchAiServicePreset,
  parseAiServiceProfiles,
  serializeAiServiceProfiles,
  upsertAiServiceProfile,
  type AiServicePreset,
  type AiServiceProfiles,
} from '../../../../shared/ai-service'
import { isLocalAiHost } from '../../../../shared/translate/types'
import FeatureCard from '../ui/FeatureCard.vue'
import {
  KeyAiServiceBaseUrl,
  KeyAiServiceApiKey,
  KeyAiServiceModel,
  KeyAiServiceProfiles,
  defaultPreferences,
} from '../../../../storage-keys'
import { getStorage, setStorage } from '../../../../content-scripts/utilities/storage'
import { useI18n } from '../../composables/useI18n'
import { errorText } from '../../../../shared/errors'

const { t } = useI18n()
const baseUrl = ref(String(defaultPreferences[KeyAiServiceBaseUrl]))
const apiKey = ref('')
const model = ref(String(defaultPreferences[KeyAiServiceModel]))
const showApiKey = ref(false)
const isTesting = ref(false)
const statusText = ref('')
const statusIsError = ref(false)
const isFetchingModels = ref(false)
const fetchedModels = ref<string[]>([])
const modelsOpen = ref(false)
const modelFilter = ref('')
const modelsError = ref('')
const activePreset = computed(() => matchAiServicePreset(baseUrl.value))
const apiKeyPlaceholder = computed(() => activePreset.value?.keyPlaceholder ?? 'sk-...')
const profiles = ref<AiServiceProfiles>({})
const activeProfileKey = ref(aiServiceProfileKey(baseUrl.value))
const activeHostKey = ref(aiServiceHostKey(baseUrl.value))
let dirtyForActiveProfile = false
const filteredModels = computed(() => {
  const q = modelFilter.value.trim().toLowerCase()
  if (!q) return fetchedModels.value
  return fetchedModels.value.filter((id) => id.toLowerCase().includes(q))
})

function hasSavedKey(presetId: AiServicePreset['id']): boolean {
  if (activeProfileKey.value === presetId) return Boolean(apiKey.value.trim())
  return Boolean(profiles.value[presetId]?.apiKey?.trim())
}

function saveCurrentIntoProfiles() {
  const key = activeProfileKey.value
  if (!key) return
  if (dirtyForActiveProfile || apiKey.value.trim() || profiles.value[key]) {
    profiles.value = upsertAiServiceProfile(profiles.value, key, {
      apiKey: apiKey.value,
      model: model.value,
    })
  }
}

function applyPreset(preset: AiServicePreset) {
  if (activeProfileKey.value === preset.id && aiServiceProfileKey(baseUrl.value) === preset.id) {
    return
  }
  cancelTest()
  clearFetchedModels()
  showApiKey.value = false
  statusText.value = ''

  if (activeProfileKey.value && (apiKey.value.trim() || profiles.value[activeProfileKey.value])) {
    profiles.value = upsertAiServiceProfile(profiles.value, activeProfileKey.value, {
      apiKey: apiKey.value,
      model: model.value,
    })
  }

  const saved = profiles.value[preset.id]
  baseUrl.value = preset.baseUrl
  apiKey.value = saved?.apiKey ?? ''
  model.value = saved?.model || preset.model
  activeProfileKey.value = preset.id
  activeHostKey.value = aiServiceHostKey(preset.baseUrl)
  dirtyForActiveProfile = false

  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  void saveSettings()
}

let disposed = false
let activeTest: AbortController | undefined
let activeModelsFetch: AbortController | undefined
let saveTimer: ReturnType<typeof setTimeout> | null = null
let noticeTimer: ReturnType<typeof setTimeout> | null = null

function showNotice(msg: string, isErr = false) {
  statusText.value = msg
  statusIsError.value = isErr
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    statusText.value = ''
  }, 3000)
}

onMounted(async () => {
  const stored = await getStorage([
    KeyAiServiceBaseUrl,
    KeyAiServiceApiKey,
    KeyAiServiceModel,
    KeyAiServiceProfiles,
  ])
  if (disposed) return
  profiles.value = parseAiServiceProfiles(stored[KeyAiServiceProfiles])
  if (typeof stored[KeyAiServiceBaseUrl] === 'string') {
    baseUrl.value = stored[KeyAiServiceBaseUrl] as string
  }
  if (typeof stored[KeyAiServiceApiKey] === 'string') {
    apiKey.value = stored[KeyAiServiceApiKey] as string
  }
  if (typeof stored[KeyAiServiceModel] === 'string') {
    model.value = stored[KeyAiServiceModel] as string
  }
  activeProfileKey.value = aiServiceProfileKey(baseUrl.value)
  activeHostKey.value = aiServiceHostKey(baseUrl.value)
  dirtyForActiveProfile = false
  // 平滑迁移老版本单 Key 配置到当前服务商，避免首次切预设时丢失或串用
  if (
    activeProfileKey.value &&
    apiKey.value.trim() &&
    !profiles.value[activeProfileKey.value]?.apiKey
  ) {
    profiles.value = upsertAiServiceProfile(profiles.value, activeProfileKey.value, {
      apiKey: apiKey.value,
      model: model.value,
    })
  }
})

function saveSettings() {
  const key = aiServiceProfileKey(baseUrl.value)
  if (key && (apiKey.value.trim() || profiles.value[key])) {
    profiles.value = upsertAiServiceProfile(profiles.value, key, {
      apiKey: apiKey.value,
      model: model.value,
    })
  }
  activeProfileKey.value = key
  activeHostKey.value = aiServiceHostKey(baseUrl.value)
  dirtyForActiveProfile = false
  return setStorage({
    [KeyAiServiceBaseUrl]: baseUrl.value.trim(),
    [KeyAiServiceApiKey]: apiKey.value.trim(),
    [KeyAiServiceModel]: model.value.trim(),
    [KeyAiServiceProfiles]: serializeAiServiceProfiles(profiles.value),
  })
}

function scheduleSave() {
  cancelTest()
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void saveSettings()
  }, 250)
}

function cancelTest() {
  activeTest?.abort()
  activeTest = undefined
  isTesting.value = false
}

function cancelModelsFetch() {
  activeModelsFetch?.abort()
  activeModelsFetch = undefined
  isFetchingModels.value = false
}

function clearFetchedModels() {
  cancelModelsFetch()
  fetchedModels.value = []
  modelsOpen.value = false
  modelFilter.value = ''
  modelsError.value = ''
}

function onBaseUrlInput() {
  clearFetchedModels()
  const nextKey = aiServiceProfileKey(baseUrl.value)
  const nextHost = aiServiceHostKey(baseUrl.value)
  if (nextHost && nextHost !== activeHostKey.value) {
    saveCurrentIntoProfiles()
    const saved = nextKey ? profiles.value[nextKey] : undefined
    apiKey.value = saved?.apiKey ?? ''
    if (saved?.model) {
      model.value = saved.model
    } else {
      const preset = matchAiServicePreset(baseUrl.value)
      if (preset) model.value = preset.model
    }
    showApiKey.value = false
    activeProfileKey.value = nextKey
    activeHostKey.value = nextHost
    dirtyForActiveProfile = false
  } else if (nextHost && nextHost === activeHostKey.value) {
    activeProfileKey.value = nextKey
  }
  scheduleSave()
}

function onApiKeyInput() {
  modelsError.value = ''
  dirtyForActiveProfile = true
  scheduleSave()
}

function onModelInput() {
  dirtyForActiveProfile = true
  scheduleSave()
}

function selectModel(id: string) {
  cancelTest()
  model.value = id
  modelsOpen.value = false
  statusText.value = ''
  dirtyForActiveProfile = true
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  void saveSettings()
}

async function fetchModels() {
  if (isFetchingModels.value) return
  const trimmedBaseUrl = baseUrl.value.trim()
  const trimmedApiKey = apiKey.value.trim()
  if (!trimmedApiKey && !isLocalAiHost(trimmedBaseUrl)) {
    modelsError.value = t('ai.needKey')
    return
  }
  cancelTest()
  const request = new AbortController()
  activeModelsFetch = request
  const isCurrent = () => !disposed && activeModelsFetch === request && !request.signal.aborted
  isFetchingModels.value = true
  modelsError.value = ''

  try {
    // Must be the first asynchronous call from the click: preserve the user gesture.
    const granted = await requestAiPermission(trimmedBaseUrl)
    if (!isCurrent()) return
    if (!granted) throw new Error(t('ai.modelsNotGranted'))
    const res = await sendAiRequest(
      { type: 'XF_FETCH_AI_MODELS', config: { baseUrl: trimmedBaseUrl, apiKey: trimmedApiKey } },
      request.signal,
    )
    if (!isCurrent()) return
    if (res.ok && res.models?.length) {
      fetchedModels.value = res.models
      modelFilter.value = ''
      modelsOpen.value = true
    } else {
      modelsError.value = errorText(res.error) || t('ai.modelsFetchFailed')
    }
  } catch (error) {
    if (isCurrent()) modelsError.value = errorText(error) || t('ai.modelsFetchFailed')
  } finally {
    if (isCurrent()) {
      isFetchingModels.value = false
      activeModelsFetch = undefined
    }
  }
}

onBeforeUnmount(() => {
  disposed = true
  cancelTest()
  cancelModelsFetch()
  if (noticeTimer) clearTimeout(noticeTimer)
  if (saveTimer) { clearTimeout(saveTimer); void saveSettings() }
})

async function testConnection() {
  if (isTesting.value) return
  cancelModelsFetch()
  if (!apiKey.value.trim()) {
    showNotice(t('ai.needKey'), true)
    return
  }
  if (!model.value.trim()) {
    showNotice(t('error.aiModelRequired'), true)
    return
  }
  const config = {
    baseUrl: baseUrl.value.trim(),
    apiKey: apiKey.value.trim(),
    model: model.value.trim(),
  }
  const request = new AbortController()
  activeTest = request
  const isCurrent = () => !disposed && activeTest === request && !request.signal.aborted
  isTesting.value = true
  if (noticeTimer) clearTimeout(noticeTimer)
  statusText.value = t('ai.authorizing')
  statusIsError.value = false

  try {
    // Must be the first asynchronous call from the click: preserve the user gesture.
    const granted = await requestAiPermission(config.baseUrl)
    if (!isCurrent()) return
    if (!granted) throw new Error(t('ai.notGranted'))
    if (!await saveSettings()) throw new Error(t('ai.saveFailed'))
    if (!isCurrent()) return
    const res = await sendAiRequest({ type: 'XF_TEST_AI_CONNECTION', config }, request.signal)
    if (!isCurrent()) return
    if (res.ok) showNotice(t('ai.connected', { model: res.model || config.model }))
    else showNotice(errorText(res.error) || t('ai.failed'), true)
  } catch (error) {
    if (isCurrent()) showNotice(errorText(error) || t('ai.failed'), true)
  } finally {
    if (isCurrent()) { isTesting.value = false; activeTest = undefined }
  }
}
</script>

<template>
  <FeatureCard feature-id="aiService">
      <p class="text-xs text-muted-text leading-normal">{{ t('aiService.privacy') }}</p>

      <div class="flex flex-col gap-1">
        <span class="text-xs font-semibold text-secondary-text">{{ t('aiService.presets') }}</span>
        <div class="flex flex-wrap gap-2" role="group" :aria-label="t('aiService.presets')">
          <button
            v-for="preset in AI_SERVICE_PRESETS"
            :key="preset.id"
            type="button"
            :data-preset-id="preset.id"
            :aria-pressed="activePreset?.id === preset.id"
            class="inline-flex items-center gap-1.5 h-7 px-3 rounded-control border text-xs cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            :class="activePreset?.id === preset.id
              ? 'border-accent bg-accent-subtle text-accent-subtle-text font-semibold'
              : 'border-border-strong bg-sunken-bg text-secondary-text hover:text-text'"
            @click="applyPreset(preset)"
          >
            <span
              v-if="hasSavedKey(preset.id)"
              class="w-1.5 h-1.5 rounded-full bg-success shrink-0"
              aria-hidden="true"
            ></span>
            <span>{{ preset.label }}</span>
          </button>
        </div>
      </div>

      <div class="flex flex-col gap-1">
        <label for="ai-base-url" class="text-xs font-semibold text-secondary-text">{{ t('ai.baseUrl') }}</label>
        <input
          id="ai-base-url"
          v-model="baseUrl"
          type="text"
          class="w-full h-8 px-3 rounded-control border border-border-strong bg-sunken-bg text-xs placeholder:text-muted-text focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring outline-none font-mono text-text"
          placeholder="https://api.x.ai/v1"
          @input="onBaseUrlInput"
        />
      </div>

      <div class="flex flex-col gap-1">
        <div class="flex items-center justify-between">
          <label for="ai-api-key" class="text-xs font-semibold text-secondary-text">API Key</label>
          <button
            type="button"
            class="min-h-6 px-1 rounded-control text-xs text-secondary-text hover:text-text hover:bg-sunken-bg cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            @click="showApiKey = !showApiKey"
          >
            {{ showApiKey ? t('common.hide') : t('common.show') }}
          </button>
        </div>
        <input
          id="ai-api-key"
          v-model="apiKey"
          :type="showApiKey ? 'text' : 'password'"
          class="w-full h-8 px-3 rounded-control border border-border-strong bg-sunken-bg text-xs placeholder:text-muted-text focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring outline-none font-mono text-text"
          :placeholder="apiKeyPlaceholder"
          @input="onApiKeyInput"
        />
      </div>

      <div class="flex flex-col gap-1">
        <div class="flex items-center justify-between gap-2">
          <label for="ai-model" class="text-xs font-semibold text-secondary-text">{{ t('aiService.defaultModel') }}</label>
          <div class="flex items-center gap-2">
            <button
              v-if="isFetchingModels"
              type="button"
              data-action="cancel-fetch-models"
              class="min-h-6 px-1 rounded-control text-xs text-secondary-text hover:text-text hover:bg-sunken-bg cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
              @click="cancelModelsFetch"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="button"
              data-action="fetch-models"
              :disabled="isFetchingModels"
              class="min-h-6 px-1 rounded-control text-xs font-semibold text-accent-text hover:bg-accent-subtle disabled:opacity-50 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
              @click="fetchModels"
            >
              {{ isFetchingModels ? t('ai.fetchingModels') : t('ai.fetchModels') }}
            </button>
          </div>
        </div>
        <input
          id="ai-model"
          v-model="model"
          type="text"
          class="w-full h-8 px-3 rounded-control border border-border-strong bg-sunken-bg text-xs placeholder:text-muted-text focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring outline-none font-mono text-text"
          placeholder="grok-4.20-non-reasoning-latest / gpt-4o-mini / deepseek-chat / gemini-2.5-flash"
          @input="onModelInput"
        />
        <p v-if="modelsError" role="alert" class="text-xs text-danger leading-normal">
          {{ modelsError }}
        </p>
        <div v-if="fetchedModels.length" class="flex flex-col gap-2 pt-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-muted-text">{{ t('ai.modelsCount', { count: fetchedModels.length }) }}</span>
            <button
              type="button"
              data-action="toggle-models"
              :aria-expanded="modelsOpen"
              class="min-h-6 px-1 rounded-control text-xs font-semibold text-accent-text hover:bg-accent-subtle cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
              @click="modelsOpen = !modelsOpen"
            >
              {{ modelsOpen ? t('common.collapse') : t('ai.modelsExpand') }}
            </button>
          </div>
          <div v-if="modelsOpen" class="border border-border-strong rounded-control bg-sunken-bg p-2 flex flex-col gap-2">
            <input
              v-if="fetchedModels.length > 6"
              v-model="modelFilter"
              type="text"
              data-model-filter
              :aria-label="t('ai.modelsFilterPlaceholder')"
              :placeholder="t('ai.modelsFilterPlaceholder')"
              class="shrink-0 w-full h-7 px-2 rounded-control border border-border-strong bg-card-bg text-xs font-mono text-text placeholder:text-muted-text outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring"
            />
            <p v-if="!filteredModels.length" class="text-xs text-muted-text px-1 py-1">
              {{ t('ai.modelsNoMatch') }}
            </p>
            <div v-else role="listbox" class="max-h-40 overflow-y-auto space-y-1">
              <button
                v-for="id in filteredModels"
                :key="id"
                type="button"
                role="option"
                :data-model-option="id"
                :aria-selected="model.trim() === id"
                class="block w-full px-2 py-1.5 rounded-control font-mono text-xs leading-normal truncate text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
                :class="model.trim() === id
                  ? 'bg-accent-subtle text-accent-subtle-text font-semibold'
                  : 'text-text hover:bg-card-bg'"
                @click="selectModel(id)"
              >
                {{ id }}
              </button>
            </div>
          </div>
        </div>
      </div>


      <div class="flex items-center gap-3 pt-1">
        <button
          type="button"
          :disabled="isTesting"
          class="h-8 px-3 rounded-control text-xs font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          @click="testConnection"
        >
          {{ isTesting ? t('ai.testing') : t('ai.test') }}
        </button>
        <button v-if="isTesting" type="button" class="min-h-6 px-2 rounded-control text-xs text-secondary-text hover:text-text hover:bg-sunken-bg cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          @click="cancelTest(); statusText = t('ai.testCancelled')">{{ t('common.cancel') }}</button>
        <span
          v-if="statusText"
          class="text-xs truncate min-w-0"
          :class="statusIsError ? 'text-danger' : 'text-success'"
        >
          {{ statusText }}
        </span>
      </div>

  </FeatureCard>
</template>

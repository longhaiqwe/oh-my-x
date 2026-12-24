<script setup lang="ts">
// Refactoring UI 约束简报：
// - 内容层级：卡片按「推文翻译 / X 长文与整页段落 / 目标语言与模型 / 本地缓存」四组清晰分区；页内唯一实心主按钮为「测试翻译」（bg-accent text-on-accent）；清空缓存采用 text-danger + dialog 二次确认。
// - 令牌来源：全部使用 entrypoints/popup/theme.css 语义变量（bg-card-bg / bg-sunken-bg / border-border-strong / text-text / text-secondary-text / text-muted-text / text-warning / text-danger / text-success），字重仅 400/600。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getStorage, setStorage } from '../../../../content-scripts/utilities/storage'
import { aiPermissionOrigin, requestAiPermission } from '../../../../shared/ai-request'
import { isTranslateLangCode } from '../../../../shared/settings'
import { TranslateExtensionClient } from '../../../../shared/translate/extension-client'
import { isLocalAiHost } from '../../../../shared/translate/types'
import {
  KeyAiServiceApiKey,
  KeyAiServiceBaseUrl,
  KeyAiServiceModel,
  KeyTranslateArticleStudioEnabled,
  KeyTranslateModel,
  KeyTranslateNativeLang,
  KeyTranslateParagraphAuto,
  KeyTranslateParagraphEnabled,
  KeyTranslateTargetLang,
  KeyTranslateTweetAuto,
  KeyTranslateTweetEnabled,
  KeyTranslateTweetMode,
  defaultPreferences,
} from '../../../../storage-keys'
import { useI18n } from '../../composables/useI18n'
import { useStorageKey } from '../../composables/useStorageKey'
import { useStorageSnapshot } from '../../composables/useStorageSnapshot'
import AiServiceLink from '../ui/AiServiceLink.vue'
import FeatureCard from '../ui/FeatureCard.vue'
import GroupLabel from '../ui/GroupLabel.vue'
import SubRow from '../ui/SubRow.vue'
import SwitchToggle from '../ui/SwitchToggle.vue'
import ToggleGroupControl from '../ui/ToggleGroupControl.vue'

const { t } = useI18n()

const { value: tweetEnabled, setValue: setTweetEnabled } = useStorageKey(KeyTranslateTweetEnabled)
const { value: tweetAuto, setValue: setTweetAuto } = useStorageKey(KeyTranslateTweetAuto)
const { value: articleEnabled, setValue: setArticleEnabled } = useStorageKey(KeyTranslateArticleStudioEnabled)
const { value: paragraphEnabled, setValue: setParagraphEnabled } = useStorageKey(KeyTranslateParagraphEnabled)
const { value: paragraphAuto, setValue: setParagraphAuto } = useStorageKey(KeyTranslateParagraphAuto)

const snapshot = useStorageSnapshot([
  KeyAiServiceApiKey,
  KeyAiServiceBaseUrl,
  KeyAiServiceModel,
])

const baseUrl = computed(() => String(snapshot[KeyAiServiceBaseUrl] || defaultPreferences[KeyAiServiceBaseUrl]))
const defaultModel = computed(() => String(snapshot[KeyAiServiceModel] || defaultPreferences[KeyAiServiceModel]))
const hasKeyOrLocal = computed(() => {
  const key = String(snapshot[KeyAiServiceApiKey] ?? '').trim()
  return Boolean(key) || isLocalAiHost(baseUrl.value)
})

const targetLang = ref(String(defaultPreferences[KeyTranslateTargetLang]))
const nativeLang = ref(String(defaultPreferences[KeyTranslateNativeLang]))
const overrideModel = ref('')
const granted = ref(true)
const testing = ref(false)
const testMessage = ref('')
const testIsError = ref(false)
const clearing = ref(false)
const cacheNotice = ref('')
const confirmDialog = ref<HTMLDialogElement | null>(null)

let modelTimer: ReturnType<typeof setTimeout> | null = null
let noticeTimer: ReturnType<typeof setTimeout> | null = null

const modeOptions = computed(() => [
  { value: 'bilingual', label: t('translate.modeBilingual') },
  { value: 'target-only', label: t('translate.modeTargetOnly') },
])

const langOptions = computed(() => [
  { value: 'zh-CN', label: t('translate.lang.zhCN') },
  { value: 'zh-TW', label: t('translate.lang.zhTW') },
  { value: 'en', label: t('translate.lang.en') },
  { value: 'ja', label: t('translate.lang.ja') },
  { value: 'ko', label: t('translate.lang.ko') },
  { value: 'es', label: t('translate.lang.es') },
  { value: 'fr', label: t('translate.lang.fr') },
  { value: 'de', label: t('translate.lang.de') },
])

const targetLangLabel = computed(() => (
  langOptions.value.find((opt) => opt.value === targetLang.value)?.label ?? targetLang.value
))

const nativeLangOptions = computed(() => [
  { value: 'auto', label: t('translate.nativeLangFollowTarget', { lang: targetLangLabel.value }) },
  ...langOptions.value,
])

async function checkGranted() {
  try {
    const contains = browser.permissions?.contains
    if (!contains) {
      granted.value = true
      return
    }
    granted.value = await contains({ origins: [aiPermissionOrigin(baseUrl.value)] })
  } catch {
    granted.value = false
  }
}

function grantAccess() {
  try {
    void requestAiPermission(baseUrl.value)
      .then((ok) => {
        granted.value = ok
      })
      .catch(() => {
        granted.value = false
      })
  } catch {
    granted.value = false
  }
}

async function onTargetLangChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  targetLang.value = value
  await setStorage({ [KeyTranslateTargetLang]: value })
}

async function onNativeLangChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  nativeLang.value = value
  await setStorage({ [KeyTranslateNativeLang]: value })
}

function saveModel() {
  if (modelTimer) {
    clearTimeout(modelTimer)
    modelTimer = null
  }
  return setStorage({ [KeyTranslateModel]: overrideModel.value.trim() })
}

function scheduleSaveModel() {
  if (modelTimer) clearTimeout(modelTimer)
  modelTimer = setTimeout(() => {
    void saveModel()
  }, 250)
}

async function runTranslationTest() {
  if (testing.value) return
  testing.value = true
  testMessage.value = ''
  testIsError.value = false
  try {
    // 必须作为点击事件后的首个异步调用以保留用户手势
    const ok = await requestAiPermission(baseUrl.value)
    granted.value = ok
    if (!ok) {
      testMessage.value = t('translate.notGranted')
      testIsError.value = true
      return
    }
    await saveModel()
    const result = await TranslateExtensionClient.testTranslationConnection()
    testMessage.value = t('translate.testSuccess', { result: result.translation || result.model })
    testIsError.value = false
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    testMessage.value = t('translate.testFailed', { error: message })
    testIsError.value = true
  } finally {
    testing.value = false
  }
}

async function clearCacheConfirmed() {
  if (clearing.value) return
  clearing.value = true
  try {
    await TranslateExtensionClient.clearTweetTranslationCache()
    cacheNotice.value = t('translate.cacheCleared')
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
  const stored = await getStorage([KeyTranslateTargetLang, KeyTranslateNativeLang, KeyTranslateModel])
  if (isTranslateLangCode(stored[KeyTranslateTargetLang])) {
    targetLang.value = stored[KeyTranslateTargetLang]
  }
  const storedNative = stored[KeyTranslateNativeLang]
  if (storedNative === 'auto' || isTranslateLangCode(storedNative)) {
    nativeLang.value = storedNative
  }
  if (typeof stored[KeyTranslateModel] === 'string') {
    overrideModel.value = stored[KeyTranslateModel] as string
  }
  void checkGranted()
})

watch(baseUrl, () => void checkGranted())

onBeforeUnmount(() => {
  if (modelTimer) void saveModel()
  if (noticeTimer) clearTimeout(noticeTimer)
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <FeatureCard
      :title="t('translate.sectionTweets')"
      :description="t('translate.sectionTweetsDesc')"
    >
      <template #control>
        <SwitchToggle
          :model-value="tweetEnabled"
          :label="t('translate.sectionTweets')"
          @update:model-value="setTweetEnabled"
        />
      </template>

      <p class="text-xs leading-normal text-muted-text">{{ t('translate.privacy') }}</p>
      <AiServiceLink :model="overrideModel.trim() || defaultModel" />

      <p v-if="!hasKeyOrLocal" class="text-xs leading-normal text-warning">
        {{ t('translate.noKey') }}
      </p>
      <div v-else-if="!granted" class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs leading-normal text-warning">{{ t('translate.notGranted') }}</p>
        <button
          type="button"
          class="min-h-6 px-2 rounded-control text-xs font-semibold whitespace-nowrap border border-accent text-accent-text hover:bg-accent-subtle cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          @click="grantAccess"
        >
          {{ t('translate.grant') }}
        </button>
      </div>

      <SubRow
        :title="t('translate.autoTranslate')"
        :description="t('translate.autoTranslateDesc')"
      >
        <SwitchToggle
          :model-value="tweetAuto"
          :label="t('translate.autoTranslate')"
          @update:model-value="setTweetAuto"
        />
      </SubRow>

      <SubRow
        :title="t('translate.displayMode')"
        :description="t('translate.displayModeDesc')"
      >
        <ToggleGroupControl :storage-key="KeyTranslateTweetMode" :options="modeOptions" />
      </SubRow>
    </FeatureCard>

    <FeatureCard :title="t('translate.sectionArticleAndPage')">
      <SubRow
        :title="t('translate.articleStudio')"
        :description="t('translate.articleStudioDesc')"
      >
        <SwitchToggle
          :model-value="articleEnabled"
          :label="t('translate.articleStudio')"
          @update:model-value="setArticleEnabled"
        />
      </SubRow>

      <SubRow
        v-if="articleEnabled"
        :title="t('translate.nativeLang')"
        :description="t('translate.nativeLangDesc')"
      >
        <select
          :value="nativeLang"
          :aria-label="t('translate.nativeLang')"
          class="h-8 px-2 rounded-control border border-border-strong bg-sunken-bg text-xs text-text outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring cursor-pointer"
          @change="onNativeLangChange"
        >
          <option v-for="opt in nativeLangOptions" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </SubRow>

      <SubRow
        :title="t('translate.paragraphFloat')"
        :description="t('translate.paragraphFloatDesc')"
      >
        <SwitchToggle
          :model-value="paragraphEnabled"
          :label="t('translate.paragraphFloat')"
          @update:model-value="setParagraphEnabled"
        />
      </SubRow>

      <SubRow
        v-if="paragraphEnabled"
        :title="t('translate.paragraphAuto')"
        :description="t('translate.paragraphAutoDesc')"
      >
        <SwitchToggle
          :model-value="paragraphAuto"
          :label="t('translate.paragraphAuto')"
          @update:model-value="setParagraphAuto"
        />
      </SubRow>
    </FeatureCard>

    <FeatureCard :title="t('translate.sectionModel')">
      <SubRow
        :title="t('translate.targetLang')"
        :description="t('translate.targetLangDesc')"
      >
        <select
          :value="targetLang"
          :aria-label="t('translate.targetLang')"
          class="h-8 px-2 rounded-control border border-border-strong bg-sunken-bg text-xs text-text outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring cursor-pointer"
          @change="onTargetLangChange"
        >
          <option v-for="opt in langOptions" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </SubRow>

      <SubRow
        :title="t('translate.overrideModel')"
        :description="t('translate.overrideModelDesc')"
      >
        <input
          v-model="overrideModel"
          type="text"
          :aria-label="t('translate.overrideModel')"
          :placeholder="t('translate.overrideModelPlaceholder', { model: defaultModel })"
          class="w-40 h-8 px-3 rounded-control border border-border-strong bg-sunken-bg text-xs font-mono text-text placeholder:text-muted-text outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring"
          @input="scheduleSaveModel"
          @blur="saveModel"
        />
      </SubRow>

      <div class="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          :disabled="testing || !hasKeyOrLocal"
          class="h-8 px-3 rounded-control text-xs font-semibold whitespace-nowrap bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          @click="runTranslationTest"
        >
          {{ testing ? t('translate.testing') : t('translate.test') }}
        </button>
        <span
          v-if="testMessage"
          class="text-xs leading-normal"
          :class="testIsError ? 'text-danger' : 'text-success'"
          role="status"
        >
          {{ testMessage }}
        </span>
      </div>
    </FeatureCard>

    <GroupLabel>{{ t('translate.cacheGroup') }}</GroupLabel>
    <div class="p-4 bg-card-bg rounded-card flex flex-col gap-3">
      <p class="text-xs text-secondary-text leading-normal">{{ t('translate.cacheDesc') }}</p>
      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          :disabled="clearing"
          class="self-start min-h-8 text-xs font-semibold whitespace-nowrap text-danger rounded-control px-2 outline-none focus-visible:ring-2 focus-visible:ring-accent-ring disabled:opacity-50 cursor-pointer"
          @click="confirmDialog?.showModal()"
        >
          {{ t('translate.clearCache') }}
        </button>
        <span v-if="cacheNotice" class="text-xs text-success" role="status">{{ cacheNotice }}</span>
      </div>
    </div>

    <p class="text-xs text-muted-text">{{ t('translate.shortcutHint') }}</p>
  </div>

  <dialog
    ref="confirmDialog"
    class="m-auto max-w-sm w-full p-6 bg-card-bg text-text border border-border-strong rounded-card"
    :aria-label="t('translate.clearCacheTitle')"
  >
    <h3 class="text-base font-semibold">{{ t('translate.clearCacheTitle') }}</h3>
    <p class="text-sm text-secondary-text mt-3 leading-normal">
      {{ t('translate.clearCacheNote') }}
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
        {{ t('translate.clearCache') }}
      </button>
    </div>
  </dialog>
</template>

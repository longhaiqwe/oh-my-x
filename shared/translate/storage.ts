import {
  allSettingsKeys,
  KeyAiRepostApiKey,
  KeyAiRepostBaseUrl,
  KeyAiRepostModel,
} from '../../storage-keys'
import {
  settingsToTranslateConfig,
  type SubtitleCacheMetadata,
  type SubtitleCacheRecord,
  type SubtitleItem,
  type TranslateUserConfig,
  type XArticleDraftRecord,
} from './types'

const CONFIG_STORAGE_KEYS = [
  ...allSettingsKeys,
  KeyAiRepostBaseUrl,
  KeyAiRepostApiKey,
  KeyAiRepostModel,
]

const SUBTITLE_PREFIX = 'xf_sub_v3_'
const TWEET_CACHE_PREFIX = 'xf_tw_tr_'
const ARTICLE_DRAFT_PREFIX = 'xf_xa_draft_'

function getExtensionLocalStorage() {
  const scope = globalThis as unknown as {
    browser?: { storage?: { local?: typeof browser.storage.local } }
    chrome?: { storage?: { local?: typeof browser.storage.local } }
  }
  return scope.browser?.storage?.local ?? scope.chrome?.storage?.local ?? null
}

export class TranslateStorageService {
  private static subtitleCacheKey(videoId: string): string {
    return `${SUBTITLE_PREFIX}${videoId}`
  }

  private static rawSubtitles(items: SubtitleItem[]): SubtitleItem[] {
    return items.map(({ translation: _translation, ...item }) => item)
  }

  private static cacheRecord(value: unknown): SubtitleCacheRecord | null {
    if (
      !value
      || typeof value !== 'object'
      || (value as SubtitleCacheRecord).version !== 3
      || !Array.isArray((value as SubtitleCacheRecord).source)
    ) {
      return null
    }
    const record = value as SubtitleCacheRecord
    const mediaDuration = Number(record.mediaDuration)
    const segmentation = record.segmentation === 'semantic-v1'
      || record.segmentation === 'rule-v1'
      ? record.segmentation
      : undefined
    return {
      version: 3,
      source: this.rawSubtitles(record.source),
      translations: record.translations && typeof record.translations === 'object'
        ? record.translations
        : {},
      updatedAt: Number(record.updatedAt) || Date.now(),
      ...(typeof record.fullyPrepared === 'boolean'
        ? { fullyPrepared: record.fullyPrepared }
        : {}),
      ...(Number.isFinite(mediaDuration) && mediaDuration > 0
        ? { mediaDuration }
        : {}),
      ...(segmentation ? { segmentation } : {}),
    }
  }

  static async getConfig(): Promise<TranslateUserConfig> {
    const local = getExtensionLocalStorage()
    if (local) {
      const stored = await local.get(CONFIG_STORAGE_KEYS)
      return settingsToTranslateConfig(stored || {})
    }
    return settingsToTranslateConfig({})
  }

  static async getSubtitlesCache(videoId: string): Promise<SubtitleCacheRecord | null> {
    const key = this.subtitleCacheKey(videoId)
    const local = getExtensionLocalStorage()
    if (local) {
      const stored = await local.get(key)
      return this.cacheRecord(stored?.[key])
    }
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (!raw) return null
    try {
      return this.cacheRecord(JSON.parse(raw))
    } catch {
      return null
    }
  }

  static async setSubtitlesCache(
    videoId: string,
    source: SubtitleItem[],
    translationKey?: string,
    translatedItems?: SubtitleItem[],
    metadata?: SubtitleCacheMetadata,
  ): Promise<void> {
    const key = this.subtitleCacheKey(videoId)
    const existing = await this.getSubtitlesCache(videoId)
    const translations = { ...(existing?.translations || {}) }
    if (translationKey && translatedItems) {
      translations[translationKey] = translatedItems
    }
    const sourceMatchesExisting = Boolean(
      existing
      && existing.source.length === source.length
      && existing.source.every((item, index) => (
        item.id === source[index].id
        && item.start === source[index].start
        && item.end === source[index].end
        && item.text === source[index].text
      )),
    )
    const fullyPrepared = metadata?.fullyPrepared
      ?? (sourceMatchesExisting ? existing?.fullyPrepared : undefined)
    const mediaDuration = metadata?.mediaDuration
      ?? (sourceMatchesExisting ? existing?.mediaDuration : undefined)
    const segmentation = metadata?.segmentation
      ?? (sourceMatchesExisting ? existing?.segmentation : undefined)
    const record: SubtitleCacheRecord = {
      version: 3,
      source: this.rawSubtitles(source),
      translations,
      updatedAt: Date.now(),
      ...(typeof fullyPrepared === 'boolean' ? { fullyPrepared } : {}),
      ...(Number.isFinite(mediaDuration) && Number(mediaDuration) > 0
        ? { mediaDuration: Number(mediaDuration) }
        : {}),
      ...(segmentation ? { segmentation } : {}),
    }
    const local = getExtensionLocalStorage()
    if (local) {
      await local.set({ [key]: record })
      return
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(record))
    }
  }

  static async clearSubtitlesCache(): Promise<void> {
    const local = getExtensionLocalStorage()
    if (local) {
      const stored = await local.get(null)
      const cacheKeys = Object.keys(stored || {}).filter((key) => key.startsWith(SUBTITLE_PREFIX))
      if (cacheKeys.length > 0) await local.remove(cacheKeys)
      return
    }
    if (typeof localStorage !== 'undefined') {
      const keys: string[] = []
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i)
        if (key?.startsWith(SUBTITLE_PREFIX)) keys.push(key)
      }
      keys.forEach((key) => localStorage.removeItem(key))
    }
  }

  static async getTweetTranslation(cacheKey: string): Promise<string | null> {
    const key = `${TWEET_CACHE_PREFIX}${cacheKey}`
    const local = getExtensionLocalStorage()
    if (local) {
      const stored = await local.get(key)
      const val = stored?.[key]
      return typeof val === 'string' && val ? val : null
    }
    const val = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    return val || null
  }

  static async setTweetTranslation(cacheKey: string, translation: string): Promise<void> {
    const key = `${TWEET_CACHE_PREFIX}${cacheKey}`
    const local = getExtensionLocalStorage()
    if (local) {
      await local.set({ [key]: translation })
      return
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, translation)
    }
  }

  static async clearTweetTranslations(): Promise<void> {
    const local = getExtensionLocalStorage()
    if (local) {
      const stored = await local.get(null)
      const keys = Object.keys(stored || {}).filter((key) => key.startsWith(TWEET_CACHE_PREFIX))
      if (keys.length > 0) await local.remove(keys)
      return
    }
    if (typeof localStorage !== 'undefined') {
      const keys: string[] = []
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i)
        if (key?.startsWith(TWEET_CACHE_PREFIX)) keys.push(key)
      }
      keys.forEach((key) => localStorage.removeItem(key))
    }
  }

  static async getArticleDraft(articleId: string): Promise<XArticleDraftRecord | null> {
    const key = `${ARTICLE_DRAFT_PREFIX}${articleId}`
    const local = getExtensionLocalStorage()
    if (local) {
      const stored = await local.get(key)
      const val = stored?.[key]
      return val && typeof val === 'object' && (val as XArticleDraftRecord).version === 1
        ? val as XArticleDraftRecord
        : null
    }
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as XArticleDraftRecord
      return parsed?.version === 1 ? parsed : null
    } catch {
      return null
    }
  }

  static async saveArticleDraft(draft: XArticleDraftRecord): Promise<void> {
    const key = `${ARTICLE_DRAFT_PREFIX}${draft.articleId}`
    const record: XArticleDraftRecord = {
      ...draft,
      version: 1,
      updatedAt: draft.updatedAt || Date.now(),
    }
    const local = getExtensionLocalStorage()
    if (local) {
      await local.set({ [key]: record })
      return
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(record))
    }
  }

  static async deleteArticleDraft(articleId: string): Promise<void> {
    const key = `${ARTICLE_DRAFT_PREFIX}${articleId}`
    const local = getExtensionLocalStorage()
    if (local) {
      await local.remove(key)
      return
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key)
    }
  }
}

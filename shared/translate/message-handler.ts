import {
  OPENROUTER_NEMOTRON_MODEL,
  toPublicTranslateConfig,
  translationEngineModelKey,
  type ASRProvider,
  type SubtitleCacheMetadata,
  type SubtitleCacheRecord,
  type SubtitleItem,
  type TranslateUserConfig,
  type XArticleDraftRecord,
} from './types'
import { TRANSLATE_MSG, type TranslateMessageResponse } from './messages'
import { TranslateStorageService } from './storage'
import {
  asrPermissionOrigin,
  requestAudioTranscription,
  requestTweetTranscription,
  testAsrConnection,
  type AsrTestResult,
  type AudioTranscriptionPayload,
  type TweetTranscriptionResult,
} from './transcription-api'
import {
  MAX_SENTENCE_DISPLAY_WEIGHT,
  type TranscriptionResponse,
} from './transcription'
import {
  isUsableTranslation,
  requestBatchTranslation,
  requestSubtitleTranslation,
  requestTweetTranslation,
} from './translation-api'
import { generateTweetCacheKey } from './tweet-text'
import { requestSentenceSegmentation } from './segmentation-api'
import { isTranslateLangCode } from '../settings'
import { aiPermissionOrigin } from '../ai-request'

export interface TranslateBackgroundMessage {
  type?: string
  payload?: {
    tweetId?: string
    articleId?: string
    draft?: XArticleDraftRecord
    asrConfig?: {
      provider?: ASRProvider
      apiKey?: string
      apiHost?: string
      model?: string
    }
    audioBase64?: string
    mimeType?: string
    items?: SubtitleItem[]
    text?: string
    texts?: string[]
    targetLang?: string
    skipCache?: boolean
    maxDisplayWeight?: number
    videoId?: string
    source?: SubtitleItem[]
    translationKey?: string
    translatedItems?: SubtitleItem[]
    metadata?: SubtitleCacheMetadata
  }
}

export interface TranslateMessageDependencies {
  getConfig: () => Promise<TranslateUserConfig>
  transcribeAudio: (
    payload: AudioTranscriptionPayload,
    config: TranslateUserConfig,
  ) => Promise<TranscriptionResponse>
  transcribeTweet: (
    tweetId: string,
    config: TranslateUserConfig,
  ) => Promise<TweetTranscriptionResult>
  testAsr?: (config: TranslateUserConfig) => Promise<AsrTestResult>
  translateSubtitles: (
    items: SubtitleItem[],
    config: TranslateUserConfig,
  ) => Promise<SubtitleItem[]>
  translateTweetText: (
    text: string,
    config: TranslateUserConfig,
  ) => Promise<string>
  translateBatchText: (
    texts: string[],
    config: TranslateUserConfig,
  ) => Promise<string[]>
  getTweetTranslation: (cacheKey: string) => Promise<string | null>
  setTweetTranslation: (cacheKey: string, translation: string) => Promise<void>
  clearTweetTranslations: () => Promise<void>
  clearSubtitlesCache?: () => Promise<void>
  segmentSentences: (
    text: string,
    config: TranslateUserConfig,
    maxDisplayWeight: number,
  ) => Promise<string[]>
  getSubtitlesCache: (videoId: string) => Promise<SubtitleCacheRecord | null>
  setSubtitlesCache: (
    videoId: string,
    source: SubtitleItem[],
    translationKey?: string,
    translatedItems?: SubtitleItem[],
    metadata?: SubtitleCacheMetadata,
  ) => Promise<void>
  getArticleDraft?: (articleId: string) => Promise<XArticleDraftRecord | null>
  saveArticleDraft?: (draft: XArticleDraftRecord) => Promise<void>
  deleteArticleDraft?: (articleId: string) => Promise<void>
  /** 生产后台注入：发起外部 AI/ASR 请求前核验 optional_host_permissions */
  requireHostPermission?: (origin: string, kind: 'ai' | 'asr') => Promise<void>
}

export const HANDLED_TRANSLATE_MESSAGE_TYPES = new Set<string>([
  TRANSLATE_MSG.GET_PUBLIC_CONFIG,
  TRANSLATE_MSG.TRANSLATE_SUBTITLES,
  TRANSLATE_MSG.TRANSLATE_TWEET_TEXT,
  TRANSLATE_MSG.TRANSLATE_BATCH_TEXT,
  TRANSLATE_MSG.CLEAR_TWEET_CACHE,
  TRANSLATE_MSG.SEGMENT_SUBTITLES,
  TRANSLATE_MSG.TRANSCRIBE_AUDIO,
  TRANSLATE_MSG.TRANSCRIBE_X_TWEET,
  TRANSLATE_MSG.GET_SUBTITLE_CACHE,
  TRANSLATE_MSG.SET_SUBTITLE_CACHE,
  TRANSLATE_MSG.CLEAR_SUBTITLE_CACHE,
  TRANSLATE_MSG.GET_ARTICLE_DRAFT,
  TRANSLATE_MSG.SAVE_ARTICLE_DRAFT,
  TRANSLATE_MSG.DELETE_ARTICLE_DRAFT,
  TRANSLATE_MSG.TEST_TRANSLATION,
  TRANSLATE_MSG.TEST_ASR,
])

export function isTranslateBackgroundMessage(type: unknown): type is string {
  return typeof type === 'string' && HANDLED_TRANSLATE_MESSAGE_TYPES.has(type)
}

export function createDefaultTranslateDependencies(
  overrides: Partial<TranslateMessageDependencies> = {},
): TranslateMessageDependencies {
  return {
    getConfig: () => TranslateStorageService.getConfig(),
    transcribeAudio: (payload, config) => requestAudioTranscription(payload, config),
    transcribeTweet: (tweetId, config) => requestTweetTranscription(tweetId, config),
    testAsr: (config) => testAsrConnection(config),
    translateSubtitles: (items, config) => requestSubtitleTranslation(items, config),
    translateTweetText: (text, config) => requestTweetTranslation(text, config),
    translateBatchText: (texts, config) => requestBatchTranslation(texts, config),
    getTweetTranslation: (cacheKey) => TranslateStorageService.getTweetTranslation(cacheKey),
    setTweetTranslation: (cacheKey, translation) => TranslateStorageService.setTweetTranslation(cacheKey, translation),
    clearTweetTranslations: () => TranslateStorageService.clearTweetTranslations(),
    clearSubtitlesCache: () => TranslateStorageService.clearSubtitlesCache(),
    segmentSentences: (text, config, maxDisplayWeight) => (
      requestSentenceSegmentation(text, config, maxDisplayWeight)
    ),
    getSubtitlesCache: (videoId) => TranslateStorageService.getSubtitlesCache(videoId),
    setSubtitlesCache: (videoId, source, translationKey, translatedItems, metadata) => (
      TranslateStorageService.setSubtitlesCache(
        videoId,
        source,
        translationKey,
        translatedItems,
        metadata,
      )
    ),
    getArticleDraft: (articleId) => TranslateStorageService.getArticleDraft(articleId),
    saveArticleDraft: (draft) => TranslateStorageService.saveArticleDraft(draft),
    deleteArticleDraft: (articleId) => TranslateStorageService.deleteArticleDraft(articleId),
    ...overrides,
  }
}

const DEFAULT_DEPENDENCIES = createDefaultTranslateDependencies()

async function ensureAiPermission(
  config: TranslateUserConfig,
  deps: TranslateMessageDependencies,
): Promise<void> {
  if (!deps.requireHostPermission) return
  const origin = aiPermissionOrigin(config.apiHost || 'https://api.openai.com/v1')
  await deps.requireHostPermission(origin, 'ai')
}

async function ensureAsrPermission(
  config: TranslateUserConfig,
  deps: TranslateMessageDependencies,
): Promise<void> {
  if (!deps.requireHostPermission) return
  const origin = asrPermissionOrigin(config.asrProvider, config.asrApiHost)
  await deps.requireHostPermission(origin, 'asr')
}

export async function handleTranslateBackgroundMessage(
  message: TranslateBackgroundMessage,
  dependencies: TranslateMessageDependencies = DEFAULT_DEPENDENCIES,
): Promise<TranslateMessageResponse | undefined> {
  if (!isTranslateBackgroundMessage(message.type)) {
    return undefined
  }

  try {
    if (message.type === TRANSLATE_MSG.CLEAR_TWEET_CACHE) {
      await dependencies.clearTweetTranslations()
      return { ok: true }
    }

    if (message.type === TRANSLATE_MSG.CLEAR_SUBTITLE_CACHE) {
      const clearSubtitles = dependencies.clearSubtitlesCache || DEFAULT_DEPENDENCIES.clearSubtitlesCache!
      await clearSubtitles()
      return { ok: true }
    }

    if (message.type === TRANSLATE_MSG.GET_ARTICLE_DRAFT) {
      const articleId = message.payload?.articleId
      if (!articleId) throw new Error('缺少长文 ID')
      const getDraft = dependencies.getArticleDraft || DEFAULT_DEPENDENCIES.getArticleDraft!
      const data = await getDraft(articleId)
      return { ok: true, data }
    }
    if (message.type === TRANSLATE_MSG.SAVE_ARTICLE_DRAFT) {
      const draft = message.payload?.draft
      if (!draft || typeof draft !== 'object' || !draft.articleId) {
        throw new Error('长文草稿数据无效')
      }
      const saveDraft = dependencies.saveArticleDraft || DEFAULT_DEPENDENCIES.saveArticleDraft!
      await saveDraft(draft)
      return { ok: true }
    }
    if (message.type === TRANSLATE_MSG.DELETE_ARTICLE_DRAFT) {
      const articleId = message.payload?.articleId
      if (!articleId) throw new Error('缺少长文 ID')
      const deleteDraft = dependencies.deleteArticleDraft || DEFAULT_DEPENDENCIES.deleteArticleDraft!
      await deleteDraft(articleId)
      return { ok: true }
    }

    if (message.type === TRANSLATE_MSG.GET_SUBTITLE_CACHE) {
      const videoId = message.payload?.videoId
      if (!videoId) throw new Error('缺少视频 ID')
      const data = await dependencies.getSubtitlesCache(videoId)
      return { ok: true, data }
    }
    if (message.type === TRANSLATE_MSG.SET_SUBTITLE_CACHE) {
      const videoId = message.payload?.videoId
      const source = message.payload?.source
      const translationKey = message.payload?.translationKey
      const translatedItems = message.payload?.translatedItems
      const metadata = message.payload?.metadata
      if (!videoId) throw new Error('缺少视频 ID')
      if (!Array.isArray(source)) throw new Error('字幕数据为空')
      if (translatedItems !== undefined && !Array.isArray(translatedItems)) {
        throw new Error('翻译字幕数据无效')
      }
      await dependencies.setSubtitlesCache(
        videoId,
        source,
        translationKey,
        translatedItems,
        metadata,
      )
      return { ok: true }
    }

    const config = await dependencies.getConfig()

    if (message.type === TRANSLATE_MSG.GET_PUBLIC_CONFIG) {
      return { ok: true, data: toPublicTranslateConfig(config) }
    }

    if (message.type === TRANSLATE_MSG.TEST_TRANSLATION) {
      await ensureAiPermission(config, dependencies)
      const translation = await dependencies.translateTweetText('Hello, world.', config)
      return { ok: true, data: { translation, model: config.model } }
    }

    if (message.type === TRANSLATE_MSG.TEST_ASR) {
      const override = message.payload?.asrConfig
      let effectiveConfig = config
      if (override && typeof override === 'object') {
        const effectiveProvider: ASRProvider =
          override.provider === 'openai' || override.provider === 'openrouter'
            ? override.provider
            : 'groq'
        const defaultModel = effectiveProvider === 'openrouter'
          ? OPENROUTER_NEMOTRON_MODEL
          : effectiveProvider === 'openai'
            ? 'whisper-1'
            : 'whisper-large-v3-turbo'
        effectiveConfig = {
          ...config,
          asrProvider: effectiveProvider,
          asrApiKey: String(override.apiKey ?? '').trim(),
          asrApiKeyProvider: effectiveProvider,
          asrApiHost: effectiveProvider === 'openrouter' ? '' : String(override.apiHost ?? '').trim(),
          asrModel: String(override.model ?? '').trim() || defaultModel,
        }
      }
      await ensureAsrPermission(effectiveConfig, dependencies)
      const testAsr = dependencies.testAsr || DEFAULT_DEPENDENCIES.testAsr!
      const result = await testAsr(effectiveConfig)
      return { ok: true, data: result }
    }

    if (message.type === TRANSLATE_MSG.TRANSLATE_SUBTITLES) {
      const items = message.payload?.items
      if (!Array.isArray(items)) throw new Error('字幕数据为空')
      await ensureAiPermission(config, dependencies)
      const data = await dependencies.translateSubtitles(items, config)
      return { ok: true, data }
    }

    if (message.type === TRANSLATE_MSG.TRANSLATE_TWEET_TEXT) {
      const text = message.payload?.text
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('待翻译的推文内容为空')
      }
      const tweetId = message.payload?.tweetId
      const skipCache = Boolean(message.payload?.skipCache)
      const engineKey = translationEngineModelKey(config)
      const cacheKey = generateTweetCacheKey(text, tweetId, engineKey, config.targetLang)

      if (!skipCache) {
        const cached = await dependencies.getTweetTranslation(cacheKey)
        if (cached) {
          return { ok: true, data: { translation: cached, cached: true } }
        }
      }

      await ensureAiPermission(config, dependencies)
      const translation = await dependencies.translateTweetText(text, config)
      if (translation) {
        await dependencies.setTweetTranslation(cacheKey, translation)
      }
      return { ok: true, data: { translation, cached: false } }
    }

    if (message.type === TRANSLATE_MSG.TRANSLATE_BATCH_TEXT) {
      const rawTexts = message.payload?.texts
      if (!Array.isArray(rawTexts) || rawTexts.length === 0) {
        return { ok: true, data: { translations: [] } }
      }
      const skipCache = Boolean(message.payload?.skipCache)
      const payloadTargetLang = message.payload?.targetLang
      const effectiveConfig: TranslateUserConfig = isTranslateLangCode(payloadTargetLang)
        ? { ...config, targetLang: payloadTargetLang }
        : config
      const engineModelKey = translationEngineModelKey(effectiveConfig)

      const results: string[] = new Array(rawTexts.length)
      const entries = await Promise.all(rawTexts.map(async (text, index) => {
        if (!text || !text.trim()) {
          results[index] = text || ''
          return null
        }
        const cacheKey = generateTweetCacheKey(text, undefined, engineModelKey, effectiveConfig.targetLang)
        if (!skipCache) {
          const cached = await dependencies.getTweetTranslation(cacheKey)
          if (cached && isUsableTranslation(text, cached, effectiveConfig.targetLang)) {
            results[index] = cached
            return null
          }
        }
        return { index, text, cacheKey }
      }))
      const missing = entries.filter((entry) => entry !== null)

      if (missing.length > 0) {
        await ensureAiPermission(effectiveConfig, dependencies)
        const translatedList = await dependencies.translateBatchText(
          missing.map((entry) => entry.text),
          effectiveConfig,
        )
        await Promise.all(missing.map(async (entry, index) => {
          const candidate = translatedList[index] || ''
          const usable = isUsableTranslation(entry.text, candidate, effectiveConfig.targetLang)
          if (usable) {
            results[entry.index] = candidate
            await dependencies.setTweetTranslation(entry.cacheKey, candidate)
          } else {
            results[entry.index] = ''
          }
        }))
      }
      return { ok: true, data: { translations: results } }
    }

    if (message.type === TRANSLATE_MSG.SEGMENT_SUBTITLES) {
      const text = message.payload?.text
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('待分句的字幕文本为空')
      }
      const maxDisplayWeight = Number(message.payload?.maxDisplayWeight)
      await ensureAiPermission(config, dependencies)
      const data = await dependencies.segmentSentences(
        text,
        config,
        Number.isFinite(maxDisplayWeight) && maxDisplayWeight > 0
          ? maxDisplayWeight
          : MAX_SENTENCE_DISPLAY_WEIGHT,
      )
      return { ok: true, data }
    }

    if (message.type === TRANSLATE_MSG.TRANSCRIBE_AUDIO) {
      const payload = message.payload
      if (!payload?.audioBase64) throw new Error('录音数据为空')
      await ensureAsrPermission(config, dependencies)
      const data = await dependencies.transcribeAudio({
        audioBase64: payload.audioBase64,
        mimeType: payload.mimeType || 'audio/webm',
      }, config)
      return { ok: true, data }
    }

    const tweetId = message.payload?.tweetId
    if (!tweetId) throw new Error('缺少 X 帖子 ID')
    await ensureAsrPermission(config, dependencies)
    const data = await dependencies.transcribeTweet(tweetId, config)
    return { ok: true, data }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

import {
  KeyAsrApiHost,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrChunkSeconds,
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
  KeyTranslateArticleStudioEnabled,
  KeyTranslateParagraphAuto,
  KeyTranslateParagraphEnabled,
  KeyTranslateTargetLang,
  KeyTranslateNativeLang,
  KeyTranslateTweetAuto,
  KeyTranslateTweetEnabled,
  KeyTranslateTweetMode,
  defaultPreferences,
} from '../../storage-keys'
import { resolveAiService } from '../ai-service'
import { normalizeSettings } from '../settings'

export interface SubtitleItem {
  id: string
  start: number // 秒
  end: number // 秒
  text: string // 原文
  translation?: string // 译文
}

export type SubtitleDisplayMode = 'bilingual' | 'target-only' | 'source-only'
export type ASRProvider = 'groq' | 'openai' | 'openrouter'
export type SubtitlePreparationMode = 'complete' | 'realtime'
export type SubtitleSegmentationMethod = 'semantic-v1' | 'rule-v1'
export type TweetDisplayMode = 'bilingual' | 'target-only'

export const OPENROUTER_NEMOTRON_MODEL =
  'nvidia/nemotron-3.5-asr-streaming-multilingual-0.6b'
export const OPENROUTER_WHISPER_TURBO_MODEL = 'openai/whisper-large-v3-turbo'

export interface OpenRouterASRModelOption {
  value: string
  labelKey: 'asr.modelNemotron' | 'asr.modelWhisperTurbo'
  chunkSeconds: number
  supportsSegments: boolean
  hintKey: 'asr.hintNemotron' | 'asr.hintWhisperTurbo'
}

export const OPENROUTER_ASR_MODELS: readonly OpenRouterASRModelOption[] = [
  {
    value: OPENROUTER_NEMOTRON_MODEL,
    labelKey: 'asr.modelNemotron',
    chunkSeconds: 5,
    supportsSegments: false,
    hintKey: 'asr.hintNemotron',
  },
  {
    value: OPENROUTER_WHISPER_TURBO_MODEL,
    labelKey: 'asr.modelWhisperTurbo',
    chunkSeconds: 12,
    supportsSegments: true,
    hintKey: 'asr.hintWhisperTurbo',
  },
]

export function openRouterASRModel(model: string): OpenRouterASRModelOption {
  return OPENROUTER_ASR_MODELS.find((option) => option.value === model)
    || OPENROUTER_ASR_MODELS[0]
}

export interface TranslateUserConfig {
  /** 翻译/语义分句共用的公共 AI 服务连接（已应用 KeyTranslateModel 覆盖） */
  apiHost: string
  apiKey: string
  model: string
  /** 沉浸式翻译与 X 长文配置 */
  targetLang: string
  nativeLang: string
  tweetTranslateEnabled: boolean
  tweetAutoTranslate: boolean
  tweetDisplayMode: TweetDisplayMode
  pageParagraphTranslateEnabled: boolean
  pageParagraphAutoTranslate: boolean
  articleStudioEnabled: boolean
  /** 视频双语字幕配置 */
  enabled: boolean
  displayMode: SubtitleDisplayMode
  sourceLang: string
  fontSize: number
  autoTranslate: boolean
  bgOpacity: number // 0.2 - 1.0
  subtitlePreparationMode: SubtitlePreparationMode
  /** 语音识别（ASR）配置 */
  asrEnabled: boolean
  asrProvider: ASRProvider
  asrApiKey: string
  asrApiKeyProvider?: ASRProvider | ''
  asrApiHost: string
  asrModel: string
  asrChunkSeconds: number
}

export type PublicTranslateConfig = Omit<TranslateUserConfig, 'apiKey' | 'asrApiKey'> & {
  hasApiKey: boolean
  hasAsrApiKey: boolean
}

export interface SubtitleCacheRecord {
  version: 3
  source: SubtitleItem[]
  translations: Record<string, SubtitleItem[]>
  updatedAt: number
  fullyPrepared?: boolean
  mediaDuration?: number
  segmentation?: SubtitleSegmentationMethod
}

export interface SubtitleCacheMetadata {
  fullyPrepared?: boolean
  mediaDuration?: number
  segmentation?: SubtitleSegmentationMethod
}

export interface XArticleDraftEntry {
  sourceHash: string
  text: string
  aiText?: string
  edited?: boolean
}

export interface XArticleDraftRecord {
  version: 1
  articleId: string
  url: string
  title: string
  translatedTitle: string
  aiTranslatedTitle?: string
  titleEdited?: boolean
  targetLang?: string
  authorName: string
  authorHandle: string
  updatedAt: number
  translations: Record<string, XArticleDraftEntry>
}

export function isLocalAiHost(apiHost?: string): boolean {
  const host = apiHost?.trim() || ''
  if (!host) return false
  try {
    const parsed = new URL(host)
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  } catch {
    return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(host)
  }
}

export function isDeepSeekOfficialHost(apiHost?: string): boolean {
  const host = apiHost?.trim() || ''
  if (!host) return false
  try {
    return new URL(host).hostname.toLowerCase() === 'api.deepseek.com'
  } catch {
    return false
  }
}

export function hasUsableTranslationAuth(
  config: Pick<TranslateUserConfig, 'apiKey' | 'apiHost'>,
): boolean {
  return Boolean(config.apiKey.trim()) || isLocalAiHost(config.apiHost)
}

export function hasMatchingAsrApiKey(
  config: Pick<TranslateUserConfig, 'asrApiKey' | 'asrApiKeyProvider' | 'asrProvider'>,
): boolean {
  return Boolean(config.asrApiKey.trim())
    && (!config.asrApiKeyProvider || config.asrApiKeyProvider === config.asrProvider)
}

export function toPublicTranslateConfig(config: TranslateUserConfig): PublicTranslateConfig {
  const { apiKey: _apiKey, asrApiKey: _asrApiKey, ...publicConfig } = config
  return {
    ...publicConfig,
    hasApiKey: hasUsableTranslationAuth(config),
    hasAsrApiKey: hasMatchingAsrApiKey(config),
  }
}

export function translationEngineModelKey(
  config: Pick<PublicTranslateConfig, 'apiHost' | 'model'>,
): string {
  const model = config.model.trim() || 'gpt-4o-mini'
  let hostTag = 'openai'
  try {
    hostTag = new URL(config.apiHost || 'https://api.openai.com/v1').hostname.toLowerCase()
  } catch {
    // fallback
  }
  return `${hostTag}:${model}`
}

export function translationCacheKey(
  config: Pick<PublicTranslateConfig, 'autoTranslate' | 'apiHost' | 'model' | 'targetLang'>,
): string {
  if (!config.autoTranslate) return 'source-only'
  return `${translationEngineModelKey(config)}:${config.targetLang}`
}

export function canSegmentSentencesWithModel(
  config: Pick<PublicTranslateConfig, 'hasApiKey' | 'model'>,
): boolean {
  return Boolean(config.hasApiKey && config.model.trim())
}

export function resolveEffectiveNativeLang(
  config: Pick<PublicTranslateConfig, 'nativeLang' | 'targetLang'>,
): string {
  return config.nativeLang && config.nativeLang !== 'auto'
    ? config.nativeLang
    : (config.targetLang || 'zh-CN')
}

export const DEFAULT_TRANSLATE_CONFIG: TranslateUserConfig = settingsToTranslateConfig(defaultPreferences)

/** 从 oh-my-x 统一存储对象投影为翻译/字幕运行时配置 */
export function settingsToTranslateConfig(raw: Record<string, unknown> = {}): TranslateUserConfig {
  const normalized = normalizeSettings(raw)
  const ai = resolveAiService(raw, 'translate')
  const asrApiKey = String(normalized[KeyAsrApiKey] ?? '').trim()
  const asrProvider = normalized[KeyAsrProvider] as ASRProvider
  const rawKeyProvider = String(normalized[KeyAsrApiKeyProvider] ?? '').trim()
  const asrApiKeyProvider: ASRProvider | '' =
    rawKeyProvider === 'groq' || rawKeyProvider === 'openai' || rawKeyProvider === 'openrouter'
      ? rawKeyProvider
      : asrApiKey
        ? asrProvider
        : ''

  return {
    apiHost: ai.baseUrl,
    apiKey: ai.apiKey,
    model: ai.model,
    targetLang: normalized[KeyTranslateTargetLang],
    nativeLang: normalized[KeyTranslateNativeLang],
    tweetTranslateEnabled: normalized[KeyTranslateTweetEnabled] !== 'off',
    tweetAutoTranslate: normalized[KeyTranslateTweetAuto] === 'on',
    tweetDisplayMode: normalized[KeyTranslateTweetMode],
    pageParagraphTranslateEnabled: normalized[KeyTranslateParagraphEnabled] === 'on',
    pageParagraphAutoTranslate: normalized[KeyTranslateParagraphAuto] === 'on',
    articleStudioEnabled: normalized[KeyTranslateArticleStudioEnabled] !== 'off',
    enabled: normalized[KeySubtitleEnabled] !== 'off',
    displayMode: normalized[KeySubtitleDisplayMode],
    sourceLang: normalized[KeySubtitleSourceLang],
    fontSize: normalized[KeySubtitleFontSize],
    autoTranslate: normalized[KeySubtitleAutoTranslate] !== 'off',
    bgOpacity: Number((normalized[KeySubtitleBgOpacity] / 100).toFixed(2)),
    subtitlePreparationMode: normalized[KeySubtitlePreparationMode],
    asrEnabled: normalized[KeyAsrEnabled] !== 'off',
    asrProvider,
    asrApiKey,
    asrApiKeyProvider,
    asrApiHost: String(normalized[KeyAsrApiHost] ?? '').trim(),
    asrModel: String(normalized[KeyAsrModel] ?? '').trim() || (
      asrProvider === 'openrouter'
        ? OPENROUTER_NEMOTRON_MODEL
        : asrProvider === 'openai'
          ? 'whisper-1'
          : 'whisper-large-v3-turbo'
    ),
    asrChunkSeconds: normalized[KeyAsrChunkSeconds],
  }
}

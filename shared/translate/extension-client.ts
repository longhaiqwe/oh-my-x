import type {
  ASRProvider,
  PublicTranslateConfig,
  SubtitleCacheMetadata,
  SubtitleCacheRecord,
  SubtitleItem,
  XArticleDraftRecord,
} from './types'
import type { AsrTestResult } from './transcription-api'
import {
  defaultTranslateSendMessage,
  TRANSLATE_MSG,
  type TranslateMessageResponse,
  type TranslateMessageSender,
} from './messages'

function requireSuccessfulResponse(
  response: TranslateMessageResponse | undefined,
  fallbackMessage: string,
): TranslateMessageResponse {
  if (!response?.ok) {
    throw new Error(response?.error || fallbackMessage)
  }
  return response
}

export class TranslateExtensionClient {
  static async getPublicConfig(
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<PublicTranslateConfig> {
    const response = requireSuccessfulResponse(
      await sendMessage({ type: TRANSLATE_MSG.GET_PUBLIC_CONFIG }),
      '无法读取翻译设置',
    )
    return response.data as PublicTranslateConfig
  }

  static async getSubtitlesCache(
    videoId: string,
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<SubtitleCacheRecord | null> {
    const response = requireSuccessfulResponse(
      await sendMessage({
        type: TRANSLATE_MSG.GET_SUBTITLE_CACHE,
        payload: { videoId },
      }),
      '无法读取字幕缓存',
    )
    return response.data
      && typeof response.data === 'object'
      && (response.data as SubtitleCacheRecord).version === 3
      ? response.data as SubtitleCacheRecord
      : null
  }

  static async setSubtitlesCache(
    videoId: string,
    source: SubtitleItem[],
    translationKey?: string,
    translatedItems?: SubtitleItem[],
    metadata?: SubtitleCacheMetadata,
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<void> {
    requireSuccessfulResponse(
      await sendMessage({
        type: TRANSLATE_MSG.SET_SUBTITLE_CACHE,
        payload: {
          videoId,
          source,
          translationKey,
          translatedItems,
          metadata,
        },
      }),
      '无法保存字幕缓存',
    )
  }

  static async clearSubtitlesCache(
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<void> {
    requireSuccessfulResponse(
      await sendMessage({ type: TRANSLATE_MSG.CLEAR_SUBTITLE_CACHE }),
      '清空字幕缓存失败',
    )
  }

  static async translateTweetText(
    text: string,
    tweetId?: string,
    skipCache: boolean = false,
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<{ translation: string; cached: boolean }> {
    const response = requireSuccessfulResponse(
      await sendMessage({
        type: TRANSLATE_MSG.TRANSLATE_TWEET_TEXT,
        payload: { text, tweetId, skipCache },
      }),
      '推文翻译失败',
    )
    const data = response.data as { translation?: string; cached?: boolean } | undefined
    return {
      translation: data?.translation || '',
      cached: Boolean(data?.cached),
    }
  }

  static async translateBatchText(
    texts: string[],
    skipCache: boolean = false,
    optionsOrSender:
      | { targetLang?: string; sendMessage?: TranslateMessageSender }
      | TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<{ translations: string[] }> {
    const sendMessage = typeof optionsOrSender === 'function'
      ? optionsOrSender
      : (optionsOrSender?.sendMessage ?? defaultTranslateSendMessage)
    const targetLang = typeof optionsOrSender === 'function'
      ? undefined
      : optionsOrSender?.targetLang
    const response = requireSuccessfulResponse(
      await sendMessage({
        type: TRANSLATE_MSG.TRANSLATE_BATCH_TEXT,
        payload: {
          texts,
          skipCache,
          ...(targetLang ? { targetLang } : {}),
        },
      }),
      '批量翻译失败',
    )
    const data = response.data as { translations?: string[] } | undefined
    return {
      translations: Array.isArray(data?.translations) ? data.translations : [],
    }
  }

  static async clearTweetTranslationCache(
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<void> {
    requireSuccessfulResponse(
      await sendMessage({ type: TRANSLATE_MSG.CLEAR_TWEET_CACHE }),
      '清空推文缓存失败',
    )
  }

  static async testTranslationConnection(
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<{ translation: string; model: string }> {
    const response = requireSuccessfulResponse(
      await sendMessage({ type: TRANSLATE_MSG.TEST_TRANSLATION }),
      '翻译连接测试失败',
    )
    const data = response.data as { translation?: string; model?: string } | undefined
    return {
      translation: data?.translation || '',
      model: data?.model || '',
    }
  }

  static async testAsrConnection(
    asrConfig?: {
      provider: ASRProvider
      apiKey: string
      apiHost: string
      model: string
    },
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<AsrTestResult> {
    const response = requireSuccessfulResponse(
      await sendMessage({
        type: TRANSLATE_MSG.TEST_ASR,
        ...(asrConfig ? { payload: { asrConfig } } : {}),
      }),
      '语音识别连接测试失败',
    )
    const data = response.data as Partial<AsrTestResult> | undefined
    return {
      provider: data?.provider || asrConfig?.provider || 'groq',
      model: data?.model || asrConfig?.model || '',
      durationMs: typeof data?.durationMs === 'number' ? data.durationMs : 0,
    }
  }

  static async getArticleDraft(
    articleId: string,
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<XArticleDraftRecord | null> {
    const response = requireSuccessfulResponse(
      await sendMessage({
        type: TRANSLATE_MSG.GET_ARTICLE_DRAFT,
        payload: { articleId },
      }),
      '无法读取长文草稿',
    )
    return response.data
      && typeof response.data === 'object'
      && (response.data as XArticleDraftRecord).version === 1
      ? response.data as XArticleDraftRecord
      : null
  }

  static async saveArticleDraft(
    draft: XArticleDraftRecord,
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<void> {
    requireSuccessfulResponse(
      await sendMessage({
        type: TRANSLATE_MSG.SAVE_ARTICLE_DRAFT,
        payload: { draft },
      }),
      '无法保存长文草稿',
    )
  }

  static async deleteArticleDraft(
    articleId: string,
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<void> {
    requireSuccessfulResponse(
      await sendMessage({
        type: TRANSLATE_MSG.DELETE_ARTICLE_DRAFT,
        payload: { articleId },
      }),
      '无法删除长文草稿',
    )
  }
}

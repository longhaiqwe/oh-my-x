import type { PublicTranslateConfig, SubtitleItem } from './types'
import {
  defaultTranslateSendMessage,
  TRANSLATE_MSG,
  type TranslateMessageSender,
} from './messages'

export type TranslationMessageSender = TranslateMessageSender

const MAX_TRANSLATION_ATTEMPTS = 3
const MAX_TRANSLATION_BATCH_SIZE = 20
const MAX_CONCURRENT_TRANSLATION_BATCHES = 3

function comparableText(text: string): string {
  return text
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

export function hasUsableSubtitleTranslation(
  item: SubtitleItem,
  targetLang: string,
): boolean {
  const translation = item.translation?.trim()
  if (!translation) return false
  if (targetLang.toLocaleLowerCase().startsWith('en')) return true

  const latinWords = item.text.match(/[\p{Script=Latin}\p{N}]+/gu) || []
  if (latinWords.length < 2) return true
  return comparableText(item.text) !== comparableText(translation)
}

export class TranslationService {
  static lastErrorMessage = ''

  private static async translateBatch(
    items: SubtitleItem[],
    config: PublicTranslateConfig,
    sendMessage: TranslationMessageSender,
  ): Promise<SubtitleItem[]> {
    const resolved = items.map((item) => ({ ...item }))
    let pendingIndices = items
      .map((_, index) => index)
      .filter((index) => !hasUsableSubtitleTranslation(items[index], config.targetLang))
    let lastError: unknown

    for (
      let attempt = 0;
      attempt < MAX_TRANSLATION_ATTEMPTS && pendingIndices.length > 0;
      attempt += 1
    ) {
      try {
        const pendingItems = pendingIndices.map((index) => items[index])
        const response = await sendMessage({
          type: TRANSLATE_MSG.TRANSLATE_SUBTITLES,
          payload: { items: pendingItems },
        })
        if (!response?.ok || !Array.isArray(response.data)) {
          throw new Error(response?.error || '翻译服务没有返回结果')
        }

        const translated = response.data as SubtitleItem[]
        const stillPending: number[] = []
        pendingIndices.forEach((originalIndex, responseIndex) => {
          const candidate = translated[responseIndex]
          if (candidate && hasUsableSubtitleTranslation(candidate, config.targetLang)) {
            resolved[originalIndex] = {
              ...items[originalIndex],
              translation: candidate.translation?.trim(),
            }
          } else {
            stillPending.push(originalIndex)
          }
        })
        pendingIndices = stillPending
        if (pendingIndices.length > 0) {
          lastError = new Error('翻译结果中仍包含未翻译的原文')
        }
      } catch (error) {
        lastError = error
      }
    }

    if (pendingIndices.length > 0) {
      const msg = lastError instanceof Error ? lastError.message : String(lastError || '')
      if (msg) this.lastErrorMessage = msg
      console.warn('[oh-my-x] Subtitle translation request failed:', lastError)
    }
    return resolved
  }

  static async translateSubtitles(
    items: SubtitleItem[],
    config: PublicTranslateConfig,
    sendMessage: TranslationMessageSender = defaultTranslateSendMessage,
  ): Promise<SubtitleItem[]> {
    this.lastErrorMessage = ''
    if (!items.length || !config.autoTranslate) return items
    if (!config.hasApiKey) return items

    const batchCount = Math.ceil(items.length / MAX_TRANSLATION_BATCH_SIZE)
    const translated: SubtitleItem[][] = new Array(batchCount)
    let nextBatch = 0
    const worker = async () => {
      while (nextBatch < batchCount) {
        const index = nextBatch++
        const offset = index * MAX_TRANSLATION_BATCH_SIZE
        const batch = items.slice(offset, offset + MAX_TRANSLATION_BATCH_SIZE)
        translated[index] = await this.translateBatch(batch, config, sendMessage)
      }
    }
    await Promise.all(Array.from(
      { length: Math.min(MAX_CONCURRENT_TRANSLATION_BATCHES, batchCount) },
      () => worker(),
    ))
    return translated.flat()
  }
}

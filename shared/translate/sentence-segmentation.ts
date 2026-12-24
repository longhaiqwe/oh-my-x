import {
  canSegmentSentencesWithModel,
  type PublicTranslateConfig,
  type SubtitleItem,
  type SubtitleSegmentationMethod,
} from './types'
import {
  defaultTranslateSendMessage,
  TRANSLATE_MSG,
  type TranslateMessageSender,
} from './messages'
import {
  alignSentenceLines,
  buildTimedTranscript,
  MAX_SENTENCE_DISPLAY_WEIGHT,
  MIN_SENTENCE_DISPLAY_WEIGHT,
  segmentSubtitleItemsIntoSentences,
} from './transcription'

export type SegmentationMessageSender = TranslateMessageSender

export interface SubtitleSegmentationResult {
  items: SubtitleItem[]
  method: SubtitleSegmentationMethod
}

/** 判断视频是否为竖版（高宽比大于 1.1） */
export function isPortraitVideo(videoWidth: number, videoHeight?: number): boolean {
  return Boolean(
    videoWidth > 0
    && videoHeight !== undefined
    && videoHeight > 0
    && videoHeight > videoWidth * 1.1,
  )
}

export function subtitleDisplayWeightLimit(
  videoWidth: number,
  fontSize: number,
  videoHeight?: number,
): number {
  const portrait = isPortraitVideo(videoWidth, videoHeight)
  const widthRatio = videoWidth <= 420 ? 0.94 : videoWidth > 960 ? 0.86 : 0.9
  const chromePx = videoWidth <= 420 ? 28 : 40
  const usableWidth = Math.max(100, videoWidth * widthRatio - chromePx)
  const effectiveFontSize = Math.max(11, fontSize)
  const raw = Math.floor((usableWidth / (0.58 * effectiveFontSize)) / 4) * 4
  const maxWeight = portrait
    ? (videoWidth <= 420 ? 28 : 40)
    : MAX_SENTENCE_DISPLAY_WEIGHT
  return Math.min(
    maxWeight,
    Math.max(MIN_SENTENCE_DISPLAY_WEIGHT, Number.isFinite(raw) ? raw : 0),
  )
}

export async function segmentSubtitlesForDisplayWithResult(
  items: SubtitleItem[],
  config: PublicTranslateConfig,
  maxDisplayWeight = MAX_SENTENCE_DISPLAY_WEIGHT,
  sendMessage: SegmentationMessageSender = defaultTranslateSendMessage,
): Promise<SubtitleSegmentationResult> {
  const ruleBased = () => segmentSubtitleItemsIntoSentences(
    items,
    false,
    maxDisplayWeight,
  )
  const ruleResult = (): SubtitleSegmentationResult => ({
    items: ruleBased(),
    method: 'rule-v1',
  })
  if (items.length === 0) return { items: [], method: 'rule-v1' }
  if (!canSegmentSentencesWithModel(config)) return ruleResult()

  const transcript = buildTimedTranscript(items)
  if (!transcript.text.trim()) return ruleResult()

  try {
    const response = await sendMessage({
      type: TRANSLATE_MSG.SEGMENT_SUBTITLES,
      payload: { text: transcript.text, maxDisplayWeight },
    })
    if (!response?.ok || !Array.isArray(response.data)) return ruleResult()

    const lines = (response.data as unknown[])
      .filter((line): line is string => typeof line === 'string')
    if (lines.length === 0) return ruleResult()

    const aligned = alignSentenceLines(transcript, lines, maxDisplayWeight)
    return aligned
      ? { items: aligned, method: 'semantic-v1' }
      : ruleResult()
  } catch (error) {
    console.warn('[oh-my-x] Model sentence split failed:', error)
    return ruleResult()
  }
}

export async function segmentSubtitlesForDisplay(
  items: SubtitleItem[],
  config: PublicTranslateConfig,
  maxDisplayWeight = MAX_SENTENCE_DISPLAY_WEIGHT,
  sendMessage?: SegmentationMessageSender,
): Promise<SubtitleItem[]> {
  return (await segmentSubtitlesForDisplayWithResult(
    items,
    config,
    maxDisplayWeight,
    sendMessage,
  )).items
}

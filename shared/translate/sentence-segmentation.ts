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

const SUBTITLE_BOX_CHROME_PX = 48
const SUBTITLE_BOX_WIDTH_RATIO = 0.9

export function subtitleDisplayWeightLimit(
  videoWidth: number,
  fontSize: number,
): number {
  const usableWidth = videoWidth * SUBTITLE_BOX_WIDTH_RATIO - SUBTITLE_BOX_CHROME_PX
  const effectiveFontSize = Math.max(8, fontSize)
  const weight = Math.floor((2 * usableWidth) / effectiveFontSize / 4) * 4
  return Math.min(
    MAX_SENTENCE_DISPLAY_WEIGHT,
    Math.max(MIN_SENTENCE_DISPLAY_WEIGHT, Number.isFinite(weight) ? weight : 0),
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

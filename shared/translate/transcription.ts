import type { SubtitleItem } from './types'

interface WhisperSegment {
  id?: number
  start?: number
  end?: number
  text?: string
}

export interface TranscriptionResponse {
  text?: string
  duration?: number
  language?: string
  segments?: WhisperSegment[]
}

export interface TranscriptionWindow {
  videoId: string
  videoStart: number
  videoEnd: number
  audioDuration: number
}

interface TimedCharacter {
  start: number
  end: number
}

interface TextRange {
  start: number
  end: number
}

interface SentenceTextRange extends TextRange {
  sentenceIndex: number
}

interface GraphemeRange extends TextRange {
  segment: string
}

interface LexicalToken extends TextRange {
  value: string
}

export interface TimedTranscript {
  text: string
  timings: TimedCharacter[]
  ordered: SubtitleItem[]
}

interface DisplayRange extends SentenceTextRange {
  display?: string
}

interface AlignedLineRange extends TextRange {
  cursor: number
  skipped: number
}

export const MAX_SENTENCE_DISPLAY_WEIGHT = 96
export const MIN_SENTENCE_DISPLAY_WEIGHT = 20

/** 判断字幕文本是否包含有效文字或数字（过滤纯标点噪音如 ".." / "……"） */
export function hasMeaningfulSubtitleText(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text)
}
const MAX_ALIGNMENT_DROP_RATIO = 0.15
const MAX_ALIGNMENT_TOKEN_SKIP = 3
const MAX_SENTENCE_SPLIT_DEPTH = 8
const CJK_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const EMOJI_GRAPHEME = /\p{Extended_Pictographic}/u
const CLAUSE_BREAK = /[,，;；:：、—–-]/u
const ENGLISH_ABBREVIATION = /(?:\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|u\.s|u\.k)|\b[A-Z])\.$/iu
const SENTENCE_TERMINAL = /[.!?。！？…](?:[”’"')\]}）]+)?$/u

function roundTime(value: number): number {
  return Number(value.toFixed(3))
}

function subtitleId(videoId: string, start: number, end: number): string {
  return `${videoId}_asr_${Math.round(start * 1_000)}_${Math.round(end * 1_000)}`
}

function graphemeRanges(text: string): GraphemeRange[] {
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    return Array.from(segmenter.segment(text), (segment) => ({
      segment: segment.segment,
      start: segment.index,
      end: segment.index + segment.segment.length,
    }))
  }

  const ranges: GraphemeRange[] = []
  let offset = 0
  for (const segment of Array.from(text)) {
    ranges.push({ segment, start: offset, end: offset + segment.length })
    offset += segment.length
  }
  return ranges
}

function displayWeight(text: string): number {
  return graphemeRanges(text).reduce((weight, grapheme) => (
    Array.from(grapheme.segment).reduce((graphemeWeight, character) => {
      if (/\s/u.test(character)) return graphemeWeight + 0.5
      return graphemeWeight + (CJK_CHARACTER.test(character) ? 2 : 1)
    }, weight)
  ), 0)
}

function shouldInsertSpace(previous: string, next: string): boolean {
  const previousCharacter = graphemeRanges(previous).at(-1)?.segment || ''
  const nextCharacter = graphemeRanges(next)[0]?.segment || ''
  if (!previousCharacter || !nextCharacter) return false
  if (/\s/u.test(previousCharacter) || /\s/u.test(nextCharacter)) return false
  if (CJK_CHARACTER.test(previousCharacter) || CJK_CHARACTER.test(nextCharacter)) return false
  if (EMOJI_GRAPHEME.test(previousCharacter) && EMOJI_GRAPHEME.test(nextCharacter)) return false
  return !/[,.;:!?，。；：！？、\])}”’]/u.test(nextCharacter)
}

function trimRange(text: string, range: TextRange): TextRange | null {
  let start = range.start
  let end = range.end
  while (start < end && /\s/u.test(text[start])) start += 1
  while (end > start && /\s/u.test(text[end - 1])) end -= 1
  return end > start ? { start, end } : null
}

function lexicalTokens(text: string): LexicalToken[] {
  const tokens: LexicalToken[] = []
  const pattern = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}]+/gu
  for (const match of text.matchAll(pattern)) {
    tokens.push({
      value: match[0].toLocaleLowerCase(),
      start: match.index || 0,
      end: (match.index || 0) + match[0].length,
    })
  }
  return tokens
}

function trimRepeatedTextOverlap(
  previousText: string,
  nextText: string,
): { text: string; removedRatio: number } {
  const previousTokens = lexicalTokens(previousText)
  const nextTokens = lexicalTokens(nextText)
  const maximumOverlap = Math.min(previousTokens.length, nextTokens.length)

  for (let length = maximumOverlap; length >= 2; length -= 1) {
    const previousStart = previousTokens.length - length
    const matches = nextTokens.slice(0, length).every((token, index) => (
      token.value === previousTokens[previousStart + index].value
    ))
    if (!matches) continue

    const remainingStart = nextTokens[length]?.start
      ?? nextTokens[length - 1]?.end
      ?? nextText.length
    return {
      text: nextText.slice(remainingStart).trimStart(),
      removedRatio: remainingStart / Math.max(1, nextText.length),
    }
  }

  return { text: nextText, removedRatio: 0 }
}

function sentenceRanges(text: string): TextRange[] {
  if (!text.trim()) return []
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' })
    const boundaryCandidates = new Set(
      Array.from(segmenter.segment(text), (segment) => (
        segment.index + segment.segment.length
      )),
    )
    const explicitBoundary = /[!?。！？…]+(?:[”’"')\]}）]+)?|\.(?:[”’"')\]}）]+)?(?=\s|$)/gu
    for (const match of text.matchAll(explicitBoundary)) {
      boundaryCandidates.add((match.index || 0) + match[0].length)
    }

    const ranges: TextRange[] = []
    let start = 0
    for (const candidate of [...boundaryCandidates].sort((a, b) => a - b)) {
      let end = candidate
      while (end > start && /\s/u.test(text[end - 1])) end -= 1
      if (end <= start || end >= text.length) continue
      if (ENGLISH_ABBREVIATION.test(text.slice(start, end).trim())) continue
      ranges.push({ start, end })
      start = end
    }
    if (start < text.length) ranges.push({ start, end: text.length })
    return ranges
  }

  const ranges: TextRange[] = []
  const boundary = /[.!?。！？…]+(?:[”’"')\]}）]+)?/gu
  let start = 0
  for (const match of text.matchAll(boundary)) {
    const end = (match.index || 0) + match[0].length
    ranges.push({ start, end })
    start = end
  }
  if (start < text.length) ranges.push({ start, end: text.length })
  return ranges
}

function splitLongRange(
  text: string,
  range: TextRange,
  maxDisplayWeight: number,
  depth = 0,
): TextRange[] {
  const sentence = text.slice(range.start, range.end)
  const totalWeight = displayWeight(sentence)
  if (totalWeight <= maxDisplayWeight || depth >= MAX_SENTENCE_SPLIT_DEPTH) {
    return [range]
  }

  const graphemes = graphemeRanges(sentence)
  const candidates = (pattern: RegExp): number[] => graphemes
    .filter((grapheme) => pattern.test(grapheme.segment))
    .map((grapheme) => grapheme.end)
  const minimumSideWeight = totalWeight * 0.25
  const chooseClosestToMiddle = (positions: number[]): number | null => {
    const valid = positions.filter((position) => {
      const left = displayWeight(sentence.slice(0, position))
      const right = totalWeight - left
      return left >= minimumSideWeight && right >= minimumSideWeight
    })
    if (valid.length === 0) return null
    return valid.reduce((best, position) => (
      Math.abs(displayWeight(sentence.slice(0, position)) - totalWeight / 2)
        < Math.abs(displayWeight(sentence.slice(0, best)) - totalWeight / 2)
        ? position
        : best
    ))
  }

  let split = chooseClosestToMiddle(candidates(CLAUSE_BREAK))
  split ??= chooseClosestToMiddle(candidates(/\s/u))
  if (split === null) {
    split = graphemes.reduce((best, grapheme) => (
      Math.abs(displayWeight(sentence.slice(0, grapheme.end)) - totalWeight / 2)
        < Math.abs(displayWeight(sentence.slice(0, best)) - totalWeight / 2)
        ? grapheme.end
        : best
    ), graphemes[0]?.end || 1)
  }

  const first = trimRange(text, { start: range.start, end: range.start + split })
  const second = trimRange(text, { start: range.start + split, end: range.end })
  if (!first || !second) return [range]
  return [
    ...splitLongRange(text, first, maxDisplayWeight, depth + 1),
    ...splitLongRange(text, second, maxDisplayWeight, depth + 1),
  ]
}

function sentenceDisplayRanges(
  text: string,
  maxDisplayWeight: number,
): DisplayRange[] {
  return sentenceRanges(text)
    .map((range) => trimRange(text, range))
    .filter((range): range is TextRange => range !== null)
    .flatMap((range, sentenceIndex) => (
      splitLongRange(text, range, maxDisplayWeight)
        .map((part) => ({ ...part, sentenceIndex }))
    ))
}

function buildSegmentedItems(
  transcript: TimedTranscript,
  ranges: DisplayRange[],
): SubtitleItem[] {
  const { text, timings } = transcript
  const segmented = ranges.map((range, index) => {
    const start = roundTime(timings[range.start].start)
    const rawEnd = roundTime(timings[range.end - 1].end)
    const end = rawEnd > start ? rawEnd : roundTime(start + 0.05)
    return {
      sentenceIndex: range.sentenceIndex,
      item: {
        id: `sentence_${Math.round(start * 1_000)}_${Math.round(end * 1_000)}_${index}`,
        start,
        end,
        text: range.display ?? text.slice(range.start, range.end),
      } satisfies SubtitleItem,
    }
  })

  for (let index = 0; index < segmented.length - 1; index += 1) {
    const current = segmented[index].item
    const next = segmented[index + 1].item
    if (segmented[index].sentenceIndex !== segmented[index + 1].sentenceIndex) {
      continue
    }
    if (current.end < next.start) {
      const boundary = roundTime((current.end + next.start) / 2)
      current.end = boundary
      next.start = boundary
    }
  }

  return segmented.map(({ item }) => item)
}

function alignLineTokens(
  transcriptTokens: LexicalToken[],
  lineTokens: LexicalToken[],
  cursor: number,
): AlignedLineRange | null {
  let index = cursor
  let skipped = 0
  let firstMatch = -1
  let lastMatch = -1

  for (const token of lineTokens) {
    const limit = Math.min(
      transcriptTokens.length,
      index + MAX_ALIGNMENT_TOKEN_SKIP + 1,
    )
    let found = -1
    for (let probe = index; probe < limit; probe += 1) {
      if (transcriptTokens[probe].value === token.value) {
        found = probe
        break
      }
    }
    if (found < 0) return null

    skipped += found - index
    if (firstMatch < 0) firstMatch = found
    lastMatch = found
    index = found + 1
  }

  if (firstMatch < 0) return null
  return {
    start: transcriptTokens[firstMatch].start,
    end: transcriptTokens[lastMatch].end,
    cursor: index,
    skipped,
  }
}

export function alignSentenceLines(
  transcript: TimedTranscript,
  lines: string[],
  maxDisplayWeight = MAX_SENTENCE_DISPLAY_WEIGHT,
): SubtitleItem[] | null {
  const transcriptTokens = lexicalTokens(transcript.text)
  if (transcriptTokens.length === 0) return null

  const ranges: DisplayRange[] = []
  let cursor = 0
  let dropped = 0

  for (const line of lines) {
    const lineTokens = lexicalTokens(line)
    if (lineTokens.length === 0) continue

    const aligned = alignLineTokens(transcriptTokens, lineTokens, cursor)
    if (!aligned) return null
    dropped += aligned.skipped
    cursor = aligned.cursor

    const matched = trimRange(transcript.text, aligned)
    if (!matched) continue

    const display = line.trim().replace(/\s+/gu, ' ')
    if (displayWeight(display) <= maxDisplayWeight) {
      ranges.push({ ...matched, sentenceIndex: ranges.length, display })
      continue
    }
    const sentenceIndex = ranges.length
    for (const part of splitLongRange(transcript.text, matched, maxDisplayWeight)) {
      ranges.push({ ...part, sentenceIndex })
    }
  }

  dropped += transcriptTokens.length - cursor
  if (ranges.length === 0) return null
  if (dropped > transcriptTokens.length * MAX_ALIGNMENT_DROP_RATIO) return null
  return buildSegmentedItems(transcript, ranges)
}

export function buildTimedTranscript(
  items: SubtitleItem[],
  deduplicateOverlaps = false,
): TimedTranscript {
  const ordered = items
    .filter((item) => item.text.trim() && item.end > item.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  let text = ''
  const timings: TimedCharacter[] = []
  for (const item of ordered) {
    let normalized = item.text.trim().replace(/\s+/gu, ' ')
    if (!normalized) continue
    let effectiveStart = item.start
    const previousEnd = timings.at(-1)?.end
    if (
      deduplicateOverlaps
      && text
      && previousEnd !== undefined
      && item.start < previousEnd
    ) {
      const overlap = trimRepeatedTextOverlap(text, normalized)
      normalized = overlap.text
      effectiveStart = item.start + (item.end - item.start) * overlap.removedRatio
    }
    if (!normalized) continue
    if (text && shouldInsertSpace(text, normalized)) {
      text += ' '
      timings.push({
        start: timings.at(-1)?.end ?? item.start,
        end: effectiveStart,
      })
    }
    const duration = item.end - effectiveStart
    const graphemes = graphemeRanges(normalized)
    graphemes.forEach((grapheme, index) => {
      text += grapheme.segment
      const timing = {
        start: effectiveStart + duration * (index / graphemes.length),
        end: effectiveStart + duration * ((index + 1) / graphemes.length),
      }
      for (let unit = 0; unit < grapheme.segment.length; unit += 1) {
        timings.push(timing)
      }
    })
  }

  return { text, timings, ordered }
}

export function segmentSubtitleItemsIntoSentences(
  items: SubtitleItem[],
  deduplicateOverlaps = false,
  maxDisplayWeight = MAX_SENTENCE_DISPLAY_WEIGHT,
): SubtitleItem[] {
  const transcript = buildTimedTranscript(items, deduplicateOverlaps)
  const { ordered, text } = transcript
  if (ordered.length === 0) return []

  const result = buildSegmentedItems(
    transcript,
    sentenceDisplayRanges(text, maxDisplayWeight),
  )

  const unchanged = result.length === ordered.length
    && result.every((item, index) => (
      item.start === ordered[index].start
      && item.end === ordered[index].end
      && item.text === ordered[index].text.trim().replace(/\s+/gu, ' ')
    ))
  return unchanged ? ordered.map((item) => ({ ...item })) : result
}

export class SubtitleSentenceAssembler {
  private pending: SubtitleItem[] = []

  constructor(
    private readonly maxDisplayWeight = MAX_SENTENCE_DISPLAY_WEIGHT,
  ) {}

  reset(): void {
    this.pending = []
  }

  push(
    items: SubtitleItem[],
    flushTrailing = false,
    deduplicateOverlaps = false,
  ): SubtitleItem[] {
    const segmented = segmentSubtitleItemsIntoSentences([
      ...this.pending,
      ...items,
    ], deduplicateOverlaps, this.maxDisplayWeight)
    if (flushTrailing) {
      this.pending = []
      return segmented
    }

    let lastCompleteSentence = -1
    segmented.forEach((item, index) => {
      const text = item.text.trim()
      if (SENTENCE_TERMINAL.test(text) && !ENGLISH_ABBREVIATION.test(text)) {
        lastCompleteSentence = index
      }
    })
    this.pending = segmented.slice(lastCompleteSentence + 1)
    return segmented.slice(0, lastCompleteSentence + 1)
  }
}

export function normalizeTranscriptionResponse(
  response: TranscriptionResponse,
  window: TranscriptionWindow,
): SubtitleItem[] {
  const videoSpan = Math.max(0, window.videoEnd - window.videoStart)
  if (videoSpan <= 0) return []

  const audioDuration = Math.max(
    0.01,
    window.audioDuration,
    response.duration || 0,
  )
  const timeScale = videoSpan / audioDuration

  const segments = (response.segments || [])
    .map((segment) => {
      const text = segment.text?.trim() || ''
      const relativeStart = Number(segment.start)
      const relativeEnd = Number(segment.end)
      if (
        !text
        || !hasMeaningfulSubtitleText(text)
        || !Number.isFinite(relativeStart)
        || !Number.isFinite(relativeEnd)
        || relativeEnd <= relativeStart
      ) {
        return null
      }

      const start = roundTime(Math.max(
        window.videoStart,
        window.videoStart + relativeStart * timeScale,
      ))
      const end = roundTime(Math.min(
        window.videoEnd,
        window.videoStart + relativeEnd * timeScale,
      ))
      if (end <= start) return null

      return {
        id: subtitleId(window.videoId, start, end),
        start,
        end,
        text,
      } satisfies SubtitleItem
    })
    .filter((item): item is SubtitleItem => item !== null)

  if (segments.length > 0) return segments

  const text = response.text?.trim() || ''
  if (!text || !hasMeaningfulSubtitleText(text)) return []

  const start = roundTime(window.videoStart)
  const end = roundTime(window.videoEnd)
  return [{
    id: subtitleId(window.videoId, start, end),
    start,
    end,
    text,
  }]
}

function comparableText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}

export function mergeSubtitleItems(
  current: SubtitleItem[],
  incoming: SubtitleItem[],
): SubtitleItem[] {
  const ordered = [...current, ...incoming]
    .filter((item) => item.text.trim() && item.end > item.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  const merged: SubtitleItem[] = []
  for (const item of ordered) {
    const candidate = {
      ...item,
      text: item.text.trim().replace(/\s+/g, ' '),
    }
    const previous = merged[merged.length - 1]
    const isSameBoundaryCaption = previous
      && comparableText(previous.text) === comparableText(candidate.text)
      && candidate.start <= previous.end + 0.75

    if (isSameBoundaryCaption) {
      previous.end = Math.max(previous.end, candidate.end)
      previous.translation ||= candidate.translation
      continue
    }

    if (previous && candidate.start < previous.end) {
      const overlap = trimRepeatedTextOverlap(previous.text, candidate.text)
      if (overlap.removedRatio > 0) {
        candidate.start = roundTime(
          candidate.start
          + (candidate.end - candidate.start) * overlap.removedRatio,
        )
        candidate.text = overlap.text.trim().replace(/\s+/g, ' ')
        delete candidate.translation
      }
    }
    if (candidate.text && candidate.end > candidate.start) merged.push(candidate)
  }

  return merged
}

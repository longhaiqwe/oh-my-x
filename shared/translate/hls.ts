import { hasMeaningfulSubtitleText } from './transcription'
import type { SubtitleItem } from './types'

/**
 * 解析 HLS 清单：找到独立音频轨、字幕轨或最低码率流，按累计时长把分片分组。
 */

export interface HlsAudioRendition {
  url: string
  groupId: string
  language?: string
  name?: string
  isDefault: boolean
}

export interface HlsSubtitleRendition {
  url: string
  groupId: string
  language?: string
  name?: string
  isDefault: boolean
  isAutoSelect: boolean
}

export interface HlsSegment {
  url: string
  durationSeconds: number
}

export interface HlsMediaPlaylist {
  initSegmentUrl: string | null
  segments: HlsSegment[]
  totalSeconds: number
}

export interface HlsSegmentGroup {
  initSegmentUrl: string | null
  segments: HlsSegment[]
  startSeconds: number
  endSeconds: number
}

function resolveUrl(reference: string, baseUrl: string): string {
  try {
    const resolved = new URL(reference, baseUrl)
    // 同源签名参数继承，避免子清单与分片 403 且不向跨源泄露签名
    if (!resolved.search) {
      const base = new URL(baseUrl)
      if (base.search && base.origin === resolved.origin) {
        resolved.search = base.search
      }
    }
    return resolved.toString()
  } catch {
    return reference
  }
}

export function parseAttributeList(input: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  let key = ''
  let value = ''
  let inKey = true
  let inQuotes = false

  const commit = () => {
    const trimmedKey = key.trim().toUpperCase()
    if (trimmedKey) attributes[trimmedKey] = value.trim().replace(/^"|"$/gu, '')
    key = ''
    value = ''
    inKey = true
  }

  for (const character of input) {
    if (inKey) {
      if (character === '=') {
        inKey = false
        continue
      }
      key += character
      continue
    }
    if (character === '"') {
      inQuotes = !inQuotes
      value += character
      continue
    }
    if (character === ',' && !inQuotes) {
      commit()
      continue
    }
    value += character
  }
  commit()
  return attributes
}

export function isMasterPlaylist(text: string): boolean {
  return /^#EXT-X-STREAM-INF:/mu.test(text)
    || /^#EXT-X-MEDIA:/mu.test(text)
}

export function parseAudioRenditions(
  text: string,
  baseUrl: string,
): HlsAudioRendition[] {
  const renditions: HlsAudioRendition[] = []

  for (const line of text.split(/\r?\n/u)) {
    if (!line.startsWith('#EXT-X-MEDIA:')) continue
    const attributes = parseAttributeList(line.slice('#EXT-X-MEDIA:'.length))
    if (attributes.TYPE !== 'AUDIO' || !attributes.URI) continue
    renditions.push({
      url: resolveUrl(attributes.URI, baseUrl),
      groupId: attributes['GROUP-ID'] || '',
      ...(attributes.LANGUAGE ? { language: attributes.LANGUAGE } : {}),
      ...(attributes.NAME ? { name: attributes.NAME } : {}),
      isDefault: attributes.DEFAULT === 'YES',
    })
  }
  return renditions
}

export function selectAudioRendition(
  renditions: HlsAudioRendition[],
  sourceLang: string,
): HlsAudioRendition | null {
  if (renditions.length === 0) return null
  const preferred = sourceLang && sourceLang !== 'auto'
    ? sourceLang.toLowerCase()
    : ''

  const score = (rendition: HlsAudioRendition): number => {
    const language = (rendition.language || '').toLowerCase()
    return (preferred && (language === preferred || language.startsWith(`${preferred}-`)) ? 4 : 0)
      + (rendition.isDefault ? 2 : 0)
  }

  return [...renditions].sort((left, right) => score(right) - score(left))[0]
}

export function parseSubtitleRenditions(
  text: string,
  baseUrl: string,
): HlsSubtitleRendition[] {
  const renditions: HlsSubtitleRendition[] = []

  for (const line of text.split(/\r?\n/u)) {
    if (!line.startsWith('#EXT-X-MEDIA:')) continue
    const attributes = parseAttributeList(line.slice('#EXT-X-MEDIA:'.length))
    if (attributes.TYPE !== 'SUBTITLES' || !attributes.URI) continue
    renditions.push({
      url: resolveUrl(attributes.URI, baseUrl),
      groupId: attributes['GROUP-ID'] || '',
      ...(attributes.LANGUAGE ? { language: attributes.LANGUAGE } : {}),
      ...(attributes.NAME ? { name: attributes.NAME } : {}),
      isDefault: attributes.DEFAULT === 'YES',
      isAutoSelect: attributes.AUTOSELECT === 'YES',
    })
  }
  return renditions
}

export function selectSubtitleRendition(
  renditions: HlsSubtitleRendition[],
  sourceLang: string,
): HlsSubtitleRendition | null {
  if (renditions.length === 0) return null
  const preferred = sourceLang && sourceLang !== 'auto'
    ? sourceLang.toLowerCase()
    : ''

  const score = (rendition: HlsSubtitleRendition): number => {
    const language = (rendition.language || '').toLowerCase()
    return (preferred && (language === preferred || language.startsWith(`${preferred}-`)) ? 4 : 0)
      + (rendition.isDefault ? 2 : 0)
      + (rendition.isAutoSelect ? 1 : 0)
  }

  return [...renditions].sort((left, right) => score(right) - score(left))[0]
}

function parseVttTimestamp(raw: string): number | null {
  const match = raw.trim().match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{1,3})$/u)
  if (!match) return null
  const hours = match[1] ? Number(match[1]) : 0
  const minutes = Number(match[2])
  const seconds = Number(match[3])
  const millis = Number(match[4].padEnd(3, '0'))
  return Number((hours * 3600 + minutes * 60 + seconds + millis / 1000).toFixed(3))
}

function decodeVttEntities(text: string): string {
  return text
    .replace(/&nbsp;/giu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, '\'')
}

function expandWordTimedCue(
  rawCueText: string,
  cueStart: number,
  cueEnd: number,
): Array<{ start: number; end: number; text: string }> | null {
  const match = rawCueText.match(/^\s*<X-word-ms\b([^>]*)>([\s\S]*?)<\/X-word-ms>\s*$/iu)
  if (!match) return null

  const attrs = match[1]
  const innerText = match[2]
  const msMatch = attrs.match(/\bms=(?:"([^"]+)"|'([^']+)'|([\d,]+))/iu)
  const rangesMatch = attrs.match(/\bcharacter_ranges=(?:"([^"]+)"|'([^']+)'|([\d,-]+))/iu)
  const rawMs = msMatch?.[1] || msMatch?.[2] || msMatch?.[3]
  const rawRanges = rangesMatch?.[1] || rangesMatch?.[2] || rangesMatch?.[3]
  if (!rawMs || !rawRanges) return null

  const durations = rawMs.split(',').map((part) => Number(part))
  const ranges = rawRanges.split(',').map((part) => {
    const pair = part.split('-')
    if (pair.length !== 2) return null
    const a = Number(pair[0])
    const b = Number(pair[1])
    return Number.isInteger(a) && Number.isInteger(b) ? ([a, b] as const) : null
  })

  if (durations.length < 2 || durations.length !== ranges.length) return null
  if (durations.some((value) => !Number.isFinite(value) || value <= 0)) return null

  let prevEnd = -1
  for (const range of ranges) {
    if (!range) return null
    const [a, b] = range
    if (a < 0 || b < a || b >= innerText.length || a <= prevEnd) return null
    prevEnd = b
  }

  const cueSpan = cueEnd - cueStart
  const totalSeconds = durations.reduce((sum, value) => sum + value, 0) / 1000
  const scale = totalSeconds > cueSpan && totalSeconds > 0 ? cueSpan / totalSeconds : 1

  const expanded: Array<{ start: number; end: number; text: string }> = []
  let cursor = cueStart
  for (let index = 0; index < durations.length; index += 1) {
    const duration = (durations[index] / 1000) * scale
    const wordStart = Number(cursor.toFixed(3))
    const wordEnd = Number(Math.min(cueEnd, cursor + duration).toFixed(3))
    cursor += duration
    if (wordEnd <= wordStart) continue

    const [a, b] = ranges[index]!
    const wordText = decodeVttEntities(innerText.slice(a, b + 1))
      .replace(/\s+/gu, ' ')
      .trim()
    if (!hasMeaningfulSubtitleText(wordText)) continue
    expanded.push({ start: wordStart, end: wordEnd, text: wordText })
  }

  if (expanded.length === 0) return null
  const last = expanded[expanded.length - 1]
  last.end = Number(Math.min(cueEnd, last.end + 0.35).toFixed(3))
  return expanded
}

export function parseWebVtt(vttText: string, videoId: string): SubtitleItem[] {
  const normalized = vttText.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
  const blocks = normalized.split(/\n{2,}/u)
  const rawItems: Array<{ start: number; end: number; text: string }> = []

  for (const rawBlock of blocks) {
    const lines = rawBlock.split('\n').map((line) => line.trim()).filter(Boolean)
    if (lines.length === 0) continue
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)\b/iu.test(lines[0])) continue

    const timingIndex = lines.findIndex((line) => line.includes('-->'))
    if (timingIndex === -1) continue
    const timingMatch = lines[timingIndex].match(
      /^((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{1,3})/u,
    )
    if (!timingMatch) continue

    const start = parseVttTimestamp(timingMatch[1])
    const end = parseVttTimestamp(timingMatch[2])
    if (start === null || end === null || end <= start) continue

    const rawCueText = lines.slice(timingIndex + 1).join(' ')
    const wordItems = expandWordTimedCue(rawCueText, start, end)
    if (wordItems) {
      rawItems.push(...wordItems)
      continue
    }

    const text = decodeVttEntities(
      rawCueText
        .replace(/<[^>]+>/gu, '')
        .replace(/\s+/gu, ' ')
        .trim(),
    ).trim()
    if (!hasMeaningfulSubtitleText(text)) continue

    rawItems.push({ start, end, text })
  }

  rawItems.sort((left, right) => left.start - right.start || left.end - right.end)

  const items: SubtitleItem[] = []
  for (const raw of rawItems) {
    let { start, end } = raw
    const prev = items.at(-1)
    if (prev && prev.start === start && prev.end === end && prev.text === raw.text) continue
    if (prev && start < prev.end) {
      if (start > prev.start) {
        prev.end = start
      } else {
        start = prev.end
      }
      if (end <= start) continue
    }

    items.push({
      id: `${videoId}_vtt_${items.length}`,
      start,
      end,
      text: raw.text,
    })
  }

  return items
}

export function selectLowestBitrateVariant(
  text: string,
  baseUrl: string,
): string | null {
  const lines = text.split(/\r?\n/u)
  let best: { bandwidth: number; url: string } | null = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue
    const attributes = parseAttributeList(line.slice('#EXT-X-STREAM-INF:'.length))
    const uri = lines.slice(index + 1).find((candidate) => (
      candidate.trim() && !candidate.startsWith('#')
    ))
    if (!uri) continue
    const bandwidth = Number(attributes.BANDWIDTH) || Number.MAX_SAFE_INTEGER
    if (!best || bandwidth < best.bandwidth) {
      best = { bandwidth, url: resolveUrl(uri.trim(), baseUrl) }
    }
  }
  return best?.url || null
}

export function parseMediaPlaylist(
  text: string,
  baseUrl: string,
): HlsMediaPlaylist {
  const lines = text.split(/\r?\n/u)
  const segments: HlsSegment[] = []
  let initSegmentUrl: string | null = null
  let pendingDuration = 0

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    if (line.startsWith('#EXT-X-MAP:')) {
      const attributes = parseAttributeList(line.slice('#EXT-X-MAP:'.length))
      if (attributes.URI) initSegmentUrl = resolveUrl(attributes.URI, baseUrl)
      continue
    }
    if (line.startsWith('#EXTINF:')) {
      pendingDuration = Number.parseFloat(line.slice('#EXTINF:'.length)) || 0
      continue
    }
    if (line.startsWith('#')) continue

    segments.push({
      url: resolveUrl(line, baseUrl),
      durationSeconds: pendingDuration,
    })
    pendingDuration = 0
  }

  return {
    initSegmentUrl,
    segments,
    totalSeconds: segments.reduce(
      (total, segment) => total + segment.durationSeconds,
      0,
    ),
  }
}

export function groupSegmentsByDuration(
  playlist: HlsMediaPlaylist,
  maxGroupSeconds: number,
): HlsSegmentGroup[] {
  const limit = Math.max(30, maxGroupSeconds)
  const groups: HlsSegmentGroup[] = []
  let current: HlsSegment[] = []
  let currentSeconds = 0
  let elapsed = 0

  const flush = () => {
    if (current.length === 0) return
    groups.push({
      initSegmentUrl: playlist.initSegmentUrl,
      segments: current,
      startSeconds: Number((elapsed - currentSeconds).toFixed(3)),
      endSeconds: Number(elapsed.toFixed(3)),
    })
    current = []
    currentSeconds = 0
  }

  for (const segment of playlist.segments) {
    if (current.length > 0 && currentSeconds + segment.durationSeconds > limit) {
      flush()
    }
    current.push(segment)
    currentSeconds += segment.durationSeconds
    elapsed += segment.durationSeconds
  }
  flush()

  return groups
}

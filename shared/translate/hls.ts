/**
 * 解析 HLS 清单：找到独立音频轨或最低码率流，按累计时长把分片分组。
 */

export interface HlsAudioRendition {
  url: string
  groupId: string
  language?: string
  name?: string
  isDefault: boolean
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

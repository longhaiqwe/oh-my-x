import {
  OPENROUTER_NEMOTRON_MODEL,
  type PublicTranslateConfig,
  type SubtitleItem,
} from './types'
import {
  extractAudioClip,
  splitAudioBlob,
  type AudioClip,
} from './audio-extract'
import {
  groupSegmentsByDuration,
  isMasterPlaylist,
  parseAudioRenditions,
  parseMediaPlaylist,
  parseSubtitleRenditions,
  parseWebVtt,
  selectAudioRendition,
  selectLowestBitrateVariant,
  selectSubtitleRendition,
} from './hls'
import {
  findDirectMediaUrl,
  isSubtitleHlsUrl,
  isVideoOnlyHlsUrl,
  probeMediaManifest,
} from './media-probe'
import { mergeSubtitleItems } from './transcription'
import { isExtensionContextInvalidated } from '../extension-context'

const CLIP_SECONDS = 60
const STREAMING_CLIP_SECONDS = 30
const MAX_DIRECT_FILE_BYTES = 300 * 1024 * 1024

function clipSecondsFor(config: PublicTranslateConfig): number {
  return config.asrProvider === 'openrouter'
    && config.asrModel === OPENROUTER_NEMOTRON_MODEL
    ? STREAMING_CLIP_SECONDS
    : CLIP_SECONDS
}

export type OfflineSubtitleOrigin = 'direct-file' | 'hls-subtitles' | 'hls-audio'

export interface OfflineSubtitleResult {
  origin: OfflineSubtitleOrigin
  items: SubtitleItem[]
}

export interface OfflineSubtitleContext {
  video: HTMLVideoElement
  videoId: string
  pageUrl: string
  pageHtml: string
  config: PublicTranslateConfig
  transcribe: (clip: AudioClip) => Promise<SubtitleItem[]>
  onProgress: (percent: number, message: string) => void
  onPartialSubtitles?: (items: SubtitleItem[]) => void | Promise<void>
  fetcher?: typeof fetch
}

async function transcribeClips(
  clips: AudioClip[],
  context: OfflineSubtitleContext,
  baseProgress: number,
): Promise<SubtitleItem[]> {
  let collected: SubtitleItem[] = []

  for (let index = 0; index < clips.length; index += 1) {
    const percent = baseProgress
      + Math.round(((index + 1) / clips.length) * (95 - baseProgress))
    context.onProgress(
      percent,
      `正在识别第 ${index + 1}/${clips.length} 段音频`,
    )
    const items = await context.transcribe(clips[index])
    if (items.length === 0) continue
    collected = mergeSubtitleItems(collected, items)
    await context.onPartialSubtitles?.(items)
  }
  return collected
}

async function prepareFromDirectFile(
  context: OfflineSubtitleContext,
  fetcher: typeof fetch,
): Promise<SubtitleItem[] | null> {
  const mediaUrl = findDirectMediaUrl(context.video, context.pageUrl)
  if (!mediaUrl) return null

  context.onProgress(15, '正在下载媒体文件')
  const response = await fetcher(mediaUrl, { credentials: 'include' })
  if (!response.ok) return null

  const declaredSize = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredSize) && declaredSize > MAX_DIRECT_FILE_BYTES) {
    return null
  }

  const blob = await response.blob()
  if (blob.size === 0) return null

  context.onProgress(35, '正在切分音频')
  const clips = await splitAudioBlob(
    blob,
    clipSecondsFor(context.config),
    context.video.duration,
  )
  return transcribeClips(clips, context, 35)
}

async function fetchSubtitlesFromMaster(
  masterText: string,
  masterUrl: string,
  videoId: string,
  sourceLang: string,
  fetcher: typeof fetch,
): Promise<SubtitleItem[]> {
  const rendition = selectSubtitleRendition(
    parseSubtitleRenditions(masterText, masterUrl),
    sourceLang,
  )
  if (!rendition) return []

  const response = await fetcher(rendition.url, { credentials: 'omit' })
  if (!response.ok) return []
  const playlistText = await response.text()
  if (/^\s*(?:\uFEFF)?WEBVTT\b/u.test(playlistText)) {
    return parseWebVtt(playlistText, videoId)
  }

  const playlist = parseMediaPlaylist(playlistText, rendition.url)
  if (playlist.segments.length === 0) return []

  let collected: SubtitleItem[] = []
  for (const segment of playlist.segments) {
    const vttResponse = await fetcher(segment.url, { credentials: 'omit' })
    if (!vttResponse.ok) continue
    const vttText = await vttResponse.text()
    const items = parseWebVtt(vttText, videoId)
    if (items.length > 0) {
      collected = mergeSubtitleItems(collected, items)
    }
  }
  return collected
}

export async function extractHlsSubtitles(
  context: Pick<OfflineSubtitleContext, 'video' | 'videoId' | 'pageUrl' | 'pageHtml' | 'config' | 'fetcher'>,
): Promise<SubtitleItem[]> {
  const fetcher = context.fetcher || fetch
  const manifest = await probeMediaManifest({
    video: context.video,
    pageUrl: context.pageUrl,
    pageHtml: context.pageHtml,
    fetcher,
  })
  if (!manifest) return []

  const masterResponse = await fetcher(manifest.url, { credentials: 'omit' })
  if (!masterResponse.ok) return []
  const masterText = await masterResponse.text()
  if (!isMasterPlaylist(masterText)) return []

  return fetchSubtitlesFromMaster(
    masterText,
    manifest.url,
    context.videoId,
    context.config.sourceLang,
    fetcher,
  )
}

async function prepareFromHls(
  context: OfflineSubtitleContext,
  fetcher: typeof fetch,
): Promise<OfflineSubtitleResult | null> {
  const manifest = await probeMediaManifest({
    video: context.video,
    pageUrl: context.pageUrl,
    pageHtml: context.pageHtml,
    fetcher,
  })
  if (!manifest) return null

  context.onProgress(12, '正在解析媒体清单')
  const masterResponse = await fetcher(manifest.url, { credentials: 'omit' })
  if (!masterResponse.ok) return null
  const masterText = await masterResponse.text()

  let mediaPlaylistUrl = manifest.url
  let mediaPlaylistText = masterText

  if (isMasterPlaylist(masterText)) {
    const subtitleItems = await fetchSubtitlesFromMaster(
      masterText,
      manifest.url,
      context.videoId,
      context.config.sourceLang,
      fetcher,
    )
    if (subtitleItems.length > 0) {
      return { origin: 'hls-subtitles', items: subtitleItems }
    }

    const rendition = selectAudioRendition(
      parseAudioRenditions(masterText, manifest.url),
      context.config.sourceLang,
    )
    const targetUrl = rendition?.url
      || selectLowestBitrateVariant(masterText, manifest.url)
    if (!targetUrl || isVideoOnlyHlsUrl(targetUrl) || isSubtitleHlsUrl(targetUrl)) {
      return null
    }

    const mediaResponse = await fetcher(targetUrl, { credentials: 'omit' })
    if (!mediaResponse.ok) return null
    mediaPlaylistUrl = targetUrl
    mediaPlaylistText = await mediaResponse.text()
  } else if (isVideoOnlyHlsUrl(mediaPlaylistUrl) || isSubtitleHlsUrl(mediaPlaylistUrl)) {
    return null
  }

  const playlist = parseMediaPlaylist(mediaPlaylistText, mediaPlaylistUrl)
  if (playlist.segments.length === 0) return null

  const groups = groupSegmentsByDuration(
    playlist,
    clipSecondsFor(context.config),
  )
  let collected: SubtitleItem[] = []

  for (let index = 0; index < groups.length; index += 1) {
    const percent = 15 + Math.round(((index + 1) / groups.length) * 80)
    context.onProgress(
      percent,
      `正在识别第 ${index + 1}/${groups.length} 段音频`,
    )
    const clip = await extractAudioClip(groups[index], fetcher)
    const items = await context.transcribe(clip)
    if (items.length === 0) continue
    collected = mergeSubtitleItems(collected, items)
    await context.onPartialSubtitles?.(items)
  }

  return collected.length > 0 ? { origin: 'hls-audio', items: collected } : null
}

/** 依次尝试不依赖播放的字幕来源：直接媒体文件 → HLS 原生字幕/音频轨；均失败时返回 null 回退到边播边录 */
export async function prepareSubtitlesWithoutPlayback(
  context: OfflineSubtitleContext,
): Promise<OfflineSubtitleResult | null> {
  const fetcher = context.fetcher || fetch

  try {
    const items = await prepareFromDirectFile(context, fetcher)
    if (items && items.length > 0) {
      return { origin: 'direct-file', items }
    }
  } catch (error) {
    if (isExtensionContextInvalidated(error)) throw error
    console.warn('[oh-my-x] Direct media file unusable:', error)
  }

  try {
    const result = await prepareFromHls(context, fetcher)
    if (result && result.items.length > 0) {
      return result
    }
  } catch (error) {
    if (isExtensionContextInvalidated(error)) throw error
    console.warn('[oh-my-x] HLS subtitle/audio extraction failed:', error)
  }

  return null
}

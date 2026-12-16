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
  selectAudioRendition,
  selectLowestBitrateVariant,
} from './hls'
import {
  findDirectMediaUrl,
  probeMediaManifest,
} from './media-probe'
import { mergeSubtitleItems } from './transcription'
import { isExtensionContextInvalidated } from '../extension-context'

const CLIP_SECONDS = 240
const STREAMING_CLIP_SECONDS = 30
const MAX_DIRECT_FILE_BYTES = 300 * 1024 * 1024

function clipSecondsFor(config: PublicTranslateConfig): number {
  return config.asrProvider === 'openrouter'
    && config.asrModel === OPENROUTER_NEMOTRON_MODEL
    ? STREAMING_CLIP_SECONDS
    : CLIP_SECONDS
}

export type OfflineSubtitleOrigin = 'direct-file' | 'hls-audio'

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

async function prepareFromHls(
  context: OfflineSubtitleContext,
  fetcher: typeof fetch,
): Promise<SubtitleItem[] | null> {
  const manifest = await probeMediaManifest({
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
    const rendition = selectAudioRendition(
      parseAudioRenditions(masterText, manifest.url),
      context.config.sourceLang,
    )
    const targetUrl = rendition?.url
      || selectLowestBitrateVariant(masterText, manifest.url)
    if (!targetUrl) return null

    const mediaResponse = await fetcher(targetUrl, { credentials: 'omit' })
    if (!mediaResponse.ok) return null
    mediaPlaylistUrl = targetUrl
    mediaPlaylistText = await mediaResponse.text()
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

  return collected.length > 0 ? collected : null
}

/** 依次尝试不依赖播放的字幕来源：直接媒体文件 → HLS 音频轨；均失败时返回 null 回退到边播边录 */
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
    const items = await prepareFromHls(context, fetcher)
    if (items && items.length > 0) {
      return { origin: 'hls-audio', items }
    }
  } catch (error) {
    if (isExtensionContextInvalidated(error)) throw error
    console.warn('[oh-my-x] HLS audio extraction failed:', error)
  }

  return null
}

/**
 * 探测 X 视频背后的真实媒体地址：页面数据中的直链/m3u8 与 PerformanceObserver 网络资源记录互为补充。
 */

export type MediaManifestKind = 'hls'

export interface MediaManifestSource {
  url: string
  kind: MediaManifestKind
  origin: 'site-adapter' | 'network'
}

const URL_CHARACTER = '(?:[^"\'\\\\\\s]|\\\\u[0-9a-fA-F]{4})'
const HLS_URL_PATTERN = new RegExp(
  `https?://${URL_CHARACTER}+?\\.m3u8(?:\\?${URL_CHARACTER}*)?`,
  'giu',
)
const MEDIA_FILE_PATTERN = /\.(?:mp4|m4a|mp3|wav|webm|ogg|flac|aac)(?:$|\?)/iu
const VIDEO_MEDIA_ID_PATTERN = /(?:amplify_video|ext_tw_video)(?:_thumb)?\/(\d+)\//iu

export function isVideoOnlyHlsUrl(url: string): boolean {
  return /\/pl\/avc1\//i.test(url)
}

export function isSubtitleHlsUrl(url: string): boolean {
  return /\/pl\/s\d+\//i.test(url)
}

function isUsableHlsManifestUrl(url: string): boolean {
  return !isVideoOnlyHlsUrl(url) && !isSubtitleHlsUrl(url)
}

export function extractVideoMediaId(video?: HTMLVideoElement | null): string | null {
  if (!video) return null

  const sources: Array<string | null | undefined> = [
    video.getAttribute('data-xf-hls-url'),
    video.poster,
    video.getAttribute('poster'),
  ]

  const container = video.closest('[role="group"], [role="article"], article')
    || video.parentElement?.parentElement
  if (container) {
    container.querySelectorAll<HTMLImageElement>('img[src]').forEach((img) => {
      sources.push(img.getAttribute('src') || img.src)
    })
  }

  for (const source of sources) {
    if (!source) continue
    const match = source.match(VIDEO_MEDIA_ID_PATTERN)
    if (match?.[1]) return match[1]
  }
  return null
}

function safeUrl(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

function rankManifestUrl(url: string): number {
  if (!isUsableHlsManifestUrl(url)) return 99
  const lower = url.toLowerCase()
  if (/(?:master|manifest)\.m3u8/u.test(lower)) return 0
  if (/\/pl\//u.test(lower) && !/\/pl\/mp4a\//u.test(lower)) return 1
  if (/playlist\.m3u8/u.test(lower)) return 2
  if (/\/pl\/mp4a\//u.test(lower)) return 3
  return 4
}

export function findHlsUrlsInText(text: string): string[] {
  const matches = text.match(HLS_URL_PATTERN) || []
  return Array.from(new Set(matches.map((url) => url.replace(/\\u0026/gu, '&'))))
}

function pickBestManifestUrl(urls: string[]): string | null {
  const manifests = urls.filter((url) => url.split(/[?#]/u)[0].endsWith('.m3u8'))
  if (manifests.length === 0) return null
  const usable = manifests.filter(isUsableHlsManifestUrl)
  const pool = usable.length > 0 ? usable : manifests
  return [...pool].sort((left, right) => (
    rankManifestUrl(left) - rankManifestUrl(right)
  ))[0]
}

export function findManifestUrlInText(text: string): string | null {
  return pickBestManifestUrl(findHlsUrlsInText(text))
}

export function findManifestUrlInResourceUrls(urls: string[]): string | null {
  return pickBestManifestUrl(urls)
}

/** 直接挂在 video 元素上的普通媒体文件（非 blob:） */
export function findDirectMediaUrl(
  video: HTMLVideoElement,
  pageUrl: string,
): string | null {
  const source = video.currentSrc || video.src || ''
  if (!source || /^(?:blob|data|mediastream):/iu.test(source)) return null
  let resolved = safeUrl(source)
  if (!resolved) {
    try {
      resolved = new URL(source, pageUrl)
    } catch {
      return null
    }
  }
  if (!/^https?:$/u.test(resolved.protocol)) return null
  if (resolved.pathname.endsWith('.m3u8') || resolved.pathname.endsWith('.mpd')) {
    return null
  }
  return MEDIA_FILE_PATTERN.test(resolved.pathname) ? resolved.toString() : null
}

const observedManifestUrls: string[] = []
let observerStarted = false

function recordManifestUrl(url: string): void {
  if (!url.split(/[?#]/u)[0].endsWith('.m3u8')) return
  if (observedManifestUrls.includes(url)) return
  observedManifestUrls.push(url)
  if (observedManifestUrls.length > 50) observedManifestUrls.shift()
}

/** 用 PerformanceObserver 记录页面请求过的 m3u8，无需额外 webRequest 权限 */
export function startManifestObserver(): void {
  if (observerStarted) return
  observerStarted = true
  if (typeof performance === 'undefined') return

  try {
    performance.getEntriesByType?.('resource')
      ?.forEach((entry) => recordManifestUrl(entry.name))
  } catch {
    // ignore
  }

  if (typeof PerformanceObserver !== 'function') return
  try {
    new PerformanceObserver((list) => {
      list.getEntries().forEach((entry) => recordManifestUrl(entry.name))
    }).observe({ type: 'resource', buffered: true })
  } catch {
    // ignore
  }
}

export function observedManifests(): string[] {
  return [...observedManifestUrls]
}

export function resetObservedManifestsForTest(): void {
  observedManifestUrls.length = 0
  observerStarted = false
}

export interface ManifestProbeContext {
  video?: HTMLVideoElement
  pageUrl: string
  pageHtml: string
  fetcher?: typeof fetch
}

export async function probeMediaManifest(
  context: ManifestProbeContext,
): Promise<MediaManifestSource | null> {
  const directHls = context.video?.getAttribute('data-xf-hls-url')
  if (directHls) {
    const parsed = safeUrl(directHls)
    if (
      parsed
      && /^https?:$/u.test(parsed.protocol)
      && parsed.pathname.endsWith('.m3u8')
      && isUsableHlsManifestUrl(directHls)
    ) {
      return { url: directHls, kind: 'hls', origin: 'site-adapter' }
    }
  }

  const mediaId = extractVideoMediaId(context.video)
  if (mediaId) {
    const idSegment = `/${mediaId}/`
    const htmlMatches = findHlsUrlsInText(context.pageHtml)
      .filter((url) => url.includes(idSegment) && isUsableHlsManifestUrl(url))
    const networkMatches = observedManifests()
      .filter((url) => url.includes(idSegment) && isUsableHlsManifestUrl(url))

    const candidates: MediaManifestSource[] = [
      ...htmlMatches.map((url) => ({ url, kind: 'hls' as const, origin: 'site-adapter' as const })),
      ...networkMatches.map((url) => ({ url, kind: 'hls' as const, origin: 'network' as const })),
    ]
    if (candidates.length === 0) return null
    return candidates.sort((left, right) => (
      rankManifestUrl(left.url) - rankManifestUrl(right.url)
    ))[0]
  }

  const fromHtml = findManifestUrlInText(context.pageHtml)
  if (fromHtml) return { url: fromHtml, kind: 'hls', origin: 'site-adapter' }

  const fromNetwork = findManifestUrlInResourceUrls(observedManifests())
  if (fromNetwork) return { url: fromNetwork, kind: 'hls', origin: 'network' }

  return null
}

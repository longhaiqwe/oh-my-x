/** X 视频稳定性标识与编辑器排除判断 */

const ROUTE_QUERY_KEYS = new Set([
  'chapter',
  'course',
  'item',
  'lesson',
  'lecture',
  'module',
  'unit',
  'video',
  'week',
])
const ROUTE_HASH_KEYWORD = /(?:^|[/=_-])(?:chapter|course|lesson|lecture|module|unit|video|week)(?:[/=_-]|$)/i

function safeUrl(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

function stableHash(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function stableSourcePath(video: HTMLVideoElement, pageUrl: URL): string {
  const source = video.currentSrc || video.src || ''
  if (!source || /^(?:blob|data):/i.test(source)) return ''
  try {
    const parsed = new URL(source, pageUrl)
    return `${parsed.hostname}${parsed.pathname}`
  } catch {
    return source.split(/[?#]/u)[0]
  }
}

function safeRouteIdentity(pageUrl: URL): string {
  const routeParams = Array.from(pageUrl.searchParams.entries())
    .filter(([key]) => ROUTE_QUERY_KEYS.has(key.toLowerCase()))
    .sort(([leftKey, leftValue], [rightKey, rightValue]) => (
      leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue)
    ))
    .map(([key, value]) => `${key.toLowerCase()}=${value}`)
    .join('&')
  const rawHash = pageUrl.hash.slice(1)
  const routeHash = rawHash.length <= 200
    && /^[A-Za-z0-9/_=-]+$/u.test(rawHash)
    && ROUTE_HASH_KEYWORD.test(rawHash)
    ? rawHash
    : ''
  return `${routeParams}|${routeHash}`
}

function domPosition(element: Element): string {
  const parts: string[] = []
  let current: Element | null = element
  while (current && parts.length < 8) {
    const parentElement: Element | null = current.parentElement
    if (parentElement) {
      const position = Array.from(parentElement.children).indexOf(current)
      parts.unshift(`${current.localName}:${position}`)
      current = parentElement
      continue
    }
    const root = current.getRootNode()
    if (root instanceof ShadowRoot) {
      parts.unshift('#shadow')
      current = root.host
      continue
    }
    parts.unshift(current.localName)
    break
  }
  return parts.join('/')
}

export function createStableVideoId(
  video: HTMLVideoElement,
  pageUrl: string,
): string {
  const parsed = safeUrl(pageUrl)
  const pageIdentity = parsed
    ? `${parsed.hostname.toLowerCase()}${parsed.pathname}|${safeRouteIdentity(parsed)}`
    : pageUrl.split(/[?#]/u)[0]
  const playerIdentity = [
    video.id,
    video.getAttribute('aria-label') || '',
    stableSourcePath(video, parsed || new URL('https://invalid.local/')),
    domPosition(video),
  ].join('|')
  return `site_${stableHash(`${pageIdentity}|${playerIdentity}`)}`
}

/** 排除发帖框、回复弹窗和可编辑区域内的视频预览 */
export function isVideoInComposeOrEditable(video: HTMLVideoElement): boolean {
  if (!video || typeof video.closest !== 'function') return false

  if (video.closest(
    '[contenteditable="true"], [role="textbox"], [data-testid="attachments"], [data-testid*="composer"], [data-testid*="Composer"], [data-testid="tweetTextarea_0_label"]',
  )) {
    return true
  }

  const dialog = video.closest('[role="dialog"]')
  if (dialog) {
    const hasComposer = Boolean(dialog.querySelector(
      '[data-testid*="tweetTextarea"], [data-testid="attachments"], [data-testid="tweetButton"], [data-testid="tweetButtonInline"], [data-testid="removeMedia"], [contenteditable="true"], textarea',
    ))
    if (hasComposer) return true
  }

  const form = video.closest('form')
  if (form) {
    const hasComposer = Boolean(form.querySelector(
      '[contenteditable="true"], textarea, input[type="file"], [data-testid="attachments"]',
    ))
    if (hasComposer) return true
  }

  const parent = video.parentElement
  if (parent && parent.querySelector(
    '[data-testid="removeMedia"], [aria-label*="Remove media"], [aria-label*="删除媒体"]',
  )) {
    return true
  }

  return false
}

export function isVideoEligibleForSubtitles(video: HTMLVideoElement): boolean {
  return !isVideoInComposeOrEditable(video)
}

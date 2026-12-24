import { resolveActionButton } from '../../shared/x-dom'
import { getLocale, t } from '../../shared/i18n'
import { extractBookmarkFromAriaLabel } from '../../shared/bookmark-interceptor'
import { formatViewCount } from '../../shared/view-interceptor'
import { parseNumberWithSuffix } from '../../shared/viral-radar-parser'
import { extractCountFromElement, extractViewsFromGroupLabel } from '../options/stat-ratio'
import addStyles, { removeStyles } from '../utilities/addStyles'
import { ACCENT, accentAlpha } from '../utilities/colors'
import { getCachedTweetViews } from './view-counter'

export const ARTICLE_TOP_STATS_CLASS = 'xf-article-top-stats'
const ARTICLE_TOP_STATS_ATTR = 'data-xf-article-top-stats'
const STYLE_ID = 'article-top-stats'

const TOP_STATS_STYLES = `
.${ARTICLE_TOP_STATS_CLASS} {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  box-sizing: border-box;
  margin: 16px 0 0;
  padding: 6px 4px;
  border-top: 1px solid var(--x-border-divider, rgba(15, 20, 25, 0.12));
  border-bottom: 1px solid var(--x-border-divider, rgba(15, 20, 25, 0.12));
  font-family: XEmojiOverrides, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 13px;
  line-height: 16px;
  color: var(--x-fg-secondary, rgb(83, 100, 113));
}
.${ARTICLE_TOP_STATS_CLASS} * {
  box-sizing: border-box;
}
.xf-article-top-stat {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  height: 36px;
  padding: 0 12px;
  border: 0;
  border-radius: 9999px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-variant-numeric: tabular-nums;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease;
}
.xf-article-top-stat:hover {
  background-color: var(--x-hover-subtle, rgba(15, 20, 25, 0.06));
}
.xf-article-top-stat:focus-visible {
  outline: 2px solid ${ACCENT};
  outline-offset: -2px;
}
.xf-article-top-stat svg {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  display: block;
}
.xf-article-top-stat-val {
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.xf-article-top-stat[data-stat="reply"]:hover {
  color: ${ACCENT};
  background-color: ${accentAlpha(0.1)};
}
.xf-article-top-stat[data-stat="retweet"]:hover,
.xf-article-top-stat[data-stat="retweet"].is-active {
  color: rgb(0, 186, 124);
}
.xf-article-top-stat[data-stat="retweet"]:hover {
  background-color: rgba(0, 186, 124, 0.1);
}
.xf-article-top-stat[data-stat="like"]:hover,
.xf-article-top-stat[data-stat="like"].is-active {
  color: rgb(249, 24, 128);
}
.xf-article-top-stat[data-stat="like"]:hover {
  background-color: rgba(249, 24, 128, 0.1);
}
.xf-article-top-stat[data-stat="bookmark"]:hover,
.xf-article-top-stat[data-stat="bookmark"].is-active {
  color: ${ACCENT};
}
.xf-article-top-stat[data-stat="bookmark"]:hover {
  background-color: ${accentAlpha(0.1)};
}
.xf-article-top-stat[data-stat="views"]:hover {
  color: var(--x-fg-primary, rgb(15, 20, 25));
}
.xf-article-top-stat[data-stat="views"] .x-focus-velocity-badge {
  margin-left: 2px;
  vertical-align: middle;
}
span.xf-article-top-stat[data-stat="views"] {
  cursor: default;
}
span.xf-article-top-stat[data-stat="views"]:hover {
  background-color: transparent;
}
html[data-theme="dark"] .${ARTICLE_TOP_STATS_CLASS},
html[data-theme="dim"] .${ARTICLE_TOP_STATS_CLASS},
html[style*="color-scheme: dark"] .${ARTICLE_TOP_STATS_CLASS},
body[style*="background-color: rgb(0, 0, 0)"] .${ARTICLE_TOP_STATS_CLASS},
body[style*="background-color: rgb(21, 32, 43)"] .${ARTICLE_TOP_STATS_CLASS} {
  border-color: var(--x-border-divider, rgba(255, 255, 255, 0.16));
  color: var(--x-fg-secondary, rgb(139, 152, 165));
}
html[data-theme="dark"] .xf-article-top-stat[data-stat="views"]:hover,
html[data-theme="dim"] .xf-article-top-stat[data-stat="views"]:hover,
body[style*="background-color: rgb(0, 0, 0)"] .xf-article-top-stat[data-stat="views"]:hover,
body[style*="background-color: rgb(21, 32, 43)"] .xf-article-top-stat[data-stat="views"]:hover {
  color: var(--x-fg-primary, rgb(247, 249, 249));
}
@media (max-width: 520px) {
  .${ARTICLE_TOP_STATS_CLASS} {
    gap: 2px;
    padding: 4px 0;
  }
  .xf-article-top-stat {
    gap: 4px;
    padding: 0 8px;
  }
}
`

const ICONS = {
  reply: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M1.751 10c0-4.42 3.584-8 8.005-8h4.366c4.49 0 8.129 3.64 8.129 8.13 0 2.96-1.607 5.68-4.196 7.11l-8.054 4.46v-3.69h-.067c-4.49.1-8.183-3.51-8.183-8.01zm8.005-6c-3.317 0-6.005 2.69-6.005 6 0 3.37 2.77 6.08 6.138 6.01l.351-.01h1.761v2.3l5.087-2.81c1.951-1.08 3.163-3.13 3.163-5.36 0-3.39-2.744-6.13-6.129-6.13H9.756z"/></svg>',
  retweet: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.5 3.88l4.432 4.14-1.364 1.46L5.5 7.55V16c0 1.1.896 2 2 2H13v2H7.5c-2.209 0-4-1.79-4-4V7.55L1.432 9.48.068 8.02 4.5 3.88zM16.5 6H11V4h5.5c2.209 0 4 1.79 4 4v8.45l2.068-1.93 1.364 1.46-4.432 4.14-4.432-4.14 1.364-1.46 2.068 1.93V8c0-1.1-.896-2-2-2z"/></svg>',
  like: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.697 5.5c-1.222-.06-2.679.51-3.89 2.16l-.805 1.09-.806-1.09C9.984 6.01 8.526 5.44 7.304 5.5c-2.415.11-4.3 2.11-4.3 4.6 0 3.39 3.01 6.51 8.196 10.74l.8.65.802-.65C17.989 16.61 21 13.49 21 10.1c0-2.49-1.886-4.49-4.303-4.6zm-4.704 13.02c-4.81-3.98-7.493-6.8-7.493-9.52 0-1.63 1.18-3.08 2.825-3.15 1.022-.05 2.04.47 2.675 1.34l1.993 2.7 1.993-2.7c.635-.87 1.653-1.39 2.675-1.34 1.645.07 2.825 1.52 2.825 3.15 0 2.72-2.683 5.54-7.493 9.52z"/></svg>',
  likeFill: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.884 13.19c-1.351 2.48-4.001 5.12-8.379 8.67l-.505.41-.505-.41C7.117 18.31 4.467 15.67 3.116 13.19 1.765 10.71 1.004 8.26 1.004 5.86c0-2.84 2.164-5.16 5.006-5.46 1.996-.21 3.992.68 5.143 2.34 1.15-1.66 3.146-2.55 5.142-2.34 2.842.3 5.006 2.62 5.006 5.46 0 2.4-.761 4.85-2.112 7.33z"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4.5C4 3.12 5.119 2 6.5 2h11C18.881 2 20 3.12 20 4.5v18.44l-8-5.71-8 5.71V4.5zM6.5 4c-.276 0-.5.22-.5.5v14.56l6-4.29 6 4.29V4.5c0-.28-.224-.5-.5-.5h-11z"/></svg>',
  bookmarkFill: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4.5C4 3.12 5.119 2 6.5 2h11C18.881 2 20 3.12 20 4.5v18.44l-8-5.71-8 5.71V4.5z"/></svg>',
  views: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z"/></svg>',
}

export interface ArticleTopStatItem {
  count: number
  display: string
  active: boolean
  ariaLabel: string
}

export interface ArticleTopMetrics {
  reply: ArticleTopStatItem
  retweet: ArticleTopStatItem
  like: ArticleTopStatItem
  bookmark: ArticleTopStatItem
  views: {
    count: number | null
    display: string
    href: string | null
    timeText: string
  }
}

export interface ArticleBottomControls {
  group: HTMLElement | null
  analyticsLink: HTMLAnchorElement | null
  timeLink: HTMLAnchorElement | null
  buttons: {
    reply: HTMLElement | null
    retweet: HTMLElement | null
    like: HTMLElement | null
    bookmark: HTMLElement | null
  }
}

export interface ArticleTopViralBadge {
  level: 'normal' | 'potential' | 'viral'
  label: string
  title: string
}

let enabled = true
let bottomObserver: MutationObserver | null = null
let observedTargets: Element[] = []
let syncQueued = false
const viralBadges = new Map<HTMLElement, ArticleTopViralBadge>()

export function setArticleTopStatsViralBadge(article: HTMLElement, badge: ArticleTopViralBadge | null) {
  const prev = viralBadges.get(article)
  if (!badge) {
    if (!prev) return
    viralBadges.delete(article)
  } else {
    if (prev && prev.level === badge.level && prev.label === badge.label && prev.title === badge.title) return
    viralBadges.set(article, badge)
  }
  if (document.querySelector(`.${ARTICLE_TOP_STATS_CLASS}`)) {
    updateArticleTopStats()
  }
}

export function clearArticleTopStatsViralBadges() {
  if (!viralBadges.size) return
  viralBadges.clear()
  if (document.querySelector(`.${ARTICLE_TOP_STATS_CLASS}`)) {
    updateArticleTopStats()
  }
}

function disconnectObserver() {
  bottomObserver?.disconnect()
  bottomObserver = null
  observedTargets = []
}

function scheduleSync() {
  if (syncQueued) return
  syncQueued = true
  queueMicrotask(() => {
    syncQueued = false
    updateArticleTopStats()
  })
}

function ensureObserver(targets: Array<Element | null | undefined>) {
  const valid = Array.from(new Set(targets.filter((el): el is Element => Boolean(el))))
  const same =
    valid.length === observedTargets.length &&
    valid.every((el, idx) => el === observedTargets[idx])
  if (same && bottomObserver) return

  disconnectObserver()
  if (!valid.length) return

  bottomObserver = new MutationObserver((mutations) => {
    const relevant = mutations.some((m) => {
      const target = m.target instanceof Element ? m.target : m.target.parentElement
      return !target?.closest(`.${ARTICLE_TOP_STATS_CLASS}`)
    })
    if (relevant) scheduleSync()
  })
  for (const target of valid) {
    bottomObserver.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'aria-pressed', 'href'],
    })
  }
  observedTargets = valid
}

export function setArticleTopStatsEnabled(nextEnabled: boolean) {
  enabled = nextEnabled
  if (!nextEnabled) {
    removeArticleTopStats()
  } else {
    updateArticleTopStats()
  }
}

export function removeArticleTopStats() {
  disconnectObserver()
  document.querySelectorAll(`.${ARTICLE_TOP_STATS_CLASS}`).forEach((el) => el.remove())
  removeStyles(STYLE_ID)
}

export function findXWebArticleForTopStats(
  doc: Document = document,
): { article: HTMLElement; anchor: HTMLElement } | null {
  const articles = Array.from(doc.querySelectorAll<HTMLElement>('article'))
  for (const article of articles) {
    const bodyEl = Array.from(article.querySelectorAll<HTMLElement>('[data-article-part="body"]')).find(
      (el) => !el.parentElement?.closest('[data-article-part="body"]'),
    )
    if (!bodyEl) continue
    const anchor =
      article.querySelector<HTMLElement>('[data-article-part="byline"]') ??
      article.querySelector<HTMLElement>('[data-article-part="title"]')
    if (!anchor || anchor.closest('[data-article-part="body"]')) continue

    // 若 X 已在正文前渲染原生互动栏，避免重复注入
    const hasNativeTopGroup = Array.from(article.querySelectorAll<HTMLElement>('[role="group"]')).some(
      (g) =>
        !g.closest('[data-article-part="body"]') &&
        !g.closest(`.${ARTICLE_TOP_STATS_CLASS}`) &&
        Boolean(g.querySelector('[data-engagement-action]')) &&
        Boolean(g.compareDocumentPosition(bodyEl) & Node.DOCUMENT_POSITION_FOLLOWING),
    )
    if (hasNativeTopGroup) return null

    return { article, anchor }
  }
  return null
}

export function findOwnBottomControls(article: HTMLElement): ArticleBottomControls {
  const owns = (el: Element) =>
    !el.closest('[data-article-part="body"]') &&
    !el.closest(`.${ARTICLE_TOP_STATS_CLASS}`) &&
    el.closest('article') === article

  const group =
    Array.from(article.querySelectorAll<HTMLElement>('[role="group"]')).find(
      (g) => owns(g) && Boolean(g.querySelector('[data-engagement-action]')),
    ) ?? null

  const analyticsLink =
    Array.from(article.querySelectorAll<HTMLAnchorElement>('a[href*="/analytics"]')).find(
      (a) => owns(a) && !a.hasAttribute('data-xf-view-count-link'),
    ) ?? null

  const timeScope = analyticsLink?.parentElement ?? article
  const timeLink =
    Array.from(timeScope.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]')).find(
      (a) => owns(a) && !a.getAttribute('href')?.includes('/analytics'),
    ) ?? null

  return {
    group,
    analyticsLink,
    timeLink,
    buttons: {
      reply: resolveActionButton(group?.querySelector<HTMLElement>('[data-engagement-action="reply"]') ?? null),
      retweet: resolveActionButton(
        group?.querySelector<HTMLElement>('[data-engagement-action="retweet"], [data-engagement-action="repost"]') ?? null,
      ),
      like: resolveActionButton(group?.querySelector<HTMLElement>('[data-engagement-action="like"]') ?? null),
      bookmark: resolveActionButton(group?.querySelector<HTMLElement>('[data-engagement-action="bookmark"]') ?? null),
    },
  }
}

function readActionText(btn: HTMLElement | null): string {
  if (!btn) return ''
  const animated = btn.querySelector<HTMLElement>('.x-animated-count-visual, .tabular-nums')
  if (animated?.textContent?.trim()) return animated.textContent.trim()
  const cloned = btn.cloneNode(true) as HTMLElement
  cloned.querySelectorAll('svg, .xf-stat-ratio-badge, [data-xf-viral-badge]').forEach((el) => el.remove())
  return cloned.textContent?.trim() || ''
}

function formatMetricDisplay(count: number, rawText: string, locale: string): string {
  if (rawText) return rawText
  if (!Number.isFinite(count) || count <= 0) return '0'
  return count < 10000
    ? count.toLocaleString(locale.startsWith('zh') ? 'zh-CN' : 'en')
    : formatViewCount(count, locale)
}

function readActionStat(
  btn: HTMLElement | null,
  fallbackCount: number | null,
  locale: string,
  activeCheck?: (el: HTMLElement) => boolean,
): ArticleTopStatItem {
  const rawText = readActionText(btn)
  const parsed = btn ? extractCountFromElement(btn) : 0
  const count = parsed > 0 || !fallbackCount ? parsed : fallbackCount
  const active = btn ? (btn.getAttribute('aria-pressed') === 'true' || Boolean(activeCheck?.(btn))) : false
  return {
    count,
    display: formatMetricDisplay(count, rawText, locale),
    active,
    ariaLabel: btn?.getAttribute('aria-label') || '',
  }
}

export function readArticleTopMetrics(
  article: HTMLElement,
  controls: ArticleBottomControls = findOwnBottomControls(article),
): ArticleTopMetrics {
  const locale = getLocale()
  const groupLabel = controls.group?.getAttribute('aria-label') ?? null
  const bookmarkFallback = extractBookmarkFromAriaLabel(groupLabel)

  const reply = readActionStat(controls.buttons.reply, null, locale)
  const retweet = readActionStat(controls.buttons.retweet, null, locale)
  const like = readActionStat(controls.buttons.like, null, locale)
  const bookmark = readActionStat(controls.buttons.bookmark, bookmarkFallback, locale, (el) =>
    /删除书签|已加入书签|remove bookmark/i.test(el.getAttribute('aria-label') || ''),
  )

  let viewsCount: number | null = null
  let viewsDisplay = ''
  if (controls.analyticsLink) {
    const rawAnalytics = controls.analyticsLink.textContent?.trim() || ''
    const firstChildText = controls.analyticsLink.firstElementChild?.textContent?.trim() || ''
    viewsCount =
      (firstChildText ? parseNumberWithSuffix(firstChildText) : null) ??
      parseNumberWithSuffix(controls.analyticsLink.getAttribute('aria-label') || '') ??
      parseNumberWithSuffix(rawAnalytics)
    if (viewsCount !== null) {
      viewsDisplay =
        viewsCount < 10000
          ? viewsCount.toLocaleString(locale.startsWith('zh') ? 'zh-CN' : 'en')
          : formatViewCount(viewsCount, locale)
    } else if (firstChildText) {
      viewsDisplay = firstChildText
    }
  }
  if (viewsCount === null && controls.group) {
    viewsCount = extractViewsFromGroupLabel(controls.group)
  }
  if (viewsCount === null) {
    viewsCount = getCachedTweetViews(article)
  }
  if (!viewsDisplay && viewsCount !== null) {
    viewsDisplay =
      viewsCount < 10000
        ? viewsCount.toLocaleString(locale.startsWith('zh') ? 'zh-CN' : 'en')
        : formatViewCount(viewsCount, locale)
  }

  return {
    reply,
    retweet,
    like,
    bookmark,
    views: {
      count: viewsCount,
      display: viewsDisplay || '—',
      href: controls.analyticsLink?.getAttribute('href') ?? null,
      timeText: controls.timeLink?.textContent?.trim() || '',
    },
  }
}

function buildActionButton(
  kind: 'reply' | 'retweet' | 'like' | 'bookmark',
  stat: ArticleTopStatItem,
  label: string,
  iconSvg: string,
  onClick: () => void,
): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = `xf-article-top-stat${stat.active ? ' is-active' : ''}`
  btn.dataset.stat = kind
  btn.setAttribute('aria-label', `${label} ${stat.display}`)
  btn.title = stat.ariaLabel || `${label} ${stat.display}`
  if (kind !== 'reply') btn.setAttribute('aria-pressed', String(stat.active))
  btn.innerHTML = `${iconSvg}<span class="xf-article-top-stat-val"></span>`
  btn.querySelector('.xf-article-top-stat-val')!.textContent = stat.display
  btn.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    onClick()
  })
  return btn
}

function buildViewsElement(
  views: ArticleTopMetrics['views'],
  viralBadge?: ArticleTopViralBadge | null,
): HTMLElement {
  const label = t('articleTopStats.views')
  const el = document.createElement(views.href ? 'a' : 'span')
  el.className = 'xf-article-top-stat'
  el.dataset.stat = 'views'
  if (views.href && el instanceof HTMLAnchorElement) {
    el.href = views.href
  }
  const exact =
    views.count !== null
      ? `${views.count.toLocaleString(getLocale().startsWith('zh') ? 'zh-CN' : 'en')} ${label}`
      : label
  el.title = views.timeText ? `${views.timeText} · ${exact}` : exact
  el.setAttribute('aria-label', exact)
  el.innerHTML = `${ICONS.views}<span class="xf-article-top-stat-val"></span>`
  el.querySelector('.xf-article-top-stat-val')!.textContent = views.display
  if (viralBadge) {
    const badge = document.createElement('span')
    badge.setAttribute('data-xf-viral-badge', '1')
    badge.className = `x-focus-velocity-badge x-focus-velocity-badge--${viralBadge.level} x-focus-velocity-badge--article`
    badge.title = viralBadge.title
    badge.textContent = viralBadge.label
    el.appendChild(badge)
  }
  return el
}

function triggerBottomAction(article: HTMLElement, kind: 'reply' | 'retweet' | 'like' | 'bookmark') {
  const controls = findOwnBottomControls(article)
  const target = controls.buttons[kind]
  if (target) {
    target.click()
    setTimeout(() => updateArticleTopStats(), 60)
    setTimeout(() => updateArticleTopStats(), 250)
    return
  }
  if (kind === 'reply') {
    const composer = document.querySelector<HTMLElement>(
      '[data-composer] textarea, [data-testid="tweetTextarea_0"]',
    )
    if (composer) {
      composer.scrollIntoView({ behavior: 'smooth', block: 'center' })
      composer.focus()
    }
  }
}

export function updateArticleTopStats() {
  if (!enabled) {
    removeArticleTopStats()
    return
  }

  const found = findXWebArticleForTopStats()
  if (!found) {
    removeArticleTopStats()
    return
  }

  const { article, anchor } = found
  const controls = findOwnBottomControls(article)
  if (!controls.group && !controls.analyticsLink) {
    removeArticleTopStats()
    return
  }

  addStyles(STYLE_ID, TOP_STATS_STYLES)

  const existing = Array.from(document.querySelectorAll<HTMLElement>(`.${ARTICLE_TOP_STATS_CLASS}`))
  let bar = existing.find((el) => el.previousElementSibling === anchor) ?? existing[0] ?? null
  for (const el of existing) {
    if (el !== bar) el.remove()
  }

  if (!bar) {
    bar = document.createElement('div')
    bar.className = ARTICLE_TOP_STATS_CLASS
    bar.setAttribute(ARTICLE_TOP_STATS_ATTR, '1')
    bar.setAttribute('role', 'region')
  }
  bar.setAttribute('aria-label', t('articleTopStats.region'))

  if (bar.previousElementSibling !== anchor) {
    anchor.insertAdjacentElement('afterend', bar)
  }

  ensureObserver([controls.group, controls.analyticsLink?.parentElement])

  const metrics = readArticleTopMetrics(article, controls)
  const viralBadge = viralBadges.get(article) ?? null
  const sig = JSON.stringify({ locale: getLocale(), metrics, viralBadge })
  if (bar.dataset.xfSig === sig) return
  bar.dataset.xfSig = sig

  bar.replaceChildren(
    buildActionButton('reply', metrics.reply, t('articleTopStats.reply'), ICONS.reply, () =>
      triggerBottomAction(article, 'reply'),
    ),
    buildActionButton('retweet', metrics.retweet, t('articleTopStats.repost'), ICONS.retweet, () =>
      triggerBottomAction(article, 'retweet'),
    ),
    buildActionButton(
      'like',
      metrics.like,
      t('articleTopStats.like'),
      metrics.like.active ? ICONS.likeFill : ICONS.like,
      () => triggerBottomAction(article, 'like'),
    ),
    buildActionButton(
      'bookmark',
      metrics.bookmark,
      t('articleTopStats.bookmark'),
      metrics.bookmark.active ? ICONS.bookmarkFill : ICONS.bookmark,
      () => triggerBottomAction(article, 'bookmark'),
    ),
    buildViewsElement(metrics.views, viralBadge),
  )
}

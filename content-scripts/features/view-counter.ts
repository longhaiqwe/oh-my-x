import { findTweets, getTweetSection, LEGACY_TWEET, resolveActionButton, tweetActionSelector, X_WEB_DETAIL_TWEET, X_WEB_TWEET } from '../../shared/x-dom'
/*
 * 列表页推文底栏曝光数（浏览量）恢复组件
 *
 * 界面约束简报（Refactoring UI Workflow B）：
 * - 内容层级：三级指标信息，与同排回复 / 转帖 / 喜欢按钮保持同等视觉权重，不抢占推文正文与作者标题焦点。
 * - 色彩与字号：运行时动态采样同组原生回复 / 转帖 / 喜欢按钮的计算样式（颜色、字号、字体、行高），
 *   自动跟随 X 浅色 / 暗蓝 / 纯黑主题与字体档位；悬停与键盘焦点使用 X 强调色变量（ACCENT / accentAlpha）。
 * - 间距与布局：作为 [role="group"] 内 flex: 1 1 auto 槽位紧跟在喜欢按钮之后，
 *   图标 17.5px 配 34.75px 圆形悬停区与 4px 数字间距，保证点击热区 ≥ 24×24px 且不挤压右侧书签区。
 * - 徽章共存：文本容器带 .css-146c3p1 并横向排列，使比例徽章（.xf-stat-ratio-badge）和
 *   爆款雷达（[data-xf-viral-badge]）可以直接挂在数字右侧同行展示。
 */
import { getLocale, t } from '../../shared/i18n'
import { VIEW_METRICS_TYPE, XF_BRIDGE_MARKER } from '../../shared/bridge'
import {
  formatViewCount,
  getTweetAnalyticsHref,
  getTweetViewOwnerIds,
  parseViewCountValue,
} from '../../shared/view-interceptor'
import { KeyViewCount } from '../../storage-keys'
import { ACCENT, accentAlpha } from '../utilities/colors'
import { getStorage } from '../utilities/storage'

const NESTED_CONTENT_SELECTOR = [
  'div[role="link"]',
  '[data-testid="quoteTweet"]',
  '[data-testid="tweetText"]',
  '[data-testid="twitterArticleRichTextView"]',
  '[data-slot="embedded-tweet-frame"]',
  '[id$="-attachments"]',
  '[id$="-text"]',
].join(', ')

const SLOT_CLASS = 'xf-view-count-slot'
const LINK_CLASS = 'xf-view-count-link'
const NUM_CLASS = 'xf-view-count-num'
const STYLES_ID = 'xf-view-count-styles'
const STORAGE_KEY = 'xf_view_metrics_last'

const ANALYTICS_ICON_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" class="xf-view-count-icon"><g><path d="M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z"></path></g></svg>'

/** 内存级推文/长文 ID → 曝光数缓存 */
const viewMetricsCache: Record<string, number> = {}

function restoreViewMetricsFromStorage() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return
    for (const [id, value] of Object.entries(parsed)) {
      const count = parseViewCountValue(value)
      if (count !== null) viewMetricsCache[id] = count
    }
  } catch {
    // ignore
  }
}

restoreViewMetricsFromStorage()

let viewCountEnabled = true
let listenerRegistered = false
let onMetricsUpdatedCallback: (() => void) | null = null

export function isViewCountEnabled(): boolean {
  return viewCountEnabled
}

export function setViewCountEnabled(enabled: boolean) {
  if (viewCountEnabled === enabled) return
  viewCountEnabled = enabled
  if (!enabled) removeViewCounters()
}

export function removeViewCounters() {
  document.querySelectorAll(`.${SLOT_CLASS}`).forEach((el) => el.remove())
  document.getElementById(STYLES_ID)?.remove()
}

/** 仅用于单测重置缓存 */
export function resetViewMetricsCacheForTest() {
  for (const key of Object.keys(viewMetricsCache)) delete viewMetricsCache[key]
}

export function setCachedViewMetricForTest(id: string, count: number) {
  viewMetricsCache[id] = count
}

function ensureViewCounterStyles() {
  if (document.getElementById(STYLES_ID)) return
  const styleEl = document.createElement('style')
  styleEl.id = STYLES_ID
  styleEl.textContent = `
    article[data-testid="tweet"] [role="group"]:has(> .${SLOT_CLASS}) {
      flex-wrap: wrap !important;
      row-gap: 4px !important;
    }

    article[data-testid="tweet"] [role="group"]:has(> .${SLOT_CLASS}) > div.r-13awgt0 {
      min-width: fit-content !important;
    }

    .${SLOT_CLASS} {
      display: flex;
      align-items: center;
      flex: 1 0 auto;
      min-width: fit-content;
    }

    [role="group"][id$="-counts"]:has(> .${SLOT_CLASS}) > [data-engagement-action],
    [role="group"][id$="-counts"] > .${SLOT_CLASS} {
      flex: 1 1 auto !important;
      min-width: auto !important;
    }

    [role="group"][id$="-counts"] > .${SLOT_CLASS} {
      padding-left: 10px;
    }

    .${LINK_CLASS} {
      display: inline-flex;
      align-items: center;
      min-height: 20px;
      text-decoration: none;
      cursor: pointer;
      color: rgb(83, 100, 113);
      transition: color 0.15s ease-out;
      outline: none;
    }

    .${LINK_CLASS}:hover,
    .${LINK_CLASS}:focus-visible {
      color: ${ACCENT} !important;
    }

    .${LINK_CLASS}:hover .xf-view-count-icon-wrap::before,
    .${LINK_CLASS}:focus-visible .xf-view-count-icon-wrap::before {
      background-color: ${accentAlpha(0.1)};
    }

    .${LINK_CLASS}:focus-visible .xf-view-count-icon-wrap::before {
      box-shadow: inset 0 0 0 2px ${ACCENT};
    }

    .xf-view-count-icon-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 17.5px;
      height: 17.5px;
      flex-shrink: 0;
    }

    .xf-view-count-icon-wrap::before {
      content: '';
      position: absolute;
      inset: -8.5px;
      border-radius: 9999px;
      background-color: transparent;
      transition: background-color 0.15s ease-out;
      pointer-events: none;
    }

    .xf-view-count-icon {
      width: 17.5px;
      height: 17.5px;
      fill: currentColor;
      display: block;
      position: relative;
    }

    .${LINK_CLASS} .xf-view-count-text {
      display: inline-flex;
      align-items: center;
      padding-left: 4px;
      white-space: nowrap;
      line-height: 16px;
      font-variant-numeric: tabular-nums;
      color: inherit !important;
      user-select: none;
    }

    .${LINK_CLASS} .${NUM_CLASS} {
      color: inherit;
    }

    .${LINK_CLASS} .${NUM_CLASS}:empty {
      display: none;
    }
  `
  document.head.appendChild(styleEl)
}

function belongsToArticle(el: Element, article: Element): boolean {
  const boundary = el.closest(NESTED_CONTENT_SELECTOR)
  if (boundary && !boundary.contains(article)) return false

  // A semantic <article> inside the timeline wrapper is part of the same post.
  const owner = el.closest(`${LEGACY_TWEET}, ${X_WEB_TWEET}`) || el.closest(X_WEB_DETAIL_TWEET)
  return !owner || owner.contains(article)
}

/**
 * 判断推文卡片自身是否已有 X 原生浏览量链接（排除嵌套引用帖与长文正文内嵌帖）
 */
export function hasNativeAnalyticsLink(article: Element): boolean {
  const candidates = article.querySelectorAll(
    'a[href*="/analytics"]:not([data-xf-view-count-link]), [data-testid="analytics"]:not([data-xf-view-count-link])',
  )
  return Array.from(candidates).some((el) => belongsToArticle(el, article))
}

/**
 * 读取推文已采集到的精确曝光数（即使「浏览量」显示开关关闭，爆款雷达和比例徽章仍可复用）
 */
export function getCachedTweetViews(article: Element, knownStatusId?: string): number | null {
  const ownerIds = getTweetViewOwnerIds(article, window.location.pathname)
  if (knownStatusId && !ownerIds.includes(knownStatusId)) {
    ownerIds.unshift(knownStatusId)
  }

  let best: number | null = null
  const domCountAttr = article.getAttribute('data-xf-view-count')
  const domTweetId = article.getAttribute('data-xf-view-tweet-id')
  if (domCountAttr !== null && domCountAttr !== '') {
    // 虚拟列表复用 DOM 节点时，必须核对 ID 归属，防止读到旧推文的曝光数
    const idMatches = !domTweetId || ownerIds.length === 0 || ownerIds.includes(domTweetId)
    if (idMatches) {
      const parsed = parseViewCountValue(domCountAttr)
      if (parsed !== null) best = parsed
    }
  }

  for (const id of ownerIds) {
    if (typeof viewMetricsCache[id] === 'number') {
      best = best === null ? viewMetricsCache[id] : Math.max(best, viewMetricsCache[id])
    }
  }

  return best
}

/**
 * 找出属于该推文卡片自身的底部操作栏 [role="group"]
 */
export function findOwnActionGroup(article: Element): HTMLElement | null {
  const semantic = getTweetSection(article, 'counts')
  if (semantic) return semantic
  const groups = article.querySelectorAll<HTMLElement>('[role="group"]')
  for (const group of Array.from(groups)) {
    if (!belongsToArticle(group, article)) continue
    if (
      group.querySelector(
        'button[data-testid="like"], button[data-testid="unlike"], button[data-testid="retweet"], button[data-testid="unretweet"], button[data-testid="reply"]',
      )
    ) {
      return group
    }
  }
  return null
}

/**
 * 找出操作栏里用于锚定位置的「喜欢」按钮槽位（找不到时退回转帖或回复槽位）
 */
export function findLikeAnchorSlot(group: HTMLElement): HTMLElement | null {
  const anchorBtn =
    group.querySelector<HTMLElement>(tweetActionSelector('like')) ||
    group.querySelector<HTMLElement>(tweetActionSelector('retweet')) ||
    group.querySelector<HTMLElement>(tweetActionSelector('reply'))
  if (!anchorBtn) return null

  let slot: HTMLElement | null = anchorBtn
  while (slot && slot.parentElement !== group) {
    slot = slot.parentElement
  }
  return slot && slot.parentElement === group ? slot : null
}

function getReferenceActionStyle(group: HTMLElement) {
  // 优先取未激活态的回复 / 转帖 / 喜欢按钮，避免已点赞粉色或已转帖绿色污染中性灰文字色
  const neutralBtn = resolveActionButton(
    group.querySelector<HTMLElement>(tweetActionSelector('reply')) ||
    group.querySelector<HTMLElement>('button[data-testid="retweet"]') ||
    group.querySelector<HTMLElement>('button[data-testid="like"]') ||
    group.querySelector<HTMLElement>('button[data-testid="unlike"]'),
  )

  if (!neutralBtn) return null

  const labelContainer =
    neutralBtn.querySelector<HTMLElement>('.x-animated-count-visual') ||
    neutralBtn.querySelector<HTMLElement>('.tabular-nums') ||
    neutralBtn.querySelector<HTMLElement>('[data-testid="app-text-transition-container"] span') ||
    neutralBtn.querySelector<HTMLElement>('[data-testid="app-text-transition-container"]') ||
    neutralBtn.querySelector<HTMLElement>('.css-146c3p1') ||
    group.querySelector<HTMLElement>('.x-animated-count-visual, .tabular-nums') ||
    document.querySelector<HTMLElement>('[role="group"][id$="-counts"] :is(.x-animated-count-visual, .tabular-nums)')

  const iconEl = neutralBtn.querySelector<SVGElement>('svg')

  try {
    const btnComp = window.getComputedStyle(neutralBtn)
    const textComp = labelContainer ? window.getComputedStyle(labelContainer) : null
    const iconComp = iconEl ? window.getComputedStyle(iconEl) : btnComp
    return {
      color: iconComp.color || textComp?.color || btnComp.color || 'rgb(83, 100, 113)',
      fontSize: textComp?.fontSize || '13px',
      fontFamily:
        textComp?.fontFamily ||
        btnComp.fontFamily ||
        'TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      fontWeight: textComp?.fontWeight || '400',
      lineHeight: textComp?.lineHeight || '16px',
    }
  } catch {
    return null
  }
}

/**
 * 监听来自 MAIN world 拦截器的曝光指标广播与 DOM 标注事件
 */
export function listenForViewMetricsApi(onUpdated?: () => void) {
  if (onUpdated) onMetricsUpdatedCallback = onUpdated
  if (listenerRegistered) return
  listenerRegistered = true

  void getStorage(KeyViewCount).then((value) => setViewCountEnabled(value !== 'off'))

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    if (!event.data || event.data.type !== VIEW_METRICS_TYPE) return
    if (event.data.__xf !== XF_BRIDGE_MARKER) return

    try {
      const payload = event.data.payload as Record<string, unknown>
      if (!payload || typeof payload !== 'object') return

      let changed = false
      for (const [id, rawCount] of Object.entries(payload)) {
        const count = parseViewCountValue(rawCount)
        if (count !== null && (viewMetricsCache[id] === undefined || count > viewMetricsCache[id])) {
          viewMetricsCache[id] = count
          changed = true
        }
      }
      if (changed) {
        updateViewCounters()
        onMetricsUpdatedCallback?.()
      }
    } catch {
      // ignore
    }
  })

  window.addEventListener('xf-view-count-updated', () => {
    updateViewCounters()
    onMetricsUpdatedCallback?.()
  })
}

/**
 * 扫描并补回/更新列表页推文底部的曝光数按钮
 */
export function updateViewCounters(): boolean {
  if (!viewCountEnabled) {
    removeViewCounters()
    return false
  }

  const articles = findTweets()
  let changed = false

  articles.forEach((article) => {
    if (article.closest('[data-testid="twitterArticleRichTextView"]')) return

    const [existingSlot, ...duplicates] = Array.from(article.querySelectorAll<HTMLElement>(`.${SLOT_CLASS}`)).filter((el) =>
      belongsToArticle(el, article),
    )
    for (const duplicate of duplicates) {
      duplicate.remove()
      changed = true
    }

    // 页面已有原生浏览量（如详情页主帖、长文页或 X 恢复原生展示）：不重复注入
    if (hasNativeAnalyticsLink(article)) {
      if (existingSlot) {
        existingSlot.remove()
        changed = true
      }
      return
    }

    const group = findOwnActionGroup(article)
    if (!group) return

    const ownerIds = getTweetViewOwnerIds(article, window.location.pathname)
    const views = getCachedTweetViews(article, ownerIds[0])
    if (views === null) {
      if (existingSlot) {
        existingSlot.remove()
        changed = true
      }
      return
    }

    const anchorSlot = findLikeAnchorSlot(group)
    if (!anchorSlot) return

    ensureViewCounterStyles()

    let slot = existingSlot
    let link = slot?.querySelector<HTMLAnchorElement>(`.${LINK_CLASS}`) ?? null

    if (!slot || !link) {
      slot?.remove()
      slot = document.createElement('div')
      slot.className = `${SLOT_CLASS} css-g5y9jx r-18u37iz r-1h0z5md r-13awgt0`
      slot.setAttribute('data-xf-view-count-slot', '1')

      link = document.createElement('a')
      link.className = LINK_CLASS
      link.setAttribute('data-xf-view-count-link', '1')
      link.setAttribute('role', 'link')
      link.setAttribute('dir', 'ltr')

      const iconWrap = document.createElement('div')
      iconWrap.className = 'xf-view-count-icon-wrap'
      iconWrap.innerHTML = ANALYTICS_ICON_SVG

      // 带 .css-146c3p1 以复用爆款雷达与数据比例徽章的既有横向挂载逻辑
      const textWrap = document.createElement('span')
      textWrap.className = 'xf-view-count-text css-146c3p1'

      const numSpan = document.createElement('span')
      numSpan.className = NUM_CLASS
      textWrap.appendChild(numSpan)

      link.appendChild(iconWrap)
      link.appendChild(textWrap)
      link.addEventListener('click', (e) => {
        e.stopPropagation()
      })
      slot.appendChild(link)
      changed = true
    }

    if (slot.parentElement !== group || slot.previousElementSibling !== anchorSlot) {
      anchorSlot.after(slot)
      changed = true
    }

    const locale = getLocale()
    const formatted = formatViewCount(views, locale)
    const exactCount = views.toLocaleString(locale.startsWith('zh') ? 'zh-CN' : 'en')
    const analyticsHref = getTweetAnalyticsHref(article, ownerIds[0])
    const ariaLabel = t('viewCountPage.ariaLabel', { count: exactCount })
    const title = t('viewCountPage.title', { count: exactCount })

    if (analyticsHref) {
      if (link.getAttribute('href') !== analyticsHref) link.setAttribute('href', analyticsHref)
    } else if (link.hasAttribute('href')) {
      link.removeAttribute('href')
    }

    if (link.getAttribute('aria-label') !== ariaLabel) link.setAttribute('aria-label', ariaLabel)
    if (link.title !== title) link.title = title
    if (link.dataset.xfViewCountValue !== String(views)) {
      link.dataset.xfViewCountValue = String(views)
      changed = true
    }

    const numSpan = link.querySelector<HTMLElement>(`.${NUM_CLASS}`)
    if (numSpan && numSpan.textContent !== formatted) {
      numSpan.textContent = formatted
      changed = true
    }

    const refStyle = getReferenceActionStyle(group)
    if (refStyle) {
      if (link.style.color !== refStyle.color) link.style.color = refStyle.color
      const textWrap = link.querySelector<HTMLElement>('.xf-view-count-text')
      if (textWrap) {
        if (textWrap.style.fontSize !== refStyle.fontSize) textWrap.style.fontSize = refStyle.fontSize
        if (textWrap.style.fontFamily !== refStyle.fontFamily) textWrap.style.fontFamily = refStyle.fontFamily
        if (textWrap.style.fontWeight !== refStyle.fontWeight) textWrap.style.fontWeight = refStyle.fontWeight
        if (textWrap.style.lineHeight !== refStyle.lineHeight) textWrap.style.lineHeight = refStyle.lineHeight
      }
    }
  })

  return changed
}

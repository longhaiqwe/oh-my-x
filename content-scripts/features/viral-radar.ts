import { findTweets, TWEET_SELECTOR } from '../../shared/x-dom'
import { extractTweetId } from '../../shared/parse-tweet'
import { getLocale, t } from '../../shared/i18n'
import { getStorage } from '../utilities/storage'
import {
  KeyViralRadarEnabled,
  KeyViralPotentialThreshold,
  KeyViralViralThreshold,
  KeyViralShowNormalBadge,
  KeyViralEnableHighlight,
  KeyViralHighlightStyle,
  KeyViralShowLevels,
  KeyViralShowBadge,
} from '../../storage-keys'
import {
  parseViralShowLevels,
  parseViralHighlightStyle,
  parseViralShowBadge,
  type ViralLevels,
} from '../../shared/settings'
import {
  extractTweetViews,
  extractTweetPublishTime,
  calculateTweetVelocity,
  classifyTweetVelocity,
  formatVelocityBadge,
  type TweetVelocityCategory,
} from '../../shared/viral-radar-parser'
import { getTweetViewOwnerIds } from '../../shared/view-interceptor'
import {
  findLikeAnchorSlot,
  findOwnActionGroup,
  getCachedTweetViews,
} from './view-counter'
import {
  clearArticleTopStatsViralBadges,
  setArticleTopStatsViralBadge,
} from './article-top-stats'

const ARTICLE_READER_SELECTOR = '[data-testid="twitterArticleReadView"], article:has([data-article-part="body"])'
const METRIC_BADGE_SELECTOR = '[data-xf-viral-badge], .xf-stat-ratio-badge'

let observedArticleAnalytics: HTMLElement | null = null
let articleAnalyticsObserver: MutationObserver | null = null

function observeArticleAnalytics(analytics: HTMLElement | null) {
  if (observedArticleAnalytics === analytics) return
  articleAnalyticsObserver?.disconnect()
  observedArticleAnalytics = analytics
  if (!analytics) return

  // X 会分别更新数字文本、说明属性和整个数字节点，只观察当前长文的浏览量入口。
  articleAnalyticsObserver = new MutationObserver((mutations) => {
    const nativeChange = mutations.some((mutation) => {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement
      if (target?.closest(METRIC_BADGE_SELECTOR)) return false
      if (mutation.type !== 'childList' || mutation.removedNodes.length) return true
      return Array.from(mutation.addedNodes).some((node) =>
        !(node instanceof Element && node.matches(METRIC_BADGE_SELECTOR)),
      )
    })
    if (nativeChange) void runViralRadar()
  })
  articleAnalyticsObserver.observe(analytics, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label', 'href'],
  })
}

export function ensureViralRadarStyles() {
  if (document.getElementById('xf-viral-radar-styles')) return
  const styleEl = document.createElement('style')
  styleEl.id = 'xf-viral-radar-styles'
  styleEl.textContent = `
    @keyframes xf-badge-pulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.04); opacity: 0.92; }
    }

    [data-xf-viral-highlight] {
      position: relative !important;
    }

    [data-xf-viral-highlight]::before {
      content: '' !important;
      position: absolute !important;
      top: 0 !important;
      left: 0 !important;
      bottom: 0 !important;
      width: 2.5px !important;
      border-top-left-radius: 2px !important;
      border-bottom-left-radius: 2px !important;
      pointer-events: none !important;
      z-index: 2 !important;
      transition: background-color 0.2s ease !important;
    }

    [data-xf-viral-highlight="viral"] {
      background-color: rgba(239, 68, 68, 0.05) !important;
    }

    [data-xf-viral-highlight="viral"]::before {
      background-color: #ef4444 !important;
    }

    [data-xf-viral-highlight="potential"] {
      background-color: rgba(245, 158, 11, 0.05) !important;
    }

    [data-xf-viral-highlight="potential"]::before {
      background-color: #f59e0b !important;
    }

    /* 高亮样式：仅边框时去掉背景色，仅背景时去掉左侧指示条 */
    [data-xf-viral-highlight][data-xf-viral-style="border"] {
      background-color: transparent !important;
    }

    [data-xf-viral-highlight][data-xf-viral-style="background"]::before {
      display: none !important;
    }

    /* 速度徽章：字号 / 尺寸 / 圆角对齐 .xf-stat-ratio-badge，保证并排显示时视觉一致；
       刻意不使用 transition: all —— 该属性会在高频轮询更新下放大微小 reflow，造成「抖动」。 */
    .x-focus-velocity-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-left: 2px;
      padding: 1.5px 4px;
      font-size: 10px;
      font-weight: 700;
      line-height: 1.2;
      border-radius: 4px;
      white-space: nowrap;
      vertical-align: middle;
      cursor: default;
      user-select: none;
    }

    .x-focus-velocity-badge--normal {
      color: rgb(0, 118, 70);
      background: rgba(0, 186, 124, 0.18);
      --xf-velocity-dark-text: #60bd98;
    }

    .x-focus-velocity-badge--potential {
      color: rgb(169, 76, 0);
      background: rgba(255, 122, 0, 0.18);
      --xf-velocity-dark-text: #ebc55e;
    }

    .x-focus-velocity-badge--viral {
      color: rgb(176, 24, 38);
      background: rgba(244, 33, 46, 0.16);
      --xf-velocity-dark-text: #e38561;
      animation: xf-badge-pulse 2s infinite ease-in-out;
    }

    :is(html[data-theme="dark"],
        html[data-theme="dim"],
        html[style*="color-scheme: dark"],
        body[style*="background-color: rgb(0, 0, 0)"],
        body[style*="background-color: rgb(21, 32, 43)"]) .x-focus-velocity-badge--article {
      color: var(--xf-velocity-dark-text);
    }

    /* 确保带有雷达速度徽章的推文底栏释放宽度限制并避免挤压书签 */
    article[data-testid="tweet"] [role="group"][id*="id__"]:only-child {
      max-width: 100% !important;
      width: 100% !important;
    }
    article[data-testid="tweet"] [role="group"][id*="id__"]:only-child > div.r-13awgt0 {
      flex: 1 1 auto !important;
      min-width: 0 !important;
    }
    article[data-testid="tweet"] [role="group"][id*="id__"]:only-child > div.r-1wron08 {
      flex-shrink: 0 !important;
      margin-left: 6px !important;
    }

    .xf-viral-standalone-slot {
      display: flex;
      align-items: center;
      flex: 1 0 auto;
      min-width: fit-content;
    }

    [role="group"][id$="-counts"]:has(> .xf-viral-standalone-slot) > [data-engagement-action],
    [role="group"][id$="-counts"] > .xf-viral-standalone-slot {
      flex: 1 1 auto !important;
      min-width: auto !important;
    }

    [role="group"][id$="-counts"] > .xf-viral-standalone-slot {
      padding-left: 10px;
    }
  `
  document.head.appendChild(styleEl)
}

export function cleanupViralRadar() {
  observeArticleAnalytics(null)
  clearArticleTopStatsViralBadges()
  document.querySelectorAll('[data-xf-viral-badge]').forEach((el) => el.remove())
  document.querySelectorAll('[data-xf-viral-slot]').forEach((el) => el.remove())
  document.querySelectorAll('[data-xf-viral-highlight]').forEach((el) => {
    el.removeAttribute('data-xf-viral-highlight')
    el.removeAttribute('data-xf-viral-style')
  })
  // 一并清除幂等标记，确保重新启用雷达时能重算（而非被旧标记跳过）
  document.querySelectorAll<HTMLElement>('[data-xf-viral-key]').forEach((el) => {
    delete el.dataset.xfViralKey
  })
}

/**
 * 提取推文唯一身份标识，用于幂等判定（避免同一推文被高频轮询反复处理）。
 * 优先按归属规则取本帖 statusId（跳过嵌套引用帖），推文未带链接时回退到 time[datetime]。
 */
function getTweetKey(article: HTMLElement): string {
  const ownerId = getTweetViewOwnerIds(article)[0]
  if (ownerId) return ownerId
  const id = extractTweetId(article)
  if (id) return id
  const link = article.querySelector<HTMLAnchorElement>('a[href*="/status/"]')
  if (link) {
    const matched = link.getAttribute('href')?.match(/\/status\/(\d+)/)
    if (matched?.[1]) return matched[1]
  }
  const time = article.querySelector<HTMLElement>('time[datetime]')
  return time?.getAttribute('datetime') || ''
}

let cachedViralData: Record<string, string | number | boolean | undefined> | null = null

export function invalidateViralRadarCache() {
  cachedViralData = null
}

export async function runViralRadar(force = false) {
  if (force || !cachedViralData) {
    cachedViralData = await getStorage([
      KeyViralRadarEnabled,
      KeyViralPotentialThreshold,
      KeyViralViralThreshold,
      KeyViralShowNormalBadge,
      KeyViralEnableHighlight,
      KeyViralHighlightStyle,
      KeyViralShowLevels,
      KeyViralShowBadge,
    ])
  }
  const data = cachedViralData

  const enabled = data?.[KeyViralRadarEnabled] !== 'off'
  if (!enabled) {
    cleanupViralRadar()
    return
  }

  ensureViralRadarStyles()

  // force=true：清除所有推文的幂等标记，强制本轮重算
  // （用户改动了雷达阈值 / 显示开关等设置时，由调用方传入）
  if (force) {
    document.querySelectorAll<HTMLElement>('[data-xf-viral-key]').forEach((a) => {
      delete a.dataset.xfViralKey
    })
  }

  const potentialThreshold = Number(data?.[KeyViralPotentialThreshold]) || 1000
  const viralThreshold = Number(data?.[KeyViralViralThreshold]) || 10000
  const showLevels = parseViralShowLevels(data)
  const showBadge = parseViralShowBadge(data)
  const highlightStyle = parseViralHighlightStyle(data)

  const statusId = window.location.pathname.match(/\/status\/(\d+)/)?.[1]
  const reader = document.querySelector<HTMLElement>(ARTICLE_READER_SELECTOR)
  const readerTweet: HTMLElement | null = reader
    ? (reader.closest<HTMLElement>(TWEET_SELECTOR) ?? reader)
    : null
  const readerAnalytics = readerTweet
    ? (statusId
        ? readerTweet.querySelector<HTMLElement>(`a[href$="/status/${statusId}/analytics"]:not([data-testid="twitterArticleRichTextView"] *):not([data-article-part="body"] *):not(.xf-article-top-stats *)`)
        : Array.from(readerTweet.querySelectorAll<HTMLElement>('a[href*="/analytics"]')).find(
            (a) =>
              !a.hasAttribute('data-xf-view-count-link') &&
              !a.closest('[data-testid="twitterArticleRichTextView"], [data-article-part="body"], .xf-article-top-stats'),
          ) ?? null)
    : null
  const resolvedReaderStatusId =
    statusId || readerAnalytics?.getAttribute('href')?.match(/\/status\/(\d+)/)?.[1]
  observeArticleAnalytics(readerAnalytics)
  const articles = findTweets()
  if (readerTweet && !articles.includes(readerTweet)) articles.unshift(readerTweet)
  if (!articles.length) return

  const now = Date.now()
  const mainTweetIndex = readerTweet
    ? articles.indexOf(readerTweet)
    : statusId
      ? Math.max(0, articles.findIndex((art) => extractTweetId(art) === statusId))
      : -1

  let commentCounter = 0

  articles.forEach((article, index) => {
    // 处于帖子详情页时：
    // - index <= mainTweetIndex 的是主贴（及主贴上文）：必须展示标签
    // - index > mainTweetIndex 的是评论：仅展示前 10 条评论的标签，超出的评论清理/隐藏标签
    if (statusId && index > mainTweetIndex) {
      commentCounter++
      if (commentCounter > 10) {
        const existingBadge = article.querySelector<HTMLElement>('[data-xf-viral-badge="1"]')
        if (existingBadge) existingBadge.remove()
        article.querySelector<HTMLElement>('[data-xf-viral-slot="1"]')?.remove()
        article.removeAttribute('data-xf-viral-highlight')
        return
      }
    }

    // 长文只使用当前主帖的浏览量入口，避免拿正文里的引用帖来算流速。
    const articleStatusId = article === readerTweet ? resolvedReaderStatusId : undefined
    if (articleStatusId && !readerAnalytics) return
    const analytics = articleStatusId ? readerAnalytics : null
    const baseKey = articleStatusId ? `article:${articleStatusId}` : getTweetKey(article)
    const views =
      extractTweetViews(article, analytics ?? undefined) ??
      (articleStatusId ? null : getCachedTweetViews(article))
    const publishTime = extractTweetPublishTime(article, articleStatusId)

    if (views === null || publishTime === null || (articleStatusId && publishTime > now)) {
      if (articleStatusId) setArticleTopStatsViralBadge(article, null)
      const prevBaseKey = article.dataset.xfViralKey?.split('|', 1)[0]
      if (baseKey && prevBaseKey && prevBaseKey !== baseKey) {
        ;(analytics ?? article).querySelector<HTMLElement>('[data-xf-viral-badge="1"]')?.remove()
        article.querySelector<HTMLElement>('[data-xf-viral-slot="1"]')?.remove()
        article.removeAttribute('data-xf-viral-highlight')
        article.removeAttribute('data-xf-viral-style')
        delete article.dataset.xfViralKey
      }
      return
    }

    // 状态键纳入实际解析出的曝光数、分钟级时间桶与徽章存在状态：
    // 既能在 X 原生数字实时刷新、页面久置时间推进或节点重建后立刻重算，也能在同一分钟内无变更时直接跳过。
    const injectedViewLink = article.querySelector<HTMLElement>('[data-xf-view-count-link="1"]')
    let badgeContainer = (analytics ?? article).querySelector<HTMLElement>('[data-xf-viral-badge="1"]')
    const timeBucket = Math.floor(now / 60_000)
    const statePrefix = baseKey ? `${baseKey}|${views}|${injectedViewLink ? '1' : '0'}|${timeBucket}` : ''
    const currentStateKey = statePrefix ? `${statePrefix}|${badgeContainer ? '1' : '0'}` : ''
    if (!force && !articleStatusId && currentStateKey && article.dataset.xfViralKey === currentStateKey) return

    const velocity = calculateTweetVelocity(views, publishTime, now)
    const level: TweetVelocityCategory = classifyTweetVelocity(
      velocity,
      potentialThreshold,
      viralThreshold,
    )

    const levelEnabled = showLevels[level as keyof ViralLevels]

    // 1. 推文高亮处理：仅由「高亮样式」控制（潜力/爆款级，样式非 none 即高亮）。
    //    刻意不与「展示标签级别」耦合——后者只影响标签，避免用户关掉某级标签时
    //    连高亮也一起消失的隐藏副作用。
    // 长文阅读页只标记数据栏里的流速，不给正文整块着色。
    if (!articleStatusId && highlightStyle !== 'none' && (level === 'potential' || level === 'viral')) {
      article.setAttribute('data-xf-viral-highlight', level)
      article.setAttribute('data-xf-viral-style', highlightStyle)
    } else {
      article.removeAttribute('data-xf-viral-highlight')
      article.removeAttribute('data-xf-viral-style')
    }

    // 2. 标签处理（仅当「标签」开关开启且该级别已勾选时展示）
    const shouldShowBadge = showBadge && levelEnabled
    const standaloneSlot = article.querySelector<HTMLElement>('[data-xf-viral-slot="1"]')

    if (!shouldShowBadge) {
      if (articleStatusId) setArticleTopStatsViralBadge(article, null)
      if (badgeContainer) badgeContainer.remove()
      if (standaloneSlot) standaloneSlot.remove()
      // 即使不展示徽章也标记为已处理：该推文的「不展示」结论同样无需每轮重算
      if (statePrefix) article.dataset.xfViralKey = `${statePrefix}|0`
      return
    }

    const formattedVelocity = formatVelocityBadge(velocity, getLocale())
    const iconMap = {
      normal: '🌱',
      potential: '🚀',
      viral: '🔥',
    }
    const labelText = `${iconMap[level]} ${formattedVelocity}`

    if (!badgeContainer) {
      badgeContainer = document.createElement('span')
      badgeContainer.setAttribute('data-xf-viral-badge', '1')
    }
    const badgeClass = `x-focus-velocity-badge x-focus-velocity-badge--${level}${articleStatusId ? ' x-focus-velocity-badge--article' : ''}`
    if (badgeContainer.className !== badgeClass) badgeContainer.className = badgeClass

    // 挂载到推文底部数据条的「观看量 / 分析」按钮（兼容原生链接和本扩展补回的曝光按钮）。
    // 若用户关闭了「浏览量」显示且 X 隐藏了原生入口，则挂到喜欢按钮右侧的独立槽位。
    const countsGroup =
      findOwnActionGroup(article) ??
      article.querySelector<HTMLElement>('[role="group"][id*="id__"]:only-child')
    const analyticsBtn =
      analytics ||
      countsGroup?.querySelector<HTMLElement>('a[href*="/analytics"], [data-xf-view-count-link="1"]') ||
      article.querySelector<HTMLElement>('a[href*="/analytics"]:not([data-testid="twitterArticleRichTextView"] *):not([data-article-part="body"] *):not(.xf-article-top-stats *)')

    if (analyticsBtn) {
      if (standaloneSlot) standaloneSlot.remove()

      // 与 stat-ratio 徽章共用同一挂载容器，保证并排显示。
      // 关键：必须落在 .css-146c3p1（行内文本节点）里，才能和观看量数字 / stat-ratio 徽章左右排布；
      //       不能落到 app-text-transition-container 的父元素——那是 flex 列容器，会把徽章换行成上下布局。
      const ratioBadge = analyticsBtn.querySelector<HTMLElement>('.xf-stat-ratio-badge')
      const container: HTMLElement =
        (ratioBadge?.parentElement as HTMLElement | undefined) ||
        (analyticsBtn.querySelector('.css-146c3p1') as HTMLElement | null) ||
        analyticsBtn

      // 仅在位置不正确时才移动节点，避免高频轮询下反复写入 DOM 引发的抖动
      if (ratioBadge) {
        if (badgeContainer.parentElement !== container || badgeContainer.previousElementSibling !== ratioBadge) {
          ratioBadge.after(badgeContainer)
        }
      } else if (badgeContainer.parentElement !== container) {
        container.appendChild(badgeContainer)
      }
    } else if (!articleStatusId && countsGroup) {
      const anchorSlot = findLikeAnchorSlot(countsGroup)
      if (!anchorSlot) {
        badgeContainer.remove()
        if (standaloneSlot) standaloneSlot.remove()
        if (statePrefix) article.dataset.xfViralKey = `${statePrefix}|0`
        return
      }
      let slot = standaloneSlot
      if (!slot) {
        slot = document.createElement('div')
        slot.className = 'xf-viral-standalone-slot r-13awgt0'
        slot.setAttribute('data-xf-viral-slot', '1')
      }
      if (slot.parentElement !== countsGroup || slot.previousElementSibling !== anchorSlot) {
        anchorSlot.after(slot)
      }
      if (badgeContainer.parentElement !== slot) {
        slot.appendChild(badgeContainer)
      }
    } else {
      // 该推文没有挂载位置：清理残留徽章后跳过，避免错位
      if (articleStatusId) setArticleTopStatsViralBadge(article, null)
      badgeContainer.remove()
      if (standaloneSlot) standaloneSlot.remove()
      if (statePrefix) article.dataset.xfViralKey = `${statePrefix}|0`
      return
    }

    // 设置 Hover 提示 (e.g. "121,756 次浏览 · 🔥 12.5万/h")
    const title = t('viralPage.title', { views: views.toLocaleString(getLocale()), label: labelText })
    if (badgeContainer.title !== title) badgeContainer.title = title
    if (badgeContainer.textContent !== labelText) badgeContainer.textContent = labelText
    if (articleStatusId) setArticleTopStatsViralBadge(article, { level, label: labelText, title })

    // 标记该推文已处理（携带身份与曝光状态 key），后续轮询命中即跳过，除非数据或开关变化
    if (statePrefix) article.dataset.xfViralKey = `${statePrefix}|1`
  })
}

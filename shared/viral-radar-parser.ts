import { extractTweetTime } from './parse-tweet'
/**
 * 爆款雷达 - 推文流速（Impressions Velocity）解析与分类算法
 */
import { getTweetViewOwnerIds } from './view-interceptor'

export type TweetVelocityCategory = 'normal' | 'potential' | 'viral'

/**
 * 从包含数字和单位后缀的字符串中提取数值
 * 支持:
 * - 纯数字 / 逗号分隔: "1,234" -> 1234
 * - K / M / B 英文后缀: "1.2K" -> 1200, "15.3M" -> 15300000, "2B" -> 2000000000
 * - 中文后缀: "1.2万" -> 12000, "1.5千" -> 1500, "1.2亿" -> 120000000
 * - 包含上下文描述: "1.2K Views", "1,234 次浏览", "500 次查看"
 */
export function parseNumberWithSuffix(str: string): number | null {
  if (!str) return null
  const cleaned = str.trim()
  if (!cleaned) return null

  // 1. 中文单位匹配 (亿 / 万 / 千)
  const cnMatch = cleaned.match(/([\d,]+(?:\.\d+)?)\s*([亿萬万千])/)
  if (cnMatch && cnMatch[1] && cnMatch[2]) {
    const val = parseFloat(cnMatch[1].replace(/,/g, ''))
    if (isNaN(val)) return null
    const unit = cnMatch[2]
    if (unit === '亿') return Math.round(val * 100000000)
    if (unit === '万' || unit === '萬') return Math.round(val * 10000)
    if (unit === '千') return Math.round(val * 1000)
  }

  // 2. 英文单位匹配 (K / M / B)
  const enMatch = cleaned.match(/([\d,]+(?:\.\d+)?)\s*([KMBkmb])\b/)
  if (enMatch && enMatch[1] && enMatch[2]) {
    const val = parseFloat(enMatch[1].replace(/,/g, ''))
    if (isNaN(val)) return null
    const unit = enMatch[2].toUpperCase()
    if (unit === 'K') return Math.round(val * 1000)
    if (unit === 'M') return Math.round(val * 1000000)
    if (unit === 'B') return Math.round(val * 1000000000)
  }

  // 3. 普通数字 (带或不带逗号)
  const numMatch = cleaned.match(/[\d,]+(?:\.\d+)?/)
  if (numMatch && numMatch[0]) {
    const val = parseFloat(numMatch[0].replace(/,/g, ''))
    return isNaN(val) ? null : Math.round(val)
  }

  return null
}

const NESTED_VIEW_BOUNDARY =
  'article[data-testid="tweet"], div[role="link"], [data-testid="tweetText"], [data-testid="twitterArticleRichTextView"], [data-article-part="body"], .xf-article-top-stats'

function belongsToArticle(el: Element, article: Element): boolean {
  const boundary = el.closest(NESTED_VIEW_BOUNDARY)
  return !boundary || boundary.contains(article)
}

function queryOwnFirst(article: Element, selector: string): HTMLElement | null {
  const list = article.querySelectorAll<HTMLElement>(selector)
  for (const el of Array.from(list)) {
    if (belongsToArticle(el, article)) return el
  }
  return null
}

const INJECTED_BADGE_SELECTOR = '[data-xf-viral-badge], .xf-stat-ratio-badge'

/**
 * 读取原生浏览量入口中的当前展示文本。
 * X 在实时刷新数字时会在同一溢出隐藏容器内并排渲染旧数字节点（无 testid）和
 * 新数字节点（[data-testid="app-text-transition-container"]）约 300ms；
 * 直接读整个链接的 textContent 会把旧新数字粘在一起（如 "628" + "637" -> 628637），
 * 因此存在动画容器时只读动画容器内的当前数字。
 */
function readNativeAnalyticsText(el: HTMLElement): string {
  const transitionEl = el.querySelector<HTMLElement>('[data-testid="app-text-transition-container"]')
  if (transitionEl) {
    if (!transitionEl.querySelector(INJECTED_BADGE_SELECTOR)) {
      return transitionEl.textContent || ''
    }
    const cloned = transitionEl.cloneNode(true) as HTMLElement
    cloned.querySelectorAll(INJECTED_BADGE_SELECTOR).forEach((badge) => badge.remove())
    return cloned.textContent || ''
  }

  const cloned = el.cloneNode(true) as HTMLElement
  cloned.querySelectorAll(INJECTED_BADGE_SELECTOR).forEach((badge) => badge.remove())
  return cloned.textContent || ''
}

/**
 * 从 article[data-testid="tweet"] 中提取浏览量（Impressions / Views）
 */
export function extractTweetViews(article: HTMLElement, knownAnalyticsLink?: HTMLElement): number | null {
  const analyticsLink =
    knownAnalyticsLink ||
    queryOwnFirst(article, 'a[href*="/analytics"]') ||
    queryOwnFirst(article, '[data-xf-view-count-link="1"]') ||
    queryOwnFirst(article, '[data-testid="analytics"]') ||
    queryOwnFirst(article, 'a[aria-label*="View" i]') ||
    queryOwnFirst(article, 'a[aria-label*="浏览"]') ||
    queryOwnFirst(article, 'a[aria-label*="查看"]')
  if (analyticsLink) {
    // 扩展补回的曝光按钮直接携带精确整数，优先读取避免缩写误差
    const exactVal = analyticsLink.getAttribute('data-xf-view-count-value')
    if (exactVal !== null && /^\d+$/.test(exactVal)) {
      return Number.parseInt(exactVal, 10)
    }

    // 优先检查 aria-label
    const ariaLabel = analyticsLink.getAttribute('aria-label')
    if (ariaLabel) {
      const parsed = parseNumberWithSuffix(ariaLabel)
      if (parsed !== null) return parsed
    }

    // 排除扩展注入徽章与 X 数字过渡动画中的旧数字节点，避免拼接误读。
    const text = readNativeAnalyticsText(analyticsLink)
    if (text) {
      const parsed = parseNumberWithSuffix(text)
      if (parsed !== null) return parsed
    }
  }

  if (knownAnalyticsLink) return null

  // 备选方案：在 article 内部查找可能显示 Views 的链接元素
  const statusLinks = article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]')
  for (const link of Array.from(statusLinks)) {
    if (!belongsToArticle(link, article)) continue
    const aria = link.getAttribute('aria-label') || ''
    if (aria.includes('View') || aria.includes('view') || aria.includes('浏览') || aria.includes('查看')) {
      const parsed = parseNumberWithSuffix(aria)
      if (parsed !== null) return parsed
    }
    const clone = link.cloneNode(true) as HTMLElement
    clone.querySelectorAll(INJECTED_BADGE_SELECTOR).forEach((badge) => badge.remove())
    const fullText = clone.textContent || ''
    if (fullText.includes('View') || fullText.includes('view') || fullText.includes('浏览') || fullText.includes('查看')) {
      const transitionEl = clone.querySelector<HTMLElement>('[data-testid="app-text-transition-container"]')
      const parsed = parseNumberWithSuffix(transitionEl ? transitionEl.textContent || '' : fullText)
      if (parsed !== null) return parsed
    }
  }

  // 列表页无原生曝光链接时，直接回退到 MAIN world 拦截器标注的精确曝光数
  const annotatedViews = article.getAttribute('data-xf-view-count')
  if (annotatedViews !== null && /^\d+$/.test(annotatedViews)) {
    const annotatedId = article.getAttribute('data-xf-view-tweet-id')
    if (annotatedId) {
      const ownerIds = getTweetViewOwnerIds(article)
      if (ownerIds.length > 0 && !ownerIds.includes(annotatedId)) {
        return null
      }
    }
    return Number.parseInt(annotatedViews, 10)
  }

  return null
}

/**
 * 从 article[data-testid="tweet"] 中提取发布时间戳 (ms)
 * 长文详情缺少本帖时间时，从本帖的 Snowflake ID（包含发帖时间的编号）还原。
 */
export function extractTweetPublishTime(article: HTMLElement, detailStatusId?: string): number | null {
  if (detailStatusId && !/^[1-9]\d{17,18}$/.test(detailStatusId)) return null
  // 本帖的时间包在指向帖子的链接里；跳过嵌套引用帖与正文内的时间节点
  const timeEl = detailStatusId
    ? article.querySelector(`a[href$="/status/${detailStatusId}"] time[datetime]`)
    : queryOwnFirst(article, 'a[href*="/status/"] time[datetime]') ||
      queryOwnFirst(article, 'time[datetime]')
  const ts = Date.parse(timeEl?.getAttribute('datetime') || '')
  if (!Number.isNaN(ts)) return ts

  if (!detailStatusId) return extractTweetTime(article)
  const twitterEpochMs = 1288834974657
  return Number(BigInt(detailStatusId) >> 22n) + twitterEpochMs
}

/**
 * 计算推文的每小时流速 (Views / hour)
 */
export function calculateTweetVelocity(
  views: number,
  publishTimeMs: number,
  nowMs: number = Date.now(),
): number {
  if (views <= 0 || publishTimeMs <= 0) return 0
  const elapsedMs = Math.max(nowMs - publishTimeMs, 1000)
  const elapsedHours = elapsedMs / (1000 * 60 * 60)
  // 避免刚发出的推文（如 30 秒内有 5 次浏览）暴增极值：限制最小时间为 1 分钟 (1/60 小时)
  const effectiveHours = Math.max(elapsedHours, 1 / 60)
  return Math.round(views / effectiveHours)
}

/**
 * 根据阈值判断推文流速分类
 */
export function classifyTweetVelocity(
  viewsPerHour: number,
  potentialThreshold: number = 1000,
  viralThreshold: number = 10000,
): TweetVelocityCategory {
  if (viewsPerHour >= viralThreshold) return 'viral'
  if (viewsPerHour >= potentialThreshold) return 'potential'
  return 'normal'
}

/**
 * 格式化每小时流速显示文本
 * 中文：500 -> "500/h", 1200 -> "1.2k/h", 15800 -> "1.6万/h"
 * 其他语言：15800 -> "15.8k/h", 1200000 -> "1.2m/h"
 */
export function formatVelocityBadge(viewsPerHour: number, locale = 'zh-CN'): string {
  if (viewsPerHour >= 10000 && locale.startsWith('zh')) {
    const wan = (viewsPerHour / 10000).toFixed(1).replace(/\.0$/, '')
    return `${wan}万/h`
  }
  if (viewsPerHour >= 1000000) {
    const m = (viewsPerHour / 1000000).toFixed(1).replace(/\.0$/, '')
    return `${m}m/h`
  }
  if (viewsPerHour >= 1000) {
    const k = (viewsPerHour / 1000).toFixed(1).replace(/\.0$/, '')
    return `${k}k/h`
  }
  return `${viewsPerHour}/h`
}

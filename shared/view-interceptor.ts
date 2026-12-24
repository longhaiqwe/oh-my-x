import { getTweetSection } from './x-dom'
/**
 * 推文/长文曝光量（views）拦截、归属识别与格式化纯逻辑
 * 供 MAIN world 拦截器、isolated world 内容脚本及单元测试共用。
 */

const STATUS_OR_ARTICLE_ID_RE = /\/(?:status|article)\/(\d+)/
const STATUS_PATH_RE = /^(\/[^/]+\/status\/\d+)(?:\/|$)/
const ARTICLE_PATH_RE = /^\/[^/]+\/article\/(\d+)\/?$/
const TWEET_SELECTOR = 'article[data-testid="tweet"]'
const ARTICLE_READER_SELECTOR = '[data-testid="twitterArticleReadView"]'

/**
 * 这些区域里的链接属于嵌套内容，不是当前推文自己的 ID：
 * 嵌套推文卡片、引用推文卡片、推文正文、长文正文。
 */
const NESTED_CONTENT_SELECTOR = [
  TWEET_SELECTOR,
  'div[role="link"]',
  '[data-testid="tweetText"]',
  '[data-testid="twitterArticleRichTextView"]',
].join(', ')

/**
 * 安全解析原始曝光数值（支持数字和纯数字/千分位字符串）
 */
export function parseViewCountValue(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null
    return Math.round(raw)
  }
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/,/g, '')
    if (!/^\d+$/.test(cleaned)) return null
    const parsed = Number.parseInt(cleaned, 10)
    if (!Number.isSafeInteger(parsed) || parsed < 0) return null
    return parsed
  }
  return null
}

/**
 * 从单个推文对象节点读取曝光数（兼容 GraphQL 与 React Fiber 字段形态）
 */
export function readViewCountFromTweetNode(node: any): number | null {
  if (!node || typeof node !== 'object') return null

  const candidates = [
    node.views?.count,
    node.views?.view_count,
    node.views?.viewCount,
    node.legacy?.views?.count,
    node.view_count,
    node.viewCount,
    node.legacy?.view_count,
    node.ext_views?.count,
  ]

  for (const candidate of candidates) {
    const parsed = parseViewCountValue(candidate)
    if (parsed !== null) return parsed
  }
  return null
}

function harvestViewsFromTweetResult(resultObj: any, out: Record<string, number>) {
  if (!resultObj || typeof resultObj !== 'object') return

  const tweet =
    resultObj.tweet ||
    resultObj.tweet_results?.result?.tweet ||
    resultObj.tweet_results?.result ||
    resultObj
  const restId = tweet.rest_id || tweet.id_str || tweet.legacy?.id_str || (typeof tweet.id === 'string' ? tweet.id : undefined)

  const count = readViewCountFromTweetNode(tweet)

  const rawArticle =
    tweet.article?.article_results?.result ||
    tweet.article ||
    tweet.article_results?.result ||
    resultObj.article?.article_results?.result ||
    resultObj.article ||
    resultObj.article_results?.result

  let articleId: string | undefined
  let articleCount: number | null = null
  if (rawArticle && typeof rawArticle === 'object') {
    const realArticle = rawArticle.article_results?.result || rawArticle
    articleId = realArticle.rest_id || (typeof realArticle.id === 'string' ? realArticle.id : undefined)
    articleCount = readViewCountFromTweetNode(realArticle)
  }

  const finalCount = count !== null ? count : articleCount

  if (finalCount !== null) {
    if (typeof restId === 'string' && /^\d+$/.test(restId)) {
      out[restId] = finalCount
    }
    if (typeof articleId === 'string' && /^\d+$/.test(articleId)) {
      out[articleId] = finalCount
    }
    if (typeof tweet.article?.rest_id === 'string' && /^\d+$/.test(tweet.article.rest_id)) {
      out[tweet.article.rest_id] = finalCount
    }
    if (typeof tweet.article?.article_results?.result?.rest_id === 'string' && /^\d+$/.test(tweet.article.article_results.result.rest_id)) {
      out[tweet.article.article_results.result.rest_id] = finalCount
    }
  }

  if (tweet.legacy?.retweeted_status_result?.result) {
    harvestViewsFromTweetResult(tweet.legacy.retweeted_status_result.result, out)
  }
  if (tweet.retweeted_status_result?.result) {
    harvestViewsFromTweetResult(tweet.retweeted_status_result.result, out)
  }
  if (tweet.quoted_status_result?.result) {
    harvestViewsFromTweetResult(tweet.quoted_status_result.result, out)
  }
}

/**
 * 从 X GraphQL 响应提取推文/长文 ID 到曝光数的映射。
 * 先快扫 instructions，再做剪枝递归兜底，避开无关大字段。
 */
export function extractViewMetrics(data: unknown): Record<string, number> {
  const result: Record<string, number> = {}
  if (!data || typeof data !== 'object') return result

  // 1. Fast path: 广度优先扫描 instructions
  const queue: any[] = [data]
  const seenObjects = new Set<unknown>()
  const instructionArrays: any[][] = []

  let searchBudget = 500
  while (queue.length > 0 && searchBudget-- > 0) {
    const curr = queue.shift()
    if (!curr || typeof curr !== 'object' || seenObjects.has(curr)) continue
    seenObjects.add(curr)

    if (Array.isArray(curr.instructions)) {
      instructionArrays.push(curr.instructions)
    }

    for (const [k, v] of Object.entries(curr)) {
      if (
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        k !== 'core' &&
        k !== 'profile_image_shape' &&
        k !== 'description'
      ) {
        queue.push(v)
      }
    }
  }

  for (const instructions of instructionArrays) {
    for (const inst of instructions) {
      const entries = inst.entries || (inst.entry ? [inst.entry] : null) || inst.moduleItems
      if (Array.isArray(entries)) {
        for (const entry of entries) {
          const itemContent = entry?.content?.itemContent || entry?.item?.itemContent
          if (itemContent?.tweet_results?.result) {
            harvestViewsFromTweetResult(itemContent.tweet_results.result, result)
          }
          if (itemContent?.article_results?.result) {
            harvestViewsFromTweetResult(itemContent.article_results.result, result)
          }
          const items = entry?.content?.items
          if (Array.isArray(items)) {
            for (const item of items) {
              const subContent = item?.item?.itemContent
              if (subContent?.tweet_results?.result) {
                harvestViewsFromTweetResult(subContent.tweet_results.result, result)
              }
              if (subContent?.article_results?.result) {
                harvestViewsFromTweetResult(subContent.article_results.result, result)
              }
            }
          }
        }
      }
    }
  }

  // 2. 剪枝兜底遍历
  const seen = new Set<unknown>()
  let budget = 80000

  const PRUNED_KEYS = new Set([
    'core',
    'profile_image_shape',
    'affiliates_highlighted_label',
    'description',
    'video_info',
    'features',
    'quick_promote_eligibility',
  ])

  const walk = (node: unknown) => {
    if (budget <= 0 || !node || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    budget--

    if (Array.isArray(node)) {
      for (const item of node) walk(item)
      return
    }

    const obj = node as Record<string, any>
    harvestViewsFromTweetResult(obj, result)

    for (const [k, val] of Object.entries(obj)) {
      if (val && typeof val === 'object' && !PRUNED_KEYS.has(k)) {
        walk(val)
      }
    }
  }

  walk(data)
  return result
}

function belongsToTweetContainer(el: Element, container: Element): boolean {
  const boundary = el.closest(NESTED_CONTENT_SELECTOR)
  return !boundary || boundary.contains(container)
}

/**
 * 提取推文卡片自身所属的 status/article ID 候选列表，
 * 跳过引用推文、推文正文链接与长文正文内嵌入的帖子链接。
 */
export function getTweetViewOwnerIds(article: Element, pathname?: string): string[] {
  const semantic = getTweetSection(article, 'time')
  const canonical = article.getAttribute('data-href') || semantic?.closest('a')?.getAttribute('href') ||
    semantic?.querySelector('a')?.getAttribute('href')
  const canonicalId = canonical?.match(STATUS_OR_ARTICLE_ID_RE)?.[1]
  if (canonicalId) return [canonicalId]
  const ids: string[] = []

  const isReader =
    article.matches(ARTICLE_READER_SELECTOR) ||
    Boolean(article.querySelector(ARTICLE_READER_SELECTOR))
  const articlePathId = pathname?.match(ARTICLE_PATH_RE)?.[1]
  if (articlePathId && isReader) ids.push(articlePathId)

  const addFrom = (el: Element | null | undefined) => {
    if (!el || !belongsToTweetContainer(el, article)) return
    const match = (el.getAttribute('href') || '').match(STATUS_OR_ARTICLE_ID_RE)
    if (match && !ids.includes(match[1])) ids.push(match[1])
  }

  // 1. 优先读本帖时间链接（转发卡片上它同样指向被转发的原帖 ID）
  article.querySelectorAll('time').forEach((time) => {
    if (belongsToTweetContainer(time, article)) addFrom(time.closest('a'))
  })

  // 2. 操作栏内的推文链接（若有）
  article.querySelectorAll('[role="group"] a[href*="/status/"]').forEach(addFrom)

  // 3. 卡片内其余非嵌套的 /status/ 或 /article/ 链接
  article.querySelectorAll('a[href*="/status/"], a[href*="/article/"]').forEach(addFrom)

  if (ids.length === 0 && pathname) {
    const match = pathname.match(STATUS_OR_ARTICLE_ID_RE)
    if (match) ids.push(match[1])
  }

  return ids
}

/**
 * 提取推文分析页链接（/<handle>/status/<id>/analytics），跳过嵌套引用帖。
 */
export function getTweetAnalyticsHref(article: Element, fallbackStatusId?: string): string | null {
  const canonicalPath = article.getAttribute('data-href')?.match(STATUS_PATH_RE)?.[1]
  if (canonicalPath) return `${canonicalPath}/analytics`
  const extractPath = (el: Element | null | undefined): string | null => {
    if (!el || !belongsToTweetContainer(el, article)) return null
    const href = el.getAttribute('href') || ''
    const match = href.match(STATUS_PATH_RE)
    return match ? `${match[1]}/analytics` : null
  }

  for (const time of Array.from(article.querySelectorAll('time'))) {
    if (!belongsToTweetContainer(time, article)) continue
    const path = extractPath(time.closest('a'))
    if (path) return path
  }

  for (const link of Array.from(article.querySelectorAll('a[href*="/status/"]'))) {
    const path = extractPath(link)
    if (path) return path
  }

  if (fallbackStatusId && /^\d+$/.test(fallbackStatusId)) {
    return `/i/status/${fallbackStatusId}/analytics`
  }

  return null
}

/**
 * 按 X 原生风格格式化曝光量：
 * - <= 0：返回空字符串（与 X 原生交互按钮 0 值不显数字保持一致）
 * - 中文：< 10,000 千分位展示；>= 10,000 用「万 / 亿」
 * - 英文及其他：< 1,000 原样展示；>= 1,000 用「K / M / B」
 */
export function formatViewCount(count: number, locale = 'zh-CN'): string {
  if (!count || count <= 0 || !Number.isFinite(count)) return ''

  if (locale.startsWith('zh')) {
    if (count < 10000) {
      return count.toLocaleString('zh-CN')
    }
    const wan = count / 10000
    if (wan >= 10000) {
      return `${(wan / 10000).toFixed(1).replace(/\.0$/, '')}亿`
    }
    return `${wan.toFixed(1).replace(/\.0$/, '')}万`
  }

  if (count < 1000) {
    return String(Math.round(count))
  }
  const k = count / 1000
  if (k < 1000) {
    return `${k.toFixed(1).replace(/\.0$/, '')}K`
  }
  const m = k / 1000
  if (m < 1000) {
    return `${m.toFixed(1).replace(/\.0$/, '')}M`
  }
  return `${(m / 1000).toFixed(1).replace(/\.0$/, '')}B`
}

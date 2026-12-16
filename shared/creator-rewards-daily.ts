/**
 * 原创内容奖励计划的每日数据：
 * - 奖励计划接口在进度阶段返回「过去 90 天累计的已验证首页时间线曝光」一个数，没有历史，
 *   所以每天记一次，相邻两天相减得到奖励进度净变化（包含到期移出与平台修正）。
 * - 申请阶段与已启用的收益面板分别记录页面状态，不据此补写曝光快照。
 * - 整体曝光和蓝 V 曝光来自账号分析页的 accountOverviewDailyQuery，按 UTC 日返回。
 */
import {
  KeyCreatorRewardsHistory,
  KeyCreatorRewardsStats,
  KeyCreatorRewardsPageState,
} from '../storage-keys'
import { isCreatorRewardsStale, parseCreatorRewardsPageState, type CreatorRewardsStats, type CreatorRewardsObservation, type CreatorRewardsPageState } from './creator-rewards'

/** 日期（UTC，YYYY-MM-DD）→ 截至当天结束的 90 天累计曝光 */
export type RewardsHistory = Record<string, number>

/** 账号分析里一天的曝光：全部，以及其中蓝 V 用户看到的部分 */
export interface DailyImpressions {
  total: number
  verified: number
}

export interface ImpressionsDailyCache {
  days: Record<string, DailyImpressions>
  updatedAt: number
  /** 已向 X 请求过的最早 UTC 日期（YYYY-MM-DD），用于区分「真实 0 曝光未返回」与「尚未拉取」 */
  coveredFrom?: string
}

export interface DailyConversionRow {
  date: string
  total: number | null
  verified: number | null
  /** 奖励进度净变化 = 当天累计 − 前一天累计；不是当天新增合格曝光，缺任一天时为 null */
  counted: number | null
}

const DAY_MS = 24 * 60 * 60 * 1000
/** 每天 UTC 02:30（北京时间 10:30）开始记录昨日累计，与 isCreatorRewardsStale 的分界一致 */
const REWARDS_REFRESH_OFFSET_MS = (2 * 60 + 30) * 60 * 1000
/** 留 120 天：超过 90 天后可用来推算移出统计窗口的那一天 */
const REWARDS_HISTORY_LIMIT = 120
const IMPRESSIONS_CACHE_LIMIT = 120

export const ACCOUNT_OVERVIEW_OPERATION = 'accountOverviewDailyQuery'
/** 2026-11-09 在 x.com/i/account_analytics 验证的接口编号；X 换编号后由页面拦截器记下新的 */
export const FALLBACK_ACCOUNT_OVERVIEW_QUERY_ID = 'sklI2pXJvdvnG7seZKtivg'

export function utcDateKey(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10)
}

export function shiftDateKey(dateKey: string, days: number): string {
  return utcDateKey(Date.parse(`${dateKey}T00:00:00Z`) + days * DAY_MS)
}

/**
 * 按插件的刷新节点，现在应已有哪一天的累计数（用于判断是否需要补取）。
 * 这是本地刷新策略，不是 X 提供的数据日期；节点前的新读数不能据此回填前天。
 */
export function rewardsDataDate(updatedAt: number): string {
  return utcDateKey(updatedAt - REWARDS_REFRESH_OFFSET_MS - DAY_MS)
}

/** 节点后记下昨日累计。读数和前一天相同时视为 X 还没更新，不记 */
export function addRewardsSnapshot(
  history: RewardsHistory,
  impressionsCount: number,
  updatedAt: number,
): RewardsHistory {
  if (!(impressionsCount > 0) || !(updatedAt > 0)) return history
  // X 可能在 02:30 前已更新（2026-10-23 实测 02:23 已变）。此时无法确定
  // 读数所属日期，只更新总进度，等节点后重新读取，避免覆盖前天并吞掉昨天的增量。
  if (updatedAt % DAY_MS < REWARDS_REFRESH_OFFSET_MS) return history
  const date = rewardsDataDate(updatedAt)
  if (history[shiftDateKey(date, -1)] === impressionsCount) return history
  if (history[date] === impressionsCount) return history

  const next: RewardsHistory = { ...history, [date]: impressionsCount }
  const dates = Object.keys(next).sort()
  for (const old of dates.slice(0, Math.max(0, dates.length - REWARDS_HISTORY_LIMIT))) {
    delete next[old]
  }
  return next
}

/** 现在应该已有哪一天的累计数；记录里没有就需要再取一次 */
export function isRewardsHistoryMissingToday(history: RewardsHistory, now = Date.now()): boolean {
  return history[rewardsDataDate(now)] === undefined
}

/**
 * 账号分析还没有昨天（UTC）的数据，需要再取。
 * 账号分析出前一天的数比奖励计划晚：2026-10-20 实测 UTC 02:52（北京 10:52）只到前天，10-18 的 UTC 06:35 已有前一天。
 */
export function isImpressionsMissingYesterday(cache: ImpressionsDailyCache | null, now = Date.now()): boolean {
  return !cache?.days[shiftDateKey(utcDateKey(now), -1)]
}

/** 后台缺数据时的补取间隔。后台每次启动都会检查（每分钟的闹钟会唤醒后台），不限制就会每分钟请求一次 */
export const AUTO_RETRY_INTERVAL_MS = 10 * 60 * 1000

function isAutoRetryDue(lastFetchedAt: number | undefined, now: number): boolean {
  return !lastFetchedAt || now - lastFetchedAt >= AUTO_RETRY_INTERVAL_MS
}

/**
 * 后台检查时要取什么：
 * - 过了刷新节点还没读过：奖励计划和账号分析一起取
 * - 已读过但还没记到当天累计（X 更新晚了）：距上次读取满 10 分钟再一起取
 * - 账号分析缺昨天：距上次读取满 10 分钟再取账号分析
 */
export function pickCreatorRewardsAutoRefresh(
  rewardsUpdatedAt: number | undefined,
  history: RewardsHistory,
  impressions: ImpressionsDailyCache | null,
  now = Date.now(),
  pageState: CreatorRewardsPageState | null = null,
): 'all' | 'impressions' | null {
  if (pageState && pageState.stage !== 'tracking') {
    if (isCreatorRewardsStale(pageState.updatedAt, now)) return 'all'
    return isImpressionsMissingYesterday(impressions, now) && isAutoRetryDue(impressions?.updatedAt, now) ? 'impressions' : null
  }
  if (isCreatorRewardsStale(rewardsUpdatedAt, now)) return 'all'
  if (isRewardsHistoryMissingToday(history, now) && isAutoRetryDue(rewardsUpdatedAt, now)) return 'all'
  if (isImpressionsMissingYesterday(impressions, now) && isAutoRetryDue(impressions?.updatedAt, now)) return 'impressions'
  return null
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/

export function parseRewardsHistory(raw: unknown): RewardsHistory {
  const obj = parseJsonObject(raw)
  const history: RewardsHistory = {}
  if (!obj) return history
  for (const [date, count] of Object.entries(obj)) {
    if (DATE_KEY.test(date) && typeof count === 'number' && count > 0) history[date] = count
  }
  return history
}

export function parseImpressionsCache(raw: unknown): ImpressionsDailyCache | null {
  const obj = parseJsonObject(raw)
  if (!obj || typeof obj.updatedAt !== 'number') return null
  const daysObj = parseJsonObject(obj.days) ?? {}
  const days: Record<string, DailyImpressions> = {}
  for (const [date, value] of Object.entries(daysObj)) {
    const day = value as Partial<DailyImpressions>
    if (DATE_KEY.test(date) && typeof day?.total === 'number' && typeof day?.verified === 'number') {
      days[date] = { total: day.total, verified: day.verified }
    }
  }
  const coveredFrom = typeof obj.coveredFrom === 'string' && DATE_KEY.test(obj.coveredFrom) ? obj.coveredFrom : undefined
  return { days, updatedAt: obj.updatedAt, ...(coveredFrom && { coveredFrom }) }
}

/** 合并新取到的天数，只留最近 120 条日记录，并维护已拉取覆盖的最早日期 */
export function mergeImpressionsDays(
  previous: ImpressionsDailyCache | null,
  fresh: Record<string, DailyImpressions>,
  updatedAt: number,
  requestedFrom?: string,
): ImpressionsDailyCache {
  const days = { ...(previous?.days ?? {}), ...fresh }
  const dates = Object.keys(days).sort()
  const overflow = Math.max(0, dates.length - IMPRESSIONS_CACHE_LIMIT)
  for (const old of dates.slice(0, overflow)) {
    delete days[old]
  }
  const candidates = [previous?.coveredFrom, requestedFrom].filter(
    (d): d is string => typeof d === 'string' && DATE_KEY.test(d),
  )
  let coveredFrom = candidates.length ? candidates.sort()[0] : undefined
  // 如果超出 120 条被裁剪，覆盖起点不能早于仍保留的最早日期
  if (coveredFrom && overflow > 0) {
    const oldestKept = dates[overflow]
    if (oldestKept && coveredFrom < oldestKept) coveredFrom = oldestKept
  }
  return { days, updatedAt, ...(coveredFrom && { coveredFrom }) }
}

/** 默认请求最近 14 天（含今天）；历史看板请求 91 天，覆盖昨天为止的 90 天 */
export function buildAccountOverviewVariables(now = Date.now(), days = 14) {
  const count = Math.max(1, Math.min(91, Math.trunc(days) || 14))
  const todayStart = Date.parse(`${utcDateKey(now)}T00:00:00Z`)
  const to = todayStart + DAY_MS
  const from = to - count * DAY_MS
  const prevFrom = from - count * DAY_MS
  const iso = (t: number) => new Date(t).toISOString()
  return {
    // 2026-11-09 实测：缺此必填变量会返回 GRAPHQL_VALIDATION_FAILED（HTTP 422）。
    include_previous: true,
    current_from: from,
    current_from_iso: iso(from),
    current_to: to,
    current_to_iso: iso(to),
    prev_from: prevFrom,
    prev_from_iso: iso(prevFrom),
    prev_to: from,
    prev_to_iso: iso(from),
    backfill_from: to - 2 * DAY_MS,
    backfill_to: to,
    show_realtime_active_followers: false,
    show_verified_followers: true,
  }
}

interface TimeSeriesPoint {
  count?: number | string
  engagement_type?: string
  is_engaging_user_verified?: string | boolean
  timestamp?: number | string
}

/** 从 accountOverviewDailyQuery 响应里按天汇总曝光（engagement_type = Displayed） */
export function parseAccountOverviewDaily(json: unknown): Record<string, DailyImpressions> | null {
  const series = (json as any)?.data?.viewer_v2?.user_results?.result?.current_time_series
  if (!Array.isArray(series)) return null
  const days: Record<string, DailyImpressions> = {}
  for (const point of series as TimeSeriesPoint[]) {
    if (point?.engagement_type !== 'Displayed') continue
    const count = Number(point.count)
    const timestamp = Number(point.timestamp)
    if (!Number.isFinite(count) || !Number.isFinite(timestamp)) continue
    const date = utcDateKey(timestamp)
    const day = (days[date] ??= { total: 0, verified: 0 })
    day.total += count
    if (point.is_engaging_user_verified === true || point.is_engaging_user_verified === 'true') {
      day.verified += count
    }
  }
  return days
}

/** 截至 endDate 的连续 count 天，每天三个数 */
export function buildDailyConversion(
  history: RewardsHistory,
  impressions: Record<string, DailyImpressions>,
  endDate: string,
  count = 7,
): DailyConversionRow[] {
  const rows: DailyConversionRow[] = []
  for (let offset = count - 1; offset >= 0; offset--) {
    const date = shiftDateKey(endDate, -offset)
    const current = history[date]
    const previous = history[shiftDateKey(date, -1)]
    const day = impressions[date]
    rows.push({
      date,
      total: day ? day.total : null,
      verified: day ? day.verified : null,
      counted: current !== undefined && previous !== undefined ? current - previous : null,
    })
  }
  return rows
}

interface StorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
}

/** 未识别的响应不进入本函数；只有进度响应才生成曝光读数或每日快照。 */
export async function persistCreatorRewardsObservation(
  observation: CreatorRewardsObservation,
  storage: StorageArea = browser.storage.local as unknown as StorageArea,
): Promise<void> {
  const stored = await storage.get(KeyCreatorRewardsPageState)
  const previous = parseCreatorRewardsPageState(stored[KeyCreatorRewardsPageState])
  const updatedAt = observation.kind === 'progress' ? observation.stats.updatedAt : observation.updatedAt
  if (previous && previous.updatedAt > updatedAt) return
  let state: CreatorRewardsPageState
  if (observation.kind === 'active') {
    const { kind, ...payout } = observation
    state = { ...payout, stage: kind }
  } else {
    if (observation.kind === 'progress') await persistCreatorRewardsStats(observation.stats, storage)
    state = { stage: observation.kind === 'progress' ? 'tracking' : observation.kind, updatedAt }
  }
  await storage.set({ [KeyCreatorRewardsPageState]: JSON.stringify(state) })
}

/** 保存最新读数，并记入每日历史。拦截器、页面扫描、后台请求都走这里 */
export async function persistCreatorRewardsStats(
  stats: CreatorRewardsStats,
  storage: StorageArea = browser.storage.local as unknown as StorageArea,
): Promise<RewardsHistory> {
  const stored = await storage.get(KeyCreatorRewardsHistory)
  const previous = parseRewardsHistory(stored[KeyCreatorRewardsHistory])
  const history = addRewardsSnapshot(previous, stats.impressionsCount, stats.updatedAt)
  const items: Record<string, unknown> = { [KeyCreatorRewardsStats]: JSON.stringify(stats) }
  if (history !== previous) items[KeyCreatorRewardsHistory] = JSON.stringify(history)
  await storage.set(items)
  return history
}

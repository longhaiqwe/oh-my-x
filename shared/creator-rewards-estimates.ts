/**
 * 原创内容奖励发薪周期（Pay period）聚合、按上期蓝 V 曝光比例推算与实发误差对比。
 *
 * 周期边界核对自 X 账号分析前端（2026-12-16 实测）：
 * - 锚点：2024-11-05（UTC 周二，周期结束日）
 * - 每 14 天一个周期：UTC 周三 00:00 至下下周二 23:59
 * - 发放日：通常为周期结束日（周二）后第 3 天（周五）
 * - 最低发放门槛：$30（3000 美分），不满不累计至下期
 */
import { shiftDateKey, utcDateKey, type DailyImpressions } from './creator-rewards-daily'
import type { CreatorRewardsOfficialPayout } from './creator-rewards'

const DAY_MS = 24 * 60 * 60 * 1000
/** X 账号分析 Pay period 锚点（UTC 周二，发薪周期结束日） */
export const PAY_PERIOD_ANCHOR_DATE = '2024-11-05'
export const PAY_PERIOD_DAYS = 14
export const PAYOUT_DELAY_DAYS = 3
/** X 规则：最低发放金额 $30，不满不累计 */
export const MIN_PAYOUT_CENTS = 3000

export interface PayPeriodWindow {
  /** 周期首日（UTC 周三，YYYY-MM-DD） */
  start: string
  /** 周期末日（UTC 下下周二，YYYY-MM-DD） */
  end: string
  /** 预计发放日（UTC 周期末日 + 3 天，周五） */
  payoutDate: string
}

export interface OfficialPayoutEntry {
  payoutDate: string
  amountCents: number
  periodStart: string
  periodEnd: string
}

export interface PeriodEstimateSnapshot {
  periodStart: string
  periodEnd: string
  payoutDate: string
  estimatedCents: number
  verifiedImpressions: number
  recordedDays: number
  baselinePeriodStart: string
  baselineAmountCents: number
  baselineVerified: number
  updatedAt: number
  /** 该期收到实发金额后冻结，供长期误差对比 */
  frozen?: boolean
}

export interface PayoutBaseline {
  periodStart: string
  periodEnd: string
  payoutDate: string
  amountCents: number
  verifiedImpressions: number
  recordedDays: number
  /** 每 1,000 次蓝 V 曝光对应的美分数（浮点精度，用于推算） */
  ratePerThousandCents: number
  isPartial: boolean
}

export interface YesterdayEstimate {
  date: string
  verifiedImpressions: number
  totalImpressions: number
  estimatedCents: number | null
}

export type PayoutPeriodStatus = 'current' | 'pending' | 'paid'

export interface PayoutPeriodRow {
  periodStart: string
  periodEnd: string
  payoutDate: string
  status: PayoutPeriodStatus
  totalImpressions: number | null
  verifiedImpressions: number | null
  recordedDays: number
  /** 截至统计截止日应有的天数（已结束周期为 14，进行中周期为 0..13） */
  expectedDays: number
  estimatedCents: number | null
  actualCents: number | null
  diffCents: number | null
  diffPercent: number | null
  /** 实际千次蓝 V 曝光单价（美分，仅已实发且有蓝 V 曝光时计算） */
  ratePerThousandCents: number | null
  belowMinPayout: boolean
  estimateSource: 'snapshot' | 'backfilled' | 'live' | null
}

export interface RewardsPayoutOverview {
  baseline: PayoutBaseline | null
  pendingPeriod: PayoutPeriodRow | null
  currentPeriod: PayoutPeriodRow
  yesterday: YesterdayEstimate | null
  periods: PayoutPeriodRow[]
  emptyReason: 'no_payouts' | 'missing_impressions' | null
}

const ANCHOR_MS = Date.parse(`${PAY_PERIOD_ANCHOR_DATE}T00:00:00Z`)

function dateToMs(dateKey: string): number {
  return Date.parse(`${dateKey}T00:00:00Z`)
}

function daysInclusive(start: string, end: string): number {
  if (end < start) return 0
  return Math.round((dateToMs(end) - dateToMs(start)) / DAY_MS) + 1
}

/** 计算任意 UTC 日期所属的 14 天发薪周期 */
export function payPeriodForDate(dateKey: string): PayPeriodWindow {
  const ms = dateToMs(dateKey)
  const dow = new Date(ms).getUTCDay()
  // 周二为 2；找到当天或之后的最近一个周二
  const diffToTue = (2 - dow + 7) % 7
  const tueMs = ms + diffToTue * DAY_MS
  const daysDiff = Math.round(Math.abs(tueMs - ANCHOR_MS) / DAY_MS)
  const endMs = Math.floor(daysDiff / 7) % 2 === 0 ? tueMs : tueMs + 7 * DAY_MS
  const startMs = endMs - (PAY_PERIOD_DAYS - 1) * DAY_MS
  const start = utcDateKey(startMs)
  const end = utcDateKey(endMs)
  return { start, end, payoutDate: shiftDateKey(end, PAYOUT_DELAY_DAYS) }
}

/** 偏移若干个发薪周期 */
export function shiftPayPeriod(period: PayPeriodWindow, deltaPeriods: number): PayPeriodWindow {
  const start = shiftDateKey(period.start, deltaPeriods * PAY_PERIOD_DAYS)
  const end = shiftDateKey(period.end, deltaPeriods * PAY_PERIOD_DAYS)
  return { start, end, payoutDate: shiftDateKey(end, PAYOUT_DELAY_DAYS) }
}

/**
 * 由发放日反推对应的已结束发薪周期。
 * 取严格早于发放日的最近一个周期结束日（周二），兼容节假日提前或顺延 1–6 天发放。
 */
export function payPeriodForPayoutDate(payoutDate: string): PayPeriodWindow {
  const dayBefore = shiftDateKey(payoutDate, -1)
  const containing = payPeriodForDate(dayBefore)
  if (containing.end < payoutDate) {
    return { ...containing, payoutDate }
  }
  const previous = shiftPayPeriod(containing, -1)
  return { ...previous, payoutDate }
}

/** 将 X 官方单笔付款记录转换为带发薪周期的账本条目，按周期合并并按发放日降序 */
export function toOfficialPayoutEntries(raw: CreatorRewardsOfficialPayout[]): OfficialPayoutEntry[] {
  const byPeriod = new Map<string, OfficialPayoutEntry>()
  const sorted = [...raw].sort((a, b) => b.payoutDate.localeCompare(a.payoutDate))
  for (const item of sorted) {
    if (!Number.isSafeInteger(item.amountCents) || item.amountCents <= 0) continue
    const period = payPeriodForPayoutDate(item.payoutDate)
    const existing = byPeriod.get(period.start)
    if (existing) {
      // 同周期若重复观测同一笔记录（日期相同）直接忽略；若确为不同日补发则合并金额。
      if (existing.payoutDate !== item.payoutDate) {
        existing.amountCents += item.amountCents
      }
    } else {
      byPeriod.set(period.start, {
        payoutDate: item.payoutDate,
        amountCents: item.amountCents,
        periodStart: period.start,
        periodEnd: period.end,
      })
    }
  }
  return [...byPeriod.values()].sort((a, b) => b.payoutDate.localeCompare(a.payoutDate))
}

/** 获取缓存中已有曝光数据的最新日期，用于区分「已覆盖历史日的真实 0 曝光」与「昨日数据尚未产出」 */
function latestImpressionDate(impressionsDays: Record<string, DailyImpressions>): string | undefined {
  let latest: string | undefined
  for (const date of Object.keys(impressionsDays)) {
    if (!latest || date > latest) latest = date
  }
  return latest
}

/** 汇总指定周期（可选截止到 cutoffDate）内的整体与蓝 V 曝光 */
export function summarizePeriodImpressions(
  impressionsDays: Record<string, DailyImpressions>,
  start: string,
  end: string,
  cutoffDate?: string,
  coveredFrom?: string,
): { total: number | null; verified: number | null; recordedDays: number; expectedDays: number } {
  const effectiveEnd = cutoffDate && cutoffDate < end ? cutoffDate : end
  const expectedDays = daysInclusive(start, effectiveEnd)
  if (expectedDays <= 0) {
    return { total: null, verified: null, recordedDays: 0, expectedDays: 0 }
  }
  let total = 0
  let verified = 0
  let recordedDays = 0
  for (let i = 0; i < expectedDays; i++) {
    const date = shiftDateKey(start, i)
    const day = impressionsDays[date]
    if (!day) continue
    recordedDays++
    total += day.total
    verified += day.verified
  }
  // X 接口对 0 曝光或未发帖日期不返回记录点：只要已请求区间的起点 <= 周期首日，
  // 且最新已出数日期 >= 周期统计末日，该区间内未返回的日期即为真实 0 曝光而非本地缺失。
  const latest = latestImpressionDate(impressionsDays)
  const fullyCovered = Boolean(coveredFrom && coveredFrom <= start && latest && latest >= effectiveEnd)
  if (fullyCovered) {
    return { total, verified, recordedDays: expectedDays, expectedDays }
  }
  return {
    total: recordedDays > 0 ? total : null,
    verified: recordedDays > 0 ? verified : null,
    recordedDays,
    expectedDays,
  }
}

function estimateCentsFromRate(verifiedImpressions: number | null, ratePerThousandCents: number): number | null {
  if (verifiedImpressions === null || verifiedImpressions < 0 || !(ratePerThousandCents > 0)) return null
  return Math.round((verifiedImpressions / 1000) * ratePerThousandCents)
}

/** 选取最近一期有实发金额且有蓝 V 曝光的周期作为比例基准（优先完整 14 天周期） */
export function selectPayoutBaseline(
  payouts: OfficialPayoutEntry[],
  impressionsDays: Record<string, DailyImpressions>,
  coveredFrom?: string,
): PayoutBaseline | null {
  const sorted = [...payouts].sort((a, b) => b.periodStart.localeCompare(a.periodStart))
  let fallback: PayoutBaseline | null = null

  for (const item of sorted) {
    if (item.amountCents <= 0) continue
    const summary = summarizePeriodImpressions(impressionsDays, item.periodStart, item.periodEnd, undefined, coveredFrom)
    if (summary.verified === null || summary.verified <= 0) continue
    const candidate: PayoutBaseline = {
      periodStart: item.periodStart,
      periodEnd: item.periodEnd,
      payoutDate: item.payoutDate,
      amountCents: item.amountCents,
      verifiedImpressions: summary.verified,
      recordedDays: summary.recordedDays,
      ratePerThousandCents: (item.amountCents * 1000) / summary.verified,
      isPartial: summary.recordedDays < PAY_PERIOD_DAYS,
    }
    if (!candidate.isPartial) return candidate
    fallback ??= candidate
  }
  return fallback
}

/** 构建发薪预估与历史误差总览（供弹窗卡片与独立看板共用） */
export function buildPayoutEstimateOverview(params: {
  payouts?: OfficialPayoutEntry[]
  impressionsDays?: Record<string, DailyImpressions>
  coveredFrom?: string
  estimates?: Record<string, PeriodEstimateSnapshot>
  nextPayoutDate?: string
  now?: number
}): RewardsPayoutOverview {
  const now = params.now ?? Date.now()
  const todayUtc = utcDateKey(now)
  const yesterdayUtc = shiftDateKey(todayUtc, -1)
  const impressionsDays = params.impressionsDays ?? {}
  const coveredFrom = params.coveredFrom
  const estimates = params.estimates ?? {}
  const payouts = [...(params.payouts ?? [])].sort((a, b) => b.periodStart.localeCompare(a.periodStart))
  const paidByStart = new Map(payouts.map(item => [item.periodStart, item]))

  const baseline = selectPayoutBaseline(payouts, impressionsDays, coveredFrom)
  const currentWindow = payPeriodForDate(todayUtc)
  const previousWindow = shiftPayPeriod(currentWindow, -1)

  // 判断是否存在已结束但尚未实发的待发放周期（例如 12/02–12/15 结束后、12/18 发放前）
  let pendingWindow: PayPeriodWindow | null = null
  if (!paidByStart.has(previousWindow.start)) {
    const nextPeriod = params.nextPayoutDate ? payPeriodForPayoutDate(params.nextPayoutDate) : null
    if (nextPeriod && nextPeriod.start === previousWindow.start) {
      pendingWindow = nextPeriod
    } else if (!params.nextPayoutDate && daysInclusive(previousWindow.end, todayUtc) <= 6) {
      pendingWindow = previousWindow
    }
  }

  // 构建待发放周期行
  let pendingPeriod: PayoutPeriodRow | null = null
  if (pendingWindow) {
    const summary = summarizePeriodImpressions(impressionsDays, pendingWindow.start, pendingWindow.end, undefined, coveredFrom)
    const estimatedCents = baseline ? estimateCentsFromRate(summary.verified, baseline.ratePerThousandCents) : null
    pendingPeriod = {
      periodStart: pendingWindow.start,
      periodEnd: pendingWindow.end,
      payoutDate: pendingWindow.payoutDate,
      status: 'pending',
      totalImpressions: summary.total,
      verifiedImpressions: summary.verified,
      recordedDays: summary.recordedDays,
      expectedDays: PAY_PERIOD_DAYS,
      estimatedCents,
      actualCents: null,
      diffCents: null,
      diffPercent: null,
      ratePerThousandCents: null,
      belowMinPayout: estimatedCents !== null && summary.recordedDays === PAY_PERIOD_DAYS && estimatedCents < MIN_PAYOUT_CENTS,
      estimateSource: estimatedCents !== null ? 'live' : null,
    }
  }

  // 构建当前进行中周期行（只统计截至昨日已结束日）
  const currentSummary = summarizePeriodImpressions(impressionsDays, currentWindow.start, currentWindow.end, yesterdayUtc, coveredFrom)
  const currentEstimated = baseline ? estimateCentsFromRate(currentSummary.verified, baseline.ratePerThousandCents) : null
  const currentPayoutDate = params.nextPayoutDate && payPeriodForPayoutDate(params.nextPayoutDate).start === currentWindow.start
    ? params.nextPayoutDate
    : currentWindow.payoutDate
  const currentPeriod: PayoutPeriodRow = {
    periodStart: currentWindow.start,
    periodEnd: currentWindow.end,
    payoutDate: currentPayoutDate,
    status: 'current',
    totalImpressions: currentSummary.total,
    verifiedImpressions: currentSummary.verified,
    recordedDays: currentSummary.recordedDays,
    expectedDays: currentSummary.expectedDays,
    estimatedCents: currentEstimated,
    actualCents: null,
    diffCents: null,
    diffPercent: null,
    ratePerThousandCents: null,
    belowMinPayout: false,
    estimateSource: currentEstimated !== null ? 'live' : null,
  }

  // 昨日折算
  const yDay = impressionsDays[yesterdayUtc]
  const yesterday: YesterdayEstimate | null = yDay
    ? {
        date: yesterdayUtc,
        verifiedImpressions: yDay.verified,
        totalImpressions: yDay.total,
        estimatedCents: baseline ? estimateCentsFromRate(yDay.verified, baseline.ratePerThousandCents) : null,
      }
    : null

  // 构建所有已实发周期行，并匹配冻结预估快照或按前一期回算误差
  const chronological = [...payouts].sort((a, b) => a.periodStart.localeCompare(b.periodStart))
  const paidRowsAsc: PayoutPeriodRow[] = []
  let prevPaidRate: number | null = null

  for (const item of chronological) {
    const summary = summarizePeriodImpressions(impressionsDays, item.periodStart, item.periodEnd, undefined, coveredFrom)
    const snapshot = estimates[item.periodStart]
    let estimatedCents: number | null = null
    let estimateSource: PayoutPeriodRow['estimateSource'] = null

    if (snapshot && Number.isFinite(snapshot.estimatedCents)) {
      estimatedCents = snapshot.estimatedCents
      estimateSource = 'snapshot'
    } else if (prevPaidRate !== null && summary.verified !== null && summary.verified > 0) {
      estimatedCents = estimateCentsFromRate(summary.verified, prevPaidRate)
      estimateSource = 'backfilled'
    }

    const diffCents = estimatedCents !== null ? item.amountCents - estimatedCents : null
    const diffPercent = estimatedCents !== null && estimatedCents > 0
      ? ((item.amountCents - estimatedCents) / estimatedCents) * 100
      : null
    const actualRate = summary.verified !== null && summary.verified > 0
      ? (item.amountCents * 1000) / summary.verified
      : null

    paidRowsAsc.push({
      periodStart: item.periodStart,
      periodEnd: item.periodEnd,
      payoutDate: item.payoutDate,
      status: 'paid',
      totalImpressions: summary.total,
      verifiedImpressions: summary.verified,
      recordedDays: summary.recordedDays,
      expectedDays: PAY_PERIOD_DAYS,
      estimatedCents,
      actualCents: item.amountCents,
      diffCents,
      diffPercent,
      ratePerThousandCents: actualRate,
      belowMinPayout: false,
      estimateSource,
    })

    if (actualRate !== null) prevPaidRate = actualRate
  }

  const periods: PayoutPeriodRow[] = [
    ...(currentPeriod.expectedDays > 0 || !pendingPeriod ? [currentPeriod] : []),
    ...(pendingPeriod ? [pendingPeriod] : []),
    ...paidRowsAsc.reverse(),
  ]

  const emptyReason: RewardsPayoutOverview['emptyReason'] = baseline
    ? null
    : payouts.length === 0 ? 'no_payouts' : 'missing_impressions'

  return { baseline, pendingPeriod, currentPeriod, yesterday, periods, emptyReason }
}

/**
 * 更新待持久化到账号账本中的各期预估快照：
 * - 已收到实发记录的周期：若已有快照则冻结，不再被覆盖；
 * - 未实发的待发放期与进行中周期：按当前基准单价更新预估快照。
 */
export function updatePeriodEstimateSnapshots(params: {
  existing?: Record<string, PeriodEstimateSnapshot>
  payouts: OfficialPayoutEntry[]
  impressionsDays: Record<string, DailyImpressions>
  coveredFrom?: string
  nextPayoutDate?: string
  now: number
}): Record<string, PeriodEstimateSnapshot> {
  const next: Record<string, PeriodEstimateSnapshot> = {}
  for (const [key, snap] of Object.entries(params.existing ?? {})) {
    next[key] = { ...snap }
  }

  const paidStarts = new Set(params.payouts.map(p => p.periodStart))
  for (const start of paidStarts) {
    if (next[start]) next[start] = { ...next[start], frozen: true }
  }

  const overview = buildPayoutEstimateOverview({
    payouts: params.payouts,
    impressionsDays: params.impressionsDays,
    coveredFrom: params.coveredFrom,
    estimates: next,
    nextPayoutDate: params.nextPayoutDate,
    now: params.now,
  })

  if (!overview.baseline) return next

  const candidates = [overview.pendingPeriod, overview.currentPeriod].filter(
    (row): row is PayoutPeriodRow => Boolean(row && row.estimatedCents !== null && row.verifiedImpressions !== null && row.recordedDays > 0),
  )

  for (const row of candidates) {
    if (paidStarts.has(row.periodStart) || next[row.periodStart]?.frozen) continue
    next[row.periodStart] = {
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      payoutDate: row.payoutDate,
      estimatedCents: row.estimatedCents!,
      verifiedImpressions: row.verifiedImpressions!,
      recordedDays: row.recordedDays,
      baselinePeriodStart: overview.baseline.periodStart,
      baselineAmountCents: overview.baseline.amountCents,
      baselineVerified: overview.baseline.verifiedImpressions,
      updatedAt: params.now,
    }
  }

  // 只保留最近 24 个周期（约一年）的快照，避免存储无限增长
  const keys = Object.keys(next).sort()
  for (const old of keys.slice(0, Math.max(0, keys.length - 24))) {
    delete next[old]
  }
  return next
}

/** 判断本地每日曝光缓存是否缺少计算基准或待发放期所需的数据（用于后台自动决定拉取 91 天还是 14 天） */
export function needsExtendedImpressionsHistory(params: {
  payouts?: OfficialPayoutEntry[]
  impressionsDays?: Record<string, DailyImpressions>
  coveredFrom?: string
  now?: number
}): boolean {
  const now = params.now ?? Date.now()
  const todayUtc = utcDateKey(now)
  const impressionsDays = params.impressionsDays ?? {}
  const coveredFrom = params.coveredFrom
  const current = payPeriodForDate(todayUtc)
  const prev1 = shiftPayPeriod(current, -1)
  const prev2 = shiftPayPeriod(current, -2)

  // 至少要覆盖到前两个周期起点（覆盖待发放期 + 上一个完整实发期）
  const requiredStarts = [prev1.start, prev2.start]
  const latestPayout = [...(params.payouts ?? [])].sort((a, b) => b.periodStart.localeCompare(a.periodStart))[0]
  if (latestPayout) requiredStarts.push(latestPayout.periodStart)

  for (const start of requiredStarts) {
    // 若该周期结束日早于 90 天前，不强求补取（单次上限 91 天）
    if (start < shiftDateKey(todayUtc, -90)) continue
    // 已向 X 请求过早于或等于该周期首日的窗口：缺记录属于真实 0 曝光，无需重复拉 91 天
    if (coveredFrom && coveredFrom <= start) continue
    const end = shiftDateKey(start, PAY_PERIOD_DAYS - 1)
    const summary = summarizePeriodImpressions(impressionsDays, start, end)
    if (summary.recordedDays < PAY_PERIOD_DAYS) return true
  }
  return false
}

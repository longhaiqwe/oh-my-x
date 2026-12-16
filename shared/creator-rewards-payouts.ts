import { KeyCreatorRewardsPageState, KeyCreatorRewardsPayoutHistory, KeyImpressionsDaily } from '../storage-keys'
import { parseCreatorRewardsPageState, parseUsdToCents, type CreatorRewardsOfficialPayout } from './creator-rewards'
import { parseImpressionsCache, type DailyImpressions } from './creator-rewards-daily'
import {
  toOfficialPayoutEntries,
  updatePeriodEstimateSnapshots,
  type OfficialPayoutEntry,
  type PeriodEstimateSnapshot,
} from './creator-rewards-estimates'

export interface RewardsPayoutRecord {
  fromAt: number
  observedAt: number
  changeCents: number
}

export interface RewardsPayoutLedger {
  totalCents: number
  observedAt: number
  records: RewardsPayoutRecord[]
  /** X 官方「付款」列表里的历史单笔实发记录（按发放日降序，带对应 14 天周期） */
  payouts?: OfficialPayoutEntry[]
  /** 按 periodStart 索引的各期预估快照，收到实发金额后冻结供误差对比 */
  estimates?: Record<string, PeriodEstimateSnapshot>
}

type Ledgers = Record<string, RewardsPayoutLedger>

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/

function isValidDateKey(value: unknown): value is string {
  return typeof value === 'string' && DATE_KEY.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
}

function sanitizeOfficialPayouts(raw: unknown): OfficialPayoutEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const byPeriod = new Map<string, OfficialPayoutEntry>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<OfficialPayoutEntry>
    if (
      !isValidDateKey(rec.payoutDate) ||
      !isValidDateKey(rec.periodStart) ||
      !isValidDateKey(rec.periodEnd) ||
      !Number.isSafeInteger(rec.amountCents) ||
      (rec.amountCents as number) <= 0
    ) continue
    byPeriod.set(rec.periodStart, {
      payoutDate: rec.payoutDate,
      amountCents: rec.amountCents as number,
      periodStart: rec.periodStart,
      periodEnd: rec.periodEnd,
    })
  }
  const list = [...byPeriod.values()].sort((a, b) => b.payoutDate.localeCompare(a.payoutDate))
  return list.length ? list : undefined
}

function sanitizeEstimates(raw: unknown): Record<string, PeriodEstimateSnapshot> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, PeriodEstimateSnapshot> = {}
  for (const [key, item] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidDateKey(key) || !item || typeof item !== 'object') continue
    const snap = item as Partial<PeriodEstimateSnapshot>
    if (
      !isValidDateKey(snap.periodStart) ||
      !isValidDateKey(snap.periodEnd) ||
      !isValidDateKey(snap.payoutDate) ||
      !isValidDateKey(snap.baselinePeriodStart) ||
      !Number.isSafeInteger(snap.estimatedCents) ||
      !Number.isFinite(snap.verifiedImpressions) ||
      !Number.isFinite(snap.recordedDays) ||
      !Number.isSafeInteger(snap.baselineAmountCents) ||
      !Number.isFinite(snap.baselineVerified) ||
      !Number.isFinite(snap.updatedAt)
    ) continue
    out[key] = {
      periodStart: snap.periodStart,
      periodEnd: snap.periodEnd,
      payoutDate: snap.payoutDate,
      estimatedCents: snap.estimatedCents as number,
      verifiedImpressions: snap.verifiedImpressions as number,
      recordedDays: snap.recordedDays as number,
      baselinePeriodStart: snap.baselinePeriodStart,
      baselineAmountCents: snap.baselineAmountCents as number,
      baselineVerified: snap.baselineVerified as number,
      updatedAt: snap.updatedAt as number,
      ...(snap.frozen === true && { frozen: true }),
    }
  }
  return Object.keys(out).length ? out : undefined
}

function mergeOfficialPayouts(
  previous: OfficialPayoutEntry[] | undefined,
  fresh: CreatorRewardsOfficialPayout[] | undefined,
): OfficialPayoutEntry[] | undefined {
  const byPeriod = new Map<string, OfficialPayoutEntry>()
  for (const item of previous ?? []) byPeriod.set(item.periodStart, item)
  for (const item of fresh ? toOfficialPayoutEntries(fresh) : []) byPeriod.set(item.periodStart, item)
  const list = [...byPeriod.values()].sort((a, b) => b.payoutDate.localeCompare(a.payoutDate))
  return list.length ? list : undefined
}

export async function readRewardsAccount(): Promise<string | undefined> {
  try {
    const cookie = await browser.cookies.get({ url: 'https://x.com', name: 'twid' })
    return decodeURIComponent(cookie?.value || '').replace(/"/g, '').match(/^u=(\d+)$/)?.[1]
  } catch {
    return undefined
  }
}

export function rewardsLedgerFor(raw: unknown, account: string | undefined): RewardsPayoutLedger | undefined {
  if (!account || !raw || typeof raw !== 'object') return undefined
  const ledger = (raw as Ledgers)[account]
  if (!ledger || !Number.isSafeInteger(ledger.totalCents) || !Number.isFinite(ledger.observedAt) || !Array.isArray(ledger.records)) return undefined
  const payouts = sanitizeOfficialPayouts(ledger.payouts)
  const estimates = sanitizeEstimates(ledger.estimates)
  return {
    totalCents: ledger.totalCents,
    observedAt: ledger.observedAt,
    records: ledger.records,
    ...(payouts && { payouts }),
    ...(estimates && { estimates }),
  }
}

let pendingWrite: Promise<void> = Promise.resolve()

export interface RecordRewardsPayoutOptions {
  payouts?: CreatorRewardsOfficialPayout[]
  nextPayoutDate?: string
  impressionsDays?: Record<string, DailyImpressions>
  coveredFrom?: string
}

/** 只有后台从 X 读取的金额进入记录。串行保存，避免自动刷新与手动刷新写入同一差值。 */
export function recordRewardsPayout(
  account: string,
  amount: string,
  observedAt: number,
  options?: RecordRewardsPayoutOptions,
): Promise<void> {
  const totalCents = parseUsdToCents(amount)
  if (totalCents === null) return Promise.resolve()

  const write = pendingWrite.then(async () => {
    const storage = browser.storage.local
    const stored = await storage.get([KeyCreatorRewardsPayoutHistory, KeyImpressionsDaily])
    const raw = stored[KeyCreatorRewardsPayoutHistory]
    const ledgers: Ledgers = raw && typeof raw === 'object' ? raw as Ledgers : {}
    const previous = rewardsLedgerFor(ledgers, account)
    if (previous && previous.observedAt >= observedAt) return

    const records = previous?.records ?? []
    const changeCents = totalCents - (previous?.totalCents ?? totalCents)
    const mergedPayouts = mergeOfficialPayouts(previous?.payouts, options?.payouts)
    const cachedImpressions = parseImpressionsCache(stored[KeyImpressionsDaily])
    const impressionsDays = options?.impressionsDays ?? cachedImpressions?.days ?? {}
    const coveredFrom = options?.coveredFrom ?? cachedImpressions?.coveredFrom
    const estimates = mergedPayouts?.length
      ? updatePeriodEstimateSnapshots({
          existing: previous?.estimates,
          payouts: mergedPayouts,
          impressionsDays,
          coveredFrom,
          nextPayoutDate: options?.nextPayoutDate,
          now: observedAt,
        })
      : previous?.estimates

    const nextLedger: RewardsPayoutLedger = {
      totalCents,
      observedAt,
      records: previous && changeCents !== 0
        ? [{ fromAt: previous.observedAt, observedAt, changeCents }, ...records]
        : records,
      ...(mergedPayouts?.length && { payouts: mergedPayouts }),
      ...(estimates && Object.keys(estimates).length > 0 && { estimates }),
    }

    await storage.set({
      [KeyCreatorRewardsPayoutHistory]: {
        ...ledgers,
        [account]: nextLedger,
      },
    })
  })
  pendingWrite = write.catch(() => {})
  return write
}

/** 账号分析每日蓝 V 曝光更新后，同步刷新当前/待发周期的预估快照（不改动已实发周期的冻结快照）。 */
export function syncRewardsEstimateSnapshots(
  account: string,
  impressionsDays: Record<string, DailyImpressions>,
  now = Date.now(),
  coveredFrom?: string,
): Promise<void> {
  const write = pendingWrite.then(async () => {
    const storage = browser.storage.local
    const stored = await storage.get([KeyCreatorRewardsPayoutHistory, KeyCreatorRewardsPageState])
    const raw = stored[KeyCreatorRewardsPayoutHistory]
    const ledgers: Ledgers = raw && typeof raw === 'object' ? raw as Ledgers : {}
    const previous = rewardsLedgerFor(ledgers, account)
    if (!previous?.payouts?.length) return

    const pageState = parseCreatorRewardsPageState(stored[KeyCreatorRewardsPageState])
    const nextPayoutDate = pageState?.stage === 'active' ? pageState.nextPayoutDate : undefined
    const estimates = updatePeriodEstimateSnapshots({
      existing: previous.estimates,
      payouts: previous.payouts,
      impressionsDays,
      coveredFrom,
      nextPayoutDate,
      now,
    })
    if (Object.keys(estimates).length === 0) return

    await storage.set({
      [KeyCreatorRewardsPayoutHistory]: {
        ...ledgers,
        [account]: {
          ...previous,
          estimates,
        },
      },
    })
  })
  pendingWrite = write.catch(() => {})
  return write
}

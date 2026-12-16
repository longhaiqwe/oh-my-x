import { describe, expect, it } from 'vitest'
import { parseCreatorRewardsObservation } from '../../shared/creator-rewards'
import { decodeJetfuelTexts } from '../../shared/creator-rewards-jp5'
import {
  buildPayoutEstimateOverview,
  needsExtendedImpressionsHistory,
  payPeriodForDate,
  payPeriodForPayoutDate,
  shiftPayPeriod,
  toOfficialPayoutEntries,
  updatePeriodEstimateSnapshots,
} from '../../shared/creator-rewards-estimates'
import { shiftDateKey, type DailyImpressions } from '../../shared/creator-rewards-daily'

/** 构造最小合法 JP-5 二进制流（4 字节小端帧长 + dom_data + dom_ready），支持多节点复用同一字符串属性。 */
function buildJp5Frame(msgBytes: number[]): Uint8Array {
  const out = new Uint8Array(4 + msgBytes.length)
  new DataView(out.buffer).setUint32(0, msgBytes.length, true)
  out.set(msgBytes, 4)
  return out
}

function encodeVarint(n: number): number[] {
  const out: number[] = []
  let v = n >>> 0
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  out.push(v)
  return out
}

function encodeI16(n: number): number[] {
  const buf = new ArrayBuffer(2)
  new DataView(buf).setInt16(0, n, true)
  return [...new Uint8Array(buf)]
}

function encodeI32(n: number): number[] {
  const buf = new ArrayBuffer(4)
  new DataView(buf).setInt32(0, n, true)
  return [...new Uint8Array(buf)]
}

function encodeStr(s: string): number[] {
  const bytes = [...new TextEncoder().encode(s)]
  return [...encodeVarint(bytes.length), ...bytes]
}

function buildJp5RewardsDashboard(opts: {
  strings: string[]
  /** 每个节点对应的字符串 prop 下标；根节点的 children 按序指向这些节点 */
  textPropRefs: number[]
}): Uint8Array {
  // 0..N-1 为文本子节点，N 为根节点
  const rootIndex = opts.textPropRefs.length
  const elBytes: number[] = []
  for (const propRef of opts.textPropRefs) {
    elBytes.push(
      ...encodeI16(1), // type
      ...encodeVarint(1), // 1 prop
      ...encodeI16(1), ...encodeVarint(propRef),
      ...encodeVarint(0), // 0 children
      0, // no id
      0, // no extend
    )
  }
  // root element
  elBytes.push(
    ...encodeI16(0),
    ...encodeVarint(0),
    ...encodeVarint(opts.textPropRefs.length),
    ...opts.textPropRefs.flatMap((_, idx) => encodeVarint(idx)),
    0,
    0,
  )

  const propBytes: number[] = []
  for (const s of opts.strings) {
    propBytes.push(0, ...encodeStr(s)) // PROP_STR = 0
  }

  const domData = [
    0, // MSG_DOM_DATA
    ...encodeVarint(rootIndex + 1),
    ...elBytes,
    ...encodeVarint(opts.strings.length),
    ...propBytes,
    ...encodeI32(1700000000),
  ]
  const domReady = [
    1, // MSG_DOM_READY
    ...encodeVarint(rootIndex),
    0, // no optional t
  ]
  const f1 = buildJp5Frame(domData)
  const f2 = buildJp5Frame(domReady)
  const combined = new Uint8Array(f1.length + f2.length)
  combined.set(f1, 0)
  combined.set(f2, f1.length)
  return combined
}

function makeDailyRange(start: string, count: number, verifiedPerDay: number, totalPerDay = verifiedPerDay * 4): Record<string, DailyImpressions> {
  const days: Record<string, DailyImpressions> = {}
  for (let i = 0; i < count; i++) {
    days[shiftDateKey(start, i)] = { total: totalPerDay, verified: verifiedPerDay }
  }
  return days
}

describe('JP-5 解码与官方历史付款解析', () => {
  it('首笔实发金额与累计金额相同时，通过字符串池引用准确还原两处金额并忽略规则中的 $30', () => {
    const strings = [
      'page!creators_original_content_rewards',
      'section\tdashboard',
      '收益每两周结算一次。最低发放金额为 $30。收益不累计至下期。',
      '$465.16',
      '累计收益发放',
      '付款',
      '下次发放日期',
      'Dec 18, 2026',
      'Dec 4, 2026',
    ]
    // 注意：索引 3 ("$465.16") 在字符串表里只出现一次，但被顶部累计和底部付款记录两次复用
    const bytes = buildJp5RewardsDashboard({
      strings,
      textPropRefs: [0, 1, 2, 3, 4, 5, 6, 7, 3, 8],
    })

    const texts = decodeJetfuelTexts(bytes)
    expect(texts).toEqual([
      'page!creators_original_content_rewards',
      'section\tdashboard',
      '收益每两周结算一次。最低发放金额为 $30。收益不累计至下期。',
      '$465.16',
      '累计收益发放',
      '付款',
      '下次发放日期',
      'Dec 18, 2026',
      '$465.16',
      'Dec 4, 2026',
    ])

    const obs = parseCreatorRewardsObservation(bytes)
    expect(obs).toMatchObject({
      kind: 'active',
      paidAmount: '$465.16',
      nextPayoutDate: '2026-12-18',
      payouts: [{ amount: '$465.16', amountCents: 46516, payoutDate: '2026-12-04' }],
    })
  })

  it('支持英文界面与多笔历史实发（包含两期金额恰好相同）', () => {
    const strings = [
      'page!creators_original_content_rewards',
      'section\tdashboard',
      '$1,175.16',
      'Total payouts',
      'Payouts',
      'Next payout date',
      'Jan 1, 2027',
      '$710.00',
      'Dec 18, 2026',
      '$465.16',
      'Dec 4, 2026',
    ]
    const bytes = buildJp5RewardsDashboard({
      strings,
      textPropRefs: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    })
    const obs = parseCreatorRewardsObservation(bytes)
    expect(obs).toMatchObject({
      kind: 'active',
      paidAmount: '$1,175.16',
      nextPayoutDate: '2027-01-01',
      payouts: [
        { amount: '$710.00', amountCents: 71000, payoutDate: '2026-12-18' },
        { amount: '$465.16', amountCents: 46516, payoutDate: '2026-12-04' },
      ],
    })
  })

  it('非 JP-5 的页面文本和截断二进制安全降级，不抛出异常', () => {
    expect(decodeJetfuelTexts(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(decodeJetfuelTexts(new TextEncoder().encode('plain text'))).toBeNull()

    const domText = '原创内容奖励\n$465.16\n累计收益发放\n付款\n下次发放日期\nDec 18, 2026\n$465.16\nDec 4, 2026'
    expect(parseCreatorRewardsObservation(domText)).toMatchObject({
      kind: 'active',
      paidAmount: '$465.16',
      nextPayoutDate: '2026-12-18',
      payouts: [{ amount: '$465.16', amountCents: 46516, payoutDate: '2026-12-04' }],
    })
  })
})

describe('X 官方 14 天发薪周期计算', () => {
  it('锚点、首末日、跨年与闰年均精确对齐 UTC 周三至下下周二', () => {
    expect(payPeriodForDate('2024-11-05')).toEqual({ start: '2024-10-23', end: '2024-11-05', payoutDate: '2024-11-08' })
    expect(payPeriodForDate('2026-11-18')).toEqual({ start: '2026-11-18', end: '2026-12-01', payoutDate: '2026-12-04' })
    expect(payPeriodForDate('2026-12-01')).toEqual({ start: '2026-11-18', end: '2026-12-01', payoutDate: '2026-12-04' })
    expect(payPeriodForDate('2026-12-02')).toEqual({ start: '2026-12-02', end: '2026-12-15', payoutDate: '2026-12-18' })
    expect(payPeriodForDate('2026-12-16')).toEqual({ start: '2026-12-16', end: '2026-12-29', payoutDate: '2027-01-01' })
    expect(payPeriodForDate('2028-02-29')).toEqual({ start: '2028-02-23', end: '2028-03-07', payoutDate: '2028-03-10' })
    expect(shiftPayPeriod(payPeriodForDate('2026-12-16'), -1)).toEqual({
      start: '2026-12-02', end: '2026-12-15', payoutDate: '2026-12-18',
    })
  })

  it('发放日反推周期兼容正常周五及节假日提前/顺延', () => {
    expect(payPeriodForPayoutDate('2026-12-04')).toEqual({ start: '2026-11-18', end: '2026-12-01', payoutDate: '2026-12-04' })
    expect(payPeriodForPayoutDate('2026-12-03')).toEqual({ start: '2026-11-18', end: '2026-12-01', payoutDate: '2026-12-03' })
    expect(payPeriodForPayoutDate('2026-12-07')).toEqual({ start: '2026-11-18', end: '2026-12-01', payoutDate: '2026-12-07' })
    expect(payPeriodForPayoutDate('2026-12-18')).toEqual({ start: '2026-12-02', end: '2026-12-15', payoutDate: '2026-12-18' })
  })
})

describe('按上期蓝 V 曝光比例推算、昨日折算与实发误差', () => {
  it('按真实数据场景推算待发放期预估、昨日折算，且新周期首日不误报 $0.00', () => {
    const payouts = toOfficialPayoutEntries([
      { amount: '$465.16', amountCents: 46516, payoutDate: '2026-12-04' },
    ])
    // 11/18–12/01 合计 176,344 蓝 V；12/02–12/15 合计 251,594 蓝 V（其中 12/15 为 25,581）
    const days: Record<string, DailyImpressions> = {
      ...makeDailyRange('2026-11-18', 13, 12596),
      '2026-12-01': { total: 50000, verified: 176344 - 13 * 12596 },
      ...makeDailyRange('2026-12-02', 13, 17385),
      '2026-12-15': { total: 175820, verified: 251594 - 13 * 17385 },
    }
    expect(days['2026-12-15'].verified).toBe(25589)

    const overview = buildPayoutEstimateOverview({
      payouts,
      impressionsDays: days,
      nextPayoutDate: '2026-12-18',
      now: Date.parse('2026-12-16T04:00:00Z'),
    })

    expect(overview.baseline?.amountCents).toBe(46516)
    expect(overview.baseline?.verifiedImpressions).toBe(176344)
    expect(overview.baseline?.isPartial).toBe(false)
    expect(overview.baseline?.ratePerThousandCents).toBeCloseTo(263.78, 1)

    // 251594 / 176344 * 46516 = 66365.43 -> 66365 ($663.65)
    expect(overview.pendingPeriod).toMatchObject({
      periodStart: '2026-12-02',
      periodEnd: '2026-12-15',
      payoutDate: '2026-12-18',
      status: 'pending',
      verifiedImpressions: 251594,
      recordedDays: 14,
      estimatedCents: 66365,
      belowMinPayout: false,
    })

    // 2026-12-16 是新周期第 1 天，尚无已结束完整日
    expect(overview.currentPeriod.expectedDays).toBe(0)
    expect(overview.currentPeriod.estimatedCents).toBeNull()

    // 昨日 2026-12-15：25589 / 176344 * 46516 = 6749.89 -> 6750 ($67.50)
    expect(overview.yesterday).toMatchObject({
      date: '2026-12-15',
      verifiedImpressions: 25589,
      estimatedCents: 6750,
    })
  })

  it('实发到账后冻结当时预估快照、准确计算误差，并自动切换下一期基准', () => {
    const days: Record<string, DailyImpressions> = {
      ...makeDailyRange('2026-11-18', 14, 10000), // 140,000 蓝 V
      ...makeDailyRange('2026-12-02', 14, 20000), // 280,000 蓝 V
      ...makeDailyRange('2026-12-16', 3, 15000), // 45,000 蓝 V（已走 3 天）
    }
    const p1 = toOfficialPayoutEntries([{ amount: '$280.00', amountCents: 28000, payoutDate: '2026-12-04' }])

    // 12 月 16 日保存待发放期快照：单价 $2.00/千次 -> 预估 $560.00 (56000)
    const snapBeforePayout = updatePeriodEstimateSnapshots({
      payouts: p1,
      impressionsDays: days,
      nextPayoutDate: '2026-12-18',
      now: Date.parse('2026-12-16T04:00:00Z'),
    })
    expect(snapBeforePayout['2026-12-02']).toMatchObject({
      estimatedCents: 56000,
      verifiedImpressions: 280000,
    })
    expect(snapBeforePayout['2026-12-02'].frozen).toBeUndefined()

    // 12 月 19 日收到第 2 笔实发 $616.00 (+10%)，快照应被冻结且单价切为 $2.20/千次
    const p2 = toOfficialPayoutEntries([
      { amount: '$616.00', amountCents: 61600, payoutDate: '2026-12-18' },
      { amount: '$280.00', amountCents: 28000, payoutDate: '2026-12-04' },
    ])
    const snapAfterPayout = updatePeriodEstimateSnapshots({
      existing: snapBeforePayout,
      payouts: p2,
      impressionsDays: days,
      nextPayoutDate: '2027-01-01',
      now: Date.parse('2026-12-19T04:00:00Z'),
    })
    expect(snapAfterPayout['2026-12-02'].frozen).toBe(true)
    expect(snapAfterPayout['2026-12-02'].estimatedCents).toBe(56000)
    // 进行中周期 12/16–12/29 已记 3 天（45,000 蓝 V）× $2.20/千次 = $99.00 (9900)
    expect(snapAfterPayout['2026-12-16'].estimatedCents).toBe(9900)

    const overview = buildPayoutEstimateOverview({
      payouts: p2,
      impressionsDays: days,
      estimates: snapAfterPayout,
      nextPayoutDate: '2027-01-01',
      now: Date.parse('2026-12-19T04:00:00Z'),
    })
    expect(overview.pendingPeriod).toBeNull()
    expect(overview.currentPeriod.estimatedCents).toBe(9900)
    const dec18Row = overview.periods.find(r => r.periodStart === '2026-12-02')!
    expect(dec18Row).toMatchObject({
      status: 'paid',
      estimatedCents: 56000,
      actualCents: 61600,
      diffCents: 5600,
      estimateSource: 'snapshot',
    })
    expect(dec18Row.diffPercent).toBeCloseTo(10, 5)
  })

  it('无本地冻结快照的历史多期实发，自动按前一期单价回算误差', () => {
    const days: Record<string, DailyImpressions> = {
      ...makeDailyRange('2026-11-18', 14, 10000),
      ...makeDailyRange('2026-12-02', 14, 15000),
    }
    const payouts = toOfficialPayoutEntries([
      { amount: '$400.00', amountCents: 40000, payoutDate: '2026-12-18' },
      { amount: '$280.00', amountCents: 28000, payoutDate: '2026-12-04' },
    ])
    const overview = buildPayoutEstimateOverview({
      payouts,
      impressionsDays: days,
      now: Date.parse('2026-12-19T04:00:00Z'),
    })
    const second = overview.periods.find(r => r.periodStart === '2026-12-02')!
    expect(second.estimatedCents).toBe(42000) // 210k * $2/1k
    expect(second.diffCents).toBe(-2000)
    expect(second.estimateSource).toBe('backfilled')
  })

  it('低于 $30 门槛只在完整待发放期提醒，进行中周期不误报', () => {
    const days: Record<string, DailyImpressions> = {
      ...makeDailyRange('2026-11-18', 14, 10000), // 140k -> $280 ($2/1k)
      ...makeDailyRange('2026-12-02', 14, 800), // 11.2k -> $22.40 < $30
      ...makeDailyRange('2026-12-16', 2, 1000), // 进行中 2 天 -> $4.00
    }
    const payouts = toOfficialPayoutEntries([{ amount: '$280.00', amountCents: 28000, payoutDate: '2026-12-04' }])
    const overview = buildPayoutEstimateOverview({
      payouts,
      impressionsDays: days,
      nextPayoutDate: '2026-12-18',
      now: Date.parse('2026-12-18T01:00:00Z'),
    })
    expect(overview.pendingPeriod?.estimatedCents).toBe(2240)
    expect(overview.pendingPeriod?.belowMinPayout).toBe(true)
    expect(overview.currentPeriod.belowMinPayout).toBe(false)
  })

  it('无实发或缺少对应周期蓝 V 曝光时给出准确空状态，且能判断是否需要补拉 91 天', () => {
    const emptyNoPayout = buildPayoutEstimateOverview({
      payouts: [],
      impressionsDays: makeDailyRange('2026-12-02', 14, 5000),
      now: Date.parse('2026-12-16T04:00:00Z'),
    })
    expect(emptyNoPayout.baseline).toBeNull()
    expect(emptyNoPayout.emptyReason).toBe('no_payouts')

    const payouts = toOfficialPayoutEntries([{ amount: '$465.16', amountCents: 46516, payoutDate: '2026-12-04' }])
    const missingImp = buildPayoutEstimateOverview({
      payouts,
      impressionsDays: makeDailyRange('2026-12-02', 14, 5000),
      now: Date.parse('2026-12-16T04:00:00Z'),
    })
    expect(missingImp.baseline).toBeNull()
    expect(missingImp.emptyReason).toBe('missing_impressions')

    expect(needsExtendedImpressionsHistory({
      payouts,
      impressionsDays: makeDailyRange('2026-12-02', 14, 5000),
      now: Date.parse('2026-12-16T04:00:00Z'),
    })).toBe(true)

    expect(needsExtendedImpressionsHistory({
      payouts,
      impressionsDays: makeDailyRange('2026-11-18', 28, 5000),
      now: Date.parse('2026-12-16T04:00:00Z'),
    })).toBe(false)
  })

  it('新号首期部分日 0 曝光（未返回点）：coveredFrom 覆盖后不再重复补拉 91 天，也不误报缺天', () => {
    const payouts = toOfficialPayoutEntries([{ amount: '$200.00', amountCents: 20000, payoutDate: '2026-12-04' }])
    // 假设 11/18–11/21 未发帖（X 接口不返回这 4 天），后 10 天每天 10,000 蓝 V；12/02–12/15 完整 14 天
    const days: Record<string, DailyImpressions> = {
      ...makeDailyRange('2026-11-22', 10, 10000),
      ...makeDailyRange('2026-12-02', 14, 15000),
    }
    const now = Date.parse('2026-12-16T04:00:00Z')

    // 未记录 coveredFrom 时判定需要补拉，且基准标记为不完整
    expect(needsExtendedImpressionsHistory({ payouts, impressionsDays: days, now })).toBe(true)
    const withoutCover = buildPayoutEstimateOverview({ payouts, impressionsDays: days, nextPayoutDate: '2026-12-18', now })
    expect(withoutCover.baseline?.isPartial).toBe(true)

    // 已拉过 91 天（coveredFrom = 2026-09-17 <= 2026-11-18）后，不再重复补拉，且确认基准完整
    expect(needsExtendedImpressionsHistory({ payouts, impressionsDays: days, coveredFrom: '2026-09-17', now })).toBe(false)
    const withCover = buildPayoutEstimateOverview({
      payouts,
      impressionsDays: days,
      coveredFrom: '2026-09-17',
      nextPayoutDate: '2026-12-18',
      now,
    })
    expect(withCover.baseline?.isPartial).toBe(false)
    expect(withCover.baseline?.recordedDays).toBe(14)
    expect(withCover.baseline?.verifiedImpressions).toBe(100000)
    // 待发放期 210,000 / 100,000 * $200 = $420.00
    expect(withCover.pendingPeriod?.estimatedCents).toBe(42000)

    // 昨日 12/15 尚未出数时（最新记录仅到 12/14），不把 12/15 误当 0 曝光
    const daysWithoutYesterday = { ...days }
    delete daysWithoutYesterday['2026-12-15']
    const waitingYesterday = buildPayoutEstimateOverview({
      payouts,
      impressionsDays: daysWithoutYesterday,
      coveredFrom: '2026-09-17',
      nextPayoutDate: '2026-12-18',
      now,
    })
    expect(waitingYesterday.baseline?.isPartial).toBe(false)
    expect(waitingYesterday.pendingPeriod?.recordedDays).toBe(13)

    // 整期全 0 曝光即使已覆盖也不除零
    const zeroOverview = buildPayoutEstimateOverview({
      payouts,
      impressionsDays: makeDailyRange('2026-12-02', 14, 15000),
      coveredFrom: '2026-09-17',
      nextPayoutDate: '2026-12-18',
      now,
    })
    expect(zeroOverview.baseline).toBeNull()
  })
})

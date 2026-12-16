<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '../../entrypoints/popup/composables/useI18n'
import { formatImpressionsCount, type CreatorRewardsPageState } from '../creator-rewards'
import type { ImpressionsDailyCache } from '../creator-rewards-daily'
import {
  buildPayoutEstimateOverview,
  toOfficialPayoutEntries,
  type PayoutPeriodRow,
} from '../creator-rewards-estimates'
import type { RewardsPayoutLedger } from '../creator-rewards-payouts'

const props = defineProps<{
  payout: Extract<CreatorRewardsPageState, { stage: 'active' }>
  ledger?: RewardsPayoutLedger
  impressions?: ImpressionsDailyCache | null
  compact?: boolean
}>()

const { t, locale } = useI18n()

const officialPayouts = computed(() => {
  if (props.ledger?.payouts?.length) return props.ledger.payouts
  if (props.payout.payouts?.length) return toOfficialPayoutEntries(props.payout.payouts)
  return []
})

const hasOfficialPayouts = computed(() => officialPayouts.value.length > 0)

const overview = computed(() =>
  buildPayoutEstimateOverview({
    payouts: officialPayouts.value,
    impressionsDays: props.impressions?.days ?? {},
    coveredFrom: props.impressions?.coveredFrom,
    estimates: props.ledger?.estimates ?? {},
    nextPayoutDate: props.payout.nextPayoutDate,
  }),
)

const isFirstPayoutEmpty = computed(() =>
  !hasOfficialPayouts.value && !legacyRecords.value?.length && props.payout.paidAmount === '$0.00',
)

/** 主预估卡片：待发放期优先，其次当前进行中周期 */
const primaryEstimate = computed<PayoutPeriodRow | null>(() => {
  if (!overview.value.baseline) return null
  return overview.value.pendingPeriod ?? overview.value.currentPeriod
})

const paidRows = computed(() => overview.value.periods.filter(row => row.status === 'paid'))
const compactPaidRows = computed(() => paidRows.value.slice(0, 3))
const legacyRecords = computed(() => props.compact ? props.ledger?.records.slice(0, 3) : props.ledger?.records)

const utcDateFmt = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }))
const recordedTimeFmt = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' }))
const usdFmt = computed(() => new Intl.NumberFormat(locale.value, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' }))
const signedUsdFmt = computed(() => new Intl.NumberFormat(locale.value, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', signDisplay: 'always' }))

const payoutDateText = computed(() => formatUtcDate(props.payout.nextPayoutDate))

function formatUtcDate(dateKey?: string): string {
  if (!dateKey) return '—'
  return utcDateFmt.value.format(new Date(`${dateKey}T00:00:00Z`))
}

function shortDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-')
  return `${Number(m)}/${Number(d)}`
}

function shortPeriodRange(start: string, end: string): string {
  return `${shortDate(start)}–${shortDate(end)}`
}

function formatUsd(cents: number | null): string {
  if (cents === null) return '—'
  return usdFmt.value.format(cents / 100)
}

function formatApproxUsd(cents: number | null): string {
  if (cents === null) return '—'
  return `≈ ${usdFmt.value.format(cents / 100)}`
}

function formatRate(ratePerThousandCents: number | null): string {
  if (ratePerThousandCents === null) return '—'
  return usdFmt.value.format(ratePerThousandCents / 100)
}

function formatDiff(diffCents: number | null, diffPercent: number | null): string {
  if (diffCents === null) return '—'
  const amount = signedUsdFmt.value.format(diffCents / 100)
  if (diffPercent === null) return amount
  const sign = diffPercent > 0 ? '+' : diffPercent < 0 ? '−' : ''
  return `${amount} (${sign}${Math.abs(diffPercent).toFixed(1)}%)`
}

function diffClass(diffCents: number | null): string {
  if (diffCents === null || diffCents === 0) return 'text-muted-text'
  return diffCents > 0 ? 'text-success' : 'text-danger'
}

function statusLabel(row: PayoutPeriodRow): string {
  if (row.status === 'current') return t('rewards.estimateStatusCurrent')
  if (row.status === 'pending') return t('rewards.estimateStatusPending')
  return t('rewards.estimateStatusPaid')
}

function primaryEstimateMeta(row: PayoutPeriodRow): string {
  const range = shortPeriodRange(row.periodStart, row.periodEnd)
  if (row.status === 'current') {
    return `${range} · ${t('rewards.estimateDayProgress', { recorded: row.recordedDays, total: 14 })}`
  }
  if (row.recordedDays < row.expectedDays) {
    return `${range} · ${t('rewards.estimateDayProgress', { recorded: row.recordedDays, total: row.expectedDays })}`
  }
  return range
}
</script>

<template>
  <!--
    Refactoring UI 约束声明（Workflow B §2.1 / §3.6 / §4.7.2 / §5.7 / §8.5）：
    - 主要信息：累计已发放、下次发放日期、待发/本周期预估金额（text-xl font-semibold tabular-nums）。
    - 次要信息：昨日折算、参考单价、按周期对齐的实发与误差对比（text-sm/xs，数字列右对齐）。
    - 辅助信息：周期覆盖天数、低于 $30 门槛提醒（文字+状态色双信号）、口径说明（text-xs text-muted-text）。
    - 令牌来源：全部使用 theme.css 语义变量；字重仅 400 / 600；组外间距 gap-4 > 组内间距 gap-2/gap-1；
      嵌套块靠 bg-card-bg / bg-sunken-bg 明暗分离，不叠加多余边框与阴影。
  -->
  <div class="rewards-payout flex flex-col gap-4">
    <!-- 紧凑模式（弹窗 / 设置页卡片，外层为 bg-sunken-bg） -->
    <template v-if="compact">
      <dl class="grid grid-cols-2 gap-3">
        <div class="min-w-0">
          <dt class="text-xs text-secondary-text">{{ t('rewards.paidAmount') }}</dt>
          <dd class="mt-1 text-xl font-semibold tabular-nums break-words text-text">{{ payout.paidAmount ?? '—' }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-secondary-text">{{ t('rewards.nextPayoutDate') }}</dt>
          <dd class="mt-1 text-sm font-semibold tabular-nums text-text">
            <time v-if="payout.nextPayoutDate" :datetime="payout.nextPayoutDate">{{ payoutDateText }}</time>
            <span v-else>—</span>
          </dd>
        </div>
      </dl>

      <!-- 周期预估卡片：在 sunken-bg 内抬起为 card-bg，单一明暗分离 -->
      <div v-if="primaryEstimate && overview.baseline" class="flex flex-col gap-3 p-3 rounded-control bg-card-bg">
        <div class="flex flex-col gap-1">
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-xs text-secondary-text">{{ t(primaryEstimate.status === 'pending' ? 'rewards.estimatePendingTitle' : 'rewards.estimateCurrentTitle') }}</span>
            <span class="text-xs text-muted-text tabular-nums">{{ primaryEstimateMeta(primaryEstimate) }}</span>
          </div>
          <div class="flex items-baseline gap-2 flex-wrap">
            <strong class="text-xl font-semibold tabular-nums text-text">{{ formatApproxUsd(primaryEstimate.estimatedCents) }}</strong>
            <span v-if="primaryEstimate.belowMinPayout" class="text-xs font-semibold text-warning">{{ t('rewards.estimateBelowMin') }}</span>
            <span v-else-if="primaryEstimate.status === 'current' && primaryEstimate.expectedDays === 0" class="text-xs text-muted-text">{{ t('rewards.estimateDayFirst') }}</span>
          </div>
        </div>

        <dl class="grid grid-cols-2 gap-3 pt-2 border-t border-border">
          <div class="min-w-0 flex flex-col gap-1">
            <dt class="text-xs text-secondary-text">{{ t('rewards.estimateYesterday') }}</dt>
            <dd class="text-sm font-semibold tabular-nums text-text">
              {{ overview.yesterday?.estimatedCents !== null && overview.yesterday?.estimatedCents !== undefined ? formatApproxUsd(overview.yesterday.estimatedCents) : '—' }}
            </dd>
            <dd class="text-xs text-muted-text tabular-nums">
              <template v-if="overview.yesterday">{{ shortDate(overview.yesterday.date) }} · {{ t('rewards.estimateVerifiedShort', { count: formatImpressionsCount(overview.yesterday.verifiedImpressions) }) }}</template>
              <template v-else>{{ t('rewards.estimateYesterdayPending') }}</template>
            </dd>
          </div>
          <div class="min-w-0 flex flex-col gap-1">
            <dt class="text-xs text-secondary-text">{{ t('rewards.estimateRate') }}</dt>
            <dd class="text-sm font-semibold tabular-nums text-text">{{ t('rewards.estimateRateUnit', { rate: formatRate(overview.baseline.ratePerThousandCents) }) }}</dd>
            <dd class="text-xs text-muted-text tabular-nums">{{ t('rewards.estimateBaselineRange', { range: shortPeriodRange(overview.baseline.periodStart, overview.baseline.periodEnd) }) }}</dd>
          </div>
        </dl>

        <p v-if="overview.baseline.isPartial" class="text-xs leading-relaxed text-muted-text">
          {{ t('rewards.estimatePartialBaseline', { recorded: overview.baseline.recordedDays }) }}
        </p>
      </div>
      <p v-else-if="hasOfficialPayouts" class="text-xs leading-relaxed text-secondary-text">
        {{ t('rewards.estimateNeedImpressions') }}
      </p>

      <!-- 官方实发列表（最多 3 条） -->
      <div v-if="compactPaidRows.length" class="flex flex-col gap-2">
        <p class="text-sm font-semibold text-text">{{ t('rewards.estimateRecentPayouts') }}</p>
        <ul class="divide-y divide-border">
          <li v-for="row in compactPaidRows" :key="row.periodStart" class="flex flex-col gap-1 py-2">
            <div class="flex items-baseline justify-between gap-2">
              <time class="text-xs text-text tabular-nums whitespace-nowrap" :datetime="row.payoutDate">{{ formatUtcDate(row.payoutDate) }}</time>
              <span class="text-sm font-semibold tabular-nums text-text whitespace-nowrap">{{ formatUsd(row.actualCents) }}</span>
            </div>
            <div class="flex items-baseline justify-between gap-x-3 gap-y-1 flex-wrap">
              <span class="text-xs text-muted-text tabular-nums whitespace-nowrap">
                {{ shortPeriodRange(row.periodStart, row.periodEnd) }}<template v-if="row.verifiedImpressions !== null"> · {{ t('rewards.estimateVerifiedShort', { count: formatImpressionsCount(row.verifiedImpressions) }) }}</template>
              </span>
              <span v-if="row.diffCents !== null" class="text-xs tabular-nums whitespace-nowrap" :class="diffClass(row.diffCents)">
                {{ t('rewards.estimateDiffShort', { diff: formatDiff(row.diffCents, row.diffPercent) }) }}
              </span>
            </div>
          </li>
        </ul>
      </div>

      <!-- 无官方单笔列表时：刚开通 $0.00 用统一首期等待文案，其余兼容旧版累计变动记录 -->
      <div v-else class="flex flex-col gap-2">
        <p class="text-sm font-semibold text-text">
          {{ t(isFirstPayoutEmpty ? 'rewards.estimateTitle' : 'rewards.payoutRecent') }}
        </p>
        <ul v-if="legacyRecords?.length" class="divide-y divide-border">
          <li v-for="record in legacyRecords" :key="record.observedAt" class="flex items-baseline justify-between gap-3 py-2">
            <time
              class="min-w-0 text-xs text-secondary-text"
              :datetime="new Date(record.observedAt).toISOString()"
              :title="t('rewards.payoutObservedRange', { from: recordedTimeFmt.format(record.fromAt), to: recordedTimeFmt.format(record.observedAt) })"
            >{{ recordedTimeFmt.format(record.observedAt) }}</time>
            <span class="shrink-0 text-sm font-semibold tabular-nums text-text">{{ signedUsdFmt.format(record.changeCents / 100) }}</span>
          </li>
        </ul>
        <p v-else class="text-xs leading-relaxed text-secondary-text">
          {{ t(isFirstPayoutEmpty ? 'rewards.estimateNeedPayout' : ledger ? 'rewards.payoutEmpty' : 'rewards.payoutAwaitingBaseline') }}
        </p>
        <p v-if="legacyRecords?.length" class="text-xs leading-relaxed text-secondary-text">{{ t('rewards.payoutSource') }}</p>
      </div>
    </template>

    <!-- 完整模式（独立看板页 rewards.html，外层为 bg-card-bg） -->
    <template v-else>
      <!-- 有基准单价时展示 4 列完整总览；尚无首笔实发或曝光基线时只展示 2 列，不堆空占位格（§8.4） -->
      <dl
        class="grid gap-4 p-4 rounded-control bg-sunken-bg"
        :class="primaryEstimate && overview.baseline ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'"
      >
        <div class="min-w-0 flex flex-col gap-1">
          <dt class="text-xs text-secondary-text">{{ t('rewards.paidAmount') }}</dt>
          <dd class="text-xl font-semibold tabular-nums break-words text-text">{{ payout.paidAmount ?? '—' }}</dd>
        </div>
        <div class="min-w-0 flex flex-col gap-1">
          <dt class="text-xs text-secondary-text">{{ t('rewards.nextPayoutDate') }}</dt>
          <dd class="text-base font-semibold tabular-nums text-text">
            <time v-if="payout.nextPayoutDate" :datetime="payout.nextPayoutDate">{{ payoutDateText }}</time>
            <span v-else>—</span>
          </dd>
        </div>
        <template v-if="primaryEstimate && overview.baseline">
          <div class="min-w-0 flex flex-col gap-1">
            <dt class="text-xs text-secondary-text">
              {{ t(primaryEstimate.status === 'pending' ? 'rewards.estimatePendingTitle' : 'rewards.estimateCurrentTitle') }}
            </dt>
            <dd class="text-xl font-semibold tabular-nums text-text">
              {{ formatApproxUsd(primaryEstimate.estimatedCents) }}
            </dd>
            <dd class="text-xs tabular-nums" :class="primaryEstimate.belowMinPayout ? 'font-semibold text-warning' : 'text-muted-text'">
              <template v-if="primaryEstimate.belowMinPayout">{{ t('rewards.estimateBelowMin') }}</template>
              <template v-else-if="primaryEstimate.status === 'current' && primaryEstimate.expectedDays === 0">{{ t('rewards.estimateDayFirst') }}</template>
              <template v-else>{{ primaryEstimateMeta(primaryEstimate) }}</template>
            </dd>
          </div>
          <div class="min-w-0 flex flex-col gap-1">
            <dt class="text-xs text-secondary-text">{{ t('rewards.estimateYesterday') }}</dt>
            <dd class="text-base font-semibold tabular-nums text-text">
              {{ overview.yesterday?.estimatedCents !== null && overview.yesterday?.estimatedCents !== undefined ? formatApproxUsd(overview.yesterday.estimatedCents) : '—' }}
            </dd>
            <dd class="text-xs text-muted-text tabular-nums">
              {{ t('rewards.estimateRateUnit', { rate: formatRate(overview.baseline.ratePerThousandCents) }) }}
            </dd>
          </div>
        </template>
      </dl>

      <p v-if="overview.baseline?.isPartial" class="text-xs leading-relaxed text-secondary-text">
        {{ t('rewards.estimatePartialBaseline', { recorded: overview.baseline.recordedDays }) }}
      </p>
      <p v-else-if="hasOfficialPayouts && !overview.baseline" class="text-xs leading-relaxed text-secondary-text">
        {{ t('rewards.estimateNeedImpressions') }}
      </p>

      <!-- 按周期对齐的预估与实发对比（桌面端宽表，移动端堆叠卡片避免信息截断） -->
      <div v-if="hasOfficialPayouts" class="flex flex-col gap-3">
        <p class="text-sm font-semibold text-text">{{ t('rewards.estimatePeriodTable') }}</p>

        <!-- 移动端堆叠卡片视图（< 640px，§3.3.1 专为窄屏设计） -->
        <ul class="sm:hidden flex flex-col gap-3">
          <li v-for="row in overview.periods" :key="row.periodStart" class="flex flex-col gap-3 p-3 rounded-control bg-sunken-bg">
            <div class="flex items-baseline justify-between gap-2 flex-wrap">
              <span class="text-xs font-semibold text-text tabular-nums">{{ row.periodStart }} — {{ row.periodEnd }}</span>
              <span class="text-xs tabular-nums" :class="row.status === 'pending' ? 'font-semibold text-accent-text' : 'text-secondary-text'">
                {{ statusLabel(row) }} · {{ formatUtcDate(row.payoutDate) }}
              </span>
            </div>
            <dl class="grid grid-cols-3 gap-2">
              <div class="min-w-0 flex flex-col gap-1">
                <dt class="text-xs text-secondary-text">{{ t('rewards.estimateColVerified') }}</dt>
                <dd class="text-sm font-semibold text-text tabular-nums">
                  {{ row.verifiedImpressions === null ? '—' : formatImpressionsCount(row.verifiedImpressions) }}
                </dd>
              </div>
              <div class="min-w-0 flex flex-col gap-1">
                <dt class="text-xs text-secondary-text">{{ t('rewards.estimateColEstimated') }}</dt>
                <dd class="text-sm font-semibold text-text tabular-nums">
                  {{ row.status === 'paid' ? formatUsd(row.estimatedCents) : formatApproxUsd(row.estimatedCents) }}
                </dd>
              </div>
              <div class="min-w-0 flex flex-col gap-1 text-right">
                <dt class="text-xs text-secondary-text">{{ t('rewards.estimateColActual') }}</dt>
                <dd class="text-sm font-semibold text-text tabular-nums">{{ formatUsd(row.actualCents) }}</dd>
              </div>
            </dl>
            <div v-if="row.diffCents !== null || row.ratePerThousandCents !== null || row.belowMinPayout || row.recordedDays < row.expectedDays || row.status === 'current'" class="flex items-baseline justify-between gap-2 flex-wrap pt-2 border-t border-border text-xs tabular-nums">
              <span v-if="row.belowMinPayout" class="font-semibold text-warning">{{ t('rewards.estimateBelowMin') }}</span>
              <span v-else-if="row.diffCents !== null" :class="diffClass(row.diffCents)">{{ t('rewards.estimateDiffShort', { diff: formatDiff(row.diffCents, row.diffPercent) }) }}</span>
              <span v-else-if="row.recordedDays < row.expectedDays || row.status === 'current'" class="text-muted-text">{{ t('rewards.estimateDayProgress', { recorded: row.recordedDays, total: 14 }) }}</span>
              <span v-if="row.ratePerThousandCents !== null" class="text-secondary-text ml-auto">{{ t('rewards.estimateRateUnit', { rate: formatRate(row.ratePerThousandCents) }) }}</span>
            </div>
          </li>
        </ul>

        <!-- 桌面端对比表（>= 640px） -->
        <div class="hidden sm:block payout-table-scroll overflow-x-auto rounded-control border border-border">
          <table class="payout-table w-full text-xs">
            <thead>
              <tr class="bg-sunken-bg text-secondary-text">
                <th scope="col" class="col-left">{{ t('rewards.estimateColPeriod') }}</th>
                <th scope="col" class="col-left">{{ t('rewards.estimateColStatus') }}</th>
                <th scope="col" class="col-right">{{ t('rewards.estimateColVerified') }}</th>
                <th scope="col" class="col-right">{{ t('rewards.estimateColEstimated') }}</th>
                <th scope="col" class="col-right">{{ t('rewards.estimateColActual') }}</th>
                <th scope="col" class="col-right">{{ t('rewards.estimateColDiff') }}</th>
                <th scope="col" class="col-right">{{ t('rewards.estimateColRate') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in overview.periods" :key="row.periodStart">
                <th scope="row" class="col-left text-text tabular-nums">
                  <span>{{ row.periodStart }} — {{ row.periodEnd }}</span>
                  <span v-if="row.recordedDays < row.expectedDays || row.status === 'current'" class="ml-2 text-muted-text">
                    {{ t('rewards.estimateDayProgress', { recorded: row.recordedDays, total: 14 }) }}
                  </span>
                </th>
                <td class="col-left">
                  <span :class="row.status === 'pending' ? 'font-semibold text-accent-text' : row.status === 'current' ? 'text-secondary-text' : 'text-text'">
                    {{ statusLabel(row) }}
                  </span>
                  <span class="ml-2 text-muted-text tabular-nums">{{ formatUtcDate(row.payoutDate) }}</span>
                </td>
                <td class="col-right text-text tabular-nums">
                  {{ row.verifiedImpressions === null ? '—' : row.verifiedImpressions.toLocaleString(locale) }}
                </td>
                <td class="col-right tabular-nums">
                  <span class="text-text">{{ row.status === 'paid' ? formatUsd(row.estimatedCents) : formatApproxUsd(row.estimatedCents) }}</span>
                  <span v-if="row.belowMinPayout" class="block text-warning font-semibold">{{ t('rewards.estimateBelowMin') }}</span>
                </td>
                <td class="col-right font-semibold text-text tabular-nums">
                  {{ formatUsd(row.actualCents) }}
                </td>
                <td class="col-right tabular-nums" :class="diffClass(row.diffCents)">
                  {{ formatDiff(row.diffCents, row.diffPercent) }}
                </td>
                <td class="col-right text-secondary-text tabular-nums">
                  {{ formatRate(row.ratePerThousandCents) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="max-w-2xl text-xs leading-relaxed text-muted-text">{{ t('rewards.estimateNote') }}</p>
      </div>

      <!-- 兼容无官方单笔列表时：刚开通 $0.00 显示唯一一段首期等待说明，其余保留旧版累计变动记录 -->
      <div v-else class="flex flex-col gap-2">
        <p class="text-sm font-semibold text-text">
          {{ t(isFirstPayoutEmpty ? 'rewards.estimateTitle' : 'rewards.payoutChanges') }}
        </p>
        <ul v-if="legacyRecords?.length" class="divide-y divide-border">
          <li v-for="record in legacyRecords" :key="record.observedAt" class="flex items-baseline justify-between gap-3 py-2">
            <time
              class="min-w-0 text-xs text-secondary-text"
              :datetime="new Date(record.observedAt).toISOString()"
              :title="t('rewards.payoutObservedRange', { from: recordedTimeFmt.format(record.fromAt), to: recordedTimeFmt.format(record.observedAt) })"
            >{{ recordedTimeFmt.format(record.observedAt) }}</time>
            <span class="shrink-0 text-sm font-semibold tabular-nums text-text">{{ signedUsdFmt.format(record.changeCents / 100) }}</span>
          </li>
        </ul>
        <p v-else class="text-xs leading-relaxed text-secondary-text">
          {{ t(isFirstPayoutEmpty ? 'rewards.estimateNeedPayout' : ledger ? 'rewards.payoutEmpty' : 'rewards.payoutAwaitingBaseline') }}
        </p>
        <p v-if="legacyRecords?.length" class="text-xs leading-relaxed text-secondary-text">{{ t('rewards.payoutSource') }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.payout-table {
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.payout-table th,
.payout-table td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--color-border);
  white-space: nowrap;
  font-weight: 400;
}

.payout-table tbody tr:last-child th,
.payout-table tbody tr:last-child td {
  border-bottom: 0;
}

.payout-table .col-left {
  text-align: left;
}

.payout-table .col-right {
  text-align: right;
}

.payout-table td.font-semibold {
  font-weight: 600;
}
</style>

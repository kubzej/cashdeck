import type { Pool } from 'pg'
import type { CategoryDirection, OverviewSelectionType } from '../catalog.js'
import { getPragueToday } from '../recurring/schedule.js'
import { financialEventsCte } from '../sql/financial-events.js'
import { withWealthCache } from '../wealth-cache.js'
import { assertOverviewBucketLimit, resolveOverviewGranularity, resolvePreviousOverviewRange, type OverviewGranularity, type OverviewInput, type OverviewSelectionInput } from './domain.js'
import { escapeLikePattern } from '../parsing.js'

export type OverviewCategory = {
  id: string
  name: string
  iconKey: string
  colorKey: string
  direction: CategoryDirection
  amountCzk: number
  transactionCount: number
}

export type OverviewLabel = {
  id: string
  name: string
  incomeCzk: number
  expenseCzk: number
  transactionCount: number
  transferImpactCzk: number
  transferCount: number
}

export type OverviewSeriesPoint = { date: string; valueCzk: number }
export type OverviewFlowPoint = { date: string; incomeCzk: number; expenseCzk: number }

export type OverviewMetrics = {
  range: { dateFrom: string; dateTo: string; earliestActivityDate: string | null; granularity: OverviewGranularity; isFuture?: boolean }
  wealth: { amountCzk: number; changeCzk: number }
  flow: { incomeCzk: number; expenseCzk: number; cashflowCzk: number }
  wealthSeries: OverviewSeriesPoint[]
  flowSeries: OverviewFlowPoint[]
  categories: OverviewCategory[]
  labels: OverviewLabel[]
}

export type OverviewSelectionSeriesPoint = { date: string; amountCzk: number }
export type OverviewSelectionTrend = { previous: { amountCzk: number; dateFrom?: string; dateTo?: string }; series: OverviewSelectionSeriesPoint[] }

export type OverviewSummaryInput = OverviewInput & Pick<OverviewSelectionInput, 'type' | 'id'>
export type OverviewSummary = {
  range: Pick<OverviewMetrics['range'], 'dateFrom' | 'dateTo' | 'granularity'> & { isFuture?: boolean }
  amountCzk: number
  transactionCount: number
  transferCount: number
  category: { iconKey: string; colorKey: string } | null
  trend: OverviewSelectionTrend | null
}

export type OverviewRepository = {
  getSummary(userId: string, input: OverviewSummaryInput): Promise<OverviewSummary>
  getOverview(userId: string, input: OverviewInput): Promise<OverviewMetrics>
  getSelectionTrend(userId: string, input: OverviewSelectionInput): Promise<OverviewSelectionTrend>
}

type BoundsRow = { earliest_activity_date: string | null }
type WealthAndSeriesRow = { wealth_czk: string; change_czk: string; series: Array<{ date: string; value_czk: number }> | string }
type FlowRow = { income_czk: string; expense_czk: string }
type FlowSeriesRow = { bucket_date: string; income_czk: string; expense_czk: string }
type CategoryRow = { id: string; name: string; icon_key: string; color_key: string; direction: CategoryDirection; amount_czk: string; transaction_count: string }
type LabelRow = { id: string; name: string; income_czk: string; expense_czk: string; transaction_count: string; transfer_impact_czk: string; transfer_count: string }

function walletCacheKey(walletIds: string[] | null) {
  return walletIds ? [...walletIds].sort().join(',') : 'all'
}

export function createOverviewRepository(pool: Pool): OverviewRepository {
  return {
    async getSummary(userId, input) {
      const today = getPragueToday()
      // Bounded periods already supply a start; avoid the all-history bounds scan.
      const bounds = input.dateFrom === null
        ? await withWealthCache(`overview:bounds:${userId}:${walletCacheKey(input.walletIds)}`, async () => (await pool.query<BoundsRow>(boundsSql(), [userId, input.walletIds, today])).rows)
        : []
      const { dateFrom, dateTo, isFuture } = resolveActualOverviewRange(input, bounds[0]?.earliest_activity_date ?? null, today)
      const granularity = resolveOverviewGranularity(input.period, dateFrom, dateTo)
      assertOverviewBucketLimit(dateFrom, dateTo, granularity)
      const range = { dateFrom, dateTo, granularity, ...(isFuture ? { isFuture } : {}) }
      const empty = { range, amountCzk: 0, transactionCount: 0, transferCount: 0, category: null, trend: null }
      if (isFuture) return empty
      const parameters = [userId, input.walletIds, dateFrom, dateTo, input.id, input.search === null ? null : escapeLikePattern(input.search)]
      const filter = selectionFilterSql(input.type)
      // Trend is an enhancement: one failed chart query must not hide a successful headline.
      const previousRange = resolvePreviousOverviewRange(input.period, dateFrom, dateTo)
      const previousParameters = previousRange ? [userId, input.walletIds, previousRange.dateFrom, previousRange.dateTo, input.id, parameters[5]] : null
      const trendPromise = previousRange && previousParameters ? Promise.all([
        pool.query<{ amount_czk: string }>(selectionPreviousSql(filter, true), previousParameters),
        pool.query<{ bucket_date: string; amount_czk: string }>(selectionSeriesSql(filter, granularity), parameters),
      ]).then(([previous, series]) => ({
        previous: { amountCzk: Number(previous.rows[0]?.amount_czk ?? '0'), ...previousRange },
        series: series.rows.map((row) => ({ date: row.bucket_date, amountCzk: Number(row.amount_czk) })),
      })).catch(() => null) : Promise.resolve(null)
      const [headline, trend] = await Promise.all([
        pool.query<SelectionHeadlineRow>(selectionHeadlineSql(filter, input.type), parameters),
        trendPromise,
      ])
      const row = headline.rows[0]
      if (!row) return { ...empty, trend }
      return {
        range, amountCzk: Number(row.amount_czk), transactionCount: Number(row.transaction_count),
        transferCount: Number(row.transfer_count),
        category: input.type === 'category' && row.icon_key && row.color_key ? { iconKey: row.icon_key, colorKey: row.color_key } : null,
        trend,
      }
    },

    async getOverview(userId, input) {
      const today = getPragueToday()
      const walletKey = walletCacheKey(input.walletIds)
      const bounds = await withWealthCache(`overview:bounds:${userId}:${walletKey}`, async () => (await pool.query<BoundsRow>(boundsSql(), [userId, input.walletIds, today])).rows)
      const earliestActivityDate = bounds[0]?.earliest_activity_date ?? null
      const { dateFrom, dateTo, isFuture } = resolveActualOverviewRange(input, earliestActivityDate, today)
      const granularity = resolveOverviewGranularity(input.period, dateFrom, dateTo)
      assertOverviewBucketLimit(dateFrom, dateTo, granularity)
      if (isFuture) {
        // Wealth is a stock as of the last known actual date, not a projected cash flow.
        // Never leak today's transactions into a wholly future period; show only the
        // latest confirmed wealth snapshot and no period series or breakdowns.
        const snapshotRows = await withWealthCache(
          `overview:wealth:${userId}:${walletKey}:${today}:${today}:day`,
          async () => (await pool.query<WealthAndSeriesRow>(wealthAndSeriesSql('day'), [userId, input.walletIds, today, today])).rows,
        )
        return {
          range: { dateFrom, dateTo, earliestActivityDate, granularity, isFuture: true },
          wealth: { amountCzk: Number(snapshotRows[0]?.wealth_czk ?? '0'), changeCzk: 0 },
          flow: { incomeCzk: 0, expenseCzk: 0, cashflowCzk: 0 },
          wealthSeries: [], flowSeries: [], categories: [], labels: [],
        }
      }
      // wealthAndSeriesSql only references $1-$4 — it must get exactly that many parameters, or
      // Postgres rejects the bind ("supplies N parameters, but prepared statement requires 4").
      // The search-aware queries reference $5 too, so they need their own, longer array.
      const parameters: unknown[] = [userId, input.walletIds, dateFrom, dateTo]
      const searchParameters: unknown[] = [...parameters, input.search === null ? null : escapeLikePattern(input.search)]

      const [wealthAndSeriesRows, flowResult, flowSeriesResult, categoryResult, labelResult] = await Promise.all([
        withWealthCache(`overview:wealth:${userId}:${walletKey}:${dateFrom}:${dateTo}:${granularity}`, async () => (await pool.query<WealthAndSeriesRow>(wealthAndSeriesSql(granularity), parameters)).rows),
        pool.query<FlowRow>(flowSql(), searchParameters),
        pool.query<FlowSeriesRow>(flowSeriesSql(granularity), searchParameters),
        pool.query<CategoryRow>(categoriesSql(), searchParameters),
        pool.query<LabelRow>(labelsSql(), searchParameters),
      ])

      const wealthAndSeries = wealthAndSeriesRows[0] ?? { wealth_czk: '0', change_czk: '0', series: [] }
      const wealthSeriesRows = typeof wealthAndSeries.series === 'string' ? JSON.parse(wealthAndSeries.series) : wealthAndSeries.series
      const flow = flowResult.rows[0] ?? { income_czk: '0', expense_czk: '0' }
      const incomeCzk = Number(flow.income_czk)
      const expenseCzk = Number(flow.expense_czk)

      const metrics: OverviewMetrics = {
        range: { dateFrom, dateTo, earliestActivityDate, granularity },
        wealth: { amountCzk: Number(wealthAndSeries.wealth_czk), changeCzk: Number(wealthAndSeries.change_czk) },
        flow: { incomeCzk, expenseCzk, cashflowCzk: incomeCzk - expenseCzk },
        wealthSeries: wealthSeriesRows.map((row: { date: string; value_czk: number }) => ({ date: row.date, valueCzk: Number(row.value_czk) })),
        flowSeries: flowSeriesResult.rows.map((row) => ({ date: row.bucket_date, incomeCzk: Number(row.income_czk), expenseCzk: Number(row.expense_czk) })),
        categories: categoryResult.rows.map((row) => ({ id: row.id, name: row.name, iconKey: row.icon_key, colorKey: row.color_key, direction: row.direction, amountCzk: Number(row.amount_czk), transactionCount: Number(row.transaction_count) })),
        labels: labelResult.rows.map((row) => ({
          id: row.id,
          name: row.name,
          incomeCzk: Number(row.income_czk),
          expenseCzk: Number(row.expense_czk),
          transactionCount: Number(row.transaction_count),
          transferImpactCzk: Number(row.transfer_impact_czk),
          transferCount: Number(row.transfer_count),
        })),
      }
      return metrics
    },

    async getSelectionTrend(userId, input) {
      // Same cap as getOverview: the client usually sends the already-capped range from there,
      // but the server must not count future-dated activity if it doesn't.
      const today = getPragueToday()
      const { dateFrom, dateTo, isFuture } = resolveActualOverviewRange(input, null, today)
      if (isFuture) return { previous: { amountCzk: 0 }, series: [] }
      const parameters = [userId, input.walletIds, dateFrom, dateTo, input.id, input.search === null ? null : escapeLikePattern(input.search)]
      const selectionFilter = selectionFilterSql(input.type)

      const [previousResult, seriesResult] = await Promise.all([
        pool.query<{ amount_czk: string }>(selectionPreviousSql(selectionFilter), parameters),
        pool.query<{ bucket_date: string; amount_czk: string }>(selectionSeriesSql(selectionFilter, input.granularity), parameters),
      ])

      return {
        previous: { amountCzk: Number(previousResult.rows[0]?.amount_czk ?? '0') },
        series: seriesResult.rows.map((row) => ({ date: row.bucket_date, amountCzk: Number(row.amount_czk) })),
      }
    },
  }
}

function selectionFilterSql(type: OverviewSelectionType) {
  // Always true (id is always null for 'total') — but still references $5 with a cast, since
  // Postgres can't infer an unreferenced placeholder's type ("could not determine data type of
  // parameter $5") even though nothing here actually needs its value.
  if (type === 'total') return '($5::uuid is null or true)'
  return type === 'category'
    ? 't.category_id = $5::uuid'
    : `exists (select 1 from transaction_labels tl where tl.user_id = $1 and tl.transaction_id = t.id and tl.label_id = $5::uuid)`
}

// Matches feed's search semantics (server/src/feed/repository.ts): category name, wallet name,
// note, labels, and the name of the recurring rule that generated the transaction (if any).
// $searchParam must be a positional placeholder, e.g. '$5' or '$6' — pick the next free one.
function transactionSearchFilterSql(searchParam: string) {
  return `(${searchParam}::text is null or (
    search_category.name ilike '%' || ${searchParam} || '%'
    or search_wallet.name ilike '%' || ${searchParam} || '%'
    or coalesce(t.note, '') ilike '%' || ${searchParam} || '%'
    or exists (
      select 1
      from transaction_labels search_transaction_label
      join labels search_label on search_label.user_id = $1 and search_label.id = search_transaction_label.label_id
      where search_transaction_label.user_id = $1
        and search_transaction_label.transaction_id = t.id
        and search_label.name ilike '%' || ${searchParam} || '%'
    )
    or exists (
      select 1
      from recurring_rule_occurrences search_occurrence
      join recurring_rules search_recurring_rule on search_recurring_rule.user_id = $1 and search_recurring_rule.id = search_occurrence.recurring_rule_id
      where search_occurrence.user_id = $1
        and search_occurrence.transaction_id = t.id
        and search_recurring_rule.name ilike '%' || ${searchParam} || '%'
    )
  ))`
}

// Transfer counterpart of transactionSearchFilterSql: same semantics as the feed's transfer
// search (wallet names, note, labels, generating recurring rule). Expects the `tr`,
// `source_wallet` and `destination_wallet` aliases.
function transferSearchFilterSql(searchParam: string) {
  return `(${searchParam}::text is null or (
    source_wallet.name ilike '%' || ${searchParam} || '%'
    or destination_wallet.name ilike '%' || ${searchParam} || '%'
    or coalesce(tr.note, '') ilike '%' || ${searchParam} || '%'
    or exists (
      select 1
      from transfer_labels search_transfer_label
      join labels search_label on search_label.user_id = $1 and search_label.id = search_transfer_label.label_id
      where search_transfer_label.user_id = $1
        and search_transfer_label.transfer_id = tr.id
        and search_label.name ilike '%' || ${searchParam} || '%'
    )
    or exists (
      select 1
      from recurring_rule_occurrences search_occurrence
      join recurring_rules search_recurring_rule on search_recurring_rule.user_id = $1 and search_recurring_rule.id = search_occurrence.recurring_rule_id
      where search_occurrence.user_id = $1
        and search_occurrence.transfer_id = tr.id
        and search_recurring_rule.name ilike '%' || ${searchParam} || '%'
    )
  ))`
}

type SelectionHeadlineRow = { amount_czk: string; transaction_count: string; transfer_count: string; icon_key: string | null; color_key: string | null }

function selectionHeadlineSql(selectionFilter: string, type: OverviewSelectionType) {
  // Unlike the full overview, aggregate exactly the selected scope and never build wealth,
  // category/label breakdowns or chart series unrelated to this card.
  const transferCount = type === 'label' ? `(
      select count(*)::text from transfers tr
      join wallets source_wallet on source_wallet.user_id = tr.user_id and source_wallet.id = tr.source_wallet_id and not source_wallet.is_hidden
      join wallets destination_wallet on destination_wallet.user_id = tr.user_id and destination_wallet.id = tr.destination_wallet_id and not destination_wallet.is_hidden
      left join wallet_scope source_scope on source_scope.id = tr.source_wallet_id
      left join wallet_scope destination_scope on destination_scope.id = tr.destination_wallet_id
      where tr.user_id = $1 and tr.transfer_date between $3::date and $4::date
        and ((source_scope.id is not null and tr.transfer_date >= source_scope.opening_balance_date)
          or (destination_scope.id is not null and tr.transfer_date >= destination_scope.opening_balance_date))
        and exists (select 1 from transfer_labels tl where tl.user_id = $1 and tl.transfer_id = tr.id and tl.label_id = $5::uuid)
        and ${transferSearchFilterSql('$6')}
    )` : "'0'::text"
  return `with ${walletScope()}
    select coalesce(sum(case search_category.direction when 'income' then t.amount_czk else -t.amount_czk end), 0)::text as amount_czk,
      count(*)::text as transaction_count, ${transferCount} as transfer_count,
      min(search_category.icon_key::text) as icon_key, min(search_category.color_key::text) as color_key
    from transactions t
    join wallet_scope w on w.id = t.wallet_id
    join categories search_category on search_category.user_id = $1 and search_category.id = t.category_id
    join wallets search_wallet on search_wallet.user_id = $1 and search_wallet.id = t.wallet_id
    where t.user_id = $1 and t.transaction_date >= w.opening_balance_date
      and t.transaction_date between $3::date and $4::date
      and ${selectionFilter}
      and ${transactionSearchFilterSql('$6')}`
}

function selectionPreviousSql(selectionFilter: string, explicitWindow = false) {
  // The legacy selection endpoint still accepts a raw custom date range. The summary endpoint
  // has an explicit calendar period and binds the already-resolved comparison window.
  const previousWindow = explicitWindow
    ? 'select $3::date as previous_from, $4::date as previous_to'
    : 'select $3::date - (($4::date - $3::date) + 1) as previous_from, $3::date - 1 as previous_to'
  return `with ${walletScope()},
    previous_window as (
      ${previousWindow}
    ),
    filtered_transactions as (
      select t.id, t.amount_czk, t.category_id
      from transactions t
      join wallet_scope w on w.id = t.wallet_id
      join categories search_category on search_category.user_id = $1 and search_category.id = t.category_id
      join wallets search_wallet on search_wallet.user_id = $1 and search_wallet.id = t.wallet_id
      cross join previous_window
      where t.user_id = $1
        and t.transaction_date >= w.opening_balance_date
        and t.transaction_date between previous_window.previous_from and previous_window.previous_to
        and ${selectionFilter}
        and ${transactionSearchFilterSql('$6')}
    )
    select coalesce(sum(case c.direction when 'income' then t.amount_czk else -t.amount_czk end), 0)::text as amount_czk
    from filtered_transactions t
    join categories c on c.user_id = $1 and c.id = t.category_id`
}

function selectionSeriesSql(selectionFilter: string, granularity: OverviewGranularity) {
  const interval = granularity === 'day' ? "interval '1 day'" : granularity === 'month' ? "interval '1 month'" : "interval '3 months'"
  const truncation = granularity === 'day' ? 'day' : granularity === 'month' ? 'month' : 'quarter'
  return `with ${walletScope()},
    filtered_transactions as (
      select t.id, t.amount_czk, t.category_id, t.transaction_date
      from transactions t
      join wallet_scope w on w.id = t.wallet_id
      join categories search_category on search_category.user_id = $1 and search_category.id = t.category_id
      join wallets search_wallet on search_wallet.user_id = $1 and search_wallet.id = t.wallet_id
      where t.user_id = $1
        and t.transaction_date >= w.opening_balance_date
        and t.transaction_date between $3::date and $4::date
        and ${selectionFilter}
        and ${transactionSearchFilterSql('$6')}
    ),
    buckets as (
      select bucket_start::date
      from generate_series(date_trunc('${truncation}', $3::date)::date, date_trunc('${truncation}', $4::date)::date, ${interval}) bucket_start
    ),
    bucket_amounts as (
      select date_trunc('${truncation}', t.transaction_date)::date as bucket_start,
        sum(case c.direction when 'income' then t.amount_czk else -t.amount_czk end)::bigint as amount_czk
      from filtered_transactions t
      join categories c on c.user_id = $1 and c.id = t.category_id
      group by 1
    )
    select to_char(b.bucket_start, 'YYYY-MM-DD') as bucket_date, coalesce(a.amount_czk, 0)::text as amount_czk
    from buckets b
    left join bucket_amounts a on a.bucket_start = b.bucket_start
    order by b.bucket_start asc`
}

export function resolveActualOverviewRange(input: Pick<OverviewInput, 'dateFrom' | 'dateTo'>, earliestActivityDate: string | null, today: string) {
  const dateFrom = input.dateFrom ?? earliestActivityDate ?? today
  const requestedTo = input.dateTo ?? today
  const isFuture = dateFrom > today
  return { dateFrom, dateTo: isFuture ? requestedTo : clampToToday(requestedTo, today), isFuture }
}

function clampToToday(value: string, today: string) {
  return value > today ? today : value
}

function walletScope() {
  return `wallet_scope as (
    select id, opening_balance_czk, opening_balance_date
    from wallets
    where user_id = $1
      and not is_hidden
      and ($2::uuid[] is null or id = any($2::uuid[]))
  )`
}

function financialEvents() {
  return `${walletScope()}, ${financialEventsCte}`
}

function boundsSql() {
  return `with ${financialEvents()}
    select to_char(min(event_date), 'YYYY-MM-DD') as earliest_activity_date
    from financial_events
    where event_date <= $3::date`
}

// Combines the old wealthSql + wealthSeriesSql into one round trip sharing one evaluation of
// financial_events (materialized above) — this CTE scans the user's entire financial history,
// so re-running it per query used to mean 2x that scan on every Overview load. See
// alethea-knowledge/.../plans/cashdeck/2026-08-21-performance-scaling/context.md finding 1.
function wealthAndSeriesSql(granularity: OverviewGranularity) {
  const interval = granularity === 'day' ? "interval '1 day'" : granularity === 'month' ? "interval '1 month'" : "interval '3 months'"
  const truncation = granularity === 'day' ? 'day' : granularity === 'month' ? 'month' : 'quarter'
  return `with ${financialEvents()},
    wealth as (
      select
        coalesce(sum(delta_czk) filter (where event_date <= $4::date), 0)::bigint as wealth_czk,
        coalesce(sum(delta_czk) filter (where event_date >= $3::date and event_date <= $4::date), 0)::bigint as change_czk
      from financial_events
    ),
    base as (
      select coalesce(sum(delta_czk) filter (where event_date < $3::date), 0)::bigint as amount_czk
      from financial_events
    ),
    buckets as (
      select bucket_start::date
      from generate_series(date_trunc('${truncation}', $3::date)::date, date_trunc('${truncation}', $4::date)::date, ${interval}) bucket_start
    ),
    bucket_deltas as (
      select date_trunc('${truncation}', event_date)::date as bucket_start, sum(delta_czk)::bigint as delta_czk
      from financial_events
      where event_date between $3::date and $4::date
      group by 1
    ),
    series as (
      select b.bucket_start,
        (base.amount_czk + sum(coalesce(d.delta_czk, 0)) over (order by b.bucket_start rows unbounded preceding))::bigint as value_czk
      from buckets b
      cross join base
      left join bucket_deltas d on d.bucket_start = b.bucket_start
    )
    select
      (select wealth_czk from wealth)::text as wealth_czk,
      (select change_czk from wealth)::text as change_czk,
      coalesce(
        json_agg(json_build_object('date', to_char(series.bucket_start, 'YYYY-MM-DD'), 'value_czk', series.value_czk) order by series.bucket_start),
        '[]'::json
      ) as series
    from series`
}

function transactionScope() {
  return `with ${walletScope()}, filtered_transactions as (
    select t.id, t.amount_czk, t.transaction_date, t.category_id
    from transactions t
    join wallet_scope w on w.id = t.wallet_id
    join categories search_category on search_category.user_id = $1 and search_category.id = t.category_id
    join wallets search_wallet on search_wallet.user_id = $1 and search_wallet.id = t.wallet_id
    where t.user_id = $1
      and t.transaction_date >= w.opening_balance_date
      and t.transaction_date between $3::date and $4::date
      and ${transactionSearchFilterSql('$5')}
  )`
}

function flowSql() {
  return `${transactionScope()}
    select
      coalesce(sum(t.amount_czk) filter (where c.direction = 'income'), 0)::text as income_czk,
      coalesce(sum(t.amount_czk) filter (where c.direction = 'expense'), 0)::text as expense_czk
    from filtered_transactions t
    join categories c on c.user_id = $1 and c.id = t.category_id`
}

function flowSeriesSql(granularity: OverviewGranularity) {
  const truncation = granularity === 'day' ? 'day' : granularity === 'month' ? 'month' : 'quarter'
  return `${transactionScope()}
    select to_char(date_trunc('${truncation}', t.transaction_date)::date, 'YYYY-MM-DD') as bucket_date,
      coalesce(sum(t.amount_czk) filter (where c.direction = 'income'), 0)::text as income_czk,
      coalesce(sum(t.amount_czk) filter (where c.direction = 'expense'), 0)::text as expense_czk
    from filtered_transactions t
    join categories c on c.user_id = $1 and c.id = t.category_id
    group by 1
    order by 1 asc`
}

function categoriesSql() {
  return `${transactionScope()}
    select c.id, c.name, c.icon_key, c.color_key, c.direction,
      sum(t.amount_czk)::text as amount_czk,
      count(*)::text as transaction_count
    from filtered_transactions t
    join categories c on c.user_id = $1 and c.id = t.category_id
    group by c.id, c.name, c.icon_key, c.color_key, c.direction
    order by sum(t.amount_czk) desc, c.name asc`
}

function labelsSql() {
  return `with ${walletScope()},
    filtered_transactions as (
      select t.id, t.amount_czk, t.category_id
      from transactions t
      join wallet_scope w on w.id = t.wallet_id
      join categories search_category on search_category.user_id = $1 and search_category.id = t.category_id
      join wallets search_wallet on search_wallet.user_id = $1 and search_wallet.id = t.wallet_id
      where t.user_id = $1
        and t.transaction_date >= w.opening_balance_date
        and t.transaction_date between $3::date and $4::date
        and ${transactionSearchFilterSql('$5')}
    ),
    transaction_label_totals as (
      select l.id, l.name,
        coalesce(sum(t.amount_czk) filter (where c.direction = 'income'), 0)::bigint as income_czk,
        coalesce(sum(t.amount_czk) filter (where c.direction = 'expense'), 0)::bigint as expense_czk,
        count(distinct t.id)::bigint as transaction_count,
        0::bigint as transfer_impact_czk,
        0::bigint as transfer_count
      from filtered_transactions t
      join categories c on c.user_id = $1 and c.id = t.category_id
      join transaction_labels tl on tl.user_id = $1 and tl.transaction_id = t.id
      join labels l on l.user_id = $1 and l.id = tl.label_id
      group by l.id, l.name
    ),
    transfer_label_totals as (
      select l.id, l.name,
        0::bigint as income_czk,
        0::bigint as expense_czk,
        0::bigint as transaction_count,
        coalesce(sum(
          case when $2::uuid[] is null then 0 else
            case when source_scope.id is not null and tr.transfer_date >= source_scope.opening_balance_date then -tr.amount_czk else 0 end
            + case when destination_scope.id is not null and tr.transfer_date >= destination_scope.opening_balance_date then tr.amount_czk else 0 end
          end
        ), 0)::bigint as transfer_impact_czk,
        count(distinct tr.id)::bigint as transfer_count
      from transfers tr
      join wallets source_wallet on source_wallet.user_id = tr.user_id and source_wallet.id = tr.source_wallet_id and not source_wallet.is_hidden
      join wallets destination_wallet on destination_wallet.user_id = tr.user_id and destination_wallet.id = tr.destination_wallet_id and not destination_wallet.is_hidden
      left join wallet_scope source_scope on source_scope.id = tr.source_wallet_id
      left join wallet_scope destination_scope on destination_scope.id = tr.destination_wallet_id
      join transfer_labels tl on tl.user_id = $1 and tl.transfer_id = tr.id
      join labels l on l.user_id = $1 and l.id = tl.label_id
      where tr.user_id = $1
        and tr.transfer_date between $3::date and $4::date
        and (
          (source_scope.id is not null and tr.transfer_date >= source_scope.opening_balance_date)
          or (destination_scope.id is not null and tr.transfer_date >= destination_scope.opening_balance_date)
        )
        and ${transferSearchFilterSql('$5')}
      group by l.id, l.name
    ),
    label_totals as (
      select * from transaction_label_totals
      union all
      select * from transfer_label_totals
    )
    select id, name,
      sum(income_czk)::text as income_czk,
      sum(expense_czk)::text as expense_czk,
      sum(transaction_count)::text as transaction_count,
      sum(transfer_impact_czk)::text as transfer_impact_czk,
      sum(transfer_count)::text as transfer_count
    from label_totals
    group by id, name
    order by greatest(
      abs(sum(income_czk) - sum(expense_czk) + sum(transfer_impact_czk)),
      sum(income_czk),
      sum(expense_czk)
    ) desc, name asc`
}

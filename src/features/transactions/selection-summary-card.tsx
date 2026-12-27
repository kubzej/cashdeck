import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Landmark, Search, Tags, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import { LoadError } from '../../components/load-error'
import { formatItemCount, formatTransactionCount } from '../../lib/format'
import { isAbortError } from '../../lib/api-client'
import { Card } from '../../components/ui/card'
import { Skeleton } from '../../components/ui/skeleton'
import { formatCzk } from '../../lib/format-czk'
import { parseIsoDate } from '../../lib/prague-date'
import { useChartCursor } from '../../lib/chart-cursor'
import './selection-summary-card.css'
import { CategoryIcon } from '../categories/category-icon'
import { resolveFeedDateRange, type FeedFilterValue } from '../feed/feed-filters'
import { getOverviewSummary, type OverviewGranularity, type OverviewSummary, type OverviewSelectionTrend } from '../overview/api'
import type { OverviewSelection } from '../overview/overview-screen'
import { getTrendDelta, type TrendDelta } from './trend-delta'

// `selection` is optional: without it, the card shows the running total for whatever the current
// filters (wallets, date range, and — like any other filter — search text) resolve to, instead of
// one specific category/label. `search` is the already-debounced value from the parent so this
// card and the transaction list below it settle on the same moment, not independently.
export function SelectionSummaryCard({ filters, selection, search }: { filters: FeedFilterValue; selection?: OverviewSelection; search: string }) {
  const range = resolveFeedDateRange(filters)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [summary, setSummary] = useState<OverviewSummary | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const walletKey = filters.walletIds.join(',')

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    void getOverviewSummary({ type: selection?.type ?? 'total', id: selection?.id, walletIds: filters.walletIds, period: filters.period, dateFrom: range.dateFrom, dateTo: range.dateTo, search: search || undefined, signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) { setSummary(result); setStatus('ready') } })
      .catch((error: unknown) => { if (!controller.signal.aborted && !isAbortError(error)) setStatus('error') })
    return () => controller.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the deps list stable wallet/date fields, not new array/object identities
  }, [walletKey, filters.period, range.dateFrom, range.dateTo, selection?.type, selection?.id, search, retryKey])

  if (status === 'loading') return <Card aria-label="Načítání přehledu výběru" padding="none" className="selection-summary selection-summary--loading"><Skeleton className="h-10 w-10" /><div><Skeleton className="h-4 w-28" /><Skeleton className="mt-1 h-3 w-20" /></div></Card>
  if (status === 'error') return <LoadError title="Přehled se nepodařilo načíst" layout="inline" onRetry={() => setRetryKey((current) => current + 1)} />

  const series = summary?.trend?.series ?? []
  const amountCzk = summary?.amountCzk ?? 0
  const delta = summary?.trend ? getTrendDelta(amountCzk, summary.trend.previous.amountCzk) : null
  const comparisonLabel = formatComparisonLabel(summary?.trend?.previous)
  const transactionCount = summary?.transactionCount ?? 0
  const granularity = summary?.range.granularity ?? 'day'

  if (!selection) {
    return <SummaryCard
      icon={search ? <Search aria-hidden="true" /> : <Wallet aria-hidden="true" />}
      title={search ? 'Vyhledávání' : 'Čistý tok'}
      name={search ? `„${search}“` : undefined}
      meta={formatTransactionCount(transactionCount)}
      amountCzk={amountCzk}
      delta={delta}
      series={series}
      granularity={granularity}
      comparisonLabel={comparisonLabel}
    />
  }

  if (selection.type === 'category') {
    const category = summary?.category
    return <SummaryCard
      icon={category ? <CategoryIcon iconKey={category.iconKey} colorKey={category.colorKey} /> : <Landmark aria-hidden="true" />}
      colorKey={category?.colorKey}
      title="Kategorie"
      name={selection.name}
      meta={formatTransactionCount(transactionCount)}
      amountCzk={amountCzk}
      delta={delta}
      series={series}
      granularity={granularity}
      comparisonLabel={comparisonLabel}
    />
  }

  const count = transactionCount + (summary?.transferCount ?? 0)
  return <SummaryCard icon={<Tags aria-hidden="true" />} title="Štítek" name={selection.name} meta={formatItemCount(count)} amountCzk={amountCzk} delta={delta} series={series} granularity={granularity} comparisonLabel={comparisonLabel} />
}

function SummaryCard({ icon, colorKey, title, name, meta, amountCzk, delta, series, granularity, comparisonLabel }: { icon: ReactNode; colorKey?: string; title: string; name?: string; meta: string; amountCzk: number; delta: TrendDelta | null; series: OverviewSelectionTrend['series']; granularity: OverviewGranularity; comparisonLabel: string }) {
  return <Card padding="none" className="selection-summary">
    <div className="selection-summary__header">
      <span className={`selection-summary__icon ${colorKey ? `color-key--${colorKey}` : ''}`.trim()}>{icon}</span>
      <span className="selection-summary__kicker">{title}</span>
      {name ? <strong className="selection-summary__name">{name}</strong> : null}
    </div>
    <div className="selection-summary__headline">
      <strong className={amountCzk < 0 ? 'selection-summary__amount selection-summary__amount--expense' : 'selection-summary__amount'}>{formatCzk(amountCzk, { signed: true })}</strong>
      {delta ? <TrendNote delta={delta} comparisonLabel={comparisonLabel} /> : null}
    </div>
    <small className="selection-summary__meta">{meta}{delta?.comparable ? <span>{comparisonLabel}</span> : null}</small>
    {series.length > 1 ? <Sparkline points={series} granularity={granularity} /> : null}
  </Card>
}

function formatComparisonLabel(previous: OverviewSelectionTrend['previous'] | undefined) {
  if (!previous?.dateFrom || !previous.dateTo) return 'oproti předchozímu období'
  const from = parseIsoDate(previous.dateFrom)
  const to = parseIsoDate(previous.dateTo)
  const full = (date: Date) => new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' }).format(date)
  if (previous.dateFrom === previous.dateTo) return `oproti ${full(to)}`
  if (from.getFullYear() === to.getFullYear() && from.getMonth() === to.getMonth()) return `oproti ${from.getDate()}.–${full(to)}`
  if (from.getFullYear() === to.getFullYear()) return `oproti ${from.getDate()}. ${from.getMonth() + 1}. – ${full(to)}`
  return `oproti ${full(from)} – ${full(to)}`
}

function TrendNote({ delta, comparisonLabel }: { delta: TrendDelta; comparisonLabel: string }) {
  const title = delta.comparable ? `${delta.label} ${comparisonLabel}` : delta.label
  return <span className={`selection-summary__trend selection-summary__trend--${delta.tone}`} title={title} aria-label={title}>
    {delta.tone === 'positive' ? <TrendingUp aria-hidden="true" /> : delta.tone === 'negative' ? <TrendingDown aria-hidden="true" /> : null}
    {delta.label}
  </span>
}

// The bars and hatched cumulative area share one linear signed scale, and zero is truly zero.
function Sparkline({ points, granularity }: { points: OverviewSelectionTrend['series']; granularity: OverviewGranularity }) {
  const { activeIndex, sliderProps } = useChartCursor(points.length, 'centers', true)
  const totals = cumulativeAmounts(points)
  const top = Math.max(...totals, ...points.map((point) => point.amountCzk), 0)
  const bottom = Math.min(...totals, ...points.map((point) => point.amountCzk), 0)
  const span = top - bottom || 1
  const zero = top === bottom ? 50 : top / span * 100
  const toX = (index: number) => (index + 0.5) / points.length * 100
  const toY = (value: number) => zero - value / span * 100
  const line = totals.map((value, index) => `${toX(index).toFixed(2)}% ${toY(value).toFixed(2)}%`)
  const area = `polygon(${line.join(', ')}, ${toX(points.length - 1).toFixed(2)}% ${zero}%, ${toX(0).toFixed(2)}% ${zero}%)`
  const barStyle = (amountCzk: number): CSSProperties => amountCzk >= 0
    ? { bottom: `${100 - zero}%`, height: `${amountCzk / span * 100}%` }
    : { top: `${zero}%`, height: `${-amountCzk / span * 100}%` }
  const activePoint = activeIndex === null ? null : points[activeIndex]
  const sliderPoint = points[activeIndex ?? 0]
  const valueText = `${formatBucketDate(sliderPoint.date, granularity)}: ${formatCzk(sliderPoint.amountCzk, { signed: true })}, celkem ${formatCzk(totals[activeIndex ?? 0], { signed: true })}`

  return <div className="selection-summary__sparkline-wrap">
    <div className="selection-summary__sparkline focus-ring" {...sliderProps('Vývoj čistého toku', valueText)}>
      <div className="selection-summary__sparkline-total" style={{ clipPath: area } as CSSProperties} aria-hidden="true" />
      <div className="selection-summary__sparkline-zero" style={{ top: `${zero}%` } as CSSProperties} aria-hidden="true" />
      {points.map((point, index) => <span
        key={point.date}
        className={point.amountCzk < 0 ? 'is-negative' : point.amountCzk > 0 ? 'is-positive' : 'is-neutral'}
        aria-hidden="true"
        data-active={activeIndex === index || undefined}
      ><i style={barStyle(point.amountCzk)} /></span>)}
    </div>
    <div className="selection-summary__sparkline-dates"><span>{formatBucketDate(points[0].date, granularity)}</span><span>{formatBucketDate(points.at(-1)?.date ?? points[0].date, granularity)}</span></div>
    {activePoint && activeIndex !== null ? <div className="selection-summary__sparkline-tooltip">
      <span>{formatBucketDate(activePoint.date, granularity)}</span>
      <strong>{formatCzk(activePoint.amountCzk, { signed: true })}</strong>
      <span>Celkem {formatCzk(totals[activeIndex], { signed: true })}</span>
    </div> : null}
  </div>
}

function cumulativeAmounts(points: OverviewSelectionTrend['series']) {
  let running = 0
  return points.map((point) => (running += point.amountCzk))
}

function formatBucketDate(value: string, granularity: OverviewGranularity) {
  const date = parseIsoDate(value)
  if (granularity === 'day') return new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
  if (granularity === 'month') return new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric' }).format(date)
  return `Q${Math.floor(date.getMonth() / 3) + 1} ${date.getFullYear()}`
}



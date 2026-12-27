import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { BarChart3, Tags } from 'lucide-react'
import { LoadError } from '../../components/load-error'
import { parseIsoDate } from '../../lib/prague-date'
import { useChartCursor } from '../../lib/chart-cursor'
import { isAbortError } from '../../lib/api-client'
import { formatCompactMoney, formatItemCount, formatPercent, formatTransactionCount } from '../../lib/format'
import { Card } from '../../components/ui/card'
import { EmptyState, EmptyStateTitle } from '../../components/ui/empty-state'
import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group'
import { formatCzk } from '../../lib/format-czk'
import { CategoryIcon } from '../categories/category-icon'
import { createDefaultFeedFilters, FeedFilters, isNavigablePeriod, resolveFeedDateRange, type FeedFilterValue } from '../feed/feed-filters'
import { FeedPeriodPager } from '../feed/feed-period-pager'
import { OverviewSkeleton } from './overview-skeleton'
import { useWalletFilterOptions } from '../feed/use-wallet-filter-options'
import { getOverview, type OverviewCategory, type OverviewGranularity, type OverviewLabel, type OverviewMetrics } from './api'
import './overview.css'

type OverviewMode = 'total' | 'income' | 'expense' | 'cashflow'
export type OverviewSelection = { type: 'category' | 'label'; id: string; name: string }

export function OverviewScreen({ onOpenTransactions }: { onOpenTransactions: (filters: FeedFilterValue, selection: OverviewSelection) => void }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const { wallets, walletStatus, retryWallets } = useWalletFilterOptions()
  const [metrics, setMetrics] = useState<OverviewMetrics | null>(null)
  const [filters, setFilters] = useState<FeedFilterValue>(createDefaultFeedFilters)
  const [mode, setMode] = useState<OverviewMode>('total')
  const [reloadToken, setReloadToken] = useState(0)

  const range = resolveFeedDateRange(filters)
  const walletFilterKey = filters.walletIds.join(',')
  const requestKey = JSON.stringify({ walletFilterKey, period: filters.period, periodAnchor: filters.periodAnchor, ...range, reloadToken })

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    void getOverview({ walletIds: filters.walletIds, period: filters.period, ...range, signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return
      setMetrics(result)
      setStatus('ready')
    }).catch((error: unknown) => {
      if (controller.signal.aborted || isAbortError(error)) return
      setStatus('error')
    })
    return () => controller.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the deps list the stable walletKey and date fields, not the walletIds array / range object that get a new identity on every render
  }, [requestKey])

  function setOverviewFilters(next: FeedFilterValue) {
    setFilters((current) => ({ ...next, search: current.search }))
  }

  const content = status === 'loading' ? <OverviewSkeleton />
    : status === 'error' ? <LoadError title="Přehled se nepodařilo načíst" className="overview-feedback" onRetry={() => setReloadToken((current) => current + 1)} />
      : metrics ? <OverviewContent metrics={metrics} mode={mode} onModeChange={setMode} onOpenTransactions={(selection) => onOpenTransactions(filters, selection)} />
        : null

  return <section className="overview-screen" aria-label="Přehled financí">
    <FeedFilters wallets={wallets} walletStatus={walletStatus} onRetryWallets={retryWallets} value={filters} onChange={setOverviewFilters} showSearch={false} ariaLabel="Filtry přehledu" />
    {isNavigablePeriod(filters.period) ? <FeedPeriodPager period={filters.period} periodAnchor={filters.periodAnchor} earliestActivityDate={metrics?.range.earliestActivityDate ?? null} onNavigate={(periodAnchor) => setFilters((current) => ({ ...current, periodAnchor }))}>{content}</FeedPeriodPager> : content}
  </section>
}

function OverviewContent({ metrics, mode, onModeChange, onOpenTransactions }: { metrics: OverviewMetrics; mode: OverviewMode; onModeChange: (mode: OverviewMode) => void; onOpenTransactions: (selection: OverviewSelection) => void }) {
  const primary = getPrimaryMetric(metrics, mode)
  const categories = metrics.categories.filter((category) => mode === 'income' ? category.direction === 'income' : mode === 'expense' ? category.direction === 'expense' : true)
  const labels = metrics.labels.map((label) => getLabelDisplay(label, mode)).filter((label) => label.magnitudeCzk > 0)
  const categoryTitle = mode === 'income' ? 'Kategorie příjmů' : mode === 'expense' ? 'Kategorie výdajů' : 'Kategorie'
  const labelTitle = mode === 'income' ? 'Štítky příjmů' : mode === 'expense' ? 'Štítky výdajů' : 'Štítky'

  return <div className="overview-content">
    <ToggleGroup type="single" value={mode} onValueChange={(value) => { if (isOverviewMode(value)) onModeChange(value) }} width="full" className="overview-mode" aria-label="Typ přehledu">
      <ToggleGroupItem value="total">Celkem</ToggleGroupItem>
      <ToggleGroupItem value="income">Příjmy</ToggleGroupItem>
      <ToggleGroupItem value="expense">Výdaje</ToggleGroupItem>
      <ToggleGroupItem value="cashflow">Cashflow</ToggleGroupItem>
    </ToggleGroup>

    <Card padding="none" className="overview-hero">
      <div className="overview-hero__headline" aria-label={primary.label}>
        <span>{primary.label}</span>
        <strong className={`overview-hero__amount overview-hero__amount--${primary.tone}`}>{formatSignedMoney(primary.amountCzk, primary.signed)}</strong>
        {mode === 'total' && !metrics.range.isFuture ? <small>Změna v období {formatCzk(metrics.wealth.changeCzk, { signed: true })}</small> : null}
      </div>
      <section className="overview-chart-section" aria-labelledby="overview-chart-title">
        <div className="overview-section-heading"><div><h2 id="overview-chart-title">{mode === 'total' ? 'Vývoj bohatství' : 'Tok peněz'}</h2><p>{formatRange(metrics.range.dateFrom, metrics.range.dateTo)}</p></div></div>
        {metrics.range.isFuture ? <p className="overview-future-note">V tomto budoucím období zatím nejsou skutečné transakce.{mode === 'total' ? ' Zobrazené bohatství je dnešní stav, nikoli odhad.' : ''}</p> : mode === 'total' ? <WealthChart points={metrics.wealthSeries} granularity={metrics.range.granularity} /> : <FlowChart points={metrics.flowSeries} mode={mode} granularity={metrics.range.granularity} />}
      </section>
    </Card>

    <BreakdownSection title={categoryTitle} emptyText="V tomto období nejsou žádné kategorie.">
      {categories.length ? <CategoryBreakdown categories={categories} mode={mode} onOpenTransactions={onOpenTransactions} /> : null}
    </BreakdownSection>

    <BreakdownSection title={labelTitle} emptyText="V tomto období nejsou žádné štítky.">
      {labels.length ? <LabelBreakdown labels={labels} onOpenTransactions={onOpenTransactions} /> : null}
    </BreakdownSection>
  </div>
}

function BreakdownSection({ title, emptyText, children }: { title: string; emptyText: string; children: ReactNode }) {
  const hasChildren = Boolean(children)
  return <section className="overview-breakdown" aria-label={title}><div className="overview-section-heading"><div><h2>{title}</h2></div></div>{hasChildren ? children : <EmptyState variant="quiet" size="sm" className="overview-empty"><EmptyStateTitle>{emptyText}</EmptyStateTitle></EmptyState>}</section>
}

function CategoryBreakdown({ categories, mode, onOpenTransactions }: { categories: OverviewCategory[]; mode: OverviewMode; onOpenTransactions: (selection: OverviewSelection) => void }) {
  const maxAmount = Math.max(...categories.map((category) => category.amountCzk), 1)
  const total = categories.reduce((sum, category) => sum + category.amountCzk, 0)
  // The donut states shares of a whole, which only means something within one direction; with
  // income and expenses in the same list (Celkem, Cashflow) it would compare unlike amounts.
  const showDonut = total > 0 && (mode === 'income' || mode === 'expense')
  return <>{showDonut ? <CategoryDonut categories={categories} /> : null}<div className="overview-breakdown-list">{categories.map((category) => <Card render={<button type="button" onClick={() => onOpenTransactions({ type: 'category', id: category.id, name: category.name })} />} interactive padding="none" className="overview-breakdown-row" key={category.id}>
    <span className={`overview-breakdown-row__icon color-key--${category.colorKey}`}><CategoryIcon iconKey={category.iconKey} colorKey={category.colorKey} /></span>
    <span className="overview-breakdown-row__content"><span className="overview-breakdown-row__name">{category.name}</span><span className="overview-breakdown-row__meta">{formatTransactionCount(category.transactionCount)}{showDonut ? ` (${formatPercent(category.amountCzk / total * 100)})` : ''}</span><span className="overview-breakdown-row__bar"><i style={{ '--overview-bar-size': `${category.amountCzk / maxAmount * 100}%` } as CSSProperties} /></span></span>
    <strong className={category.direction === 'income' ? 'is-positive' : mode === 'total' ? 'is-negative' : 'is-negative'}>{category.direction === 'income' ? '+' : '-'}{formatCzk(category.amountCzk)}</strong>
  </Card>)}</div></>
}

function CategoryDonut({ categories }: { categories: OverviewCategory[] }) {
  const total = categories.reduce((sum, category) => sum + category.amountCzk, 0)
  const shares = categories.map((category) => category.amountCzk / total * 100)
  const segments: DonutSegment[] = categories.map((category, index) => ({
    category,
    share: shares[index],
    offset: shares.slice(0, index).reduce((sum, share) => sum + share, 0),
  }))
  const annotations = selectDonutAnnotations(segments)
  return <Card aria-label="Podíl kategorií" padding="none" className="overview-category-donut">
    <div className="overview-category-donut__canvas">
      <svg viewBox="0 0 220 220" role="img" aria-label="Podíl všech kategorií v období">
        <circle className="overview-category-donut__track" cx="110" cy="110" r="45" />
        {segments.map(({ category, share, offset: segmentOffset }) => <circle
            key={category.id}
            className={`overview-category-donut__segment color-key--${category.colorKey}`}
            cx="110"
            cy="110"
            r="45"
            pathLength="100"
            strokeDasharray={`${share} ${100 - share}`}
            strokeDashoffset={-segmentOffset}
          />)}
        {annotations.map(({ category, startX, startY, endX, endY }) => <line className={`overview-category-donut__leader color-key--${category.colorKey}`} key={category.id} x1={startX} y1={startY} x2={endX} y2={endY} />)}
      </svg>
      {annotations.map(({ category, share, x, y }) => <div className={`overview-category-donut__annotation color-key--${category.colorKey}`} key={category.id} style={{ left: `${x / 220 * 100}%`, top: `${y / 220 * 100}%` }}>
        <span className="overview-category-donut__annotation-badge"><CategoryIcon iconKey={category.iconKey} colorKey={category.colorKey} /></span>
        <span className="overview-category-donut__percentage">{formatPercent(share)}</span>
      </div>)}
    </div>
  </Card>
}

type DonutSegment = { category: OverviewCategory; share: number; offset: number }

function selectDonutAnnotations(segments: DonutSegment[]) {
  return segments.filter((segment) => segment.share >= 2.5).sort((left, right) => right.share - left.share).slice(0, 6).map((segment) => {
    const angle = ((segment.offset + segment.share / 2) / 100) * Math.PI * 2 - Math.PI / 2
    const cosine = Math.cos(angle)
    const sine = Math.sin(angle)
    const x = 110 + cosine * 88
    const y = 110 + sine * 88
    return {
      ...segment,
      x,
      y,
      startX: 110 + cosine * 57,
      startY: 110 + sine * 57,
      endX: 110 + cosine * 74,
      endY: 110 + sine * 74,
    }
  })
}

function LabelBreakdown({ labels, onOpenTransactions }: { labels: LabelDisplay[]; onOpenTransactions: (selection: OverviewSelection) => void }) {
  const maxAmount = Math.max(...labels.map((label) => label.magnitudeCzk), 1)
  return <div className="overview-breakdown-list">{labels.map((label) => <Card render={<button type="button" onClick={() => onOpenTransactions({ type: 'label', id: label.id, name: label.name })} />} interactive padding="none" className="overview-breakdown-row" key={label.id}>
    <span className="overview-breakdown-row__icon overview-breakdown-row__icon--label"><Tags aria-hidden="true" /></span>
    <span className="overview-breakdown-row__content"><span className="overview-breakdown-row__name">{label.name}</span><span className="overview-breakdown-row__meta">{formatLabelCount(label.transactionCount, label.transferCount)}</span><span className="overview-breakdown-row__bar"><i style={{ '--overview-bar-size': `${label.magnitudeCzk / maxAmount * 100}%` } as CSSProperties} /></span></span>
    <strong className={label.amountCzk > 0 ? 'is-positive' : 'is-negative'}>{formatSignedMoney(label.amountCzk, true)}</strong>
  </Card>)}</div>
}

function WealthChart({ points, granularity }: { points: OverviewMetrics['wealthSeries']; granularity: OverviewGranularity }) {
  const { activeIndex, sliderProps } = useChartCursor(points.length, 'endpoints')
  if (!points.length) return <ChartEmpty />
  const values = points.map((point) => point.valueCzk)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const coordinates = points.map((point, index) => getChartPoint(point.valueCzk, index, points.length, min, span))
  const activePoint = activeIndex === null ? null : points[activeIndex]
  const activeCoordinates = activeIndex === null ? null : parseChartCoordinates(coordinates[activeIndex])
  const sliderPoint = points[activeIndex ?? 0]

  return <div className="overview-chart">
    <div className="overview-chart__legend"><span>Min. {formatCompactMoney(min)}</span><span>Max. {formatCompactMoney(max)}</span></div>
    <div className="overview-chart__touch focus-ring" {...sliderProps('Vývoj celkového bohatství', `${formatChartDate(sliderPoint.date, granularity)}: ${formatCzk(sliderPoint.valueCzk, { signed: sliderPoint.valueCzk < 0 })}`)}>
      <svg viewBox="0 0 300 148" aria-hidden="true" preserveAspectRatio="none">
        <line x1="0" x2="300" y1="132" y2="132" /><line x1="0" x2="300" y1="82" y2="82" /><line x1="0" x2="300" y1="32" y2="32" /><polyline points={coordinates.join(' ')} />
        {activeCoordinates ? <circle className="overview-chart__active-point" cx={activeCoordinates.x} cy={activeCoordinates.y} r="4" /> : null}
      </svg>
      {activePoint ? <div className="overview-chart__readout"><span>{formatChartDate(activePoint.date, granularity)}</span><strong>{formatCzk(activePoint.valueCzk, { signed: activePoint.valueCzk < 0 })}</strong></div> : null}
    </div>
    <div className="overview-chart__dates"><span>{formatChartDate(points[0].date, granularity)}</span><span>{formatChartDate(points.at(-1)?.date ?? points[0].date, granularity)}</span></div>
  </div>
}

function FlowChart({ points, mode, granularity }: { points: OverviewMetrics['flowSeries']; mode: Exclude<OverviewMode, 'total'>; granularity: OverviewGranularity }) {
  const { activeIndex, sliderProps } = useChartCursor(points.length, 'centers')
  if (!points.length) return <ChartEmpty />
  const values = points.map((point) => mode === 'income' ? point.incomeCzk : mode === 'expense' ? point.expenseCzk : point.incomeCzk - point.expenseCzk)
  const max = mode === 'cashflow' ? Math.max(...points.map((point) => point.incomeCzk), ...points.map((point) => point.expenseCzk), 1) : Math.max(...values.map((value) => Math.abs(value)), 1)
  const activePoint = activeIndex === null ? null : points[activeIndex]
  const sliderPoint = points[activeIndex ?? 0]
  const valueText = `${formatChartDate(sliderPoint.date, granularity)}: ${mode === 'cashflow' ? `příjmy ${formatCzk(sliderPoint.incomeCzk)}, výdaje ${formatCzk(sliderPoint.expenseCzk)}` : formatFlowValue(values[activeIndex ?? 0], mode)}`
  return <div className="overview-flow-chart">
    <div className="overview-chart__legend"><span>0 Kč</span><span>Max. {formatCompactMoney(max)}</span></div>
    <div className="overview-chart__touch focus-ring" {...sliderProps('Graf peněžního toku', valueText)}>
      <div className={`overview-flow-chart__columns ${mode === 'cashflow' ? 'overview-flow-chart__columns--cashflow' : ''}`} aria-hidden="true">{points.map((point, index) => {
        const value = values[index]
        if (mode === 'cashflow') return <span key={point.date} className="is-cashflow" data-active={activeIndex === index || undefined}><i className="overview-flow-chart__income" style={{ '--overview-flow-size': `${getBarSize(point.incomeCzk, max)}%` } as CSSProperties} /><i className="overview-flow-chart__expense" style={{ '--overview-flow-size': `${getBarSize(point.expenseCzk, max)}%` } as CSSProperties} /></span>
        return <span key={point.date} className={value < 0 || mode === 'expense' ? 'is-negative' : 'is-positive'} data-active={activeIndex === index || undefined}><i style={{ '--overview-flow-size': `${getBarSize(Math.abs(value), max)}%` } as CSSProperties} /></span>
      })}</div>
      {activePoint ? <ChartHtmlTooltip point={activePoint} mode={mode} granularity={granularity} /> : null}
    </div>
    <div className="overview-chart__dates"><span>{formatChartDate(points[0].date, granularity)}</span><span>{formatChartDate(points.at(-1)?.date ?? points[0].date, granularity)}</span></div>
    {mode === 'cashflow' ? <div className="overview-chart__series-legend"><span className="is-positive">+ Příjmy</span><span className="is-negative">− Výdaje</span></div> : null}
  </div>
}

function ChartHtmlTooltip({ point, mode, granularity }: { point: OverviewMetrics['flowSeries'][number]; mode: Exclude<OverviewMode, 'total'>; granularity: OverviewGranularity }) {
  const cashflow = point.incomeCzk - point.expenseCzk
  return <div className="overview-flow-chart__tooltip overview-chart__readout"><span>{formatChartDate(point.date, granularity)}</span>{mode === 'cashflow' ? <><strong className="is-positive">+ Příjmy {formatCzk(point.incomeCzk)}</strong><strong className="is-negative">− Výdaje {formatCzk(point.expenseCzk)}</strong><strong>Cashflow {formatFlowValue(cashflow, mode)}</strong></> : <strong>{formatFlowValue(mode === 'income' ? point.incomeCzk : point.expenseCzk, mode)}</strong>}</div>
}

function ChartEmpty() { return <div className="overview-chart overview-chart--empty"><BarChart3 aria-hidden="true" /><span>V tomto období zatím nejsou data pro graf.</span></div> }


function getPrimaryMetric(metrics: OverviewMetrics, mode: OverviewMode) {
  if (mode === 'income') return { label: 'Příjmy v období', amountCzk: metrics.flow.incomeCzk, tone: 'positive' as const, signed: true }
  if (mode === 'expense') return { label: 'Výdaje v období', amountCzk: -metrics.flow.expenseCzk, tone: 'negative' as const, signed: true }
  if (mode === 'cashflow') return { label: 'Cashflow v období', amountCzk: metrics.flow.cashflowCzk, tone: metrics.flow.cashflowCzk >= 0 ? 'positive' as const : 'negative' as const, signed: true }
  return { label: metrics.range.isFuture ? 'Aktuální bohatství' : 'Celkové bohatství', amountCzk: metrics.wealth.amountCzk, tone: metrics.wealth.amountCzk >= 0 ? 'positive' as const : 'negative' as const, signed: false }
}

type LabelDisplay = OverviewLabel & { amountCzk: number; magnitudeCzk: number }
function getLabelDisplay(label: OverviewLabel, mode: OverviewMode): LabelDisplay {
  // Transfers are neutral to label totals in every mode, including "Celkem" — they affect
  // overall wealth, but never a label's income/expense/cashflow attribution.
  const amountCzk = mode === 'income'
    ? label.incomeCzk
    : mode === 'expense'
      ? -label.expenseCzk
      : label.incomeCzk - label.expenseCzk
  return { ...label, amountCzk, magnitudeCzk: Math.abs(amountCzk) }
}
function formatLabelCount(transactionCount: number, transferCount: number) {
  const count = transactionCount + transferCount
  return formatItemCount(count)
}
function isOverviewMode(value: string) : value is OverviewMode { return value === 'total' || value === 'income' || value === 'expense' || value === 'cashflow' }
function formatSignedMoney(value: number, signed: boolean) { return `${signed ? value >= 0 ? '+' : '-' : value < 0 ? '-' : ''}${formatCzk(value)}` }
function formatFlowValue(value: number, mode: Exclude<OverviewMode, 'total'>) { return `${value === 0 ? '' : mode === 'expense' || value < 0 ? '-' : '+'}${formatCzk(value)}` }
function getBarSize(value: number, max: number) { return value / max * 100 }
function formatRange(from: string, to: string) { const formatter = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'short', year: 'numeric' }); return `${formatter.format(parseIsoDate(from))} až ${formatter.format(parseIsoDate(to))}` }
function formatChartDate(value: string, granularity: OverviewGranularity) {
  const date = parseIsoDate(value)
  if (granularity === 'quarter') return `Q${Math.floor(date.getMonth() / 3) + 1} ${date.getFullYear()}`
  return new Intl.DateTimeFormat('cs-CZ', { ...(granularity === 'day' ? { day: 'numeric' } : {}), month: 'short', year: 'numeric' }).format(date)
}
function getChartPoint(value: number, index: number, count: number, min: number, span: number) { return `${count === 1 ? 150 : index / (count - 1) * 300},${132 - (value - min) / span * 100}` }
function parseChartCoordinates(value: string) { const [x, y] = value.split(',').map(Number); return { x, y } }

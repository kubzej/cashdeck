import { useEffect, useState, type CSSProperties } from 'react'
import { Mountain, Settings2 } from 'lucide-react'
import { LoadError } from '../../components/load-error'
import { targetYear } from './projection'
import { formatPercent, formatYears } from '../../lib/format'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { EmptyState, EmptyStateActions, EmptyStateDescription, EmptyStateIcon, EmptyStateTitle } from '../../components/ui/empty-state'
import { Skeleton } from '../../components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import { formatCzk } from '../../lib/format-czk'
import { parseIsoDate } from '../../lib/prague-date'
import { useChartCursor } from '../../lib/chart-cursor'
import { WalletTypeIcon, walletTypeLabel } from '../wallets/wallet-type-icon'
import { getIndependenceProgress, getIndependenceSettings, getIndependenceWealthSeries, listIrregularExpenses, type IndependenceProgress, type IndependenceSettings } from './api'
import { CoastFirePanel } from './coast-fire-panel'
import { WhatIfPanel } from './whatif-panel'
import './independence.css'

export function IndependenceScreen({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [progress, setProgress] = useState<IndependenceProgress | null>(null)
  const [series, setSeries] = useState<Array<{ date: string; amountCzk: number }>>([])
  const [settings, setSettings] = useState<IndependenceSettings | null>(null)
  const [annualIrregularCzk, setAnnualIrregularCzk] = useState<number | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const [seriesStatus, setSeriesStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [seriesAttempt, setSeriesAttempt] = useState(0)
  const [settingsStatus, setSettingsStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [irregularStatus, setIrregularStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [calculationAttempt, setCalculationAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    void getIndependenceProgress(controller.signal).then((result) => {
      if (!controller.signal.aborted) { setProgress(result); setStatus('ready') }
    }).catch(() => { if (!controller.signal.aborted) setStatus('error') })
    return () => controller.abort()
  }, [reloadToken])

  const hasSettings = status === 'ready' && progress?.hasSettings
  useEffect(() => {
    if (!hasSettings) return
    const controller = new AbortController()
    setSeriesStatus('loading')
    void getIndependenceWealthSeries(controller.signal).then((result) => {
      if (!controller.signal.aborted) { setSeries(result.points); setSeriesStatus('ready') }
    }).catch(() => { if (!controller.signal.aborted) setSeriesStatus('error') })
    return () => controller.abort()
  }, [hasSettings, seriesAttempt])

  useEffect(() => {
    if (!hasSettings) return
    const controller = new AbortController()
    setSettingsStatus('loading')
    setIrregularStatus('loading')
    void getIndependenceSettings(controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setSettings(result.settings)
      setSettingsStatus(result.settings ? 'ready' : 'error')
    }).catch(() => { if (!controller.signal.aborted) setSettingsStatus('error') })
    void listIrregularExpenses(controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setAnnualIrregularCzk(result.items.reduce((sum, item) => sum + item.amountCzk / item.frequencyYears, 0))
      setIrregularStatus('ready')
    }).catch(() => { if (!controller.signal.aborted) setIrregularStatus('error') })
    return () => controller.abort()
  }, [hasSettings, calculationAttempt])

  return (
    <section className="independence-screen" aria-label="Nezávislost">
      {status === 'loading' ? <div className="independence-screen-loading" aria-label="Načítání nezávislosti"><Skeleton className="h-28 w-full" /><Skeleton className="h-16 w-full" /></div> : null}

      {status === 'error' ? (
        <LoadError title="Nezávislost se nepodařilo načíst" className="independence-screen-feedback" onRetry={() => setReloadToken((current) => current + 1)} />
      ) : null}

      {status === 'ready' && progress && !progress.hasSettings ? (
        <EmptyState variant="quiet" size="lg" className="screen-placeholder">
          <EmptyStateIcon><Mountain aria-hidden="true" /></EmptyStateIcon>
          <EmptyStateTitle>Nezávislost ještě není nastavená</EmptyStateTitle>
          <EmptyStateDescription>Nastav si výběrovou sazbu a očekávané roční náklady, ať víš, kam směřuješ.</EmptyStateDescription>
          <EmptyStateActions><Button onClick={onOpenSettings}><Settings2 aria-hidden="true" />Nastavit nezávislost</Button></EmptyStateActions>
        </EmptyState>
      ) : null}

      {status === 'ready' && progress && progress.hasSettings ? (
        <Tabs defaultValue="overview" className="independence-screen-tabs">
          <TabsList>
            <TabsTrigger value="overview">Přehled</TabsTrigger>
            <TabsTrigger value="whatif">Kalkulačka</TabsTrigger>
            <TabsTrigger value="coastFire">Coast FIRE</TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            <div className="independence-screen-content">
              <Card padding="sm" className="independence-target-card">
                <CardContent className="independence-target-card__body">
                  <span className="independence-target-card__label">Cílová částka v dnešních cenách</span>
                  <strong className="independence-target-card__amount">{formatCzk(progress.independenceNumberCzk)}</strong>
                  <div className="independence-target-card__meta">
                    <span>Roční náklady dnes: {formatCzk(progress.annualExpensesCzk)}</span>
                    {progress.futureAnnualExpensesCzk !== null && progress.yearsToAvailable ? <span>Odhad ročních nákladů za {formatYears(progress.yearsToAvailable)} v budoucích cenách: {formatCzk(progress.futureAnnualExpensesCzk)}</span> : null}
                  </div>
                </CardContent>
              </Card>
              <div className="independence-progress-grid">
                <ProgressCard label="Celkem" amountCzk={progress.totalWealthCzk} percent={progress.totalProgressPercent} years={progress.yearsToTotal} />
                <ProgressCard label="Dostupné" amountCzk={progress.availableWealthCzk} percent={progress.availableProgressPercent} years={progress.yearsToAvailable} />
              </div>
              {settingsStatus === 'ready' && settings ? <p className="independence-projection-note">Čas k cíli je odhad při reálném výnosu {formatPercent(settings.expectedRealReturnPercent)} a inflaci {formatPercent(settings.inflationRatePercent)}. Nejde o garantovaný výsledek.</p> : null}

              {progress.wealthByType.length > 0 ? (
                <section className="independence-wealth-by-type" aria-label="Rozložení podle typu peněženky">
                  <h2>Rozložení podle typu</h2>
                  <WealthByTypeList entries={progress.wealthByType} totalCzk={progress.totalWealthCzk} />
                </section>
              ) : null}

              {progress.returnSensitivity.length > 0 ? (
                <section className="independence-sensitivity" aria-label="Citlivost cíle na očekávaný výnos">
                  <h2>Citlivost na výnos</h2>
                  <ReturnSensitivityList entries={progress.returnSensitivity} ownReturnPercent={settingsStatus === 'ready' ? settings?.expectedRealReturnPercent ?? null : null} />
                </section>
              ) : null}

              {seriesStatus === 'loading' ? <div aria-busy="true" aria-label="Načítání vývoje jmění"><Skeleton className="h-28 w-full" /></div> : null}
              {seriesStatus === 'error' ? <LoadError title="Vývoj jmění se nepodařilo načíst" layout="inline" onRetry={() => setSeriesAttempt((attempt) => attempt + 1)} /> : null}
              {seriesStatus === 'ready' && series.length > 1 ? (
                <section className="independence-wealth-trend" aria-label="Vývoj investičního jmění za posledních 12 měsíců">
                  <h2>Vývoj investičního jmění</h2>
                  <WealthTrendChart points={series} />
                </section>
              ) : null}
            </div>
          </TabsContent>

          <TabsContent value="whatif">
            {settingsStatus === 'error' || irregularStatus === 'error' ? <LoadError title="Kalkulačku se nepodařilo načíst" onRetry={() => setCalculationAttempt((attempt) => attempt + 1)} /> : null}
            {settingsStatus !== 'error' && irregularStatus !== 'error' && (settingsStatus === 'loading' || irregularStatus === 'loading') ? <div aria-busy="true" aria-label="Načítání kalkulačky"><Skeleton className="h-28 w-full" /></div> : null}
            {settingsStatus === 'ready' && irregularStatus === 'ready' && settings && annualIrregularCzk !== null ? (
              <WhatIfPanel totalWealthCzk={progress.totalWealthCzk} independenceNumberCzk={progress.independenceNumberCzk} annualIrregularCzk={annualIrregularCzk} settings={settings} />
            ) : null}
          </TabsContent>

          <TabsContent value="coastFire">
            {settingsStatus === 'error' ? <LoadError title="Coast FIRE se nepodařilo načíst" onRetry={() => setCalculationAttempt((attempt) => attempt + 1)} /> : null}
            {settingsStatus === 'loading' ? <div aria-busy="true" aria-label="Načítání Coast FIRE"><Skeleton className="h-28 w-full" /></div> : null}
            {settingsStatus === 'ready' && settings ? (
              <CoastFirePanel
                totalWealthCzk={progress.totalWealthCzk}
                independenceNumberCzk={progress.independenceNumberCzk}
                settings={settings}
                defaultHorizonYears={Math.max(5, Math.ceil(progress.yearsToTotal ?? 30))}
              />
            ) : null}
          </TabsContent>
        </Tabs>
      ) : null}
    </section>
  )
}

function WealthByTypeList({ entries, totalCzk }: { entries: IndependenceProgress['wealthByType']; totalCzk: number }) {
  return (
    <Card padding="sm" className="independence-wealth-by-type__card">
      <CardContent>
        <ul className="independence-wealth-by-type__list">
          {entries.map((entry) => {
            const percent = totalCzk > 0 ? (entry.amountCzk / totalCzk) * 100 : 0
            return (
              <li key={entry.walletType} className="independence-wealth-by-type__item">
                <WalletTypeIcon walletType={entry.walletType} className="independence-wealth-by-type__icon" />
                <span className="independence-wealth-by-type__label">{walletTypeLabel(entry.walletType)}</span>
                <span className="independence-wealth-by-type__amount">{formatCzk(entry.amountCzk, { signed: entry.amountCzk < 0 })}</span>
                <span className="independence-wealth-by-type__percent">{formatPercent(Math.max(0, percent))}</span>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}

function ReturnSensitivityList({ entries, ownReturnPercent }: { entries: IndependenceProgress['returnSensitivity']; ownReturnPercent: number | null }) {
  return (
    <ul className="independence-sensitivity__list">
      {entries.map((entry) => {
        const isOwn = ownReturnPercent !== null && entry.realReturnPercent === ownReturnPercent
        return (
          <Card key={entry.realReturnPercent} render={<li />} padding="none" className={`independence-sensitivity__item${isOwn ? ' independence-sensitivity__item--own' : ''}`}>
            <span className="independence-sensitivity__rate">{entry.realReturnPercent} %</span>
            <span className="independence-sensitivity__years">{entry.yearsToTotal === null ? 'bez projekce' : entry.yearsToTotal === 0 ? 'už teď' : formatYears(entry.yearsToTotal)}</span>
          </Card>
        )
      })}
    </ul>
  )
}

function ProgressCard({ label, amountCzk, percent, years }: { label: string; amountCzk: number; percent: number; years: number | null }) {
  const clampedPercent = Math.max(0, Math.min(100, percent))
  return (
    <Card padding="sm" className="independence-progress-card">
      <CardContent className="independence-progress-card__body">
        <span className="independence-progress-card__label">{label}</span>
        <strong className="independence-progress-card__amount">{formatCzk(amountCzk, { signed: amountCzk < 0 })}</strong>
        <div className="independence-progress-card__bar"><i style={{ '--independence-progress-size': `${clampedPercent}%` } as CSSProperties} /></div>
        <span className="independence-progress-card__percent">{formatPercent(Math.max(0, percent))}</span>
        <span className="independence-progress-card__years">{years === null ? 'bez projekce' : years === 0 ? 'už teď' : `za ${formatYears(years)} (cca ${targetYear(years)})`}</span>
      </CardContent>
    </Card>
  )
}

function WealthTrendChart({ points }: { points: Array<{ date: string; amountCzk: number }> }) {
  const { activeIndex, sliderProps } = useChartCursor(points.length, 'endpoints')
  if (!points.length) return null
  const values = points.map((point) => point.amountCzk)
  const min = Math.min(...values, 0)
  const max = Math.max(...values, 1)
  const span = max - min || 1
  const coordinates = points.map((point, index) => getChartPoint(point.amountCzk, index, points.length, min, span))
  const activePoint = activeIndex === null ? null : points[activeIndex]
  const activeCoordinates = activeIndex === null ? null : parseChartCoordinates(coordinates[activeIndex])
  const sliderPoint = points[activeIndex ?? 0]

  return (
    <Card padding="none" className="independence-wealth-trend__chart">
      <div className="independence-wealth-trend__legend"><span>Max. {formatCzk(max)}</span><span>Min. {formatCzk(min, { signed: min < 0 })}</span></div>
      <div className="independence-wealth-trend__touch focus-ring" {...sliderProps('Vývoj investičního jmění', `${formatMonth(sliderPoint.date)}: ${formatCzk(sliderPoint.amountCzk, { signed: sliderPoint.amountCzk < 0 })}`)}>
        <svg viewBox="0 0 300 148" aria-hidden="true" preserveAspectRatio="none">
          <line x1="0" x2="300" y1="132" y2="132" /><line x1="0" x2="300" y1="82" y2="82" /><line x1="0" x2="300" y1="32" y2="32" />
          <polyline points={coordinates.join(' ')} />
          {activeCoordinates ? <circle className="independence-wealth-trend__active-point" cx={activeCoordinates.x} cy={activeCoordinates.y} r="4" /> : null}
        </svg>
        {activePoint ? <div className="independence-wealth-trend__tooltip"><span>{formatMonth(activePoint.date)}</span><strong>{formatCzk(activePoint.amountCzk, { signed: activePoint.amountCzk < 0 })}</strong></div> : null}
      </div>
      <div className="independence-wealth-trend__dates"><span>{formatMonth(points[0].date)}</span><span>{formatMonth(points.at(-1)?.date ?? points[0].date)}</span></div>
    </Card>
  )
}

function getChartPoint(value: number, index: number, count: number, min: number, span: number) {
  return `${count === 1 ? 150 : index / (count - 1) * 300},${132 - (value - min) / span * 100}`
}

function parseChartCoordinates(value: string) {
  const [x, y] = value.split(',').map(Number)
  return { x, y }
}

function formatMonth(value: string) {
  return new Intl.DateTimeFormat('cs-CZ', { month: 'short', year: 'numeric' }).format(parseIsoDate(value))
}


import { useEffect, useMemo, useState } from 'react'
import { CalendarRange, Check, Search, WalletCards, X } from 'lucide-react'
import { formatCount } from '../../lib/format'
import { MAX_SEARCH_LENGTH, type FeedPeriod } from '../../../server/src/catalog'
import { LoadError } from '../../components/load-error'
import { Skeleton } from '../../components/ui/skeleton'
import { Button } from '../../components/ui/button'
import { DatePicker } from '../../components/ui/calendar'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { Field, FieldLabel } from '../../components/ui/field'
import { Input } from '../../components/ui/input'
import { formatIsoDate, getPragueToday, parseIsoDate } from '../../lib/prague-date'
import type { WalletCatalogItem } from '../wallets/api'
import { WalletTypeIcon } from '../wallets/wallet-type-icon'
import './feed-filters.css'

export type { FeedPeriod }

export type FeedFilterValue = {
  walletIds: string[]
  period: FeedPeriod
  periodAnchor: string
  customDateFrom: string
  customDateTo: string
  search: string
}

export type FeedDateRange = { dateFrom?: string; dateTo?: string }

export function createDefaultFeedFilters(): FeedFilterValue {
  const today = getPragueToday()
  const currentMonth = getMonthRange(today)
  return { walletIds: [], period: 'month', periodAnchor: today, customDateFrom: currentMonth.dateFrom, customDateTo: currentMonth.dateTo, search: '' }
}

export function resolveFeedDateRange(value: FeedFilterValue): FeedDateRange {
  if (value.period === 'all') return {}
  if (value.period === 'custom') return { dateFrom: value.customDateFrom || undefined, dateTo: value.customDateTo || undefined }
  if (value.period === 'week') return getWeekRange(value.periodAnchor)
  if (value.period === 'year') return { dateFrom: `${value.periodAnchor.slice(0, 4)}-01-01`, dateTo: `${value.periodAnchor.slice(0, 4)}-12-31` }
  return getMonthRange(value.periodAnchor)
}

export type WalletFilterStatus = 'loading' | 'ready' | 'error'

export function FeedFilters({ wallets, walletStatus = 'ready', onRetryWallets, value, onChange, showSearch = true, ariaLabel = 'Filtry transakcí', showReset = false, onReset }: { wallets: WalletCatalogItem[]; walletStatus?: WalletFilterStatus; onRetryWallets?: () => void; value: FeedFilterValue; onChange: (value: FeedFilterValue) => void; showSearch?: boolean; ariaLabel?: string; showReset?: boolean; onReset?: () => void }) {
  const visibleWallets = useMemo(() => wallets.filter((wallet) => !wallet.isHidden), [wallets])
  const walletLabel = getWalletLabel(value.walletIds, visibleWallets)

  return <section className="feed-filters" aria-label={ariaLabel}>
    {showSearch ? <div className="feed-filters__search">
      <Search aria-hidden="true" />
      <Input aria-label="Hledat v transakcích" value={value.search} placeholder="Hledat" maxLength={MAX_SEARCH_LENGTH} onChange={(event) => onChange({ ...value, search: event.currentTarget.value.slice(0, MAX_SEARCH_LENGTH) })} />
      {value.search ? <Button variant="ghost" size="icon" aria-label="Smazat hledání" onClick={() => onChange({ ...value, search: '' })}><X aria-hidden="true" /></Button> : null}
    </div> : null}
    <div className="feed-filters__controls">
      <WalletFilterDialog wallets={visibleWallets} status={walletStatus} onRetry={onRetryWallets} selectedWalletIds={value.walletIds} label={walletLabel} onApply={(walletIds) => onChange({ ...value, walletIds })} />
      <PeriodFilterDialog value={value} label={getPeriodLabel(value.period)} onApply={(next) => onChange({ ...value, ...next, periodAnchor: next.period !== value.period && isNavigablePeriod(next.period) ? getPragueToday() : value.periodAnchor })} />
      {showReset && onReset ? <Button variant="ghost" size="icon" className="feed-filter-reset" aria-label="Zrušit všechny filtry" onClick={onReset}><X aria-hidden="true" /></Button> : null}
    </div>
  </section>
}

function WalletFilterDialog({ wallets, status, onRetry, selectedWalletIds, label, onApply }: { wallets: WalletCatalogItem[]; status: WalletFilterStatus; onRetry?: () => void; selectedWalletIds: string[]; label: string; onApply: (walletIds: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(selectedWalletIds)

  useEffect(() => { if (open) setDraft(selectedWalletIds) }, [open, selectedWalletIds])

  function toggleWallet(walletId: string) {
    setDraft((current) => current.includes(walletId) ? current.filter((id) => id !== walletId) : [...current, walletId])
  }

  function apply() {
    if (status !== 'ready') return
    onApply(draft)
    setOpen(false)
  }

  return <Dialog open={open} onOpenChange={setOpen}>
    <Button variant="outline" className="feed-filter-button" aria-label="Nastavit filtr peněženek" onClick={() => setOpen(true)}><WalletCards aria-hidden="true" /><span>{label}</span></Button>
    <DialogContent size="sm" className="feed-filter-dialog">
      <DialogHeader><DialogTitle>Peněženky</DialogTitle></DialogHeader>
      <DialogBody>
      {status === 'loading' ? <div role="status" aria-label="Načítání peněženek" className="feed-wallet-options"><Skeleton className="h-11 w-full" /><Skeleton className="h-11 w-full" /></div> : null}
      {status === 'error' ? <LoadError title="Peněženky se nepodařilo načíst" layout="inline" onRetry={onRetry} /> : null}
      {status === 'ready' ? <div className="feed-wallet-options">
        <button type="button" className="feed-wallet-option" data-selected={draft.length === 0 || undefined} onClick={() => setDraft([])}><span>Všechny peněženky</span>{draft.length === 0 ? <Check aria-hidden="true" /> : null}</button>
        {wallets.map((wallet) => <button type="button" key={wallet.id} className={`feed-wallet-option color-key--${wallet.colorKey}`} data-selected={draft.includes(wallet.id) || undefined} onClick={() => toggleWallet(wallet.id)}><WalletTypeIcon walletType={wallet.walletType} className={`wallet-icon color-key--${wallet.colorKey}`} /><span>{wallet.name}</span>{draft.includes(wallet.id) ? <Check aria-hidden="true" /> : null}</button>)}
        {wallets.length === 0 ? <p role="status" className="text-sm text-muted-foreground">Nemáš žádné viditelné peněženky.</p> : null}
      </div> : null}</DialogBody>
      <DialogFooter><Button onClick={apply} disabled={status !== 'ready'}>Použít filtr</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}

function PeriodFilterDialog({ value, label, onApply }: { value: FeedFilterValue; label: string; onApply: (value: Pick<FeedFilterValue, 'period' | 'customDateFrom' | 'customDateTo'>) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Pick<FeedFilterValue, 'period' | 'customDateFrom' | 'customDateTo'>>({ period: value.period, customDateFrom: value.customDateFrom, customDateTo: value.customDateTo })

  useEffect(() => { if (open) setDraft({ period: value.period, customDateFrom: value.customDateFrom, customDateTo: value.customDateTo }) }, [open, value])

  function apply() {
    if (draft.period === 'custom' && (!draft.customDateFrom || !draft.customDateTo || draft.customDateFrom > draft.customDateTo)) return
    onApply(draft)
    setOpen(false)
  }

  return <Dialog open={open} onOpenChange={setOpen}>
    <Button variant="outline" className="feed-filter-button" aria-label={`Nastavit zobrazené období: ${label}`} onClick={() => setOpen(true)}><CalendarRange aria-hidden="true" /><span>{label}</span></Button>
    <DialogContent size="sm" className="feed-filter-dialog">
      <DialogHeader><DialogTitle>Zobrazit období</DialogTitle></DialogHeader>
      <DialogBody><div className="feed-period-options">
        {([['week', 'Týden'], ['month', 'Měsíc'], ['year', 'Rok'], ['all', 'Celá historie'], ['custom', 'Vlastní období']] as const).map(([period, periodLabel]) => <button type="button" key={period} className="feed-period-option" data-selected={draft.period === period || undefined} onClick={() => setDraft((current) => ({ ...current, period }))}>{periodLabel}{draft.period === period ? <Check aria-hidden="true" /> : null}</button>)}
      </div>
      {draft.period === 'custom' ? <div className="feed-custom-range">
        <Field><FieldLabel>Od</FieldLabel><DatePicker value={parseIsoDate(draft.customDateFrom)} onValueChange={(date) => setDraft((current) => ({ ...current, customDateFrom: formatIsoDate(date) }))} locale="cs-CZ" startOfWeek={1} /></Field>
        <Field><FieldLabel>Do</FieldLabel><DatePicker value={parseIsoDate(draft.customDateTo)} onValueChange={(date) => setDraft((current) => ({ ...current, customDateTo: formatIsoDate(date) }))} locale="cs-CZ" startOfWeek={1} /></Field>
      </div> : null}</DialogBody>
      <DialogFooter><Button onClick={apply} disabled={draft.period === 'custom' && (!draft.customDateFrom || !draft.customDateTo || draft.customDateFrom > draft.customDateTo)}>Použít filtr</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}

function getWalletLabel(selectedWalletIds: string[], wallets: WalletCatalogItem[]) {
  if (selectedWalletIds.length === 0) return 'Všechny peněženky'
  if (selectedWalletIds.length === 1) return wallets.find((wallet) => wallet.id === selectedWalletIds[0])?.name ?? '1 peněženka'
  return formatCount(selectedWalletIds.length, 'peněženka', 'peněženky', 'peněženek')
}

export function shiftFeedPeriod(anchor: string, period: Exclude<FeedPeriod, 'all' | 'custom'>, offset: number) {
  const date = parseIsoDate(anchor)
  if (period === 'week') date.setDate(date.getDate() + offset * 7)
  if (period === 'month') {
    // The anchor only identifies a month. Starting from the 29th–31st, setMonth would overflow
    // into the month after a shorter one (Oct 31 - 1 month = "Sep 31" = Oct 1) and the pager
    // would stay put or skip a month.
    date.setDate(1)
    date.setMonth(date.getMonth() + offset)
  }
  if (period === 'year') date.setFullYear(date.getFullYear() + offset)
  return formatIsoDate(date)
}

export function formatFeedPeriodTitle(period: Exclude<FeedPeriod, 'all' | 'custom'>, anchor: string) {
  const date = parseIsoDate(anchor)
  if (period === 'year') return String(date.getFullYear())
  if (period === 'month') return new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric' }).format(date)
  const range = getWeekRange(anchor)
  return `${formatShortDate(range.dateFrom)} - ${formatShortDate(range.dateTo)}`
}

function formatShortDate(value: string) {
  return new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'short' }).format(parseIsoDate(value))
}

export function isNavigablePeriod(period: FeedPeriod): period is Exclude<FeedPeriod, 'all' | 'custom'> { return period === 'week' || period === 'month' || period === 'year' }

function getPeriodLabel(period: FeedPeriod) {
  if (period === 'week') return 'Týden'
  if (period === 'month') return 'Měsíc'
  if (period === 'year') return 'Rok'
  if (period === 'all') return 'Celá historie'
  return 'Vlastní období'
}

function getMonthRange(today: string) { const [year, month] = today.split('-').map(Number); return { dateFrom: `${year}-${String(month).padStart(2, '0')}-01`, dateTo: formatIsoDate(new Date(year, month, 0)) } }
function getWeekRange(today: string) { const date = parseIsoDate(today); const day = (date.getDay() + 6) % 7; const from = new Date(date); from.setDate(date.getDate() - day); const to = new Date(from); to.setDate(from.getDate() + 6); return { dateFrom: formatIsoDate(from), dateTo: formatIsoDate(to) } }

import { useEffect, useRef, useState } from 'react'
import { ArrowRightLeft, ReceiptText, Scale } from 'lucide-react'
import { LoadError } from '../../components/load-error'
import { isAbortError } from '../../lib/api-client'
import { formatLongDate } from '../../lib/format'
import { Button } from '../../components/ui/button'
import { EmptyState, EmptyStateActions, EmptyStateDescription, EmptyStateIcon, EmptyStateTitle } from '../../components/ui/empty-state'
import { List, ListItem, ListItemActions, ListItemContent, ListItemDescription, ListItemLeading, ListItemTitle } from '../../components/ui/list'
import { Skeleton } from '../../components/ui/skeleton'
import { formatCzk } from '../../lib/format-czk'
import { SEARCH_DEBOUNCE_MS } from '../../lib/search-debounce'
import { CategoryIcon } from '../categories/category-icon'
import { getFeedBounds, listFeed, type FeedBalanceAdjustment, type FeedItem, type FeedTransaction, type FeedTransfer } from '../feed/api'
import { createDefaultFeedFilters, FeedFilters, isNavigablePeriod, resolveFeedDateRange, type FeedFilterValue } from '../feed/feed-filters'
import { FeedPeriodPager } from '../feed/feed-period-pager'
import { PlannedSummaryCard } from '../planned/planned-summary-card'
import { SelectionSummaryCard } from './selection-summary-card'
import type { Transaction } from './api'
import type { Transfer } from '../transfers/api'
import { useWalletFilterOptions } from '../feed/use-wallet-filter-options'
import type { OverviewSelection } from '../overview/overview-screen'
import './transactions.css'

export function TransactionsScreen({ onSelectTransaction, onSelectTransfer, onOpenPlanned, initialWalletId, initialFilters, fixedSelection, onResetFilters, onFiltersChange, revision = 0 }: { onSelectTransaction: (transaction: Transaction) => void; onSelectTransfer: (transfer: Transfer) => void; onOpenPlanned: (filters: FeedFilterValue) => void; initialWalletId?: string; initialFilters?: FeedFilterValue; fixedSelection?: OverviewSelection; onResetFilters?: () => void; onFiltersChange?: (filters: FeedFilterValue) => void; revision?: number }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'refreshing' | 'error'>('loading')
  const [activities, setActivities] = useState<FeedItem[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadMoreFailed, setLoadMoreFailed] = useState(false)
  const { wallets, walletStatus, retryWallets } = useWalletFilterOptions()
  const [earliestActivityDate, setEarliestActivityDate] = useState<string | null>(null)
  const [filters, setFilters] = useState<FeedFilterValue>(() => initialFilters ?? { ...createDefaultFeedFilters(), walletIds: initialWalletId ? [initialWalletId] : [] })
  const [debouncedSearch, setDebouncedSearch] = useState(filters.search)

  // Lets the shell pass the exact currently selected wallet to the new-record form.
  useEffect(() => { onFiltersChange?.(filters) }, [filters, onFiltersChange])
  const [reloadToken, setReloadToken] = useState(0)
  const moreRequest = useRef<AbortController | null>(null)
  const loadedPageCount = useRef(0)
  const loadedFilterKey = useRef<string | null>(null)
  const loadedRevision = useRef(-1)

  useEffect(() => () => moreRequest.current?.abort(), [])

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(filters.search.trim()), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timeout)
  }, [filters.search])

  const walletFilterKey = filters.walletIds.join(',')
  useEffect(() => {
    const controller = new AbortController()
    setEarliestActivityDate(null)
    void getFeedBounds({ walletIds: filters.walletIds, categoryId: fixedSelection?.type === 'category' ? fixedSelection.id : undefined, labelId: fixedSelection?.type === 'label' ? fixedSelection.id : undefined, signal: controller.signal }).then((bounds) => {
      if (!controller.signal.aborted) setEarliestActivityDate(bounds.earliestActivityDate)
    }).catch((error: unknown) => {
      if (!controller.signal.aborted && !isAbortError(error)) setEarliestActivityDate(null)
    })
    return () => controller.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the deps list the stable walletKey and date fields, not the walletIds array / range object that get a new identity on every render
  }, [walletFilterKey, fixedSelection?.id, fixedSelection?.type, revision])

  const range = resolveFeedDateRange(filters)
  const filterKey = JSON.stringify({ walletIds: filters.walletIds, ...range, search: debouncedSearch, fixedSelection, reloadToken })

  useEffect(() => {
    const controller = new AbortController()
    moreRequest.current?.abort()
    setIsLoadingMore(false)
    setLoadMoreFailed(false)
    // On a confirmed write, refresh exactly the pages the user previously chose to load.
    // A discarded draft needs no requests at all; filter changes still start at page one.
    const revalidating = loadedFilterKey.current === filterKey && loadedRevision.current !== revision
    const count = revalidating ? Math.max(1, loadedPageCount.current) : 1
    setStatus(revalidating ? 'refreshing' : 'loading')
    const options = { walletIds: filters.walletIds, ...range, search: debouncedSearch || undefined, categoryId: fixedSelection?.type === 'category' ? fixedSelection.id : undefined, labelId: fixedSelection?.type === 'label' ? fixedSelection.id : undefined, signal: controller.signal }
    async function load() {
      const refreshed: FeedItem[] = []
      let cursor: string | null = null
      let pages = 0
      try {
        do {
          const page = await listFeed({ ...options, cursor: cursor ?? undefined })
          if (controller.signal.aborted) return
          refreshed.push(...page.items)
          cursor = page.nextCursor
          pages += 1
        } while (cursor && pages < count)
        loadedFilterKey.current = filterKey
        loadedRevision.current = revision
        loadedPageCount.current = pages
        setActivities(refreshed)
        setNextCursor(cursor)
        setStatus('ready')
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) return
        setActivities([])
        setNextCursor(null)
        loadedPageCount.current = 0
        setStatus('error')
      }
    }
    void load()
    return () => controller.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- filterKey encodes the request inputs; revision changes only after a confirmed write.
  }, [filterKey, revision])

  async function loadMore() {
    if (!nextCursor || isLoadingMore || status !== 'ready') return
    const controller = new AbortController()
    moreRequest.current = controller
    setIsLoadingMore(true)
    setLoadMoreFailed(false)
    try {
      const page = await listFeed({ walletIds: filters.walletIds, ...range, search: debouncedSearch || undefined, categoryId: fixedSelection?.type === 'category' ? fixedSelection.id : undefined, labelId: fixedSelection?.type === 'label' ? fixedSelection.id : undefined, cursor: nextCursor, signal: controller.signal })
      if (controller.signal.aborted) return
      loadedPageCount.current += 1
      setActivities((current) => [...current, ...page.items])
      setNextCursor(page.nextCursor)
    } catch (error) {
      if (!controller.signal.aborted && !isAbortError(error)) setLoadMoreFailed(true)
    } finally {
      if (!controller.signal.aborted) setIsLoadingMore(false)
    }
  }

  function resetAllFilters() {
    setFilters(createDefaultFeedFilters())
    setDebouncedSearch('')
    onResetFilters?.()
  }

  const hasFiltersToClear = Boolean(fixedSelection) || !hasDefaultFilters(filters)
  // What narrows the list beyond its period: search, wallets, or a category/label from Přehled.
  const isNarrowed = Boolean(fixedSelection) || filters.walletIds.length > 0 || debouncedSearch !== ''
  const emptyList = describeEmptyList(isNarrowed, filters.period)

  // Naplánované is about upcoming activity in general — once a category/label/search filter
  // narrows the view to one slice, it's a distraction pointing at unrelated data, so it only
  // shows in the true "Celkem" state (no selection, no search).
  const showPlannedSummary = !fixedSelection && !debouncedSearch

  const content = <>
    {showPlannedSummary ? <PlannedSummaryCard key={revision} filters={filters} selection={fixedSelection} onOpen={() => onOpenPlanned(filters)} /> : null}
    {status === 'loading' ? <List gap="sm" className="transactions-loading" aria-label="Načítání transakcí"><TransactionRowSkeleton /><TransactionRowSkeleton /><TransactionRowSkeleton /></List> : null}
    {status === 'error' ? <LoadError title="Transakce se nepodařilo načíst" className="transactions-feedback" onRetry={() => setReloadToken((current) => current + 1)} /> : null}
    {status === 'ready' && activities.length === 0 ? <EmptyState variant="quiet" size="lg" className="screen-placeholder"><EmptyStateIcon><ReceiptText aria-hidden="true" /></EmptyStateIcon><EmptyStateTitle>{emptyList.title}</EmptyStateTitle><EmptyStateDescription>{emptyList.description}</EmptyStateDescription>{isNarrowed ? <EmptyStateActions><Button variant="outline" onClick={resetAllFilters}>Zrušit filtry</Button></EmptyStateActions> : null}</EmptyState> : null}
    {status === 'refreshing' ? <p className="transactions-refresh-note" role="status">Aktualizuji seznam transakcí…</p> : null}
    {status === 'ready' || status === 'refreshing' ? <div className="transaction-pages" data-refreshing={status === 'refreshing' || undefined} inert={status === 'refreshing'} aria-busy={status === 'refreshing'}>{groupActivities(activities).map(([date, items]) => <div className="transaction-day" key={date}><h2>{formatLongDate(date)}</h2><List gap="sm">{items.map((activity) => {
      if (activity.kind === 'transaction') return <TransactionRow key={activity.id} transaction={activity} onSelect={onSelectTransaction} />
      if (activity.kind === 'transfer') return <TransferRow key={activity.id} transfer={activity} onSelect={onSelectTransfer} />
      return <BalanceAdjustmentRow key={activity.id} adjustment={activity} />
    })}</List></div>)}
    {loadMoreFailed ? <LoadError title="Další položky se nepodařilo načíst" layout="inline" description="Zkus to znovu." /> : null}
    {nextCursor ? <Button variant="outline" className="transactions-load-more" loading={isLoadingMore} onClick={() => void loadMore()}>Načíst další</Button> : null}</div> : null}
  </>

  return <section className="transactions-screen" aria-label="Seznam transakcí">
    <FeedFilters wallets={wallets} walletStatus={walletStatus} onRetryWallets={retryWallets} value={filters} onChange={setFilters} showReset={hasFiltersToClear} onReset={resetAllFilters} />
    <SelectionSummaryCard key={revision} filters={filters} selection={fixedSelection} search={debouncedSearch} />
    {isNavigablePeriod(filters.period) ? <FeedPeriodPager period={filters.period} periodAnchor={filters.periodAnchor} earliestActivityDate={earliestActivityDate} onNavigate={(periodAnchor) => setFilters((current) => ({ ...current, periodAnchor }))}>{content}</FeedPeriodPager> : content}
  </section>
}

// An empty list says very different things depending on what is hiding the rest of it, and
// "add your first transaction" is only true when nothing at all is filtered out.
function describeEmptyList(isNarrowed: boolean, period: FeedFilterValue['period']) {
  if (isNarrowed) return { title: 'Nic neodpovídá filtrům', description: 'Zkus upravit hledání nebo vybrané peněženky.' }
  if (period !== 'all') return { title: 'V tomto období nic není', description: 'Přidej příjem nebo výdaj, nebo přepni období.' }
  return { title: 'Zatím bez transakcí', description: 'Přidej první příjem nebo výdaj.' }
}

function hasDefaultFilters(filters: FeedFilterValue) {
  const defaults = createDefaultFeedFilters()
  return filters.walletIds.length === 0
    && filters.period === defaults.period
    && filters.periodAnchor === defaults.periodAnchor
    && filters.customDateFrom === defaults.customDateFrom
    && filters.customDateTo === defaults.customDateTo
    && filters.search.trim() === ''
}

function TransactionRowSkeleton() {
  return <ListItem variant="quiet" size="default" className="transaction-row surface-row"><ListItemLeading><Skeleton shape="circle" /></ListItemLeading><ListItemContent><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-20" /></ListItemContent><ListItemActions><Skeleton className="h-4 w-14" /></ListItemActions></ListItem>
}

function TransactionRow({ transaction, onSelect }: { transaction: FeedTransaction; onSelect: (transaction: Transaction) => void }) {
  const amount = formatCzk(transaction.amountCzk)
  return <div role="listitem"><ListItem render={<button type="button" onClick={() => onSelect(transaction)} />} variant="quiet" size="default" interactive className="transaction-row surface-row"><ListItemLeading className={`transaction-row__category color-key--${transaction.categoryColorKey}`}><CategoryIcon iconKey={transaction.categoryIconKey} colorKey={transaction.categoryColorKey} /></ListItemLeading><ListItemContent><ListItemTitle><span>{transaction.categoryName}</span><span className="transaction-row__wallet">v {transaction.walletName}</span></ListItemTitle>{transaction.recurringRuleName ? <ListItemDescription className="transaction-row__recurring-name">{transaction.recurringRuleName}</ListItemDescription> : null}{transaction.labels.length > 0 ? <div className="transaction-row__labels">{transaction.labels.slice(0, 2).map((label) => <span key={label.id} className="transaction-row__label">{label.name}</span>)}{transaction.labels.length > 2 ? <span className="transaction-row__label" aria-label={`${transaction.labels.length - 2} dalších štítků`}>+{transaction.labels.length - 2}</span> : null}</div> : null}{transaction.note ? <p className="transaction-row__note">{transaction.note}</p> : null}</ListItemContent><ListItemActions><strong className={transaction.direction === 'income' ? 'transaction-row__amount transaction-row__amount--income' : 'transaction-row__amount transaction-row__amount--expense'}>{transaction.direction === 'income' ? '+' : '-'}{amount}</strong></ListItemActions></ListItem></div>
}

function TransferRow({ transfer, onSelect }: { transfer: FeedTransfer; onSelect: (transfer: Transfer) => void }) {
  const amount = formatCzk(transfer.amountCzk)
  const impact = transfer.impactCzk
  const amountClass = impact > 0 ? 'transfer-row__amount transaction-row__amount--income' : impact < 0 ? 'transfer-row__amount transaction-row__amount--expense' : 'transfer-row__amount'
  const amountPrefix = impact > 0 ? '+' : impact < 0 ? '-' : ''
  return <div role="listitem"><ListItem render={<button type="button" onClick={() => onSelect(transfer)} />} variant="quiet" size="default" interactive className="transaction-row transfer-row surface-row"><ListItemLeading className="transfer-row__icon"><ArrowRightLeft aria-hidden="true" /></ListItemLeading><ListItemContent><ListItemTitle><span>Převod</span><span className="transaction-row__wallet">z {transfer.sourceWalletName} do {transfer.destinationWalletName}</span></ListItemTitle>{transfer.recurringRuleName ? <ListItemDescription className="transaction-row__recurring-name">{transfer.recurringRuleName}</ListItemDescription> : null}{transfer.labels.length > 0 ? <div className="transaction-row__labels">{transfer.labels.slice(0, 2).map((label) => <span key={label.id} className="transaction-row__label">{label.name}</span>)}{transfer.labels.length > 2 ? <span className="transaction-row__label" aria-label={`${transfer.labels.length - 2} dalších štítků`}>+{transfer.labels.length - 2}</span> : null}</div> : null}{transfer.note ? <p className="transaction-row__note">{transfer.note}</p> : null}</ListItemContent><ListItemActions><strong className={amountClass}>{amountPrefix}{amount}</strong></ListItemActions></ListItem></div>
}

function BalanceAdjustmentRow({ adjustment }: { adjustment: FeedBalanceAdjustment }) {
  const amount = formatCzk(adjustment.amountCzk)
  const isAddition = adjustment.operation === 'add'
  return <ListItem variant="quiet" size="default" className="transaction-row balance-adjustment-row surface-row"><ListItemLeading className="balance-adjustment-row__icon"><Scale aria-hidden="true" /></ListItemLeading><ListItemContent><ListItemTitle><span>Vyrovnání zůstatku</span><span className="transaction-row__wallet">v {adjustment.walletName}</span></ListItemTitle></ListItemContent><ListItemActions><strong className={isAddition ? 'transaction-row__amount transaction-row__amount--income' : 'transaction-row__amount transaction-row__amount--expense'}>{isAddition ? '+' : '-'}{amount}</strong></ListItemActions></ListItem>
}

function groupActivities(activities: FeedItem[]) {
  const groups = new Map<string, FeedItem[]>()
  for (const activity of activities) {
    const date = activityDate(activity)
    const group = groups.get(date) ?? []
    group.push(activity)
    groups.set(date, group)
  }
  return [...groups.entries()]
}

function activityDate(activity: FeedItem) { return activity.kind === 'transaction' ? activity.transactionDate : activity.kind === 'transfer' ? activity.transferDate : activity.adjustmentDate }


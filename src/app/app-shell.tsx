import { lazy, Suspense, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { BarChart3, Mountain, Plus, ReceiptText, Settings2, WalletCards } from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import { Button } from '../components/ui/button'
import { Skeleton } from '../components/ui/skeleton'
import { AddActivityDialog } from '../features/transactions/add-activity-dialog'
import { type Transaction } from '../features/transactions/api'
import { TransactionsScreen } from '../features/transactions/transactions-screen'
import type { FeedFilterValue } from '../features/feed/feed-filters'
import { type Transfer } from '../features/transfers/api'
import { type Wallet } from '../features/wallets/api'
import type { OverviewSelection } from '../features/overview/overview-screen'
import { OverviewSkeleton } from '../features/overview/overview-skeleton'
import { ErrorBoundary } from './error-boundary'

const CategoriesScreen = lazy(() => import('../features/categories/categories-screen').then((module) => ({ default: module.CategoriesScreen })))
const IndependenceScreen = lazy(() => import('../features/independence/independence-screen').then((module) => ({ default: module.IndependenceScreen })))
const IndependenceSettingsScreen = lazy(() => import('../features/independence/independence-settings-screen').then((module) => ({ default: module.IndependenceSettingsScreen })))
const LabelsScreen = lazy(() => import('../features/labels/labels-screen').then((module) => ({ default: module.LabelsScreen })))
const PlannedScreen = lazy(() => import('../features/planned/planned-screen').then((module) => ({ default: module.PlannedScreen })))
const RecurringRulesScreen = lazy(() => import('../features/recurring/recurring-rules-screen').then((module) => ({ default: module.RecurringRulesScreen })))
const SettingsScreen = lazy(() => import('../features/settings/settings-screen').then((module) => ({ default: module.SettingsScreen })))
const TransactionFormScreen = lazy(() => import('../features/transactions/transaction-form-screen').then((module) => ({ default: module.TransactionFormScreen })))
const TransferFormScreen = lazy(() => import('../features/transfers/transfer-form-screen').then((module) => ({ default: module.TransferFormScreen })))
const WalletFormScreen = lazy(() => import('../features/wallets/wallet-form-screen').then((module) => ({ default: module.WalletFormScreen })))
const WalletsScreen = lazy(() => import('../features/wallets/wallets-screen').then((module) => ({ default: module.WalletsScreen })))
const OverviewScreen = lazy(() => import('../features/overview/overview-screen').then((module) => ({ default: module.OverviewScreen })))

type NavKey = 'transactions' | 'wallets' | 'overview' | 'independence' | 'settings'
type NavItem = { key: NavKey; label: string; icon: ComponentType<{ 'aria-hidden'?: boolean }> }
type WalletView = 'list' | 'new' | 'edit'
type SettingsView = 'index' | 'categories' | 'labels' | 'recurring' | 'independence'
type TransactionView = 'list' | 'new' | 'edit' | 'planned'
type TransferView = 'list' | 'new' | 'edit'

const navItems: NavItem[] = [
  { key: 'transactions', label: 'Transakce', icon: ReceiptText },
  { key: 'wallets', label: 'Peněženky', icon: WalletCards },
  { key: 'overview', label: 'Přehled', icon: BarChart3 },
  { key: 'independence', label: 'Nezávislost', icon: Mountain },
  { key: 'settings', label: 'Nastavení', icon: Settings2 },
]

export function AppShell() {
  const { status } = useAuth()
  const [activeNav, setActiveNav] = useState<NavKey>('transactions')
  const [walletView, setWalletView] = useState<WalletView>('list')
  const [transactionView, setTransactionView] = useState<TransactionView>('list')
  const [transferView, setTransferView] = useState<TransferView>('list')
  const [selectedWallet, setSelectedWallet] = useState<Wallet | null>(null)
  const [transactionWalletId, setTransactionWalletId] = useState<string | null>(null)
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null)
  const [selectedTransfer, setSelectedTransfer] = useState<Transfer | null>(null)
  const [plannedFilters, setPlannedFilters] = useState<FeedFilterValue | null>(null)
  // The shell mirrors filters for contextual creation; the feed remains mounted during detail navigation.
  const [listFilters, setListFilters] = useState<FeedFilterValue | null>(null)
  const [feedSelection, setFeedSelection] = useState<OverviewSelection | null>(null)
  const [transactionReturnView, setTransactionReturnView] = useState<'list' | 'planned'>('list')
  const [settingsView, setSettingsView] = useState<SettingsView>('index')
  // Opened from the Nezávislost tab: the tab stays active so back returns there, not to the Nastavení index.
  const [isIndependenceSettingsOpen, setIsIndependenceSettingsOpen] = useState(false)
  const [isAddActivityOpen, setIsAddActivityOpen] = useState(false)
  const activeItem = navItems.find((item) => item.key === activeNav)
  const [feedRevision, setFeedRevision] = useState(0)
  const listScroll = useRef<number | null>(null)
  const creationWallets = listFilters?.walletIds ?? (transactionWalletId ? [transactionWalletId] : plannedFilters?.walletIds ?? [])
  const creationWalletId = creationWallets.length === 1 ? creationWallets[0] : undefined
  const isDetailScreen = (activeNav === 'wallets' && walletView !== 'list') || (activeNav === 'transactions' && (transactionView !== 'list' || transferView !== 'list')) || (activeNav === 'settings' && settingsView !== 'index') || (activeNav === 'independence' && isIndependenceSettingsOpen)

  const showTransactionFab = !isDetailScreen && activeNav === 'transactions'

  // A detail always opens at the top. Returning to the mounted list restores the previous
  // position before paint, instead of sending the user back to the first of many loaded pages.
  useLayoutEffect(() => {
    if (activeNav === 'transactions' && !isDetailScreen && listScroll.current !== null) {
      window.scrollTo(0, listScroll.current)
      listScroll.current = null
    } else window.scrollTo(0, 0)
  }, [activeNav, transactionView, transferView, walletView, settingsView, isIndependenceSettingsOpen, isDetailScreen])

  function openFromList(open: () => void) {
    listScroll.current = window.scrollY
    open()
  }

  function refreshFeed() { setFeedRevision((revision) => revision + 1) }
  function openWalletSetup() { selectNavigation('wallets'); setWalletView('new') }
  function openCategorySetup() { selectNavigation('settings'); setSettingsView('categories') }

  function selectNavigation(key: NavKey) {
    if (key !== activeNav) listScroll.current = null
    // Coming to the list from another tab starts from the default filters; tapping the tab while
    // already on the list leaves them alone, as before.
    if (key === 'transactions' && activeNav !== 'transactions') setListFilters(null)
    setActiveNav(key)
    if (key === 'transactions') {
      setTransactionWalletId(null)
      setPlannedFilters(null)
      setFeedSelection(null)
    }
    if (key !== 'wallets') {
      setWalletView('list')
      setSelectedWallet(null)
    }
    if (key !== 'transactions') {
      setTransactionView('list')
      setSelectedTransaction(null)
      setTransferView('list')
      setSelectedTransfer(null)
      setTransactionReturnView('list')
    }
    if (key !== 'settings') setSettingsView('index')
    setIsIndependenceSettingsOpen(false)
  }

  if (status !== 'signed-in') return null

  return (
    <div className="app-shell">
      <div className="app-main">
        <main className={`app-content${isDetailScreen ? ' app-content--form' : ''}${showTransactionFab ? ' app-content--transaction-fab' : ''}`}>
          <ErrorBoundary layout="panel" resetKey={`${activeNav}:${walletView}:${transactionView}:${transferView}:${settingsView}:${isIndependenceSettingsOpen}`}>
            <Suspense fallback={<div aria-label="Načítání obrazovky" className="screen-loading"><Skeleton className="h-12 w-full" /><Skeleton className="h-24 w-full" /><Skeleton className="h-12 w-full" /></div>}>
            {walletView === 'new' ? <WalletFormScreen onCancel={() => setWalletView('list')} onSaved={() => setWalletView('list')} /> : null}
            {walletView === 'edit' && selectedWallet ? <WalletFormScreen wallet={selectedWallet} onCancel={() => setWalletView('list')} onSaved={() => setWalletView('list')} onDeleted={() => { setSelectedWallet(null); setWalletView('list') }} /> : null}
            {transactionView === 'new' ? <TransactionFormScreen initialWalletId={creationWalletId} requireWalletSelection={creationWallets.length > 1} onOpenWalletSetup={openWalletSetup} onOpenCategorySetup={openCategorySetup} onCancel={() => setTransactionView('list')} onSaved={() => { refreshFeed(); setTransactionView('list') }} /> : null}
            {transactionView === 'edit' && selectedTransaction ? <TransactionFormScreen transaction={selectedTransaction} onCancel={() => { setSelectedTransaction(null); setTransactionView(transactionReturnView) }} onSaved={() => { refreshFeed(); setSelectedTransaction(null); setTransactionView(transactionReturnView) }} onDeleted={() => { refreshFeed(); setSelectedTransaction(null); setTransactionView(transactionReturnView) }} /> : null}
            {transferView === 'new' ? <TransferFormScreen initialWalletId={creationWalletId} requireWalletSelection={creationWallets.length > 1} onOpenWalletSetup={openWalletSetup} onCancel={() => setTransferView('list')} onSaved={() => { refreshFeed(); setTransferView('list') }} /> : null}
            {transferView === 'edit' && selectedTransfer ? <TransferFormScreen transfer={selectedTransfer} onCancel={() => { setSelectedTransfer(null); setTransferView('list') }} onSaved={() => { refreshFeed(); setSelectedTransfer(null); setTransferView('list') }} onDeleted={() => { refreshFeed(); setSelectedTransfer(null); setTransferView('list') }} /> : null}
            {transactionView === 'planned' && transferView === 'list' && plannedFilters ? <PlannedScreen filters={plannedFilters} selection={feedSelection ?? undefined} onBack={() => setTransactionView('list')} onSelectTransaction={(transaction) => { setSelectedTransaction(transaction); setTransactionReturnView('planned'); setTransactionView('edit') }} onSelectTransfer={(transfer) => { setSelectedTransfer(transfer); setTransactionReturnView('planned'); setTransferView('edit') }} /> : null}
            {activeNav === 'settings' && settingsView === 'categories' ? <CategoriesScreen onBack={() => setSettingsView('index')} /> : null}
            {activeNav === 'settings' && settingsView === 'labels' ? <LabelsScreen onBack={() => setSettingsView('index')} /> : null}
            {activeNav === 'settings' && settingsView === 'recurring' ? <RecurringRulesScreen onBack={() => setSettingsView('index')} /> : null}
            {activeNav === 'settings' && settingsView === 'independence' ? <IndependenceSettingsScreen onBack={() => setSettingsView('index')} /> : null}
            {activeNav === 'independence' && isIndependenceSettingsOpen ? <IndependenceSettingsScreen backLabel="Zpět na nezávislost" onBack={() => setIsIndependenceSettingsOpen(false)} /> : null}
            {!isDetailScreen && activeNav !== 'transactions' ? <>
              <div className={`screen-heading${activeNav === 'wallets' || activeNav === 'independence' ? ' screen-heading--action' : ''}`}>
                <h1>{activeItem?.label}</h1>
                {activeNav === 'wallets' ? <Button variant="ghost" size="icon" aria-label="Přidat peněženku" onClick={() => setWalletView('new')}><Plus aria-hidden="true" /></Button> : null}
                {activeNav === 'independence' ? <Button variant="ghost" size="icon" aria-label="Nastavení nezávislosti" onClick={() => setIsIndependenceSettingsOpen(true)}><Settings2 aria-hidden="true" /></Button> : null}
              </div>
            {activeNav === 'settings' ? <SettingsScreen onOpenCategories={() => setSettingsView('categories')} onOpenLabels={() => setSettingsView('labels')} onOpenRecurring={() => setSettingsView('recurring')} onOpenIndependence={() => setSettingsView('independence')} /> : activeNav === 'wallets' ? <WalletsScreen onCreate={() => setWalletView('new')} onSelect={(wallet) => { setListFilters(null); setPlannedFilters(null); setFeedSelection(null); setTransactionWalletId(wallet.id); setActiveNav('transactions') }} onManage={(wallet) => { setSelectedWallet(wallet); setWalletView('edit') }} /> : activeNav === 'overview' ? <Suspense fallback={<OverviewSkeleton />}><OverviewScreen onOpenTransactions={(filters, selection) => { setListFilters(null); setPlannedFilters(filters); setFeedSelection(selection); setTransactionWalletId(null); setActiveNav('transactions') }} /></Suspense> : activeNav === 'independence' ? <IndependenceScreen onOpenSettings={() => setIsIndependenceSettingsOpen(true)} /> : null}
            </> : null}
            </Suspense>
            {activeNav === 'transactions' ? <div className="transactions-shell-content" hidden={isDetailScreen}>
              <div className="screen-heading"><h1>Transakce</h1></div>
              <TransactionsScreen revision={feedRevision} initialWalletId={transactionWalletId ?? undefined} initialFilters={listFilters ?? plannedFilters ?? undefined} onFiltersChange={setListFilters} fixedSelection={feedSelection ?? undefined} onResetFilters={() => { setTransactionWalletId(null); setPlannedFilters(null); setFeedSelection(null) }} onOpenPlanned={(filters) => openFromList(() => { setPlannedFilters(filters); setTransactionView('planned') })} onSelectTransaction={(transaction) => openFromList(() => { setSelectedTransaction(transaction); setTransactionReturnView('list'); setTransactionView('edit') })} onSelectTransfer={(transfer) => openFromList(() => { setSelectedTransfer(transfer); setTransactionReturnView('list'); setTransferView('edit') })} />
            </div> : null}
          </ErrorBoundary>
        </main>
        {showTransactionFab ? <Button size="icon" className="transaction-fab" aria-label="Přidat záznam" onClick={() => setIsAddActivityOpen(true)}><Plus aria-hidden="true" /></Button> : null}
        {!isDetailScreen ? <nav className="bottom-nav" aria-label="Hlavní navigace">{navItems.map(({ key, label, icon: Icon }) => <Button key={key} variant="ghost" size="sm" className={`bottom-nav__item${key === activeNav ? ' bottom-nav__item--active' : ''}`} aria-current={key === activeNav ? 'page' : undefined} onClick={() => selectNavigation(key)}><span className="bottom-nav__icon"><Icon aria-hidden={true} /></span><span>{label}</span></Button>)}</nav> : null}
        <AddActivityDialog open={isAddActivityOpen} onOpenChange={setIsAddActivityOpen} onCreateTransaction={() => openFromList(() => setTransactionView('new'))} onCreateTransfer={() => openFromList(() => setTransferView('new'))} />
      </div>
    </div>
  )
}


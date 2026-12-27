import { useState, type CSSProperties } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { Ellipsis, GripVertical, Pencil, Scale } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { ListItem, ListItemActions } from '../../components/ui/list'
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger } from '../../components/ui/sheet'
import { formatCzk } from '../../lib/format-czk'
import { type Wallet } from './api'
import { BalanceAdjustmentDialog } from './balance-adjustment-dialog'
import { WalletTypeIcon } from './wallet-type-icon'

export function SortableWalletRow({ wallet, disabled, reorderMode, onSelect, onManage, onAdjusted }: { wallet: Wallet; disabled: boolean; reorderMode: boolean; onSelect: (wallet: Wallet) => void; onManage: (wallet: Wallet) => void; onAdjusted: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: wallet.id, disabled: disabled || !reorderMode })
  const [isAdjusting, setIsAdjusting] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const style: CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    transition,
    opacity: isDragging ? 0.45 : undefined,
  }
  const walletContent = <>
    <WalletTypeIcon walletType={wallet.walletType} className={`wallet-icon color-key--${wallet.colorKey}`} />
    <span className="wallet-row__content">
      <span className="wallet-name">{wallet.name}</span>
      <span className="wallet-balance">{formatCzk(wallet.currentBalanceCzk ?? wallet.openingBalanceCzk, { signed: (wallet.currentBalanceCzk ?? wallet.openingBalanceCzk) < 0 })}</span>
    </span>
  </>

  return (
    <ListItem render={<div ref={setNodeRef} style={style} />} role="listitem" variant="quiet" size="compact" className="wallet-row surface-row">
      {reorderMode ? <div className="wallet-row__select">{walletContent}</div> :
        <Button variant="ghost" className="wallet-row__select" disabled={disabled} onClick={() => onSelect(wallet)}>{walletContent}</Button>}
      <ListItemActions>
        {reorderMode ? <Button variant="ghost" size="icon" aria-label={`Změnit pořadí peněženky ${wallet.name}`} disabled={disabled}
          ref={setActivatorNodeRef} className="wallet-drag-handle" {...attributes} aria-roledescription="přesunutelná peněženka" {...listeners}>
          <GripVertical aria-hidden="true" />
        </Button> : <Sheet open={actionsOpen} onOpenChange={setActionsOpen}>
          <SheetTrigger render={<Button variant="ghost" size="icon" aria-label={`Možnosti peněženky ${wallet.name}`} disabled={disabled} />}>
            <Ellipsis aria-hidden="true" />
          </SheetTrigger>
          <SheetContent side="bottom">
            <SheetHeader><SheetTitle>{wallet.name}</SheetTitle><SheetDescription>Možnosti peněženky</SheetDescription></SheetHeader>
            <SheetBody className="wallet-row__menu">
              <Button variant="secondary" aria-label={`Spravovat peněženku ${wallet.name}`} onClick={() => { setActionsOpen(false); onManage(wallet) }}><Pencil aria-hidden="true" />Spravovat peněženku</Button>
              <Button variant="secondary" aria-label={`Vyrovnat zůstatek peněženky ${wallet.name}`} onClick={() => { setActionsOpen(false); setIsAdjusting(true) }}><Scale aria-hidden="true" />Vyrovnat zůstatek</Button>
            </SheetBody>
          </SheetContent>
        </Sheet>}
      </ListItemActions>
      {isAdjusting ? <BalanceAdjustmentDialog wallet={wallet} onOpenChange={setIsAdjusting} onAdjusted={onAdjusted} /> : null}
    </ListItem>
  )
}

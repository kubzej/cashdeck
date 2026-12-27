import { useCreationKey } from '../../lib/creation-key'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CircleAlert, Eye, EyeOff } from 'lucide-react'
import { parseSignedWholeCzk } from '../../lib/amount-input'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import { ColorPicker } from '../../components/color-picker'
import { DeleteConfirmationDialog } from '../../components/delete-confirmation-dialog'
import { ScreenHeader } from '../../components/screen-header'
import { useDraftGuard } from '../../components/draft-guard'
import { DatePicker } from '../../components/ui/calendar'
import { FeedbackState, FeedbackStateContent, FeedbackStateDescription, FeedbackStateIcon, FeedbackStateTitle } from '../../components/ui/feedback-state'
import { Field, FieldDescription, FieldError, FieldLabel } from '../../components/ui/field'
import { Input } from '../../components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group'
import { getIndependenceSettings } from '../independence/api'
import { formatIsoDate, getPragueToday, parseIsoDate } from '../../lib/prague-date'
import { createWallet, deleteWallet, updateWallet, type Wallet, type WalletColorKey, type WalletType } from './api'
import { WalletTypePicker } from './wallet-type-icon'
import './wallets.css'
import { MAX_NAME_LENGTH } from '../../../server/src/catalog'

type WalletFormValues = {
  name: string
  colorKey: WalletColorKey
  walletType: WalletType
  countsTowardIndependence: boolean
  availableNow: boolean
  openingBalanceCzk: string
  openingBalanceDate: string
}

export function WalletFormScreen({ wallet, onCancel, onSaved, onDeleted }: { wallet?: Wallet; onCancel: () => void; onSaved: () => void; onDeleted?: () => void }) {
  const openingBalanceLocked = Boolean(wallet?.openingBalanceLocked)
  const creationKey = useCreationKey()
  const [values, setValues] = useState<WalletFormValues>({
    name: wallet?.name ?? '',
    colorKey: wallet?.colorKey ?? 'teal',
    walletType: wallet?.walletType ?? 'other',
    countsTowardIndependence: wallet?.countsTowardIndependence ?? false,
    availableNow: wallet?.availableNow ?? false,
    openingBalanceCzk: wallet ? String(wallet.openingBalanceCzk) : '',
    openingBalanceDate: wallet ? wallet.openingBalanceDate.slice(0, 10) : getPragueToday(),
  })
  const [baseline] = useState(() => JSON.stringify(values))
  const [errors, setErrors] = useState<Partial<Record<keyof WalletFormValues, string>>>({})
  const [submissionError, setSubmissionError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [visibilityError, setVisibilityError] = useState<string | null>(null)
  const [isTogglingVisibility, setIsTogglingVisibility] = useState(false)
  const [showIndependenceFields, setShowIndependenceFields] = useState(false)
  const writeInFlight = useRef(false)
  const busy = isSubmitting || isDeleting || isTogglingVisibility
  const { requestLeave, dialog } = useDraftGuard(JSON.stringify(values) !== baseline, busy)

  useEffect(() => {
    void getIndependenceSettings().then((result) => setShowIndependenceFields(result.settings !== null)).catch(() => setShowIndependenceFields(false))
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (writeInFlight.current) return
    const nextErrors: Partial<Record<keyof WalletFormValues, string>> = {}
    const openingBalanceCzk = parseSignedWholeCzk(values.openingBalanceCzk)
    if (!values.name.trim()) nextErrors.name = 'Zadej název peněženky.'
    if (!openingBalanceLocked && openingBalanceCzk === null) nextErrors.openingBalanceCzk = 'Zadej celý počet korun.'
    if (!openingBalanceLocked && !values.openingBalanceDate) nextErrors.openingBalanceDate = 'Vyber datum.'
    setErrors(nextErrors)
    setSubmissionError(null)
    if (Object.keys(nextErrors).length > 0 || openingBalanceCzk === null) return

    writeInFlight.current = true
    setIsSubmitting(true)
    try {
      const mutableInput = {
        name: values.name.trim(),
        colorKey: values.colorKey,
        walletType: values.walletType,
        ...(showIndependenceFields ? { countsTowardIndependence: values.countsTowardIndependence, availableNow: values.availableNow } : {}),
      }
      if (wallet) {
        await updateWallet(wallet.id, openingBalanceLocked ? mutableInput : { ...mutableInput, openingBalanceCzk, openingBalanceDate: values.openingBalanceDate })
      } else {
        const input = { ...mutableInput, openingBalanceCzk, openingBalanceDate: values.openingBalanceDate }
        await createWallet(input, creationKey.forPayload(input))
        creationKey.clear()
      }
      onSaved()
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : 'Peněženku se nepodařilo uložit.')
    } finally {
      writeInFlight.current = false
      setIsSubmitting(false)
    }
  }

  async function handleDelete() {
    if (!wallet || !onDeleted || writeInFlight.current) return
    writeInFlight.current = true
    setDeleteError(null)
    setIsDeleting(true)
    try {
      await deleteWallet(wallet.id)
      onDeleted()
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Peněženku se nepodařilo smazat.')
    } finally {
      writeInFlight.current = false
      setIsDeleting(false)
    }
  }

  async function handleToggleVisibility() {
    if (!wallet || writeInFlight.current) return
    writeInFlight.current = true
    setVisibilityError(null)
    setIsTogglingVisibility(true)
    try {
      await updateWallet(wallet.id, { isHidden: !wallet.isHidden })
      onSaved()
    } catch (error) {
      setVisibilityError(error instanceof Error ? error.message : 'Viditelnost peněženky se nepodařilo změnit.')
    } finally {
      writeInFlight.current = false
      setIsTogglingVisibility(false)
    }
  }

  return (
    <section className="wallet-form-screen" aria-labelledby="wallet-form-title">
      <ScreenHeader
        title={wallet ? 'Upravit peněženku' : 'Nová peněženka'}
        titleId="wallet-form-title"
        backLabel="Zpět na peněženky"
        onBack={() => requestLeave(onCancel)} backDisabled={busy}
        action={wallet ? (
          wallet.isHidden ? (
            <Button variant="ghost" size="icon" aria-label="Zobrazit peněženku" title="Zobrazit peněženku" loading={isTogglingVisibility} disabled={busy} onClick={() => requestLeave(() => void handleToggleVisibility())}>
              <Eye aria-hidden="true" />
            </Button>
          ) : openingBalanceLocked ? (
            <Button variant="ghost" size="icon" aria-label="Skrýt peněženku" title="Skrýt peněženku" loading={isTogglingVisibility} disabled={busy} onClick={() => requestLeave(() => void handleToggleVisibility())}>
              <EyeOff aria-hidden="true" />
            </Button>
          ) : (
            <DeleteConfirmationDialog title="Smazat peněženku?" description={`Peněženka „${wallet.name}“ bude trvale smazána.`} triggerLabel="Smazat peněženku" disabled={busy} isDeleting={isDeleting} error={deleteError} onConfirm={() => void handleDelete()} />
          )
        ) : undefined}
      />
      <form className="wallet-form" onSubmit={(event) => void handleSubmit(event)} noValidate aria-busy={busy}><fieldset className="contents" disabled={busy}>
        {submissionError ? <FeedbackState status="error" layout="inline"><FeedbackStateIcon><CircleAlert aria-hidden="true" /></FeedbackStateIcon><FeedbackStateContent><FeedbackStateTitle>Peněženku se nepodařilo uložit</FeedbackStateTitle><FeedbackStateDescription>{submissionError}</FeedbackStateDescription></FeedbackStateContent></FeedbackState> : null}
        <Field invalid={Boolean(errors.name)}>
          <FieldLabel>Název</FieldLabel>
          <Input autoFocus value={values.name} maxLength={MAX_NAME_LENGTH} placeholder="Např. Hotovost" onChange={(event) => { const name = event.currentTarget.value; setValues((current) => ({ ...current, name })) }} />
          <FieldError match={Boolean(errors.name)}>{errors.name}</FieldError>
        </Field>
        <fieldset className="wallet-color-field">
          <legend>Barva</legend>
          <ColorPicker value={values.colorKey} ariaLabel="Barva peněženky" onValueChange={(colorKey) => setValues((current) => ({ ...current, colorKey: colorKey as WalletColorKey }))} />
        </fieldset>
        <fieldset className="wallet-color-field">
          <legend>Typ peněženky</legend>
          <WalletTypePicker value={values.walletType} ariaLabel="Typ peněženky" onValueChange={(walletType) => setValues((current) => ({ ...current, walletType }))} />
        </fieldset>
        {showIndependenceFields ? (
          <div className="wallet-independence-group" role="group" aria-labelledby="wallet-independence-title">
            <h2 id="wallet-independence-title" className="wallet-independence-title">Nezávislost</h2>
            <Card padding="none" className="wallet-independence-field">
              <Field>
                <FieldLabel>Počítá se do nezávislosti?</FieldLabel>
                <ToggleGroup type="single" width="full" value={values.countsTowardIndependence ? 'yes' : 'no'} className="wallet-independence-toggle" aria-label="Počítá se do nezávislosti?" onValueChange={(next) => { if (!next) return; const countsTowardIndependence = next === 'yes'; setValues((current) => ({ ...current, countsTowardIndependence, availableNow: countsTowardIndependence ? current.availableNow : false })) }}>
                  <ToggleGroupItem value="no">Ne</ToggleGroupItem>
                  <ToggleGroupItem value="yes">Ano</ToggleGroupItem>
                </ToggleGroup>
              </Field>
              {values.countsTowardIndependence ? <Field>
                <FieldLabel>Dostupné hned?</FieldLabel>
                <ToggleGroup type="single" width="full" value={values.availableNow ? 'yes' : 'no'} className="wallet-independence-toggle" aria-label="Dostupné hned?" onValueChange={(next) => { if (next) setValues((current) => ({ ...current, availableNow: next === 'yes' })) }}>
                  <ToggleGroupItem value="no">Ne</ToggleGroupItem>
                  <ToggleGroupItem value="yes">Ano</ToggleGroupItem>
                </ToggleGroup>
                <FieldDescription>Vypni, pokud jsou peníze zamčené (např. penzijní spoření před 60 lety).</FieldDescription>
              </Field> : null}
            </Card>
          </div>
        ) : null}
        <Field invalid={Boolean(errors.openingBalanceCzk)}>
          <FieldLabel>Počáteční zůstatek</FieldLabel>
          <Input type="text" inputMode="numeric" value={values.openingBalanceCzk} placeholder="0" disabled={openingBalanceLocked} onChange={(event) => { const openingBalanceCzk = event.currentTarget.value; setValues((current) => ({ ...current, openingBalanceCzk })) }} />
          {openingBalanceLocked ? <FieldDescription>Po první aktivitě peněženky jej nelze měnit.</FieldDescription> : null}
          <FieldError match={Boolean(errors.openingBalanceCzk)}>{errors.openingBalanceCzk}</FieldError>
        </Field>
        <Field invalid={Boolean(errors.openingBalanceDate)}>
          <FieldLabel>Datum počátečního zůstatku</FieldLabel>
          <DatePicker value={parseIsoDate(values.openingBalanceDate)} maxDate={parseIsoDate(getPragueToday())} disabled={openingBalanceLocked} onValueChange={(date) => setValues((current) => ({ ...current, openingBalanceDate: formatIsoDate(date) }))} locale="cs-CZ" startOfWeek={1} />
          <FieldError match={Boolean(errors.openingBalanceDate)}>{errors.openingBalanceDate}</FieldError>
        </Field>
        <Button type="submit" size="lg" className="wallet-form-submit" loading={isSubmitting}>{wallet ? 'Uložit změny' : 'Uložit peněženku'}</Button>
        {wallet && deleteError ? <FeedbackState status="error" layout="inline"><FeedbackStateIcon><CircleAlert aria-hidden="true" /></FeedbackStateIcon><FeedbackStateContent><FeedbackStateTitle>Peněženku se nepodařilo smazat</FeedbackStateTitle><FeedbackStateDescription>{deleteError}</FeedbackStateDescription></FeedbackStateContent></FeedbackState> : null}
        {wallet && visibilityError ? <FeedbackState status="error" layout="inline"><FeedbackStateIcon><CircleAlert aria-hidden="true" /></FeedbackStateIcon><FeedbackStateContent><FeedbackStateTitle>Viditelnost se nepodařilo změnit</FeedbackStateTitle><FeedbackStateDescription>{visibilityError}</FeedbackStateDescription></FeedbackStateContent></FeedbackState> : null}
      </fieldset></form>
      {dialog}
    </section>
  )
}


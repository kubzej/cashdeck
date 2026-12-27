import { useCreationKey } from '../../lib/creation-key'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowRightLeft, ReceiptText } from 'lucide-react'
import { MAX_NAME_LENGTH, MAX_NOTE_LENGTH } from '../../../server/src/catalog'
import { AmountField } from '../../components/amount-field'
import { DeleteConfirmationDialog } from '../../components/delete-confirmation-dialog'
import { FormSubmissionError } from '../../components/form-submission-error'
import { LoadError } from '../../components/load-error'
import { ScreenHeader } from '../../components/screen-header'
import { useDraftGuard } from '../../components/draft-guard'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import { DatePicker } from '../../components/ui/calendar'
import { Field, FieldError, FieldLabel } from '../../components/ui/field'
import { Input } from '../../components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select'
import { Skeleton } from '../../components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group'
import { formatIsoDate, getPragueToday, parseIsoDate } from '../../lib/prague-date'
import { CategoryPickerDialog } from '../categories/category-picker-dialog'
import { listCategories, type Category, type CategoryDirection } from '../categories/api'
import { InlineLabelPicker } from '../labels/inline-label-picker'
import { mergeLabels } from '../labels/label-chips'
import { listLabels, type Label } from '../labels/api'
import { listWalletCatalog, type WalletCatalogItem } from '../wallets/api'
import { WalletPickerDialog } from '../wallets/wallet-picker-dialog'
import { createRecurringRule, deleteRecurringRule, recurringFrequencies, updateRecurringRule, type RecurringFrequency, type RecurringRule, type RecurringRuleKind } from './api'
import { type RecurringRuleFormErrors, type RecurringRuleFormValues, frequencyLabels, initialRecurringRuleFormValues, toRecurringRuleInput, validateRecurringRuleForm } from './form-model'
import '../transactions/transactions.css'
import './recurring.css'

export function RecurringRuleFormScreen({ rule, onCancel, onSaved, onDeleted }: { rule?: RecurringRule; onCancel: () => void; onSaved: () => void; onDeleted?: () => void }) {
  const today = getPragueToday()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const creationKey = useCreationKey()
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [wallets, setWallets] = useState<WalletCatalogItem[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [labels, setLabels] = useState<Label[]>(() => rule?.labels ?? [])
  const [labelsStatus, setLabelsStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [labelsAttempt, setLabelsAttempt] = useState(0)
  const [initialBaseline] = useState(() => initialRecurringRuleFormValues(rule, today))
  const [values, setValues] = useState<RecurringRuleFormValues>(() => initialRecurringRuleFormValues(rule, today))
  const [errors, setErrors] = useState<RecurringRuleFormErrors>({})
  const [submissionError, setSubmissionError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const writeInFlight = useRef(false)
  const busy = isSubmitting || isDeleting
  const baselineSource = initialBaseline.sourceWalletId || wallets[0]?.id || ''
  const baseline = {
    ...initialBaseline,
    walletId: initialBaseline.walletId || wallets[0]?.id || '',
    sourceWalletId: baselineSource,
    destinationWalletId: initialBaseline.destinationWalletId || wallets.find((wallet) => wallet.id !== baselineSource)?.id || '',
  }
  const { requestLeave, dialog } = useDraftGuard(JSON.stringify(values) !== JSON.stringify(baseline), busy)

  const selectableCategories = useMemo(() => categories.filter((category) => category.direction === values.direction), [categories, values.direction])
  const selectedCategory = categories.find((category) => category.id === values.categoryId) ?? null
  const selectedWallet = wallets.find((wallet) => wallet.id === values.walletId) ?? null
  const sourceWallet = wallets.find((wallet) => wallet.id === values.sourceWalletId) ?? null
  const destinationWallet = wallets.find((wallet) => wallet.id === values.destinationWalletId) ?? null

  useEffect(() => {
    let cancelled = false
    async function loadFormData() {
      setStatus('loading')
      try {
        const [walletResult, categoryResult] = await Promise.all([listWalletCatalog(), listCategories()])
        if (cancelled) return
        setWallets(walletResult.items)
        setCategories(categoryResult.items)
        setValues((current) => {
          const sourceWalletId = current.sourceWalletId || walletResult.items[0]?.id || ''
          return {
            ...current,
            walletId: current.walletId || walletResult.items[0]?.id || '',
            sourceWalletId,
            destinationWalletId: current.destinationWalletId || walletResult.items.find((wallet) => wallet.id !== sourceWalletId)?.id || '',
          }
        })
        setStatus('ready')
      } catch {
        if (!cancelled) setStatus('error')
      }
    }
    void loadFormData()
    return () => { cancelled = true }
  }, [loadAttempt, rule])

  useEffect(() => {
    const controller = new AbortController()
    setLabelsStatus('loading')
    void listLabels({ limit: 8, sort: 'recent', signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return
      setLabels((current) => mergeLabels(current, result.items))
      setLabelsStatus('ready')
    }).catch(() => { if (!controller.signal.aborted) setLabelsStatus('error') })
    return () => controller.abort()
  }, [labelsAttempt])

  function setKind(kind: RecurringRuleKind) {
    setValues((current) => ({ ...current, kind, categoryId: kind === 'transfer' ? '' : current.categoryId }))
  }

  function setDirection(direction: CategoryDirection) {
    setValues((current) => ({ ...current, direction, categoryId: '' }))
  }

  function setNextOccurrenceDate(nextOccurrenceDate: string) {
    setValues((current) => ({ ...current, nextOccurrenceDate }))
    setErrors((current) => ({
      ...current,
      nextOccurrenceDate: nextOccurrenceDate < today ? 'Další výskyt musí být dnes nebo v budoucnu.' : undefined,
      endsOn: values.endsOn && values.endsOn < nextOccurrenceDate ? 'Konec nesmí být před dalším výskytem.' : undefined,
    }))
  }

  function setEndsOn(endsOn: string) {
    setValues((current) => ({ ...current, endsOn }))
    setErrors((current) => ({
      ...current,
      endsOn: endsOn && endsOn < values.nextOccurrenceDate ? 'Konec nesmí být před dalším výskytem.' : undefined,
    }))
  }

  function setEndMode(mode: string) {
    const endsOn = mode === 'date' ? values.nextOccurrenceDate : ''
    setValues((current) => ({ ...current, endsOn }))
    setErrors((current) => ({ ...current, endsOn: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (writeInFlight.current || status !== 'ready') return
    const input = toRecurringRuleInput(values)
    const nextErrors = validateRecurringRuleForm(values, input, today, rule)
    setErrors(nextErrors)
    setSubmissionError(null)
    if (!input || Object.keys(nextErrors).length > 0) return

    writeInFlight.current = true
    setIsSubmitting(true)
    try {
      if (rule) await updateRecurringRule(rule.id, input)
      else {
        await createRecurringRule(input, creationKey.forPayload(input))
        creationKey.clear()
      }
      onSaved()
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : 'Opakování se nepodařilo uložit.')
    } finally {
      writeInFlight.current = false
      setIsSubmitting(false)
    }
  }

  async function handleDelete() {
    if (!rule || !onDeleted || writeInFlight.current) return
    writeInFlight.current = true
    setDeleteError(null)
    setIsDeleting(true)
    try {
      await deleteRecurringRule(rule.id)
      onDeleted()
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Opakování se nepodařilo smazat.')
    } finally {
      writeInFlight.current = false
      setIsDeleting(false)
    }
  }

  return <section className="transaction-form-screen" aria-labelledby="recurring-form-title">
    <ScreenHeader
      title={rule ? 'Upravit opakování' : 'Nové opakování'}
      titleId="recurring-form-title"
      backLabel="Zpět na opakování"
      onBack={() => requestLeave(onCancel)} backDisabled={busy}
      action={rule ? <DeleteConfirmationDialog title="Smazat opakování?" description="Pravidlo bude smazáno, dříve vytvořené transakce a převody zůstanou." triggerLabel="Smazat opakování" disabled={busy} isDeleting={isDeleting} error={deleteError} onConfirm={() => void handleDelete()} /> : undefined}
    />
    {status === 'error' ? <LoadError title="Formulář se nepodařilo načíst" onRetry={() => setLoadAttempt((attempt) => attempt + 1)} /> : null}
    {status !== 'error' ? <form className="transaction-form" noValidate onSubmit={(event) => void handleSubmit(event)} aria-busy={busy}><fieldset className="contents" disabled={busy}>
      {submissionError ? <FormSubmissionError subject="Opakování" action="save" message={submissionError} /> : null}
      <Field invalid={Boolean(errors.name)}>
        <FieldLabel>Název</FieldLabel>
        <Input autoFocus value={values.name} maxLength={MAX_NAME_LENGTH} placeholder="Např. Nájem" onChange={(event) => { const name = event.currentTarget.value; setValues((current) => ({ ...current, name })) }} />
        <FieldError match={Boolean(errors.name)}>{errors.name}</FieldError>
      </Field>
      <ToggleGroup type="single" width="full" value={values.kind} disabled={Boolean(rule)} onValueChange={(value) => { if (value) setKind(value as RecurringRuleKind) }} className="transaction-direction" aria-label="Typ opakování">
        <ToggleGroupItem value="transaction"><ReceiptText aria-hidden="true" />Transakce</ToggleGroupItem>
        <ToggleGroupItem value="transfer"><ArrowRightLeft aria-hidden="true" />Převod</ToggleGroupItem>
      </ToggleGroup>
      {rule ? <p className="transaction-form-hint">Typ opakování nelze po vytvoření změnit — smaž pravidlo a založ nové.</p> : null}
      {values.kind === 'transaction' ? <ToggleGroup type="single" width="full" value={values.direction} onValueChange={(value) => { if (value) setDirection(value as CategoryDirection) }} className="transaction-direction" aria-label="Směr transakce">
        <ToggleGroupItem value="expense">Výdaj</ToggleGroupItem>
        <ToggleGroupItem value="income">Příjem</ToggleGroupItem>
      </ToggleGroup> : null}
      <Card aria-label="Částka opakování" padding="none" className="transaction-amount-panel">
        <AmountField value={values.amountCzk} error={errors.amountCzk} onChange={(amountCzk) => setValues((current) => ({ ...current, amountCzk }))} onErrorChange={(amountCzk) => setErrors((current) => ({ ...current, amountCzk }))} />
      </Card>
      {values.kind === 'transaction' ? <div className="transaction-primary-pickers">
        <Field invalid={Boolean(errors.categoryId)} className="transaction-primary-picker"><FieldLabel>Kategorie</FieldLabel>{status === 'loading' ? <Skeleton className="h-36 w-full" /> : <CategoryPickerDialog categories={selectableCategories} selectedCategory={selectedCategory} onSelect={(categoryId) => { setValues((current) => ({ ...current, categoryId })); setErrors((current) => ({ ...current, categoryId: undefined })) }} />}<FieldError match={Boolean(errors.categoryId)}>{errors.categoryId}</FieldError></Field>
        <Field invalid={Boolean(errors.walletId)} className="transaction-primary-picker"><FieldLabel>Peněženka</FieldLabel>{status === 'loading' ? <Skeleton className="h-36 w-full" /> : <WalletPickerDialog wallets={wallets} selectedWallet={selectedWallet} placeholder="Vyber peněženku" onSelect={(walletId) => { setValues((current) => ({ ...current, walletId })); setErrors((current) => ({ ...current, walletId: undefined })) }} buttonClassName="transaction-primary-picker-button" />}<FieldError match={Boolean(errors.walletId)}>{errors.walletId}</FieldError></Field>
      </div> : <div className="transaction-primary-pickers transfer-wallet-pickers">
        <Field invalid={Boolean(errors.sourceWalletId)} className="transaction-primary-picker"><FieldLabel>Z peněženky</FieldLabel>{status === 'loading' ? <Skeleton className="h-36 w-full" /> : <WalletPickerDialog wallets={wallets} selectedWallet={sourceWallet} placeholder="Vyber zdroj" onSelect={(sourceWalletId) => { setValues((current) => ({ ...current, sourceWalletId })); setErrors((current) => ({ ...current, sourceWalletId: undefined, destinationWalletId: values.destinationWalletId ? undefined : current.destinationWalletId })) }} buttonClassName="transaction-primary-picker-button" />}<FieldError match={Boolean(errors.sourceWalletId)}>{errors.sourceWalletId}</FieldError></Field>
        <Field invalid={Boolean(errors.destinationWalletId)} className="transaction-primary-picker"><FieldLabel>Do peněženky</FieldLabel>{status === 'loading' ? <Skeleton className="h-36 w-full" /> : <WalletPickerDialog wallets={wallets} selectedWallet={destinationWallet} placeholder="Vyber cíl" onSelect={(destinationWalletId) => { setValues((current) => ({ ...current, destinationWalletId })); setErrors((current) => ({ ...current, destinationWalletId: undefined })) }} buttonClassName="transaction-primary-picker-button" />}<FieldError match={Boolean(errors.destinationWalletId)}>{errors.destinationWalletId}</FieldError></Field>
      </div>}
      {labelsStatus === 'error' ? <LoadError title="Nedávné štítky se nepodařilo načíst" description="Štítky můžeš vyhledat nebo je přidat později." layout="inline" onRetry={() => setLabelsAttempt((attempt) => attempt + 1)} /> : null}
      {labelsStatus === 'loading' ? <Skeleton className="h-9 w-32" /> : <InlineLabelPicker labels={labels} selectedIds={values.labelIds} onLabelsChange={setLabels} onValueChange={(labelIds) => setValues((current) => ({ ...current, labelIds }))} />}
      <section className="transaction-details" aria-label="Plán opakování">
        <Field invalid={Boolean(errors.nextOccurrenceDate)}><FieldLabel>Další výskyt</FieldLabel><DatePicker className="transaction-date-picker" value={parseIsoDate(values.nextOccurrenceDate)} minDate={parseIsoDate(today)} onValueChange={(date) => setNextOccurrenceDate(formatIsoDate(date))} locale="cs-CZ" startOfWeek={1} /><FieldError match={Boolean(errors.nextOccurrenceDate)}>{errors.nextOccurrenceDate}</FieldError></Field>
        <Field invalid={Boolean(errors.customIntervalDays)}><FieldLabel>Opakování</FieldLabel><Select items={frequencyLabels} value={values.frequency} onValueChange={(value) => { setValues((current) => ({ ...current, frequency: value as RecurringFrequency })); setErrors((current) => ({ ...current, customIntervalDays: undefined })) }}><SelectTrigger aria-label="Frekvence opakování"><SelectValue /></SelectTrigger><SelectContent>{recurringFrequencies.map((frequency) => <SelectItem key={frequency} value={frequency}>{frequencyLabels[frequency]}</SelectItem>)}</SelectContent></Select>{values.frequency === 'custom_days' ? <Input className="recurring-custom-interval" type="text" inputMode="numeric" pattern="[0-9]*" value={values.customIntervalDays} placeholder="Počet dní" aria-label="Počet dní vlastního intervalu" onChange={(event) => { const customIntervalDays = event.currentTarget.value.replaceAll(/[^0-9]/g, ''); setValues((current) => ({ ...current, customIntervalDays })); setErrors((current) => ({ ...current, customIntervalDays: undefined })) }} /> : null}<FieldError match={Boolean(errors.customIntervalDays)}>{errors.customIntervalDays}</FieldError></Field>
        <Field invalid={Boolean(errors.endsOn)}><FieldLabel>Končí</FieldLabel><ToggleGroup type="single" width="full" value={values.endsOn ? 'date' : 'never'} onValueChange={(value) => { if (value) setEndMode(value) }} className="transaction-direction" aria-label="Konec opakování"><ToggleGroupItem value="never">Nikdy</ToggleGroupItem><ToggleGroupItem value="date">K datu</ToggleGroupItem></ToggleGroup>{values.endsOn ? <DatePicker className="transaction-date-picker" value={parseIsoDate(values.endsOn)} minDate={parseIsoDate(values.nextOccurrenceDate)} onValueChange={(date) => setEndsOn(formatIsoDate(date))} locale="cs-CZ" startOfWeek={1} /> : null}<FieldError match={Boolean(errors.endsOn)}>{errors.endsOn}</FieldError></Field>
        <Field><FieldLabel>Poznámka</FieldLabel><Input value={values.note} maxLength={MAX_NOTE_LENGTH} placeholder="Volitelné" onChange={(event) => { const note = event.currentTarget.value; setValues((current) => ({ ...current, note })) }} /></Field>
      </section>
      <Button type="submit" size="lg" className="transaction-form-submit" loading={isSubmitting} disabled={status === 'loading'}>{rule ? 'Uložit změny' : 'Uložit opakování'}</Button>
      {deleteError ? <FormSubmissionError subject="Opakování" action="delete" message={deleteError} /> : null}
    </fieldset></form> : null}
    {dialog}
  </section>
}


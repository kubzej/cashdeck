import { apiRequest } from '../../lib/api-client'
import type { WalletType } from '../wallets/api'

export type IndependenceSettings = {
  withdrawalRatePercent: number
  expectedRealReturnPercent: number
  inflationRatePercent: number
  monthlyContributionCzk: number
  housingMonthlyCzk: number
  foodMonthlyCzk: number
  transportMonthlyCzk: number
  healthMonthlyCzk: number
  leisureMonthlyCzk: number
  clothingMonthlyCzk: number
  familyMonthlyCzk: number
  reserveMonthlyCzk: number
}

export type IrregularExpense = {
  id: string
  name: string
  amountCzk: number
  frequencyYears: number
  sortOrder: number
}

export type IrregularExpenseInput = { name: string; amountCzk: number; frequencyYears: number }

export type IndependenceProgress = {
  hasSettings: boolean
  annualExpensesCzk: number
  independenceNumberCzk: number
  totalWealthCzk: number
  availableWealthCzk: number
  totalProgressPercent: number
  availableProgressPercent: number
  yearsToTotal: number | null
  yearsToAvailable: number | null
  futureAnnualExpensesCzk: number | null
  wealthByType: Array<{ walletType: WalletType; amountCzk: number }>
  returnSensitivity: Array<{ realReturnPercent: number; yearsToTotal: number | null; yearsToAvailable: number | null }>
}

export async function getIndependenceSettings(signal?: AbortSignal) {
  return apiRequest<{ settings: IndependenceSettings | null }>('/independence/settings', { signal })
}

export async function saveIndependenceSettings(input: IndependenceSettings) {
  return apiRequest<{ settings: IndependenceSettings }>('/independence/settings', { method: 'PUT', body: JSON.stringify(input) })
}

export async function listIrregularExpenses(signal?: AbortSignal) {
  return apiRequest<{ items: IrregularExpense[] }>('/independence/irregular-expenses', { signal })
}

export async function createIrregularExpense(input: IrregularExpenseInput, key?: string) {
  return apiRequest<IrregularExpense>('/independence/irregular-expenses', { method: 'POST', ...(key ? { headers: { 'Idempotency-Key': key } } : {}), body: JSON.stringify(input) })
}

export async function updateIrregularExpense(id: string, input: Partial<IrregularExpenseInput>) {
  return apiRequest<IrregularExpense>(`/independence/irregular-expenses/${id}`, { method: 'PATCH', body: JSON.stringify(input) })
}

export async function deleteIrregularExpense(id: string) {
  await apiRequest<void>(`/independence/irregular-expenses/${id}`, { method: 'DELETE' })
}

export async function getIndependenceProgress(signal?: AbortSignal) {
  return apiRequest<IndependenceProgress>('/independence/progress', { signal })
}

export async function getIndependenceWealthSeries(signal?: AbortSignal) {
  return apiRequest<{ points: Array<{ date: string; amountCzk: number }> }>('/independence/wealth-series', { signal })
}

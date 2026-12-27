import { readCatalog } from '../../lib/catalog-cache'
import { apiRequest } from '../../lib/api-client'
import { colorKeys, walletTypes, type ColorKey, type WalletType } from '../../../server/src/catalog'

export const walletColorKeys = colorKeys
export type WalletColorKey = ColorKey

export { walletTypes, type WalletType }

export type Wallet = {
  id: string
  name: string
  colorKey: WalletColorKey
  walletType: WalletType
  countsTowardIndependence: boolean
  availableNow: boolean
  openingBalanceCzk: number
  currentBalanceCzk?: number
  openingBalanceDate: string
  sortOrder: number
  isHidden: boolean
  openingBalanceLocked: boolean
}

export type WalletCatalogItem = Pick<Wallet, 'id' | 'name' | 'colorKey' | 'walletType' | 'openingBalanceDate' | 'isHidden'>

export function listWalletCatalog() {
  return readCatalog('wallets', 'visible', () => apiRequest<{ items: WalletCatalogItem[] }>('/wallets/catalog'))
}

export type CreateWalletInput = Pick<Wallet, 'name' | 'colorKey' | 'openingBalanceCzk' | 'openingBalanceDate'> & Partial<Pick<Wallet, 'walletType' | 'countsTowardIndependence' | 'availableNow'>>
export type UpdateWalletInput = Partial<CreateWalletInput> & { isHidden?: boolean }

export type BalanceAdjustmentResult = {
  adjustment: {
    id: string
    walletId: string
    amountCzk: number
    operation: 'add' | 'subtract'
    adjustmentDate: string
  } | null
  currentBalanceCzk: number
}

export async function listWallets({ includeHidden = false }: { includeHidden?: boolean } = {}) {
  const query = includeHidden ? '?includeHidden=true' : ''
  return apiRequest<{ items: Wallet[] }>(`/wallets${query}`)
}

export async function createWallet(input: CreateWalletInput, key?: string) {
  return apiRequest<Wallet>('/wallets', {
    method: 'POST',
    ...(key ? { headers: { 'Idempotency-Key': key } } : {}),
    body: JSON.stringify(input),
  })
}

export async function reorderWallets(walletIds: string[]) {
  await apiRequest<void>('/wallets/order', {
    method: 'PUT',
    body: JSON.stringify({ walletIds }),
  })
}

export async function updateWallet(walletId: string, input: UpdateWalletInput) {
  return apiRequest<Wallet>(`/wallets/${walletId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export async function deleteWallet(walletId: string) {
  await apiRequest<void>(`/wallets/${walletId}`, { method: 'DELETE' })
}

export async function createBalanceAdjustment(walletId: string, actualBalanceCzk: number, key?: string) {
  return apiRequest<BalanceAdjustmentResult>(`/wallets/${walletId}/balance-adjustments`, {
    method: 'POST',
    ...(key ? { headers: { 'Idempotency-Key': key } } : {}),
    body: JSON.stringify({ actualBalanceCzk }),
  })
}

import { useEffect, useState } from 'react'
import { listWalletCatalog, type WalletCatalogItem } from '../wallets/api'
import type { WalletFilterStatus } from './feed-filters'

/** A failed catalog read must never masquerade as an empty wallet filter. */
export function useWalletFilterOptions() {
  const [wallets, setWallets] = useState<WalletCatalogItem[]>([])
  const [walletStatus, setWalletStatus] = useState<WalletFilterStatus>('loading')
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setWalletStatus('loading')
    void listWalletCatalog().then((result) => {
      if (cancelled) return
      setWallets(result.items)
      setWalletStatus('ready')
    }).catch(() => {
      if (cancelled) return
      setWalletStatus('error')
    })
    return () => { cancelled = true }
  }, [retryKey])

  return { wallets, walletStatus, retryWallets: () => setRetryKey((current) => current + 1) }
}

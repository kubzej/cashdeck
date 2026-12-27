import { getStoredSessionToken } from './session-token'

const CATALOG_TTL_MS = 60_000
const MAX_CACHED_CATALOGS = 32
type Catalog = 'wallets' | 'categories' | 'labels'
type Entry = { value: unknown; expiresAt: number }
const entries = new Map<string, Entry>()
// Tokens are compared with the current storage value, not used as cache keys.
let verifiedToken: string | null = null
let generation = 0

export function setCatalogSession(token: string | null) {
  verifiedToken = token
  generation += 1
  entries.clear()
}

export async function readCatalog<T>(catalog: Catalog, key: string, fetchCatalog: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const token = await getStoredSessionToken()
  // Cache is available only in the verified, currently signed-in session. An offline
  // request must still fail through the ordinary transport, not pretend to be live.
  if (!token || token !== verifiedToken || globalThis.navigator?.onLine === false || signal?.aborted) return fetchCatalog()
  const cacheKey = `${catalog}:${key}`
  const existing = entries.get(cacheKey)
  // Remove/insert on access to bound memory using least-recently-used order.
  if (existing && existing.expiresAt > Date.now()) {
    entries.delete(cacheKey)
    entries.set(cacheKey, existing)
    return existing.value as T
  }
  entries.delete(cacheKey)
  const currentGeneration = generation
  const result = await fetchCatalog()
  const currentToken = await getStoredSessionToken()
  if (generation === currentGeneration && token === verifiedToken && token === currentToken && !signal?.aborted) {
    while (entries.size >= MAX_CACHED_CATALOGS) entries.delete(entries.keys().next().value!)
    entries.set(cacheKey, { value: result, expiresAt: Date.now() + CATALOG_TTL_MS })
  }
  return result
}

/** Clear affected metadata before AND after writes, including unknown outcomes such as timeouts. */
export function invalidateCatalogsForWrite(path: string) {
  const resource = path.split('/')[1]?.split('?')[0]
  const catalogs: Catalog[] = resource === 'wallets' ? ['wallets']
    : resource === 'categories' ? ['categories']
      : resource === 'labels' || resource === 'transactions' || resource === 'transfers' || resource === 'recurring' || resource === 'recurring-rules' ? ['labels']
        : []
  if (!catalogs.length) return
  generation += 1
  for (const key of entries.keys()) if (catalogs.some((catalog) => key.startsWith(`${catalog}:`))) entries.delete(key)
}

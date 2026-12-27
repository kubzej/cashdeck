import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let token: string | null
beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', 'http://api.test/api')
  token = 'token-a'
  vi.stubGlobal('localStorage', { getItem: () => token })
  vi.stubGlobal('navigator', { onLine: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

test('only reuses metadata for a verified current session, not a restored unverified token', async () => {
  const { readCatalog, setCatalogSession } = await import('./catalog-cache')
  const load = vi.fn(async () => ['metadata'])
  await readCatalog('wallets', 'visible', load)
  await readCatalog('wallets', 'visible', load)
  expect(load).toHaveBeenCalledTimes(2)
  setCatalogSession(token)
  await readCatalog('wallets', 'visible', load)
  await readCatalog('wallets', 'visible', load)
  expect(load).toHaveBeenCalledTimes(3)
  token = 'token-b'
  await readCatalog('wallets', 'visible', load)
  expect(load).toHaveBeenCalledTimes(4)
  setCatalogSession(token)
  await readCatalog('wallets', 'visible', load)
  expect(load).toHaveBeenCalledTimes(5)
})

test('cache expires, is not served offline, and is cleared by logout', async () => {
  vi.useFakeTimers()
  const { readCatalog, setCatalogSession } = await import('./catalog-cache')
  const load = vi.fn(async () => ['metadata'])
  setCatalogSession(token)
  await readCatalog('categories', 'all', load)
  await readCatalog('categories', 'all', load)
  expect(load).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60_001)
  await readCatalog('categories', 'all', load)
  vi.stubGlobal('navigator', { onLine: false })
  await readCatalog('categories', 'all', load)
  expect(load).toHaveBeenCalledTimes(3)
  vi.stubGlobal('navigator', { onLine: true })
  setCatalogSession(null)
  await readCatalog('categories', 'all', load)
  expect(load).toHaveBeenCalledTimes(4)
})

test('mutation invalidates affected catalog even when the outcome is uncertain; balances always fetch', async () => {
  const { setCatalogSession } = await import('./catalog-cache')
  const { listWalletCatalog, listWallets } = await import('../features/wallets/api')
  const { listCategories } = await import('../features/categories/api')
  const { apiRequest } = await import('./api-client')
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') throw new TypeError('unknown write outcome')
    return new Response(JSON.stringify({ items: [] }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetcher)
  setCatalogSession(token)
  await listWalletCatalog()
  await listWalletCatalog()
  await listCategories()
  await listCategories()
  await listWallets()
  await listWallets()
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    'http://api.test/api/wallets/catalog',
    'http://api.test/api/categories',
    'http://api.test/api/wallets',
    'http://api.test/api/wallets',
  ])
  await expect(apiRequest('/wallets', { method: 'POST', body: '{}' })).rejects.toMatchObject({ status: 0 })
  await listWalletCatalog()
  await listCategories()
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/wallets/catalog'))).toHaveLength(2)
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/categories'))).toHaveLength(1)
})

test('a late read started before invalidation cannot repopulate stale catalog data', async () => {
  const { readCatalog, setCatalogSession, invalidateCatalogsForWrite } = await import('./catalog-cache')
  setCatalogSession(token)
  let resolve!: (record: string) => void
  const load = vi.fn(() => new Promise<string>((done) => { resolve = done }))
  const stale = readCatalog('wallets', 'visible', load)
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1))
  invalidateCatalogsForWrite('/wallets/order')
  resolve('old')
  await stale
  const fetchFresh = vi.fn(async () => 'new')
  expect(await readCatalog('wallets', 'visible', fetchFresh)).toBe('new')
  expect(fetchFresh).toHaveBeenCalledTimes(1)
})

import Fastify from 'fastify'
import type { Pool } from 'pg'
import { expect, test, vi } from 'vitest'
import { createWalletCatalogRoutes } from './routes.js'

test('wallet catalog returns only visible wallet metadata for the verified user; no balance computation', async () => {
  const query = vi.fn().mockResolvedValue({ rows: [{
    id: 'wallet-id', name: 'Běžný účet', color_key: 'green', wallet_type: 'checking',
    opening_balance_date: '2025-01-01', is_hidden: false,
  }] })
  const app = Fastify()
  await app.register(createWalletCatalogRoutes({ query } as unknown as Pool, async (request, reply) => {
    if (request.headers.authorization !== 'Bearer token') return reply.code(401).send({ error: 'Unauthorized' })
    request.authUser = { id: 'user-id' }
  }))
  const response = await app.inject({ method: 'GET', url: '/api/wallets/catalog', headers: { authorization: 'Bearer token' } })
  expect(response.json()).toEqual({ items: [{ id: 'wallet-id', name: 'Běžný účet', colorKey: 'green', walletType: 'checking', openingBalanceDate: '2025-01-01', isHidden: false }] })
  expect(query).toHaveBeenCalledWith(expect.stringContaining('where user_id = $1 and not is_hidden'), ['user-id'])
  expect(query.mock.calls[0][0]).not.toMatch(/balance_czk|financial_events/)
  expect((await app.inject({ method: 'GET', url: '/api/wallets/catalog' })).statusCode).toBe(401)
  expect(query).toHaveBeenCalledTimes(1)
  await app.close()
})

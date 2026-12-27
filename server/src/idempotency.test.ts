import { createHash } from 'node:crypto'
import type { Pool } from 'pg'
import { expect, test, vi } from 'vitest'
import { createdReceipt, deleteFinancialResource, parseIdempotencyKey, requiredReceiptId, withIdempotentCreation } from './idempotency.js'

const key = 'c00f7a6a-d0c1-4f08-9bd4-643415bef123'
const user = 'user-1'
const operation = 'transaction'
const payload = { amountCzk: 250 }
const response = { id: 'transaction-1', amountCzk: 250 }
const describe = (result: typeof response) => createdReceipt(result.id)
const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex')

function fakePool(query: ReturnType<typeof vi.fn>) {
  return { connect: vi.fn().mockResolvedValue({ query, release: vi.fn() }) } as unknown as Pool
}

test('financial create persists only its resource ID alongside the unique user-scoped receipt before commit', async () => {
  const query = vi.fn()
    .mockResolvedValueOnce(undefined) // begin
    .mockResolvedValueOnce({ rows: [{ key }] }) // claim
    .mockResolvedValueOnce(undefined) // save result
    .mockResolvedValueOnce(undefined) // commit
  const create = vi.fn().mockResolvedValue(response)
  const result = await withIdempotentCreation(fakePool(query), user, operation, key, payload, create, describe, vi.fn())

  expect(result).toEqual(response)
  expect(query.mock.calls[0]).toEqual(['begin'])
  expect(query.mock.calls[1][0]).toContain('on conflict (user_id, operation, key) do nothing')
  expect(query.mock.calls[1][1]).toEqual([user, operation, key, hash])
  expect(query.mock.calls[2][0]).toContain('where user_id = $1 and operation = $2 and key = $3::uuid')
  expect(query.mock.calls[2][1]).toEqual([user, operation, key, response.id, 'created'])
  expect(query.mock.calls[3]).toEqual(['commit'])
  expect(create).toHaveBeenCalledTimes(1)
  expect(create.mock.invocationCallOrder[0]).toBeGreaterThan(query.mock.invocationCallOrder[1])
  expect(create.mock.invocationCallOrder[0]).toBeLessThan(query.mock.invocationCallOrder[2])
})

test('retry after a lost committed response returns the original result without another financial insert', async () => {
  const query = vi.fn()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ rows: [] }) // claim conflict
    .mockResolvedValueOnce({ rows: [{ request_hash: hash, resource_id: response.id, outcome: 'created' }] })
    .mockResolvedValueOnce(undefined)
  const create = vi.fn()
  const replay = vi.fn().mockResolvedValue(response)
  const result = await withIdempotentCreation(fakePool(query), user, operation, key, payload, create, describe, replay)
  expect(result).toEqual(response)
  expect(create).not.toHaveBeenCalled()
  expect(replay).toHaveBeenCalledWith(expect.anything(), createdReceipt(response.id))
  expect(requiredReceiptId(createdReceipt(response.id))).toBe(response.id)
  expect(query.mock.calls[2][1]).toEqual([user, operation, key])
  expect(query.mock.calls[3]).toEqual(['commit'])
})

test('reusing a key for a different payload yields a conflict and never modifies financial data', async () => {
  const query = vi.fn()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ request_hash: hash, resource_id: response.id, outcome: 'created' }] })
    .mockResolvedValueOnce(undefined)
  const create = vi.fn()
  await expect(withIdempotentCreation(fakePool(query), user, operation, key, { amountCzk: 999 }, create, describe, vi.fn())).rejects.toMatchObject({ statusCode: 409 })
  expect(create).not.toHaveBeenCalled()
  expect(query.mock.calls[3]).toEqual(['rollback'])
})

test('failed creation rolls the receipt back with the financial mutation so the same key can retry', async () => {
  const query = vi.fn()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ rows: [{ key }] })
    .mockResolvedValueOnce(undefined)
  const error = new Error('transaction failed')
  await expect(withIdempotentCreation(fakePool(query), user, operation, key, payload, vi.fn().mockRejectedValue(error), describe, vi.fn())).rejects.toBe(error)
  expect(query.mock.calls[2]).toEqual(['rollback'])
})

test('legacy create without a key uses the original transaction and no receipt queries', async () => {
  const query = vi.fn().mockResolvedValue(undefined)
  const result = await withIdempotentCreation(fakePool(query), user, operation, undefined, payload, vi.fn().mockResolvedValue(response), describe, vi.fn())
  expect(result).toEqual(response)
  expect(query.mock.calls).toEqual([['begin'], ['commit']])
})

test('optional idempotency header is a valid UUID and malformed or repeated headers are rejected', () => {
  expect(parseIdempotencyKey(undefined)).toBeUndefined()
  expect(parseIdempotencyKey(key.toUpperCase())).toBe(key)
  expect(() => parseIdempotencyKey('bogus')).toThrow()
  expect(() => parseIdempotencyKey([key, key])).toThrow()
})

test('a late retry after explicit deletion returns conflict without re-creating or reading financial data', async () => {
  const query = vi.fn()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ request_hash: hash, resource_id: null, outcome: 'deleted' }] })
    .mockResolvedValueOnce(undefined)
  const create = vi.fn()
  const replay = vi.fn()
  await expect(withIdempotentCreation(fakePool(query), user, operation, key, payload, create, describe, replay)).rejects.toMatchObject({ statusCode: 409 })
  expect(create).not.toHaveBeenCalled()
  expect(replay).not.toHaveBeenCalled()
  expect(query.mock.calls[3]).toEqual(['rollback'])
})

test('explicit deletion and receipt tombstone share one scoped SQL statement with no stored snapshot', async () => {
  const query = vi.fn().mockResolvedValue({ rows: [{ id: response.id }] })
  expect(await deleteFinancialResource({ query } as unknown as Pool, user, operation, response.id)).toBe(true)
  expect(query).toHaveBeenCalledTimes(1)
  expect(query.mock.calls[0][0]).toContain("delete from transactions where user_id = $1 and id = $2 returning id")
  expect(query.mock.calls[0][0]).toContain("update financial_write_receipts set resource_id = null, outcome = 'deleted'")
  expect(query.mock.calls[0][0]).toContain("where user_id = $1 and operation = $3 and resource_id in (select id from removed)")
  expect(query.mock.calls[0][1]).toEqual([user, response.id, operation])
})

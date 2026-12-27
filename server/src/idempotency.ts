import { createHash } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { withTransaction } from './database.js'
import { DomainError, parseUuid } from './management/domain.js'

const operationTables = {
  transaction: 'transactions',
  transfer: 'transfers',
  wallet: 'wallets',
  'recurring-rule': 'recurring_rules',
  'irregular-expense': 'independence_irregular_expenses',
  'balance-adjustment': 'balance_adjustments',
} as const
type FinancialOperation = keyof typeof operationTables
type Receipt = { resourceId: string; outcome: 'created' } | { resourceId: null; outcome: 'no_change' | 'missing' }

export function parseIdempotencyKey(value: unknown): string | undefined {
  return value === undefined ? undefined : parseUuid(value, 'Klíč požadavku').toLowerCase()
}

export function createdReceipt(resourceId: string): Receipt {
  return { resourceId, outcome: 'created' }
}

export function requiredReceiptId(receipt: Receipt) {
  if (receipt.outcome !== 'created') throw new Error('Záznam požadavku neobsahuje vytvořené ID.')
  return receipt.resourceId
}

/**
 * Serialize financial POST retries across processes, even after a lost response. The receipt
 * and the financial write commit or roll back together. The unique constraint makes a
 * concurrent INSERT wait for the first transaction; the following SELECT sees its committed
 * receipt under PostgreSQL's default READ COMMITTED isolation. Retain the resource ID rather
 * than the financial payload or response, so receipt metadata cannot preserve deleted notes,
 * amounts or labels. Replay reads the same resource in its current state.
 */
export async function withIdempotentCreation<T>(
  pool: Pool,
  userId: string,
  operation: FinancialOperation,
  key: string | undefined,
  payload: unknown,
  create: (client: PoolClient) => Promise<T>,
  describe: (result: T) => Receipt,
  replay: (client: PoolClient, receipt: Receipt) => Promise<T>,
): Promise<T> {
  if (!key) return withTransaction(pool, create)
  const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  return withTransaction(pool, async (client) => {
    const values = [userId, operation, key, hash]
    const claimed = await client.query<{ key: string }>(
      `insert into financial_write_receipts (user_id, operation, key, request_hash)
       values ($1, $2, $3::uuid, $4)
       on conflict (user_id, operation, key) do nothing returning key`,
      values,
    )
    if (!claimed.rows[0]) {
      const existing = await client.query<{ request_hash: string; resource_id: string | null; outcome: 'created' | 'no_change' | 'missing' | 'deleted' | 'pending' }>(
        `select request_hash, resource_id, outcome from financial_write_receipts
         where user_id = $1 and operation = $2 and key = $3::uuid`,
        values.slice(0, 3),
      )
      const receipt = existing.rows[0]
      if (!receipt || receipt.outcome === 'pending') throw new Error('Záznam požadavku nebyl nalezen.')
      if (receipt.request_hash !== hash) throw new DomainError(409, 'Tento klíč požadavku už byl použit pro jiné údaje.')
      if (receipt.outcome === 'deleted') throw new DomainError(409, 'Původní záznam byl už smazán. Nový záznam nebyl vytvořen.')
      if (receipt.outcome === 'created') {
        if (!receipt.resource_id) throw new Error('Záznam požadavku neobsahuje vytvořené ID.')
        return replay(client, createdReceipt(receipt.resource_id))
      }
      return replay(client, { resourceId: null, outcome: receipt.outcome })
    }
    const result = await create(client)
    const receipt = describe(result)
    await client.query(
      `update financial_write_receipts set resource_id = $4::uuid, outcome = $5
       where user_id = $1 and operation = $2 and key = $3::uuid`,
      [userId, operation, key, receipt.resourceId, receipt.outcome],
    )
    return result
  })
}

/** Delete and anonymize its receipt in one atomic SQL statement. A late retry cannot recreate it. */
export async function deleteFinancialResource(pool: Pool, userId: string, operation: FinancialOperation, resourceId: string) {
  const result = await pool.query<{ id: string }>(
    `with removed as (
       delete from ${operationTables[operation]} where user_id = $1 and id = $2 returning id
     ), tombstone as (
       update financial_write_receipts set resource_id = null, outcome = 'deleted'
       where user_id = $1 and operation = $3 and resource_id in (select id from removed)
     )
     select id from removed`,
    [userId, resourceId, operation],
  )
  return Boolean(result.rows[0])
}

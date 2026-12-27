import type { Pool } from 'pg'
import { afterEach, expect, test, vi } from 'vitest'
import { createPlannedRepository } from './repository.js'

afterEach(() => vi.useRealTimers())

test('planned summary aggregates manual rows instead of selecting item detail, reusing exact filters and wallet impact', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-20T12:00:00Z'))
  const query = vi.fn().mockImplementation(async (sql: string) => {
    if (sql.includes('from recurring_rules r')) return { rows: [] }
    if (sql.includes('from transactions t')) return { rows: [{ count: '2', total_czk: '-3500' }] }
    return { rows: [{ count: '1', total_czk: '-150' }] }
  })
  const repository = createPlannedRepository({ query } as unknown as Pool)
  expect(await repository.getSummary('user', { walletIds: ['wallet'], labelId: 'label', dateFrom: '2026-08-01', dateTo: '2026-08-31' })).toEqual({ count: 3, totalCzk: -3650 })
  expect(query).toHaveBeenCalledTimes(3)
  const manual = query.mock.calls.filter(([sql]) => !sql.includes('from recurring_rules r'))
  expect(manual).toHaveLength(2)
  for (const [sql, values] of manual) {
    expect(sql).toContain('count(*)::text')
    expect(sql).not.toContain('json_agg')
    expect(sql).toContain('selected_label.label_id')
    expect(values).toEqual(['user', '2026-08-21', '2026-08-31', ['wallet'], 'label'])
  }
  expect(manual[1][0]).toContain('case when tr.source_wallet_id = any($4::uuid[]) then -tr.amount_czk')
})

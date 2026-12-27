import type { Pool } from 'pg'
import { afterEach, expect, test, vi } from 'vitest'
import { createOverviewRepository, type OverviewSummaryInput } from './repository.js'

const input: OverviewSummaryInput = { type: 'category', id: 'cat', walletIds: ['wallet'], period: 'month', dateFrom: '2026-08-01', dateTo: '2026-08-31', search: '%' }

afterEach(() => vi.useRealTimers())

test('bounded summary scopes exactly to the selection, runs three small queries with no history/wealth scan', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-20T12:00:00Z'))
  const query = vi.fn().mockImplementation(async (sql: string) => {
    if (sql.includes('previous_window')) return { rows: [{ amount_czk: '-100' }] }
    if (sql.includes('bucket_amounts')) return { rows: [{ bucket_date: '2026-08-01', amount_czk: '-30' }] }
    return { rows: [{ amount_czk: '-30', transaction_count: '3', transfer_count: '0', icon_key: 'house', color_key: 'green' }] }
  })
  const repository = createOverviewRepository({ query } as unknown as Pool)
  const result = await repository.getSummary('user', input)
  expect(result).toEqual({ range: { dateFrom: '2026-08-01', dateTo: '2026-08-20', granularity: 'day' }, amountCzk: -30, transactionCount: 3, transferCount: 0, category: { iconKey: 'house', colorKey: 'green' }, trend: { previous: { amountCzk: -100, dateFrom: '2026-07-01', dateTo: '2026-07-31' }, series: [{ date: '2026-08-01', amountCzk: -30 }] } })
  expect(query).toHaveBeenCalledTimes(3)
  for (const [sql, values] of query.mock.calls) {
    expect(sql).toContain('t.user_id = $1')
    expect(sql).toContain('t.category_id = $5::uuid')
    expect(sql).not.toContain('financial_events')
    const dates = sql.includes('previous_window') ? ['2026-07-01', '2026-07-31'] : ['2026-08-01', '2026-08-20']
    expect(values).toEqual(['user', ['wallet'], ...dates, 'cat', '\\%'])
  }
})

test('future summary is empty without reading the current day or previous trend', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-20T12:00:00Z'))
  const query = vi.fn()
  const repository = createOverviewRepository({ query } as unknown as Pool)
  expect(await repository.getSummary('user', { ...input, dateFrom: '2026-09-01', dateTo: '2026-09-30' })).toMatchObject({ range: { dateFrom: '2026-09-01', dateTo: '2026-09-30', isFuture: true }, amountCzk: 0, transactionCount: 0, transferCount: 0, trend: null })
  expect(query).not.toHaveBeenCalled()
})

test('label headline counts matching transfers without adding them to income/expense amount; failed trend does not hide headline', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-20T12:00:00Z'))
  const query = vi.fn().mockImplementation(async (sql: string) => {
    if (sql.includes('previous_window')) throw new Error('test chart error')
    if (sql.includes('bucket_amounts')) return { rows: [] }
    expect(sql).toContain('from transfer_labels tl')
    expect(sql).toContain('from transfers tr')
    expect(sql).toContain('sum(case search_category.direction')
    return { rows: [{ amount_czk: '-30', transaction_count: '3', transfer_count: '2', icon_key: null, color_key: null }] }
  })
  const repository = createOverviewRepository({ query } as unknown as Pool)
  expect(await repository.getSummary('user', { ...input, type: 'label' })).toMatchObject({ amountCzk: -30, transactionCount: 3, transferCount: 2, category: null, trend: null })
})


test('current December compares against the whole calendar November, not just November 4–30', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-27T12:00:00Z'))
  const query = vi.fn().mockImplementation(async (sql: string, values: unknown[]) => {
    if (sql.includes('previous_window')) {
      expect(sql).toContain('select $3::date as previous_from, $4::date as previous_to')
      expect(values.slice(2, 4)).toEqual(['2026-11-01', '2026-11-30'])
      return { rows: [{ amount_czk: '20953' }] }
    }
    if (sql.includes('bucket_amounts')) return { rows: [] }
    return { rows: [{ amount_czk: '30815', transaction_count: '64', transfer_count: '0', icon_key: null, color_key: null }] }
  })
  const repository = createOverviewRepository({ query } as unknown as Pool)
  const result = await repository.getSummary('user', { ...input, type: 'total', id: null, search: null, dateFrom: '2026-12-01', dateTo: '2026-12-31' })
  expect(result.range.dateTo).toBe('2026-12-27')
  expect(result.trend?.previous).toEqual({ amountCzk: 20_953, dateFrom: '2026-11-01', dateTo: '2026-11-30' })
  expect(result.amountCzk - (result.trend?.previous.amountCzk ?? 0)).toBe(9_862)
})

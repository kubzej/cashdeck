import { expect, test } from 'vitest'
import { getPlannedRange, parsePlannedListQuery, projectRecurringRules, summarizePlanned, summarizeRecurringRules, type RecurringProjectionRule } from './domain.js'

const rule: RecurringProjectionRule = {
  id: 'rule-1', name: 'Nájem', kind: 'transaction', amountCzk: 23_000,
  walletId: 'wallet-1', walletName: 'Běžný účet', categoryId: 'category-1', categoryName: 'Bydlení',
  categoryIconKey: 'house', categoryColorKey: 'orange', categoryDirection: 'expense',
  sourceWalletId: null, sourceWalletName: null, destinationWalletId: null, destinationWalletName: null,
  note: 'Nájemné', labels: [{ id: 'label-1', name: 'byt' }], frequency: 'monthly', customIntervalDays: null,
  scheduleAnchorDate: '2026-01-31', nextOccurrenceDate: '2026-08-31', endsOn: null,
}

test('keeps planned data strictly in the future', () => {
  expect(getPlannedRange({ dateFrom: '2026-08-01', dateTo: '2026-08-31' }, '2026-08-20')).toEqual({ dateFrom: '2026-08-21', dateTo: '2026-08-31' })
  expect(getPlannedRange({ dateFrom: '2026-08-01', dateTo: '2026-08-20' }, '2026-08-20')).toEqual({ dateFrom: '2026-08-21', dateTo: '2026-08-20' })
})

test('projects anchored monthly occurrences only within the selected future range', () => {
  const items = projectRecurringRules([rule], { walletIds: null, dateFrom: '2026-08-01', dateTo: '2026-11-30' }, '2026-08-20')
  expect(items.map((item) => item.kind === 'transaction' ? item.transactionDate : item.transferDate)).toEqual(['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30'])
  expect(items.every((item) => item.origin === 'recurring')).toBe(true)
})

test('does not project occurrences after the configured end date', () => {
  const items = projectRecurringRules([{ ...rule, endsOn: '2026-09-30' }], { walletIds: null, dateFrom: '2026-08-01', dateTo: '2026-12-31' }, '2026-08-20')
  expect(items).toHaveLength(2)
})

test('uses the selected wallet impact for recurring transfers and summarizes entries', () => {
  const transferRule: RecurringProjectionRule = {
    ...rule,
    id: 'rule-2', name: 'Spoření', kind: 'transfer', walletId: null, walletName: null,
    categoryId: null, categoryName: null, categoryIconKey: null, categoryColorKey: null, categoryDirection: null,
    sourceWalletId: 'wallet-1', sourceWalletName: 'Běžný účet', destinationWalletId: 'wallet-2', destinationWalletName: 'Spoření',
    amountCzk: 5_000, nextOccurrenceDate: '2026-08-25', scheduleAnchorDate: '2026-08-25', frequency: 'monthly', note: null, labels: [],
  }
  const allWallets = projectRecurringRules([transferRule], { walletIds: null, dateFrom: '2026-08-01', dateTo: '2026-08-31' }, '2026-08-20')
  const oneWallet = projectRecurringRules([transferRule], { walletIds: ['wallet-1'], dateFrom: '2026-08-01', dateTo: '2026-08-31' }, '2026-08-20')

  expect(allWallets[0]).toMatchObject({ kind: 'transfer', impactCzk: 0 })
  expect(oneWallet[0]).toMatchObject({ kind: 'transfer', impactCzk: -5_000 })
  expect(summarizePlanned([...oneWallet, ...projectRecurringRules([rule], { walletIds: null, dateFrom: '2026-08-01', dateTo: '2026-08-31' }, '2026-08-20')])).toEqual({ count: 2, totalCzk: -28_000 })
})

test('keeps exact category and label drill-down filters consistent for recurring projections', () => {
  const secondRule: RecurringProjectionRule = {
    ...rule,
    id: 'rule-3',
    categoryId: 'category-2',
    categoryName: 'Předplatné',
    labels: [{ id: 'label-2', name: 'streaming' }],
  }

  expect(projectRecurringRules([rule, secondRule], { walletIds: null, dateFrom: '2026-08-01', dateTo: '2026-08-31', categoryId: 'category-1' }, '2026-08-20')).toHaveLength(1)
  expect(projectRecurringRules([rule, secondRule], { walletIds: null, dateFrom: '2026-08-01', dateTo: '2026-08-31', labelId: 'label-2' }, '2026-08-20')).toMatchObject([{ recurringRuleId: 'rule-3' }])
  expect(projectRecurringRules([rule, secondRule], { walletIds: null, dateFrom: '2026-08-01', dateTo: '2026-08-31', categoryId: 'category-1', labelId: 'label-2' }, '2026-08-20')).toEqual([])
})

test('limits the projected range to two years ahead, ignoring any past part of the range', () => {
  const today = '2026-10-27'
  expect(parsePlannedListQuery({ dateFrom: '2026-10-28', dateTo: '2028-10-28' }, today).dateTo).toBe('2028-10-28')
  expect(parsePlannedListQuery({ dateFrom: '2020-01-01', dateTo: '2028-10-28' }, today).dateTo).toBe('2028-10-28')
  expect(() => parsePlannedListQuery({ dateFrom: '2026-10-28', dateTo: '2028-10-30' }, today)).toThrow('Naplánované lze zobrazit nejvýš na dva roky dopředu.')
  expect(() => parsePlannedListQuery({ dateFrom: '2026-10-28', dateTo: '9999-12-31' }, today)).toThrow('Naplánované lze zobrazit nejvýš na dva roky dopředu.')
})

test('computes a lightweight recurring summary matching the detailed projection', () => {
  const transferRule: RecurringProjectionRule = {
    ...rule, id: 'rule-2', kind: 'transfer', walletId: null, walletName: null,
    categoryId: null, categoryName: null, categoryDirection: null, categoryColorKey: null, categoryIconKey: null,
    sourceWalletId: 'wallet-1', sourceWalletName: 'Běžný účet', destinationWalletId: 'wallet-2', destinationWalletName: 'Spoření',
    frequency: 'daily', amountCzk: 150, nextOccurrenceDate: '2026-08-21', endsOn: '2026-08-23',
  }
  for (const walletIds of [null, ['wallet-1'], ['wallet-1', 'wallet-2']]) {
    const input = { walletIds, dateFrom: '2026-08-01', dateTo: '2026-09-30' }
    expect(summarizeRecurringRules([rule, transferRule], input, '2026-08-20'))
      .toEqual(summarizePlanned(projectRecurringRules([rule, transferRule], input, '2026-08-20')))
  }
})

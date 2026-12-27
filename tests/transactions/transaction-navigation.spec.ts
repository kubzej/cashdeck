import { expect, test, type Page } from '@playwright/test'
import { mockAuthAndApi, signIn } from '../support/auth'
import { mockCategoriesApi } from '../support/categories'
import { mockFeedApi, feedItems } from '../support/feed'
import { mockLabelsApi } from '../support/labels'
import { mockPlannedApi } from '../support/planned'
import { mockTransactionsApi } from '../support/transactions'
import { mockWalletsApi } from '../support/wallets'
import type { Transaction } from '../../src/features/transactions/api'

const wallets = [
  { id: 'wallet-1', name: 'Běžný účet', colorKey: 'teal', openingBalanceCzk: 0, openingBalanceDate: '2026-01-01', sortOrder: 0, isHidden: false, openingBalanceLocked: false },
  { id: 'wallet-2', name: 'Spořicí účet', colorKey: 'blue', openingBalanceCzk: 0, openingBalanceDate: '2026-01-01', sortOrder: 1, isHidden: false, openingBalanceLocked: false },
]
const category = { id: 'category-1', name: 'Jídlo', direction: 'expense' as const, iconKey: 'utensils' as const, colorKey: 'orange' as const, sortOrder: 0 }

async function setup(page: Page, initial: Transaction[] = []) {
  await mockAuthAndApi(page)
  await mockWalletsApi(page, wallets)
  await mockCategoriesApi(page, [category])
  const labelsApi = await mockLabelsApi(page, [])
  const transactionsApi = await mockTransactionsApi(page, initial)
  const feedApi = await mockFeedApi(page, () => feedItems(transactionsApi.transactions()))
  await mockPlannedApi(page, [])
  await page.goto('/')
  await signIn(page)
  return { transactionsApi, feedApi, labelsApi }
}

async function openNew(page: Page, kind: 'Transakce' | 'Převod' = 'Transakce') {
  await page.getByRole('button', { name: 'Přidat záznam' }).click()
  await page.getByRole('dialog').getByRole('button', { name: kind, exact: true }).click()
}

async function filterWallet(page: Page, name: string) {
  await page.getByRole('button', { name: 'Nastavit filtr peněženek' }).click()
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Použít filtr' }).click()
}

test('new transaction and transfer inherit one filtered wallet, not the first wallet', async ({ page }) => {
  await setup(page)
  await filterWallet(page, 'Spořicí účet')
  await expect(page.getByRole('button', { name: 'Nastavit filtr peněženek' })).toContainText('Spořicí účet')
  await openNew(page)
  await expect(page.getByRole('button', { name: 'Spořicí účet', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Zpět na transakce' }).click()
  await openNew(page, 'Převod')
  await expect(page.locator('.transfer-wallet-pickers').getByRole('button', { name: 'Spořicí účet', exact: true })).toBeVisible()
  await expect(page.locator('.transfer-wallet-pickers').getByRole('button', { name: 'Běžný účet', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Zpět na transakce' }).click()
  await filterWallet(page, 'Běžný účet')
  await openNew(page)
  await expect(page.getByRole('button', { name: 'Vyber peněženku', exact: true })).toBeVisible()
})

test('returning from a detail retains loaded pages and scroll position; only save refreshes those pages', async ({ page }) => {
  const entries = Array.from({ length: 60 }, (_, index): Transaction => ({ id: `tx-${index}`, walletId: 'wallet-1', walletName: 'Běžný účet', categoryId: 'category-1', categoryName: 'Jídlo', categoryIconKey: 'utensils', categoryColorKey: 'orange', direction: 'expense', amountCzk: index + 10, transactionDate: '2026-08-20', note: `Položka ${index}`, labels: [] }))
  const { feedApi } = await setup(page, entries)
  await page.getByRole('button', { name: 'Načíst další' }).click()
  const entry = page.getByRole('listitem').filter({ hasText: 'Položka 55' })
  await expect(entry).toBeVisible()
  await entry.scrollIntoViewIfNeeded()
  const listY = await page.evaluate(() => window.scrollY)
  const requestsBefore = feedApi.requests().length
  await entry.click()
  await expect(page.getByRole('heading', { name: 'Upravit transakci' })).toBeVisible()
  await page.getByRole('button', { name: 'Zpět na transakce' }).click()
  await expect(entry).toBeInViewport()
  await expect.poll(() => page.evaluate((expected) => Math.abs(window.scrollY - expected), listY)).toBeLessThan(5)
  expect(feedApi.requests().length).toBe(requestsBefore)
  // Rows retain list semantics while the native button offers keyboard activation.
  await entry.getByRole('button').press('Enter')
  await page.getByRole('textbox', { name: 'Částka', exact: true }).fill('777')
  await page.getByRole('button', { name: 'Uložit změny' }).click()
  await expect(entry).toContainText('777 Kč')
  await expect.poll(() => feedApi.requests().length - requestsBefore).toBe(2)
  await expect(entry).toBeInViewport()
})

test('discarding a changed draft is explicit and saving cannot be interrupted by Back', async ({ page }) => {
  const { transactionsApi } = await setup(page)
  await openNew(page)
  const amount = page.getByRole('textbox', { name: 'Částka', exact: true })
  await amount.fill('1200')
  await page.getByRole('button', { name: 'Zpět na transakce' }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.getByRole('button', { name: 'Pokračovat v úpravách' }).click()
  await expect(amount).toHaveValue('1200')
  await page.getByRole('button', { name: 'Zpět na transakce' }).click()
  await page.getByRole('button', { name: 'Zahodit změny', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Transakce', exact: true })).toBeVisible()
  expect(transactionsApi.transactions()).toEqual([])

  await openNew(page)
  await expect(amount).toHaveValue('')
  await amount.fill('1200')
  await page.getByRole('button', { name: 'Vyber kategorii' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Jídlo', exact: true }).click()
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  await page.route('http://api.test/api/transactions', async (route) => { await pending; await route.fallback() })
  await page.getByRole('button', { name: 'Uložit transakci' }).click()
  await expect(page.getByRole('button', { name: 'Zpět na transakce' })).toBeDisabled()
  await expect(amount).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Uložit transakci' })).toBeDisabled()
  release()
  await expect(page.getByRole('heading', { name: 'Transakce', exact: true })).toBeVisible()
  expect(transactionsApi.transactions()).toHaveLength(1)
})

test('floating add stays reachable and the bottommost row clears it on a narrow device', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 667 })
  await setup(page, Array.from({ length: 10 }, (_, index): Transaction => ({ id: `tx-${index}`, walletId: 'wallet-1', walletName: 'Velmi dlouhé jméno peněženky', categoryId: 'category-1', categoryName: 'Velmi dlouhá kategorie', categoryIconKey: 'utensils', categoryColorKey: 'orange', direction: 'income', amountCzk: 10_000_000_000, transactionDate: '2026-08-20', note: null, labels: [] })))
  const amount = page.locator('.transaction-row__amount').last()
  await expect(amount).toContainText(/10\s000\s000\s000 Kč/)
  const add = page.getByRole('button', { name: 'Přidat záznam' })
  await expect(add).toHaveCSS('position', 'fixed')
  const beforeScroll = await add.boundingBox()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  const row = page.locator('.transaction-row').last()
  const box = await amount.boundingBox()
  const rowBox = await row.boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width)
  const addBox = await add.boundingBox()
  expect(addBox).toEqual(beforeScroll)
  expect(rowBox!.y + rowBox!.height).toBeLessThanOrEqual(addBox!.y)
  const navBox = await page.locator('.bottom-nav').boundingBox()
  expect(addBox!.y + addBox!.height).toBeLessThan(navBox!.y)
  await add.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const clippedNavLabels = await page.locator('.bottom-nav__item > span:last-child').evaluateAll((labels) => labels.filter((label) => label.scrollWidth > label.clientWidth).map((label) => label.textContent))
  expect(clippedNavLabels).toEqual([])
})

test('failed suggested labels do not block creating a transaction with required data', async ({ page }) => {
  const { labelsApi, transactionsApi } = await setup(page)
  labelsApi.failNext('GET')
  await openNew(page)
  await expect(page.getByText('Nabídku štítků se nepodařilo načíst')).toBeVisible()
  await page.getByRole('textbox', { name: 'Částka', exact: true }).fill('250')
  await page.getByRole('button', { name: 'Vyber kategorii' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Jídlo', exact: true }).click()
  await page.getByRole('button', { name: 'Uložit transakci' }).click()
  await expect.poll(() => transactionsApi.transactions().length).toBe(1)
})

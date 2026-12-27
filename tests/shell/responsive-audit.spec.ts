import { test, expect } from '@playwright/test'
import { mockAuthAndApi, signIn } from '../support/auth'
import { mockWalletsApi } from '../support/wallets'
import { mockFeedApi } from '../support/feed'
import { mockPlannedApi } from '../support/planned'

const wallet = { id: 'wallet-long', name: 'Spořicí účet na dlouhodobé úspory', colorKey: 'blue', openingBalanceCzk: 0, currentBalanceCzk: 123456789, openingBalanceDate: '2024-01-01', sortOrder: 0, isHidden: false, openingBalanceLocked: false }

test('mobile widths keep navigation labels and large financial values readable', async ({ page }) => {
  await mockAuthAndApi(page)
  await mockWalletsApi(page, [wallet])
  await mockPlannedApi(page, [])
  await mockFeedApi(page, [{ kind: 'transaction', id: 'long-transaction', walletId: wallet.id, walletName: wallet.name, categoryId: 'long-category', categoryName: 'Jídlo a potraviny na víkend', categoryIconKey: 'utensils', categoryColorKey: 'orange', direction: 'income', amountCzk: 123456789, transactionDate: '2026-08-20', note: 'Dlouhá poznámka k záznamu', labels: [{ id: 'label-1', name: 'domácnost' }, { id: 'label-2', name: 'potraviny' }, { id: 'label-3', name: 'supermarket' }] }])
  await page.goto('/')
  await signIn(page)
  const row = page.locator('.transaction-row').first()
  await expect(row).toBeVisible()
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 780 })
    const dimensions = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }))
    expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport)
    const rowBox = await row.boundingBox()
    const amountBox = await row.locator('.transaction-row__amount').boundingBox()
    if (!rowBox || !amountBox) throw new Error('Záznam a jeho částka musí být viditelné.')
    expect(amountBox.x).toBeGreaterThanOrEqual(rowBox.x)
    expect(amountBox.x + amountBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1)
    const clippedLabels = await page.locator('.bottom-nav__item > span:last-child').evaluateAll((labels) => labels.filter((label) => label.scrollWidth > label.clientWidth + 1).map((label) => label.textContent))
    expect(clippedLabels).toEqual([])
  }
})

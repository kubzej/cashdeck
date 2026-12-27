import { expect, test } from '@playwright/test'
import { mockAuthAndApi, signIn } from '../support/auth'
import { mockFeedApi } from '../support/feed'
import { mockPlannedApi } from '../support/planned'

test('initial nonempty planned summary is styled before its lazy detail screen is opened', async ({ page }) => {
  await mockAuthAndApi(page)
  const entry = { kind: 'transaction' as const, id: 'future-1', origin: 'manual' as const, recurringRuleId: null, recurringRuleName: null, walletId: 'wallet-1', walletName: 'Moneta', categoryId: 'category-1', categoryName: 'Zábava', categoryIconKey: 'clapperboard' as const, categoryColorKey: 'violet' as const, direction: 'expense' as const, amountCzk: 219, transactionDate: '2026-08-24', note: null, labels: [] }
  await mockPlannedApi(page, [entry])
  await mockFeedApi(page, [{ ...entry, id: 'today-1', amountCzk: 424, transactionDate: '2026-08-21' }])
  await page.goto('/')
  await signIn(page)
  const card = page.getByRole('button', { name: /Naplánované/ })
  await expect(card).toContainText('1 položka')
  await expect(card).toContainText('-219 Kč')
  // The card is in the eager feed; it must not rely on CSS loaded by clicking into the lazy screen.
  await expect(card).toHaveCSS('display', 'grid')
  await expect(card.locator('.planned-summary__content')).toHaveCSS('display', 'grid')
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 780 })
    const cardBox = await card.boundingBox()
    const rowBox = await page.locator('.transaction-row').first().boundingBox()
    const amountBox = await card.locator('.planned-summary__amount').boundingBox()
    const textBox = await card.locator('.planned-summary__content').boundingBox()
    if (!cardBox || !rowBox || !amountBox || !textBox) throw new Error('Card and its contents must be visible.')
    expect(Math.abs(cardBox.width - rowBox.width)).toBeLessThanOrEqual(1)
    expect(cardBox.height).toBeGreaterThanOrEqual(44)
    expect(textBox.x + textBox.width).toBeLessThanOrEqual(amountBox.x)
    expect(amountBox.x + amountBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width)
  }
})

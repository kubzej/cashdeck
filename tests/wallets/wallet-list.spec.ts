import { expect, test } from '@playwright/test'
import { mockAuthAndApi, signIn } from '../support/auth'
import { mockWalletsApi, type WalletFixture } from '../support/wallets'

test('shows the empty state after retrying a failed wallet load', async ({ page }) => {
  await mockAuthAndApi(page)
  const walletApi = await mockWalletsApi(page)
  await page.goto('/')
  await signIn(page)

  await expect.poll(() => walletApi.requestCount('GET')).toBe(1)
  walletApi.failNext('GET', { message: 'Dočasně nedostupné.' })
  await page.getByRole('button', { name: 'Peněženky', exact: true }).click()
  await expect(page.getByText('Peněženky se nepodařilo načíst', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Zkusit znovu' }).click()

  await expect(page.getByText('Zatím bez peněženek', { exact: true })).toBeVisible()
  await expect(page.locator('[data-slot="empty-state"]').getByRole('button', { name: 'Přidat peněženku' })).toBeVisible()
})

test('reorders wallets with the drag handle and saves the new order', async ({ page }) => {
  const wallets: WalletFixture[] = [
    wallet('wallet-1', 'AirBank', 0),
    wallet('wallet-2', 'Hotovost', 1),
  ]

  await mockAuthAndApi(page)
  const walletApi = await mockWalletsApi(page, wallets)
  await page.goto('/')
  await signIn(page)

  await page.getByRole('button', { name: 'Peněženky' }).click()
  await page.getByRole('button', { name: 'Upravit pořadí' }).click()
  const source = page.getByRole('button', { name: 'Změnit pořadí peněženky AirBank' })
  const target = page.getByRole('button', { name: 'Změnit pořadí peněženky Hotovost' })
  const sourceBox = await source.boundingBox()
  const targetBox = await target.boundingBox()
  if (!sourceBox || !targetBox) throw new Error('Drag handle peněženky není viditelný.')

  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2 + 12, { steps: 4 })
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 })
  await page.mouse.up()

  await expect(page.getByRole('listitem').first()).toContainText('Hotovost')
  await expect.poll(() => walletApi.wallets().map((wallet) => wallet.id)).toEqual(['wallet-2', 'wallet-1'])

  await page.reload()
  await page.getByRole('button', { name: 'Peněženky' }).click()
  await expect(page.getByRole('listitem').first()).toContainText('Hotovost')
  await expect(page.getByRole('listitem').nth(1)).toContainText('AirBank')
})

test('keeps the order and explains why when saving a new wallet order fails', async ({ page }) => {
  const wallets: WalletFixture[] = [
    wallet('wallet-1', 'AirBank', 0),
    wallet('wallet-2', 'Hotovost', 1),
  ]

  await mockAuthAndApi(page)
  const walletApi = await mockWalletsApi(page, wallets)
  await page.goto('/')
  await signIn(page)

  await page.getByRole('button', { name: 'Peněženky' }).click()
  await page.getByRole('button', { name: 'Upravit pořadí' }).click()
  const source = page.getByRole('button', { name: 'Změnit pořadí peněženky AirBank' })
  const target = page.getByRole('button', { name: 'Změnit pořadí peněženky Hotovost' })
  const sourceBox = await source.boundingBox()
  const targetBox = await target.boundingBox()
  if (!sourceBox || !targetBox) throw new Error('Drag handle peněženky není viditelný.')

  walletApi.failNext('PUT', { message: 'Dočasně nedostupné.' })
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2 + 12, { steps: 4 })
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 })
  await page.mouse.up()

  await expect(page.getByText('Pořadí se nepodařilo uložit', { exact: true })).toBeVisible()
  await expect(page.getByText('Dočasně nedostupné.', { exact: true })).toBeVisible()
  await expect(page.getByRole('listitem').first()).toContainText('AirBank')
  expect(walletApi.wallets().map((item) => item.id)).toEqual(['wallet-1', 'wallet-2'])
})

test('shows the current balance instead of the opening balance', async ({ page }) => {
  await mockAuthAndApi(page)
  await mockWalletsApi(page, [{
    ...wallet('wallet-1', 'Běžný účet', 0),
    openingBalanceCzk: 78000,
    currentBalanceCzk: 123456,
  }])
  await page.goto('/')
  await signIn(page)

  await page.getByRole('button', { name: 'Peněženky' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Běžný účet' })).toContainText(/123\s456\sKč/)
  await expect(page.getByRole('listitem').filter({ hasText: 'Běžný účet' })).not.toContainText(/78\s000\sKč/)
})

function wallet(id: string, name: string, sortOrder: number): WalletFixture {
  return {
    id,
    name,
    colorKey: 'teal',
    openingBalanceCzk: 5000,
    openingBalanceDate: '2024-05-10',
    sortOrder,
    isHidden: false,
    openingBalanceLocked: false,
  }
}

test('keeps wallet actions out of the balance row and supports keyboard reordering', async ({ page }) => {
  await mockAuthAndApi(page)
  const walletApi = await mockWalletsApi(page, [
    { ...wallet('wallet-1', 'Dlouhý název peněženky pro běžné platby', 0), currentBalanceCzk: -1234567 },
    wallet('wallet-2', 'Hotovost', 1),
  ])
  await page.setViewportSize({ width: 320, height: 667 })
  await page.goto('/')
  await signIn(page)
  await page.getByRole('button', { name: 'Peněženky', exact: true }).click()
  const first = page.getByRole('listitem').first()
  await expect(first).toContainText('-1 234 567 Kč')
  await expect(first.getByRole('button', { name: /Možnosti peněženky/ })).toBeVisible()
  await expect(first.getByRole('button', { name: /Změnit pořadí peněženky/ })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)

  await page.getByRole('button', { name: 'Upravit pořadí' }).click()
  const handle = first.getByRole('button', { name: /Změnit pořadí peněženky/ })
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(handle).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('status')).toContainText('Hotovost')
  await page.keyboard.press('Space')
  await expect.poll(() => walletApi.wallets().map((item) => item.id)).toEqual(['wallet-2', 'wallet-1'])
  await page.getByRole('button', { name: 'Hotovo', exact: true }).click()
  await expect(page.getByRole('button', { name: /Změnit pořadí peněženky/ })).toHaveCount(0)
})

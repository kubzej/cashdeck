import { expect, test } from '@playwright/test'
import { MAX_SEARCH_LENGTH } from '../../server/src/catalog'
import { mockAuthAndApi, signIn } from '../support/auth'
import { mockWalletsApi } from '../support/wallets'
import { mockFeedApi } from '../support/feed'

const wallet = { id: 'wallet-1', name: 'Spoření', colorKey: 'blue', openingBalanceCzk: 0, openingBalanceDate: '2026-01-01', sortOrder: 0, isHidden: false, openingBalanceLocked: false }

test('wallet filter distinguishes a failed catalog request and retries without losing the feed', async ({ page }) => {
  await mockAuthAndApi(page)
  const walletsApi = await mockWalletsApi(page, [wallet])
  walletsApi.failNext('GET')
  await page.goto('/')
  await signIn(page)
  await page.getByRole('button', { name: 'Nastavit filtr peněženek' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Peněženky se nepodařilo načíst')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Použít filtr' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Zkusit znovu' }).click()
  await expect(dialog.getByRole('button', { name: 'Spoření', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Spoření', exact: true }).click()
  await dialog.getByRole('button', { name: 'Použít filtr' }).click()
  await expect(page.getByRole('button', { name: 'Nastavit filtr peněženek' })).toContainText('Spoření')
})

test('search is limited to the server contract and can be cleared independently', async ({ page }) => {
  await mockAuthAndApi(page)
  const feedApi = await mockFeedApi(page)
  await page.goto('/')
  await signIn(page)
  const input = page.getByLabel('Hledat v transakcích')
  await input.fill('x'.repeat(MAX_SEARCH_LENGTH + 20))
  await expect(input).toHaveValue('x'.repeat(MAX_SEARCH_LENGTH))
  await expect.poll(() => feedApi.requests().at(-1)?.searchParams.get('search')).toBe('x'.repeat(MAX_SEARCH_LENGTH))
  await page.getByRole('button', { name: 'Smazat hledání' }).click()
  await expect(input).toHaveValue('')
  await expect.poll(() => feedApi.requests().at(-1)?.searchParams.get('search')).toBeNull()
})

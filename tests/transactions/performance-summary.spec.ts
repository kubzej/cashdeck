import { expect, test } from '@playwright/test'
import { mockAuthAndApi, signIn } from '../support/auth'
import { mockWalletsApi } from '../support/wallets'
import { mockPlannedApi } from '../support/planned'

test('landing requests only lightweight summaries, reuses wallet metadata, and loads fresh balances only on wallet screen', async ({ page }) => {
  await mockAuthAndApi(page)
  await mockWalletsApi(page, [{
    id: 'wallet-1', name: 'Běžný účet', colorKey: 'teal', openingBalanceCzk: 100, currentBalanceCzk: 500,
    openingBalanceDate: '2026-01-01', sortOrder: 0, isHidden: false, openingBalanceLocked: false,
  }])
  await mockPlannedApi(page, [])
  const apiPaths: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.host === 'api.test') apiPaths.push(url.pathname)
  })
  await page.goto('/')
  await signIn(page)
  await expect(page.locator('.selection-summary')).toContainText('21 400 Kč')
  await expect.poll(() => apiPaths.filter((path) => path === '/api/planned/summary').length).toBe(1)
  await expect.poll(() => apiPaths.filter((path) => path === '/api/wallets/catalog').length).toBe(1)
  expect(apiPaths).not.toContain('/api/overview')
  expect(apiPaths).not.toContain('/api/overview/selection')
  expect(apiPaths).not.toContain('/api/planned')
  expect(apiPaths).not.toContain('/api/wallets')

  await page.locator('.bottom-nav').getByRole('button', { name: 'Přehled', exact: true }).click()
  await expect.poll(() => apiPaths.filter((path) => path === '/api/overview').length).toBe(1)
  await expect(page.getByRole('heading', { name: 'Vývoj bohatství' })).toBeVisible()
  expect(apiPaths.filter((path) => path === '/api/wallets/catalog')).toHaveLength(1)

  await page.locator('.bottom-nav').getByRole('button', { name: 'Peněženky', exact: true }).click()
  await expect(page.getByText('500 Kč', { exact: true })).toBeVisible()
  expect(apiPaths.filter((path) => path === '/api/wallets')).toHaveLength(1)
})

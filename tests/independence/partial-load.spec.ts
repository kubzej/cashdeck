import { expect, test } from '@playwright/test'
import { mockAuthAndApi, signIn } from '../support/auth'
import { mockIndependenceApi } from '../support/independence'
import { mockPlannedApi } from '../support/planned'

test('wealth chart failure does not hide confirmed Independence progress, and retry recovers only the chart', async ({ page }) => {
  await mockAuthAndApi(page)
  await mockPlannedApi(page, [])
  await mockIndependenceApi(page, {
    settings: {
      withdrawalRatePercent: 4, expectedRealReturnPercent: 4, inflationRatePercent: 2,
      monthlyContributionCzk: 5000, housingMonthlyCzk: 10000, foodMonthlyCzk: 8000, transportMonthlyCzk: 2000,
      healthMonthlyCzk: 1000, leisureMonthlyCzk: 1000, clothingMonthlyCzk: 1000, familyMonthlyCzk: 0, reserveMonthlyCzk: 0,
    },
    progress: {
      hasSettings: true, annualExpensesCzk: 276000, independenceNumberCzk: 6900000, totalWealthCzk: 500000,
      availableWealthCzk: 400000, totalProgressPercent: 7.25, availableProgressPercent: 5.8, yearsToTotal: 10,
      yearsToAvailable: 12, futureAnnualExpensesCzk: null, wealthByType: [], returnSensitivity: [],
    },
  })
  let chartRequests = 0
  let progressRequests = 0
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/independence/progress') progressRequests += 1 })
  await page.route('http://api.test/api/independence/wealth-series', async (route) => {
    chartRequests += 1
    await route.fulfill(chartRequests === 1
      ? { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Dočasná chyba' }) }
      : { contentType: 'application/json', body: JSON.stringify({ points: [{ date: '2026-01-01', amountCzk: 400000 }, { date: '2026-02-01', amountCzk: 500000 }] }) })
  })
  await page.goto('/')
  await signIn(page)
  await page.getByRole('button', { name: 'Nezávislost', exact: true }).click()
  await expect(page.getByText('6 900 000 Kč', { exact: true })).toBeVisible()
  await expect(page.getByText('Vývoj jmění se nepodařilo načíst')).toBeVisible()
  await page.getByRole('button', { name: 'Zkusit znovu' }).click()
  await expect(page.getByRole('heading', { name: 'Vývoj investičního jmění' })).toBeVisible()
  await expect(page.getByText('6 900 000 Kč', { exact: true })).toBeVisible()
  expect(progressRequests).toBe(1)
  expect(chartRequests).toBe(2)
})

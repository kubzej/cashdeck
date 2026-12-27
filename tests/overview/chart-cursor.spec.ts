import { expect, test } from '@playwright/test'
import { mockAuthAndApi, signIn } from '../support/auth'
import { mockOverviewApi, overviewFixture } from '../support/overview'

test('daily graphs have one large keyboard control and zero-height bars for zero values in every flow mode', async ({ page }) => {
  await mockAuthAndApi(page)
  const flowSeries = Array.from({ length: 31 }, (_, index) => ({
    date: `2026-03-${String(index + 1).padStart(2, '0')}`,
    incomeCzk: index === 1 ? 200 : 0,
    expenseCzk: index === 2 ? 300 : 0,
  }))
  await mockOverviewApi(page, { ...overviewFixture, range: { ...overviewFixture.range, dateFrom: '2026-03-01', dateTo: '2026-03-31', granularity: 'day' }, flowSeries })
  await page.goto('/')
  await signIn(page)
  await page.locator('.bottom-nav').getByRole('button', { name: 'Přehled', exact: true }).click()
  for (const mode of ['Příjmy', 'Výdaje', 'Cashflow']) {
    await page.getByRole('button', { name: mode, exact: true }).click()
    const chart = page.getByRole('slider', { name: 'Graf peněžního toku' })
    await expect(chart).toBeVisible()
    const box = await chart.boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(44)
    expect(box?.height).toBeGreaterThanOrEqual(44)
    await expect(chart.locator('button')).toHaveCount(0)
    const zeroBucket = chart.locator('.overview-flow-chart__columns > span').first()
    for (const bar of await zeroBucket.locator('i').all()) await expect(bar).toHaveCSS('height', '0px')
    await chart.focus()
    await chart.press('Home')
    await expect(chart).toHaveAttribute('aria-valuenow', '1')
    await expect(chart).toHaveAttribute('aria-valuetext', /1\. 3\. 2026/)
    await chart.press('End')
    await expect(chart).toHaveAttribute('aria-valuenow', '31')
    await expect(chart).toHaveAttribute('aria-valuetext', /31\. 3\. 2026/)
  }
})

import { type Page } from '@playwright/test'
import type { PlannedItem, PlannedResult } from '../../src/features/planned/api'
import { rejectUnauthorized } from './authorization'

export type PlannedApiMock = {
  requests: () => URL[]
  failNext: (failure?: { status?: number; message?: string }) => void
}

export async function mockPlannedApi(page: Page, items: PlannedItem[]) {
  const requests: string[] = []
  let queuedFailure: { status: number; message: string } | null = null

  await page.route('http://api.test/api/planned**', async (route) => {
    if (await rejectUnauthorized(route)) return
    if (queuedFailure) {
      const failure = queuedFailure
      queuedFailure = null
      await route.fulfill({ contentType: 'application/json', status: failure.status, body: JSON.stringify({ error: failure.message }) })
      return
    }
    const url = new URL(route.request().url())
    requests.push(url.toString())
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(url.pathname.endsWith('/summary') ? summarize(items) : { items, summary: summarize(items) } satisfies PlannedResult),
    })
  })

  return {
    requests: () => requests.map((request) => new URL(request)),
    failNext(failure = {}) {
      queuedFailure = { status: failure.status ?? 500, message: failure.message ?? 'Dočasně nedostupné.' }
    },
  } satisfies PlannedApiMock
}

function summarize(items: PlannedItem[]) {
  return {
    count: items.length,
    totalCzk: items.reduce((total, item) => total + getItemImpact(item), 0),
  }
}

function getItemImpact(item: PlannedItem) {
  if (item.kind === 'transaction') return item.direction === 'income' ? item.amountCzk : -item.amountCzk
  return item.impactCzk
}

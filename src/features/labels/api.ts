import { readCatalog } from '../../lib/catalog-cache'
import { apiRequest } from '../../lib/api-client'

export type Label = {
  id: string
  name: string
}

export type LabelPage = {
  items: Label[]
  nextCursor: string | null
}

export async function listLabels({ query, cursor, limit = 50, sort = 'alphabetical', signal }: { query?: string; cursor?: string; limit?: number; sort?: 'alphabetical' | 'recent'; signal?: AbortSignal } = {}) {
  const search = new URLSearchParams({ limit: String(limit) })
  if (query) search.set('q', query)
  if (cursor) search.set('cursor', cursor)
  if (sort !== 'alphabetical') search.set('sort', sort)
  const fetchPage = () => apiRequest<LabelPage>(`/labels?${search.toString()}`, signal ? { signal } : {})
  return sort === 'recent' && !query && !cursor ? readCatalog('labels', search.toString(), fetchPage, signal) : fetchPage()
}

export async function createLabel(name: string) {
  return apiRequest<Label>('/labels', {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
}

export async function updateLabel(labelId: string, name: string) {
  return apiRequest<Label>(`/labels/${labelId}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  })
}

export async function deleteLabel(labelId: string) {
  await apiRequest<void>(`/labels/${labelId}`, { method: 'DELETE' })
}

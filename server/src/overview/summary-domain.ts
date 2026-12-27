import { overviewSelectionTypes, type OverviewSelectionType } from '../catalog.js'
import { asRecord, DomainError, parseUuid } from '../management/domain.js'
import { parseOverviewQuery } from './domain.js'
import type { OverviewSummaryInput } from './repository.js'

export function parseOverviewSummaryQuery(value: unknown): OverviewSummaryInput {
  const { type, id, ...overview } = asRecord(value)
  if (typeof type !== 'string' || !(overviewSelectionTypes as readonly string[]).includes(type)) throw new DomainError(400, 'Typ výběru není platný.')
  const selectionType = type as OverviewSelectionType
  if (selectionType === 'total' && id !== undefined) throw new DomainError(400, 'Celkem nemá konkrétní kategorii ani štítek.')
  return { ...parseOverviewQuery(overview), type: selectionType, id: selectionType === 'total' ? null : parseUuid(id, selectionType === 'category' ? 'Kategorie' : 'Štítek') }
}

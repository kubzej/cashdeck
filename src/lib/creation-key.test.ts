import { expect, test, vi } from 'vitest'
import { createCreationKeys } from './creation-key'

test('a failed create retry reuses its key; an altered request uses a different key', () => {
  const generate = vi.fn().mockReturnValueOnce('key-1').mockReturnValueOnce('key-2')
  const keys = createCreationKeys(generate)
  expect(keys.forPayload({ amountCzk: 250 })).toBe('key-1')
  expect(keys.forPayload({ amountCzk: 250 })).toBe('key-1')
  expect(keys.forPayload({ amountCzk: 300 })).toBe('key-2')
  expect(keys.forPayload({ amountCzk: 250 })).toBe('key-1')
  expect(generate).toHaveBeenCalledTimes(2)
})

test('a confirmed create clears keys, so a separate identical expense gets a fresh key', () => {
  const generate = vi.fn().mockReturnValueOnce('key-1').mockReturnValueOnce('key-2')
  const keys = createCreationKeys(generate)
  expect(keys.forPayload({ amountCzk: 250 })).toBe('key-1')
  keys.clear()
  expect(keys.forPayload({ amountCzk: 250 })).toBe('key-2')
})

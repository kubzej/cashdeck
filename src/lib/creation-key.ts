import { useState } from 'react'

/** One key for a logical create submission, retained on an uncertain failure. */
export function createCreationKeys(generate = () => crypto.randomUUID()) {
  const keys = new Map<string, string>()
  return {
    forPayload(payload: unknown): string {
      const fingerprint = JSON.stringify(payload)
      const existing = keys.get(fingerprint)
      if (existing) return existing
      const key = generate()
      keys.set(fingerprint, key)
      return key
    },
    clear() { keys.clear() },
  }
}

export function useCreationKey() {
  const [keys] = useState(() => createCreationKeys())
  return keys
}

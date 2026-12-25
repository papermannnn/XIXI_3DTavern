import { apiRequest } from './client'

/**
 * GET /list — every player-created character of the signed-in account.
 * The route filters by owner only and never by survival, so fallen and archived
 * characters stay in it; that is how a returning player reaches old journals.
 * The payload is a bare array (not a paginated page).
 */
export interface OwnedCharacter {
  id: number
  name: string
  status: string
  level?: number
}

export const HISTORICAL_STATUSES = ['dead', 'archived'] as const

const validId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined

export function isHistorical(character: { status: string }) {
  return (HISTORICAL_STATUSES as readonly string[]).includes(character.status)
}

// A malformed row makes the whole answer unavailable. An unread roster must not
// look like an empty account, or a returning player is sent to create someone new.
export function ownedCharacters(rows: unknown): OwnedCharacter[] | undefined {
  if (!Array.isArray(rows)) return
  const ids = new Set<number>()
  const characters: OwnedCharacter[] = []
  for (const row of rows as Partial<OwnedCharacter>[]) {
    if (!row || !validId(row.id) || ids.has(row.id)) return
    const name = text(row.name)
    if (!name) return
    ids.add(row.id)
    characters.push({
      id: row.id,
      name,
      status: text(row.status) ?? 'unknown',
      level: typeof row.level === 'number' && Number.isFinite(row.level) ? row.level : undefined,
    })
  }
  return characters
}

export async function fetchOwnedCharacters(signal?: AbortSignal): Promise<OwnedCharacter[]> {
  const data = await apiRequest<unknown>('/list', { signal, cache: 'no-store' })
  const characters = ownedCharacters(data)
  signal?.throwIfAborted()
  if (!characters) throw new Error('Unable to read your adventurers.')
  return characters
}

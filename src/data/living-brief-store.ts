import { reactive } from 'vue'
import { fetchLivingDungeonBrief, type LivingDungeonBrief } from '../api/living-dungeons'
import type { CommissionBoard } from '../api/adventure'
import { livingContextKeysOfBoard } from './living-status'

/** Shared per-map brief cache. A single failed map brief never clears sibling maps. */
export const livingBriefs = reactive<Record<string, LivingDungeonBrief>>({})
export const livingBriefLoading = reactive<Record<string, boolean>>({})
export const livingBriefErrors = reactive<Record<string, string>>({})

const inflight = new Map<string, Promise<LivingDungeonBrief | null>>()
const scopeByKey: Record<string, number | null> = {}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function loadLivingBrief(contextKey: string, adventurerId: number | null = null, force = false): Promise<LivingDungeonBrief | null> {
  const key = contextKey.trim()
  if (!key) return Promise.resolve(null)
  const flightKey = `${key}::${adventurerId ?? 0}`
  if (inflight.has(flightKey)) return inflight.get(flightKey)!
  const currentScopeKnown = Object.prototype.hasOwnProperty.call(scopeByKey, key)
  if (!force && livingBriefs[key] && (!currentScopeKnown || scopeByKey[key] === adventurerId) && !livingBriefErrors[key]) {
    return Promise.resolve(livingBriefs[key])
  }

  const request = fetchLivingDungeonBrief(key, { adventurerId })
    .then(data => {
      scopeByKey[key] = adventurerId
      livingBriefs[key] = data
      delete livingBriefErrors[key]
      return data
    })
    .catch(error => {
      // Keep any last verified brief for display, and surface the server message verbatim.
      livingBriefErrors[key] = errorMessage(error)
      return null
    })
    .finally(() => {
      inflight.delete(flightKey)
      if (!inflight.has(`${key}::${adventurerId ?? 0}`)) livingBriefLoading[key] = false
    })

  inflight.set(flightKey, request)
  livingBriefLoading[key] = true
  return request
}

export async function syncBoardLivingBriefs(board: CommissionBoard | null, adventurerId: number | null, force = false) {
  await Promise.all(livingContextKeysOfBoard(board).map(key => loadLivingBrief(key, adventurerId, force)))
}

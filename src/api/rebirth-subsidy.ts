import { apiRequest } from './client'
import { isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/** Rebirth subsidy contracts from routes_sect.py:35-49,437-490 and s1_rebirth_subsidy_service.py. */
export interface RebirthSubsidyEntry {
  tombstone_id: number
  adventurer_id: number
  name: string
  level: number
  realm_key: string
  realm_label: string
  realm_stage_index: number | null
  beast_pet_max_tier: number
  claimed: boolean
  is_latest: boolean
  claimable: boolean
  locked_reason: string | null
  spirit_stone: number
  contribution: number
  flavor: string | null
  claimed_at: string | null
  died_at: string | null
  level_target: number
  level_granted: number | null
  level_claimable: boolean
  level_locked_reason: string | null
}

export interface RebirthSubsidyState {
  enabled: boolean
  entries: RebirthSubsidyEntry[]
  claimable_count: number
  level_claimable_count: number
  latest_tombstone_id: number | null
  note?: string
}

export interface RebirthFlavorResult {
  tombstone_id: number
  adventurer_id: number
  name: string
  flavor: string
  generated_by: string
  spirit_stone: number
  contribution: number
}

export interface RebirthClaimResult {
  tombstone_id: number
  adventurer_id: number
  name: string
  flavor: string
  spirit_stone: number
  contribution: number
}

export interface RebirthLevelClaimResult {
  tombstone_id: number
  adventurer_id: number
  name: string
  from_level: number
  to_level: number
  levels_granted: number
  flavor: string
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const nullableId = (value: unknown) => value === null || isId(value)

export function isRebirthSubsidyEntry(value: unknown): value is RebirthSubsidyEntry {
  return isRecord(value) && isId(value.tombstone_id) && isId(value.adventurer_id) && isText(value.name)
    && isNum(value.level) && isText(value.realm_key) && isText(value.realm_label)
    && nullableId(value.realm_stage_index) && isNum(value.beast_pet_max_tier)
    && typeof value.claimed === 'boolean' && typeof value.is_latest === 'boolean'
    && typeof value.claimable === 'boolean' && nullableText(value.locked_reason)
    && isNum(value.spirit_stone) && isNum(value.contribution)
    && nullableText(value.flavor) && nullableText(value.claimed_at) && nullableText(value.died_at)
    && isNum(value.level_target) && nullableId(value.level_granted)
    && typeof value.level_claimable === 'boolean' && nullableText(value.level_locked_reason)
}

export function isRebirthSubsidyState(value: unknown): value is RebirthSubsidyState {
  return isRecord(value) && typeof value.enabled === 'boolean'
    && Array.isArray(value.entries) && value.entries.every(isRebirthSubsidyEntry)
    && isInt(value.claimable_count) && isInt(value.level_claimable_count)
    && nullableId(value.latest_tombstone_id)
    && (value.note === undefined || typeof value.note === 'string')
}

/** Reads the rebirth_subsidy projection from GET /sect/<adv_id> (other sect fields are ignored). */
export async function fetchSectRebirthSubsidy(advId: number, signal?: AbortSignal): Promise<RebirthSubsidyState> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<unknown>(`/sect/${advId}`, { signal, cache: 'no-store' })
  if (!isRecord(data) || !isRebirthSubsidyState(data.rebirth_subsidy)) {
    throw new Error('Unable to read the rebirth subsidy state.')
  }
  return data.rebirth_subsidy
}

export async function generateRebirthFlavor(
  advId: number, tombstoneId: number,
): Promise<{ result: RebirthFlavorResult; serverMessage: string }> {
  const envelope = await requestEnvelope<unknown>(`/sect/${advId}/rebirth-subsidy/flavor`, {
    method: 'POST', body: JSON.stringify({ tombstone_id: tombstoneId }),
  })
  if (!isRecord(envelope.data) || !isId(envelope.data.tombstone_id) || typeof envelope.data.flavor !== 'string'
    || !isNum(envelope.data.spirit_stone) || !isNum(envelope.data.contribution)) {
    throw new Error('The server did not return a valid rebirth flavor.')
  }
  return { result: envelope.data as unknown as RebirthFlavorResult, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function claimRebirthSubsidy(
  advId: number, tombstoneId: number, flavor?: string,
): Promise<{ result: RebirthClaimResult; serverMessage: string }> {
  const envelope = await requestEnvelope<unknown>(`/sect/${advId}/rebirth-subsidy/claim`, {
    method: 'POST', body: JSON.stringify({ tombstone_id: tombstoneId, ...(flavor ? { flavor } : {}) }),
  })
  if (!isRecord(envelope.data) || !isId(envelope.data.tombstone_id)
    || !isNum(envelope.data.spirit_stone) || !isNum(envelope.data.contribution)) {
    throw new Error('The server did not return a valid rebirth claim receipt.')
  }
  return { result: envelope.data as unknown as RebirthClaimResult, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function claimRebirthLevel(
  advId: number, tombstoneId: number,
): Promise<{ result: RebirthLevelClaimResult; serverMessage: string }> {
  const envelope = await requestEnvelope<unknown>(`/sect/${advId}/rebirth-subsidy/claim-level`, {
    method: 'POST', body: JSON.stringify({ tombstone_id: tombstoneId }),
  })
  if (!isRecord(envelope.data) || !isId(envelope.data.tombstone_id)
    || !isInt(envelope.data.from_level) || !isInt(envelope.data.to_level) || !isInt(envelope.data.levels_granted)) {
    throw new Error('The server did not return a valid level subsidy receipt.')
  }
  return { result: envelope.data as unknown as RebirthLevelClaimResult, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

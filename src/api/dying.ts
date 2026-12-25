import { apiRequest } from './client'
import { isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/** Dying rescue contracts from routes.py:4310-4371 and xianxia_dying_rescue_service.py. */
export interface DyingRescueRecord {
  id: number
  adventurer_id: number
  expedition_log_id: number | null
  status: string
  death_reason: string
  special_event_type: string | null
  special_event_risk_tier: string | null
  rescue_ordinal: number
  cost_spirit_stones: number
  balance: number | null
  can_rescue: boolean
  blocked_reason: string | null
  window_expires_at: string | null
  remaining_seconds: number
  resolved_at: string | null
  resolved_choice: string | null
  severe_trait_id: number | null
  max_hp_penalty: number
  max_hp_penalty_pct: number
  severe_trait_name: string
  recovery_cycles: number
  recovery_cycle_hours: number
}

export interface DyingConsequences {
  hp_after_rescue: number
  trait_name: string
  max_hp_penalty_pct: number
  recovery_cycles: number
  recovery_cycle_hours: number
  no_expedition_ban_hours: number
}

export interface DyingState {
  adventurer_id: number
  adventurer_name: string
  status: string
  dying: boolean
  hp: number
  max_hp: number
  spirit_stone: number
  rescue: DyingRescueRecord | null
  consequences: DyingConsequences
}

const nullableId = (value: unknown) => value === null || isId(value)
const nullableText = (value: unknown) => value === null || typeof value === 'string'

export const isDyingRescueRecord = (value: unknown): value is DyingRescueRecord =>
  isRecord(value) && isId(value.id) && isId(value.adventurer_id) && nullableId(value.expedition_log_id)
  && isText(value.status) && typeof value.death_reason === 'string'
  && nullableText(value.special_event_type) && nullableText(value.special_event_risk_tier)
  && isInt(value.rescue_ordinal) && isNum(value.cost_spirit_stones)
  && (value.balance === null || isNum(value.balance))
  && typeof value.can_rescue === 'boolean' && nullableText(value.blocked_reason)
  && nullableText(value.window_expires_at) && isNum(value.remaining_seconds)
  && nullableText(value.resolved_at) && nullableText(value.resolved_choice)
  && nullableId(value.severe_trait_id) && isNum(value.max_hp_penalty)
  && isNum(value.max_hp_penalty_pct) && typeof value.severe_trait_name === 'string'
  && isInt(value.recovery_cycles) && isNum(value.recovery_cycle_hours)

export function isDyingState(value: unknown): value is DyingState {
  return isRecord(value) && isId(value.adventurer_id) && isText(value.adventurer_name)
    && isText(value.status) && typeof value.dying === 'boolean'
    && isNum(value.hp) && isNum(value.max_hp) && isNum(value.spirit_stone)
    && (value.rescue === null || isDyingRescueRecord(value.rescue))
    && isRecord(value.consequences) && isNum(value.consequences.hp_after_rescue)
    && isText(value.consequences.trait_name) && isNum(value.consequences.max_hp_penalty_pct)
    && isInt(value.consequences.recovery_cycles) && isNum(value.consequences.recovery_cycle_hours)
    && isNum(value.consequences.no_expedition_ban_hours)
}

export async function fetchDyingPending(signal?: AbortSignal): Promise<{ items: DyingState[] }> {
  const data = await apiRequest<{ items: DyingState[] }>('/dying/pending', { signal, cache: 'no-store' })
  if (!isRecord(data) || !Array.isArray(data.items) || !data.items.every(isDyingState)) {
    throw new Error('Unable to read pending dying rescues.')
  }
  return data
}

export async function fetchDyingState(advId: number, signal?: AbortSignal): Promise<DyingState> {
  const data = await apiRequest<DyingState>(`/dying/${advId}`, { signal, cache: 'no-store' })
  if (!isDyingState(data)) throw new Error('Unable to read the dying rescue state.')
  return data
}

export async function rescueDying(advId: number, rescueId?: number | null): Promise<{ result: Record<string, unknown>; serverMessage: string }> {
  const envelope = await requestEnvelope<unknown>(`/dying/${advId}/rescue`, {
    method: 'POST', body: JSON.stringify(rescueId != null ? { rescue_id: rescueId } : {}),
  })
  if (!isRecord(envelope.data)) throw new Error('The server did not return a valid rescue receipt.')
  return { result: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function abandonDying(advId: number, rescueId?: number | null): Promise<{ result: Record<string, unknown>; serverMessage: string }> {
  const envelope = await requestEnvelope<unknown>(`/dying/${advId}/abandon`, {
    method: 'POST', body: JSON.stringify(rescueId != null ? { rescue_id: rescueId } : {}),
  })
  if (!isRecord(envelope.data)) throw new Error('The server did not return a valid abandon receipt.')
  return { result: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

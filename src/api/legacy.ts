import { apiRequest } from './client'
import { isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/** Dao legacy contracts from routes.py:4740-4822 and xianxia_legacy_service.py. */
export interface LegacyChoice {
  key: string
  name: string
  description: string
  cost: number
  tier_required: number
  effect_kind: string
  unlocked: boolean
  available: boolean
  blocked_reason: string | null
  selected: boolean
}

export interface LegacyInfo {
  owner_id: number
  legacy_points: number
  spent_points: number
  available_points: number
  tier: number
  tier_label: string
  lifetime_count: number
  applied: boolean
  selected_choice: string | null
  unlocked_choices: LegacyChoice[]
}

export interface LegacyPendingSettlement {
  adventurer_id: number
  name: string
  level: number
  realm_key: string
  realm_label: string
  realm_name: string
  can_settle: boolean
  blocked_reason: string | null
  estimated_points: number
  estimated_quality: number
  already_settled: boolean
}

export interface LegacyApplied {
  choice_key: string
  name: string
  adventurer_id: number
  adventurer_name: string
  applied_at: string | null
  display_label: string
  display_text: string
}

export interface LegacyHistoryRow {
  adventurer_id: number
  name: string
  realm_key: string
  realm_label: string
  quality_score: number
  points_awarded: number
  settled_at: string | null
}

export interface LegacySummary {
  per_life_cap: number
  account_cap: number
  step_per_point: number
  tier_thresholds: number[]
  max_tier: number
  next_tier_at: number | null
  points_to_next_tier: number
  no_power_notice: string
  quality_source_notice: string
}

export interface LegacyState {
  enabled: boolean
  legacy: LegacyInfo | null
  pending_settlement: LegacyPendingSettlement | null
  applied: LegacyApplied | null
  history: LegacyHistoryRow[]
  summary: LegacySummary
}

export interface LegacyHistoryPayload {
  enabled: boolean
  legacy: LegacyInfo | null
  history: LegacyHistoryRow[]
  total: number
  limit: number
  summary: LegacySummary
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const choiceOK = (value: unknown): value is LegacyChoice =>
  isRecord(value) && isText(value.key) && isText(value.name) && typeof value.description === 'string'
  && isNum(value.cost) && isNum(value.tier_required) && isText(value.effect_kind)
  && typeof value.unlocked === 'boolean' && typeof value.available === 'boolean'
  && nullableText(value.blocked_reason) && typeof value.selected === 'boolean'

const legacyInfoOK = (value: unknown): value is LegacyInfo =>
  isRecord(value) && isId(value.owner_id) && isNum(value.legacy_points) && isNum(value.spent_points)
  && isNum(value.available_points) && isNum(value.tier) && isText(value.tier_label)
  && isNum(value.lifetime_count) && typeof value.applied === 'boolean' && nullableText(value.selected_choice)
  && Array.isArray(value.unlocked_choices) && value.unlocked_choices.every(choiceOK)

const historyRowOK = (value: unknown): value is LegacyHistoryRow =>
  isRecord(value) && isId(value.adventurer_id) && isText(value.name) && isText(value.realm_key)
  && isText(value.realm_label) && isNum(value.quality_score) && isNum(value.points_awarded)
  && nullableText(value.settled_at)

const summaryOK = (value: unknown): value is LegacySummary =>
  isRecord(value) && isNum(value.per_life_cap) && isNum(value.account_cap) && isNum(value.step_per_point)
  && Array.isArray(value.tier_thresholds) && value.tier_thresholds.every(isNum)
  && isNum(value.max_tier) && (value.next_tier_at === null || isNum(value.next_tier_at))
  && isNum(value.points_to_next_tier) && typeof value.no_power_notice === 'string'
  && typeof value.quality_source_notice === 'string'

export function isLegacyState(value: unknown): value is LegacyState {
  return isRecord(value) && typeof value.enabled === 'boolean'
    && (value.legacy === null || legacyInfoOK(value.legacy))
    && (value.pending_settlement === null || (isRecord(value.pending_settlement)
      && isId(value.pending_settlement.adventurer_id) && isText(value.pending_settlement.name)
      && isNum(value.pending_settlement.level) && isText(value.pending_settlement.realm_key)
      && isText(value.pending_settlement.realm_label) && isText(value.pending_settlement.realm_name)
      && typeof value.pending_settlement.can_settle === 'boolean'
      && nullableText(value.pending_settlement.blocked_reason)
      && isNum(value.pending_settlement.estimated_points) && isNum(value.pending_settlement.estimated_quality)
      && typeof value.pending_settlement.already_settled === 'boolean'))
    && (value.applied === null || (isRecord(value.applied) && isText(value.applied.choice_key)
      && isText(value.applied.name) && isId(value.applied.adventurer_id) && isText(value.applied.adventurer_name)
      && nullableText(value.applied.applied_at)))
    && Array.isArray(value.history) && value.history.every(historyRowOK)
    && summaryOK(value.summary)
}

export async function fetchLegacyState(signal?: AbortSignal): Promise<LegacyState> {
  const data = await apiRequest<LegacyState>('/legacy/state', { signal, cache: 'no-store' })
  if (!isLegacyState(data)) throw new Error('Unable to read the legacy state.')
  return data
}

/** Response data is the full authoritative LegacyState snapshot. */
export async function chooseLegacy(choiceKey: string): Promise<{ state: LegacyState; serverMessage: string }> {
  if (!isText(choiceKey)) throw new Error('Select a legacy choice first.')
  const envelope = await requestEnvelope<unknown>('/legacy/choose', {
    method: 'POST', body: JSON.stringify({ choice_key: choiceKey }),
  })
  if (!isLegacyState(envelope.data)) throw new Error('The server did not return a valid legacy state.')
  return { state: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function fetchLegacyHistory(limit = 10, signal?: AbortSignal): Promise<LegacyHistoryPayload> {
  const data = await apiRequest<LegacyHistoryPayload>(`/legacy/history?limit=${limit}`, { signal, cache: 'no-store' })
  if (!isRecord(data) || typeof data.enabled !== 'boolean'
    || (data.legacy !== null && !legacyInfoOK(data.legacy))
    || !Array.isArray(data.history) || !data.history.every(historyRowOK)
    || !isInt(data.total) || !isInt(data.limit) || !summaryOK(data.summary)) {
    throw new Error('Unable to read the legacy history.')
  }
  return data
}

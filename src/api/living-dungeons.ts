import { apiRequest } from './client'
import { hasOptional, isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/**
 * Public living_context whitelist from models.py Commission.to_dict:
 * map_context_key, scope, target_zone_key, target_boss_key, party_shared_reward.
 * Additional server-supplied fields (target_invalid / refund / boss_alive) are typed
 * and validated when a newer server includes them, never inferred locally.
 */
export interface CommissionLivingRefund {
  amount?: number
  at?: string | null
  reason?: string
}

export interface CommissionLivingContext {
  map_context_key?: string
  scope?: string
  target_zone_key?: string | null
  target_boss_key?: string | null
  party_shared_reward?: boolean
  target_invalid?: boolean
  invalid_reason?: string | null
  boss_alive?: boolean
  boss_status?: string | null
  zone_status?: string | null
  stage_index?: number
  refund?: CommissionLivingRefund | null
}

export interface LivingDungeonMapRisk {
  schema_version?: number
  status: string
  severity?: string | null
  summary: string
  expires_at?: string | null
  created_at?: string | null
  source_log_id?: number | null
  map_context_key?: string
}

export interface LivingDungeonWorldImpact {
  schema_version?: number
  impact_id?: string
  summary: string
  severity?: string
  zone_key?: string | null
  effect?: string
  expires_at?: string | null
  created_at?: string | null
}

export interface LivingDungeonGlobalEffect {
  desc: string
  impact?: string
  op?: string
  status?: string
}

export interface LivingDungeonBriefGeneration {
  id: number
  generation_no: number
  status: string
  stage_index: number
  expand_count?: number
  global_summary: string
  alert_level: string
  global_effects?: LivingDungeonGlobalEffect[]
  used_fallback?: boolean
  world_impacts?: LivingDungeonWorldImpact[]
  map_risk?: LivingDungeonMapRisk | null
}

export interface LivingDungeonBriefZone {
  zone_key: string
  name: string
  status: string
  visibility: string
  summary: string
  observed_at?: string | null
  end_reason?: string | null
}

export interface LivingDungeonBriefBoss {
  boss_key: string
  name: string
  status: string
  vitality: string
  known_traits: string[]
  ready_for_subjugation?: boolean
  is_bounty_locked: boolean
}

export interface LivingDungeonBriefCommission {
  id: number
  title: string
  status: string
  boss_name?: string
  reward_gold?: number
  accept_cost?: number
  is_bounty_locked: boolean
  party_shared_reward: boolean
  is_mine: boolean
  can_accept?: boolean
  reject_reason?: string | null
}

export interface LivingDungeonBrief {
  enabled: boolean
  is_pilot?: boolean
  map_context_key: string
  dungeon_name: string
  generation: LivingDungeonBriefGeneration | null
  locked_zone_count: number
  zones: LivingDungeonBriefZone[]
  known_bosses: LivingDungeonBriefBoss[]
  commissions: LivingDungeonBriefCommission[]
  map_risk?: LivingDungeonMapRisk | null
  world_impacts?: LivingDungeonWorldImpact[]
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const nullableNum = (value: unknown) => value === null || isNum(value)

export function isCommissionLivingContext(value: unknown): value is CommissionLivingContext {
  if (!isRecord(value)) return false
  return hasOptional(value, 'map_context_key', isText)
    && hasOptional(value, 'scope', isText)
    && hasOptional(value, 'target_zone_key', nullableText)
    && hasOptional(value, 'target_boss_key', nullableText)
    && hasOptional(value, 'party_shared_reward', entry => typeof entry === 'boolean')
    && hasOptional(value, 'target_invalid', entry => typeof entry === 'boolean')
    && hasOptional(value, 'invalid_reason', nullableText)
    && hasOptional(value, 'boss_alive', entry => typeof entry === 'boolean')
    && hasOptional(value, 'boss_status', nullableText)
    && hasOptional(value, 'zone_status', nullableText)
    && hasOptional(value, 'stage_index', entry => isInt(entry) && entry >= 0)
    && hasOptional(value, 'refund', refund => refund === null || (isRecord(refund)
      && hasOptional(refund, 'amount', isNum)
      && hasOptional(refund, 'at', nullableText)
      && hasOptional(refund, 'reason', isText)))
}

export function livingContextKey(context: CommissionLivingContext | null | undefined): string | null {
  const key = context?.map_context_key
  return typeof key === 'string' && key.trim() ? key.trim() : null
}

const mapRiskOK = (value: unknown): value is LivingDungeonMapRisk =>
  isRecord(value) && isText(value.status) && isText(value.summary)
  && hasOptional(value, 'expires_at', nullableText)

const impactOK = (value: unknown): value is LivingDungeonWorldImpact =>
  isRecord(value) && isText(value.summary)
  && hasOptional(value, 'severity', isText)

const generationOK = (value: unknown): value is LivingDungeonBriefGeneration =>
  isRecord(value) && isId(value.id) && isNum(value.generation_no) && isText(value.status)
  && isInt(value.stage_index) && isText(value.global_summary) && isText(value.alert_level)
  && hasOptional(value, 'expand_count', isInt)
  && hasOptional(value, 'used_fallback', entry => typeof entry === 'boolean')
  && hasOptional(value, 'global_effects', rows => Array.isArray(rows) && rows.every(row => isRecord(row) && typeof row.desc === 'string'))
  && hasOptional(value, 'world_impacts', rows => Array.isArray(rows) && rows.every(impactOK))
  && hasOptional(value, 'map_risk', risk => risk === null || mapRiskOK(risk))

const zoneOK = (value: unknown): value is LivingDungeonBriefZone =>
  isRecord(value) && isText(value.zone_key) && isText(value.name) && isText(value.status)
  && isText(value.visibility) && typeof value.summary === 'string'
  && hasOptional(value, 'observed_at', nullableText) && hasOptional(value, 'end_reason', nullableText)

const bossOK = (value: unknown): value is LivingDungeonBriefBoss =>
  isRecord(value) && isText(value.boss_key) && isText(value.name) && isText(value.status)
  && isText(value.vitality) && Array.isArray(value.known_traits) && value.known_traits.every(entry => typeof entry === 'string')
  && typeof value.is_bounty_locked === 'boolean'
  && hasOptional(value, 'ready_for_subjugation', entry => typeof entry === 'boolean')

const briefCommissionOK = (value: unknown): value is LivingDungeonBriefCommission =>
  isRecord(value) && isId(value.id) && isText(value.title) && isText(value.status)
  && typeof value.is_bounty_locked === 'boolean' && typeof value.party_shared_reward === 'boolean'
  && typeof value.is_mine === 'boolean'
  && hasOptional(value, 'can_accept', entry => typeof entry === 'boolean')
  && hasOptional(value, 'reject_reason', nullableText)

export function isLivingDungeonBrief(value: unknown): value is LivingDungeonBrief {
  if (!isRecord(value)) return false
  return typeof value.enabled === 'boolean'
    && hasOptional(value, 'is_pilot', entry => typeof entry === 'boolean')
    && typeof value.map_context_key === 'string' && typeof value.dungeon_name === 'string'
    && (value.generation === null || generationOK(value.generation))
    && isInt(value.locked_zone_count) && value.locked_zone_count >= 0
    && Array.isArray(value.zones) && value.zones.every(zoneOK)
    && Array.isArray(value.known_bosses) && value.known_bosses.every(bossOK)
    && Array.isArray(value.commissions) && value.commissions.every(briefCommissionOK)
    && hasOptional(value, 'map_risk', risk => risk === null || mapRiskOK(risk))
    && hasOptional(value, 'world_impacts', rows => Array.isArray(rows) && rows.every(impactOK))
}

export async function fetchLivingDungeonBrief(
  contextKey: string,
  options: { adventurerId?: number | null; signal?: AbortSignal } = {},
): Promise<LivingDungeonBrief> {
  if (!isText(contextKey)) throw new Error('A living dungeon key is required.')
  const query = new URLSearchParams()
  if (options.adventurerId != null && isId(options.adventurerId)) query.set('adventurer_id', String(options.adventurerId))
  const suffix = query.size ? `?${query}` : ''
  const data = await apiRequest<LivingDungeonBrief>(
    `/living-dungeons/${encodeURIComponent(contextKey.trim())}/brief${suffix}`,
    { signal: options.signal, cache: 'no-store' },
  )
  if (!isLivingDungeonBrief(data)) throw new Error('Unable to read the living dungeon brief.')
  return data
}

/** Generic helper re-exported for sibling feature modules that keep envelope messages. */
export { requestEnvelope, isNum, nullableNum }

import { apiRequest } from './client'
import { hasOptional, isId, isInt, isNum, isRecord, isText } from './envelope'

/** Tianji Pavilion contracts from routes.py:4212-4266 and xianxia_tianji_service.py. */
export interface TianjiAffix { key: string; label: string; text: string }

export interface TianjiMap {
  key: string
  name: string
  level_label: string
  min_level: number
  max_level: number
  sync_level: number
  flavor: string
  realm_label: string
  rule_affixes: TianjiAffix[]
  narrative_affixes: TianjiAffix[]
}

export interface TianjiEntry {
  ticket_item: string
  ticket_required: number
  stamina_required: number
  stamina_cost: number
  target_size: number
  min_size: number
  reward_runs_limit: number
  weekly_token_cap: number
  max_party_size: number
}

export interface TianjiAdventurer {
  id: number
  name: string
  level: number
  realm_label: string
  ticket_count: number
  ticket_holdings: number
  holds_ticket: boolean
  stamina: number
  rewarded_used: number
  rewarded_remaining: number
  can_enter: boolean
  blocked_reason: string | null
}

export interface TianjiSegment { key: string; label: string }

export interface TianjiLeaderboardRow {
  position: number
  adventurer_id: number
  adventurer_name: string
  realm_label: string
  segment: string
  score: number
}

export interface TianjiLeaderboard {
  week_key: string
  segments: TianjiSegment[]
  current_segment: string
  current_segment_label: string
  rows: TianjiLeaderboardRow[]
  my_position: number | null
}

export interface TianjiRankReward { label: string; text: string }

export interface TianjiLastWeekRankReward {
  week_key: string
  rank: number
  segment: string
  segment_label: string
  score: number
  spirit_stone: number
  tianji_token: number
  materials: Array<{ module?: string; key: string; name: string; quantity: number }>
  ticket_error: string | null
}

export interface TianjiState {
  week_key: string
  enabled: boolean
  dungeon_name: string
  map: TianjiMap
  entry: TianjiEntry
  adventurer: TianjiAdventurer
  leaderboard: TianjiLeaderboard
  weekly_rank_rewards: TianjiRankReward[]
  last_week_rank_reward: TianjiLastWeekRankReward | null
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const affixesOK = (value: unknown): value is TianjiAffix[] =>
  Array.isArray(value) && value.every(row => isRecord(row) && isText(row.key) && isText(row.label) && typeof row.text === 'string')

const mapOK = (value: unknown): value is TianjiMap =>
  isRecord(value) && isText(value.key) && isText(value.name) && isText(value.level_label)
  && isNum(value.min_level) && isNum(value.max_level) && isNum(value.sync_level)
  && typeof value.flavor === 'string' && isText(value.realm_label)
  && affixesOK(value.rule_affixes) && affixesOK(value.narrative_affixes)

const entryOK = (value: unknown): value is TianjiEntry =>
  isRecord(value) && isText(value.ticket_item)
  && ['ticket_required', 'stamina_required', 'stamina_cost', 'target_size', 'min_size', 'reward_runs_limit', 'weekly_token_cap', 'max_party_size']
    .every(k => isNum(value[k]))

const adventurerOK = (value: unknown): value is TianjiAdventurer =>
  isRecord(value) && isId(value.id) && isText(value.name) && isNum(value.level) && isText(value.realm_label)
  && isNum(value.ticket_count) && isNum(value.ticket_holdings) && typeof value.holds_ticket === 'boolean'
  && isNum(value.stamina) && isNum(value.rewarded_used) && isNum(value.rewarded_remaining)
  && typeof value.can_enter === 'boolean' && nullableText(value.blocked_reason)

export const leaderboardOK = (value: unknown): value is TianjiLeaderboard =>
  isRecord(value) && isText(value.week_key) && typeof value.current_segment === 'string'
  && isText(value.current_segment_label)
  && Array.isArray(value.segments) && value.segments.every(s => isRecord(s) && isText(s.key) && isText(s.label))
  && Array.isArray(value.rows) && value.rows.every(r => isRecord(r) && isInt(r.position) && isId(r.adventurer_id)
    && isText(r.adventurer_name) && isText(r.realm_label) && isText(r.segment) && isInt(r.score))
  && (value.my_position === null || isInt(value.my_position))

export function isTianjiState(value: unknown): value is TianjiState {
  return isRecord(value) && isText(value.week_key) && typeof value.enabled === 'boolean'
    && isText(value.dungeon_name) && mapOK(value.map) && entryOK(value.entry)
    && adventurerOK(value.adventurer) && leaderboardOK(value.leaderboard)
    && Array.isArray(value.weekly_rank_rewards) && value.weekly_rank_rewards.every(r =>
      isRecord(r) && isText(r.label) && typeof r.text === 'string')
    && (value.last_week_rank_reward === null || (isRecord(value.last_week_rank_reward)
      && isText(value.last_week_rank_reward.week_key) && isInt(value.last_week_rank_reward.rank)
      && isText(value.last_week_rank_reward.segment) && isText(value.last_week_rank_reward.segment_label)
      && isNum(value.last_week_rank_reward.score) && isNum(value.last_week_rank_reward.spirit_stone)
      && isNum(value.last_week_rank_reward.tianji_token)
      && Array.isArray(value.last_week_rank_reward.materials)
      && nullableText(value.last_week_rank_reward.ticket_error)))
}

export async function fetchTianjiState(adventurerId?: number | null, signal?: AbortSignal): Promise<TianjiState> {
  const query = adventurerId != null && isId(adventurerId) ? `?adventurer_id=${adventurerId}` : ''
  const data = await apiRequest<TianjiState>(`/tianji/state${query}`, { signal, cache: 'no-store' })
  if (!isTianjiState(data)) throw new Error('Unable to read the Tianji Pavilion state.')
  return data
}

export async function fetchTianjiLeaderboard(options: {
  adventurerId?: number | null; segment?: string; limit?: number; signal?: AbortSignal
} = {}): Promise<TianjiLeaderboard> {
  const query = new URLSearchParams({ limit: String(options.limit ?? 50) })
  if (options.segment) query.set('segment', options.segment)
  if (options.adventurerId != null && isId(options.adventurerId)) query.set('adventurer_id', String(options.adventurerId))
  const data = await apiRequest<TianjiLeaderboard>(`/tianji/leaderboard?${query}`, { signal: options.signal, cache: 'no-store' })
  if (!leaderboardOK(data)) throw new Error('Unable to read the Tianji leaderboard.')
  return data
}

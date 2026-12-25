import { apiRequest } from './client'
import { hasOptional, isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/** Shadow Arena contracts from routes.py:4376-4533 and xianxia_arena_service.py. */
export interface ArenaSegment { key: string; label: string }

export interface ArenaRules {
  weekly_challenges: number
  challenges_used: number
  challenges_remaining: number
  defense_daily_limit: number
  weekly_freeze: number
  freeze_used: number
  token_item: string
  tokens_held: number
  token_weekly_grant: number
  token_hold_cap: number
  max_rounds: number
  score_win: number
  score_draw: number
  score_defense_win: number
  segments: ArenaSegment[]
}

export interface ArenaAdventurer {
  id: number
  name: string
  level: number
  realm_label: string
  power: number
}

export interface ArenaSnapshot {
  frozen: boolean
  power: number | null
  level: number | null
  realm_label: string | null
  frozen_at: string | null
  can_freeze: boolean
  blocked_reason: string | null
}

export interface ArenaOpponent {
  adventurer_id: number
  name: string
  level: number
  realm_label: string
  power: number
  defense_count_today: number
  can_challenge: boolean
  blocked_reason: string | null
}

export interface ArenaStandingRow {
  position: number
  adventurer_id: number
  name: string
  realm_label: string
  power: number
  score: number
  wins: number
  losses: number
  draws: number
  defense_wins: number
  title_label?: string
}

export interface ArenaStandings {
  week_key: string
  segments: ArenaSegment[]
  current_segment: string
  rows: ArenaStandingRow[]
  my_position: number | null
}

export interface ArenaRecentDuel {
  duel_id: number
  result: string
  rounds: number
  defender_name: string
  created_at: string | null
  report_status: string
  score_delta: number
}

export interface ArenaTrajectoryStep {
  round: number
  actor: 'challenger' | 'defender'
  damage: number
  critical: boolean
  dodged: boolean
  challenger_hp: number
  defender_hp: number
}

export interface ArenaReport {
  status: string
  text: string | null
  error: string | null
}

/** Full _duel_payload and public _replay_payload share these fields; full view adds seed/hp_left/max_hp. */
export interface ArenaFighter {
  adventurer_id?: number
  name: string
  realm_label: string
  power: number
  hp_left?: number | null
  max_hp?: number | null
  result?: string
}

export interface ArenaDuel {
  duel_id: number
  week_key: string
  result: string
  rounds: number
  seed?: string
  created_at: string | null
  challenger: ArenaFighter
  defender: ArenaFighter
  trajectory: ArenaTrajectoryStep[]
  report: ArenaReport
}

export interface ArenaState {
  enabled: boolean
  week_key: string
  rules: ArenaRules
  adventurer: ArenaAdventurer
  snapshot: ArenaSnapshot | null
  opponents: ArenaOpponent[]
  standings: ArenaStandings
  replays: ArenaDuel[]
  recent_duels: ArenaRecentDuel[]
  admin?: unknown
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const nullableInt = (value: unknown) => value === null || isInt(value)
const segmentsOK = (value: unknown): value is ArenaSegment[] =>
  Array.isArray(value) && value.every(row => isRecord(row) && isText(row.key) && isText(row.label))

const rulesOK = (value: unknown): value is ArenaRules =>
  isRecord(value) && isText(value.token_item)
  && ['weekly_challenges', 'challenges_used', 'challenges_remaining', 'defense_daily_limit',
    'weekly_freeze', 'freeze_used', 'tokens_held', 'token_weekly_grant', 'token_hold_cap',
    'max_rounds', 'score_win', 'score_draw', 'score_defense_win'].every(k => isInt(value[k]))
  && segmentsOK(value.segments)

const snapshotOK = (value: unknown): value is ArenaSnapshot =>
  isRecord(value) && typeof value.frozen === 'boolean' && typeof value.can_freeze === 'boolean'
  && nullableInt(value.power) && nullableInt(value.level)
  && nullableText(value.realm_label) && nullableText(value.frozen_at) && nullableText(value.blocked_reason)

const opponentOK = (value: unknown): value is ArenaOpponent =>
  isRecord(value) && isId(value.adventurer_id) && isText(value.name) && isText(value.realm_label)
  && isInt(value.level) && isInt(value.power) && isInt(value.defense_count_today)
  && typeof value.can_challenge === 'boolean' && nullableText(value.blocked_reason)

const standingRowOK = (value: unknown): value is ArenaStandingRow =>
  isRecord(value) && isInt(value.position) && isId(value.adventurer_id) && isText(value.name)
  && isText(value.realm_label) && isInt(value.power) && isInt(value.score)
  && isInt(value.wins) && isInt(value.losses) && isInt(value.draws) && isInt(value.defense_wins)
  && hasOptional(value, 'title_label', isText)

export const standingsOK = (value: unknown): value is ArenaStandings =>
  isRecord(value) && isText(value.week_key) && typeof value.current_segment === 'string'
  && segmentsOK(value.segments) && Array.isArray(value.rows) && value.rows.every(standingRowOK)
  && (value.my_position === null || isInt(value.my_position))

const recentDuelOK = (value: unknown): value is ArenaRecentDuel =>
  isRecord(value) && isId(value.duel_id) && isText(value.result) && isInt(value.rounds)
  && isText(value.defender_name) && nullableText(value.created_at) && isText(value.report_status)
  && isInt(value.score_delta)

const trajectoryOK = (value: unknown): value is ArenaTrajectoryStep[] =>
  Array.isArray(value) && value.every(step => isRecord(step) && isInt(step.round)
    && (step.actor === 'challenger' || step.actor === 'defender')
    && isInt(step.damage) && typeof step.critical === 'boolean' && typeof step.dodged === 'boolean'
    && isInt(step.challenger_hp) && isInt(step.defender_hp))

const reportOK = (value: unknown): value is ArenaReport =>
  isRecord(value) && isText(value.status) && nullableText(value.text) && nullableText(value.error)

const fighterOK = (value: unknown): value is ArenaFighter =>
  isRecord(value) && isText(value.name) && isText(value.realm_label) && isInt(value.power)
  && hasOptional(value, 'adventurer_id', isId)
  && hasOptional(value, 'hp_left', nullableInt)
  && hasOptional(value, 'max_hp', nullableInt)
  && hasOptional(value, 'result', isText)

export const isArenaDuel = (value: unknown): value is ArenaDuel =>
  isRecord(value) && isId(value.duel_id) && isText(value.week_key) && isText(value.result)
  && isInt(value.rounds) && nullableText(value.created_at)
  && fighterOK(value.challenger) && fighterOK(value.defender)
  && trajectoryOK(value.trajectory) && reportOK(value.report)

export function isArenaState(value: unknown): value is ArenaState {
  return isRecord(value) && typeof value.enabled === 'boolean' && isText(value.week_key)
    && rulesOK(value.rules)
    && isRecord(value.adventurer) && isId(value.adventurer.id) && isText(value.adventurer.name)
    && isInt(value.adventurer.level) && isText(value.adventurer.realm_label) && isInt(value.adventurer.power)
    && (value.snapshot === null || snapshotOK(value.snapshot))
    && Array.isArray(value.opponents) && value.opponents.every(opponentOK)
    && standingsOK(value.standings)
    && Array.isArray(value.replays) && value.replays.every(isArenaDuel)
    && Array.isArray(value.recent_duels) && value.recent_duels.every(recentDuelOK)
}

export function myArenaStanding(state: Pick<ArenaState, 'standings'> | null, adventurerId: number | null): ArenaStandingRow | null {
  if (!state || adventurerId === null) return null
  return state.standings.rows.find(row => row.adventurer_id === adventurerId) ?? null
}

function statePath(adventurerId?: number | null) {
  return adventurerId != null && isId(adventurerId) ? `/arena/state?adventurer_id=${adventurerId}` : '/arena/state'
}

export async function fetchArenaState(adventurerId?: number | null, signal?: AbortSignal): Promise<ArenaState> {
  const data = await apiRequest<ArenaState>(statePath(adventurerId), { signal, cache: 'no-store' })
  if (!isArenaState(data)) throw new Error('Unable to read the shadow arena state.')
  return data
}

export async function fetchArenaOpponents(adventurerId: number, limit = 20, signal?: AbortSignal): Promise<ArenaOpponent[]> {
  if (!isId(adventurerId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<{ opponents: ArenaOpponent[] }>(
    `/arena/opponents?adventurer_id=${adventurerId}&limit=${limit}`, { signal, cache: 'no-store' },
  )
  if (!isRecord(data) || !Array.isArray(data.opponents) || !data.opponents.every(opponentOK)) {
    throw new Error('Unable to read the shadow arena opponents.')
  }
  return data.opponents
}

export async function freezeArenaSnapshot(adventurerId: number): Promise<{ state: ArenaState; serverMessage: string }> {
  if (!isId(adventurerId)) throw new Error('Select an adventurer first.')
  const envelope = await requestEnvelope<unknown>('/arena/freeze', { method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId }) })
  if (!isArenaState(envelope.data)) throw new Error('The server did not return a valid arena state after freezing.')
  return { state: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function challengeArenaOpponent(adventurerId: number, defenderAdventurerId: number): Promise<{ duel: ArenaDuel; serverMessage: string }> {
  if (!isId(adventurerId) || !isId(defenderAdventurerId)) throw new Error('Select a valid challenger and defender.')
  const envelope = await requestEnvelope<unknown>('/arena/challenge', {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId, defender_adventurer_id: defenderAdventurerId }),
  })
  if (!isArenaDuel(envelope.data)) throw new Error('The server did not return a valid duel report.')
  return { duel: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function fetchArenaDuel(duelId: number, signal?: AbortSignal): Promise<ArenaDuel> {
  if (!isId(duelId)) throw new Error('A valid duel ID is required.')
  const data = await apiRequest<ArenaDuel>(`/arena/duel/${duelId}`, { signal, cache: 'no-store' })
  if (!isArenaDuel(data)) throw new Error('Unable to read the duel report.')
  return data
}

export async function fetchArenaLeaderboard(options: {
  adventurerId?: number | null; segment?: string; limit?: number; signal?: AbortSignal
} = {}): Promise<ArenaStandings> {
  const query = new URLSearchParams({ limit: String(options.limit ?? 50) })
  if (options.segment) query.set('segment', options.segment)
  if (options.adventurerId != null && isId(options.adventurerId)) query.set('adventurer_id', String(options.adventurerId))
  const data = await apiRequest<ArenaStandings>(`/arena/leaderboard?${query}`, { signal: options.signal, cache: 'no-store' })
  if (!standingsOK(data)) throw new Error('Unable to read the arena leaderboard.')
  return data
}

export async function fetchArenaReplays(limit = 10, signal?: AbortSignal): Promise<ArenaDuel[]> {
  const data = await apiRequest<{ replays: ArenaDuel[] }>(`/arena/replays?limit=${limit}`, { signal, cache: 'no-store' })
  if (!isRecord(data) || !Array.isArray(data.replays) || !data.replays.every(isArenaDuel)) {
    throw new Error('Unable to read the arena replays.')
  }
  return data.replays
}

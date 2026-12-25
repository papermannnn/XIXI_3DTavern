import { apiRequest } from './client'
import { hasOptional, isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/** Guild War contracts from routes.py:4558-4627 and xianxia_guild_war_service.py. */
export interface GuildSeason {
  season_key: string
  status: string
  season_week: number
  season_week_count: number
  starts_at: string
  ends_at: string
  week_key: string
  weeks_remaining: number
  label: string
}

export interface GuildEnrollment {
  joined: boolean
  faction_key: string | null
  faction_name: string | null
  awaiting_assignment: boolean
  joined_at: string | null
}

export interface GuildFaction {
  key: string
  name: string
  member_count: number
  active_count: number
  capped_power: number
  total_power: number
  person_ratio: number
  power_ratio: number
  weighted_index: number
  weekly_winner: boolean
  compensation: { next_pick: boolean; note: string }
}

export interface GuildSnakeEntry {
  adventurer_id: number
  name: string
  faction_key: string
  power: number
}

export interface GuildBalance {
  week_key: string
  computed_at: string
  person_weight: number
  power_weight: number
  power_cap: number
  weaker_faction: string | null
  next_pick_faction: string | null
  snake_order: GuildSnakeEntry[]
}

export interface GuildLeaderboardRow {
  position: number
  adventurer_id: number
  name: string
  faction_key: string
  faction_name: string
  power: number
  activity_count: number
}

export interface GuildLeaderboard {
  week_key: string
  rows: GuildLeaderboardRow[]
  my_position: number | null
  my_activity_count: number
}

export interface GuildAwardTask {
  name: string
  spirit_stones: number
  materials: { name: string; quantity: number }[]
  requirement: string
}

export interface GuildAwardBlocker {
  code: string
  message: string
}

export interface GuildAwards {
  last_week_key: string | null
  winner_faction: string | null
  winner_faction_name: string | null
  task: GuildAwardTask | null
  claimable: boolean
  claimed: boolean
  claimed_at: string | null
  blockers: GuildAwardBlocker[]
}

export interface GuildHistoryRow {
  season_key: string
  status: string
  winner_faction: string | null
  winner_faction_name: string | null
  starts_at: string
  ends_at: string
}

export interface GuildWarState {
  enabled: boolean
  season: GuildSeason | null
  enrollment: GuildEnrollment | null
  factions: GuildFaction[]
  balance: GuildBalance | null
  leaderboard: GuildLeaderboard
  awards: GuildAwards | null
  history: GuildHistoryRow[]
  admin?: unknown
}

export interface GuildJoinReceipt {
  joined: boolean
  already_joined: boolean
  awaiting_assignment: boolean
  faction_key: string | null
  faction_name: string | null
  season_key: string
  adventurer_id: number
  joined_at: string
}

export interface GuildAwardReceipt {
  claimed: boolean
  already_claimed: boolean
  claimed_at: string | null
  week_key?: string
  season_key?: string
  task_key?: string
  spirit_stones?: number
  materials?: { name: string; quantity: number }[]
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const materialOK = (value: unknown): value is { name: string; quantity: number } =>
  isRecord(value) && isText(value.name) && isInt(value.quantity)
const materialsOK = (value: unknown): value is { name: string; quantity: number }[] =>
  Array.isArray(value) && value.every(materialOK)

const seasonOK = (value: unknown): value is GuildSeason =>
  isRecord(value) && isText(value.season_key) && isText(value.status)
  && isInt(value.season_week) && isInt(value.season_week_count)
  && isText(value.starts_at) && isText(value.ends_at) && isText(value.week_key)
  && isInt(value.weeks_remaining) && isText(value.label)

const enrollmentOK = (value: unknown): value is GuildEnrollment =>
  isRecord(value) && typeof value.joined === 'boolean'
  && nullableText(value.faction_key) && nullableText(value.faction_name)
  && typeof value.awaiting_assignment === 'boolean' && nullableText(value.joined_at)

const factionOK = (value: unknown): value is GuildFaction =>
  isRecord(value) && isText(value.key) && isText(value.name)
  && isInt(value.member_count) && isInt(value.active_count)
  && isInt(value.capped_power) && isInt(value.total_power)
  && isNum(value.person_ratio) && isNum(value.power_ratio) && isNum(value.weighted_index)
  && typeof value.weekly_winner === 'boolean'
  && isRecord(value.compensation) && typeof value.compensation.next_pick === 'boolean'
  && typeof value.compensation.note === 'string'

const snakeEntryOK = (value: unknown): value is GuildSnakeEntry =>
  isRecord(value) && isId(value.adventurer_id) && isText(value.name)
  && typeof value.faction_key === 'string' && isInt(value.power)

const balanceOK = (value: unknown): value is GuildBalance =>
  isRecord(value) && isText(value.week_key) && isText(value.computed_at)
  && isInt(value.person_weight) && isInt(value.power_weight) && isInt(value.power_cap)
  && nullableText(value.weaker_faction) && nullableText(value.next_pick_faction)
  && Array.isArray(value.snake_order) && value.snake_order.every(snakeEntryOK)

const leaderboardRowOK = (value: unknown): value is GuildLeaderboardRow =>
  isRecord(value) && isInt(value.position) && isId(value.adventurer_id) && isText(value.name)
  && typeof value.faction_key === 'string' && typeof value.faction_name === 'string'
  && isInt(value.power) && isInt(value.activity_count)

const leaderboardOK = (value: unknown): value is GuildLeaderboard =>
  isRecord(value) && isText(value.week_key)
  && Array.isArray(value.rows) && value.rows.every(leaderboardRowOK)
  && (value.my_position === null || isInt(value.my_position))
  && isInt(value.my_activity_count)

const awardTaskOK = (value: unknown): value is GuildAwardTask =>
  isRecord(value) && isText(value.name) && isInt(value.spirit_stones)
  && materialsOK(value.materials) && isText(value.requirement)

const awardBlockerOK = (value: unknown): value is GuildAwardBlocker =>
  isRecord(value) && isText(value.code) && isText(value.message)

const awardsOK = (value: unknown): value is GuildAwards =>
  isRecord(value) && nullableText(value.last_week_key)
  && nullableText(value.winner_faction) && nullableText(value.winner_faction_name)
  && (value.task === null || awardTaskOK(value.task))
  && typeof value.claimable === 'boolean' && typeof value.claimed === 'boolean'
  && nullableText(value.claimed_at)
  && Array.isArray(value.blockers) && value.blockers.every(awardBlockerOK)

const historyRowOK = (value: unknown): value is GuildHistoryRow =>
  isRecord(value) && isText(value.season_key) && isText(value.status)
  && nullableText(value.winner_faction) && nullableText(value.winner_faction_name)
  && isText(value.starts_at) && isText(value.ends_at)

export function isGuildState(value: unknown): value is GuildWarState {
  return isRecord(value) && typeof value.enabled === 'boolean'
    && (value.season === null || seasonOK(value.season))
    && (value.enrollment === null || enrollmentOK(value.enrollment))
    && Array.isArray(value.factions) && value.factions.every(factionOK)
    && (value.balance === null || balanceOK(value.balance))
    && leaderboardOK(value.leaderboard)
    && (value.awards === null || awardsOK(value.awards))
    && Array.isArray(value.history) && value.history.every(historyRowOK)
    && hasOptional(value, 'admin', entry => entry === null || isRecord(entry))
}

export function isGuildJoinReceipt(value: unknown): value is GuildJoinReceipt {
  return isRecord(value) && typeof value.joined === 'boolean'
    && typeof value.already_joined === 'boolean' && typeof value.awaiting_assignment === 'boolean'
    && nullableText(value.faction_key) && nullableText(value.faction_name)
    && isText(value.season_key) && isId(value.adventurer_id) && isText(value.joined_at)
}

export function isGuildAwardReceipt(value: unknown): value is GuildAwardReceipt {
  return isRecord(value) && value.claimed === true
    && typeof value.already_claimed === 'boolean' && nullableText(value.claimed_at)
    && hasOptional(value, 'week_key', isText)
    && hasOptional(value, 'season_key', isText)
    && hasOptional(value, 'task_key', isText)
    && hasOptional(value, 'spirit_stones', isInt)
    && hasOptional(value, 'materials', materialsOK)
}

function statePath(adventurerId?: number | null) {
  return adventurerId != null && isId(adventurerId) ? `/guild/state?adventurer_id=${adventurerId}` : '/guild/state'
}

export async function fetchGuildState(adventurerId?: number | null, signal?: AbortSignal): Promise<GuildWarState> {
  const data = await apiRequest<GuildWarState>(statePath(adventurerId), { signal, cache: 'no-store' })
  if (!isGuildState(data)) throw new Error('Unable to read the guild war state.')
  return data
}

export async function joinGuild(adventurerId: number): Promise<{ receipt: GuildJoinReceipt; serverMessage: string }> {
  if (!isId(adventurerId)) throw new Error('Select an adventurer first.')
  const envelope = await requestEnvelope<unknown>('/guild/join', {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId }),
  })
  if (!isGuildJoinReceipt(envelope.data)) throw new Error('Unable to read the guild enrolment receipt.')
  return { receipt: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function claimGuildAward(adventurerId: number): Promise<{ receipt: GuildAwardReceipt; serverMessage: string }> {
  if (!isId(adventurerId)) throw new Error('Select an adventurer first.')
  const envelope = await requestEnvelope<unknown>('/guild/award/claim', {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId }),
  })
  if (!isGuildAwardReceipt(envelope.data)) throw new Error('Unable to read the guild award receipt.')
  return { receipt: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

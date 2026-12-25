import { apiRequest } from './client'
import { hasOptional, isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/**
 * Sect contracts from routes_sect.py and the xianxia_sect_* services.
 * Copy, names, reasons and notes are rendered verbatim; nothing here invents fallbacks.
 */

const isStr = (value: unknown): value is string => typeof value === 'string'
const isBool = (value: unknown): value is boolean => typeof value === 'boolean'
const nullableText = (value: unknown): value is string | null => value === null || isStr(value)
const nullableId = (value: unknown): value is number | null => value === null || isId(value)
const nullableInt = (value: unknown): value is number | null => value === null || isInt(value)
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isStr)
const isStringListMap = (value: unknown): value is Record<string, string[]> =>
  isRecord(value) && Object.keys(value).every(key => isTextList(value[key]))
const isNumberMap = (value: unknown): value is Record<string, number> =>
  isRecord(value) && Object.keys(value).every(key => isNum(value[key]))

function serverMessageOf(message: string): string {
  return message && message !== 'success' ? message : ''
}

// ── Shared payload pieces ────────────────────────────────────────────────────

export interface SectFaction {
  key: string
  name: string
  world_name: string
  contribution_label: string
}

const factionOK = (value: unknown): value is SectFaction =>
  isRecord(value) && isText(value.key) && isText(value.name)
  && isText(value.world_name) && isText(value.contribution_label)

export interface SectRankCapability {
  rank_key?: string
  available?: boolean
  name?: string
  description?: string
  exchange_discount_pct?: number
  note?: string
}

const capabilityOK = (value: unknown): value is SectRankCapability =>
  isRecord(value)
  && hasOptional(value, 'rank_key', isStr)
  && hasOptional(value, 'available', isBool)
  && hasOptional(value, 'name', isStr)
  && hasOptional(value, 'description', isStr)
  && hasOptional(value, 'exchange_discount_pct', isNum)
  && hasOptional(value, 'note', isStr)

export interface SectStateCapability extends SectRankCapability {
  note: string
}

const stateCapabilityOK = (value: unknown): value is SectStateCapability =>
  capabilityOK(value) && isRecord(value) && isStr(value.note)

export interface SectRank {
  key: string
  name: string
  order: number
  realm_key: string
  min_level: number
  min_stage: number
  min_contribution: number
  implemented: boolean
  planned: boolean
  privileges: string[]
  capability: SectRankCapability
}

const rankOK = (value: unknown): value is SectRank =>
  isRecord(value) && isText(value.key) && isText(value.name) && isInt(value.order)
  && isText(value.realm_key) && isNum(value.min_level) && isNum(value.min_stage)
  && isNum(value.min_contribution) && isBool(value.implemented) && isBool(value.planned)
  && isTextList(value.privileges) && capabilityOK(value.capability)

export interface SectEligibility {
  level: number
  realm_key: string
  stage_index: number
  level_ok: boolean
  realm_ok: boolean
  contribution_ok: boolean
  eligible: boolean
  reasons: string[]
}

const eligibilityOK = (value: unknown): value is SectEligibility =>
  isRecord(value) && isNum(value.level) && isText(value.realm_key) && isInt(value.stage_index)
  && isBool(value.level_ok) && isBool(value.realm_ok) && isBool(value.contribution_ok)
  && isBool(value.eligible) && isTextList(value.reasons)

export interface SectLadderRank extends SectRank {
  current: boolean
  reached: boolean
  eligibility: SectEligibility | null
}

const ladderRankOK = (value: unknown): value is SectLadderRank =>
  rankOK(value) && isRecord(value) && isBool(value.current) && isBool(value.reached)
  && (value.eligibility === null || eligibilityOK(value.eligibility))

export interface SectMembership {
  faction_key: string
  rank_key: string
  status: string
  joined_at: string | null
  contribution: number
  weekly_contribution: number
  week_key: string
  last_promoted_at: string | null
}

const membershipOK = (value: unknown): value is SectMembership =>
  isRecord(value) && isText(value.faction_key) && isText(value.rank_key) && isText(value.status)
  && nullableText(value.joined_at) && isNum(value.contribution) && isNum(value.weekly_contribution)
  && isStr(value.week_key) && nullableText(value.last_promoted_at)

export interface SectContributionSource {
  key: string
  label: string
  source_types?: string[]
}

const contributionSourceOK = (value: unknown): value is SectContributionSource =>
  isRecord(value) && isText(value.key) && isText(value.label)
  && hasOptional(value, 'source_types', isTextList)

export interface SectContribution {
  label: string
  balance: number
  total: number
  sect_total: number
  weekly: number
  week_key: string
  sources: SectContributionSource[]
}

const contributionOK = (value: unknown): value is SectContribution =>
  isRecord(value) && isText(value.label) && isNum(value.balance) && isNum(value.total)
  && isNum(value.sect_total) && isNum(value.weekly) && isText(value.week_key)
  && Array.isArray(value.sources) && value.sources.every(contributionSourceOK)

export interface SectAuthority {
  implemented: boolean
  planned_actions: string[]
  available_actions: string[]
  declared_privileges: string[]
  note: string
}

const authorityOK = (value: unknown): value is SectAuthority =>
  isRecord(value) && isBool(value.implemented) && isTextList(value.planned_actions)
  && isTextList(value.available_actions) && isTextList(value.declared_privileges) && isStr(value.note)

export interface SectJoinInfo {
  rank_key: string
  min_level: number
  ritual_name?: string
  ritual_text?: string
}

const joinInfoOK = (value: unknown): value is SectJoinInfo =>
  isRecord(value) && isText(value.rank_key) && isNum(value.min_level)
  && hasOptional(value, 'ritual_name', isStr) && hasOptional(value, 'ritual_text', isStr)

export interface SectStamina {
  current: number
  max: number
}

const staminaOK = (value: unknown): value is SectStamina =>
  isRecord(value) && isNum(value.current) && isNum(value.max)

export interface SectRankStipend {
  daily: number
  note: string
}

export interface SectState {
  faction: SectFaction
  joined: boolean
  level: number
  stamina: SectStamina
  membership: SectMembership | null
  rank: SectRank | null
  rank_frozen: boolean
  next_rank: SectRank | null
  next_eligibility: SectEligibility | null
  rank_ladder: SectLadderRank[]
  rank_stipend: SectRankStipend
  privileges: string[]
  rank_capability: SectStateCapability
  authority: SectAuthority
  join: SectJoinInfo
  contribution: SectContribution
  rebirth_subsidy: Record<string, unknown>
}

export function isSectState(value: unknown): value is SectState {
  return isRecord(value)
    && factionOK(value.faction)
    && isBool(value.joined) && isNum(value.level) && staminaOK(value.stamina)
    && (value.membership === null || membershipOK(value.membership))
    && (value.rank === null || rankOK(value.rank))
    && isBool(value.rank_frozen)
    && (value.next_rank === null || rankOK(value.next_rank))
    && (value.next_eligibility === null || eligibilityOK(value.next_eligibility))
    && Array.isArray(value.rank_ladder) && value.rank_ladder.every(ladderRankOK)
    && isRecord(value.rank_stipend) && isNum(value.rank_stipend.daily) && isStr(value.rank_stipend.note)
    && isTextList(value.privileges)
    && stateCapabilityOK(value.rank_capability)
    && authorityOK(value.authority)
    && joinInfoOK(value.join)
    && contributionOK(value.contribution)
    && isRecord(value.rebirth_subsidy)
}

// ── State / join / promote ───────────────────────────────────────────────────

/** GET /sect/<adv_id>. Not a pure read: the backend lazily grants the daily rank stipend (once per day). */
export async function fetchSectState(advId: number, signal?: AbortSignal): Promise<SectState> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<unknown>(`/sect/${advId}`, { signal, cache: 'no-store' })
  if (!isSectState(data)) throw new Error('Unable to read the sect state.')
  return data
}

export interface SectJoinReceipt {
  state: SectState
  joined_now: boolean
  serverMessage: string
}

export async function joinSect(advId: number): Promise<SectJoinReceipt> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  const envelope = await requestEnvelope<unknown>(`/sect/${advId}/join`, { method: 'POST' })
  const data = envelope.data
  if (!isRecord(data) || !isSectState(data) || !isBool(data.joined_now)) {
    throw new Error('The server did not return a valid sect state.')
  }
  return { state: data, joined_now: data.joined_now, serverMessage: serverMessageOf(envelope.message) }
}

export interface SectPromoteReceipt {
  state: SectState
  promoted_to: string
  serverMessage: string
}

export async function promoteSect(advId: number, targetRankKey?: string): Promise<SectPromoteReceipt> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  if (targetRankKey !== undefined && !isText(targetRankKey)) throw new Error('Select a rank to promote to first.')
  const body = targetRankKey ? { target_rank_key: targetRankKey } : {}
  const envelope = await requestEnvelope<unknown>(`/sect/${advId}/promote`, {
    method: 'POST', body: JSON.stringify(body),
  })
  const data = envelope.data
  if (!isRecord(data) || !isSectState(data) || !isText(data.promoted_to)) {
    throw new Error('The server did not return a valid promotion result.')
  }
  return { state: data, promoted_to: data.promoted_to, serverMessage: serverMessageOf(envelope.message) }
}

// ── Contributions ────────────────────────────────────────────────────────────

export interface SectWeeklySource {
  key: string
  label: string
  amount: number
  source_types?: string[]
  unmapped?: boolean
}

const weeklySourceOK = (value: unknown): value is SectWeeklySource =>
  isRecord(value) && isText(value.key) && isText(value.label) && isNum(value.amount)
  && hasOptional(value, 'source_types', isTextList) && hasOptional(value, 'unmapped', isBool)

export interface SectContributions {
  faction: SectFaction
  joined: boolean
  membership: SectMembership | null
  contribution: SectContribution
  rank: SectRank | null
  weekly_position: number | null
  total_position: number | null
  week_key: string
  weekly_sources: SectWeeklySource[]
}

const contributionsOK = (value: unknown): value is SectContributions =>
  isRecord(value) && factionOK(value.faction) && isBool(value.joined)
  && (value.membership === null || membershipOK(value.membership))
  && contributionOK(value.contribution)
  && (value.rank === null || rankOK(value.rank))
  && nullableInt(value.weekly_position) && nullableInt(value.total_position)
  && isText(value.week_key)
  && Array.isArray(value.weekly_sources) && value.weekly_sources.every(weeklySourceOK)

export async function fetchSectContributions(advId: number, signal?: AbortSignal): Promise<SectContributions> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<unknown>(`/sect/${advId}/contributions`, { signal, cache: 'no-store' })
  if (!contributionsOK(data)) throw new Error('Unable to read the sect contributions.')
  return data
}

// ── Rankings ─────────────────────────────────────────────────────────────────

export interface SectLastWeekRow {
  position: number
  adventurer_id: number
  name: string
  contribution: number
  spirit_stone_reward: number
}

export interface SectRankingRow {
  position: number
  adventurer_id: number
  name: string
  rank_key: string
  rank_name: string
  contribution: number
  total_contribution: number
}

export interface SectRankings {
  faction: SectFaction
  week_key: string
  last_week_key: string
  last_week: SectLastWeekRow[]
  weekly: SectRankingRow[]
  total: SectRankingRow[]
}

const lastWeekRowOK = (value: unknown): value is SectLastWeekRow =>
  isRecord(value) && isInt(value.position) && isId(value.adventurer_id) && isStr(value.name)
  && isNum(value.contribution) && isNum(value.spirit_stone_reward)

const rankingRowOK = (value: unknown): value is SectRankingRow =>
  isRecord(value) && isInt(value.position) && isId(value.adventurer_id) && isStr(value.name)
  && isText(value.rank_key) && isText(value.rank_name)
  && isNum(value.contribution) && isNum(value.total_contribution)

const rankingsOK = (value: unknown): value is SectRankings =>
  isRecord(value) && factionOK(value.faction) && isText(value.week_key) && isStr(value.last_week_key)
  && Array.isArray(value.last_week) && value.last_week.every(lastWeekRowOK)
  && Array.isArray(value.weekly) && value.weekly.every(rankingRowOK)
  && Array.isArray(value.total) && value.total.every(rankingRowOK)

export async function fetchSectRankings(limit = 50, signal?: AbortSignal): Promise<SectRankings> {
  if (!isInt(limit) || limit < 1) throw new Error('Invalid ranking limit.')
  const data = await apiRequest<unknown>(`/sect/rankings?limit=${limit}`, { signal, cache: 'no-store' })
  if (!rankingsOK(data)) throw new Error('Unable to read the sect rankings.')
  return data
}

// ── Co-build buildings ───────────────────────────────────────────────────────

export interface SectBuildingProgress {
  points: number
  required: number
  percent: number
  max_level: number
  at_max_level: boolean
}

export interface SectBuildingNextLevel {
  level: number
  label: string
  required_points: number
  unlocks: Record<string, string[]>
  beast_tier_cap?: number
}

export interface SectBuildingHelp {
  stamina_per_help: number
  points_per_help: number
}

export interface SectBuilding {
  key: string
  name: string
  icon: string
  order: number
  description: string
  level: number
  max_level: number
  status: string
  level_label: string
  unlocks: Record<string, string[]>
  progress: SectBuildingProgress
  next_level: SectBuildingNextLevel | null
  help: SectBuildingHelp
  material_values: Record<string, number>
  last_upgraded_at: string | null
  beast_tier_cap?: number
}

const progressOK = (value: unknown): value is SectBuildingProgress =>
  isRecord(value) && isNum(value.points) && isNum(value.required) && isNum(value.percent)
  && isInt(value.max_level) && isBool(value.at_max_level)

const nextLevelOK = (value: unknown): value is SectBuildingNextLevel =>
  isRecord(value) && isNum(value.level) && isStr(value.label) && isNum(value.required_points)
  && isStringListMap(value.unlocks) && hasOptional(value, 'beast_tier_cap', isNum)

const helpOK = (value: unknown): value is SectBuildingHelp =>
  isRecord(value) && isNum(value.stamina_per_help) && isNum(value.points_per_help)

export function isSectBuilding(value: unknown): value is SectBuilding {
  return isRecord(value) && isText(value.key) && isText(value.name) && isStr(value.icon)
    && isInt(value.order) && isStr(value.description) && isNum(value.level) && isNum(value.max_level)
    && isText(value.status) && isStr(value.level_label) && isStringListMap(value.unlocks)
    && progressOK(value.progress) && (value.next_level === null || nextLevelOK(value.next_level))
    && helpOK(value.help) && isNumberMap(value.material_values)
    && nullableText(value.last_upgraded_at) && hasOptional(value, 'beast_tier_cap', isNum)
}

export interface SectBuildingsPayload {
  faction: SectFaction
  joined: boolean
  labor: SectBuildingHelp
  buildings: SectBuilding[]
}

const buildingsOK = (value: unknown): value is SectBuildingsPayload =>
  isRecord(value) && factionOK(value.faction) && isBool(value.joined) && helpOK(value.labor)
  && Array.isArray(value.buildings) && value.buildings.every(isSectBuilding)

export async function fetchSectBuildings(advId: number, signal?: AbortSignal): Promise<SectBuildingsPayload> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<unknown>(`/sect/${advId}/buildings`, { signal, cache: 'no-store' })
  if (!buildingsOK(data)) throw new Error('Unable to read the sect buildings.')
  return data
}

export interface SectBuildingHelpReceipt {
  building: SectBuilding | null
  upgraded_to: number | null
  adventurer_stamina: number
  contribution_awarded: number
  serverMessage: string
}

export async function helpSectBuilding(advId: number, buildingKey: string): Promise<SectBuildingHelpReceipt> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  if (!isText(buildingKey)) throw new Error('Select a sect building first.')
  const envelope = await requestEnvelope<unknown>(
    `/sect/${advId}/buildings/${encodeURIComponent(buildingKey)}/help`, { method: 'POST' },
  )
  const data = envelope.data
  if (!isRecord(data)) throw new Error('The server did not return a valid co-build result.')
  const { building, upgraded_to, adventurer_stamina, contribution_awarded } = data
  if (!(building === null || isSectBuilding(building)) || !nullableInt(upgraded_to)
    || !isNum(adventurer_stamina) || !isNum(contribution_awarded)) {
    throw new Error('The server did not return a valid co-build result.')
  }
  return {
    building, upgraded_to, adventurer_stamina, contribution_awarded,
    serverMessage: serverMessageOf(envelope.message),
  }
}

export interface SectBuildingDonateReceipt {
  building: SectBuilding | null
  upgraded_to: number | null
  material_balance: number
  contribution_awarded: number
  serverMessage: string
}

export async function donateSectBuilding(
  advId: number, buildingKey: string, materialName: string, amount: number,
): Promise<SectBuildingDonateReceipt> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  if (!isText(buildingKey)) throw new Error('Select a sect building first.')
  if (!isText(materialName)) throw new Error('Select a material first.')
  if (!isInt(amount) || amount <= 0) throw new Error('Enter a whole number of materials greater than zero.')
  const envelope = await requestEnvelope<unknown>(
    `/sect/${advId}/buildings/${encodeURIComponent(buildingKey)}/donate`,
    { method: 'POST', body: JSON.stringify({ material_name: materialName, amount }) },
  )
  const data = envelope.data
  if (!isRecord(data)) throw new Error('The server did not return a valid donation result.')
  const { building, upgraded_to, material_balance, contribution_awarded } = data
  if (!(building === null || isSectBuilding(building)) || !nullableInt(upgraded_to)
    || !isNum(material_balance) || !isNum(contribution_awarded)) {
    throw new Error('The server did not return a valid donation result.')
  }
  return {
    building, upgraded_to, material_balance, contribution_awarded,
    serverMessage: serverMessageOf(envelope.message),
  }
}

// ── Bulletin ─────────────────────────────────────────────────────────────────

export interface SectBulletinCategory {
  key: string
  name: string
  order: number
}

export interface SectBulletinPost {
  id: number
  category_key: string
  category_name: string
  title: string
  body: string
  author_name: string
  source: string
  is_pinned: boolean
  is_active: boolean
  reply_count: number
  flower_count: number
  flowered: boolean
  created_at: string | null
}

export interface SectBulletinReply {
  id: number
  content: string
  adventurer_id: number | null
  adventurer_name: string
  created_at: string | null
}

export interface SectBulletinPostDetail extends SectBulletinPost {
  replies: SectBulletinReply[]
}

export interface SectBulletinList {
  faction: SectFaction
  categories: SectBulletinCategory[]
  posts: SectBulletinPost[]
}

const categoryOK = (value: unknown): value is SectBulletinCategory =>
  isRecord(value) && isText(value.key) && isText(value.name) && isInt(value.order)

const postOK = (value: unknown): value is SectBulletinPost =>
  isRecord(value) && isId(value.id) && isText(value.category_key) && isText(value.category_name)
  && isText(value.title) && isStr(value.body) && isStr(value.author_name) && isText(value.source)
  && isBool(value.is_pinned) && isBool(value.is_active) && isInt(value.reply_count)
  && isInt(value.flower_count) && isBool(value.flowered) && nullableText(value.created_at)

const replyOK = (value: unknown): value is SectBulletinReply =>
  isRecord(value) && isId(value.id) && isText(value.content) && nullableId(value.adventurer_id)
  && isStr(value.adventurer_name) && nullableText(value.created_at)

const bulletinListOK = (value: unknown): value is SectBulletinList =>
  isRecord(value) && factionOK(value.faction)
  && Array.isArray(value.categories) && value.categories.every(categoryOK)
  && Array.isArray(value.posts) && value.posts.every(postOK)

const postDetailOK = (value: unknown): value is SectBulletinPostDetail =>
  postOK(value) && isRecord(value) && Array.isArray(value.replies) && value.replies.every(replyOK)

export async function fetchSectBulletin(category?: string, signal?: AbortSignal): Promise<SectBulletinList> {
  const query = new URLSearchParams()
  if (category !== undefined && category !== '') {
    if (!isText(category)) throw new Error('Select a bulletin category first.')
    query.set('category', category)
  }
  query.set('limit', '50')
  const data = await apiRequest<unknown>(`/sect/bulletin?${query.toString()}`, { signal, cache: 'no-store' })
  if (!bulletinListOK(data)) throw new Error('Unable to read the sect bulletin.')
  return data
}

export async function fetchSectBulletinPost(postId: number, signal?: AbortSignal): Promise<SectBulletinPostDetail> {
  if (!isId(postId)) throw new Error('Select a bulletin post first.')
  const data = await apiRequest<unknown>(`/sect/bulletin/${postId}`, { signal, cache: 'no-store' })
  if (!postDetailOK(data)) throw new Error('Unable to read the bulletin post.')
  return data
}

export async function replySectPost(
  postId: number, content: string, adventurerId: number,
): Promise<{ post: SectBulletinPostDetail; serverMessage: string }> {
  if (!isId(postId)) throw new Error('Select a bulletin post first.')
  if (!isId(adventurerId)) throw new Error('Select an adventurer first.')
  const text = typeof content === 'string' ? content.trim() : ''
  if (!text) throw new Error('Write a reply first.')
  if (text.length > 300) throw new Error('Replies are limited to 300 characters.')
  const envelope = await requestEnvelope<unknown>(`/sect/bulletin/${postId}/replies`, {
    method: 'POST', body: JSON.stringify({ content: text, adventurer_id: adventurerId }),
  })
  if (!postDetailOK(envelope.data)) throw new Error('The server did not return a valid bulletin post.')
  return { post: envelope.data, serverMessage: serverMessageOf(envelope.message) }
}

export interface SectFlowerOutcome {
  post_id: number
  flower_count: number
  flowered: boolean
  serverMessage: string
}

export async function flowerSectPost(postId: number): Promise<SectFlowerOutcome> {
  if (!isId(postId)) throw new Error('Select a bulletin post first.')
  const envelope = await requestEnvelope<unknown>(`/sect/bulletin/${postId}/flowers`, { method: 'POST' })
  const data = envelope.data
  if (!isRecord(data) || !isId(data.post_id) || !isInt(data.flower_count) || !isBool(data.flowered)) {
    throw new Error('The server did not return a valid flower result.')
  }
  return {
    post_id: data.post_id, flower_count: data.flower_count, flowered: data.flowered,
    serverMessage: serverMessageOf(envelope.message),
  }
}

// ── Exchange ─────────────────────────────────────────────────────────────────

export interface SectExchangeEntitlement {
  available: boolean
  reasons: string[]
  currency: string
  base_cost: number
  discount_pct: number
  cost: number
  contribution_balance: number
  spirit_stone_balance: number
  building_level: number
}

const entitlementOK = (value: unknown): value is SectExchangeEntitlement =>
  isRecord(value) && isBool(value.available) && isTextList(value.reasons) && isText(value.currency)
  && isNum(value.base_cost) && isNum(value.discount_pct) && isNum(value.cost)
  && isNum(value.contribution_balance) && isNum(value.spirit_stone_balance) && isNum(value.building_level)

export interface SectExchangeEntry {
  key: string
  kind: string
  ref: string
  name: string
  description: string
  base_cost: number
  discount_pct: number
  cost: number
  currency: string
  currency_label: string
  min_rank_key: string
  building_key: string
  building_level: number
  quantity: number
  daily_limit: number
  weekly_limit: number
  daily_purchased?: number
  weekly_purchased?: number
  entitlement: SectExchangeEntitlement
}

const exchangeEntryOK = (value: unknown): value is SectExchangeEntry =>
  isRecord(value) && isText(value.key) && isText(value.kind) && isStr(value.ref) && isText(value.name)
  && isStr(value.description) && isNum(value.base_cost) && isNum(value.discount_pct) && isNum(value.cost)
  && isText(value.currency) && isText(value.currency_label) && isStr(value.min_rank_key)
  && isStr(value.building_key) && isNum(value.building_level) && isNum(value.quantity)
  && isNum(value.daily_limit) && isNum(value.weekly_limit)
  && hasOptional(value, 'daily_purchased', isInt) && hasOptional(value, 'weekly_purchased', isInt)
  && entitlementOK(value.entitlement)

export interface SectExchangeCatalog {
  faction: SectFaction
  joined: boolean
  currency: string
  entries: SectExchangeEntry[]
}

const exchangeCatalogOK = (value: unknown): value is SectExchangeCatalog =>
  isRecord(value) && factionOK(value.faction) && isBool(value.joined) && isText(value.currency)
  && Array.isArray(value.entries) && value.entries.every(exchangeEntryOK)

export async function fetchSectExchange(advId: number, signal?: AbortSignal): Promise<SectExchangeCatalog> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<unknown>(`/sect/${advId}/exchange`, { signal, cache: 'no-store' })
  if (!exchangeCatalogOK(data)) throw new Error('Unable to read the sect exchange.')
  return data
}

export interface SectExchangeReceipt {
  entry_key: string
  name: string
  base_cost: number
  discount_pct: number
  cost: number
  currency: string
  granted: Record<string, unknown> | null
  contribution_balance: number
  spirit_stone_balance: number
}

export type SectExchangeOutcome = SectExchangeReceipt & { serverMessage: string }

export async function exchangeSectEntry(advId: number, entryKey: string): Promise<SectExchangeOutcome> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  if (!isText(entryKey)) throw new Error('Select an exchange entry first.')
  const envelope = await requestEnvelope<unknown>(`/sect/${advId}/exchange`, {
    method: 'POST', body: JSON.stringify({ entry_key: entryKey }),
  })
  const data = envelope.data
  if (!isRecord(data)) throw new Error('The server did not return a valid exchange receipt.')
  const {
    entry_key, name, base_cost, discount_pct, cost, currency, granted,
    contribution_balance, spirit_stone_balance,
  } = data
  if (!isText(entry_key) || !isText(name) || !isNum(base_cost) || !isNum(discount_pct) || !isNum(cost)
    || !isText(currency) || !(granted === null || isRecord(granted))
    || !isNum(contribution_balance) || !isNum(spirit_stone_balance)) {
    throw new Error('The server did not return a valid exchange receipt.')
  }
  return {
    entry_key, name, base_cost, discount_pct, cost, currency, granted,
    contribution_balance, spirit_stone_balance, serverMessage: serverMessageOf(envelope.message),
  }
}

// ── Titles / breakthrough gifts ──────────────────────────────────────────────

export interface SectTitle {
  code: string
  name: string
  description: string
  frame_key: string
  is_available: boolean
  condition: string
  progress_current: number
  progress_required: number
  title_id: number | null
  active: boolean
}

export interface SectTitlesPayload {
  faction: SectFaction
  joined: boolean
  realm_key: string
  rank_key: string | null
  titles: SectTitle[]
}

const sectTitleOK = (value: unknown): value is SectTitle =>
  isRecord(value) && isText(value.code) && isText(value.name) && isStr(value.description)
  && isText(value.frame_key) && isBool(value.is_available) && isStr(value.condition)
  && isNum(value.progress_current) && isNum(value.progress_required)
  && nullableId(value.title_id) && isBool(value.active)

const titlesPayloadOK = (value: unknown): value is SectTitlesPayload =>
  isRecord(value) && factionOK(value.faction) && isBool(value.joined) && isText(value.realm_key)
  && nullableText(value.rank_key) && Array.isArray(value.titles) && value.titles.every(sectTitleOK)

export async function fetchSectTitles(advId: number, signal?: AbortSignal): Promise<SectTitlesPayload> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<unknown>(`/sect/${advId}/titles`, { signal, cache: 'no-store' })
  if (!titlesPayloadOK(data)) throw new Error('Unable to read the sect titles.')
  return data
}

export interface SectBreakthroughGift {
  realm_key: string
  crossed_realm_label: string | null
  entered_realm_label: string | null
  narrative: string | null
  reward: Record<string, unknown> | null
  at: string | null
  title_code: string | null
  title_id: number | null
  title_name: string | null
  title_worn: boolean
}

export interface SectBreakthroughGifts {
  adventurer_id: number
  name: string
  gifts: SectBreakthroughGift[]
}

const giftOK = (value: unknown): value is SectBreakthroughGift =>
  isRecord(value) && isText(value.realm_key) && nullableText(value.crossed_realm_label)
  && nullableText(value.entered_realm_label) && nullableText(value.narrative)
  && (value.reward === null || isRecord(value.reward)) && nullableText(value.at)
  && nullableText(value.title_code) && nullableId(value.title_id) && nullableText(value.title_name)
  && isBool(value.title_worn)

const giftsPayloadOK = (value: unknown): value is SectBreakthroughGifts =>
  isRecord(value) && isId(value.adventurer_id) && isText(value.name)
  && Array.isArray(value.gifts) && value.gifts.every(giftOK)

export async function fetchSectBreakthroughGifts(advId: number, signal?: AbortSignal): Promise<SectBreakthroughGifts> {
  if (!isId(advId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<unknown>(`/sect/${advId}/breakthrough-gifts`, { signal, cache: 'no-store' })
  if (!giftsPayloadOK(data)) throw new Error('Unable to read the breakthrough gifts.')
  return data
}

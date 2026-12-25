import { apiRequest } from './client'
import { hasOptional, isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/**
 * 灵兽园 / 灵宠阁契约（逐条核对 the-backend routes.py:3347-3540 与
 * xianxia_beast_pet_service.py、xianxia_spirit_beast_service.py）。
 *
 * 事实边界：
 * - 后端没有 GET /my/beasts 集合接口；灵宠（随身/寄养）、图鉴与灵苑生态的总览是
 *   GET /my/beast-garden，灵宠阁总览（含 count / showcase_names）是 GET /my/beast-pets。
 * - 「寄养 / 随行」实际走通用装备接口 POST /<adv_id>/unequip 与 /<adv_id>/equip，
 *   灵宠按图鉴标记识别，受独立随行槽约束（不占背包格）。
 * - 灵苑没有 enabled 字段；照看闸为 garden_level >= 1 与 zone.can_nurture，
 *   服务端按「账号 + 生态日」限一处，写后必须重拉。
 * - 育灵 POST /my/beast-garden/cradles 消耗 1 枚灵兽内丹、需要真实共历与灵苑等级，
 *   唤灵 POST /my/beast-garden/cradles/<id>/wake 只是提交异步 generation；
 *   两者都支持最长 80 字符的 idempotency_key，重试必须复用同一个键。
 */
export interface BeastGardenOverview {
  garden_level: number
  tier_cap: number | null
  tier_label: string
}

export interface BeastLifeSummary {
  life_id: string
  status: string
  revision?: number
  temperament?: string
  bond?: string
  focus?: string
  marks?: unknown[]
  capabilities?: unknown[]
  relations?: unknown[]
  memory_count: number
  updated_at?: string | null
}

export interface BeastGardenPet {
  equipment_id: number
  adventurer_id?: number
  adventurer_name?: string
  name: string
  species: string
  beast_key: string
  tier: number
  tier_label: string
  threat: string
  rarity: string
  evolution_stage: number
  origin: string
  element: string
  element_label: string
  source_dungeons: string[]
  source_regions: string[]
  carry_bonus_pct?: number
  carry_bonus_text?: string
  location: 'carry' | 'warehouse'
  desc?: string
  life?: BeastLifeSummary | null
  cradle_status?: string | null
}

export interface BeastCarryState {
  adventurer_id: number
  adventurer_name: string
  carried: number
  warehoused: number
  limit: number
}

/** 服务端 beast_root_affinity 的完整对象；不是单一数字。 */
export interface BeastAffinity {
  key: string
  label: string
  modifier: number
  root: string
  root_label: string
  beast_element: string
  beast_element_label: string
}

export interface BeastCodexEntry {
  key: string
  name: string
  tier: number
  tier_label: string
  element: string
  element_label: string
  threat: string
  rarity: string
  dungeons: string[]
  regions: string[]
  affinity: BeastAffinity
  carry_bonus_pct: number
  locked: boolean
  required_tier: number
}

export interface BeastZoneAttitude {
  key: string
  label: string
  stage: number
  progress: number
  next_at: number | null
}

export interface BeastGardenZone {
  key: string
  name: string
  theme: string
  effective_theme: string
  revision: number
  updated_at?: string | null
  state: Record<string, unknown>
  care_count: number
  attitude: BeastZoneAttitude
  my_care: boolean
  can_nurture: boolean
}

export interface BeastGardenCradle {
  id: string
  life_id: string
  source_life_id: string
  request_id?: string
  species_key: string
  status: 'growing' | 'ready' | 'hatched' | 'ended' | string
  hatch_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  pet_name?: string
}

export interface BeastGardenLegacy {
  life_id: string
  name: string
  species_key: string
  memory_count: number
}

export interface BeastGardenEvent {
  id: string
  event_key: string
  ecology_day?: string
  ecology_revision?: number
  status: string
  payload?: Record<string, unknown>
  created_at?: string | null
  rolled_back_at?: string | null
}

export interface BeastGardenPayload {
  adventurer: { id: number; name: string }
  garden: BeastGardenOverview
  pets: BeastGardenPet[]
  carry_states: BeastCarryState[]
  codex: BeastCodexEntry[]
  zones: BeastGardenZone[]
  event: BeastGardenEvent | null
  metrics?: Record<string, unknown>
  cradles: BeastGardenCradle[]
  legacy: BeastGardenLegacy[]
  can_nurture_visitor: boolean
  my_nurtured_zone_key: string
  round_day: string
  round_resets_at: string
}

export interface BeastPetPavilionPayload {
  pets: BeastGardenPet[]
  carry_states: BeastCarryState[]
  garden: BeastGardenOverview
  codex: BeastCodexEntry[]
  count: number
  showcase_names: string[]
}

export interface BeastCradleReceipt {
  cradle: BeastGardenCradle
  pet_name: string
}

export interface BeastGeneration {
  id: string
  life_id: string
  status: string
  intent_kind: string
  intent_text: string
  purpose: string
  cradle_id: string | null
  result: Record<string, unknown> | null
  error_code: string | null
  model_used: string | null
  created_at: string | null
  updated_at: string | null
}

export interface BeastLeaderboardPet {
  equipment_id: number
  name: string
  owner_id: number
  owner_name: string
  species: string
  tier: number
  tier_label: string
  rarity: string
  evolution_stage: number
  origin: string
}

export interface BeastLeaderboardPayload {
  pets: BeastLeaderboardPet[]
  count: number
}

export interface BeastShowcase {
  name: string
  species: string
  tier: number
  tier_label: string
  rarity: string
}

export interface BeastShowcaseReceipt {
  adventurer_id: number
  showcase: BeastShowcase | null
}

export interface BeastReleaseReceipt {
  life_id: string
  name: string
  status: string
}

export interface BeastWriteResult {
  serverMessage: string
  data: Record<string, unknown>
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const stringArray = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string')
const unknownArray = (value: unknown) => Array.isArray(value)
const anyString = (value: unknown) => typeof value === 'string'

const lifeOK = (value: unknown): value is BeastLifeSummary => isRecord(value)
  && isText(value.life_id) && typeof value.status === 'string' && isInt(value.memory_count)
  && hasOptional(value, 'revision', isInt)
  && hasOptional(value, 'temperament', anyString)
  && hasOptional(value, 'bond', anyString)
  && hasOptional(value, 'focus', anyString)
  && hasOptional(value, 'marks', unknownArray)
  && hasOptional(value, 'capabilities', unknownArray)
  && hasOptional(value, 'relations', unknownArray)
  && hasOptional(value, 'updated_at', nullableText)

const petOK = (value: unknown): value is BeastGardenPet => isRecord(value)
  && isId(value.equipment_id) && isText(value.name) && typeof value.species === 'string'
  && typeof value.beast_key === 'string' && isInt(value.tier) && typeof value.tier_label === 'string'
  && typeof value.threat === 'string' && typeof value.rarity === 'string' && isInt(value.evolution_stage)
  && typeof value.origin === 'string' && typeof value.element === 'string' && typeof value.element_label === 'string'
  && stringArray(value.source_dungeons) && stringArray(value.source_regions)
  && (value.location === 'carry' || value.location === 'warehouse')
  && hasOptional(value, 'adventurer_id', isId)
  && hasOptional(value, 'adventurer_name', isText)
  && hasOptional(value, 'carry_bonus_pct', isNum)
  && hasOptional(value, 'carry_bonus_text', anyString)
  && hasOptional(value, 'desc', anyString)
  && (value.life === null || value.life === undefined || lifeOK(value.life))
  && hasOptional(value, 'cradle_status', nullableText)

const carryStateOK = (value: unknown): value is BeastCarryState => isRecord(value)
  && isId(value.adventurer_id) && isText(value.adventurer_name)
  && isInt(value.carried) && isInt(value.warehoused) && isInt(value.limit)

const gardenOverviewOK = (value: unknown): value is BeastGardenOverview => isRecord(value)
  && isInt(value.garden_level)
  && (value.tier_cap === null || isInt(value.tier_cap))
  && typeof value.tier_label === 'string'

const affinityOK = (value: unknown): value is BeastAffinity => isRecord(value)
  && isText(value.key) && isText(value.label) && isNum(value.modifier)
  && anyString(value.root) && anyString(value.root_label)
  && anyString(value.beast_element) && anyString(value.beast_element_label)

const codexOK = (value: unknown): value is BeastCodexEntry => isRecord(value)
  && isText(value.key) && isText(value.name) && isInt(value.tier) && anyString(value.tier_label)
  && anyString(value.element) && anyString(value.element_label)
  && anyString(value.threat) && anyString(value.rarity)
  && stringArray(value.dungeons) && stringArray(value.regions)
  && affinityOK(value.affinity) && isNum(value.carry_bonus_pct)
  && typeof value.locked === 'boolean' && isInt(value.required_tier)

const attitudeOK = (value: unknown): value is BeastZoneAttitude => isRecord(value)
  && isText(value.key) && anyString(value.label) && isInt(value.stage)
  && isNum(value.progress) && (value.next_at === null || isNum(value.next_at))

const zoneOK = (value: unknown): value is BeastGardenZone => isRecord(value)
  && isText(value.key) && isText(value.name) && anyString(value.theme)
  && anyString(value.effective_theme) && isInt(value.revision) && isRecord(value.state)
  && isInt(value.care_count) && attitudeOK(value.attitude)
  && typeof value.my_care === 'boolean' && typeof value.can_nurture === 'boolean'
  && hasOptional(value, 'updated_at', nullableText)

const cradleOK = (value: unknown): value is BeastGardenCradle => isRecord(value)
  && isText(value.id) && isText(value.life_id) && isText(value.source_life_id)
  && anyString(value.species_key) && isText(value.status)
  && hasOptional(value, 'request_id', isText)
  && hasOptional(value, 'pet_name', anyString)
  && hasOptional(value, 'hatch_at', nullableText)
  && hasOptional(value, 'created_at', nullableText)
  && hasOptional(value, 'updated_at', nullableText)

const legacyOK = (value: unknown): value is BeastGardenLegacy => isRecord(value)
  && isText(value.life_id) && anyString(value.name)
  && anyString(value.species_key) && isInt(value.memory_count)

const eventOK = (value: unknown): value is BeastGardenEvent => isRecord(value)
  && isText(value.id) && isText(value.event_key) && isText(value.status)
  && hasOptional(value, 'ecology_day', anyString)
  && hasOptional(value, 'ecology_revision', isInt)
  && hasOptional(value, 'payload', isRecord)
  && hasOptional(value, 'created_at', nullableText)
  && hasOptional(value, 'rolled_back_at', nullableText)

const generationOK = (value: unknown): value is BeastGeneration => isRecord(value)
  && isText(value.id) && isText(value.life_id) && isText(value.status)
  && anyString(value.intent_kind) && anyString(value.intent_text) && anyString(value.purpose)
  && (value.cradle_id === null || isText(value.cradle_id))
  && (value.result === null || isRecord(value.result))
  && (value.error_code === null || anyString(value.error_code))
  && (value.model_used === null || anyString(value.model_used))
  && (value.created_at === null || anyString(value.created_at))
  && (value.updated_at === null || anyString(value.updated_at))

const leaderboardPetOK = (value: unknown): value is BeastLeaderboardPet => isRecord(value)
  && isId(value.equipment_id) && isText(value.name) && isId(value.owner_id)
  && anyString(value.owner_name) && anyString(value.species) && isInt(value.tier)
  && anyString(value.tier_label) && anyString(value.rarity)
  && isInt(value.evolution_stage) && anyString(value.origin)

const showcaseOK = (value: unknown): value is BeastShowcase => isRecord(value)
  && isText(value.name) && anyString(value.species) && isInt(value.tier)
  && anyString(value.tier_label) && anyString(value.rarity)

export function isBeastGardenPayload(value: unknown): value is BeastGardenPayload {
  return isRecord(value)
    && isRecord(value.adventurer) && isId(value.adventurer.id) && isText(value.adventurer.name)
    && gardenOverviewOK(value.garden)
    && Array.isArray(value.pets) && value.pets.every(petOK)
    && Array.isArray(value.carry_states) && value.carry_states.every(carryStateOK)
    && Array.isArray(value.codex) && value.codex.every(codexOK)
    && Array.isArray(value.zones) && value.zones.every(zoneOK)
    && (value.event === null || eventOK(value.event))
    && (value.metrics === undefined || isRecord(value.metrics))
    && Array.isArray(value.cradles) && value.cradles.every(cradleOK)
    && Array.isArray(value.legacy) && value.legacy.every(legacyOK)
    && typeof value.can_nurture_visitor === 'boolean'
    && anyString(value.my_nurtured_zone_key)
    && anyString(value.round_day) && anyString(value.round_resets_at)
}

export function isBeastPetPavilionPayload(value: unknown): value is BeastPetPavilionPayload {
  return isRecord(value)
    && Array.isArray(value.pets) && value.pets.every(petOK)
    && Array.isArray(value.carry_states) && value.carry_states.every(carryStateOK)
    && gardenOverviewOK(value.garden)
    && Array.isArray(value.codex) && value.codex.every(codexOK)
    && isInt(value.count)
    && stringArray(value.showcase_names)
}

export function isBeastGeneration(value: unknown): value is BeastGeneration {
  return generationOK(value)
}

const keepServerMessage = (message: string) => (message && message !== 'success' ? message : '')

export async function fetchBeastGarden(adventurerId?: number | null, signal?: AbortSignal): Promise<BeastGardenPayload> {
  const query = adventurerId != null && isId(adventurerId) ? `?adventurer_id=${adventurerId}` : ''
  const data = await apiRequest<BeastGardenPayload>(`/my/beast-garden${query}`, { signal, cache: 'no-store' })
  if (!isBeastGardenPayload(data)) throw new Error('Unable to read the spirit beast garden.')
  return data
}

export async function fetchMyBeastPets(adventurerId?: number | null, signal?: AbortSignal): Promise<BeastPetPavilionPayload> {
  const query = adventurerId != null && isId(adventurerId) ? `?adventurer_id=${adventurerId}` : ''
  const data = await apiRequest<BeastPetPavilionPayload>(`/my/beast-pets${query}`, { signal, cache: 'no-store' })
  if (!isBeastPetPavilionPayload(data)) throw new Error('Unable to read the spirit pet pavilion.')
  return data
}

export async function fetchBeastGeneration(generationId: string, signal?: AbortSignal): Promise<BeastGeneration> {
  const data = await apiRequest<BeastGeneration>(`/my/beast-generations/${encodeURIComponent(generationId)}`, { signal, cache: 'no-store' })
  if (!generationOK(data)) throw new Error('Unable to read the spirit beast generation receipt.')
  return data
}

export async function fetchBeastPetLeaderboard(limit = 20, signal?: AbortSignal): Promise<BeastLeaderboardPayload> {
  const safe = Math.min(50, Math.max(1, Math.trunc(limit)))
  const data = await apiRequest<BeastLeaderboardPayload>(`/beast-pet-leaderboard?limit=${safe}`, { signal, cache: 'no-store' })
  if (!isRecord(data) || !Array.isArray(data.pets) || !data.pets.every(leaderboardPetOK) || !isInt(data.count)) {
    throw new Error('Unable to read the spirit pet leaderboard.')
  }
  return { pets: data.pets, count: data.count }
}

/** 寄养（随身 → 仓库）或随行（仓库 → 随身）：服务端按灵宠图鉴校验随行槽。 */
export async function moveBeastPet(adventurerId: number, equipmentId: number, to: 'warehouse' | 'carry'): Promise<BeastWriteResult> {
  const path = to === 'warehouse' ? `/${adventurerId}/unequip` : `/${adventurerId}/equip`
  const envelope = await requestEnvelope<Record<string, unknown>>(path, {
    method: 'POST', body: JSON.stringify({ item_id: equipmentId }),
  })
  if (!isRecord(envelope.data)) throw new Error('The server did not return a valid pet transfer receipt.')
  return { serverMessage: keepServerMessage(envelope.message), data: envelope.data }
}

/** 照看一处灵地来访者：服务端按账号 + 生态日限一次，写后必须重拉总览。 */
export async function nurtureBeastZone(adventurerId: number, zoneKey: string): Promise<BeastWriteResult> {
  const envelope = await requestEnvelope<Record<string, unknown>>(
    `/my/beast-garden/visitors/${encodeURIComponent(zoneKey)}/nurture`,
    { method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId }) },
  )
  if (!isRecord(envelope.data)) throw new Error('The server did not return a valid nurture receipt.')
  return { serverMessage: keepServerMessage(envelope.message), data: envelope.data }
}

/** 育灵：消耗 1 枚灵兽内丹、需真实共历与灵苑等级；idempotency_key 由调用方稳定生成并在重试中复用。 */
export async function startBeastCradle(sourceName: string, idempotencyKey: string): Promise<{ serverMessage: string; receipt: BeastCradleReceipt }> {
  const key = idempotencyKey.trim()
  if (!key) throw new Error('An idempotency key is required to start a cradle.')
  const envelope = await requestEnvelope<Record<string, unknown>>('/my/beast-garden/cradles', {
    method: 'POST', body: JSON.stringify({ source_name: sourceName, idempotency_key: key }),
  })
  const data = envelope.data
  if (!isRecord(data) || !cradleOK(data.cradle) || !isText(data.pet_name)) {
    throw new Error('The server did not return a valid cradle receipt.')
  }
  return { serverMessage: keepServerMessage(envelope.message), receipt: { cradle: data.cradle, pet_name: data.pet_name } }
}

/** 唤醒已就绪灵胚：只允许 ready 灵胚；回执是异步 generation，不本地推断破壳。 */
export async function wakeBeastCradle(cradleId: string, idempotencyKey: string): Promise<{ serverMessage: string; generation: BeastGeneration }> {
  const key = idempotencyKey.trim()
  if (!key) throw new Error('An idempotency key is required to wake a cradle.')
  const envelope = await requestEnvelope<Record<string, unknown>>(
    `/my/beast-garden/cradles/${encodeURIComponent(cradleId)}/wake`,
    { method: 'POST', body: JSON.stringify({ idempotency_key: key }) },
  )
  if (!generationOK(envelope.data)) throw new Error('The server did not return a valid wake receipt.')
  return { serverMessage: keepServerMessage(envelope.message), generation: envelope.data }
}

/** 挂出 / 取消灵宠展示位（petName 传空字符串或 null 为取消）。 */
export async function setBeastShowcase(adventurerId: number, petName: string | null): Promise<{ serverMessage: string; receipt: BeastShowcaseReceipt }> {
  const envelope = await requestEnvelope<Record<string, unknown>>('/my/beast-pet-showcase', {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId, pet_name: petName ?? '' }),
  })
  const data = envelope.data
  if (!isRecord(data) || !isId(data.adventurer_id) || !(data.showcase === null || showcaseOK(data.showcase))) {
    throw new Error('The server did not return a valid showcase receipt.')
  }
  return {
    serverMessage: keepServerMessage(envelope.message),
    receipt: { adventurer_id: data.adventurer_id, showcase: data.showcase as BeastShowcase | null },
  }
}

/** 缘尽送别：不可逆，confirmation 必须与灵宠名完全一致。 */
export async function releaseBeast(petName: string, confirmation: string): Promise<{ serverMessage: string; receipt: BeastReleaseReceipt }> {
  const envelope = await requestEnvelope<Record<string, unknown>>(
    `/my/beasts/${encodeURIComponent(petName)}/release`,
    { method: 'POST', body: JSON.stringify({ confirmation }) },
  )
  const data = envelope.data
  if (!isRecord(data) || !isText(data.life_id) || !isText(data.name) || !isText(data.status)) {
    throw new Error('The server did not return a valid release receipt.')
  }
  return {
    serverMessage: keepServerMessage(envelope.message),
    receipt: { life_id: data.life_id, name: data.name, status: data.status },
  }
}

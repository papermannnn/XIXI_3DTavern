import { apiGet, apiPost, apiRequest } from './client'
import { hasOptional, isId, isInt, isNum, isRecord, isText } from './envelope'

/**
 * Two-stage forge contracts from routes.py (~9755-9942), s1_forge_session_service,
 * s1_forge_proposal_service.public_proposal and adventurer_s1_service detail builder.
 */

export const FORGE_HANDLER_KEYS = ['alchemy_workshop', 'pill_furnace', 'blacksmith'] as const
export type ForgeHandlerKey = typeof FORGE_HANDLER_KEYS[number]

export interface ForgeSettlementConfig {
  gold_cost?: number
  usage_stamina_cost?: number
  usage_duration_minutes?: number
  cooldown_hours?: number
  daily_limit?: number
  usage_slots?: number
  required_stat?: string
  required_stat_min?: number
}

export interface ForgeFacility {
  id: number | null
  status: string
  disabled?: boolean
  lv2_locked_preview?: boolean
  effective_usage_slots?: number
  template: {
    code: string
    name: string
    handler_key?: string | null
    settlement_config?: ForgeSettlementConfig
  }
}

export interface ForgeMaterialRef {
  code: string
  quantity: number
}

export interface ForgeLossPolicy {
  subject_max_condition_delta?: number
  subject_condition_stage?: number
  consumed_slots?: number[]
  consume_auxiliary_materials?: boolean
  service_fee_refund_bps?: number
}

export interface ForgeProposalDirection {
  code?: string
  label?: string
  summary?: string
  effect_focus?: string
  expected_rarity?: string[]
  preserves?: string[]
  possible_tradeoff?: string
}

export interface PendingForgeProposal {
  adventurer_id: number
  usage_session_id: string
  proposal_hash: string
  expires_at: string | null
  feasible: boolean | null
  direction: ForgeProposalDirection | null
  compatibility?: string | null
  risk_factors: string[]
  success_chance_bps: number
  loss_policy: ForgeLossPolicy
  preserve_items: boolean
  failure_reason: string | null
  failure_narrative: string | null
  guarantee?: { tier?: unknown; material_name?: unknown; subject_name?: unknown; subject_type?: unknown }
}

export interface ForgeHelper {
  adventurer_id: number
  adventurer_name?: string
  owner_id?: number
  building_assigned_at?: string
}

export interface ForgeBuildingDetail {
  id: number
  status: string
  disabled?: boolean
  custom_name?: string | null
  today_usage_count?: number
  cooldown_available_at?: string | null
  effective_usage_slots?: number
  helpers?: ForgeHelper[]
  template: ForgeFacility['template']
  pending_forge_proposal?: PendingForgeProposal
  my_adventurer?: { id: number; name?: string; status?: string; gold?: number; stamina?: number }
}

export interface ForgeMaterialMeta {
  name: string
  family?: string | null
  family_label?: string
  properties?: string[]
  property_labels?: string[]
  craft_handlers?: string[]
  description?: string
}

export interface ForgeMaterialsPayload {
  materials: Record<string, number>
  meta: Record<string, ForgeMaterialMeta>
}

export interface ForgeForm {
  code: string
  label: string
  families?: string[]
  properties?: string[]
  family_labels?: string[]
  property_labels?: string[]
  desc?: string
}

export interface ForgeUseStartReceipt {
  adventurer: { id: number; status?: string; gold?: number; stamina?: number }
  building: { id: number; status: string }
  usage_duration_minutes: number
  stamina_cost: number
}

export interface ForgeDecisionResult {
  status: string
  type?: string
  success?: boolean
  abandoned?: boolean
  business_failed?: boolean
  usage_session_id?: string
  proposal_hash?: string
  narrative?: string | null
  error?: string
  cooldown_cleared?: boolean
  refund?: Record<string, number>
  consumed?: unknown[]
  consumed_item_names?: string[]
  roll?: Record<string, unknown>
}

export interface ForgeActivityEntry {
  kind: string
  id: number
  created_at?: string | null
  building_name?: string
  building_instance_id?: number
  adventurer_id?: number
  usage_status?: string
  result?: Record<string, unknown> | null
  refund?: Record<string, number>
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const stringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(entry => typeof entry === 'string')
const optionalStringArray = (value: unknown, key: string) => {
  const raw = (value as Record<string, unknown>)[key]
  return raw === undefined || stringArray(raw)
}

const settlementOK = (value: unknown) => isRecord(value)
  && hasOptional(value, 'gold_cost', isNum)
  && hasOptional(value, 'usage_stamina_cost', isNum)
  && hasOptional(value, 'usage_duration_minutes', isNum)
  && hasOptional(value, 'cooldown_hours', isNum)
  && hasOptional(value, 'daily_limit', isNum)
  && hasOptional(value, 'usage_slots', isNum)

export function forgeTemplateOK(value: unknown): value is ForgeFacility['template'] {
  return isRecord(value) && isText(value.code) && isText(value.name)
    && hasOptional(value, 'handler_key', nullableText)
    && hasOptional(value, 'settlement_config', s => s === undefined || settlementOK(s))
}

function facilityOK(value: unknown): value is ForgeFacility {
  return isRecord(value) && (value.id === null || isId(value.id)) && isText(value.status)
    && hasOptional(value, 'disabled', entry => typeof entry === 'boolean')
    && hasOptional(value, 'lv2_locked_preview', entry => typeof entry === 'boolean')
    && forgeTemplateOK(value.template)
}

export function forgeHandlerOf(item: { template: ForgeFacility['template'] }): string {
  return item.template.handler_key || item.template.code
}

export function isForgeFacilityAvailable(item: ForgeFacility | null | undefined): boolean {
  return Boolean(item && item.id !== null && item.status === 'built' && item.disabled !== true && !item.lv2_locked_preview)
}

export const isForgeLossPolicy = (value: unknown): value is ForgeLossPolicy =>
  isRecord(value)
  && hasOptional(value, 'subject_max_condition_delta', isNum)
  && hasOptional(value, 'subject_condition_stage', isNum)
  && hasOptional(value, 'consumed_slots', stringArrayCheckNumbers)
  && hasOptional(value, 'consume_auxiliary_materials', entry => typeof entry === 'boolean')
  && hasOptional(value, 'service_fee_refund_bps', isNum)

function stringArrayCheckNumbers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(entry => isInt(entry))
}

const directionOK = (value: unknown): value is ForgeProposalDirection =>
  isRecord(value)
  && hasOptional(value, 'code', isText) && hasOptional(value, 'label', isText)
  && hasOptional(value, 'summary', isText) && hasOptional(value, 'effect_focus', isText)
  && optionalStringArray(value, 'expected_rarity') && optionalStringArray(value, 'preserves')
  && hasOptional(value, 'possible_tradeoff', isText)

export function isPendingForgeProposal(value: unknown): value is PendingForgeProposal {
  return isRecord(value) && isId(value.adventurer_id)
    && isText(value.usage_session_id) && isText(value.proposal_hash)
    && nullableText(value.expires_at)
    && (value.feasible === null || typeof value.feasible === 'boolean')
    && (value.direction === null || directionOK(value.direction))
    && hasOptional(value, 'compatibility', nullableText)
    && stringArray(value.risk_factors)
    && isInt(value.success_chance_bps) && value.success_chance_bps >= 0 && value.success_chance_bps <= 10000
    && isForgeLossPolicy(value.loss_policy)
    && typeof value.preserve_items === 'boolean'
    && nullableText(value.failure_reason) && nullableText(value.failure_narrative)
}

export function isForgeBuildingDetail(value: unknown): value is ForgeBuildingDetail {
  return isRecord(value) && isId(value.id) && isText(value.status) && forgeTemplateOK(value.template)
    && hasOptional(value, 'disabled', entry => typeof entry === 'boolean')
    && hasOptional(value, 'today_usage_count', entry => isInt(entry) && entry >= 0)
    && hasOptional(value, 'cooldown_available_at', nullableText)
    && hasOptional(value, 'helpers', rows => Array.isArray(rows) && rows.every(row => isRecord(row) && isId(row.adventurer_id)))
    // Missing key means "no proposal". If key exists (and is not undefined), it must be valid — never silently dropped.
    && (!Object.prototype.hasOwnProperty.call(value, 'pending_forge_proposal') || value.pending_forge_proposal === undefined || isPendingForgeProposal(value.pending_forge_proposal))
}

export async function fetchForgeBuildings(signal?: AbortSignal): Promise<ForgeFacility[]> {
  const data = await apiRequest<{ buildings: ForgeFacility[] }>('/buildings', { signal, cache: 'no-store' })
  if (!isRecord(data) || !Array.isArray(data.buildings) || !data.buildings.every(facilityOK)) {
    throw new Error('Unable to read the workshop building list.')
  }
  return data.buildings.filter(item => FORGE_HANDLER_KEYS.includes(forgeHandlerOf(item) as ForgeHandlerKey))
}

export async function fetchForgeBuildingDetail(buildingId: number, signal?: AbortSignal): Promise<ForgeBuildingDetail> {
  if (!isId(buildingId)) throw new Error('A valid workshop building ID is required.')
  const data = await apiRequest<ForgeBuildingDetail>(`/buildings/${buildingId}`, { signal, cache: 'no-store' })
  if (!isForgeBuildingDetail(data)) throw new Error('Unable to read the workshop session state.')
  return data
}

export async function fetchForgeMaterials(adventurerId: number, signal?: AbortSignal): Promise<ForgeMaterialsPayload> {
  if (!isId(adventurerId)) throw new Error('Select an adventurer first.')
  const data = await apiRequest<ForgeMaterialsPayload>(`/${adventurerId}/materials`, { signal, cache: 'no-store' })
  if (!isRecord(data) || !isRecord(data.materials) || !isRecord(data.meta)) throw new Error('Unable to read the material ledger.')
  if (!Object.values(data.materials).every(entry => isNum(entry) && entry >= 0)) throw new Error('Material balances were malformed.')
  for (const meta of Object.values(data.meta)) {
    if (!isRecord(meta) || !isText(meta.name)) throw new Error('Material metadata was malformed.')
    if (hasOptional(meta, 'craft_handlers', stringArray) === false) throw new Error('Material metadata was malformed.')
  }
  return data
}

export async function fetchForgeForms(handlerKey: ForgeHandlerKey, signal?: AbortSignal): Promise<ForgeForm[]> {
  const data = await apiGet<{ handler_key: string; forms: ForgeForm[] }>(`/crafting/forms?handler_key=${encodeURIComponent(handlerKey)}`)
  if (!isRecord(data) || !isText(data.handler_key) || !Array.isArray(data.forms)) throw new Error('Unable to read crafting forms.')
  for (const form of data.forms) {
    if (!isRecord(form) || !isText(form.code) || !isText(form.label)
      || !optionalStringArray(form, 'families') || !optionalStringArray(form, 'properties')
      || !optionalStringArray(form, 'family_labels') || !optionalStringArray(form, 'property_labels')
      || !hasOptional(form, 'desc', isText)) throw new Error('Crafting form metadata was malformed.')
  }
  return data.forms
}

export interface ForgeCreateInput {
  adventurerId: number
  outputForm: string
  materialRefs: ForgeMaterialRef[]
}

function materialRefsOK(refs: ForgeMaterialRef[]) {
  return refs.length > 0 && refs.every(ref => isText(ref.code) && isInt(ref.quantity) && ref.quantity >= 1)
    && refs.reduce((sum, ref) => sum + ref.quantity, 0) === 2
}

export async function startForgeUsage(buildingId: number, input: ForgeCreateInput): Promise<ForgeUseStartReceipt> {
  if (!isId(buildingId) || !isId(input.adventurerId) || !isText(input.outputForm) || !materialRefsOK(input.materialRefs)) {
    throw new Error('Create mode needs a workshop, a form, and exactly two material portions.')
  }
  const data = await apiPost<ForgeUseStartReceipt>(`/buildings/${buildingId}/use-start`, {
    adventurer_id: input.adventurerId,
    craft_mode: 'create',
    output_form: input.outputForm,
    item_refs: [],
    material_refs: input.materialRefs.map(ref => ({ code: ref.code, quantity: ref.quantity })),
  })
  if (!isRecord(data) || !isRecord(data.adventurer) || !isId(data.adventurer.id)
    || !isRecord(data.building) || !isId(data.building.id) || !isText(data.building.status)
    || !isNum(data.usage_duration_minutes) || !isNum(data.stamina_cost)) {
    throw new Error('The workshop did not return a valid use-start receipt.')
  }
  return data
}

/** Read-only server precheck (never mutates inventory). */
export async function previewForgeCraft(buildingHandler: ForgeHandlerKey, input: ForgeCreateInput): Promise<Record<string, unknown>> {
  if (!materialRefsOK(input.materialRefs) || !isText(input.outputForm)) throw new Error('Select two portions and an output form first.')
  const data = await apiPost<Record<string, unknown>>(`/${input.adventurerId}/crafting/preview`, {
    craft_mode: 'create', handler_key: buildingHandler, output_form: input.outputForm,
    item_refs: [], material_refs: input.materialRefs.map(ref => ({ code: ref.code, quantity: ref.quantity })),
  })
  if (!isRecord(data)) throw new Error('The server returned an unreadable craft preview.')
  return data
}

export async function decideForgeProposal(
  buildingId: number,
  input: { usageSessionId: string; proposalHash: string; decision: 'accept' | 'abandon' },
): Promise<ForgeDecisionResult> {
  if (!isId(buildingId) || !isText(input.usageSessionId) || !isText(input.proposalHash)
    || (input.decision !== 'accept' && input.decision !== 'abandon')) {
    throw new Error('Invalid forge decision parameters.')
  }
  const data = await apiPost<ForgeDecisionResult>(`/buildings/${buildingId}/forge-decision`, {
    usage_session_id: input.usageSessionId,
    proposal_hash: input.proposalHash,
    decision: input.decision,
  })
  if (!isRecord(data) || !isText(data.status)
    || !hasOptional(data, 'narrative', nullableText) || !hasOptional(data, 'error', isText)) {
    throw new Error('The server returned an unreadable forge decision receipt.')
  }
  return data
}

/**
 * Typed wrapper for POST /buildings/<id>/use-complete (routes.py:9888).
 * Note: async forge handlers reject manual player calls by server design
 * ('该建筑会由酒馆自动收尾，无需手动重试'), so the UI intentionally exposes no manual
 * use-complete button; covered in contract tests to verify verbatim pass-through.
 */
export async function completeForgeUsage(buildingId: number, adventurerId: number): Promise<Record<string, unknown>> {
  if (!isId(buildingId) || !isId(adventurerId)) throw new Error('Invalid workshop completion parameters.')
  const data = await apiPost<Record<string, unknown>>(`/buildings/${buildingId}/use-complete`, { adventurer_id: adventurerId })
  if (!isRecord(data)) throw new Error('The server returned an unreadable completion receipt.')
  return data
}

export async function fetchForgeActivity(signal?: AbortSignal): Promise<ForgeActivityEntry[]> {
  const data = await apiRequest<{ entries: ForgeActivityEntry[] }>('/my/activity?limit=50&filter=all', { signal, cache: 'no-store' })
  if (!isRecord(data) || !Array.isArray(data.entries)
    || !data.entries.every(entry => isRecord(entry) && isId(entry.id) && isText(entry.kind))) {
    throw new Error('Unable to read recent workshop activity.')
  }
  return data.entries
}

export function forgeActivityFor(entries: ForgeActivityEntry[], adventurerId: number, buildingId: number): ForgeActivityEntry[] {
  return entries.filter(entry => entry.kind === 'building' && entry.building_instance_id === buildingId
    && entry.adventurer_id === adventurerId && typeof entry.usage_status === 'string')
}

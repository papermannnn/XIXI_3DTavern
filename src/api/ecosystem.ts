import { apiRequest } from './client'
import { hasOptional, isInt, isNum, isRecord, isText } from './envelope'

/** Read-only public ecosystem contracts from routes.py:4827-4844 and xianxia_ecosystem_page_service.py. */
export interface EcosystemCopy {
  title: string
  subtitle: string
  rotation_label: string
  disabled_hint: string
  unavailable_hint: string
}

export interface EcosystemEmpty {
  generation: string
  regions: string
  bosses: string
  traces: string
  featured: string
}

export interface EcosystemRotation {
  period: string
  next_rotation_at: string
}

export interface EcosystemImpact {
  key: string
  label: string
  description: string
  tone: string
  tone_label: string
}

export interface EcosystemGeneration {
  label: string
  theme: string
  stage: string | null
  stage_progress: { completed: number; total: number; percent: number } | null
  started_at: string | null
  status_summary: string
  impacts: EcosystemImpact[]
}

export interface EcosystemRegion {
  key: string
  name: string
  identity_line: string
  activity_count: number
  featured: boolean
  risk_tone: string
  risk_label: string
}

export interface EcosystemBoss {
  key: string
  name: string
  state_label: string
  last_interaction: string | null
  visible_note: string
}

export interface EcosystemTrace {
  adventurer_name?: string
  target_dungeon?: string
  outcome_label?: string
  created_at?: string | null
}

export interface EcosystemFeatured {
  key: string
  label: string
  reason: string
  category: string
  category_label: string
}

export interface EcosystemPage {
  enabled: boolean
  degraded: boolean
  generation: EcosystemGeneration | null
  regions: EcosystemRegion[]
  bosses: EcosystemBoss[]
  traces: EcosystemTrace[]
  featured: EcosystemFeatured[]
  rotation: EcosystemRotation
  empty: EcosystemEmpty
  copy: EcosystemCopy
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'

const copyOK = (value: unknown): value is EcosystemCopy => isRecord(value)
  && typeof value.title === 'string' && typeof value.subtitle === 'string'
  && typeof value.rotation_label === 'string' && typeof value.disabled_hint === 'string'
  && typeof value.unavailable_hint === 'string'

const emptyOK = (value: unknown): value is EcosystemEmpty => isRecord(value)
  && typeof value.generation === 'string' && typeof value.regions === 'string'
  && typeof value.bosses === 'string' && typeof value.traces === 'string'
  && typeof value.featured === 'string'

const rotationOK = (value: unknown): value is EcosystemRotation =>
  isRecord(value) && isText(value.period) && isText(value.next_rotation_at)

const impactOK = (value: unknown): value is EcosystemImpact =>
  isRecord(value) && isText(value.key) && typeof value.label === 'string'
  && typeof value.description === 'string' && isText(value.tone) && typeof value.tone_label === 'string'

const generationOK = (value: unknown): value is EcosystemGeneration =>
  isRecord(value) && isText(value.label) && typeof value.theme === 'string'
  && nullableText(value.stage) && typeof value.status_summary === 'string'
  && nullableText(value.started_at)
  && (value.stage_progress === null || (isRecord(value.stage_progress)
    && isNum(value.stage_progress.completed) && isNum(value.stage_progress.total) && isNum(value.stage_progress.percent)))
  && Array.isArray(value.impacts) && value.impacts.every(impactOK)

const regionOK = (value: unknown): value is EcosystemRegion =>
  isRecord(value) && isText(value.key) && isText(value.name) && typeof value.identity_line === 'string'
  && isInt(value.activity_count) && typeof value.featured === 'boolean'
  && isText(value.risk_tone) && typeof value.risk_label === 'string'

const bossOK = (value: unknown): value is EcosystemBoss =>
  isRecord(value) && isText(value.key) && isText(value.name) && typeof value.state_label === 'string'
  && nullableText(value.last_interaction) && typeof value.visible_note === 'string'

/** Trace whitelist can be narrowed by runtime config; omitted fields stay omitted. */
const traceOK = (value: unknown): value is EcosystemTrace =>
  isRecord(value)
  && hasOptional(value, 'adventurer_name', isText)
  && hasOptional(value, 'target_dungeon', isText)
  && hasOptional(value, 'outcome_label', isText)
  && hasOptional(value, 'created_at', nullableText)

export const featuredOK = (value: unknown): value is EcosystemFeatured =>
  isRecord(value) && isText(value.key) && isText(value.label) && typeof value.reason === 'string'
  && isText(value.category) && typeof value.category_label === 'string'

export function isEcosystemPage(value: unknown): value is EcosystemPage {
  return isRecord(value) && typeof value.enabled === 'boolean' && typeof value.degraded === 'boolean'
    && (value.generation === null || generationOK(value.generation))
    && Array.isArray(value.regions) && value.regions.every(regionOK)
    && Array.isArray(value.bosses) && value.bosses.every(bossOK)
    && Array.isArray(value.traces) && value.traces.every(traceOK)
    && Array.isArray(value.featured) && value.featured.every(featuredOK)
    && rotationOK(value.rotation) && emptyOK(value.empty) && copyOK(value.copy)
}

export async function fetchEcosystemPage(signal?: AbortSignal): Promise<EcosystemPage> {
  const data = await apiRequest<EcosystemPage>('/ecosystem/page', { signal, cache: 'no-store' })
  if (!isEcosystemPage(data)) throw new Error('Unable to read the ecosystem archive.')
  return data
}

export async function fetchEcosystemFeatured(signal?: AbortSignal): Promise<EcosystemFeatured[]> {
  const data = await apiRequest<{ featured: EcosystemFeatured[] }>('/ecosystem/featured', { signal, cache: 'no-store' })
  if (!isRecord(data) || !Array.isArray(data.featured) || !data.featured.every(featuredOK)) {
    throw new Error('Unable to read the featured rotation.')
  }
  return data.featured
}

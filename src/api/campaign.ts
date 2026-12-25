import { apiRequest } from './client'
import { isId, isInt, isNum, isRecord, isText } from './envelope'

/** Blackwind Ridge campaign hall contracts from routes.py:1564-1578 and s1_campaign_dispatch_service.py. */
export interface CampaignStageNode {
  dungeon: string
  title: string
  objective: string
  result: string
  required_for_success: boolean
  evidence_log_id: number | null
  challenge?: { recommended_level: number; brief: string }
}

export interface CampaignStage {
  title: string
  status: string
  nodes: CampaignStageNode[]
}

export interface Campaign {
  id: number
  revision: number
  title: string
  summary: string
  objective: string
  target_dungeons: string[]
  status: string
  ended_at: string | null
  max_active_teams: number
  active_team_count: number
  busy_dungeons: string[]
  isolated_world?: true
  core_task_dungeons?: string[]
  dungeon_levels?: Record<string, { min_level: number; max_level: number; rank: number }>
  world_notice?: { title: string; summary: string; occurred_at: string }
  stage?: CampaignStage
}

export interface CampaignHallBoard {
  items: Campaign[]
  page: number
  per_page: number
  total: number
  has_next: boolean
  hall_built: boolean
}

export interface CampaignReport {
  party_name: string
  revision: number
  expedition_log_id: number | null
  title: string
  summary: string
  outcome: string
}

export interface CampaignReportsPage {
  items: CampaignReport[]
  page: number
  per_page: number
  total: number
  has_next: boolean
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'

const nodeOK = (value: unknown) => isRecord(value) && isText(value.dungeon) && isText(value.title)
  && typeof value.objective === 'string' && isText(value.result)
  && typeof value.required_for_success === 'boolean' && (value.evidence_log_id === null || isId(value.evidence_log_id))
  && (value.challenge === undefined || (isRecord(value.challenge) && isNum(value.challenge.recommended_level) && typeof value.challenge.brief === 'string'))

const stageOK = (value: unknown): value is CampaignStage =>
  isRecord(value) && isText(value.title) && isText(value.status)
  && Array.isArray(value.nodes) && value.nodes.every(nodeOK)

export function isCampaignHallBoard(value: unknown): value is CampaignHallBoard {
  return isRecord(value) && Array.isArray(value.items) && value.items.every(row =>
    isRecord(row) && isId(row.id) && isInt(row.revision) && isText(row.title)
    && typeof row.summary === 'string' && typeof row.objective === 'string'
    && Array.isArray(row.target_dungeons) && row.target_dungeons.every(isText)
    && isText(row.status) && nullableText(row.ended_at)
    && isInt(row.max_active_teams) && isInt(row.active_team_count)
    && Array.isArray(row.busy_dungeons) && row.busy_dungeons.every(isText)
    && (row.core_task_dungeons === undefined || (Array.isArray(row.core_task_dungeons) && row.core_task_dungeons.every(isText)))
    && (row.world_notice === undefined || (isRecord(row.world_notice) && isText(row.world_notice.title)
      && isText(row.world_notice.summary) && isText(row.world_notice.occurred_at)))
    && (row.stage === undefined || stageOK(row.stage)))
    && isInt(value.page) && isInt(value.per_page) && isInt(value.total)
    && typeof value.has_next === 'boolean' && typeof value.hall_built === 'boolean'
}

export function isCampaignReportsPage(value: unknown): value is CampaignReportsPage {
  return isRecord(value) && Array.isArray(value.items) && value.items.every(row =>
    isRecord(row) && isText(row.party_name) && isInt(row.revision)
    && (row.expedition_log_id === null || isId(row.expedition_log_id))
    && typeof row.title === 'string' && typeof row.summary === 'string' && isText(row.outcome))
    && isInt(value.page) && isInt(value.per_page) && isInt(value.total)
    && typeof value.has_next === 'boolean'
}

export async function fetchCampaignHall(page = 1, perPage = 12, signal?: AbortSignal): Promise<CampaignHallBoard> {
  const data = await apiRequest<CampaignHallBoard>(`/campaign-hall?page=${page}&per_page=${perPage}`, { signal, cache: 'no-store' })
  if (!isCampaignHallBoard(data)) throw new Error('Unable to read the campaign hall board.')
  return data
}

export async function fetchCampaignReports(dispatchId: number, page = 1, perPage = 12, signal?: AbortSignal): Promise<CampaignReportsPage> {
  if (!isId(dispatchId)) throw new Error('A valid campaign ID is required.')
  const data = await apiRequest<CampaignReportsPage>(`/campaign-hall/${dispatchId}/reports?page=${page}&per_page=${perPage}`, { signal, cache: 'no-store' })
  if (!isCampaignReportsPage(data)) throw new Error('Unable to read the campaign reports.')
  return data
}

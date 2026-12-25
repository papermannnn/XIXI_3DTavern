import { apiRequest } from './client'
import { hasOptional, isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'
import { isCommissionLivingContext, type CommissionLivingContext } from './living-dungeons'

/** Commission board contracts, verified against models.py and s1_commission_service.py. */
export interface CommissionRewardItem {
  key?: string
  name?: string
  count?: number
  quantity?: number
  rarity?: string
}

export interface Commission {
  id: number
  title: string
  task_type: string
  tier: 'junior' | 'intermediate' | 'advanced'
  status: string
  requirement_text: string
  background: string
  boss_name?: string | null
  boss_background?: string | null
  target_dungeons: (string | { key?: string; name?: string })[]
  required_count: number
  progress_count: number
  reward_gold: number
  reward_items: (CommissionRewardItem | string)[]
  accept_cost: number
  can_accept?: boolean
  reject_reason?: string | null
  accepted_by_adventurer_id: number | null
  created_at?: string | null
  living_context?: CommissionLivingContext
  my_party_reward?: Record<string, unknown> | null
}

export interface CommissionBoard {
  open: { junior: Commission[]; intermediate: Commission[]; advanced: Commission[] }
  /** The backend returns one current commission per character, or null. */
  mine: Commission | null
  party_rewards?: Record<string, unknown>[]
  slots?: { junior: number; intermediate: number; advanced: number }
  contribution: number
  contribution_total?: number | null
  last_refill?: string | null
}

export interface CommissionWriteResult {
  /** Returned card or action payload exactly as the server serialized it. */
  result: Record<string, unknown>
  /** Server envelope message or server data.message, never locally invented. */
  serverMessage: string
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const nullableId = (value: unknown) => value === null || isId(value)

export function commissionOK(row: unknown): row is Commission {
  if (!isRecord(row)) return false
  return isId(row.id) && isText(row.title) && isText(row.task_type)
    && (row.tier === 'junior' || row.tier === 'intermediate' || row.tier === 'advanced')
    && isText(row.status) && typeof row.requirement_text === 'string' && typeof row.background === 'string'
    && Array.isArray(row.target_dungeons) && row.target_dungeons.every(entry => typeof entry === 'string' || isRecord(entry))
    && isInt(row.required_count) && isInt(row.progress_count)
    && isNum(row.reward_gold) && isNum(row.accept_cost)
    && Array.isArray(row.reward_items) && row.reward_items.every(entry => typeof entry === 'string' || (isRecord(entry) && (typeof entry.name === 'string' || typeof entry.key === 'string')))
    && nullableId(row.accepted_by_adventurer_id)
    && hasOptional(row, 'can_accept', entry => typeof entry === 'boolean')
    && hasOptional(row, 'reject_reason', nullableText)
    && hasOptional(row, 'boss_name', nullableText)
    && hasOptional(row, 'boss_background', nullableText)
    && hasOptional(row, 'created_at', nullableText)
    && hasOptional(row, 'living_context', isCommissionLivingContext)
}

const commissionListOK = (rows: unknown): rows is Commission[] => Array.isArray(rows) && rows.every(commissionOK)

export function commissionBoardOK(data: unknown): data is CommissionBoard {
  if (!isRecord(data) || !isRecord(data.open)) return false
  return commissionListOK(data.open.junior) && commissionListOK(data.open.intermediate) && commissionListOK(data.open.advanced)
    && (data.mine === null || commissionOK(data.mine))
    && isNum(data.contribution)
    && hasOptional(data, 'slots', slots => isRecord(slots) && isNum(slots.junior) && isNum(slots.intermediate) && isNum(slots.advanced))
}

export async function fetchCommissions(adventurerId?: number | null, signal?: AbortSignal): Promise<CommissionBoard> {
  const query = adventurerId != null && isId(adventurerId) ? `?adventurer_id=${adventurerId}` : ''
  const data = await apiRequest<CommissionBoard>(`/commissions${query}`, { signal, cache: 'no-store' })
  if (!commissionBoardOK(data)) throw new Error('Unable to read the commission board.')
  return data
}

/** Accept/cancel/claim return { commission, serverMessage } so server refund text is never dropped. */
export interface CommissionCardWriteResult extends CommissionWriteResult {
  commission: Commission | null
}

function toCardWriteResult(envelope: { data: unknown; message: string }): CommissionCardWriteResult {
  const raw = envelope.data as Record<string, unknown>
  const card = commissionOK(raw) ? raw : isRecord(raw?.commission) && commissionOK(raw.commission) ? raw.commission : null
  const nestedMessage = isRecord(raw) && typeof raw.message === 'string' ? raw.message : ''
  const serverMessage = envelope.message && envelope.message !== 'success' ? envelope.message : nestedMessage
  return { result: raw, commission: card, serverMessage }
}

export async function acceptCommission(id: number, adventurerId: number): Promise<CommissionCardWriteResult> {
  const envelope = await requestEnvelope<unknown>(`/commissions/${id}/accept`, {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId }),
  })
  if (!commissionOK(envelope.data)) throw new Error('The server did not return the updated commission.')
  return toCardWriteResult(envelope)
}

export async function cancelCommission(id: number): Promise<CommissionCardWriteResult> {
  const envelope = await requestEnvelope<unknown>(`/commissions/${id}/cancel`, { method: 'POST' })
  const result = toCardWriteResult(envelope)
  if (!result.commission) throw new Error('The server did not return the updated commission.')
  return result
}

export async function claimCommission(id: number, adventurerId: number) {
  const envelope = await requestEnvelope<Record<string, unknown>>(`/commissions/${id}/claim`, {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId }),
  })
  if (!isRecord(envelope.data) || !isId(envelope.data.id) || !isText(envelope.data.status)) {
    throw new Error('The server did not return a valid claim receipt.')
  }
  return { result: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

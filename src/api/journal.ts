import { apiRequest } from './client'

export type JournalStatus = 'generating' | 'in_progress' | 'completed' | 'failed'

export interface JournalSummary {
  id: number
  status: JournalStatus
  party_name?: string | null
  target_dungeon?: string | null
  temporary_location_name?: string | null
  result_summary?: string | null
  created_at?: string | null
  adventurer_id?: number | null
  member_ids?: number[] | null
}

export interface JournalPage {
  adventurerId: number
  items: JournalSummary[]
  page: number
  has_next: boolean
}

export type JournalAssets = Record<string, unknown> | (string | { name: string; quantity?: number })[]

export interface JournalMemberUpdate {
  id?: number
  adventurer_id?: number
  name?: string
  is_dead?: boolean
  death_reason?: string
  hp_change?: number
  remaining_hp?: number
  max_hp?: number
  gold_change?: number
  spirit_stone_change?: number
  score?: number
  strength_increase?: number
  agility_increase?: number
  intelligence_increase?: number
  luck_increase?: number
  new_class?: string
  new_traits?: JournalAssets
  new_skills?: JournalAssets
  new_equipments?: Record<string, { quantity?: number; desc?: string }>
  discarded_equipments?: { name: string; message?: string }[]
  consumed_equipments?: JournalAssets
  removed_traits?: JournalAssets
  removed_skills?: JournalAssets
  modified_traits?: string[]
  modified_skills?: string[]
  modified_equipments?: string[]
}

export interface JournalDetail extends JournalSummary {
  thread_id?: number // Local simulator extension only
  like_info?: {
    can_like: boolean
    from_adventurer_id: number | null
    liked_adventurer_id: number | null
    candidates: { id: number; name: string }[]
  }
  members?: string[]
  run_notices?: { text: string }[]
  full_log?: {
    status?: JournalStatus
    summary?: string
    events?: (string | { text?: string; content?: string; summary?: string })[]
    run_notices?: { text: string }[]
    member_updates?: JournalMemberUpdate[]
  } | null
}

const pageSize = 10
const unavailable = 'This record is unavailable for this character.'

export function validId(id: unknown): id is number {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0
}

function memberId(member: JournalMemberUpdate) {
  if (member?.id != null && member.adventurer_id != null && member.id !== member.adventurer_id) return
  const id = member?.id ?? member?.adventurer_id
  if (validId(id)) return id
}

// A name and an ID must travel on the same record. Never zip members and member_ids.
export function journalParty(log: JournalDetail, me: number) {
  const people = new Map<number, string>()
  const updates = log.full_log?.member_updates ?? []
  if (updates.some(m => memberId(m) === me)) {
    for (const member of updates) {
      const id = memberId(member)
      if (id && member.name?.trim() && (!log.member_ids || log.member_ids.includes(id))) people.set(id, member.name)
    }
  }
  if (log.like_info?.from_adventurer_id === me) {
    for (const peer of log.like_info.candidates ?? []) {
      if (validId(peer?.id) && peer.name?.trim() && (!log.member_ids || log.member_ids.includes(peer.id))) people.set(peer.id, peer.name)
    }
  }
  return Array.from(people, ([id, name]) => ({ id, name }))
}

function matchesCharacter(row: JournalSummary, id: number) {
  return validId(row?.id) && (row.adventurer_id == null || row.adventurer_id === id)
    && (row.member_ids == null || row.member_ids.includes(id))
}

export async function fetchJournalPage(adventurerId: number, page = 1, signal?: AbortSignal): Promise<JournalPage> {
  // A missing or zero adventurer_id silently selects the public feed.
  if (!validId(adventurerId)) throw new Error('Select a character to view your records.')
  if (!validId(page)) throw new Error('Invalid journal page.')
  const path = `/logs?adventurer_id=${adventurerId}&page=${page}&per_page=${pageSize}`
  const data = await apiRequest<{ items: JournalSummary[]; has_next?: boolean; pages?: number; total?: number }>(path, { signal })
  if (!Array.isArray(data.items)) throw new Error('Unable to read your journal.')
  // For personal pages the server counts only one row past this page, not the entire history.
  return {
    adventurerId, page,
    items: data.items.filter(row => matchesCharacter(row, adventurerId)),
    has_next: data.has_next ?? (page < (data.pages ?? Math.ceil((data.total ?? 0) / pageSize))),
  }
}

export async function fetchJournalDetail(page: JournalPage, logId: number, signal?: AbortSignal) {
  // The detail route is public to logged-in users. Only open IDs from the character index;
  // in-flight logs have no member_updates and members contains display names, not IDs.
  const { adventurerId, items } = page
  if (!validId(adventurerId) || !items.some(row => row.id === logId && matchesCharacter(row, adventurerId))) {
    throw new Error(unavailable)
  }
  const data = await apiRequest<JournalDetail>(`/logs/${logId}`, { signal })
  if (data.id !== logId || !matchesCharacter(data, adventurerId)) throw new Error(unavailable)
  const updates = data.full_log?.member_updates ?? []
  const settlement = updates.find(member => memberId(member) === adventurerId)
  if (updates.length && !settlement) throw new Error(unavailable)
  return { ...data, settlement }
}

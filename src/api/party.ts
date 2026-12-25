import { apiPost, apiRequest } from './client'
import type { WireMainAdventurer } from '../types'
import type { DungeonOption } from './explore'

export type PartyAccess = 'invite' | 'public'
export interface PartyMember { adventurer_id: number; name?: string | null; level?: number | null }
export interface PartySummary {
  preferred_dungeon?: string | null
  preferred_dungeons?: string[] | null
  preferred_dungeon_level_desc?: string | null
  description?: string | null
  campaign_task_title?: string | null
  member_count: number
  invite_code?: string | null
}
// The public board omits queue status, ownership and party limits.
export interface PublicParty extends PartySummary {
  id: number
  members: PartyMember[]
  allow_solo_fill?: boolean
  has_fate_dungeon_risk?: boolean
}
export interface PartyTicket extends PublicParty {
  status: 'forming' | 'queued' | 'matched'
  queue_type: 'group' | 'solo'
  access_mode?: PartyAccess
  member_limit?: number
  ready_member_threshold?: number
  is_owner?: boolean // Some mutation responses omit user-specific fields; re-read /my.
  can_edit_description?: boolean
  match_error?: string | null
  auto_queue_at?: string | null
  matched_party_dungeon?: string | null
  matched_party_departure_time?: string | null
  fate_risk_confirmation_required?: boolean
  pending_fate_risk_member_names?: string[] | null
  thread_id?: number // Simulator extension only.
}
export interface PartyInvite {
  id: number
  created_at?: string | null
  ticket: (PartySummary & { queue_type: string }) | null
  // Simulator extensions. The official projection omits all four fields.
  target_adventurer_id?: number
  ticket_id?: number
  inviter_adventurer?: { id: number; name: string } | null
  expires_at?: string | null
}
export interface PartyCreate {
  preferred_dungeon: string | null
  description: string
  access_mode: PartyAccess
  allow_solo_fill: boolean
}

const root = '/matchmaking'
type TicketResponse = { ticket: PartyTicket }
function list<T>(path: string, signal: AbortSignal) {
  return apiRequest<{ items: T[] }>(root + path, { signal, cache: 'no-store' }).then(({ items }) => {
    if (!Array.isArray(items)) throw new Error('The party register could not be read.')
    return items
  })
}
export const fetchPartyRoutes = (signal: AbortSignal) => list<DungeonOption>('/available-dungeons', signal)
export const fetchPartyMine = (signal: AbortSignal) => list<PartyTicket>('/my', signal)
export interface InviteCandidate extends PartyMember { status?: string; is_followed?: boolean }
export function fetchCandidates(ticketId: number, name: string, signal: AbortSignal) {
  if (!Number.isSafeInteger(ticketId) || ticketId <= 0) throw new Error('This notice has closed.')
  const query = name.trim() ? `?search=${encodeURIComponent(name.trim())}` : ''
  return list<InviteCandidate>(`/${ticketId}/invite-candidates${query}`, signal)
}
export const fetchPartyPublic = (signal: AbortSignal) => list<PublicParty>('/public-parties', signal)
export const fetchPartyInvites = (signal: AbortSignal) => list<PartyInvite>('/invites/my', signal)
export const fetchPartyRoster = (signal: AbortSignal) => apiRequest<WireMainAdventurer>('/main-adventurer', { signal, cache: 'no-store' })
export const createParty = (body: PartyCreate) => apiPost<TicketResponse>(`${root}/create-party`, body)
export const invitePartyCandidate = (id: number, target: number) =>
  apiPost<{ invite: PartyInvite }>(`${root}/${id}/invite`, { adventurer_id: target })
export const acceptPartyInvite = (id: number) => apiPost<TicketResponse>(`${root}/invites/${id}/accept`)
export const declinePartyInvite = (id: number) => apiPost<{ declined: boolean; invite_id: number }>(`${root}/invites/${id}/decline`)
export const joinParty = (id: number) => apiPost<TicketResponse>(`${root}/${id}/join`, {})
export const startParty = (id: number) => apiPost<TicketResponse>(`${root}/${id}/start`)
export const stopParty = (id: number) => apiPost<TicketResponse>(`${root}/${id}/stop`)
export const leaveParty = (id: number) => apiPost<{ left: boolean; ticket_id: number; adventurer_id?: number }>(`${root}/${id}/leave`)
export const cancelParty = (id: number) => apiPost<{ cancelled?: boolean; ticket_id?: number; ticket?: PartyTicket }>(`${root}/${id}/cancel`)
export const updatePartyDescription = (id: number, description: string) =>
  apiRequest<{ ticket_id: number; description: string }>(`${root}/${id}/description`, { method: 'PUT', body: JSON.stringify({ description }) })
export const confirmPartyFateRisk = (id: number) => apiPost<TicketResponse>(`${root}/${id}/fate-risk/confirm`)
export const setPartySoloFill = (id: number, allow: boolean) => apiPost<TicketResponse>(`${root}/${id}/solo-fill`, { allow_solo_fill: allow })

/** Never infer the addressee from a ticket, sender, profile or selected main alone. */
export function resolvePartyInvites(raw: PartyInvite[], id: number, roster: WireMainAdventurer | null, now = Date.now()) {
  const sole = Array.isArray(roster?.candidates) && roster.candidates.length === 1 && roster.candidates[0]?.id === id &&
    (roster.main_adventurer_id === null || roster.main_adventurer_id === id)
  let protectedInbox = false
  const items = raw.filter(invite => {
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(invite?.id) || invite.id <= 0 || invite.ticket?.queue_type !== 'group') return false
    if (invite.expires_at != null && !(Date.parse(invite.expires_at) > now)) return false
    if ('target_adventurer_id' in invite) return invite.target_adventurer_id === id
    if (!sole) protectedInbox = true
    return sole
  })
  return { items, protectedInbox }
}

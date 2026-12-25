import { apiPost, apiRequest } from './client'

/** Contracts read from the xianxia pack's routes.py and matchmaking service. */
export interface DungeonOption {
  name: string
  rank?: number
  level_desc?: string
}

export interface MatchMember {
  adventurer_id?: number
  name?: string
  level?: number
}

export interface MatchTicket {
  queue_type?: 'solo' | 'group'
  thread_id?: number
  is_owner?: boolean
  id: number
  status: string
  preferred_dungeon?: string | null
  preferred_dungeons?: string[] | null
  members?: MatchMember[]
  matched_party_id?: number | null
  matched_party_dungeon?: string | null
  matched_party_departure_time?: string | null
  queue_ahead?: number | null
  queue_ahead_count?: number | null
  queue_position?: number | null
}

export interface AvailableDungeons {
  items: DungeonOption[]
  selectable_ranks?: number[]
}

export interface SoloEnqueueResponse {
  ticket?: MatchTicket
}

export function fetchAvailableDungeons(signal?: AbortSignal) {
  return apiRequest<AvailableDungeons>('/matchmaking/available-dungeons', { signal })
}

export function enqueueSolo(advId: number, preferredDungeon: string | null) {
  return apiPost<SoloEnqueueResponse>(`/${advId}/matchmaking/solo`, { preferred_dungeon: preferredDungeon })
}

export function fetchMyMatches(signal?: AbortSignal) {
  return apiRequest<{ items: MatchTicket[] }>('/matchmaking/my', { signal })
}

export function cancelMatch(ticketId: number) {
  return apiPost<Record<string, unknown>>(`/matchmaking/${ticketId}/cancel`)
}

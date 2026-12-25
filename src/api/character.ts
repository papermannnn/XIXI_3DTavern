import { ApiError, apiGet, apiPost, apiRequest } from './client'

interface StarterOption {
  id: number
  name: string
  description: string | null
}

export interface CreationOptions {
  skills: StarterOption[]
  items: (StarterOption & { type: string; rarity: string })[]
  genders: string[]
  personalities: string[]
  max_per_player: number
  name_max_length: number
  direct_creation_enabled: boolean
  realm_assignment?: unknown
}

export interface CharacterDraft {
  name: string
  gender: string
  personality: string
  skill_template_id: number
  item_ids: [number, number]
}

export interface Reservation extends Partial<CharacterDraft> {
  id: number
  name: string
  status: string
  restore_adventurer_id?: number | null
  is_unarchive_restore?: boolean
}

export function fetchCreationOptions() {
  return apiGet<CreationOptions>('/creation-options')
}

export async function fetchReservationStatus(): Promise<Reservation | null> {
  try {
    return await apiGet<Reservation>('/reservation-status')
  } catch (error) {
    // No pending reservation is a successful null payload, which client.ts rejects.
    if (error instanceof ApiError && error.kind === 'business' &&
      (error.code === 0 || (error.code >= 200 && error.code < 300))) return null
    throw error
  }
}

export function createCharacter(draft: CharacterDraft) {
  return apiPost<{ id: number; name: string }>('/adventurers/create', draft)
}

export function reserveCharacter(draft: CharacterDraft) {
  return apiPost<Reservation>('/reserve', draft)
}

export function updateReservation(draft: CharacterDraft) {
  return apiRequest<Reservation>('/reservation/update', { method: 'PUT', body: JSON.stringify(draft) })
}

export function cancelReservation() {
  return apiPost<{ cancelled: boolean }>('/reservation/cancel')
}

export function setMainAdventurer(id: number) {
  return apiPost<{ main_adventurer_id: number; name: string }>(`/${id}/main-adventurer`)
}

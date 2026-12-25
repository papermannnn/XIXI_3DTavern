import type { ForgeBuildingDetail, ForgeFacility, ForgeMaterialRef, PendingForgeProposal } from '../api/forge'
import { forgeHandlerOf, isForgeFacilityAvailable } from '../api/forge'

export type ForgePanelPhase = 'disabled' | 'awaiting_choice' | 'working' | 'idle'

/**
 * Phase comes purely from server fields: detail availability, pending_forge_proposal,
 * and server adventurer status / occupant list. Never fabricated locally.
 */
export function deriveForgePhase(input: {
  facility: Pick<ForgeFacility, 'id' | 'status' | 'disabled' | 'lv2_locked_preview'> | null
  detail: ForgeBuildingDetail | null
  adventurerId: number | null
  playerStatus?: string | null
}): ForgePanelPhase {
  const target = input.facility ?? (input.detail ? { id: input.detail.id, status: input.detail.status, disabled: input.detail.disabled } : null)
  if (!isForgeFacilityAvailable(target as ForgeFacility | null)) return 'disabled'
  if (input.detail?.pending_forge_proposal) return 'awaiting_choice'
  const id = input.adventurerId
  const occupied = id !== null && Boolean(input.detail?.helpers?.some(row => row.adventurer_id === id))
  if (input.playerStatus === 'building' || occupied) return 'working'
  return 'idle'
}

export function activeForgeProposal(detail: ForgeBuildingDetail | null): PendingForgeProposal | null {
  return detail?.pending_forge_proposal ?? null
}

export function buildMaterialRefs(portions: Record<string, number>): ForgeMaterialRef[] {
  return Object.entries(portions)
    .filter(([, qty]) => Number.isSafeInteger(qty) && qty > 0)
    .map(([code, quantity]) => ({ code, quantity }))
}

export function totalMaterialPortions(portions: Record<string, number>): number {
  return buildMaterialRefs(portions).reduce((sum, ref) => sum + ref.quantity, 0)
}

export { forgeHandlerOf }

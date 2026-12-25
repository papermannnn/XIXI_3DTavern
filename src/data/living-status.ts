import type { Commission, CommissionBoard } from '../api/adventure'
import type { LivingDungeonBrief } from '../api/living-dungeons'

/**
 * Pure projection of SERVER fields only. Never guesses death from an absent boss,
 * never infers refund from a status, and never equates can_accept with bounty validity.
 */
export const BOSS_LIVE_STATUSES = ['active', 'roaming'] as const
export const BOSS_GONE_STATUSES = ['defeated', 'devoured', 'retired'] as const

export type BossLifeState = 'alive' | 'not-alive' | 'unknown' | 'no-boss-target'

export interface LivingTargetSnapshot {
  bossLife: BossLifeState
  bossStatus: string | null
  bossVitality: string | null
  bossBountyLocked: boolean | null
  zoneStatus: string | null
  zoneName: string | null
  stageIndex: number | null
  bountyInvalid: boolean | null
  invalidReason: string | null
  refundReason: string | null
  refundAmount: number | null
  briefCommissionStatus: string | null
  basis: {
    boss: 'living_context.boss_alive' | 'brief.known_bosses.status' | 'living_context.boss_status' | 'none'
    invalid: 'commission.status' | 'living_context.target_invalid' | 'brief.commissions.status' | 'none'
  }
}

export function deriveLivingTarget(
  commission: Pick<Commission, 'id' | 'status' | 'living_context'>,
  brief?: LivingDungeonBrief | null,
): LivingTargetSnapshot {
  const ctx = commission.living_context
  let bossLife: BossLifeState = 'no-boss-target'
  let bossStatus: string | null = null
  let bossVitality: string | null = null
  let bossBountyLocked: boolean | null = null
  let bossBasis: LivingTargetSnapshot['basis']['boss'] = 'none'

  const matchedBoss = ctx?.target_boss_key && brief
    ? brief.known_bosses.find(row => row.boss_key === ctx.target_boss_key) ?? null
    : null

  if (typeof ctx?.boss_alive === 'boolean') {
    bossLife = ctx.boss_alive ? 'alive' : 'not-alive'
    bossBasis = 'living_context.boss_alive'
  } else if (matchedBoss) {
    bossStatus = matchedBoss.status
    bossVitality = matchedBoss.vitality
    bossBountyLocked = matchedBoss.is_bounty_locked
    bossBasis = 'brief.known_bosses.status'
    if ((BOSS_LIVE_STATUSES as readonly string[]).includes(matchedBoss.status)) bossLife = 'alive'
    else if ((BOSS_GONE_STATUSES as readonly string[]).includes(matchedBoss.status)) bossLife = 'not-alive'
    else bossLife = 'unknown'
  } else if (ctx?.target_boss_key) {
    bossLife = 'unknown'
    bossBasis = 'brief.known_bosses.status'
  } else if (typeof ctx?.boss_status === 'string' && ctx.boss_status) {
    bossStatus = ctx.boss_status
    bossBasis = 'living_context.boss_status'
    if ((BOSS_LIVE_STATUSES as readonly string[]).includes(ctx.boss_status)) bossLife = 'alive'
    else if ((BOSS_GONE_STATUSES as readonly string[]).includes(ctx.boss_status)) bossLife = 'not-alive'
    else bossLife = 'unknown'
  }

  let zoneStatus: string | null = typeof ctx?.zone_status === 'string' ? ctx.zone_status : null
  let zoneName: string | null = null
  if (ctx?.target_zone_key && brief) {
    const zone = brief.zones.find(row => row.zone_key === ctx.target_zone_key)
    if (zone) {
      if (!zoneStatus) zoneStatus = zone.status
      zoneName = zone.name
    }
  }

  let bountyInvalid: boolean | null = null
  let invalidBasis: LivingTargetSnapshot['basis']['invalid'] = 'none'
  const briefRow = brief?.commissions.find(row => row.id === commission.id) ?? null
  if (commission.status === 'expired') {
    bountyInvalid = true
    invalidBasis = 'commission.status'
  } else if (typeof ctx?.target_invalid === 'boolean') {
    bountyInvalid = ctx.target_invalid
    invalidBasis = 'living_context.target_invalid'
  } else if (briefRow?.status === 'expired') {
    bountyInvalid = true
    invalidBasis = 'brief.commissions.status'
  }

  const refund = ctx?.refund ?? null
  return {
    bossLife,
    bossStatus,
    bossVitality,
    bossBountyLocked,
    zoneStatus,
    zoneName,
    stageIndex: typeof ctx?.stage_index === 'number' ? ctx.stage_index : (brief?.generation?.stage_index ?? null),
    bountyInvalid,
    invalidReason: typeof ctx?.invalid_reason === 'string' && ctx.invalid_reason ? ctx.invalid_reason : null,
    refundReason: refund && typeof refund.reason === 'string' && refund.reason ? refund.reason : null,
    refundAmount: refund && typeof refund.amount === 'number' && Number.isFinite(refund.amount) ? refund.amount : null,
    briefCommissionStatus: briefRow?.status ?? null,
    basis: { boss: bossBasis, invalid: invalidBasis },
  }
}

function dungeonNamesOf(commission: Commission): string[] {
  return commission.target_dungeons.flatMap(entry => {
    if (typeof entry === 'string') return [entry]
    return [entry.name, entry.key].filter((value): value is string => typeof value === 'string')
  })
}

/** Exact display-name match against server target_dungeons only (used to preview pre-departure brief). */
export function mapKeyForDungeonName(board: CommissionBoard | null, dungeonName: string | null | undefined): string | null {
  if (!board || !dungeonName) return null
  const cards: Commission[] = [
    ...(board.mine ? [board.mine] : []),
    ...(board.open?.junior ?? []), ...(board.open?.intermediate ?? []), ...(board.open?.advanced ?? []),
  ]
  for (const card of cards) {
    const key = card.living_context?.map_context_key
    if (typeof key === 'string' && key && dungeonNamesOf(card).includes(dungeonName)) return key
  }
  return null
}

export function livingContextKeysOfBoard(board: CommissionBoard | null): string[] {
  if (!board) return []
  const cards = [
    ...(board.mine ? [board.mine] : []),
    ...(board.open?.junior ?? []), ...(board.open?.intermediate ?? []), ...(board.open?.advanced ?? []),
  ]
  return [...new Set(cards.map(card => card.living_context?.map_context_key).filter((key): key is string => typeof key === 'string' && key.length > 0))]
}

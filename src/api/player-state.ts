import { apiRequest } from './client'
import { guest, session } from '../data/auth-store'

export interface PlayerItem {
  id: number
  name: string
  quantity?: number
  desc?: string
  rarity?: string
  type?: string
  is_player_locked?: boolean
  recovering?: boolean
  condition_label?: string
  uses_left?: number
}

export interface PlayerSkill {
  id: number
  name: string
  description?: string
  effect_summary?: string
  equipped?: boolean
  recovering?: boolean
  is_primary?: boolean
  tier_label?: string
  rarity_label?: string
}

export interface PlayerState {
  id: number
  name: string
  owner_id: number
  status?: string
  level?: number
  realm_label?: string
  spirit_root_display?: string
  character_class?: string
  hp?: number
  max_hp?: number
  hp_live_at?: string
  hp_recovery_minutes_per_point?: number
  stamina?: number
  max_stamina?: number
  stamina_live_at?: string
  stamina_recovery_per_minute?: number
  gold?: number
  skills?: PlayerSkill[]
  equipment?: PlayerItem[]
  warehouse?: PlayerItem[]
  warehouse_capacity_limit?: number
}

const validId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : undefined
const amount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined

// An omitted or malformed collection is unavailable, not an empty inventory.
function entries<T extends { id: number; name: string }>(rows?: T[]): T[] | undefined {
  if (!Array.isArray(rows)) return
  const ids = new Set<number>()
  for (const row of rows) {
    if (!validId(row?.id) || !text(row.name) || ids.has(row.id)) return
    ids.add(row.id)
  }
  return rows
}

function inventory(rows?: PlayerItem[]) {
  const items = entries(rows)
  // The detail serializer omits quantity for single items. Reject invalid stacks.
  if (!items || items.some(item => item.quantity !== undefined && !validId(item.quantity))) return
  return items.map(item => ({
    id: item.id, name: item.name, quantity: item.quantity ?? 1,
    desc: text(item.desc), type: text(item.type), rarity: text(item.rarity),
    condition_label: text(item.condition_label), uses_left: amount(item.uses_left),
    is_player_locked: item.is_player_locked, recovering: item.recovering,
  }))
}

export async function fetchPlayerState(advId: number, signal?: AbortSignal): Promise<PlayerState> {
  const account = session.value
  const ownerId = account?.user?.id
  if (!validId(advId)) throw new Error('Select a character first.')
  if (guest.value || !validId(ownerId)) throw new Error('Sign in to view your character.')

  // This endpoint can also return another player’s public profile, including gold.
  const data = await apiRequest<PlayerState>(`/${advId}?fresh=1`, { signal, cache: 'no-store' })
  signal?.throwIfAborted()
  if (session.value !== account || guest.value || data.id !== advId || data.owner_id !== ownerId || !text(data.name)) {
    throw new Error('This character is unavailable for your account.')
  }
  return {
    id: data.id, owner_id: data.owner_id, name: data.name, status: text(data.status),
    level: amount(data.level), realm_label: text(data.realm_label),
    spirit_root_display: text(data.spirit_root_display), character_class: text(data.character_class),
    hp: amount(data.hp), max_hp: amount(data.max_hp), hp_live_at: text(data.hp_live_at),
    hp_recovery_minutes_per_point: amount(data.hp_recovery_minutes_per_point),
    stamina: amount(data.stamina), max_stamina: amount(data.max_stamina),
    stamina_live_at: text(data.stamina_live_at), stamina_recovery_per_minute: amount(data.stamina_recovery_per_minute),
    gold: amount(data.gold), skills: entries(data.skills),
    equipment: inventory(data.equipment), warehouse: inventory(data.warehouse),
    warehouse_capacity_limit: amount(data.warehouse_capacity_limit),
  }
}

// The public profile does not include spirit stones. Read balances only for a verified profile.
export async function fetchPlayerWallet(player: PlayerState, signal?: AbortSignal) {
  const account = session.value
  if (!validId(player.id) || !validId(player.owner_id) || guest.value || player.owner_id !== account?.user?.id) {
    throw new Error('This wallet is unavailable for your account.')
  }
  const wallet = await apiRequest<{ gold?: number; spirit_stone?: number }>(
    `/${player.id}/currencies`, { signal, cache: 'no-store' },
  )
  signal?.throwIfAborted()
  if (session.value !== account || guest.value) throw new Error('Your account has changed.')
  return { gold: amount(wallet.gold), spirit_stone: amount(wallet.spirit_stone) }
}

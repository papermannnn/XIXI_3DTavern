// —— 后端真实契约（wire）：字段以 doc/05 §3 + 实测 fixtures 为准

export interface WireAdventurer {
  id: number
  name: string
  is_mine: boolean
}

export interface WireDrink {
  key: string
  name: string
  icon: string
  price?: number
  desc?: string
  text?: string | null
}

export interface WireFood {
  key: string
  name: string
  icon: string
  price?: number
  desc?: string
  duration_minutes?: number
  stamina_restore?: number
  hp_restore?: number
  expires_at?: string | null
  started_at?: string | null
}

export interface TreatRequest {
  id: number
  payer_adventurer_id: number
  payer_name: string
  target_adventurer_id: number
  target_name: string
  target_seat_id: number
  drink_key: string
  drink: WireDrink | null
  status: 'pending' | 'accepted' | 'declined' | 'cancelled'
  created_at: string
}

export interface WireSeat {
  id: number
  zone: 'bar' | 'table'
  table_key: string | null
  table_label: string | null
  label: string
  adventurer: WireAdventurer | null
  drink: WireDrink | null
  food: WireFood | null
  chatter: string | null
  incoming_treat_requests: TreatRequest[]
}

export interface WireSnapshot {
  server_time: string
  seats: WireSeat[]
}

export interface WireMainAdventurer {
  main_adventurer_id: number | null
  candidates: { id: number; name: string; level?: number; status?: string }[]
}

// —— 前端归一化后的展示模型

export type SpiritRootKey = 'metal' | 'wood' | 'water' | 'fire' | 'earth'

/** 启发式外观（口径 7）：由姓名稳定派生，不来自后端、也不冒充后端字段 */
export interface DerivedAppearance {
  gender: 'Male' | 'Female'
  root: SpiritRootKey
  realm: 'qi_refining' | 'foundation' | 'golden_core'
  robeColor: number
  hairBun: boolean
}

export interface AdventurerBrief {
  id: number
  name: string
  is_mine: boolean
  /** 以下全部是本地派生，后端不返回（doc/05 §3） */
  appearance?: DerivedAppearance
  /** mock / 离线快照才有的旧字段，真实接口不提供 */
  gender?: string
  level?: number
  realm_code?: string
  spirit_root?: string
  spirit_root_purity?: number
  character_class?: string | null
  hp?: number
  max_hp?: number
  stamina?: number
  status?: string
}

export interface SeatSnapshot {
  /** 后端座位主键，写接口必须用它 */
  id: number
  /** 前端派生：由 id + zone + table_key 反推（后端不下发） */
  seat_key: string
  zone: 'bar' | 'table'
  table_key: string | null
  table_label: string | null
  label: string
  adventurer: AdventurerBrief | null
  drink: { key: string; name: string; icon: string; price?: number; text: string | null } | null
  food: {
    key: string
    name: string
    icon: string
    price?: number
    expires_at: string | null
    duration_minutes?: number
  } | null
  chatter: string | null
  incoming_treat_requests: TreatRequest[]
}

export interface TavernSeatsSnapshot {
  server_time: string
  seats: SeatSnapshot[]
}

export interface DrinkMeta {
  key: string
  name: string
  icon: string
  price: number
  desc: string
}

export interface FoodMeta {
  key: string
  name: string
  icon: string
  price: number
  duration_minutes: number
  stamina_restore: number
  hp_restore: number
  desc: string
}

export interface AmbienceAnchor {
  key: string
  label: string
  surface: string
  hint: string
}

export interface AmbientCat {
  key: string
  name: string
  breed: string
  short_intro: string
  surface: string
}

export interface RealmInfo {
  code: string
  label: string
  stage: string
}

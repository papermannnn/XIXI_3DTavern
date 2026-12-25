import { apiGet } from './client'

/**
 * 灵兽（D3）：后端唯一直接给了外观参数的角色（doc/05 §8）。
 * seed = sha256(life_id)[:8] → hue = seed % 360、pattern = seed % 4、motifs = 最近 3 个 mark。
 *
 * 实测：当前账号 GET /my/beasts 返回 404（没有灵兽），所以这条链路只能靠契约模拟器验证。
 */
export interface BeastMark {
  key?: string
  name?: string
  created_at?: string
}

export interface Beast {
  id: number
  life_id?: string | number | null
  name: string
  species?: string | null
  level?: number | null
  rarity?: 'common' | 'rare' | 'epic' | 'legendary' | string
  marks?: BeastMark[]
  visual?: { hue?: number; pattern?: number; motifs?: string[] } | null
}

export function fetchMyBeasts() {
  return apiGet<{ beasts: Beast[] }>('/my/beasts')
}

export const RARITY_COLOR: Record<string, number> = {
  common: 0x9aa0a6,
  rare: 0x4f9de0,
  epic: 0xb06ee8,
  legendary: 0xe0a63a,
}

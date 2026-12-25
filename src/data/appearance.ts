import type { DerivedAppearance, SpiritRootKey } from '../types'

/**
 * 角色外观启发式派生（口径 7）。
 *
 * 后端座位投影只有 { id, name, is_mine }（doc/05 §3），没有性别/灵根/境界。
 * 所以外观必须由姓名稳定派生：同一个名字每次进场景长相一致，
 * 且界面上要标注「外观为本地派生」，不把它当成真实角色资料。
 *
 * 哈希用 FNV-1a 32 位：纯同步、无依赖、跨浏览器一致。
 */

export const SPIRIT_ROOT_COLOR: Record<SpiritRootKey, number> = {
  metal: 0xd9b45a,
  wood: 0x5fae6a,
  water: 0x4f9de0,
  fire: 0xd8543a,
  earth: 0xa8845c,
}

export const SPIRIT_ROOT_LABEL: Record<SpiritRootKey, string> = {
  metal: 'Metal root',
  wood: 'Wood root',
  water: 'Water root',
  fire: 'Fire root',
  earth: 'Earth root',
}

export const REALM_ORDER = ['qi_refining', 'foundation', 'golden_core'] as const
export const REALM_TEXT: Record<string, string> = {
  qi_refining: 'Qi Refining',
  foundation: 'Foundation',
  golden_core: 'Golden Core',
}

export type Look = DerivedAppearance

const ROOTS: SpiritRootKey[] = ['metal', 'wood', 'water', 'fire', 'earth']

export function hashName(name: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < name.length; i += 1) {
    hash ^= name.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

export function appearanceOf(name: string): DerivedAppearance {
  const hash = hashName(name)
  const female = (hash & 1) === 1
  const root = ROOTS[(hash >>> 1) % ROOTS.length]
  // 境界按 5:3:2 分布，金丹最少 —— 只影响光晕强弱，不影响任何数值
  const roll = (hash >>> 4) % 10
  const realm = roll < 5 ? 'qi_refining' : roll < 8 ? 'foundation' : 'golden_core'
  return {
    gender: female ? 'Female' : 'Male',
    root,
    realm,
    robeColor: SPIRIT_ROOT_COLOR[root],
    hairBun: female,
  }
}

export function realmGlow(realm: string): number {
  if (realm === 'golden_core') return 0.78
  if (realm === 'foundation') return 0.42
  return 0.15
}

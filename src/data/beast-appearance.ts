import type { Beast } from '../api/beasts'

/**
 * 灵兽外观派生（D3）。
 *
 * 口径是 `seed = sha256(life_id)[:8]`；浏览器里用 Web Crypto 算 SHA-256（异步），
 * 结果与后端一致：同一个 life_id 每次得到同一身皮毛。
 * 后端已经给了 visual 字段时优先用后端的值 —— 前端不覆盖权威数据。
 */
export interface BeastLook {
  hue: number
  pattern: number
  motifs: string[]
  rarityColor: number
  source: 'server' | 'derived'
}

const RARITY: Record<string, number> = {
  common: 0x9aa0a6,
  rare: 0x4f9de0,
  epic: 0xb06ee8,
  legendary: 0xe0a63a,
}

export async function beastLook(beast: Beast): Promise<BeastLook> {
  const rarityColor = RARITY[beast.rarity ?? 'common'] ?? RARITY.common
  if (beast.visual && typeof beast.visual.hue === 'number') {
    return {
      hue: beast.visual.hue,
      pattern: beast.visual.pattern ?? 0,
      motifs: beast.visual.motifs ?? [],
      rarityColor,
      source: 'server',
    }
  }
  const seedSource = String(beast.life_id ?? beast.id)
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seedSource)))
  const seed = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0
  return {
    hue: seed % 360,
    pattern: seed % 4,
    motifs: (beast.marks ?? []).slice(-3).map((m) => m.name ?? m.key ?? ''),
    rarityColor,
    source: 'derived',
  }
}

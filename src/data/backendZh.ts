/**
 * Transition lookup for legacy Chinese enum values still sent by the current
 * backend and mock fixtures.
 *
 * Keys in this file are internal identifiers only — nothing here is rendered.
 * The English-native backend will send stable codes (P1d-4); when it does,
 * delete this module and the matching allowlist entry.
 */

export const GENDER_CODE: Record<string, 'male' | 'female'> = {
  男: 'male',
  女: 'female',
}

export const PERSONALITY_LABEL: Record<string, string> = {
  勇毅: 'Brave',
  怯懦: 'Timid',
  鲁莽: 'Reckless',
  明哲: 'Prudent',
  狡诈: 'Cunning',
  贪婪: 'Greedy',
  悲悯: 'Compassionate',
  好奇: 'Curious',
  重诺: 'True to their word',
  傲慢: 'Arrogant',
  多疑: 'Suspicious',
  虔信: 'Devout',
}

export const STATUS_LABEL: Record<string, string> = {
  idle: 'Idle',
  resting: 'Resting',
  exploring: 'Exploring',
  in_party: 'In a party',
  activity: 'Tavern activity',
  working: 'Working',
  building: 'At a facility',
  skill_school_queue: 'Waiting for a mentor',
  building_queue: 'Waiting for a facility',
  dead: 'Fallen',
  archived: 'Archived',
}

/** Legacy Chinese category words -> canonical category code. */
export const CATEGORY_ALIAS: Record<string, string> = {
  茶: 'tea',
  药: 'pharmacy',
  医: 'pharmacy',
  香: 'pharmacy',
  工: 'workshop',
  匠: 'workshop',
  窑: 'workshop',
  戏: 'stage',
  乐: 'stage',
  舞: 'stage',
  酒: 'restaurant',
  楼: 'restaurant',
  饭: 'restaurant',
  面: 'restaurant',
  摊: 'stall',
  市: 'stall',
  铺: 'shop',
}

const CLOTH = /绮罗|裁|绣|织|纺|布庄/
const ALCHEMY = /丹|炼金/
const AUCTION = /赌|拍卖|收购|保险|收藏/
const FOOD = /膳|食|饭/
const BATH = /按摩|洗脚|灵泉|汤池/
const RETREAT = /疗养|静心|疗伤/
const BIRD = /鹤|鸟|禽|雕|雀/

export interface ShopHints {
  cloth: boolean
  alchemy: boolean
  auction: boolean
  food: boolean
  bath: boolean
  retreat: boolean
}

/** Legacy name hints for shop-bay props. Prefer template code; this is fallback only. */
export function shopHints(name: string): ShopHints {
  return {
    cloth: CLOTH.test(name),
    alchemy: ALCHEMY.test(name),
    auction: AUCTION.test(name),
    food: FOOD.test(name),
    bath: BATH.test(name),
    retreat: RETREAT.test(name),
  }
}

/** Legacy species/name hint for the bird model. Prefer a species code when available. */
export function isBirdSpecies(value: string): boolean {
  return BIRD.test(value)
}

export const STATUS_HINTS = {
  upgrading: /升级|改造/,
  building: /施工|建造|新建/,
  locked: /未解锁|待建|待解锁/,
  ruin: /废|荒|破|弃|塌/,
  closed: /歇|关|停|闭|空|打烊/,
  repairing: /修|葺/,
} as const

/** Legacy + English status test for "not open yet / closed". */
export function isLockedStatus(status: string): boolean {
  return /lock|unbuilt|clos|shut/i.test(status) || STATUS_HINTS.locked.test(status) || STATUS_HINTS.closed.test(status)
}

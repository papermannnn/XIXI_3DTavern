import * as THREE from 'three'
import type { BuildingPalette } from './architecture'

/**
 * 坊市槽位表：17 个主景院落（26 个门面开间）+ 27 个独立场景 = 53 个建筑槽位。
 * 每个槽位以 template.code 为键；实例 id 只用于交互锚点，不参与摆位。
 * 表只描述「体量在哪、几个开间、每个槽位在哪个门面」，几何在 quarters.ts 与 architecture.ts。
 * 方位约定：西岸 yaw=+π/2（正面朝河道 +X），东岸 yaw=-π/2（正面朝 -X）；
 * 开间沿街偏移 o 换算：西岸 worldZ = zone.z - o，东岸 worldZ = zone.z + o。
 */

export type Pal = Partial<BuildingPalette>
export type ZoneRoof = 'hip' | 'gable' | 'flush' | 'halfHip'

export interface ZoneBay {
  /** /buildings 模板的稳定编码；不是实例 id。 */
  code: string
  /** 沿街开间偏移（米），正值为东岸北向 / 西岸南向，见文件头换算 */
  o: number
  /** 开间宽（米） */
  w: number
  /** 该地块门面风格：主铺 / 侧门 / 院门 / 摊台 */
  role?: 'main' | 'side' | 'gate' | 'stall'
}

export interface ZoneDef {
  id: string
  name: string
  x: number
  z: number
  y?: number
  yaw: number
  w: number
  d: number
  h: number
  stories: 1 | 2 | 3
  roof: ZoneRoof
  style: 'shop' | 'inn' | 'hall' | 'tower' | 'pavilion' | 'stall' | 'forge' | 'shrine'
  pal: Pal
  matou?: 'left' | 'right' | 'both' | 'none'
  chimneys?: { x: number; z: number; h: number }[]
  bannerPoles?: boolean
  balcony?: boolean
  awning?: boolean
  /** 夜间补光强度（只给主角体量） */
  light?: number
  bays: ZoneBay[]
}

export const WEST = Math.PI / 2
export const EAST = -Math.PI / 2

/** 驳岸中心、压顶石外缘和水线；桥头、铺地、两端收口共用。 */
export const RIVER_HALF = 6.1
export const RIVER_WALK_EDGE = RIVER_HALF + 0.7
export const WATER_Y = -0.88

/** 炉身、烟口与碰撞共用世界坐标。 */
export const FURNACE = { x: 15.55, z: -6.7, mouthY: 1.65 }

/**
 * 台阶、平台开槽、护栏和行走坡面共用这些边界。
 * opening 必须大于侧栏压顶最外缘（halfWidth + rail + 0.02 = 1.97），
 * 给侧栏与挡墙端面之间留出构造缝，避免压顶嵌入挡墙、侧面共面闪面。
 */
export const TERRACE = { height: 2.6, foot: 28.7, top: 32.6, halfWidth: 1.7, rail: 0.25, opening: 2.05 }
export const TERRACE_STAIRS = [
  { side: -1, z: -17.4 },
  { side: 1, z: -18.5 },
] as const

const PAL_FORGE: Pal = { wall: 0xded2b8, beam: 0x5a4030, roof: 0x6b5a48, accent: 0xb0512e, trim: 0xa88a4a }
const PAL_STREET: Pal = { wall: 0xf0e6ce, beam: 0x6b4630, roof: 0x5d6f80, accent: 0xc9782f, trim: 0xc9a35a }
const PAL_DAN: Pal = { wall: 0xf0e0cc, beam: 0x9a3a2c, roof: 0x4c5a6a, accent: 0xc23a2f, trim: 0xd8b45e }
const PAL_MEDICAL: Pal = { wall: 0xece6d4, beam: 0x6a5a44, roof: 0x4f6a62, accent: 0x2f7a6a, trim: 0xbfa050 }
const PAL_TEA: Pal = { wall: 0xf2e8d0, beam: 0x6b4630, roof: 0x47635f, accent: 0xc98a34, trim: 0xc9a35a }
const PAL_GOLD: Pal = { wall: 0xf0e2c4, beam: 0x8a3b2c, roof: 0x3f4a52, accent: 0xd8b45e, trim: 0xd8b45e }
const PAL_ARTS: Pal = { wall: 0xe9e0c8, beam: 0x5f4a34, roof: 0x4c5a6a, accent: 0x8a5aa8, trim: 0xc7a050 }
const PAL_HALL: Pal = { wall: 0xe8dcc0, beam: 0x7a3a2c, roof: 0x4e5f74, accent: 0xc4443a, trim: 0xd0a54e }
const PAL_GARDEN: Pal = { wall: 0xe8e2d2, beam: 0x5a5248, roof: 0x5d6a62, accent: 0x9a9488, trim: 0xa8a294 }
const PAL_CLOTH: Pal = { wall: 0xf0e6ce, beam: 0x6b4630, roof: 0x5d6f80, accent: 0x8a5aa8, trim: 0xc9a35a }

export const ZONES: ZoneDef[] = [
  // —— 西岸水街：工坊巷（铁匠 → 军需 → 灵膳）——
  {
    id: 'forge', name: 'Blacksmith', x: -16, z: 31.4, yaw: WEST, w: 10.4, d: 5.8, h: 3.9, stories: 2, roof: 'hip',
    style: 'forge', pal: PAL_FORGE, matou: 'none', chimneys: [{ x: -1.6, z: -1.0, h: 2.6 }], light: 7,
    bays: [{ code: 'blacksmith', o: 2.6, w: 3.0, role: 'main' }, { code: 'forge_supply_shop', o: -2.6, w: 3.0, role: 'side' }],
  },
  {
    id: 'armory', name: 'Supply Depot', x: -16, z: 20, yaw: WEST, w: 9.4, d: 5.4, h: 3.6, stories: 1, roof: 'gable',
    style: 'shop', pal: PAL_FORGE, matou: 'none',
    bays: [{ code: 'armory_shop', o: 2.4, w: 2.8, role: 'main' }, { code: 'buyback_shop', o: -2.2, w: 2.8, role: 'side' }],
  },
  {
    id: 'dining', name: 'Spirit Dining', x: -16, z: 10, yaw: WEST, w: 7.2, d: 5.8, h: 3.9, stories: 2, roof: 'hip',
    style: 'inn', pal: PAL_STREET, matou: 'none', balcony: true, awning: true, light: 6,
    bays: [{ code: 'dining_hall', o: 0, w: 5.4, role: 'main' }],
  },
  {
    id: 'bathrow', name: 'Bath Lane', x: -16, z: 0.35, yaw: WEST, w: 9.4, d: 5.2, h: 3.6, stories: 1, roof: 'hip',
    style: 'shop', pal: PAL_STREET, matou: 'none',
    bays: [{ code: 'massage_parlor', o: -2.8, w: 2.9, role: 'main' }, { code: 'foot_spa', o: 2.8, w: 2.9, role: 'side' }],
  },
  {
    id: 'spring', name: 'Spring Pools', x: -16, z: -10, yaw: WEST, w: 7.4, d: 5.6, h: 3.6, stories: 1, roof: 'hip',
    style: 'inn', pal: PAL_MEDICAL, matou: 'none', light: 6,
    bays: [{ code: 'hot_spring', o: 0, w: 5.2, role: 'main' }],
  },
  {
    id: 'weavers', name: 'Weavers', x: -16, z: -22.2, yaw: WEST, w: 9.8, d: 5.2, h: 3.6, stories: 1, roof: 'gable',
    style: 'shop', pal: PAL_CLOTH, matou: 'none', awning: true,
    bays: [{ code: 'tailor_workshop', o: 2.8, w: 2.9, role: 'main' }, { code: 'item_assembly_workshop', o: -2.6, w: 2.9, role: 'side' }],
  },
  {
    id: 'drill', name: 'Training Yard', x: -16, z: -34.5, yaw: WEST, w: 7.4, d: 5.6, h: 3.8, stories: 1, roof: 'hip',
    style: 'hall', pal: PAL_HALL, matou: 'none',
    bays: [{ code: 'training_strength', o: 0, w: 5.2, role: 'main' }],
  },
  // 后巷进深收至 4.6m；优先保留临巷墙线，台基后缘收在挡墙压顶内缘 |x|=29.38 之前。
  // 西岸两栋收窄端墙，避开上台地的楼梯侧栏。
  {
    id: 'council', name: 'War Council', x: -26.5, z: -11.3, yaw: WEST, w: 7.0, d: 4.6, h: 3.9, stories: 2, roof: 'gable',
    style: 'hall', pal: PAL_HALL, matou: 'right', bannerPoles: true, light: 5,
    bays: [{ code: 'campaign_hall', o: 0, w: 5.2, role: 'main' }],
  },
  {
    id: 'arts', name: 'Hundred Arts', x: -26.4, z: -23.55, yaw: WEST, w: 7.1, d: 4.6, h: 3.9, stories: 2, roof: 'hip',
    style: 'tower', pal: PAL_ARTS, matou: 'left', balcony: true, light: 5.5,
    bays: [{ code: 'skill_school', o: 0, w: 5.6, role: 'main' }],
  },
  // —— 东岸水街：茶戏楼 / 医馆 / 杏林 / 丹房 ——
  {
    id: 'tea', name: 'Clouddream Stage', x: 16, z: 28, yaw: EAST, w: 7.8, d: 6.0, h: 3.9, stories: 2, roof: 'hip',
    style: 'inn', pal: PAL_TEA, matou: 'left', balcony: true, awning: true, light: 7,
    bays: [{ code: 'tea_house', o: 0, w: 5.6, role: 'main' }],
  },
  {
    id: 'clinic', name: 'Clinic', x: 16, z: 13.2, yaw: EAST, w: 7.0, d: 5.8, h: 3.9, stories: 2, roof: 'hip',
    style: 'shop', pal: PAL_MEDICAL, matou: 'left', balcony: true, light: 5.5,
    bays: [{ code: 'hospital', o: 0, w: 5.2, role: 'main' }],
  },
  {
    id: 'herb', name: 'Apothecary', x: 16, z: 3.2, yaw: EAST, w: 10.2, d: 5.4, h: 3.6, stories: 1, roof: 'gable',
    style: 'shop', pal: PAL_MEDICAL, matou: 'none', awning: true,
    bays: [
      { code: 'herbalist_shop', o: 3.2, w: 3.0, role: 'main' },
      { code: 'healing_house', o: 0, w: 3.0, role: 'side' },
      { code: 'clinic', o: -3.2, w: 3.0, role: 'side' },
    ],
  },
  {
    id: 'alchemy', name: 'Alchemy', x: 16, z: -17, yaw: EAST, w: 10.0, d: 5.8, h: 3.8, stories: 2, roof: 'hip',
    style: 'forge', pal: PAL_DAN, matou: 'none', light: 6.5, chimneys: [{ x: 1.4, z: -1.2, h: 1.9 }],
    bays: [{ code: 'pill_furnace', o: 3.4, w: 3.2, role: 'main' }, { code: 'alchemy_workshop', o: -2.8, w: 3.0, role: 'side' }],
  },
  // —— 东岸后巷 ——
  {
    id: 'gamble', name: 'Stone Casino', x: 26.4, z: 18.2, yaw: EAST, w: 7.8, d: 4.6, h: 3.9, stories: 2, roof: 'hip',
    style: 'inn', pal: PAL_GOLD, matou: 'none', balcony: true, light: 7,
    bays: [{ code: 'abyss_gambling_hall', o: 0, w: 5.2, role: 'main' }],
  },
  {
    id: 'guild', name: 'Insurance', x: 26.55, z: 5.4, yaw: EAST, w: 9.6, d: 4.6, h: 3.6, stories: 1, roof: 'gable',
    style: 'shop', pal: PAL_GOLD, matou: 'none',
    bays: [{ code: 'insurance_shop', o: 2.4, w: 2.9, role: 'main' }, { code: 'hidden_dungeon_exchange', o: -2.2, w: 2.9, role: 'side' }],
  },
  {
    id: 'retreat', name: 'Sanatorium', x: 26.55, z: -10.75, yaw: EAST, w: 9.0, d: 4.6, h: 3.5, stories: 1, roof: 'gable',
    style: 'pavilion', pal: PAL_GARDEN, matou: 'none',
    bays: [{ code: 'chapel', o: 2.2, w: 2.8, role: 'main' }, { code: 'sanatorium', o: -2.2, w: 2.8, role: 'side' }],
  },
  {
    id: 'auction', name: 'Hidden Auction', x: 26.3, z: -42, yaw: EAST, w: 6.4, d: 4.6, h: 3.9, stories: 2, roof: 'hip',
    style: 'tower', pal: PAL_GOLD, matou: 'none', bannerPoles: true, light: 7,
    bays: [{ code: 'secret_auction', o: 0, w: 4.6, role: 'main' }],
  },
]

export type SceneKind =
  | 'smelter' | 'lumber' | 'mine' | 'quarry' | 'kiln' | 'camp' | 'clue' | 'board' | 'stakes'
  | 'altar' | 'pool' | 'wheel' | 'flea' | 'flower' | 'statue' | 'stage' | 'porter' | 'waiter'
  | 'guard' | 'dealer' | 'courier' | 'sleep' | 'pigsty' | 'steles' | 'pavilion' | 'hermit'

export interface ScenePlot {
  /** /buildings 模板的稳定编码；也是 SCENES / PLACE_BY_CODE 的键。 */
  code: string
  kind: SceneKind
  x: number
  z: number
  y?: number
  yaw: number
  col: [number, number]
  light?: number
}

export const SCENES: Record<string, ScenePlot> = {
  // 西岸：搬运 / 服务 / 身法桩
  porter: { code: 'porter', kind: 'porter', x: -13.2, z: 39.7, yaw: WEST, col: [1.4, 1.1] },
  tavern_waiter: { code: 'tavern_waiter', kind: 'waiter', x: -10.95, z: 13.2, yaw: WEST, col: [0.65, 0.95] },
  training_agility: { code: 'training_agility', kind: 'stakes', x: -13.2, z: -41.8, yaw: WEST, col: [1.6, 1.6] },
  patrol_guard: { code: 'patrol_guard', kind: 'guard', x: 12.4, z: -8.5, yaw: EAST, col: [1.2, 0.9] },
  // 西岸后巷：熔铁 / 账房 / 伐木 / 任务栏 / 拾荒 / 睡岗
  smeltery: { code: 'smeltery', kind: 'smelter', x: -24.6, z: 25, yaw: WEST, col: [2.0, 1.8] },
  scribe: { code: 'scribe', kind: 'clue', x: -24.6, z: 14, yaw: WEST, col: [1.6, 1.2] },
  lumber_mill: { code: 'lumber_mill', kind: 'lumber', x: -24.6, z: 5.5, yaw: WEST, col: [2.4, 1.8] },
  task_board: { code: 'task_board', kind: 'board', x: -24.6, z: -2.5, yaw: WEST, col: [1.9, 1.0] },
  scavenge: { code: 'scavenge', kind: 'camp', x: -24.6, z: -30.5, yaw: WEST, col: [2.2, 1.8] },
  night_watch_sleep: { code: 'night_watch_sleep', kind: 'sleep', x: -24.6, z: -37.5, yaw: WEST, col: [1.4, 1.0] },
  // 西台地：矿 / 石 / 窑 / 悟道
  iron_mine: { code: 'iron_mine', kind: 'mine', x: -37.5, z: -4, y: 2.6, yaw: WEST, col: [2.4, 1.7] },
  quarry: { code: 'quarry', kind: 'quarry', x: -37.5, z: -14, y: 2.6, yaw: WEST, col: [2.5, 1.8] },
  charcoal_kiln: { code: 'charcoal_kiln', kind: 'kiln', x: -37.5, z: -24, y: 2.6, yaw: WEST, col: [2.1, 1.7] },
  training_intelligence: { code: 'training_intelligence', kind: 'hermit', x: -38.5, z: 12, y: 2.6, yaw: WEST, col: [1.6, 1.4] },
  clue_bureau: { code: 'clue_bureau', kind: 'clue', x: -33.5, z: -41.5, y: 2.6, yaw: Math.PI / 4, col: [1.7, 1.7] },
  // 东岸：戏台 / 祭坛 / 荷官 / 集市 / 转盘 / 信使 / 猪圈
  // 戏台收进医馆与茶戏楼之间真正的山墙缝中线，台口略向水街探出。
  music_pavilion: { code: 'music_pavilion', kind: 'stage', x: 15.65, z: 20.4, yaw: EAST, col: [1.8, 2.9], light: 5 },
  pet_evolution_altar: { code: 'pet_evolution_altar', kind: 'altar', x: 15, z: -26, yaw: EAST, col: [1.9, 1.9] },
  // 后巷服务带统一后退到 x≈24.1，给巷心与店前站位留出肩宽。
  casino_dealer: { code: 'casino_dealer', kind: 'dealer', x: 24.1, z: 12.25, yaw: EAST, col: [1.32, 1.3] },
  personal_market: { code: 'personal_market', kind: 'flea', x: 24.8, z: -2.85, yaw: EAST, col: [2.3, 1.7] },
  // 信使让开东横街口，转盘略向南收，三摊沿 z 向拉开。
  courier: { code: 'courier', kind: 'courier', x: 24.1, z: -28, yaw: EAST, col: [1.3, 1.0] },
  pigsty_cleaning: { code: 'pigsty_cleaning', kind: 'pigsty', x: 24.1, z: -34.4, yaw: EAST, col: [1.9, 1.5] },
  lucky_wheel: { code: 'lucky_wheel', kind: 'wheel', x: 24.2, z: -22.2, yaw: EAST, col: [1.8, 1.5], light: 4.5 },
  // 东台地：碑林纪念园
  flower_shop: { code: 'flower_shop', kind: 'flower', x: 37.5, z: -4, y: 2.6, yaw: EAST, col: [1.6, 1.3] },
  fallen_memorial: { code: 'fallen_memorial', kind: 'steles', x: 37.5, z: -13.5, y: 2.6, yaw: EAST, col: [2.6, 1.6] },
  transcendent_assessment_court: { code: 'transcendent_assessment_court', kind: 'pavilion', x: 37.5, z: -24, y: 2.6, yaw: EAST, col: [2.3, 2.3] },
  tavern_owner_statue: { code: 'tavern_owner_statue', kind: 'statue', x: 37.5, z: -34, y: 2.6, yaw: EAST, col: [1.6, 1.6] },
  // 南口许愿池：挪到南墙前东侧，不再堵死东后巷
  wish_pool: { code: 'wish_pool', kind: 'pool', x: 24.8, z: 41.1, yaw: Math.PI, col: [2.3, 2.4], light: 4.5 },
}

/** 每栋楼按开间均分沿街净宽。 */
for (const z of ZONES) {
  const n = z.bays.length
  z.bays.sort((a, b) => a.o - b.o)
  z.bays.forEach((bay, i) => {
    bay.w = z.w / n
    bay.o = -z.w / 2 + (i + 0.5) * (z.w / n)
  })
}

/** 拾取节点仍在原街面；渲染时整组退回，门墙离楼体正面仅 6cm。 */
export const BAY_RECESS = 1.8
const BAY_NODE_PUSH = 0.06 + BAY_RECESS
export function bayNodeWorld(zone: ZoneDef, bay: ZoneBay): { x: number; z: number } {
  const dx = Math.sin(zone.yaw), dz = Math.cos(zone.yaw)
  const ax = Math.cos(zone.yaw), az = -Math.sin(zone.yaw)
  const push = zone.d / 2 + BAY_NODE_PUSH
  return { x: zone.x + dx * push + ax * bay.o, z: zone.z + dz * push + az * bay.o }
}

/** 门面锚点（玩家可站的街面点）：门面台阶之外再留一点站立空间 */
export function bayAnchorWorld(zone: ZoneDef, bay: ZoneBay): THREE.Vector3 {
  const node = bayNodeWorld(zone, bay)
  return new THREE.Vector3(
    node.x + Math.sin(zone.yaw) * 1.16,
    zone.y ?? 0,
    node.z + Math.cos(zone.yaw) * 1.16,
  )
}

export function sceneAnchorWorld(scene: ScenePlot): THREE.Vector3 {
  const sy = Math.abs(Math.sin(scene.yaw))
  const cy = Math.abs(Math.cos(scene.yaw))
  const push = sy * scene.col[0] + cy * scene.col[1] + 0.6
  return new THREE.Vector3(scene.x + Math.sin(scene.yaw) * push, scene.y ?? 0, scene.z + Math.cos(scene.yaw) * push)
}

export type MarketPlacement =
  | { kind: 'bay'; zone: ZoneDef; bay: ZoneBay }
  | { kind: 'scene'; scene: ScenePlot }

/** code → 在坊市中的唯一槽位。摆位只查这里，不查 /buildings 的实例 id。 */
const placementByCode = new Map<string, MarketPlacement>()
for (const zone of ZONES) {
  for (const bay of zone.bays) {
    if (!bay.code || placementByCode.has(bay.code)) throw new Error(`Duplicate or empty market bay code: ${bay.code}`)
    placementByCode.set(bay.code, { kind: 'bay', zone, bay })
  }
}
for (const [key, scene] of Object.entries(SCENES)) {
  if (!scene.code || scene.code !== key || placementByCode.has(scene.code)) {
    throw new Error(`Invalid or duplicate market scene code: ${key}`)
  }
  placementByCode.set(scene.code, { kind: 'scene', scene })
}
export const PLACE_BY_CODE: ReadonlyMap<string, MarketPlacement> = placementByCode

export interface MarketTemplateIdentity {
  code?: string | null
  handler_key?: string | null
  name?: string | null
  category?: string | null
}

/** 宿舍只归独立洞府场景；在坊市入口就排除，既不占槽位也不会变成待建占位。 */
export function isDormitoryTemplate(template: MarketTemplateIdentity | null | undefined): boolean {
  const category = template?.category?.trim().toLowerCase()
  const code = template?.code?.trim().toLowerCase() ?? ''
  return category === 'dormitory' || code.startsWith('dormitory_')
}

/** 摆位键：code → handler_key → name；三者皆空时返回空串，由坊市归入“未登记”。 */
export function slotCodeForTemplate(template: MarketTemplateIdentity | null | undefined): string {
  return template?.code?.trim() || template?.handler_key?.trim() || template?.name?.trim() || ''
}

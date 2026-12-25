/**
 * 场景坐标层（C1）：**所有坐标只存在 JSON 里**，改布局不改 TS。
 *
 * 坐标约定：three.js 世界坐标，x 右、y 上、z 朝门口；模型正面 = 局部 -Z；
 * 落地家具 y=0（合批壳的地面基准由 SHELL_FLOOR_Y 修正）。
 */
import hallJson from './tavern_hall.json'
import teaJson from './tea_house.json'
import springJson from './hot_spring.json'
import dormJson from './dorm.json'
import schoolJson from './skill_school.json'
import townJson from './town.json'

export type Vec3 = [number, number, number]
export type SceneId = 'tavern_hall' | 'tea_house' | 'hot_spring' | 'dorm' | 'skill_school' | 'town'

/** 该场景的座位数据从哪来：tavern=座位接口、dormitory=洞府接口、none=只摆设不绑数据 */
export type SeatSource = 'tavern' | 'dormitory' | 'none'

export interface PropPlacement {
  asset: string
  pos: Vec3
  yaw?: number
  anchor?: string
  footprint?: [number, number]
  note?: string
}

export interface SeatPlacement {
  seatKey: string
  zone: 'bar' | 'table'
  tableKey: string | null
  asset: string
  pos: Vec3
  yaw: number
  seatY: number
  topY: number
}

export interface TablePlacement {
  key: string
  label: string
  kind: 'pair' | 'round'
  center: Vec3
  asset: string
  footprint: [number, number]
}

export interface SceneLayout {
  scene_id: SceneId
  label: string
  kind: 'interior' | 'venue'
  /** 合批建筑壳（只有大堂有） */
  shell: string | null
  /** 没有壳时用来铺地的基础地板 */
  floor: string | null
  spawn: { x: number; z: number; yaw: number }
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  tables: TablePlacement[]
  seats: SeatPlacement[]
  props: PropPlacement[]
  lanterns: Vec3[]
  beams: Vec3[]
  tableware: { pos: Vec3; yaw?: number }[]
  anchors: Record<string, Vec3>
  /** 各景的锚点安全站位（first-person 走近锚点时的落点，避免站进池水/吧台） */
  anchorStand?: Record<string, [number, number]>
  /** 额外显式碰撞盒（如洞廊隔墙、门洞侧墙） */
  colliders?: Box2[]
  /** 仅用于运行时生成、不直接摆在 layout.props 里的额外资产（例如洞府静卧剪影） */
  extraAssets?: string[]
}

/** 合批壳的行走面在 y=0.165，加载时下移，使「y=0 落地」成立 */
export const SHELL_FLOOR_Y = 0.165
/** 灯笼吊点高度（壳顶棚下沿 7.145） */
export const LANTERN_HANG_Y = 7.14
/** 壁炉火光点 */
export const HEARTH_LIGHT_POS: Vec3 = [-10.4, 1.5, -5.6]

export const SCENES: Record<SceneId, SceneLayout> = {
  tavern_hall: hallJson as unknown as SceneLayout,
  tea_house: teaJson as unknown as SceneLayout,
  hot_spring: springJson as unknown as SceneLayout,
  dorm: dormJson as unknown as SceneLayout,
  skill_school: schoolJson as unknown as SceneLayout,
  town: townJson as unknown as SceneLayout,
}

export function sceneLayout(id: SceneId): SceneLayout {
  return SCENES[id]
}

export function yawTo(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz)
}

export function seatPlacementIn(layout: SceneLayout, seatKey: string): SeatPlacement | undefined {
  return layout.seats.find((s) => s.seatKey === seatKey)
}

export interface Box2 {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  label: string
}

function toBox(x: number, z: number, footprint: [number, number], yaw: number, label: string): Box2 {
  const quarter = Math.abs(Math.round(yaw / (Math.PI / 2))) % 2 === 1
  const w = quarter ? footprint[1] : footprint[0]
  const d = quarter ? footprint[0] : footprint[1]
  return { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, label }
}

/** 第一人称碰撞盒：带 footprint 的陈设 + 桌子 */
export function sceneColliders(layout: SceneLayout): Box2[] {
  const out: Box2[] = []
  for (const box of layout.colliders ?? []) out.push({ ...box })
  for (const prop of layout.props) {
    if (!prop.footprint) continue
    out.push(toBox(prop.pos[0], prop.pos[2], prop.footprint, prop.yaw ?? 0, prop.anchor ?? prop.asset))
  }
  for (const table of layout.tables) {
    if (!table.asset) continue
    out.push(toBox(table.center[0], table.center[2], table.footprint, 0, table.key))
  }
  // 洞府床榻也必须有与外观相符的碰撞，避免第一人称穿过床铺。
  if (layout.scene_id === 'dorm') {
    for (const seat of layout.seats) {
      out.push(toBox(seat.pos[0], seat.pos[2], [1.95, 0.82], seat.yaw, `bed:${seat.seatKey}`))
    }
  }
  return out
}

/** 场景需要预加载的资产 key */
export function sceneAssetKeys(layout: SceneLayout): string[] {
  const keys = new Set<string>()
  if (layout.shell) keys.add(layout.shell)
  if (layout.floor) keys.add(layout.floor)
  for (const p of layout.props) keys.add(p.asset)
  for (const s of layout.seats) keys.add(s.asset)
  for (const t of layout.tables) if (t.asset) keys.add(t.asset)
  if (layout.lanterns.length) keys.add('SM_lantern_L0')
  if (layout.beams.length) keys.add('SM_beam_L0')
  if (layout.tableware.length) keys.add('SM_tableware_L0')
  for (const key of layout.extraAssets ?? []) keys.add(key)
  return [...keys]
}

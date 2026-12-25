import { apiGet, apiPost } from './client'
import type { SceneId, SeatSource } from '../data/placement'
import type { SeatSnapshot } from '../types'
import type { WireSeat, WireSnapshot, WireDrink, WireFood, WireMainAdventurer } from '../types'

// 每个场景的座位/菜单/写接口。路径全部来自修仙包 routes.py 实测（doc/05 §2）。
export interface SceneApi {
  /** 座位数据来源：tavern=正常座位接口；dormitory=洞府床铺（只读）；none=纯摆设 */
  seatSource: SeatSource
  seatsPath: string
  menuPath: string
  /** 菜单在 data 里的键名 */
  menuKey: 'drinks' | 'foods' | 'teas'
  menuLabel: string
  sitBody: (adventurerId: number) => Record<string, unknown>
  orderBody: (key: string) => Record<string, unknown>
  orderSuffix: string
}

export const SCENE_API: Record<SceneId, SceneApi> = {
  tavern_hall: {
    seatSource: 'tavern',
    seatsPath: '/tavern/seats',
    menuPath: '/tavern/drinks',
    menuKey: 'drinks',
    menuLabel: 'Order a drink',
    sitBody: (adventurerId) => ({ adventurer_id: adventurerId }),
    orderBody: (key) => ({ drink_key: key }),
    orderSuffix: 'order',
  },
  tea_house: {
    seatSource: 'tavern',
    seatsPath: '/tea-house/seats',
    menuPath: '/tea-house/teas',
    menuKey: 'teas',
    menuLabel: 'Order tea',
    sitBody: (adventurerId) => ({ adventurer_id: adventurerId }),
    orderBody: (key) => ({ tea_key: key }),
    orderSuffix: 'order',
  },
  hot_spring: {
    seatSource: 'tavern',
    seatsPath: '/hot-spring/seats',
    menuPath: '/hot-spring/drinks',
    menuKey: 'drinks',
    menuLabel: 'Order a spring drink',
    sitBody: (adventurerId) => ({ adventurer_id: adventurerId }),
    orderBody: (key) => ({ drink_key: key }),
    orderSuffix: 'order',
  },
  dorm: {
    seatSource: 'dormitory',
    seatsPath: '/dormitory',
    menuPath: '',
    menuKey: 'teas',
    menuLabel: 'Beds',
    sitBody: (adventurerId) => ({ adventurer_id: adventurerId }),
    orderBody: (key) => ({ tea_key: key }),
    orderSuffix: 'order',
  },
  town: {
    seatSource: 'none',
    seatsPath: '',
    menuPath: '',
    menuKey: 'teas',
    menuLabel: 'Plot',
    sitBody: (adventurerId) => ({ adventurer_id: adventurerId }),
    orderBody: (key) => ({ tea_key: key }),
    orderSuffix: 'order',
  },
  skill_school: {
    seatSource: 'none',
    seatsPath: '',
    menuPath: '',
    menuKey: 'teas',
    menuLabel: 'Study',
    sitBody: (adventurerId) => ({ adventurer_id: adventurerId }),
    orderBody: (key) => ({ tea_key: key }),
    orderSuffix: 'order',
  },
}

export interface MenuItem {
  key: string
  name: string
  icon: string
  price: number
  desc: string
}

export function fetchSceneSeats(scene: SceneId) {
  return apiGet<WireSnapshot>(SCENE_API[scene].seatsPath)
}

export async function fetchSceneMenu(scene: SceneId): Promise<MenuItem[]> {
  const api = SCENE_API[scene]
  const data = await apiGet<Record<string, WireDrink[] | WireFood[]>>(api.menuPath)
  const list = (data[api.menuKey] ?? []) as WireDrink[]
  return list.map((item) => ({
    key: item.key,
    name: item.name,
    icon: item.icon,
    price: item.price ?? 0,
    desc: item.desc ?? '',
  }))
}

export function fetchTavernFoods() {
  return apiGet<{ foods: WireFood[] }>('/tavern/foods')
}

export function fetchMainAdventurer() {
  return apiGet<WireMainAdventurer>('/main-adventurer')
}

export function postSit(scene: SceneId, seatId: number, adventurerId: number) {
  const api = SCENE_API[scene]
  return apiPost<Record<string, unknown>>(`${api.seatsPath}/${seatId}/sit`, api.sitBody(adventurerId))
}

export function postLeave(scene: SceneId, seatId: number) {
  return apiPost<Record<string, unknown>>(`${SCENE_API[scene].seatsPath}/${seatId}/leave`)
}

export function postOrder(scene: SceneId, seatId: number, key: string) {
  const api = SCENE_API[scene]
  return apiPost<Record<string, unknown>>(`${api.seatsPath}/${seatId}/${api.orderSuffix}`, api.orderBody(key))
}

export function postOrderFood(seatId: number, foodKey: string) {
  return apiPost<Record<string, unknown>>(`/tavern/seats/${seatId}/order-food`, { food_key: foodKey })
}

// 座位 id → seat_key：按 (zone, table_key) 分组 + id 升序，顺序对到布局表。
export function mapWireSeats(wire: WireSeat[], layoutSeats: { seatKey: string; zone: 'bar' | 'table'; tableKey: string | null }[]) {
  const problems: string[] = []
  const sorted = [...wire]
    .map((s) => ({ ...s, zone: s.zone ?? ('table' as const) }))
    .sort((a, b) => a.id - b.id)
  const used = new Set<number>()
  const mapping: { id: number; seatKey: string; wire: WireSeat }[] = []
  for (const target of layoutSeats) {
    const found = sorted.find(
      (s) =>
        !used.has(s.id) &&
        s.zone === target.zone &&
        (target.tableKey === null ? !s.table_key : s.table_key === target.tableKey),
    )
    if (!found) {
      problems.push(`${target.seatKey}: no matching seat on the server`)
      continue
    }
    used.add(found.id)
    mapping.push({ id: found.id, seatKey: target.seatKey, wire: found })
  }
  if (mapping.length !== wire.length) {
    problems.push(`Seat count mismatch: layout ${layoutSeats.length}, backend ${wire.length}`)
  }
  return { mapping, problems }
}

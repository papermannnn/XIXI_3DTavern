import { apiGet } from './client'
import type { SeatSnapshot } from '../types'

/**
 * 洞府（C4）：床位是「服务端已裁定」的占用状态，这里只读展示。
 * 本会话授权范围内没有床位写接口的凭据，所以不做入座/换床操作。
 * 注意：实测 12 房共 32 张床（doc/05 写的 28 是调研值，以实测为准）。
 */
export interface DormBed {
  adventurer_id: number | null
  adventurer_name: string | null
  owner_id: number | null
  status: string | null
}

export interface DormRoom {
  id: number
  name: string
  level: number
  building_status: string | null
  is_mine: boolean
  can_move_in: boolean
  capacity: number
  upgrade_progress_percent: number | null
  upgrade_description: string | null
  beds: DormBed[]
}

export interface DormSnapshot {
  server_time: string
  rooms: DormRoom[]
}

export function fetchDormitory() {
  return apiGet<{ has_next: boolean; has_prev: boolean; page: number; pages: number; per_page: number; rooms: DormRoom[]; total: number }>('/dormitory')
}

/** 把床位映射到摆位表：seat_key 约定 bed:{roomId}:{index} */
export function mapDormBeds(rooms: DormRoom[], layoutSeats: { seatKey: string }[]): SeatSnapshot[] {
  const problems: string[] = []
  const out: SeatSnapshot[] = []
  for (const room of rooms) {
    (room.beds ?? []).forEach((bed, index) => {
      const seatKey = `bed:${room.id}:${index}`
      if (!layoutSeats.some((s) => s.seatKey === seatKey)) {
        problems.push(`${seatKey}: no such bed in the placement table`)
        return
      }
      out.push({
        id: bed.adventurer_id ?? room.id * 100 + index,
        seat_key: seatKey,
        zone: 'table',
        table_key: `room_${room.id}`,
        table_label: room.name,
        label: `${room.name} · Bed ${index + 1}/${room.capacity ?? room.beds?.length ?? 0}`,
        adventurer: bed.adventurer_name
          ? { id: bed.adventurer_id ?? 0, name: bed.adventurer_name, is_mine: false }
          : null,
        drink: null,
        food: null,
        chatter: bed.status ?? null,
        incoming_treat_requests: [],
      })
    })
  }
  if (problems.length) console.warn('[dorm] 床位映射异常：', problems)
  return out
}

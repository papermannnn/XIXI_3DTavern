import { computed, reactive, ref } from 'vue'
import type { SeatSnapshot, WireMainAdventurer, WireSeat, WireSnapshot } from '../types'
import { ApiError, apiPost } from '../api/client'
import { isSignedIn, session } from './auth-store'
import { fetchDormitory, mapDormBeds } from '../api/dormitory'
import {
  SCENE_API,
  fetchMainAdventurer,
  fetchSceneMenu,
  fetchSceneSeats,
  fetchTavernFoods,
  mapWireSeats,
  postLeave,
  postOrder,
  postOrderFood,
  postSit,
  type MenuItem,
} from '../api/scenes'
import { SCENES, type SceneId } from './placement'
import { appearanceOf } from './appearance'
import { TAVERN_DRINKS, TAVERN_FOODS } from './menu'
import mockJson from './tavern-seats.mock.json'
import teaSeatsFixture from './fixtures/api/tea-house_seats.json'
import hotSpringSeatsFixture from './fixtures/api/hot-spring_seats.json'
import dormitoryFixture from './fixtures/api/dormitory.json'

/**
 * 数据层（B4/B6 + C3）：按场景切换座位来源。
 *
 * 红线不变：
 *  - 禁止乐观更新：写操作成功 → 重新拉快照 → 才动 3D。
 *  - 失败原样透出后端 message。
 *  - 连不上后端 → 离线演示 + 明确横幅，写操作禁用。
 */

export type DataMode = 'loading' | 'live' | 'offline' | 'auth-error'

const POLL_INTERVAL_MS = 15_000

export const activeScene = ref<SceneId>('tavern_hall')
export const sceneVersion = ref(0)
export const seats = reactive<SeatSnapshot[]>([])
export const menu = ref<MenuItem[]>(TAVERN_DRINKS)
export const foods = ref(TAVERN_FOODS)
export const mode = ref<DataMode>('loading')
export const statusMessage = ref<string>('')
export const lastSyncAt = ref(0)
export const serverOffsetMs = ref(0)
export const mainAdventurerId = ref<number | null>(null)
export const mainAdventurerName = ref('')
export const mainSelectionPending = ref(false)
let rosterVersion = 0

export function invalidateRoster() {
  rosterVersion++
  mainAdventurerName.value = ''
  mainAdventurerId.value = null
}

export const layout = computed(() => SCENES[activeScene.value])
export const menuLabel = computed(() => SCENE_API[activeScene.value].menuLabel)
export const isLive = computed(() => isSignedIn.value && mode.value === 'live')
export const seatedCount = computed(() => seats.filter((s) => s.adventurer).length)
export const barSeats = computed(() => seats.filter((s) => s.zone === 'bar'))
export const tableSeats = computed(() => seats.filter((s) => s.zone === 'table'))
export const serverTime = computed(() => Date.now() + serverOffsetMs.value)
export const modeLabel = computed(() => {
  if (mode.value === 'live') return 'Live data'
  if (mode.value === 'offline') return 'Offline demo data'
  if (mode.value === 'auth-error') return 'Session expired'
  return 'Loading'
})

function withAppearance(seat: SeatSnapshot): SeatSnapshot {
  if (seat.adventurer) seat.adventurer.appearance = appearanceOf(seat.adventurer.name)
  return seat
}

function applyWire(wire: WireSnapshot) {
  const current = layout.value
  const { mapping, problems } = mapWireSeats(wire.seats as WireSeat[], current.seats)
  if (problems.length) console.warn('[seats] seat mapping problems:', problems)
  const next = mapping.map(({ seatKey, wire: seat }) => {
    const drink = (seat as unknown as { drink?: any; tea?: any }).drink ?? (seat as unknown as { tea?: any }).tea ?? null
    return withAppearance({
      id: seat.id,
      seat_key: seatKey,
      zone: seat.zone ?? 'table',
      table_key: seat.table_key ?? null,
      table_label: seat.table_label ?? null,
      label: seat.label,
      adventurer: seat.adventurer ? { id: seat.adventurer.id, name: seat.adventurer.name, is_mine: seat.adventurer.is_mine } : null,
      drink: drink ? { key: drink.key, name: drink.name, icon: drink.icon, price: drink.price, text: drink.text ?? null } : null,
      food: seat.food
        ? {
            key: seat.food.key,
            name: seat.food.name,
            icon: seat.food.icon,
            price: seat.food.price,
            expires_at: seat.food.expires_at ?? null,
            duration_minutes: seat.food.duration_minutes,
          }
        : null,
      chatter: seat.chatter ?? null,
      incoming_treat_requests: seat.incoming_treat_requests ?? [],
    })
  })
  seats.splice(0, seats.length, ...next)
}

const offlineSeats = (mockJson as unknown as { seats: SeatSnapshot[] }).seats.map((seat, index) => ({
  ...seat,
  id: seat.id ?? index + 1,
  chatter: seat.chatter ?? null,
  incoming_treat_requests: seat.incoming_treat_requests ?? [],
}))

function loadOfflineSnapshot(reason: string) {
  if (activeScene.value === 'tea_house' || activeScene.value === 'hot_spring') {
    // 美术验收用本地测试快照（真实响应样本），不触达任何后端。
    const fixture = activeScene.value === 'tea_house' ? teaSeatsFixture : hotSpringSeatsFixture
    const wire = (fixture as unknown as { data: { seats: WireSeat[] } }).data.seats
    applyWire({ server_time: new Date().toISOString(), seats: wire })
  } else if (activeScene.value === 'dorm') {
    const rooms = (dormitoryFixture as unknown as { data: { rooms: never[] } }).data.rooms
    seats.splice(0, seats.length, ...mapDormBeds(rooms, layout.value.seats))
  } else if (activeScene.value === 'tavern_hall') {
    seats.splice(0, seats.length, ...offlineSeats.map((s) => withAppearance({ ...s })))
  } else {
    seats.splice(0, seats.length, ...[])
  }
  mode.value = 'offline'
  statusMessage.value = reason
}

function handleReadError(error: unknown) {
  if (error instanceof ApiError && error.kind === 'auth') {
    mode.value = 'auth-error'
    statusMessage.value = error.message
    return
  }
  if (error instanceof ApiError && (error.kind === 'network' || error.status >= 500)) {
    loadOfflineSnapshot('Cannot reach the backend — switched to offline demo data (nothing is submitted)')
    return
  }
  statusMessage.value = error instanceof Error ? error.message : String(error)
}

let inflight: Promise<void> | null = null

export function refreshSeats(): Promise<void> {
  if (!isSignedIn.value) {
    loadOfflineSnapshot('Guest preview · Sign in to take a seat or place an order.')
    return Promise.resolve()
  }
  if (inflight) return inflight
  const scene = activeScene.value
  const pending = (async () => {
    const sentAt = Date.now()
    try {
      if (SCENE_API[scene].seatSource === 'dormitory') {
        // 洞府：床位是服务端已裁定的占用状态，只读展示
        const data = await fetchDormitory()
        if (scene !== activeScene.value) return
        const mapped = mapDormBeds(data.rooms as never[], layout.value.seats)
        seats.splice(0, seats.length, ...mapped)
        mode.value = 'live'
        statusMessage.value = ''
        lastSyncAt.value = Date.now()
      } else if (SCENE_API[scene].seatSource === 'none') {
        seats.splice(0, seats.length, ...[])
        mode.value = 'live'
        statusMessage.value = scene === 'town' ? 'Market plots follow the server’s built state. Open the personal market to trade.' : "Artisans' Hall has no interactive stations yet (display only)"
        lastSyncAt.value = Date.now()
      } else {
        const wire = await fetchSceneSeats(scene)
        const receivedAt = Date.now()
        if (scene !== activeScene.value) return
        applyWire(wire)
        const serverMs = Date.parse(wire.server_time)
        if (Number.isFinite(serverMs)) serverOffsetMs.value = serverMs - (sentAt + receivedAt) / 2
        mode.value = 'live'
        statusMessage.value = ''
        lastSyncAt.value = Date.now()
      }
    } catch (error) {
      if (scene === activeScene.value) handleReadError(error)
    }
  })()
  inflight = pending
  return pending.finally(() => {
    if (inflight === pending) inflight = null
  })
}

export async function loadMenu() {
  if (!isSignedIn.value) return
  const scene = activeScene.value
  if (SCENE_API[scene].menuPath) {
    try {
      const items = await fetchSceneMenu(scene)
      if (scene === activeScene.value && items.length) menu.value = items
    } catch {
      if (scene === 'tavern_hall') menu.value = TAVERN_DRINKS
    }
  }
  if (scene === 'tavern_hall') {
    try {
      const data = await fetchTavernFoods()
      if (data.foods?.length) {
        foods.value = data.foods.map((f) => ({
          key: f.key,
          name: f.name,
          icon: f.icon,
          price: f.price ?? 0,
          duration_minutes: f.duration_minutes ?? 0,
          stamina_restore: f.stamina_restore ?? 0,
          hp_restore: f.hp_restore ?? 0,
          desc: f.desc ?? '',
        }))
      }
    } catch {
      foods.value = TAVERN_FOODS
    }
  }
}

let pollTimer: number | null = null

function tick() {
  if (document.visibilityState === 'hidden') return
  void refreshSeats()
}

export function startPolling() {
  stopPolling()
  void refreshSeats()
  if (!isSignedIn.value) return
  pollTimer = window.setInterval(tick, POLL_INTERVAL_MS)
  document.addEventListener('visibilitychange', onVisibility)
}

function onVisibility() {
  if (document.visibilityState === 'visible') void refreshSeats()
}

export function stopPolling() {
  if (pollTimer !== null) window.clearInterval(pollTimer)
  pollTimer = null
  document.removeEventListener('visibilitychange', onVisibility)
}

export async function switchScene(id: SceneId, options: { localStory?: boolean } = {}) {
  if (id === activeScene.value) return
  activeScene.value = id
  inflight = null
  seats.splice(0, seats.length, ...[])
  mode.value = 'loading'
  statusMessage.value = ''
  sceneVersion.value += 1
  // App resumes regular seat and menu reads when a local story closes.
  if (options.localStory) return
  await loadMenu()
  await refreshSeats()
}

export function findSeat(seatKey: string): SeatSnapshot | undefined {
  return seats.find((s) => s.seat_key === seatKey)
}

export interface WriteResult {
  ok: boolean
  message: string
}

async function runWrite(action: () => Promise<unknown>, successText: string): Promise<WriteResult> {
  if (!isLive.value) {
    return { ok: false, message: 'Offline demo data — this action is not submitted to the server' }
  }
  try {
    await action()
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
  await refreshSeats()
  if (mode.value !== 'live') return { ok: true, message: `${successText} (snapshot refresh failed; retrying shortly)` }
  return { ok: true, message: successText }
}

export async function refreshMainAdventurer(): Promise<WireMainAdventurer | null> {
  if (!isSignedIn.value) return null
  try {
    const account = session.value
    const version = rosterVersion
    const main = await fetchMainAdventurer()
    if (session.value !== account || version !== rosterVersion) return null
    const id = main.main_adventurer_id ?? main.candidates?.[0]?.id
    const hero = main.candidates.find(item => item.id === id && Number.isSafeInteger(id) && id > 0)
    if (id != null && !hero) throw new Error('Invalid active adventurer.')
    mainAdventurerName.value = hero?.name ?? ''
    mainAdventurerId.value = hero?.id ?? null
    return main
  } catch {
    return null
  }
}

export async function selectMainAdventurer(id: number) {
  if (!isSignedIn.value || !Number.isSafeInteger(id) || id <= 0) throw new Error('Select a valid adventurer.')
  const account = session.value
  mainSelectionPending.value = true
  invalidateRoster()
  try {
    const result = await apiPost<{ main_adventurer_id: number; name: string }>('/' + id + '/main-adventurer')
    if (session.value !== account) throw new Error('Your account changed while saving the main adventurer.')
    const roster = await refreshMainAdventurer()
    if (!roster) throw new Error('The server could not confirm your adventurers. Refresh and check again.')
    if (mainAdventurerId.value !== id) throw new Error('The server did not confirm this main adventurer.')
    return result
  } finally {
    mainSelectionPending.value = false
  }
}

export async function ensureMainAdventurer(): Promise<number | null> {
  if (!isLive.value) return null
  if (mainAdventurerId.value !== null) return mainAdventurerId.value
  await refreshMainAdventurer()
  return mainAdventurerId.value
}

export async function sitSeat(seatKey: string): Promise<WriteResult> {
  const seat = findSeat(seatKey)
  if (!seat) return { ok: false, message: 'Seat not found' }
  const adventurerId = await ensureMainAdventurer()
  if (adventurerId === null) return { ok: false, message: 'No adventurer available to take a seat' }
  const scene = activeScene.value
  return runWrite(() => postSit(scene, seat.id, adventurerId), 'Seated')
}

export function leaveSeat(seatKey: string): Promise<WriteResult> {
  const seat = findSeat(seatKey)
  if (!seat) return Promise.resolve({ ok: false, message: 'Seat not found' })
  const scene = activeScene.value
  return runWrite(() => postLeave(scene, seat.id), 'Left the seat')
}

export function orderItem(seatKey: string, itemKey: string): Promise<WriteResult> {
  const seat = findSeat(seatKey)
  if (!seat) return Promise.resolve({ ok: false, message: 'Seat not found' })
  const scene = activeScene.value
  const text = scene === 'tea_house' ? 'Tea is brewed' : scene === 'hot_spring' ? 'Spring drink served' : 'Ordered — the drink is on the table'
  return runWrite(() => postOrder(scene, seat.id, itemKey), text)
}

export function orderFood(seatKey: string, foodKey: string): Promise<WriteResult> {
  const seat = findSeat(seatKey)
  if (!seat) return Promise.resolve({ ok: false, message: 'Seat not found' })
  return runWrite(() => postOrderFood(seat.id, foodKey), 'Food is served')
}

export function drinkOf(key: string | null | undefined) {
  if (!key) return null
  return menu.value.find((d) => d.key === key) ?? null
}

export function foodOf(key: string | null | undefined) {
  if (!key) return null
  return foods.value.find((f) => f.key === key) ?? null
}

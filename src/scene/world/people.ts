import * as THREE from 'three'
import { GeoBuilder } from './build'
import { buildArmFinish, buildHeadFinish, buildSleeveFinish, buildTorsoFinish } from './figureDetail'
import type { WorldMaterials } from './materials'
import { Rng, clamp, smoothstep } from './noise'
import {
  ANKLE, FOREARM, HEEL, TOE, UPPER_ARM, buildArm, buildHead, buildLeg, buildSkirt,
  buildSleeve, buildTorso, makeLook, type FigureLook,
} from './figureModel'

/**
 * 人物系统：袍装人物与轻量骨架（上身/头/双臂/袖袍/腿）。
 * - walk 按路线时间采样位置与步态；传入玩家时单独放慢受阻者的时钟。
 *   只沿 path 的闭合边行走（两点即往返）。
 * - 行走时自动朝行进方向，到站面向 yaw；转身、起步、停下均缓动。
 * - x/z 与 scale 沿用主场景布置；y 可选，给台面上的角色固定脚底高度。
 */

export type FigureAct = 'idle' | 'fan' | 'tray' | 'write' | 'sleep' | 'sweep' | 'walk' | 'greet' | 'tend' | 'scull'
export type FigureProp = 'basket' | 'umbrella' | 'scroll' | 'porter' | 'none'
export type FigureGender = 'female' | 'male' | 'androgynous'

export interface FigureSpec {
  x: number
  z: number
  yaw: number
  /** 固定脚底高度；未给时每次按 groundAt 贴合地形。 */
  y?: number
  scale?: number
  seated?: boolean
  robe?: number
  /** 外形性别只影响轮廓、发式和衣装重心，不改变骨架接口；不填时按 seed 错相。 */
  gender?: FigureGender
  hat?: 'cone' | 'cap' | 'none'
  sword?: boolean
  staff?: boolean
  /** 手持物：竹篮、纸伞、书卷、肩挑担；缺省 none。 */
  prop?: FigureProp
  /** 行为：缺省 idle（呼吸 + 重心 + 偶尔回头） */
  act?: FigureAct
  /** 闭合世界坐标路径，两点即两点之间往返；行走时不用 yaw 转向。 */
  path?: [number, number][]
  /** 米/秒 */
  speed?: number
  /** 抵达第 i 个路径点后停留的秒数 */
  pauses?: number[]
  /** 动作错相（弧度）；行人则为路线时间偏移（秒，0 从 path[0] 起算）。 */
  phase?: number
}


const TWO_PI = Math.PI * 2
const upVector = new THREE.Vector3(0, 1, 0), basketHandle = new THREE.Vector3()

const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const cyl = (rt: number, rb: number, h: number, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg)

interface Route {
  pts: [number, number][]
  lens: number[]
  cum: number[]
  total: number
  speed: number
  walkTime: number
  period: number
  stops: number[]
  offset: number
  stopYaw: number
  /** 每圈取整数步态周期，回到首点时不跳相。 */
  gaitCycles: number
}

interface RouteState { x: number; z: number; moving: boolean; yaw: number; travel: number; remaining: number }

export interface FigureRig {
  root: THREE.Group
  body: THREE.Group
  upper: THREE.Group
  torso: THREE.Group
  skirt: THREE.Group
  head: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  sleeveL: THREE.Group
  sleeveR: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  spec: FigureSpec
  phase: number
  route: Route | null
  facing: number
  move: number
  lastTime: number | null
  /** 玩家避让时的局部路线时钟；无 player 时每帧回到全局 time，保持旧采样。 */
  routeClock: number
  avoidance: number
  /** 当前动作的腕上道具（扇、笔、托盘、扫帚）。 */
  tool: THREE.Group | null
  prop: { kind: FigureProp; group: THREE.Group; rx: number; ry: number; rz: number } | null
}

function buildStool(materials: WorldMaterials, seed: number): THREE.Group {
  const b = new GeoBuilder(materials, seed)
  b.add('solid', cyl(0.255, 0.24, 0.055, 8), { pos: [0, 0.412, 0], color: 0x947048 })
  b.add('solid', cyl(0.235, 0.245, 0.03, 8), { pos: [0, 0.383, 0], color: 0x5a4030 })
  for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    b.add('solid', bx(0.052, 0.39, 0.052), { pos: [sx * 0.155, 0.193, sz * 0.155], rot: [sz * 0.08, 0, -sx * 0.08], color: 0x6b4a30 })
  }
  b.add('solid', bx(0.31, 0.035, 0.035), { pos: [0, 0.17, 0.14], color: 0x5a4030 })
  return b.build('figure-stool')
}

// ---------------------------------------------------------------- 手持戏物

function addFan(materials: WorldMaterials, seed: number, look: FigureLook): THREE.Group {
  const b = new GeoBuilder(materials, seed)
  for (let i = -2; i <= 2; i += 1) {
    const a = i * 0.25
    b.add('solid', bx(0.074, 0.31, 0.018), { pos: [Math.sin(a) * 0.185, Math.cos(a) * 0.185, 0], rot: [0, 0, -a], color: i % 2 === 0 ? 0xeadfbe : look.trim, groundAo: false })
  }
  for (const i of [-2, 0, 2]) {
    const a = i * 0.25
    b.add('solid', bx(0.013, 0.325, 0.024), { pos: [Math.sin(a) * 0.19, Math.cos(a) * 0.19, 0.004], rot: [0, 0, -a], color: 0x6b4a30, groundAo: false })
  }
  b.add('solid', cyl(0.026, 0.032, 0.095, 6), { pos: [0, -0.01, 0], color: 0x6b4a30, groundAo: false })
  b.add('solid', bx(0.045, 0.14, 0.015), { pos: [0.085, 0.31, 0.018], rot: [0, 0, -0.67], color: look.accent, groundAo: false })
  b.add('solid', bx(0.015, 0.11, 0.012), { pos: [0.04, 0.13, 0.023], color: look.accent, groundAo: false })
  return b.build('figure-fan')
}

function addBrush(materials: WorldMaterials, seed: number, look: FigureLook): THREE.Group {
  const b = new GeoBuilder(materials, seed)
  b.add('solid', cyl(0.012, 0.015, 0.13, 5), { pos: [0, 0.04, 0], color: 0x6b4a30, groundAo: false })
  b.add('solid', cyl(0.016, 0.017, 0.036, 5), { pos: [0, 0.113, 0], color: look.accent, groundAo: false })
  b.add('solid', cyl(0.022, 0.021, 0.018, 5), { pos: [0, -0.031, 0], color: 0x3a2b22, groundAo: false })
  b.add('solid', cyl(0.02, 0.006, 0.06, 6), { pos: [0, -0.068, 0], color: 0x2a2522, groundAo: false })
  return b.build('figure-brush')
}

function addTray(materials: WorldMaterials, seed: number, look: FigureLook): THREE.Group {
  const g = new THREE.Group()
  const b = new GeoBuilder(materials, seed)
  b.add('solid', cyl(0.2, 0.175, 0.032, 10), { pos: [0, -0.03, 0], color: 0xb08a5a, groundAo: false })
  b.add('solid', new THREE.TorusGeometry(0.19, 0.014, 4, 10).rotateX(Math.PI / 2), { pos: [0, -0.012, 0], color: 0x6b4a30, groundAo: false })
  b.add('solid', cyl(0.062, 0.08, 0.105, 7), { pos: [-0.07, 0.026, -0.015], color: look.accent, groundAo: false })
  b.add('solid', new THREE.SphereGeometry(0.035, 6, 4), { pos: [-0.07, 0.092, -0.015], color: 0xd7b46b, groundAo: false })
  b.add('solid', bx(0.032, 0.055, 0.045), { pos: [-0.155, 0.033, 0.015], rot: [0, 0, 0.45], color: look.accent, groundAo: false })
  for (const [cx, cz] of [[0.095, 0.03], [0.05, -0.085]] as const) {
    b.add('solid', cyl(0.045, 0.033, 0.038, 7), { pos: [cx, 0.002, cz], color: 0xd8cba8, groundAo: false })
    b.add('solid', cyl(0.036, 0.036, 0.006, 7), { pos: [cx, 0.02, cz], color: 0x8f5a3c, groundAo: false })
  }
  g.add(b.build('figure-tray'))
  return g
}

/** 扫帚不是独立摆设：杆身长在右臂的坐标里，肩轴每一次摆动都带动它。 */
function addBroom(materials: WorldMaterials, seed: number): THREE.Group {
  const b = new GeoBuilder(materials, seed)
  b.add('solid', cyl(0.023, 0.028, 1.54, 5), { pos: [0.072, -0.75, 0.015], color: 0x8a6a44, groundAo: false })
  b.add('solid', bx(0.37, 0.11, 0.042), { pos: [0.072, -1.475, 0.018], rot: [0.06, 0, 0], color: 0x8f7346, groundAo: false })
  for (let i = -2; i <= 2; i += 1) {
    b.add('solid', bx(0.05, 0.18, 0.03), { pos: [0.072 + i * 0.064, -1.58, 0.025 + Math.abs(i) * 0.01], rot: [0.1, 0, i * -0.06], color: i % 2 ? 0xb59a63 : 0xa68a56, groundAo: false })
  }
  b.add('solid', cyl(0.045, 0.045, 0.055, 6), { pos: [0.072, -1.425, 0.016], color: 0x624831, groundAo: false })
  const broom = b.build('figure-broom')
  ;(broom.children[0] as THREE.Mesh).geometry.translate(-0.072, 0.72, -0.018)
  return broom
}

/** 竹篮挂在左腕，藤编的横箍和半圆提梁均为实几何。 */
function addBasket(materials: WorldMaterials, seed: number, look: FigureLook): THREE.Group {
  const g = new THREE.Group()
  const b = new GeoBuilder(materials, seed)
  b.add('solid', cyl(0.175, 0.12, 0.23, 8), { pos: [0, -0.12, 0], color: 0xa88049, groundAo: false })
  b.add('solid', new THREE.TorusGeometry(0.171, 0.016, 4, 10).rotateX(Math.PI / 2), { pos: [0, -0.008, 0], color: 0x6e4b2b, groundAo: false })
  b.add('solid', new THREE.TorusGeometry(0.153, 0.010, 4, 10).rotateX(Math.PI / 2), { pos: [0, -0.12, 0], color: 0x7f5937, groundAo: false })
  b.add('solid', new THREE.TorusGeometry(0.132, 0.013, 4, 8, Math.PI), { pos: [0, 0.0, 0], color: 0x6e4b2b, groundAo: false })
  b.add('solid', new THREE.SphereGeometry(0.074, 6, 4), { pos: [-0.06, 0.006, 0.025], scale: [1, 0.8, 1], color: 0xb64d33, groundAo: false })
  b.add('solid', new THREE.SphereGeometry(0.064, 6, 4), { pos: [0.045, 0.0, 0.035], scale: [1, 0.85, 1], color: 0x7d9655, groundAo: false })
  b.add('solid', new THREE.SphereGeometry(0.09, 6, 4), { pos: [0.005, -0.04, -0.065], scale: [1.2, 0.6, 0.7], color: 0xd9c89c, groundAo: false })
  b.add('solid', bx(0.045, 0.03, 0.07), { pos: [-0.06, 0.062, 0.025], color: 0x49704a, groundAo: false })
  g.add(b.build('figure-basket'))
  return g
}

function addScroll(materials: WorldMaterials, seed: number, look: FigureLook): THREE.Group {
  const g = new THREE.Group()
  const b = new GeoBuilder(materials, seed)
  b.add('solid', bx(0.43, 0.23, 0.026), { pos: [0, 0, 0], color: 0xe5d9bb, groundAo: false })
  for (const sy of [-1, 1]) {
    b.add('solid', cyl(0.021, 0.021, 0.55, 6).rotateZ(Math.PI / 2), { pos: [0, sy * 0.125, 0], color: 0x6b4a30, groundAo: false })
    for (const sx of [-1, 1]) b.add('solid', bx(0.035, 0.062, 0.038), { pos: [sx * 0.282, sy * 0.125, 0], color: 0xc9a34e, groundAo: false })
  }
  for (let i = 0; i < 3; i += 1) {
    b.add('solid', bx(0.022, 0.15, 0.012), { pos: [-0.11 + i * 0.105, 0.014, 0.017], color: 0x3b3a32, groundAo: false })
  }
  b.add('solid', bx(0.075, 0.042, 0.022), { pos: [-0.155, 0.063, 0.013], color: look.accent, groundAo: false })
  for (const sx of [-1, 1]) b.add('solid', bx(0.02, 0.18, 0.018), { pos: [sx * 0.205, -0.19, 0], rot: [0, 0, sx * -0.13], color: look.accent, groundAo: false })
  g.position.set(0, 1.0, 0.425)
  g.rotation.x = -0.28
  g.add(b.build('figure-scroll'))
  return g
}

function addUmbrella(materials: WorldMaterials, seed: number, look: FigureLook): THREE.Group {
  const g = new THREE.Group()
  const b = new GeoBuilder(materials, seed)
  const px = 0.34, pz = 0.23
  b.add('solid', cyl(0.025, 0.032, 1.58, 6), { pos: [px, 1.38, pz], color: 0x6b4a30 })
  b.add('solid', cyl(0.04, 0.036, 0.21, 6), { pos: [px, 0.655, pz], color: 0x3d2e25 })
  b.add('solid', new THREE.ConeGeometry(0.78, 0.27, 12), { pos: [px, 2.055, pz], color: 0xe9d3a2, groundAo: false })
  b.add('solid', new THREE.TorusGeometry(0.777, 0.021, 4, 12).rotateX(Math.PI / 2), { pos: [px, 1.921, pz], color: look.accent, groundAo: false })
  b.add('solid', new THREE.TorusGeometry(0.42, 0.012, 4, 12).rotateX(Math.PI / 2), { pos: [px, 2.019, pz], color: 0x8e7451, groundAo: false })
  b.add('solid', cyl(0.018, 0.032, 0.075, 5), { pos: [px, 2.215, pz], color: 0x6b4a30, groundAo: false })
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * TWO_PI + 0.2
    b.add('solid', bx(0.022, 0.02, 0.49), { pos: [px + Math.sin(a) * 0.39, 2.072, pz + Math.cos(a) * 0.39], rot: [0.50, a, 0], color: 0x8e7451, groundAo: false })
  }
  g.add(b.build('figure-umbrella'))
  return g
}

function addPorter(materials: WorldMaterials, seed: number, look: FigureLook): THREE.Group {
  const g = new THREE.Group()
  const b = new GeoBuilder(materials, seed)
  b.add('solid', cyl(0.028, 0.038, 1.78, 6).rotateZ(Math.PI / 2), { pos: [0, 1.43, 0], color: 0x7a5637, groundAo: false })
  b.add('solid', bx(0.12, 0.035, 0.09), { pos: [0, 1.432, 0], color: 0x55402e, groundAo: false })
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) b.add('solid', bx(0.016, 0.5, 0.016), { pos: [sx * 0.72, 1.15, sz * 0.09], rot: [sz * -0.08, 0, 0], color: 0x9a8050, groundAo: false })
  }
  b.add('solid', cyl(0.185, 0.14, 0.31, 8), { pos: [-0.72, 0.79, 0], color: 0x9a8050, groundAo: false })
  b.add('solid', new THREE.TorusGeometry(0.185, 0.017, 4, 10).rotateX(Math.PI / 2), { pos: [-0.72, 0.945, 0], color: 0x6e4b2b, groundAo: false })
  b.add('solid', new THREE.SphereGeometry(0.145, 7, 4), { pos: [-0.72, 0.945, 0], scale: [1, 0.45, 1], color: 0xd6c590, groundAo: false })
  b.add('solid', bx(0.34, 0.3, 0.31), { pos: [0.72, 0.79, 0], color: 0x8a6238, groundAo: false })
  b.add('solid', bx(0.36, 0.045, 0.33), { pos: [0.72, 0.93, 0], color: 0xab8855, groundAo: false })
  b.add('solid', bx(0.05, 0.305, 0.32), { pos: [0.72, 0.79, 0], color: 0x5a4030, groundAo: false })
  b.add('solid', bx(0.34, 0.305, 0.05), { pos: [0.72, 0.79, 0], color: 0x5a4030, groundAo: false })
  b.add('solid', cyl(0.06, 0.07, 0.045, 7).rotateX(Math.PI / 2), { pos: [-0.4, 1.498, 0], rot: [0, 0, -0.36], color: look.accent, groundAo: false })
  g.add(b.build('figure-porter-load'))
  return g
}

// ---------------------------------------------------------------- 路线：纯时间采样

function makeRoute(spec: FigureSpec, scale: number): Route | null {
  if (!spec.path || spec.path.length < 2) return null
  if (!spec.path.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null
  const rawSpeed = spec.speed ?? 0.85
  if (!Number.isFinite(rawSpeed) || rawSpeed <= 0) return null
  const pts = spec.path.map((p) => [p[0], p[1]] as [number, number])
  const lens: number[] = []
  const cum: number[] = []
  let total = 0
  for (let i = 0; i < pts.length; i += 1) {
    cum.push(total)
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    lens.push(l)
    total += l
  }
  if (total <= 1e-6) return null
  const stops = pts.map((_, i) => {
    const v = spec.pauses?.[i]
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0
  })
  let stopsTotal = 0
  for (const s of stops) stopsTotal += s
  const walkTime = total / rawSpeed
  const period = walkTime + stopsTotal
  // 未指定 phase 时从 x/z 对应的第一点开始；需要错峰可显式给秒数。
  const offset = spec.phase ?? 0
  const gaitCycles = Math.max(1, Math.round(total / (0.82 * scale)), Math.ceil(total / (0.875 * scale)))
  return { pts, lens, cum, total, speed: rawSpeed, walkTime, period, stops, offset, stopYaw: spec.yaw, gaitCycles }
}

function routeAt(route: Route, time: number): RouteState {
  const clock = ((time + route.offset) % route.period + route.period) % route.period
  let arrive = 0
  for (let i = 0; i < route.pts.length; i += 1) {
    // 先在第 i 点停留，再走 i -> i+1。
    if (clock < arrive + route.stops[i]) {
      const p = route.pts[i]
      return { x: p[0], z: p[1], moving: false, yaw: route.stopYaw, travel: route.cum[i], remaining: arrive + route.stops[i] - clock }
    }
    arrive += route.stops[i]
    const len = route.lens[i]
    const dur = len / route.speed
    if (clock < arrive + dur) {
      const k = dur > 0 ? (clock - arrive) / dur : 0
      const a = route.pts[i], b = route.pts[(i + 1) % route.pts.length]
      const dx = b[0] - a[0], dz = b[1] - a[1]
      return {
        x: a[0] + dx * k, z: a[1] + dz * k,
        moving: len > 1e-6,
        yaw: Math.atan2(dx, dz),
        travel: route.cum[i] + len * k, remaining: arrive + dur - clock,
      }
    }
    arrive += dur
  }
  const p = route.pts[0]
  return { x: p[0], z: p[1], moving: false, yaw: route.stopYaw, travel: 0, remaining: 0 }
}

function shortestAngle(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

// ---------------------------------------------------------------- 骨架装配

/** 摆一个人物：返回带 update 的骨架句柄。所有部件都是真子节点，不写顶点。 */
export function buildFigure(materials: WorldMaterials, spec: FigureSpec): FigureRig {
  const seed = Math.round(Math.abs(spec.x * 131 + spec.z * 71)) + 5
  const rng = new Rng(seed)
  const act: FigureAct = spec.act ?? 'idle'
  const s = spec.scale && spec.scale > 0 ? spec.scale : rng.range(0.9, 1.06)
  const look = makeLook(spec, rng)
  const finish = typeof location === 'undefined' || new URLSearchParams(location.search).get("finish") !== "legacy"
  const makeArm = finish ? buildArmFinish : buildArm
  const makeSleeve = finish ? buildSleeveFinish : buildSleeve
  const seated = spec.seated === true
  const route = act === 'walk' && !seated ? makeRoute(spec, s) : null
  const root = new THREE.Group()
  root.name = 'figure'
  const body = new THREE.Group()
  body.name = 'figure-body'
  root.add(body)
  const upper = new THREE.Group()
  upper.name = 'figure-upper'
  upper.position.set(0, 0.82, 0)
  body.add(upper)
  const torso = (finish ? buildTorsoFinish : buildTorso)(materials, seed + 11, look, spec)
  torso.position.set(0, -0.82, 0)
  upper.add(torso)
  const head = (finish ? buildHeadFinish : buildHead)(materials, seed + 23, look, spec)
  head.position.set(0, 1.32, 0)
  torso.add(head)
  const armL = makeArm(materials, seed + 31, look)
  const armR = makeArm(materials, seed + 37, look)
  armL.position.set(-look.shoulder, 1.218, 0.012)
  armR.position.set(look.shoulder, 1.218, 0.012)
  torso.add(armL, armR)
  const sleeveL = makeSleeve(materials, seed + 41, -1, look, spec.prop === 'basket' || act === 'scull')
  const sleeveR = makeSleeve(materials, seed + 43, 1, look, ['fan', 'write', 'sweep', 'scull'].includes(act) || !!spec.prop)
  sleeveL.position.y = sleeveR.position.y = -UPPER_ARM
  armL.add(sleeveL)
  armR.add(sleeveR)
  const skirt = buildSkirt(materials, seed + 47, look, seated, !!route)
  skirt.position.y = 0.82
  body.add(skirt)
  // 脚直接挂根节点。重心起伏不会抬起支撑脚。
  const legL = buildLeg(materials, seed + 53, look, !!route)
  const legR = buildLeg(materials, seed + 59, look, !!route)
  root.add(legL, legR)
  if (seated && act !== 'sleep') root.add(buildStool(materials, seed + 61))

  let tool: THREE.Group | null = null
  if (act === 'fan') tool = addFan(materials, seed + 71, look)
  if (act === 'write') tool = addBrush(materials, seed + 73, look)
  if (act === 'tray') tool = addTray(materials, seed + 79, look)
  if (act === 'sweep') tool = addBroom(materials, seed + 83)
  if (tool) {
    tool.position.set(0, -FOREARM, 0.017)
    sleeveR.add(tool)
  }

  let prop: FigureRig['prop'] = null
  const requested: FigureProp | undefined = spec.prop
  if (requested && requested !== 'none') {
    let group: THREE.Group | null = null
    if (requested === 'basket') {
      group = addBasket(materials, seed + 101, look)
      group.position.set(0, -FOREARM, 0.015)
      sleeveL.add(group)
    } else if (requested === 'umbrella') {
      group = addUmbrella(materials, seed + 103, look)
      torso.add(group)
    } else if (requested === 'scroll') {
      group = addScroll(materials, seed + 107, look)
      torso.add(group)
    } else if (requested === 'porter') {
      group = addPorter(materials, seed + 109, look)
      torso.add(group)
    }
    if (group) prop = { kind: requested, group, rx: group.rotation.x, ry: group.rotation.y, rz: group.rotation.z }
  }


  const rig: FigureRig = {
    root, body, upper, torso, skirt, head, armL, armR, sleeveL, sleeveR, legL, legR,
    spec, phase: spec.phase ?? (seed % 628) / 100, route,
    facing: spec.yaw, move: 0, lastTime: null, routeClock: 0, avoidance: 1, tool, prop,
  }
  root.scale.setScalar(s)
  root.position.set(spec.x, spec.y ?? 0, spec.z)
  root.rotation.y = spec.yaw
  // 初帧也给完整姿态（真正的 y 在 crowd.update 中按 groundAt 求得）。
  updateFigure(rig, 0, () => (Number.isFinite(spec.y) ? spec.y! : 0))
  rig.lastTime = null
  return rig
}

type GroundAt = (x: number, z: number) => number

// 支撑半周期内相对身体匀速后移，抵消路径位移；离地后用同一条切线平滑接回。
function plantFoot(rig: FigureRig, leg: THREE.Group, side: number, g: number, groundAt: GroundAt) {
  const { root, route, move } = rig
  const scale = root.scale.y
  const x = side * (rig.spec.seated ? 0.113 : 0.106)
  let z = rig.spec.seated ? 0.309 : side * 0.021
  let lift = 0, roll = 0
  if (route) {
    const phase = (g / TWO_PI + (side > 0 ? 0.5 : 0)) % 1
    const u = Math.max(0, 2 * phase - 1)
    const stride = route.total / (route.gaitCycles * scale)
    z = z * (1 - move) + (0.25 - phase + u * u * (3 - 2 * u)) * stride * move
    lift = Math.sin(Math.PI * u) ** 2 * 0.078 * move
    roll = Math.sin(TWO_PI * u) * 0.144 * move
  }
  const sin = Math.sin(rig.facing), cos = Math.cos(rig.facing)
  const wx = root.position.x + (cos * x + sin * z) * scale
  const wz = root.position.z + (cos * z - sin * x) * scale
  const fixed = Number.isFinite(rig.spec.y)
  const level = fixed ? root.position.y : groundAt(wx, wz)
  let slope = 0, bank = 0
  if (!fixed) {
    const r = 0.063 * scale
    slope = (groundAt(wx + sin * r, wz + cos * r) - groundAt(wx - sin * r, wz - cos * r)) / (2 * r)
    bank = (groundAt(wx + cos * r, wz - sin * r) - groundAt(wx - cos * r, wz + sin * r)) / (2 * r)
  }
  const tilt = Math.atan(clamp(bank, -0.52, 0.52))
  const pitch = -Math.atan(clamp(slope, -0.52, 0.52) * Math.cos(tilt)) + roll
  leg.rotation.set(pitch, 0, tilt, 'ZXY')
  // 弧面上的切平面略低于实际鞋尖/后跟；以鞋底两个极值修正支撑高度。
  let contact = level
  if (pitch || tilt) {
    for (const end of [TOE, -HEEL]) {
      const dz = Math.cos(pitch) * end * scale
      const dx = Math.sin(tilt) * Math.sin(pitch) * end * scale
      const terrain = fixed ? level : groundAt(wx + cos * dx + sin * dz, wz - sin * dx + cos * dz)
      contact = Math.max(contact, terrain + Math.cos(tilt) * Math.sin(pitch) * end * scale)
    }
  }
  leg.position.set(x, (contact - root.position.y) / scale + lift, z)
  if (route) {
    const shin = leg.children[1]
    // 小腿从踝骨指向前屈的膝盖。鞋随桥面俯仰，小腿不随鞋反折。
    const ankleZ = z + ANKLE * Math.sin(pitch)
    const knee = 0.032 + lift * 1.43 + 0.29 * ankleZ
    const bend = Math.atan2(knee - ankleZ, 0.328 - lift * 0.43)
    shin.quaternion.copy(leg.quaternion).invert()
    shin.rotateX(bend)
  }
  return slope
}

function poseFigure(
  rig: FigureRig, time: number, routeState: RouteState | null,
  groundAt: (x: number, z: number) => number,
) {
  const spec = rig.spec
  const act: FigureAct = spec.act ?? 'idle'
  const localAct: FigureAct = act === 'walk' && routeState ? 'walk' : act === 'walk' ? 'idle' : act
  const seated = spec.seated === true
  rig.root.position.y = Number.isFinite(spec.y) ? spec.y! : groundAt(rig.root.position.x, rig.root.position.z)
  const phase = rig.phase
  const t = time
  const move = rig.move
  const g = routeState && localAct === 'walk' && rig.route
    ? (routeState.travel / rig.route.total) * rig.route.gaitCycles * TWO_PI
    : 0
  const swing = Math.cos(g)
  const breath = Math.sin(t * 1.28 + phase)
  const breath2 = Math.sin(t * 1.28 + phase + 0.6)

  let axL = 0.065, ayL = 0, azL = -0.21
  let axR = 0.065, ayR = 0, azR = 0.21
  let hx = 0, hy = 0, hz = 0
  let ux = 0, uy = 0, uz = 0
  const drift = Math.sin(t * 0.58 + phase)
  let bendL = -0.285 + drift * 0.04, bendR = -0.31 - drift * 0.05

  if (localAct === 'walk') {
    axL += swing * 0.29 * move
    axR -= swing * 0.29 * move
    ux = 0.06 * move + Math.sin(g * 2 + phase) * 0.008 * move
    uy = -swing * 0.067 * move
    uz = Math.sin(g) * 0.036 * move
    hy = Math.sin(t * 0.27 + phase) * 0.12 + swing * 0.035 * move
    hx = 0.018 + Math.sin(g * 2) * 0.014 * move
    hz = Math.sin(t * 0.21 + phase) * 0.018
  } else if (localAct === 'greet') {
    // 招手一组后收臂，第二次点头较浅。停歇时仍随呼吸环顾街道。
    const u = (t * (0.81 + 0.055 * Math.sin(phase)) + phase + TWO_PI) % TWO_PI
    const call = smoothstep(0.1, 0.86, u) * (1 - smoothstep(2.04, 2.94, u))
    const nod = Math.exp(-((u - 0.95) ** 2) * 13) + 0.52 * Math.exp(-((u - 1.77) ** 2) * 18)
    axR -= call * 0.85
    azR += call * 0.35
    bendR -= call * (1.38 + 0.14 * Math.sin(7.2 * u))
    axL = -0.075 - call * 0.16
    ux = 0.021 + nod * 0.077
    uy = drift * 0.07 - call * 0.082
    hx = 0.015 + nod * 0.186
    hy = Math.sin(t * 0.47 + phase) * (0.23 - call * 0.14)
    hz = -0.04 * call
  } else if (localAct === 'tend') {
    // 缓慢探身、换手理货再抬掌展示。柜沿在 +0.64 m，手掌抬到柜面上方再伸出。
    const sort = Math.sin(t * 1.7 + phase)
    const show = smoothstep(0.24, 0.94, Math.cos(t * 0.85 + phase * 0.5))
    ux = 0.152 - 0.09 * show + 0.012 * breath
    uy = 0.045 * sort
    hx = 0.32 - 0.23 * show + 0.031 * breath
    hy = 0.14 * sort
    bendR = -0.76 + 0.26 * sort - 0.76 * show
    bendL = -0.96 - 0.32 * sort
    const pitch = Math.asin(clamp((1.076 / rig.root.scale.y - 1.203) / 0.57, -0.5, 0.25))
    axR = -Math.PI / 2 - ux - pitch - bendR * 0.53 - 0.235 * show
    axL = -Math.PI / 2 - ux - pitch - bendL * 0.53 + 0.012 * sort
    azL = -0.11; azR = 0.11
    ayR = -0.19 + 0.16 * sort; ayL = 0.21 + 0.13 * sort
  } else if (localAct === 'fan') {
    bendR = -1.19
    const wave = Math.sin(t * 2.52 + phase)
    const wave2 = Math.sin(t * 2.52 + phase + 0.85)
    axR = -0.77 + wave * 0.082
    ayR = 0.16
    azR = 0.14 + wave2 * 0.085
    if (seated) { axL = -0.47; azL = -0.19 } else { axL = -0.15; azL = -0.18 }
    ux = 0.025 + breath * 0.005
    uy = Math.sin(t * 0.36 + phase) * 0.052
    uz = Math.sin(t * 0.51 + phase) * 0.028
    hy = Math.sin(t * 0.44 + phase) * 0.16
    hx = 0.035 + Math.sin(t * 0.42 + phase) * 0.04
    hz = wave * 0.04 + Math.sin(t * 0.3 + phase) * 0.02
  } else if (localAct === 'tray') {
    const settle = Math.sin(t * 1.7 + phase)
    bendR = -1.02
    axR = -0.79 + settle * 0.025 + breath * 0.014
    azR = 0.09 + Math.sin(t * 0.9 + phase) * 0.035
    axL = 0.1 + Math.sin(t * 0.8 + phase) * 0.025
    azL = -0.23
    ux = 0.035 + breath * 0.006
    uy = Math.sin(t * 0.5 + phase) * 0.055
    uz = Math.sin(t * 0.43 + phase) * 0.025
    hy = Math.sin(t * 0.34 + phase) * 0.12
    hx = 0.026
  } else if (localAct === 'write') {
    const stroke = Math.sin(t * 2.85 + phase)
    const drift = Math.sin(t * 1.24 + phase * 0.7)
    bendL = -0.79
    bendR = -0.78
    axR = -0.79 + stroke * 0.075
    ayR = -0.25 + drift * 0.055
    azR = 0.1 + stroke * 0.045
    axL = -0.66 + drift * 0.025
    ayL = 0.28
    azL = -0.08
    ux = 0.085 + stroke * 0.008
    uy = -0.03 + drift * 0.025
    uz = Math.sin(t * 1.05 + phase) * 0.02
    hy = Math.sin(t * 1.1 + phase) * 0.07
    hx = 0.29 + Math.sin(t * 1.8 + phase) * 0.035
    hz = 0.025
  } else if (localAct === 'sweep') {
    const sweep = Math.sin(t * 1.92 + phase)
    const sweep2 = Math.sin(t * 1.92 + phase + 0.6)
    axR = -0.76 + sweep * 0.075
    ayR = 0.0
    azR = 0.07 + sweep * 0.29
    axL = -0.68 + sweep * 0.09
    ayL = -0.34
    azL = -0.03 + sweep * 0.22
    ux = 0.085 + breath * 0.004
    uy = sweep * 0.065
    uz = sweep2 * 0.032
    hx = 0.2
    hy = sweep * 0.19
    hz = 0.02
  } else if (localAct === 'sleep') {
    ux = 0.47 + breath * 0.018
    uy = 0.07
    uz = 0.055 + breath2 * 0.01
    hx = 0.29 + breath * 0.014
    hy = 0.12
    hz = 0.14
    axL = -0.48 + breath * 0.012
    azL = -0.2
    axR = -0.53 + breath * 0.012
    azR = 0.19
  } else {
    // idle：呼吸、重心与视线都按慢频错相；加入 seated idle 的手落在大腿。
    ux = 0.016 + breath * 0.007
    uy = Math.sin(t * 0.17 + phase * 0.8) * 0.025
    uz = Math.sin(t * 0.41 + phase) * 0.022
    hy = Math.sin(t * 0.29 + phase) * 0.13 + Math.sin(t * 0.13 + phase * 1.7) * 0.065
    hx = Math.sin(t * 0.44 + phase * 0.7) * 0.035
    hz = Math.sin(t * 0.27 + phase) * 0.02
    if (seated) {
      axL = -0.5 + breath * 0.015
      azL = -0.18
      axR = -0.5 + breath * 0.015
      azR = 0.18
    }
  }

  // 只有站/走以地物为背景时展示手持物；有戏的动作仍保留道具实体在手中/身上。
  if (localAct === 'idle' || localAct === 'walk') {
    if (spec.prop === 'basket') {
      axL = -0.1 + Math.sin(t * 0.9 + phase) * 0.02
      ayL = 0
      azL = -0.19
    } else if (spec.prop === 'umbrella') {
      axR = -0.3 + breath * 0.012 + (localAct === 'walk' ? Math.sin(g * 2) * 0.025 * move : 0)
      ayR = 0
      azR = 0.04
    } else if (spec.prop === 'scroll') {
      axL = -1.01 + breath * 0.015
      ayL = 0.16
      azL = -0.1
      axR = -1.01 + breath * 0.015
      ayR = -0.16
      azR = 0.1
    } else if (spec.prop === 'porter') {
      axR = 0.1
      ayR = 0
      azR = 2.03
    }
  }

  // 路线上的停点是看摊挑货：根节点正缓慢转向 yaw，空着的手伸出挑选，
  // 通过 move 混合起停，动作不会在抵达点瞬间切换。
  if (localAct === 'walk' && routeState && (!spec.prop || spec.prop === 'none')) {
    const browse = (1 - move) * rig.avoidance
    axR = axR * (1 - browse) + (-0.94 + Math.sin(t * 0.92 + phase) * 0.055) * browse
    ayR = ayR * (1 - browse) - 0.12 * browse
    azR = azR * (1 - browse) + 0.24 * browse
    axL = axL * (1 - browse) - 0.3 * browse
    ux += 0.055 * browse
    hy = hy * (1 - browse) + Math.sin(t * 0.65 + phase) * 0.1 * browse
    hx += 0.15 * browse
  }

  const slopeL = plantFoot(rig, rig.legL, -1, g, groundAt)
  const slopeR = plantFoot(rig, rig.legR, 1, g, groundAt)
  rig.body.position.set(-Math.sin(g) * 0.018 * move, seated ? -0.29 : -Math.cos(2 * g) * 0.012 * move, 0)
  ux += (slopeL + slopeR) * 0.074 * move
  rig.upper.rotation.set(ux, uy, uz)
  rig.torso.scale.set(1 + breath * 0.003, 1 + breath * 0.005, 1 + breath * 0.003)
  rig.head.rotation.set(hx, hy, hz)
  rig.armL.rotation.set(axL, ayL, azL)
  rig.armR.rotation.set(axR, ayR, azR)
  const lag = Math.cos(g - 0.51) * 0.073 * move
  rig.sleeveL.rotation.set(bendL + lag, 0, -azL * 0.43)
  rig.sleeveR.rotation.set(bendR - lag, 0, -azR * 0.43)
  const folds = (rig.skirt.children[0] as THREE.Mesh).morphTargetInfluences
  if (folds) {
    const lead = clamp((rig.legL.position.z - rig.legR.position.z) / 0.4, -1, 1) * move
    folds[0] = Math.max(0, lead)
    folds[1] = Math.max(0, -lead)
    rig.skirt.rotation.set(0, -uy * 0.18, Math.sin(g - 0.31) * 0.018 * move)
  }

  // 肘节点带动握点，道具朝向则抵消两段手臂的累计转动。
  if (rig.tool) {
    const tool = rig.tool
    tool.quaternion.copy(rig.upper.quaternion).multiply(rig.armR.quaternion).multiply(rig.sleeveR.quaternion).invert()
    if (localAct === 'fan') {
      tool.rotateX(-0.11 + 0.19 * Math.sin(t * 2.52 + phase))
      tool.rotateZ(0.34 * Math.cos(t * 2.52 + phase))
    } else if (localAct === 'write') {
      tool.rotateX(-0.24 + Math.sin(t * 2.85 + phase) * 0.07)
      tool.rotateZ(Math.sin(t * 2.85 + phase) * 0.14)
    } else if (localAct === 'sweep') {
      tool.rotateX(-0.35)
      tool.rotateZ(0.24 * Math.sin(t * 1.92 + phase))
    }
  }

  if (rig.prop) {
    const pr = rig.prop
    if (pr.kind === 'basket') {
      pr.group.quaternion.copy(rig.upper.quaternion).multiply(rig.armL.quaternion).multiply(rig.sleeveL.quaternion).invert()
      pr.group.position.set(0, -FOREARM, 0.015).addScaledVector(basketHandle.copy(upVector).applyQuaternion(pr.group.quaternion), -0.132)
    } else if (pr.kind === 'umbrella') {
      pr.group.rotation.set(pr.rx - ux * 0.92 + Math.sin(t * 0.57 + phase * 0.6) * 0.009, pr.ry, pr.rz - uz * 0.8 + Math.sin(t * 0.72 + phase) * 0.017)
    } else if (pr.kind === 'scroll') {
      pr.group.rotation.set(pr.rx + breath * 0.007 + Math.sin(g * 2) * 0.018 * move, pr.ry, pr.rz + Math.sin(g) * 0.014 * move)
    } else if (pr.kind === 'porter') {
      pr.group.rotation.set(pr.rx + Math.sin(g * 2) * 0.014 * move, pr.ry, pr.rz + Math.sin(g) * 0.012 * move)
      pr.group.position.y = Math.sin(g * 2 + 0.4) * 0.015 * move
    }
  }

}

type PlayerPosition = { x: number; z: number }

/** 只对当前线段前方的玩家减速。跨帧时逐段处理停留和转角，整圈无阻即可跳过其余整圈。 */
function sampleWalker(rig: FigureRig, route: Route, time: number, dt: number, reset: boolean, player?: PlayerPosition) {
  rig.avoidance = 1
  if (reset || !player || !Number.isFinite(player.x) || !Number.isFinite(player.z)) {
    rig.routeClock = time
    return routeAt(route, time)
  }
  const start = rig.routeClock
  let left = Math.min(dt, route.period)
  while (left > 1e-9) {
    const st = routeAt(route, rig.routeClock)
    const span = Math.max(1e-8, st.remaining)
    const step = Math.min(left, span)
    if (st.moving) {
      const dx = player.x - st.x, dz = player.z - st.z
      const along = dx * Math.sin(st.yaw) + dz * Math.cos(st.yaw)
      const across = dx * Math.cos(st.yaw) - dz * Math.sin(st.yaw)
      if (along > 0 && Math.abs(across) < 0.85) {
        // 直线首次进入保护圆时的剩余路程。大步长也不能越过交点。
        const gap = along - Math.sqrt(0.85 ** 2 - across ** 2)
        if (gap <= span * route.speed) {
          const rate = gap < 0.002 ? 0 : Math.min(1, gap / 0.4)
          const advance = Math.min(left * rate, Math.max(0, gap / route.speed))
          rig.routeClock += advance
          rig.avoidance = gap - advance * route.speed < 0.002 ? 0 : rate
          return routeAt(route, rig.routeClock)
        }
      }
    }
    rig.routeClock += step
    left -= step
  }
  rig.routeClock = start + dt
  return routeAt(route, rig.routeClock)
}

function updateFigure(rig: FigureRig, time: number, groundAt: (x: number, z: number) => number, player?: PlayerPosition) {
  const spec = rig.spec
  const first = rig.lastTime === null || time < rig.lastTime
  let dt = first ? 0 : time - (rig.lastTime as number)
  if (!Number.isFinite(dt) || dt < 0) dt = 0
  rig.lastTime = time

  const st = rig.route ? sampleWalker(rig, rig.route, time, dt, first, player) : null
  if (st) {
    rig.root.position.x = st.x
    rig.root.position.z = st.z
    const targetYaw = st.moving ? st.yaw : spec.yaw
    if (first) {
      rig.facing = targetYaw
      rig.move = st.moving ? 1 : 0
    } else {
      rig.facing += shortestAngle(rig.facing, targetYaw) * (1 - Math.exp(-dt * 8.5))
      rig.move += ((st.moving ? rig.avoidance : 0) - rig.move) * (1 - Math.exp(-dt * 10))
    }
  } else {
    rig.root.position.x = spec.x
    rig.root.position.z = spec.z
    rig.facing = spec.yaw
    rig.move = 0
  }
  rig.root.rotation.y = rig.facing
  poseFigure(rig, time, st, groundAt)
}

export interface Crowd {
  group: THREE.Group
  update: (time: number, groundAt: (x: number, z: number) => number, player?: PlayerPosition) => void
  figures: FigureRig[]
  dispose: () => void
}

/** 一整队人物：共享一个组，逐人按相位更新；unmount 由主场景统一调度。 */
export function buildCrowd(materials: WorldMaterials, specs: FigureSpec[]): Crowd {
  const group = new THREE.Group()
  group.name = 'crowd'
  const figures: FigureRig[] = []
  for (const spec of specs) {
    const rig = buildFigure(materials, spec)
    group.add(rig.root)
    figures.push(rig)
  }
  return {
    group,
    figures,
    update: (time, groundAt, player) => {
      for (const rig of figures) updateFigure(rig, time, groundAt, player)
    },
    dispose: () => {
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.geometry?.dispose?.()
      })
    },
  }
}

export function buildFortuneTable(materials: WorldMaterials, seed = 43): THREE.Group {
  const b = new GeoBuilder(materials, seed * 101 + 3)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add('timber', cyl(0.035, 0.05, 0.72, 6), { pos: [sx * 0.42, 0.36, sz * 0.26], color: 0x7a8a52 })
    }
  }
  b.add('timber', bx(1.0, 0.05, 0.7), { pos: [0, 0.72, 0], color: 0x8a6a48 })
  b.add('timber', cyl(0.07, 0.08, 0.16, 8), { pos: [-0.3, 0.82, 0.1], color: 0x6b4a30 })
  b.add('metal', bx(0.16, 0.02, 0.2), { pos: [0.3, 0.76, -0.05], rot: [0, 0.5, 0], color: 0xd9b35f })
  b.add('clothTeal', new THREE.PlaneGeometry(0.92, 0.42), { pos: [0, 0.5, 0.1], color: 0x274f4c })
  b.add('solid', bx(0.09, 0.3, 0.02), { pos: [0, 0.5, 0.14], color: 0x241a16, groundAo: false })
  b.add('timber', cyl(0.03, 0.04, 2.2, 6), { pos: [-0.68, 1.1, 0], color: 0x6b4a30 })
  b.add('timber', cyl(0.026, 0.026, 0.5, 5), { pos: [-0.68, 1.92, 0.12], rot: [0, 0, Math.PI / 2], color: 0x6b4a30 })
  b.add('cloth', new THREE.PlaneGeometry(0.4, 0.92), { pos: [-0.68, 1.46, 0.14], color: 0x3f6f9a })
  b.add('plaster', new THREE.PlaneGeometry(0.3, 0.72), { pos: [-0.68, 1.45, 0.15], color: 0xe8dcc0 })
  b.add('solid', bx(0.07, 0.5, 0.015), { pos: [-0.68, 1.45, 0.17], color: 0x241a16, groundAo: false })
  return b.build('fortune-table')
}

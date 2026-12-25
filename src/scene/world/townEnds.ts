import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import { hipRoofGeometry } from './architecture'
import { box, cyl, lantern, tube, type V3 } from './shopKit'
import { createPlaqueAtlas } from './shopSign'
import type { Collider } from '../first-person'
import { RIVER_HALF, RIVER_WALK_EDGE as QUAY_X, WATER_Y } from './district'

/**
 * 坊市南北两端收口：
 *  - 南口：青石坊墙 + 两座临街门楼（闭门）+ 河上水门（闸栅），把水街、河道、后巷一起收住；
 *  - 北口：水街北端铺装延伸成观瀑平台，石栏收边，西侧后巷正对登山牌楼（云峰），栏外是溪畔林地。
 * 门楼、石栏与溪岸共用街区材质桶，匾额单独合并到一张图集。
 */

const STREET_Y = 0.05
const TERRACE_Y = 2.6
const GATE_POST = 2.55

const C = {
  stone: 0xc9c2b1, stoneMid: 0xb6b0a0, stoneDark: 0x9c9688, stoneDeep: 0x857f72,
  wall: 0xe9dcc0, wallShade: 0xd8c8a8,
  red: 0x8b4c3d, redDark: 0x5c3329,
  gold: 0xd9b35f, goldDeep: 0xae8038,
  teal: 0x3f7f78, tealDeep: 0x2d5d5a,
  roof: 0x4c5a6a, roofDark: 0x39434f,
  timber: 0x6b4a30, timberDark: 0x3a2418,
  door: 0x7a3f2c, doorDark: 0x4f2819, ink: 0x241a16, cavity: 0x1c1512,
  paper: 0xf0a253, tassel: 0xa8452f,
}

export const SOUTH_WALL_Z = 44.45
export const SOUTH_GATE_X = 9.8
export const NORTH_RAIL_Z = -55.7
export const NORTH_PROMENADE = { minX: -30.1, maxX: 30.1, z0: -56.2, z1: -44 }
export const TOWN_WALL_X = 46.5

export interface TownEndsRefs {
  group: THREE.Group
  colliders: Collider[]
  lights: { x: number; y: number; z: number; intensity: number }[]
}

/** 脊线和封檐直接取自庑殿瓦面，长短屋顶、檐角都能贴合。 */
function gateRoof(b: GeoBuilder, cx: number, z: number, base: number, a: number, depth: number, rise: number, lift: number) {
  const cols = 12
  const rows = 5
  const tile = hipRoofGeometry(a, depth, rise, lift, cols, rows * 2)
  // 第一坡从北檐到正脊，先取样，再交给 GeoBuilder 烘焙变换。
  const p = tile.getAttribute('position')
  const top = base + rise
  const end = a - depth
  for (const sign of [-1, 1]) {
    const eave: V3[] = []
    const side: V3[] = []
    for (let i = 0; i <= cols; i++) {
      eave.push([cx + p.getX(i), base + p.getY(i) - 0.07, z + sign * depth])
      side.push([cx + sign * a, base + p.getY(i) - 0.07, z + depth * p.getX(i) / a])
    }
    b.add('solid', tube(eave, 0.13, 0.17), { color: C.roofDark })
    b.add('solid', tube(side, 0.13, 0.17), { color: C.roofDark })
    b.add('solid', tube(eave, 0.14, 0.045), { pos: [0, -0.1, 0], color: C.red })
    for (const face of [-1, 1]) {
      const hip: V3[] = []
      for (let j = 0; j <= rows; j++) {
        const k = j * (cols + 1)
        hip.push([cx - sign * p.getX(k), base + p.getY(k) + 0.025, z - face * p.getZ(k)])
      }
      b.add('solid', tube(hip, 0.16, 0.16), { color: C.roofDark })
    }
    const x = cx + sign * end
    b.add('solid', tube([[x - sign * 0.32, top + 0.08, z], [x, top + 0.24, z], [x + sign * 0.09, top + 0.54, z]], 0.23, 0.18), { color: C.roofDark })
    b.add('metal', tube([[x + sign * 0.04, top + 0.4, z], [x + sign * 0.29, top + 0.59, z]], 0.09, 0.085), { color: C.gold })
  }
  b.add('roof', tile, { pos: [cx, base, z], color: C.roof })
  b.add('solid', box(end * 2 + 0.1, 0.22, 0.3), { pos: [cx, top + 0.055, z], color: C.roofDark })
  // 檐枋、出跳与承椽木叠接，封住从门下仰望的空隙。
  const span = a - 0.72
  b.add('solid', box(span * 2 + 0.38, 0.17, depth * 1.45), { pos: [cx, base + 0.03, z], color: C.timberDark })
  const count = Math.round(span / 1.16)
  for (let i = -count; i <= count; i++) {
    const x = cx + i * span / count
    b.add('solid', box(0.29, 0.29, depth * 1.62), { pos: [x, base - 0.17, z], color: C.tealDeep })
    b.add('solid', box(0.63, 0.12, depth * 1.79), { pos: [x, base - 0.1, z], color: C.teal })
  }
}

/** 两侧挑木从梁中伸出，悬灯挂在挑木下。 */
function gateLamp(b: GeoBuilder, x: number, y: number, z: number, reach: number, size: number) {
  b.add('solid', box(0.13, 0.13, reach + 0.13), { pos: [x, y, z - reach / 2], color: C.redDark })
  lantern(b, x, y - 0.36 - 0.22 * size, z - reach, size, C.paper, C.ink, 0.36)
}

/* ---------------- 坊墙 ---------------- */
function wallRun(b: GeoBuilder, x0: number, x1: number, z: number, floor: number) {
  const len = x1 - x0
  const cx = (x0 + x1) / 2
  const top = floor + 3.2
  // 台地外侧能看到完整基础，砌石始终落到原地形以下。
  b.add('ground', box(len, floor + 0.73, 1.04), { pos: [cx, (floor + 0.25) / 2, z], color: C.stoneDeep })
  b.add('ground', box(len, 0.13, 1.08), { pos: [cx, floor + 0.52, z], color: C.stoneMid })
  b.add('plaster', box(len, 2.67, 0.8), { pos: [cx, top - 1.33, z], color: C.wall })
  b.add('solid', box(len, 0.17, 1.04), { pos: [cx, top, z], color: C.roofDark })
  b.add('solid', box(len, 0.13, 0.23), { pos: [cx, top + 0.34, z], color: C.roofDark })
  for (const sz of [-1, 1]) {
    const tiles = box(len, 0.1, 0.73)
    const uv = tiles.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 2.35)
    b.add('roof', tiles, { pos: [cx, top + 0.17, z + sz * 0.3], rot: [sz * 0.47, 0, 0], color: C.roof })
  }
  const bays = Math.round(len / 5.6)
  for (let i = 0; i < bays; i++) {
    const edge = x0 + i * len / bays
    const x = edge + len / (2 * bays)
    if (i > 0) {
      b.add('ground', box(0.4, 2.6, 0.95), { pos: [edge, floor + 1.83, z], color: C.stoneMid })
      b.add('ground', box(0.57, 0.19, 1.06), { pos: [edge, top - 0.19, z], color: C.stone })
    }
    // 间隔嵌八角花窗，暗底、木棂和浅石窗套都藏在墙基投影内。
    if (i % 2) continue
    const y = floor + 1.86
    b.add('ground', cyl(0.81, 0.81, 0.1), { pos: [x, y, z - 0.43], rot: [Math.PI / 2, Math.PI / 8, 0], color: C.stoneDark })
    b.add('solid', cyl(0.69, 0.69, 0.05), { pos: [x, y, z - 0.488], rot: [Math.PI / 2, Math.PI / 8, 0], color: C.timberDark })
    for (const s of [-1, 1]) {
      b.add('solid', box(0.055, 1.29, 0.055), { pos: [x + s * 0.22, y, z - 0.52], color: C.teal })
      b.add('solid', box(1.29, 0.055, 0.055), { pos: [x, y + s * 0.22, z - 0.52], color: C.teal })
    }
    b.add('ground', box(1.64, 0.12, 0.2), { pos: [x, y - 0.8, z - 0.44], color: C.stone })
  }
}

function southWall(b: GeoBuilder, side: number, z: number) {
  const edge = SOUTH_GATE_X + 3.1
  wallRun(b, side < 0 ? -30 : edge, side < 0 ? -edge : 30, z, STREET_Y)
  wallRun(b, side < 0 ? -TOWN_WALL_X : 30, side < 0 ? -30 : TOWN_WALL_X, z, TERRACE_Y)
  // 升台与尽端以高望柱收束，把下层的瓦垄纳入墙身。
  for (const x of [side * 30, side * (TOWN_WALL_X - 0.36)]) {
    const top = TERRACE_Y + 3.6
    b.add('ground', box(0.74, top + 0.24, 1.1), { pos: [x, (top - 0.24) / 2, z], color: C.stoneMid })
    b.add('ground', box(0.98, 0.18, 1.34), { pos: [x, top, z], color: C.stone })
    b.add('solid', cyl(0.15, 0.78, 0.33, 4), { pos: [x, top + 0.25, z], rot: [0, Math.PI / 4, 0], color: C.roofDark })
  }
}

/* ---------------- 南口临街门楼（闭门） ---------------- */
function streetGate(b: GeoBuilder, cx: number, z: number) {
  const openHalf = 1.9
  const pierHalf = 0.6
  const pierH = 4.25
  const pierCx = openHalf + pierHalf
  for (const sx of [-1, 1]) {
    const px = cx + sx * pierCx
    b.add('ground', box(1.32, 1.06, 1.6), { pos: [px, 0.2, z], color: C.stoneDark })
    b.add('ground', box(1.28, 0.16, 1.61), { pos: [px, 0.8, z], color: C.stone })
    b.add('plaster', box(pierHalf * 2, pierH - 0.88, 1.5), { pos: [px, 0.88 + (pierH - 0.88) / 2, z], color: C.wallShade })
    for (const sz of [-1, 1]) {
      b.add('solid', box(0.22, pierH - 0.88, 0.22), { pos: [px + sx * (pierHalf - 0.11), 0.88 + (pierH - 0.88) / 2, z + sz * 0.66], color: C.red })
    }
    b.add('ground', box(pierHalf * 2 + 0.32, 0.2, 1.74), { pos: [px, pierH + 0.02, z], color: C.stoneMid })
  }
  const doorTop = 3.28
  // 门槛 + 门框
  b.add('ground', box(openHalf * 2, 0.2, 1.6), { pos: [cx, 0.1, z], color: C.stoneDark })
  for (const sx of [-1, 1]) {
    b.add('solid', box(0.24, doorTop, 0.46), { pos: [cx + sx * (openHalf - 0.12), doorTop / 2, z - 0.28], color: C.redDark })
  }
  // 门板向内退进，缝后衬暗木，正面的包边铜带和门环紧贴木面。
  b.add('solid', box(3.62, 3.14, 0.26), { pos: [cx, 1.72, z + 0.13], color: C.doorDark })
  const leafW = openHalf - 0.26
  const leafH = doorTop - 0.22
  for (const sx of [-1, 1]) {
    const lx = cx + sx * (leafW / 2 + 0.01)
    const ly = 0.2 + leafH / 2
    b.add('timber', box(leafW, leafH, 0.16), { pos: [lx, ly, z], color: C.door })
    for (let k = -2; k <= 2; k += 1) {
      b.add('solid', box(0.03, leafH - 0.06, 0.03), { pos: [lx + k * 0.28, ly, z - 0.09], color: C.doorDark, groundAo: false })
    }
    for (const y of [0.49, 1.14, 2.27, 2.93]) {
      b.add('solid', box(leafW - 0.04, 0.115, 0.07), { pos: [lx, y, z - 0.115], color: C.doorDark })
      for (const dx of [-0.55, 0, 0.55]) {
        b.add('metal', cyl(0.029, 0.055, 0.047, 6), { pos: [lx + dx, y, z - 0.167], rot: [-Math.PI / 2, 0, 0], color: C.gold, groundAo: false })
      }
    }
    const handle = cx + sx * 0.36
    b.add('metal', cyl(0.15, 0.19, 0.065), { pos: [handle, 1.79, z - 0.118], rot: [-Math.PI / 2, 0, 0], color: C.goldDeep })
    b.add('metal', cyl(0.045, 0.072, 0.1), { pos: [handle, 1.79, z - 0.19], rot: [-Math.PI / 2, 0, 0], color: C.gold })
    b.add('metal', new THREE.TorusGeometry(0.12, 0.023, 4, 12), { pos: [handle, 1.67, z - 0.216], color: C.gold, groundAo: false })
    gateLamp(b, cx + sx * 1.72, 4.16, z, 1.1, 1.13)
  }
  // 横披：青绿暗底、朱棂、铜饰。
  b.add('solid', box(3.8, 0.87, 0.42), { pos: [cx, 3.67, z - 0.14], color: C.tealDeep })
  b.add('timber', box(3.81, 0.18, 0.77), { pos: [cx, 3.29, z - 0.17], color: C.redDark })
  for (let i = -4; i <= 4; i++) {
    b.add('solid', box(0.067, 0.7, 0.09), { pos: [cx + i * 0.42, 3.69, z - 0.39], color: C.red })
  }
  b.add('metal', box(3.8, 0.043, 0.05), { pos: [cx, 3.68, z - 0.44], color: C.goldDeep })
  // 额枋 + 金线
  b.add('solid', box(pierCx * 2 + pierHalf * 2 + 0.5, 0.46, 1.32), { pos: [cx, 4.3, z], color: C.redDark })
  for (const dy of [-0.25, 0.25]) {
    b.add('metal', box(pierCx * 2 + pierHalf * 2 + 0.56, 0.055, 1.36), { pos: [cx, 4.3 + dy, z], color: C.gold })
  }
  // 匾额底板 + 金框（字面由匾额图集 mesh 贴在前方）
  b.add('solid', box(2.5, 0.78, 0.14), { pos: [cx, 4.3, z - 0.68], color: C.ink })
  for (const dy of [-0.37, 0.37]) {
    b.add('metal', box(2.6, 0.055, 0.05), { pos: [cx, 4.3 + dy, z - 0.755], color: C.gold })
  }
  for (const dx of [-1.27, 1.27]) {
    b.add('metal', box(0.055, 0.78, 0.05), { pos: [cx + dx, 4.3, z - 0.755], color: C.gold })
  }
  gateRoof(b, cx, z, 4.79, 3.9, 1.54, 1.16, 0.39)
}

/* ---------------- 南口水门 ---------------- */
function waterGate(b: GeoBuilder, z: number) {
  const span = RIVER_HALF - 1.6
  const width = QUAY_X - span
  const beamY = 3.95
  const springY = 1.64
  const archY = (x: number) => springY + 1.83 * (1 - (x / span) ** 2)
  // 抛物线石券，内侧有真实进深，闸栅上口随拱腹收高。
  const face = new THREE.Shape()
  face.moveTo(-span, beamY)
  const rim: V3[] = []
  for (let i = -8; i <= 8; i++) {
    const x = i * span / 8
    const y = archY(x)
    face.lineTo(x, y)
    rim.push([x, y, z - 1.13])
  }
  face.lineTo(span, beamY)
  b.add('ground', new THREE.ExtrudeGeometry(face, { depth: 2.32, bevelEnabled: false }), { pos: [0, 0, z - 1.11], color: C.stoneDark })
  b.add('ground', tube(rim, 0.27, 0.36), { color: C.stone })
  b.add('ground', box(0.56, 0.73, 0.33), { pos: [0, 3.59, z - 1.19], color: C.stoneMid })
  b.add('solid', box(0.27, 0.27, 0.07), { pos: [0, 3.57, z - 1.37], rot: [0, 0, Math.PI / 4], color: C.tealDeep })
  b.add('metal', cyl(0.063, 0.095, 0.055), { pos: [0, 3.57, z - 1.42], rot: [-Math.PI / 2, 0, 0], color: C.gold })
  for (const side of [-1, 1]) {
    const x = side * (span + width / 2)
    // 分水尖埋入墩体，入水段深色，起拱处挑出条石。
    b.add('ground', box(width, beamY + 2.3, 2.5), { pos: [x, (beamY - 2.3) / 2, z], color: C.stoneMid })
    b.add('ground', box(width + 0.09, 1.89, 2.76), { pos: [x, WATER_Y - 0.32, z], color: 0x596763 })
    b.add('ground', box(1.35, 3.2, 1.35), { pos: [x, -0.56, z - 1.19], rot: [0, Math.PI / 4, 0], color: C.stoneDeep })
    b.add('ground', cyl(0.36, 1.01, 0.54, 4), { pos: [x, 1.29, z - 1.19], color: C.stoneMid })
    for (const h of [springY, beamY - 0.12]) {
      b.add('ground', box(width + 0.24, 0.23, 2.79), { pos: [x, h, z], color: C.stone })
    }
    gateLamp(b, side * (span + 0.34), 4.08, z, 1.63, 1.05)
  }
  // 暗腔在水面尽头之前闭合，横木压住竖栅。
  b.add('solid', box(span * 2 + 0.05, 5.22, 0.3), { pos: [0, 1.16, z + 0.88], color: C.cavity })
  const foot = WATER_Y - 0.38
  for (let i = -6; i <= 6; i++) {
    const x = i * 0.68
    const h = archY(x) + 0.14 - foot
    b.add('timber', box(0.16, h, 0.21), { pos: [x, foot + h / 2, z - 0.19], color: C.timber })
  }
  for (const y of [-0.39, 0.85, 1.84]) {
    b.add('timber', box(span * 2 + 0.02, 0.17, 0.22), { pos: [0, y, z - 0.39], color: C.timberDark })
    for (let i = -2; i <= 2; i++) {
      b.add('metal', box(0.085, 0.23, 0.065), { pos: [i * 1.36, y, z - 0.505], color: C.goldDeep })
    }
  }
  // 闸楼做高一层，与两侧低檐错开；隔扇间露出窄幅暖窗。
  b.add('solid', box(QUAY_X * 2, 0.31, 2.51), { pos: [0, 4.09, z], color: C.redDark })
  b.add('solid', box(11.12, 1.45, 1.86), { pos: [0, 4.94, z], color: C.tealDeep })
  for (let i = -3; i <= 3; i++) {
    const x = i * 1.81
    b.add('timber', box(0.21, 1.54, 2.16), { pos: [x, 4.96, z], color: C.red })
    if (i === 3) break
    b.add('lanternPaper', box(1.46, 0.69, 0.075), { pos: [x + 0.905, 4.98, z - 0.949], color: 0xb9753c, groundAo: false })
    for (const dx of [-0.39, 0, 0.39]) {
      b.add('solid', box(0.053, 0.79, 0.095), { pos: [x + 0.905 + dx, 4.98, z - 1], color: C.redDark })
    }
  }
  b.add('solid', box(11.45, 0.12, 2.15), { pos: [0, 4.56, z], color: C.redDark })
  b.add('solid', box(11.96, 0.27, 2.29), { pos: [0, 5.69, z], color: C.redDark })
  b.add('metal', box(12.02, 0.04, 2.32), { pos: [0, 5.56, z], color: C.goldDeep })
  gateRoof(b, 0, z, 6.09, 6.53, 1.92, 1.48, 0.46)
}

/* ---------------- 观瀑平台 ---------------- */
function balustrade(b: GeoBuilder, x0: number, z0: number, x1: number, z1: number, stairX: number) {
  const alongX = z0 === z1
  const len = Math.hypot(x1 - x0, z1 - z0)
  const bays = Math.max(1, Math.round(len / 2.02))
  const point = (i: number, h: number): V3 => [x0 + (x1 - x0) * i / bays, STREET_Y + h, z0 + (z1 - z0) * i / bays]
  const span = (w: number, h: number, depth: number) => alongX ? box(w, h, depth) : box(depth, h, w)
  // 石栏有完整裙脚，遮住平台薄边，临水一段压低至腰下。
  b.add('ground', span(len, 0.61, 0.47), { pos: point(bays / 2, -0.25), color: C.stoneDeep })
  b.add('ground', span(len, 0.115, 0.38), { pos: point(bays / 2, 0.096), color: C.stoneMid })
  const handrail: V3[] = []
  for (let i = 0; i <= bays; i++) {
    const [x, , z] = point(i, 0)
    const h = 0.77 + 0.15 * THREE.MathUtils.smoothstep(Math.abs(x), QUAY_X + 1.5, 15)
    handrail.push(point(i, h))
    // 角柱只做一次，牌楼柱承接两侧扶手。
    if ((!alongX && i === 0) || (alongX && Math.abs(Math.abs(x - stairX) - GATE_POST) < 0.01)) continue
    b.add('ground', box(0.29, 0.14, 0.29), { pos: point(i, 0.2), color: C.stone })
    b.add('ground', box(0.215, h - 0.09, 0.215), { pos: point(i, h / 2 + 0.16), color: C.stoneMid })
    b.add('ground', box(0.31, 0.096, 0.31), { pos: point(i, h + 0.1), color: C.stone })
    if (alongX && Math.abs(x) > 29.9) {
      // 角灯嵌进望柱，纸芯沿用街灯材质，不另设光源。
      b.add('lanternPaper', box(0.26, 0.36, 0.26), { pos: point(i, h + 0.32), color: C.paper, groundAo: false })
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        b.add('solid', box(0.04, 0.36, 0.04), { pos: [x + sx * 0.13, STREET_Y + h + 0.32, z + sz * 0.13], color: C.timberDark })
      }
      b.add('solid', cyl(0.075, 0.34, 0.18, 4), { pos: point(i, h + 0.58), rot: [0, Math.PI / 4, 0], color: C.roofDark })
      b.add('metal', cyl(0.025, 0.052, 0.105, 6), { pos: point(i, h + 0.71), color: C.goldDeep })
    } else {
      b.add('ground', cyl(0.059, 0.135, 0.14), { pos: point(i, h + 0.21), color: C.stone })
    }
  }
  b.add('ground', tube(handrail, 0.17, 0.115), { color: C.stone })
  b.add('ground', span(len, 0.09, 0.13), { pos: point(bays / 2, 0.49), color: C.stoneMid })
  // 镂空栏板：浅石直棂穿地栿，中间一枚斜方花。
  for (let i = 0; i < bays; i++) {
    for (const dx of [0.26, 0.74]) {
      b.add('ground', span(0.088, 0.34, 0.1), { pos: point(i + dx, 0.3), color: C.stone })
    }
    b.add('ground', span(0.225, 0.225, 0.114), { pos: point(i + 0.5, 0.3), rot: alongX ? [0, 0, Math.PI / 4] : [Math.PI / 4, 0, 0], color: C.stone })
  }
}

/* ---------------- 北口登山牌楼（云峰） ---------------- */
function mountainGate(b: GeoBuilder, cx: number, z: number) {
  for (const sx of [-1, 1]) {
    const px = cx + sx * GATE_POST
    b.add('ground', box(0.84, 0.49, 0.84), { pos: [px, 0.235, z], color: C.stoneDark })
    b.add('ground', cyl(0.34, 0.425, 0.25), { pos: [px, 0.59, z], color: C.stone })
    b.add('ground', cyl(0.39, 0.34, 0.11), { pos: [px, 0.75, z], color: C.stoneMid })
    b.add('timber', cyl(0.26, 0.31, 3.99, 12), { pos: [px, 2.78, z], color: C.red })
    for (const y of [0.88, 3.25, 4.11]) {
      const r = y < 1 ? 0.33 : 0.299
      b.add('metal', cyl(r, r, 0.067, 12), { pos: [px, y, z], color: C.goldDeep })
    }
    // 雀替顺着柱身出挑，嵌入下枋，通行区内不落柱。
    b.add('solid', tube([[px, 2.65, z], [px - sx * 0.5, 3.08, z], [px - sx * 1.04, 3.3, z]], 0.24, 0.16), { color: C.redDark })
    b.add('solid', box(0.64, 0.11, 0.29), { pos: [px - sx * 0.52, 3.2, z], color: C.teal })
    b.add('solid', box(0.68, 0.2, 0.71), { pos: [px, 4.62, z], color: C.tealDeep })
    const panelX = cx + sx * 1.8
    for (const dx of [-0.37, 0, 0.37]) {
      b.add('solid', box(0.08, 0.79, 0.18), { pos: [panelX + dx, 3.85, z], color: C.redDark })
    }
    b.add('solid', box(0.35, 0.35, 0.23), { pos: [panelX, 3.86, z], rot: [0, 0, Math.PI / 4], color: C.teal })
    b.add('metal', box(0.15, 0.15, 0.25), { pos: [panelX, 3.86, z], rot: [0, 0, Math.PI / 4], color: C.gold })
    lantern(b, cx + sx * 1.17, 2.78, z, 0.92, C.paper, C.ink, 0.32)
  }
  // 额枋 + 金线 + 下枋
  b.add('solid', box(GATE_POST * 2 + 0.9, 0.42, 0.54), { pos: [cx, 4.42, z], color: C.redDark })
  for (const dy of [-0.23, 0.23]) {
    b.add('metal', box(GATE_POST * 2 + 0.96, 0.055, 0.58), { pos: [cx, 4.42 + dy, z], color: C.gold })
  }
  b.add('solid', box(GATE_POST * 2 - 0.3, 0.2, 0.36), { pos: [cx, 3.36, z], color: C.tealDeep })
  b.add('metal', box(GATE_POST * 2 - 0.24, 0.045, 0.4), { pos: [cx, 3.47, z], color: C.gold })
  // 匾额底板 + 金框（字面由匾额图集 mesh 贴在朝街一面）
  b.add('solid', box(2.5, 0.78, 0.2), { pos: [cx, 3.88, z], color: C.ink })
  for (const dy of [-0.37, 0.37]) {
    b.add('metal', box(2.6, 0.055, 0.05), { pos: [cx, 3.88 + dy, z + 0.115], color: C.gold })
  }
  for (const dx of [-1.27, 1.27]) {
    b.add('metal', box(0.055, 0.78, 0.05), { pos: [cx + dx, 3.88, z + 0.115], color: C.gold })
  }
  gateRoof(b, cx, z, 4.91, 3.68, 1.35, 1.24, 0.43)
}

/* ---------------- 匾额字面（一块图集、一个 mesh） ---------------- */
function buildPlaques(materials: WorldMaterials, stairX: number): THREE.Mesh {
  const atlas = createPlaqueAtlas(materials, ['South Gate', 'Cloudpeak'], {
    plate: '#2a1a12', plateDark: '#160d09', gold: '#e2bd68', goldDark: '#8a6426',
    cloth: '#8b2f28', ink: '#f5e6c8', wear: 0.18,
  })
  // 南门两匾朝北（城内看过去视线的右手边是 -x），u 反向贴图字才正；北门朝南，u 正向
  const quads = [
    { x: SOUTH_GATE_X, y: 4.3, z: SOUTH_WALL_Z - 0.765, w: 2.15, h: 0.54, rect: atlas.rects[0], flipU: true },
    { x: -SOUTH_GATE_X, y: 4.3, z: SOUTH_WALL_Z - 0.765, w: 2.15, h: 0.54, rect: atlas.rects[0], flipU: true },
    { x: stairX, y: 3.88, z: NORTH_RAIL_Z + 0.125, w: 2.15, h: 0.54, rect: atlas.rects[1], flipU: false },
  ]
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  quads.forEach((q, i) => {
    const x0 = q.x - q.w / 2
    const x1 = q.x + q.w / 2
    const y0 = q.y - q.h / 2
    const y1 = q.y + q.h / 2
    pos.push(x0, y0, q.z, x1, y0, q.z, x1, y1, q.z, x0, y1, q.z)
    const uL = q.flipU ? q.rect.u1 : q.rect.u0
    const uR = q.flipU ? q.rect.u0 : q.rect.u1
    uv.push(uL, q.rect.v0, uR, q.rect.v0, uR, q.rect.v1, uL, q.rect.v1)
    const b = i * 4
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, atlas.material)
  mesh.name = 'town-end-plaques'
  return mesh
}

/** 按河道横断面放坡。湿岸、浅滩和草坡共用边界，末端沉入山谷原地表。 */
function riverBanks(b: GeoBuilder, side: number) {
  const north: V3[][] = []
  for (const z of [-55.88, -56.2, -58, -60.5, -63.5, -65.8, -67.1, -69.4, -71, -74, -76.5, -78.5, -80.6]) {
    const wave = Math.sin(z * 1.3 + side) * 0.37
    const rise = THREE.MathUtils.smoothstep(-z, 56.2, 58.5)
    const fade = THREE.MathUtils.smoothstep(-z, 76.5, 80.6)
    const lip = QUAY_X + wave * rise
    const crest = 0.015 + rise * (0.25 + 0.31 * wave)
    north.push([
      [side * (RIVER_HALF - 1.15 + wave), WATER_Y - 0.7, z],
      [side * (RIVER_HALF - 0.3 + wave), WATER_Y + 0.32, z],
      [side * lip, 0.014 - 0.25 * rise, z],
      [side * (QUAY_X + 0.9 + 1.2 * wave), crest, z],
      [side * (8.6 - wave), 0.018 + rise * (0.28 - wave * 0.4), z],
      [side * (10.8 + wave), 0.011 + rise * 0.11, z],
      [side * (14.6 + wave), -0.49, z],
    ].map(([x, y, depth]): V3 => [x, y - fade * 2.6, depth]))
  }
  const south: V3[][] = []
  for (const z of [45.36, 46.3, 48, 50.7, 53.3, 56.2, 58.3, 62.4]) {
    // 闸后土堤覆盖河床，两半在中心线同高相接。
    const wave = Math.cos(0.89 * z + side)
    const fade = THREE.MathUtils.smoothstep(z, 55, 62.4)
    south.push([
      [0, 0.49 + 0.32 * Math.cos(z), z],
      [side * (4.8 - wave), 0.55 + 0.26 * wave, z],
      [side * (8.1 + wave), 0.35 - 0.22 * wave, z],
      [side * (12.1 + wave), 0.23, z],
      [side * (16.5 + wave), -0.49, z],
    ].map(([x, y, depth]): V3 => [x, y - fade * 3.1, depth]))
  }
  function slope(rows: V3[][], colors: number[], forward: boolean) {
    for (let column = 0; column < colors.length; column++) {
      const pos: number[] = []
      for (let j = 1; j < rows.length; j++) {
        const a = rows[j - 1][column], c = rows[j][column]
        const d = rows[j - 1][column + 1], e = rows[j][column + 1]
        if (forward) pos.push(...a, ...d, ...c, ...c, ...d, ...e)
        else pos.push(...a, ...c, ...d, ...c, ...e, ...d)
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      b.add('ground', geo, { color: colors[column], jitter: 0.09, groundAo: false })
    }
  }
  slope(north, [0x465a55, 0x697769, 0x82905c, 0x739456, 0x6f8d54, 0x647e51], side > 0)
  slope(south, [0x7d8858, 0x838957, 0x758752, 0x688155], side < 0)
}

/** 散石：栏外林地与墙外土坡上的几块青石，打散大片草地 */
function scatterRocks(b: GeoBuilder, spots: [number, number, number, number][], groundY: (x: number, z: number) => number) {
  spots.forEach(([x, z, r, tone], i) => {
    const g = new THREE.IcosahedronGeometry(r, 0)
    b.add('ground', g, {
      pos: [x, groundY(x, z) + r * 0.34, z],
      rot: [i * 0.7, i * 1.3, i * 0.4],
      scale: [1.15, 0.72, 1.0],
      color: tone,
    })
  })
}

export function buildTownEnds(materials: WorldMaterials, stairX: number, groundY: (x: number, z: number) => number): TownEndsRefs {
  const b = new GeoBuilder(materials, 9901)
  const colliders: Collider[] = []
  const lights: { x: number; y: number; z: number; intensity: number }[] = []
  const zS = SOUTH_WALL_Z
  const zN = NORTH_RAIL_Z

  // ===== 南口：坊墙 + 两座门楼 + 水门 =====
  for (const side of [-1, 1]) {
    southWall(b, side, zS)
    streetGate(b, side * SOUTH_GATE_X, zS)
  }
  waterGate(b, zS)
  colliders.push({ minX: -TOWN_WALL_X, maxX: -12.9, minZ: zS - 0.55, maxZ: zS + 0.55, label: 'south-wall' })
  colliders.push({ minX: 12.9, maxX: TOWN_WALL_X, minZ: zS - 0.55, maxZ: zS + 0.55, label: 'south-wall' })
  colliders.push({ minX: -12.9, maxX: -QUAY_X, minZ: zS - 0.8, maxZ: zS + 0.8, label: 'south-gate' })
  colliders.push({ minX: QUAY_X, maxX: 12.9, minZ: zS - 0.8, maxZ: zS + 0.8, label: 'south-gate' })
  colliders.push({ minX: -QUAY_X, maxX: QUAY_X, minZ: zS - 1.0, maxZ: zS + 1.4, label: 'water-gate' })
  lights.push({ x: SOUTH_GATE_X, y: 3.4, z: zS - 1.3, intensity: 6.5 })
  lights.push({ x: -SOUTH_GATE_X, y: 3.4, z: zS - 1.3, intensity: 6.5 })
  lights.push({ x: 0, y: 3.3, z: zS - 1.4, intensity: 5.5 })

  // ===== 北口：观瀑平台石栏 + 登山牌楼 + 台地北端挡墙 =====
  balustrade(b, -30.1, zN, stairX - GATE_POST, zN, stairX)
  balustrade(b, stairX + GATE_POST, zN, -QUAY_X - 0.02, zN, stairX)
  balustrade(b, QUAY_X + 0.02, zN, 30.1, zN, stairX)
  // 平台东西两侧收边
  balustrade(b, -30.1, zN, -30.1, -44.3, stairX)
  balustrade(b, 30.1, zN, 30.1, -44.3, stairX)
  // 台地北端挡墙（把台地板的悬空端头封住）
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? 30.3 : -TOWN_WALL_X
    const x1 = sx > 0 ? TOWN_WALL_X : -30.3
    const len = x1 - x0
    const cx = (x0 + x1) / 2
    b.add('ground', box(len + 0.4, 2.9, 0.52), { pos: [cx, 1.17, -44.26], color: C.stoneDark })
    b.add('ground', box(len, 0.2, 0.74), { pos: [cx, 2.7, -44.26], color: C.stoneMid })
    b.add('ground', box(len, 0.12, 0.9), { pos: [cx, 2.86, -44.26], color: C.stone })
    colliders.push({ minX: x0, maxX: x1, minZ: -44.6, maxZ: -43.95, label: 'terrace-end' })
  }
  mountainGate(b, stairX, zN)
  colliders.push({ minX: -30.35, maxX: stairX - GATE_POST, minZ: zN - 0.28, maxZ: zN + 0.28, label: 'north-rail' })
  colliders.push({ minX: stairX + GATE_POST, maxX: -QUAY_X - 0.02, minZ: zN - 0.28, maxZ: zN + 0.28, label: 'north-rail' })
  colliders.push({ minX: QUAY_X + 0.02, maxX: 30.35, minZ: zN - 0.28, maxZ: zN + 0.28, label: 'north-rail' })
  colliders.push({ minX: -30.35, maxX: -29.85, minZ: zN - 0.28, maxZ: -44.25, label: 'north-rail' })
  colliders.push({ minX: 29.85, maxX: 30.35, minZ: zN - 0.28, maxZ: -44.25, label: 'north-rail' })
  for (const sx of [-1, 1]) {
    colliders.push({ minX: stairX + sx * GATE_POST - 0.42, maxX: stairX + sx * GATE_POST + 0.42, minZ: zN - 0.42, maxZ: zN + 0.42, label: 'north-gate' })
  }
  lights.push({ x: stairX, y: 2.9, z: zN + 1.2, intensity: 6.0 })

  // 护岸石贴在驳岸尽端，近处保持低矮，不挡两岸步道的看瀑轴线。
  for (const side of [-1, 1]) {
    riverBanks(b, side)
    for (let i = 0; i < 8; i++) {
      const x = side * (QUAY_X + 0.05 + Math.cos(i * 2.4 + side) * 0.81)
      const z = -66.45 - i * 1.38 + side * 0.24
      const r = 0.78 + 0.37 * Math.sin(i * 1.5 + side)
      b.add('ground', new THREE.DodecahedronGeometry(r), {
        pos: [x, WATER_Y + 0.32, z], scale: [1.27, 0.94, 1.35], rot: [0.11, i * 1.6, 0.17],
        color: i % 3 === 0 ? 0x77857b : 0x697570,
      })
    }
  }
  scatterRocks(b, [
    [-8.6, -58.1, 0.56, C.stoneDark], [-9.1, -58.5, 0.35, C.stoneMid], [8.9, -60.2, 0.68, C.stoneDark],
    [9.6, -60.45, 0.45, C.stoneMid], [12.4, -57.55, 0.49, C.stoneDeep], [-12.8, -58.8, 0.58, C.stoneMid],
    [-9.6, -64, 0.85, C.stoneMid], [-15.5, -69.5, 1.15, C.stoneDark], [-25.2, -60.5, 0.7, C.stoneMid],
    [-26, -67, 1.3, C.stoneDeep], [-10.8, -73.5, 0.95, C.stoneDark], [9.8, -63.5, 0.9, C.stoneMid],
    [16, -69, 1.2, C.stoneDark], [22.5, -61, 0.75, C.stoneMid], [26, -70.5, 1.25, C.stoneDeep],
    [11.5, -74, 0.85, C.stoneMid],
    [-13, 47.6, 0.9, C.stoneMid], [-24, 49.5, 1.15, C.stoneDark], [13.5, 48.2, 0.8, C.stoneMid],
    [24.5, 50, 1.2, C.stoneDeep], [-18, 53, 1.0, C.stoneDark], [18.5, 52.5, 0.9, C.stoneMid],
  ], groundY)

  const group = b.build('town-ends')
  group.add(buildPlaques(materials, stairX))
  return { group, colliders, lights }
}

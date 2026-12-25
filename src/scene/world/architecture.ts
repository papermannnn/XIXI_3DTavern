import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import { clamp, Rng } from './noise'
import { basket, box, clothPanel, crate, cyl, gourd, jar, ladder, lantern, lattice, moulding, pole, railing, refinedStreet, scaffold, shade, tube, type V3 } from './shopKit'
import { createSignMaterial, SIGN_UV, type SignStyle, type UVRect } from './shopSign'
import { CATEGORY_ALIAS, STATUS_HINTS } from '../../data/backendZh'

/**
 * 坊市店铺生成器：台基—柱网—墙体—额枋—斗拱—曲面飞檐—脊饰—匾额逐层搭建。
 * 屋面用同一套高度场求值，檐口封边/垂脊/椽子全部由它派生，不会出现错面与悬空。
 * 每种经营类型有独立的前场与陈设，四种经营状态改变窗纸亮度、排门、脚手架与残破。
 */

export interface BuildingPalette {
  wall: number
  beam: number
  roof: number
  accent: number
  trim: number
}

export type BuildingStyle = 'shop' | 'inn' | 'hall' | 'tower' | 'pavilion' | 'stall' | 'forge' | 'shrine'

/** 坊市布局可直接取用的风格序列 */
export const styles: BuildingStyle[] = ['shop', 'inn', 'hall', 'tower', 'pavilion', 'stall', 'forge', 'shrine']

export interface BuildingSpec {
  seed: number
  width: number
  depth: number
  wallHeight: number
  stories?: number
  style: BuildingStyle
  palette?: Partial<BuildingPalette>
  balcony?: boolean
  awning?: boolean
  lanterns?: number
  /** 屋顶形制：庑殿（默认）、悬山、硬山、歇山；缺省庑殿。 */
  roofKind?: 'hip' | 'gable' | 'flush' | 'halfHip'
  /** 马头墙只在指定山墙出挑，缺省不设。 */
  matou?: 'left' | 'right' | 'both' | 'none'
  /** 砖烟囱：局部坐标 [x,z]、高出正脊的高度与半径；营业期从烟口冒烟。 */
  chimneys?: { x: number; z: number; h: number; r?: number }[]
  /** 店名（真实中文，写入匾额纹理） */
  name: string
  /** 经营类型，中英文皆可 */
  category: string
  /** 经营状态，中英文皆可 */
  status: string
  /** 店铺编号，参与随机种子 */
  code: string
  /** 只要建筑外壳（供独立挂接门面 bay），略去正面店面、牌匾、招幌、灯、雨篷和陈设。 */
  shell?: boolean
}

export interface BuiltBuilding {
  group: THREE.Group
  /** 灯笼挂点（相对建筑原点），供环境系统补点光 */
  lanterns: [number, number, number][]
  /** 可冒烟的烟囱口中心（相对建筑原点）。 */
  smoke?: [number, number, number][]
  eaveY: number
}

type Category = 'restaurant' | 'tea' | 'pharmacy' | 'workshop' | 'stage' | 'stall' | 'shop'
type ShopState = 'open' | 'closed' | 'building' | 'upgrading' | 'ruin'

/** 服务端 12 个分区 slug → 七类店面形制 */
const SLUG: Record<string, Category> = {
  equipment: 'workshop',
  work: 'workshop',
  medical: 'pharmacy',
  leisure: 'tea',
  gathering: 'restaurant',
  dormitory: 'restaurant',
  training: 'stage',
  task: 'shop',
  auction: 'shop',
  market: 'stall',
  memorial: 'shop',
  general: 'shop',
}

const TINT: Record<Category, BuildingPalette> = {
  restaurant: { wall: 0xe9dcc0, beam: 0x8a3b2c, roof: 0x59697a, accent: 0xc8402f, trim: 0xd0a54e },
  tea: { wall: 0xe4ddc6, beam: 0x6b4630, roof: 0x4f6468, accent: 0x2f7d78, trim: 0xc9a35a },
  pharmacy: { wall: 0xe8e0cc, beam: 0x5f4a34, roof: 0x556b66, accent: 0x2f7a6a, trim: 0xbfa050 },
  workshop: { wall: 0xd6cbb6, beam: 0x5a4030, roof: 0x5c636a, accent: 0xb06a34, trim: 0xa88a4a },
  stage: { wall: 0xe6d6b4, beam: 0x9a3a2c, roof: 0x4e5f74, accent: 0xc23a34, trim: 0xd8b45e },
  stall: { wall: 0xe2d6ba, beam: 0x7a5536, roof: 0x6b6a5e, accent: 0xc9782f, trim: 0xb99a52 },
  shop: { wall: 0xe6dcc4, beam: 0x6d4a32, roof: 0x58697a, accent: 0x9a5a8a, trim: 0xc7a050 },
}

const GLYPH: Record<Category, string> = {
  restaurant: '膳', tea: '茶', pharmacy: '药', workshop: '铸', stage: '戏', stall: '市', shop: '肆',
}

function hashText(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

export function resolveCategory(category: string, style: BuildingStyle): Category {
  const c = (category || '').toLowerCase()
  if (SLUG[c]) return SLUG[c]
  for (const [legacy, code] of Object.entries(CATEGORY_ALIAS)) {
    if (category.includes(legacy)) return code as Category
  }
  if (/tea/.test(c)) return 'tea'
  if (/pharm|herb|medicine|clinic/.test(c)) return 'pharmacy'
  if (/forge|smith|craft|workshop|iron/.test(c)) return 'workshop'
  if (/stage|opera|theater|theatre|music/.test(c)) return 'stage'
  if (/inn|restaurant|tavern|dining|food/.test(c)) return 'restaurant'
  if (/stall|market|booth|stand/.test(c)) return 'stall'
  switch (style) {
    case 'inn': return 'restaurant'
    case 'forge': return 'workshop'
    case 'stall': return 'stall'
    case 'hall': return 'stage'
    case 'tower': return 'tea'
    case 'shrine': return 'pharmacy'
    default: return 'shop'
  }
}

export function resolveState(status: string): ShopState {
  const s = (status || '').toLowerCase()
  if (/upgrad/.test(s) || STATUS_HINTS.upgrading.test(status)) return 'upgrading'
  if (/build|construct/.test(s) || STATUS_HINTS.building.test(status)) return 'building'
  if (/lock|unbuilt/.test(s) || STATUS_HINTS.locked.test(status)) return 'closed'
  if (/ruin|abandon|broken|derelict/.test(s) || STATUS_HINTS.ruin.test(status)) return 'ruin'
  if (/repair|renovat/.test(s) || STATUS_HINTS.repairing.test(status)) return 'upgrading'
  if (/clos|shut|rest|idle/.test(s) || STATUS_HINTS.closed.test(status)) return 'closed'
  return 'open'
}

const TILE = 1 / 2.35

type RoofKind = NonNullable<BuildingSpec['roofKind']>

/** 瓦纹每幅 22 垄、14 行。临街实体瓦当与纹理共用模数，远处只保留贴图。 */
export const TILE_PITCH = 0.285
export const TILE_U = 1 / (22 * TILE_PITCH), TILE_V = 1 / (14 * 0.225)

/** 在真实封檐折线上插值，避免翘角中段的瓦当悬空；背面埋入封檐板。 */
function tileEnds(b: GeoBuilder, edge: V3[], roof: number) {
  const bodies: number[] = [], faces: number[] = [], drops: number[] = []
  const left = edge[0][0], right = edge[edge.length - 1][0], z = edge[0][2]
  let k = 1
  const at = (x: number) => {
    while (k < edge.length - 1 && x > edge[k][0]) k++
    const a = edge[k - 1], c = edge[k]
    return THREE.MathUtils.lerp(a[1], c[1], (x - a[0]) / (c[0] - a[0]))
  }
  for (let i = Math.ceil((left + 0.1) / TILE_PITCH - 0.5); (i + 0.5) * TILE_PITCH < right - 0.1; i++) {
    const x = (i + 0.5) * TILE_PITCH, y = at(x) - 0.034
    const ring = (j: number, r: number, dz: number): V3 => [
      x + Math.cos(j * Math.PI / 4) * r, y + Math.sin(j * Math.PI / 4) * r, z + dz,
    ]
    for (let j = 0; j < 8; j++) {
      const a = ring(j, 0.081, 0.063), c = ring(j + 1, 0.081, 0.063)
      const p = ring(j, 0.061, 0.084), q = ring(j + 1, 0.061, 0.084)
      bodies.push(...a, ...c, ...q, ...a, ...q, ...p)
      faces.push(...p, ...q, x, y, z + 0.073)
      // 筒瓦背只在上半圆露明，顺坡埋回屋面。
      if (j < 4) {
        const u = ring(j, 0.076, -0.16), v = ring(j + 1, 0.076, -0.16)
        u[1] -= 0.072; v[1] -= 0.072
        bodies.push(...u, ...v, ...c, ...u, ...c, ...a)
      }
    }
    const dx = x + TILE_PITCH / 2
    if (dx < right - 0.07) {
      const dy = at(dx) - 0.014
      drops.push(dx - 0.069, dy, z + 0.071, dx, dy - 0.103, z + 0.084, dx + 0.069, dy, z + 0.071)
    }
  }
  for (const [points, tone] of [[bodies, 1.32], [faces, 0.69], [drops, 1.05]] as const) {
    if (!points.length) continue
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    b.add('solid', g, { color: shade(roof, tone), jitter: 0.012 })
  }
}


/** k 自檐口走向正脊。歇山在折点以上改成两坡；望楼腰檐在楼身收口。 */
interface Roof {
  kind: RoofKind
  base: number
  a: number
  b: number
  h: number
  lift: number
  endX: number
  endZ: number
  broken?: boolean
}

function roofSection(r: Roof, k: number) {
  const v = r.kind === 'halfHip' ? Math.min(1, 2 * k) : k
  return { x: r.a + (r.endX - r.a) * v, z: r.b + (r.endZ - r.b) * k }
}

/** 屋面、垂脊、博风、瓦口共用一套采样点。u 是横向檐口比例。 */
function roofPoint(r: Roof, side: boolean, sign: number, u: number, k: number): V3 {
  const span = roofSection(r, k)
  const x = span.x * (side ? sign : u)
  const z = span.z * (side ? u : sign)
  const curl = Math.pow(Math.abs((x / r.a) * (z / r.b)), 3.4) * Math.max(0, 1 - 2 * k)
  const rise = r.h * Math.pow(k, r.kind === 'flush' ? 1.18 : 1.5)
  return [x, r.base + rise + r.lift * curl, z]
}

function missing(r: Roof, p: V3) {
  return r.broken && p[0] > r.a * 0.32 && p[2] > r.b * 0.18
}

/** 独立展开各坡 UV，斜脊两侧不共享顶点，避免瓦垄跨坡扭曲。 */
function roofGeometry(r: Roof, seg = 12, rows = 6, street = false): THREE.BufferGeometry {
  const pos: number[] = []
  const uvs: number[] = []
  const idx: number[] = []
  for (const side of [false, true]) {
    if (side && r.endX === r.a) continue
    const n = side && r.kind === 'halfHip' ? rows / 2 : rows
    for (const sign of [-1, 1]) {
      const offset = pos.length / 3
      for (let j = 0; j <= n; j += 1) {
        for (let i = 0; i <= seg; i += 1) {
          const p = roofPoint(r, side, sign, 2 * i / seg - 1, j / rows)
          pos.push(...p)
          const run = side ? r.a - Math.abs(p[0]) : r.b - Math.abs(p[2])
          uvs.push((side ? p[2] : p[0]) * (street ? TILE_U : TILE), run * (street ? TILE_V : TILE))
        }
      }
      for (let j = 0; j < n; j += 1) {
        const span = roofSection(r, (j + 1) / rows)
        for (let i = 0; i < seg; i += 1) {
          if (r.broken && missing(r, roofPoint(r, side, sign, (2 * i + 1) / seg - 1, (j + 0.5) / rows))) continue
          const a = offset + j * (seg + 1) + i
          const c = a + seg + 1
          const reverse = side ? sign > 0 : sign < 0
          if (reverse) idx.push(a, c, a + 1)
          else idx.push(a, a + 1, c)
          if ((side ? span.z : span.x) > 0) {
            if (reverse) idx.push(a + 1, c, c + 1)
            else idx.push(a + 1, c + 1, c)
          }
        }
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** 独立亭、牌坊仍沿长轴起脊；方亭收成攒尖。 */
export function hipRoofGeometry(a: number, b: number, h: number, lift: number, segU = 16, segV = 9): THREE.BufferGeometry {
  return roofGeometry({ kind: 'hip', a, b, h, lift, base: 0, endX: Math.max(0, a - b), endZ: Math.max(0, b - a) }, segU, Math.ceil(segV / 2))
}

/** 悬山、硬山和歇山上半部的山花，封到瓦下；山尖饰悬鱼。 */
function addGable(b: GeoBuilder, r: Roof, sx: number, wallX: number, pal: BuildingPalette) {
  const half = r.kind === 'halfHip'
  const x = sx * (half ? r.endX : wallX)
  const bottom = half ? roofPoint(r, false, 1, sx, 0.5)[1] : r.base - 0.04
  const pos: number[] = []
  const uvs: number[] = []
  const vertex = (y: number, z: number) => {
    pos.push(x, y, z)
    uvs.push(z * 0.24, (y - bottom) * 0.4)
  }
  for (const sz of [-1, 1]) {
    for (let j = half ? 3 : 0; j < 6; j += 1) {
      const p = roofPoint(r, false, sz, x / r.endX, j / 6)
      const q = roofPoint(r, false, sz, x / r.endX, (j + 1) / 6)
      const [l, h] = sx === sz ? [p, q] : [q, p]
      if (l[1] > bottom) {
        vertex(bottom, l[2]); vertex(h[1], h[2]); vertex(l[1], l[2])
      }
      if (h[1] > bottom) {
        vertex(bottom, l[2]); vertex(bottom, h[2]); vertex(h[1], h[2])
      }
    }
  }
  const panel = new THREE.BufferGeometry()
  panel.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  panel.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  b.add('plaster', panel, { color: pal.wall })
  const tie = bottom + 0.14
  b.add('solid', box(0.14, 0.14, r.b * (half ? 0.92 : 1.94)), { pos: [x, tie, 0], color: pal.beam })
  const top = r.base + r.h
  b.add('solid', box(0.14, top - tie, 0.13), { pos: [x, (top + tie) / 2, 0], color: pal.beam })
  if (r.kind === 'flush') return
  const tip = sx * (r.endX + 0.035)
  b.add('solid', box(0.14, 0.46, 0.11), { pos: [tip, top - 0.2, 0], color: pal.beam })
  b.add('solid', box(0.16, 0.21, 0.21), { pos: [tip, top - 0.46, 0], rot: [Math.PI / 4, 0, 0], color: pal.trim })
}

/** 每一条垂脊都从同侧檐角走向同侧脊端；重檐腰身不上正脊。 */
function addRidges(b: GeoBuilder, r: Roof, pal: BuildingPalette) {
  const dark = shade(pal.roof, 0.54)
  const top = r.base + r.h
  const skirt = r.endZ > 0
  if (!skirt) {
    const end = r.endX + 0.05
    b.add('solid', tube([[-end, top + 0.08, 0], [r.broken ? end * 0.45 : end, top + 0.08, 0]], 0.28, 0.21), { color: dark })
    for (const sx of [-1, 1]) {
      if (r.broken && sx > 0) continue
      const size = r.kind === 'flush' ? 0.23 : r.kind === 'gable' ? 0.35 : 0.54
      const x = sx * end
      if (refinedStreet) {
        // 鸱尾从脊背平起、向天收锋，短脊不挂长尾。
        const point = (dx: number, h: number): V3 => [x + sx * dx, top + size * h, 0]
        const tail = [point(-0.24, 0.21), point(-0.09, 0.36), point(0.035, 0.64), point(0.09, 0.96)]
        b.add('solid', tube(tail, 0.21, 0.15), { color: dark, jitter: 0.012 })
        if (size > 0.4) {
          b.add('solid', tube([point(-0.07, 0.59), point(0.08, 0.84), point(0.2, 0.93), point(0.24, 1.21)], 0.07, 0.068), { color: pal.trim })
        }
        continue
      }
      b.add('solid', tube([[x - sx * 0.18, top + 0.12, 0], [x, top + size * 0.56, 0], [x + sx * 0.09, top + size, 0]], 0.22, 0.18), { color: dark })
      if (size > 0.4) b.add('solid', tube([[x, top + size * 0.78, 0], [x + sx * 0.22, top + size + 0.13, 0]], 0.095, 0.09), { color: pal.trim })
    }
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      if (r.broken && sx > 0 && sz > 0) continue
      const ridge: V3[] = []
      for (let i = 0; i <= 6; i += 1) {
        const [x, y, z] = roofPoint(r, false, sz, sx, i / 6)
        ridge.push([x, y + 0.025, z])
      }
      b.add('solid', tube(ridge, 0.16, 0.16), { color: shade(pal.roof, 0.66) })
      if (r.endX === r.a) {
        b.add('solid', tube(ridge.map(([x, y, z]): V3 => [x, y - 0.15, z]), 0.13, 0.18), { color: pal.beam })
      }
    }
  }
}

/** 封檐板、压瓦线、挑椽跟随檐口，残缺的一角连同木作让出。 */
function addRoof(b: GeoBuilder, r: Roof, wallX: number, pal: BuildingPalette, frontTiles = true) {
  b.add('roof', roofGeometry(r, 12, 6, refinedStreet), { color: pal.roof, jitter: refinedStreet ? 0.008 : undefined })
  addRidges(b, r, pal)
  for (const sign of [-1, 1]) {
    if (r.kind !== 'hip') addGable(b, r, sign, wallX, pal)
    for (const side of [false, true]) {
      if (side && r.endX === r.a) continue
      const edge: V3[] = []
      for (let i = 0; i <= 12; i += 1) {
        const u = i / 6 - 1
        const p = roofPoint(r, side, sign, u, 0)
        if (missing(r, p)) break
        const [x, y, z] = p
        edge.push([x, y - 0.08, z])
        if (!side && sign > 0 && i > 0 && i < 12) {
          const q = roofPoint(r, false, sign, u, 1 / 3)
          b.add('solid', tube([[x, y - 0.11, z], [q[0], q[1] - 0.1, q[2]]], 0.078, 0.09), { color: shade(pal.beam, 0.8) })
        }
      }
      if (refinedStreet && frontTiles && !side && sign > 0) {
        tileEnds(b, edge.map(([x, y, z]) => [x, y + 0.08, z]), pal.roof)
      }
      b.add('solid', tube(edge, 0.13, 0.18), { color: shade(pal.roof, 0.5) })
      b.add('solid', tube(edge.map(([x, y, z]): V3 => [x, y - 0.09, z]), 0.14, 0.045), { color: shade(pal.beam, 1.35) })
    }
  }
}

/** 五段不重叠的粉墙，双坡向正中三叠抬高，端头覆墨瓦。 */
function addMatou(b: GeoBuilder, r: Roof, x: number, pal: BuildingPalette) {
  const bottom = r.base - 0.16
  const cap = shade(pal.roof, 0.62)
  const steps = [-1, -0.59, -0.24, 0.24, 0.59, 1]
  for (let i = 0; i < steps.length - 1; i += 1) {
    const z = r.b * (steps[i] + steps[i + 1]) / 2
    const d = r.b * (steps[i + 1] - steps[i])
    const top = r.base + r.h * (1 - Math.abs(i - 2) * 0.31) + 0.32
    b.add('plaster', box(0.21, top - bottom, d), { pos: [x, (bottom + top) / 2, z], color: pal.wall })
    b.add('solid', box(0.28, 0.07, d), { pos: [x, top - 0.03, z], color: shade(pal.wall, 0.79) })
    b.add('solid', box(0.35, 0.12, d + 0.12), { pos: [x, top + 0.06, z], color: cap })
    for (const sz of [-1, 1]) {
      if (sz * z < 0) continue
      b.add('solid', box(0.29, 0.19, 0.18), { pos: [x, top + 0.15, z + sz * d / 2], rot: [sz * 0.38, 0, 0], color: cap })
    }
  }
}

/** 二层与望楼共用开间：临街、侧巷、背水一面均有发亮的窗纸和深色木棂。 */
function upperStorey(b: GeoBuilder, w: number, back: number, front: number, base: number, h: number, pal: BuildingPalette, glow: number, tower: boolean) {
  const mid = (front + back) / 2
  const d = front - back
  const y = base + h / 2
  const bays = tower ? 2 : w > 8 ? 4 : 3
  const bay = (w - 0.62) / bays
  b.add('plaster', box(w, h, d + 0.16), { pos: [0, y, mid], color: pal.wall })
  for (const sz of [-1, 1]) {
    const z = sz > 0 ? front : back
    b.add('solid', box(w + 0.12, 0.15, 0.21), { pos: [0, base + h - 0.08, z], color: pal.beam })
    if (refinedStreet && sz > 0) {
      // 贯通檐槛和槛墙，在粉墙上读出明间、次间与楼板的承重关系。
      const wy = y - h * (tower ? 0.315 : 0.26)
      b.add('solid', moulding(w + 0.18, 0.116, 0.27, 0.017), { pos: [0, wy - 0.121, z + 0.096], color: pal.beam })
      b.add('solid', box(w + 0.16, 0.031, 0.268), { pos: [0, wy - 0.184, z + 0.102], color: shade(pal.trim, 0.82) })
      for (let j = 1; j < bays; j++) {
        const px = bay * (j - bays / 2)
        b.add('solid', cyl(0.078, 0.098, h, 10, true), { pos: [px, y, z + 0.102], color: pal.beam })
        b.add('solid', moulding(0.456, 0.118, 0.32, 0.023), { pos: [px, base + h - 0.13, z + 0.115], color: shade(pal.beam, 1.26) })
      }
    }
    for (let i = 0; i < bays; i += 1) {
      const x = bay * (i - (bays - 1) / 2)
      lattice(b, { x, y, z: z + sz * 0.104, w: bay * (tower ? 0.82 : 0.72), h: h * (tower ? 0.63 : 0.52),
        color: pal.beam, glow, cols: 3, rows: 2, rotY: sz < 0 ? Math.PI : 0 })
    }
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - 0.045)
      b.add('solid', cyl(0.12, 0.12, h, refinedStreet ? 10 : 7, true), { pos: [x, y, z + sz * 0.06], color: pal.beam })
      b.add('solid', box(0.36, 0.11, 0.36), { pos: [x, base + h - 0.12, z + sz * 0.06], color: pal.trim })
    }
  }
  for (const sx of [-1, 1]) {
    const x = sx * w / 2
    b.add('solid', box(0.16, 0.16, d + 0.28), { pos: [x, base + h - 0.08, mid], color: pal.beam })
    b.add('solid', box(0.15, 0.09, d + 0.2), { pos: [x, base + 0.16, mid], color: pal.beam })
    const panes = d > 4.7 ? 3 : d > 2.6 ? 2 : 1
    const pitch = (d - 0.36) / panes
    for (let i = 0; i < panes; i += 1) {
      const z = mid + pitch * (i - (panes - 1) / 2)
      lattice(b, { x: x + sx * 0.025, y, z, w: pitch * 0.72, h: h * 0.54, color: pal.beam, glow, cols: 3, rows: 2, rotY: sx * Math.PI / 2 })
    }
  }
}

/** 单坡披檐：二层腰檐、工坊前棚。 */
function pentEave(b: GeoBuilder, width: number, y: number, zIn: number, proj: number, drop: number, roofColor: number, beamColor: number) {
  const seg = 8
  const pos: number[] = []
  const uvs: number[] = []
  const idx: number[] = []
  const lift = 0.16
  for (let j = 0; j <= 2; j += 1) {
    const d = j / 2
    for (let i = 0; i <= seg; i += 1) {
      const u = (i / seg) * 2 - 1
      const x = (u * width) / 2
      const z = zIn + proj * d
      const yy = y - drop * Math.pow(d, 1.3) + lift * Math.pow(Math.abs(u), 4) * d
      pos.push(x, yy, z)
      if (refinedStreet) uvs.push(x * TILE_U, proj * (1 - d) * TILE_V)
      else uvs.push(x * TILE, proj * d * TILE)
    }
  }
  for (let j = 0; j < 2; j += 1) {
    for (let i = 0; i < seg; i += 1) {
      const a0 = j * (seg + 1) + i
      const b0 = a0 + 1
      const c0 = a0 + seg + 1
      const d0 = c0 + 1
      idx.push(a0, c0, b0, b0, c0, d0)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  b.add('roof', g, { color: roofColor })
  const fz = zIn + proj
  if (refinedStreet) {
    const edge: V3[] = []
    for (let i = 0; i <= seg; i++) {
      const j = (2 * (seg + 1) + i) * 3
      edge.push([pos[j], pos[j + 1], fz])
    }
    tileEnds(b, edge, roofColor)
    b.add('solid', tube(edge.map(([x, y, z]) => [x, y - 0.07, z]), 0.13, 0.14), { color: shade(beamColor, 0.78) })
  } else {
    for (let i = 0; i < seg; i += 1) {
      const u0 = (i / seg) * 2 - 1
      const u1 = ((i + 1) / seg) * 2 - 1
      const x0 = (u0 * width) / 2
      const x1 = (u1 * width) / 2
      const y0 = y - drop + lift * Math.pow(Math.abs(u0), 4)
      const y1 = y - drop + lift * Math.pow(Math.abs(u1), 4)
      b.add('solid', box(Math.abs(x1 - x0) * 1.04, 0.14, 0.09), { pos: [(x0 + x1) / 2, (y0 + y1) / 2 - 0.07, fz], rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)], color: shade(beamColor, 0.78) })
    }
  }
  for (const sx of [-1, 1]) {
    b.add('solid', box(0.1, 0.1, proj * 0.92), { pos: [sx * width * 0.33, y - drop * 0.55 - 0.1, zIn + proj * 0.5], rot: [0.34, 0, 0], color: shade(beamColor, 0.92) })
    b.add('solid', box(0.14, 0.22, 0.3), { pos: [sx * width * 0.36, y - 0.08, zIn + 0.12], color: shade(beamColor, 0.86) })
  }
}

function uvPlane(w: number, h: number, r: UVRect): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(w, h)
  const uv = geo.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, r.u0 + uv.getX(i) * (r.u1 - r.u0), r.v0 + uv.getY(i) * (r.v1 - r.v0))
  }
  return geo
}

export function buildBuilding(materials: WorldMaterials, spec: BuildingSpec): BuiltBuilding {
  const W = clamp(spec.width, 5.3, 10.4)
  const D = clamp(spec.depth, 4.6, 7)
  const H = clamp(spec.wallHeight, 3.2, 4.5)
  const cat = resolveCategory(spec.category, spec.style)
  const state = resolveState(spec.status)
  const stories = clamp(Math.floor(spec.stories ?? 1), 1, 3)
  const rng = new Rng((Math.imul(spec.seed, 7919) + hashText(spec.code || '') + 13) >>> 0)
  const tint = TINT[cat]
  const pal: BuildingPalette = spec.palette ? { ...tint, ...spec.palette } : tint
  const isStage = cat === 'stage'
  const broken = !spec.shell && (state === 'ruin' || state === 'building')
  const lit = state === 'open' || state === 'upgrading'
  const glow = lit ? 0xffda95 : state === 'closed' ? 0x6b4a28 : 0x3a2e22
  const wear = state === 'ruin' ? 0.9 : state === 'building' ? 0.55 : state === 'upgrading' ? 0.3 : state === 'closed' ? 0.28 : 0.04
  const signStyle: SignStyle = {
    plate: state === 'ruin' ? '#3c2e24' : '#3a2418',
    plateDark: state === 'ruin' ? '#241a14' : '#1c110b',
    gold: state === 'ruin' ? '#a08a58' : '#d9b063',
    goldDark: state === 'ruin' ? '#5a4a2c' : '#8a6428',
    cloth: '#' + new THREE.Color(pal.accent).getHexString(),
    ink: '#f6e8c8',
    wear,
  }
  const shell = spec.shell === true
  const signMat = shell ? null : createSignMaterial(materials, spec.name || 'Unnamed', GLYPH[cat], signStyle)
  const b = new GeoBuilder(signMat ? { ...materials, sign: signMat } : materials, spec.seed)
  const lanterns: V3[] = []

  // —— 台基与踏跺 ——
  const platH = isStage ? 0.66 : 0.34
  const platW = W + 0.86
  const platD = D + 0.86
  const stone = 0xc2bbaa
  // 门面石台的后缘在 D/2 + 0.06 + 0.30 - 1.32/2；主体石座退到后缘，木地板挑出盖住接缝。
  const joint = shell && refinedStreet
  const clearance = joint ? 0.002 : 0
  const jointFront = D / 2 - 0.30 - clearance
  const wallFront = D / 2 + 0.06 - 0.026 - 0.05 - clearance
  const plinthLayer = (w: number, h: number, d: number, y: number, color: THREE.ColorRepresentation) => {
    const cut = joint ? d / 2 - jointFront : 0
    b.add('ground', box(w, h, d - cut), { pos: [0, y, -cut / 2], color })
  }
  plinthLayer(platW, platH, platD, platH / 2, stone)
  plinthLayer(platW + 0.1, 0.08, platD + 0.1, 0.04, shade(stone, 0.84))
  plinthLayer(platW + 0.03, 0.06, platD + 0.03, platH - 0.03, shade(stone, 1.07))

  // 临街各开间自带踏步，不在它们中间叠第二套踏跺。
  const stepN = joint ? 0 : Math.max(2, Math.round(platH / 0.125))
  for (let i = 0; i < stepN; i += 1) {
    const top = (platH * (i + 1)) / stepN
    const depth = 0.34
    const z = platD / 2 + (stepN - i - 0.5) * depth
    b.add('ground', moulding(2.5 - i * 0.04, top, depth + 0.02, 0.019), { pos: [0, top / 2, z], color: shade(stone, 0.92 + i * 0.02) })
  }
  // 前沿止于门面颊墙背后，板面与柜脚、竖槛和背板下沿留 2mm。
  const floorCut = joint ? D / 2 + 0.17 - wallFront : 0
  const floorH = 0.1 - clearance
  b.add('solid', box(W + 0.34, floorH, D + 0.34 - floorCut), { pos: [0, platH + floorH / 2, -floorCut / 2], color: shade(pal.beam, 1.22) })
  const floorY = platH + 0.1

  // —— 柱网 ——
  // 联排的临街柱网由独立门面承担；内金柱退到货架之后，避免截断开间。
  const colZ = D / 2 - (shell && refinedStreet ? 0.96 : 0.08)
  const colR = 0.15
  const colXs: number[] = []
  for (let i = 0; i <= 3; i += 1) colXs.push(-W / 2 + 0.42 + ((W - 0.84) * i) / 3)
  const addColumn = (x: number, z: number, h: number, y0: number) => {
    if (refinedStreet && z === colZ) {
      // 鼓镜柱础咬进台面，露明的柱身与柱头箍共用同一径向分段。
      const foot = [[0.236, 0], [0.236, 0.055], [0.206, 0.078], [0.182, 0.127], [0.146, 0.14]]
      b.add('ground', new THREE.LatheGeometry(foot.map(([r, y]) => new THREE.Vector2(r, y)), 8), { pos: [x, y0, z], color: stone, jitter: 0.015 })
      b.add('solid', cyl(colR, colR * 1.06, h, 12, true), { pos: [x, y0 + 0.12 + h / 2, z], color: pal.beam, jitter: 0.008 })
      b.add('solid', cyl(0.186, 0.16, 0.104, 12, true), { pos: [x, y0 + h, z], color: shade(pal.trim, 0.78) })
      return
    }
    b.add('ground', box(colR * 3.2, 0.12, colR * 3.2), { pos: [x, y0 + 0.06, z], color: shade(stone, 0.9) })
    b.add('solid', cyl(colR, colR * 1.06, h, 7, true), { pos: [x, y0 + 0.12 + h / 2, z], color: pal.beam })
    b.add('solid', cyl(colR * 1.26, colR * 1.26, 0.09, 7), { pos: [x, y0 + 0.12 + h - 0.07, z], color: shade(pal.beam, 0.8) })
  }
  for (const x of colXs) addColumn(x, colZ, H - 0.12, floorY)
  // 联排门面的端柱与柱头栱由门面自己承担；外壳再放一根会戳进隔壁开间的窗墙。
  const frontCornerPosts = !(shell && refinedStreet)
  for (const x of [-W / 2 + 0.42, W / 2 - 0.42]) {
    if (frontCornerPosts) addColumn(x, -D / 2 + 0.34, H - 0.12, floorY)
  }

  // —— 墙体与室内暗部 ——
  const backZ = -D / 2 + 0.16
  const sideX = W / 2 - 0.26
  const frontZ = D / 2 - 0.56
  // 侧墙和勒脚一起延至颊墙，窗心保留在原处。
  const sideFront = joint ? wallFront : frontZ
  b.add('plaster', box(W - 0.5, H, 0.18), { pos: [0, floorY + H / 2, backZ], color: pal.wall })
  b.add('solid', box(W - 0.5, 0.8, 0.22), { pos: [0, floorY + 0.4, backZ + 0.01], color: shade(pal.beam, 0.92) })
  for (const sx of [-1, 1]) {
    b.add('plaster', box(0.18, H, sideFront - backZ), { pos: [sx * sideX, floorY + H / 2, (sideFront + backZ) / 2], color: shade(pal.wall, 0.97) })
    // 墙裙（勒脚）+ 压顶线：江南白墙都是「下石上灰」，一条深色基脚立刻不素
    b.add('solid', box(0.24, 0.62, sideFront - backZ + (joint ? 0 : 0.02)), { pos: [sx * sideX, floorY + 0.31, (sideFront + backZ) / 2], color: shade(stone, 0.72) })
    b.add('solid', box(0.27, 0.07, sideFront - backZ + (joint ? 0 : 0.04)), { pos: [sx * sideX, floorY + 0.65, (sideFront + backZ) / 2], color: shade(stone, 0.92) })
    // 窗纸应在外墙面之外；窗棂沿左右两面的外法线排布。
    const wz = (frontZ + backZ) / 2 - 0.2
    lattice(b, { x: sx * (sideX + 0.14), y: floorY + H * 0.62, z: wz, w: 0.96, h: 1.05,
      color: pal.beam, glow, cols: 4, rows: 2, rotY: sx * Math.PI / 2 })
    // 精修墙面由共享灰泥纹理表现色差，避免矩形补片浮在粉墙上。
    if (refinedStreet) continue
    for (let k = 0; k < 3; k += 1) {
      const pz = wz + (k - 1) * 1.5
      const py = floorY + 0.9 + k * 0.42
      b.add('plaster', box(0.03, 0.5 + k * 0.18, 1.1), { pos: [sx * (sideX + 0.1), py, pz], color: shade(pal.wall, k % 2 === 0 ? 0.9 : 1.06), groundAo: false })
    }
  }
  if (joint) {
    // 挑板下的两道石托收住侧面的开口，底缘略高于门面石台。
    const h = platH - 0.16 - clearance
    for (const sx of [-1, 1]) {
      b.add('ground', box(0.24, h, wallFront - jointFront), { pos: [sx * sideX, platH - h / 2, (jointFront + wallFront) / 2], color: stone })
    }
  }
  b.add('solid', box(W - 0.66, H - 0.16, 0.05), { pos: [0, floorY + (H - 0.16) / 2, backZ + 0.14], color: 0x3c3026 })
  b.add('solid', box(W - 0.58, 0.06, D - 0.62), { pos: [0, floorY + H - 0.06, -0.1], color: 0x2e251d })
  // 店内深处的一点暖光：让敞开的店面有进深
  b.add('window', box(1.3, 0.5, 0.04), { pos: [W * 0.06, floorY + 1.66, backZ + 0.19], color: lit ? glow : 0x3a2e22, groundAo: false })

  const openW = W * (isStage ? 0.84 : cat === 'stall' ? 0.74 : 0.62)
  const headerH = isStage ? 0.5 : 0.92
  const openTop = floorY + H - headerH
  if (!shell && isStage) {
    b.add('solid', box(W - 0.26, 0.34, 0.22), { pos: [0, floorY + H - 0.2, frontZ], color: shade(pal.beam, 0.95) })
    b.add('solid', box(W - 0.26, 0.1, 0.26), { pos: [0, floorY + H - 0.4, frontZ + 0.02], color: pal.trim })
  } else if (!shell) {
    const sideW = sideX - openW / 2
    if (sideW > 0.16) {
      for (const sx of [-1, 1]) {
        b.add('solid', box(sideW, H, 0.16), { pos: [sx * (openW / 2 + sideW / 2), floorY + H / 2, frontZ], color: pal.wall })
        lattice(b, { x: sx * (openW / 2 + sideW / 2), y: floorY + H * 0.56, z: frontZ + 0.1, w: sideW * 0.66, h: H * 0.34, color: pal.beam, glow, cols: 2, rows: 1 })
      }
    }
    b.add('solid', box(openW, headerH, 0.16), { pos: [0, floorY + H - headerH / 2, frontZ], color: pal.wall })
    b.add('solid', box(openW + 0.1, 0.16, 0.2), { pos: [0, openTop - 0.08, frontZ + 0.02], color: shade(pal.beam, 0.88) })
  }

  // —— 额枋与斗拱 ——
  const beamY = floorY + H - 0.15
  b.add('solid', moulding(W - 0.1, 0.3, 0.2, 0.028), { pos: [0, beamY, colZ], color: shade(pal.beam, 0.9) })
  if (shell && refinedStreet) {
    const outer = D / 2 + 0.38
    b.add('solid', moulding(W + 0.14, 0.176, 0.25, 0.026), { pos: [0, beamY + 0.058, outer], color: pal.beam })
    for (const x of colXs) {
      b.add('solid', tube([[x, beamY, colZ], [x, beamY, outer + 0.077]], 0.14, 0.14), { color: shade(pal.beam, 1.36) })
    }
  }
  b.add('solid', box(W - 0.1, 0.3, 0.2), { pos: [0, beamY, -D / 2 + 0.34], color: shade(pal.beam, 0.9) })
  for (const sx of [-1, 1]) b.add('solid', box(0.2, 0.3, D - 0.4), { pos: [sx * (W / 2 - 0.34), beamY, -0.1], color: shade(pal.beam, 0.86) })
  const dgY = stories >= 2 ? floorY + H - 0.38 : floorY + H + 0.02
  for (const x of colXs) {
    if (refinedStreet) {
      // 栌斗上承弓形横栱，高低檐分别贴住屋底和腰檐。
      const top = stories >= 2 ? dgY + 0.18 : floorY + H - 0.035
      const arm: V3[] = [[-0.38, 0], [-0.25, -0.028], [-0.15, -0.09], [0.15, -0.09], [0.25, -0.028], [0.38, 0]]
        .map(([dx, dy]): V3 => [x + dx, top + dy, colZ + 0.156])
      b.add('solid', tube(arm, 0.256, 0.108), { color: shade(pal.beam, 1.32), jitter: 0.01 })
      b.add('solid', moulding(0.304, 0.14, 0.428, 0.028), { pos: [x, top - 0.189, colZ + 0.104], color: shade(pal.trim, 0.74) })
    } else {
      b.add('solid', box(0.3, 0.18, 0.44), { pos: [x, dgY, colZ + 0.1], color: shade(pal.trim, 0.72) })
      b.add('solid', box(0.64, 0.1, 0.3), { pos: [x, dgY + 0.14, colZ + 0.12], color: pal.trim })
    }
  }
  for (const sx of [-1, 1]) {
    b.add('solid', box(0.3, 0.18, 0.44), { pos: [sx * (W / 2 - 0.42), dgY, -D / 2 + 0.4], color: shade(pal.trim, 0.72) })
    b.add('solid', box(0.3, 0.1, 0.64), { pos: [sx * (W / 2 - 0.42), dgY + 0.14, -D / 2 + 0.4], color: pal.trim })
  }

  // —— 二层：披檐 + 楼身 + 阳台 ——
  const upH = H * 0.58
  const upBase = floorY + H + 0.16
  const upW = W - 0.6
  const upD = D - 0.7
  const upFrontZ = D / 2 - 0.98
  const upBackZ = -D / 2 + 0.26
  const upper = stories >= 2
  const tower = stories === 3
  const balcony = upper && spec.balcony !== false
  const mainY = upper ? upBase + upH + 0.1 : floorY + H
  const mainA = upper ? upW / 2 + 0.7 : W / 2 + 0.7
  const mainB = upper ? upD / 2 + 0.76 : D / 2 + 0.78
  if (upper) {
    // 二楼阳台的楼板、封边与角柱占满 upFrontZ..balZ；旧单坡腰檐会斜穿楼板。
    // 有阳台时这一层出檐由临街门面的瓦檐承担，只有无阳台的退台楼身才建腰檐。
    if (!balcony) pentEave(b, W + 0.3, upBase + 0.3, upFrontZ, 1.54, 0.6, pal.roof, pal.beam)
    const upCz = (upFrontZ + upBackZ) / 2
    const upDepth = upFrontZ - upBackZ
    b.add('solid', box(upW + 0.5, 0.16, upDepth + 0.86), { pos: [0, upBase + 0.02, upCz + 0.16], color: shade(pal.beam, 1.12) })
    b.add('solid', box(W - 0.24, 0.14, D - 0.12), { pos: [0, floorY + H + 0.06, 0], color: shade(pal.beam, 0.84) })
    upperStorey(b, upW, upBackZ, upFrontZ, upBase + 0.1, upH, pal, glow, false)
    if (balcony) {
      const balZ = D / 2 + 0.16
      b.add('solid', box(upW + 0.36, 0.12, balZ - upFrontZ + 0.12), { pos: [0, upBase + 0.06, (balZ + upFrontZ) / 2], color: shade(pal.beam, 1.1) })
      railing(b, -(upW / 2 + 0.12), upW / 2 + 0.12, upBase + 0.12, balZ, pal.beam, 7, 0.86)
      for (const sx of [-1, 1]) {
        const x = sx * (upW / 2 + 0.12)
        for (const y of [upBase + 0.2, upBase + 0.64, upBase + 0.98]) {
          b.add('solid', tube([[x, y, upFrontZ], [x, y, balZ]], 0.07, 0.065), { color: pal.beam })
        }
      }
    }
  }

  // 三层不是再叠一层通面墙：四面收坡的腰檐止于退台，内圈托起窄身望楼。
  const towerW = upW * 0.57
  const towerD = upD * 0.59
  const towerBase = mainY + 0.86
  const towerH = upH * 0.87
  if (tower) {
    addRoof(b, { kind: 'hip', base: mainY, a: mainA, b: mainB, h: 0.82, lift: 0.34, endX: towerW / 2, endZ: towerD / 2, broken }, upW / 2, pal, false)
    b.add('solid', box(towerW + 0.3, 0.18, towerD + 0.36), { pos: [0, towerBase - 0.09, 0], color: pal.beam })
    upperStorey(b, towerW, -towerD / 2, towerD / 2, towerBase, towerH, pal, glow, true)
  }

  // —— 主屋顶：硬山齐墙收口，悬山伸出博风，歇山上部留山花，庑殿四坡合脊 ——
  const kind = spec.roofKind ?? 'hip'
  const roofBaseY = tower ? towerBase + towerH : mainY
  const wallX = tower ? towerW / 2 : upper ? upW / 2 : sideX + 0.09
  const a = kind === 'flush' ? wallX + 0.045 : tower ? wallX + 0.78 : mainA
  const depth = tower ? towerD / 2 + 0.74 : mainB
  const rise = H * (cat === 'workshop' ? 0.46 : isStage ? 0.44 : 0.4) * rng.range(0.94, 1.06)
  const roofH = clamp(rise, 1.1, 1.66) * (kind === 'gable' ? 1.13 : kind === 'halfHip' ? 1.23 : kind === 'flush' ? 0.87 : 1)
  const lift = (0.36 + rng.range(0, 0.1)) * (kind === 'flush' ? 0.12 : kind === 'gable' ? 0.5 : tower ? 1.26 : 1)
  const endX = kind === 'hip' ? Math.max(a * 0.28, a - depth) : kind === 'halfHip' ? a * 0.64 : a
  const roof: Roof = { kind, base: roofBaseY, a, b: depth, h: roofH, lift, endX, endZ: 0, broken }
  addRoof(b, roof, wallX, pal, !upper)
  const matou = spec.matou ?? 'none'
  // 马头墙只配悬山（gable）；庑殿/歇山/硬山都不加，避免粉墙与瓦坡互相切穿。
  if (kind === 'gable' && matou !== 'none' && !broken) {
    if (matou !== 'right') addMatou(b, roof, -wallX, pal)
    if (matou !== 'left') addMatou(b, roof, wallX, pal)
  }

  // 砖烟囱：砖身穿入坡下，压顶的内圈就是环境系统的发烟口。
  const smoke: V3[] = []
  if (!broken) {
    for (const ch of spec.chimneys ?? []) {
      const r = ch.r ?? 0.34
      const top = roofBaseY + roofH + ch.h
      const bottom = roofBaseY - 0.16
      b.add('plaster', cyl(r, r * 1.16, top - bottom, 8), { pos: [ch.x, (bottom + top) / 2, ch.z], color: 0x97745c })
      b.add('solid', cyl(r * 1.15, r * 1.15, 0.09, 8), { pos: [ch.x, top - 0.32, ch.z], color: 0x624e42 })
      b.add('ground', cyl(r * 1.28, r * 1.28, 0.18, 8), { pos: [ch.x, top, ch.z], color: 0x534a46 })
      b.add('solid', cyl(r * 0.8, r * 0.8, 0.02, 8), { pos: [ch.x, top + 0.092, ch.z], color: 0x211d1a })
      if (lit) smoke.push([ch.x, top + 0.102, ch.z])
    }
  }

  // 共用体量到此为止，开间自己的店名与经营状态由独立门面提供。
  if (shell) return { group: b.build('building'), lanterns, smoke, eaveY: roofBaseY }

  // —— 匾额（加宽描金漆匾，吊杆实际伸入檐口/腰檐） ——
  const signW = clamp(W * 0.44, 2.15, 3.7)
  const signH = signW / 4.13
  const signY = floorY + H - (upper ? 0.76 : 0.52)
  const signZ = D / 2 + 0.14
  const signRot = broken ? 0.12 : 0
  b.add('solid', moulding(signW + 0.24, signH + 0.24, 0.12, 0.029), { pos: [0, signY, signZ], rot: [0, 0, signRot], color: 0x241610 })
  b.add('solid', box(signW + 0.38, 0.06, 0.16), { pos: [0, signY + signH / 2 + 0.16, signZ + 0.03], rot: [0, 0, signRot], color: pal.trim })
  b.add('solid', box(signW + 0.3, 0.06, 0.15), { pos: [0, signY - signH / 2 - 0.16, signZ + 0.025], rot: [0, 0, signRot], color: shade(pal.trim, 0.56) })
  b.add('sign', uvPlane(signW, signH, SIGN_UV.plate), { pos: [0, signY, signZ + 0.067], rot: [0, 0, signRot], groundAo: false })
  const signTop = signY + signH / 2 + 0.045
  const signAnchor = upper ? upBase + 0.04 : floorY + H + 0.16
  for (const sx of [-1, 1]) {
    const hx = sx * signW * 0.35
    b.add('solid', tube([[hx, signTop, signZ - 0.025], [hx, signAnchor, signZ - 0.015]], 0.07, 0.075), { color: shade(pal.beam, 0.8) })
    b.add('solid', box(0.105, 0.105, 0.105), { pos: [hx, signTop - 0.008, signZ + 0.06], rot: [Math.PI / 4, 0, 0], color: pal.trim })
    b.add('solid', box(0.18, 0.06, 0.09), { pos: [hx, signAnchor - 0.015, signZ - 0.01], color: shade(pal.trim, 0.68) })
  }

  // —— 招幌 ——
  if (!isStage && !broken) {
    const bx = (rng.chance(0.5) ? 1 : -1) * (W / 2 - 0.32)
    const by = floorY + H - (upper ? 0.66 : 0.3)
    const bz = D / 2 + 0.5
    pole(b, bx, by, (colZ + bz + 0.3) / 2, bz + 0.4 - colZ, shade(pal.beam, 0.78))
    b.add('solid', box(0.58, 0.07, 0.08), { pos: [bx, by, bz + 0.3], color: pal.beam })
    b.add('sign', uvPlane(0.5, 0.7, SIGN_UV.banner), { pos: [bx, by - 0.38, bz + 0.3], groundAo: false })
  }

  // —— 布雨篷：营业中的茶楼 / 酒楼 / 杂货 ——
  if (state === 'open' && spec.awning !== false && (cat === 'restaurant' || cat === 'tea' || cat === 'shop')) {
    const ay = floorY + H - 1.34
    clothPanel(b, 'cloth', { w: openW + 0.46, h: 1.05, x: 0, y: ay - 0.16, z: frontZ + 0.54, color: pal.accent, rot: [-1.06, 0, 0], segX: 6, segY: 2, sag: 0.04 })
    for (const sx of [-1, 1]) b.add('solid', cyl(0.03, 0.035, 0.96, 4), { pos: [sx * (openW * 0.5 + 0.14), ay - 0.34, frontZ + 0.66], rot: [0.44, 0, 0], color: shade(pal.beam, 0.82) })
  }

  // —— 挑枋从柱头伸到灯绳上端，第三盏移至侧廊以免遮字。 ——
  const hangLamp = (x: number, y: number, z: number, s: number, paper: number) => {
    const hook = floorY + H - 0.21
    b.add('solid', tube([[x, hook, colZ], [x, hook, z + 0.06]], 0.09, 0.095), { color: pal.beam })
    lantern(b, x, y, z, s, paper, shade(pal.trim, 0.7), hook - y - 0.22 * s)
    lanterns.push([x, y, z])
  }
  const lantCount = state === 'open' ? clamp(Math.round(spec.lanterns ?? 2), 1, 3) : state === 'closed' || state === 'upgrading' ? 1 : 0
  for (let i = 0; i < lantCount; i += 1) {
    const x = (i === 0 ? -1 : 1) * W * (i === 2 ? 0.26 : 0.36)
    const y = floorY + H - (upper ? 1.15 : 0.94) - (i === 2 ? 0.26 : 0)
    hangLamp(x, y, D / 2 + 0.52, i === 2 ? 0.8 : 1, i === 0 ? 0xd8543c : 0xe8a24a)
  }

  // —— 前场陈设 ——
  const counterZ = frontZ + 0.3
  const counterY = floorY + 1.0
  if (cat === 'restaurant' || cat === 'tea' || cat === 'pharmacy' || cat === 'shop') {
    b.add('solid', box(openW * 0.86, 1.0, 0.44), { pos: [0, floorY + 0.5, counterZ], color: shade(pal.beam, 0.94) })
    b.add('solid', box(openW * 0.9, 0.09, 0.52), { pos: [0, counterY + 0.04, counterZ], color: shade(pal.beam, 1.32) })
  }
  if (cat === 'restaurant') {
    for (let i = 0; i < 3; i += 1) jar(b, -W * 0.38 + i * 0.36, floorY, D / 2 - 0.24, 1.05, 0x8a5a3c)
    b.add('solid', box(1.6, 0.08, 0.3), { pos: [W * 0.24, floorY + 1.62, backZ + 0.42], color: shade(pal.beam, 1.12) })
    for (let i = 0; i < 4; i += 1) jar(b, W * 0.24 - 0.6 + i * 0.4, floorY + 1.66, backZ + 0.42, 0.7, 0x9a6a44)
    b.add('solid', box(openW * 0.5, 0.06, 0.34), { pos: [0, counterY + 0.12, counterZ], color: 0xb06a3a })
    for (let i = 0; i < 4; i += 1) {
      b.add('solid', cyl(0.1, 0.085, 0.12, 6), { pos: [-0.66 + i * 0.44, counterY + 0.21, counterZ], color: 0xe8ddc0 })
    }
    if (balcony) {
      for (const sx of [-1, 1]) {
        b.add('solid', cyl(0.24, 0.24, 0.05, 8), { pos: [sx * upW * 0.3, upBase + 0.42, D / 2 + 0.02], color: shade(pal.beam, 1.25) })
        b.add('solid', cyl(0.05, 0.07, 0.42, 5), { pos: [sx * upW * 0.3, upBase + 0.2, D / 2 + 0.02], color: shade(pal.beam, 0.8) })
      }
    }
  } else if (cat === 'tea') {
    for (let i = 0; i < 8; i += 1) {
      const tx = -openW * 0.4 + (i % 4) * 0.34
      const ty = floorY + 1.24 + Math.floor(i / 4) * 0.34
      b.add('solid', box(0.24, 0.26, 0.24), { pos: [tx, ty, backZ + 0.44], color: i % 2 === 0 ? 0x7f8a6a : 0xb08a5a })
    }
    b.add('solid', box(openW * 0.6, 0.06, 0.3), { pos: [0, floorY + 1.22, backZ + 0.44], color: shade(pal.beam, 1.1) })
    for (let i = 0; i < 2; i += 1) {
      b.add('solid', cyl(0.15, 0.12, 0.14, 7), { pos: [-0.5 + i * 1.0, counterY + 0.16, counterZ], color: 0xd8cba8 })
      b.add('solid', cyl(0.05, 0.07, 0.12, 5), { pos: [-0.5 + i * 1.0, counterY + 0.24, counterZ], color: 0xd8cba8 })
    }
    if (balcony) {
      for (let i = 0; i < 7; i += 1) {
        b.add('solid', box(upW * 0.82, 0.03, 0.03), { pos: [0, upBase + 0.35 + i * 0.12, D / 2 + 0.02], color: 0xb59a6a })
      }
      b.add('solid', cyl(0.03, 0.03, upW * 0.84, 5), { pos: [0, upBase + 1.18, D / 2 + 0.02], rot: [0, 0, Math.PI / 2], color: shade(pal.beam, 0.8) })
    }
  } else if (cat === 'pharmacy') {
    for (let r = 0; r < 3; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        b.add('solid', box(0.32, 0.24, 0.05), { pos: [-0.6 + c * 0.4, floorY + 1.16 + r * 0.32, backZ + 0.48], color: shade(pal.beam, 1.02 + (r % 2) * 0.06) })
      }
    }
    for (let i = 0; i < 5; i += 1) {
      b.add('solid', cyl(0.09, 0.11, 0.24, 7), { pos: [-0.8 + i * 0.4, counterY + 0.17, counterZ], color: 0x8fa07a })
      b.add('solid', cyl(0.1, 0.1, 0.04, 7), { pos: [-0.8 + i * 0.4, counterY + 0.31, counterZ], color: 0xc8b48a })
    }
    gourd(b, W * 0.32, floorY + H * 0.62, D / 2 + 0.2, 1.1, 0xc8a24a)
    b.add('solid', box(0.9, 0.06, 0.9), { pos: [-W * 0.4, floorY + 0.85, D / 2 + 0.62], color: shade(pal.beam, 1.1) })
    for (const sx of [-0.38, 0.38]) b.add('solid', box(0.06, 0.85, 0.06), { pos: [-W * 0.4 + sx, floorY + 0.42, D / 2 + 0.62], color: shade(pal.beam, 0.9) })
    for (let i = 0; i < 2; i += 1) {
      b.add('solid', cyl(0.3, 0.3, 0.05, 9), { pos: [-W * 0.4 - 0.18 + i * 0.36, floorY + 0.9, D / 2 + 0.62], color: 0xc8b07a })
      b.add('leaf', new THREE.IcosahedronGeometry(0.13, 0), { pos: [-W * 0.4 - 0.18 + i * 0.36, floorY + 0.96, D / 2 + 0.62], scale: [1.6, 0.5, 1.4], color: 0x7f8f4a })
    }
  } else if (cat === 'workshop') {
    b.add('ground', box(1.5, 0.62, 0.9), { pos: [-W * 0.28, floorY + 0.31, counterZ + 0.1], color: 0xa89f8e })
    b.add('solid', box(1.3, 0.08, 0.7), { pos: [-W * 0.28, floorY + 0.66, counterZ + 0.1], color: 0x6a5a4a })
    b.add('solid', box(0.46, 0.16, 0.24), { pos: [-W * 0.28, floorY + 0.78, counterZ + 0.1], color: 0x4a4a52 })
    b.add('solid', box(0.12, 0.2, 0.12), { pos: [-W * 0.28 - 0.12, floorY + 0.68, counterZ + 0.1], color: 0x3a3a42 })
    b.add('solid', cyl(0.34, 0.28, 0.62, 8), { pos: [W * 0.16, floorY + 0.31, D / 2 + 0.42], color: 0x6f5a42 })
    b.add('solid', cyl(0.3, 0.3, 0.06, 8), { pos: [W * 0.16, floorY + 0.62, D / 2 + 0.42], color: 0x3a4a52 })
    for (let i = 0; i < 5; i += 1) {
      b.add('solid', box(0.05, 0.42, 0.05), { pos: [-openW * 0.34 + i * 0.16, floorY + 1.5, backZ + 0.4], color: 0x5a5a62 })
    }
    b.add('solid', box(0.9, 0.07, 0.07), { pos: [-openW * 0.34 + 0.32, floorY + 1.7, backZ + 0.4], color: shade(pal.beam, 0.8) })
    for (let i = 0; i < 3; i += 1) crate(b, W * 0.3 + i * 0.1, floorY, D / 2 + 0.5 - i * 0.12, 0.9, 0x8a6a44, i * 0.2)
  } else if (cat === 'stage') {
    b.add('solid', box(W * 0.74, 2.3, 0.12), { pos: [0, floorY + 1.25, backZ + 0.32], color: 0x8a2f26 })
    for (let i = 0; i < 3; i += 1) {
      b.add('solid', box(W * 0.2, 1.9, 0.05), { pos: [-W * 0.24 + i * W * 0.24, floorY + 1.25, backZ + 0.4], color: 0xd8b45e })
    }
    b.add('solid', box(W * 0.78, 0.12, 0.3), { pos: [0, floorY + 2.44, backZ + 0.34], color: shade(pal.beam, 0.86) })
    railing(b, -W / 2 + 0.36, -1.05, floorY, D / 2 + 0.02, pal.beam, 3, 0.8)
    railing(b, 1.05, W / 2 - 0.36, floorY, D / 2 + 0.02, pal.beam, 3, 0.8)
    for (const sx of [-1, 1]) {
      b.add('solid', cyl(0.3, 0.3, 0.5, 8), { pos: [sx * W * 0.3, floorY + 0.55, D / 2 - 0.5], color: 0xa8322a })
      b.add('solid', cyl(0.32, 0.32, 0.06, 8), { pos: [sx * W * 0.3, floorY + 0.82, D / 2 - 0.5], color: 0xe0c890 })
      b.add('solid', box(0.06, 0.62, 0.06), { pos: [sx * W * 0.3, floorY + 0.31, D / 2 - 0.5], color: shade(pal.beam, 0.8) })
    }
    for (const sx of [-1, 1]) {
      hangLamp(sx * (W / 2 - 0.3), floorY + H - 0.9, D / 2 + 0.3, 0.95, 0xd8543c)
    }
  } else if (cat === 'stall') {
    clothPanel(b, 'cloth', { w: W * 0.92, h: 1.6, x: 0, y: floorY + H - 1.0, z: D / 2 + 0.5, color: pal.accent, rot: [-1.02, 0, 0], segX: 7, segY: 2, sag: 0.05 })
    for (const sx of [-1, 1]) b.add('solid', cyl(0.04, 0.045, 1.5, 5), { pos: [sx * W * 0.4, floorY + H - 0.72, D / 2 + 1.02], rot: [0.4, 0, 0], color: shade(pal.beam, 0.82) })
    b.add('solid', box(W * 0.7, 0.1, 0.6), { pos: [0, floorY + 0.82, counterZ + 0.12], color: shade(pal.beam, 1.15) })
    for (let i = 0; i < 3; i += 1) crate(b, -W * 0.28 + i * 0.7, floorY, counterZ + 0.1, 0.95, 0x9a7248, i * 0.4)
    for (let i = 0; i < 3; i += 1) basket(b, W * 0.24 - i * 0.1, floorY + 0.9, counterZ + 0.05 - i * 0.2, 0.28, 0xb08a5a)
    for (let i = 0; i < 3; i += 1) b.add('leaf', new THREE.IcosahedronGeometry(0.1, 0), { pos: [W * 0.24 - i * 0.12, floorY + 1.06, counterZ + 0.05 - i * 0.18], color: i === 0 ? 0x8fae5a : i === 1 ? 0xd07a3a : 0xc04a3a })
  } else {
    b.add('solid', box(openW * 0.5, 0.08, 0.36), { pos: [0, counterY + 0.1, counterZ], color: shade(pal.beam, 1.1) })
    for (let i = 0; i < 4; i += 1) b.add('solid', box(0.34, 0.14, 0.26), { pos: [-0.6 + i * 0.4, counterY + 0.21, counterZ], rot: [0, 0.15 * i, 0], color: i % 2 === 0 ? 0x9a4a52 : 0x4a6a7a })
    for (let i = 0; i < 3; i += 1) {
      b.add('solid', box(0.34, 0.24, 0.3), { pos: [-openW * 0.3 + i * 0.4, floorY + 0.12, counterZ + 0.55], color: 0x8a6a44 })
    }
  }

  // —— 经营状态：built 营业 / locked 歇业 / building 施工 / upgrading 翻修 ——
  if (state === 'closed' || state === 'building') {
    const n = 4
    const pw = openW / n
    for (let i = 0; i < n; i += 1) {
      b.add('solid', box(pw * 0.94, openTop - floorY - 0.06, 0.07), { pos: [-openW / 2 + pw * (i + 0.5), (openTop + floorY) / 2, frontZ + 0.1], color: shade(pal.beam, 0.86 + (i % 2) * 0.1) })
    }
    b.add('solid', box(openW * 0.98, 0.12, 0.09), { pos: [0, floorY + (openTop - floorY) * 0.55, frontZ + 0.17], color: shade(pal.beam, 0.7) })
    if (state === 'closed') clothPanel(b, 'cloth', { w: 0.5, h: 0.34, x: 0, y: floorY + 1.46, z: frontZ + 0.17, color: 0x6a3a30, segX: 3, segY: 2, sag: 0.02 })
  }
  if (state === 'building' || state === 'upgrading') {
    const big = state === 'building'
    scaffold(b, W * (big ? 0.1 : 0.22), D / 2 + 0.12, W * (big ? 0.62 : 0.4), H * (big ? 1.12 : 0.8), 0xa8946a)
    ladder(b, -W * 0.32, floorY, D / 2 + 0.74, big ? 2.6 : 2.2, -0.22, 0x9a7a4a)
    for (let i = 0; i < (big ? 5 : 3); i += 1) b.add('solid', box(0.5, 0.14, 0.34), { pos: [-W * 0.34 + i * 0.1, 0.08 + i * 0.15, D / 2 + 0.95], rot: [0, i * 0.12, 0], color: shade(pal.beam, 1.1) })
    if (!big) {
      b.add('solid', box(W * 0.2, 1.15, 0.03), { pos: [-W * 0.26, floorY + 1.85, frontZ + 0.11], color: 0xefe6d0 })
      b.add('solid', cyl(0.2, 0.17, 0.34, 7), { pos: [W * 0.26, 0.17, D / 2 + 0.92], color: 0x8a7a62 })
    }
  }
  if (state === 'ruin') {
    for (let i = 0; i < 4; i += 1) {
      b.add('solid', box(0.09, 0.09, 0.85), { pos: [W * 0.22 + i * 0.14, roofBaseY - 0.06, D / 2 + 0.34], rot: [0.42 + i * 0.08, 0, 0.12], color: 0x3a2f26 })
    }
    b.add('solid', tube([[W * 0.06, 0.2, D / 2 + 0.66], [W * 0.46, 0.46, D / 2 + 0.24]], 0.2, 0.2), { color: shade(pal.beam, 0.7) })
    b.add('solid', box(0.24, 0.2, 0.24), { pos: [W * 0.12, 0.28, D / 2 + 0.58], rot: [0, 0.4, 0.3], color: 0x4a4038 })
    for (let i = 0; i < 3; i += 1) {
      b.add('leaf', new THREE.IcosahedronGeometry(0.42, 0), { pos: [W * 0.34 + i * 0.1, floorY + 1.1 + i * 0.5, frontZ + 0.14], scale: [0.5, 1.3, 0.3], color: i === 0 ? 0x5d7f3e : 0x6f8f46 })
    }
    for (let i = 0; i < 4; i += 1) {
      b.add('ground', box(0.3, 0.12, 0.24), { pos: [-W * 0.34 + i * 0.34, 0.06, D / 2 + 0.86 + (i % 2) * 0.12], rot: [0, i * 0.5, 0], color: 0x8a8274 })
    }
  }

  // —— 祠堂 / 纪念类：石灯与香炉 ——
  if (spec.category === 'memorial' && !broken) {
    b.add('ground', box(0.46, 0.66, 0.46), { pos: [-W * 0.34, 0.33, D / 2 + 0.86], color: 0x9c9688 })
    b.add('lanternPaper', box(0.26, 0.3, 0.26), { pos: [-W * 0.34, 0.82, D / 2 + 0.86], color: 0xe8a24a })
    b.add('ground', box(0.56, 0.1, 0.56), { pos: [-W * 0.34, 0.99, D / 2 + 0.86], color: 0x8a8478 })
    b.add('solid', cyl(0.26, 0.2, 0.32, 8), { pos: [W * 0.3, 0.16, D / 2 + 0.88], color: 0x7a6a52 })
    for (let i = 0; i < 3; i += 1) {
      b.add('solid', cyl(0.012, 0.012, 0.36, 4), { pos: [W * 0.3 - 0.1 + i * 0.1, 0.48, D / 2 + 0.88], color: 0x8a6a4a })
      b.add('lanternPaper', box(0.03, 0.03, 0.03), { pos: [W * 0.3 - 0.1 + i * 0.1, 0.67, D / 2 + 0.88], color: 0xe8a24a, groundAo: false })
    }
  }

  const group = b.build('building')
  return { group, lanterns, smoke, eaveY: roofBaseY }
}

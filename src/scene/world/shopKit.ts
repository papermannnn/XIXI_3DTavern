import * as THREE from 'three'
import type { GeoBuilder } from './build'

/** 店铺构件库：全部用局部绝对坐标拼装，由 architecture.ts 组合成完整店面。 */
export type V3 = [number, number, number]

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
export const cyl = (rt: number, rb: number, h: number, seg = 8, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open)
export const sph = (r: number, w = 7, h = 4) => new THREE.SphereGeometry(r, w, h)
export const shade = (c: THREE.ColorRepresentation, k: number) => new THREE.Color(c).multiplyScalar(k)

export const refinedStreet = typeof location === 'undefined' || new URLSearchParams(location.search).get('finish') !== 'legacy'

/** 沿 X 通长的刨边木料或踏跺。仅切四条长棱，保留方正的榫头。 */
export function moulding(w: number, h: number, d: number, cut: number) {
  if (!refinedStreet) return box(w, h, d)
  const a = d / 2, b = h / 2, r = Math.min(cut, 0.45 * h, 0.45 * d)
  const section = new THREE.Shape()
  section.moveTo(-a + r, -b).lineTo(a - r, -b).lineTo(a, -b + r).lineTo(a, b - r)
  section.lineTo(a - r, b).lineTo(-a + r, b).lineTo(-a, b - r).lineTo(-a, -b + r).closePath()
  return new THREE.ExtrudeGeometry(section, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2)
}

const UP = new THREE.Vector3(0, 1, 0)
const _d = new THREE.Vector3()
const _r = new THREE.Vector3()
const _u = new THREE.Vector3()
const CORNERS: [number, number][] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]

/** 沿折线的矩形截面梁：屋脊、扶手、檐枋通用，转角连续，比盒子阵列省面数 */
export function tube(points: V3[], w: number, h: number): THREE.BufferGeometry {
  const pos: number[] = []
  const uvs: number[] = []
  const idx: number[] = []
  const n = points.length
  let run = 0
  for (let i = 0; i < n; i += 1) {
    const prev = points[Math.max(0, i - 1)]
    const next = points[Math.min(n - 1, i + 1)]
    _d.set(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2])
    if (_d.lengthSq() < 1e-9) _d.set(0, 0, 1)
    _d.normalize()
    if (Math.abs(_d.y) > 0.985) _r.set(1, 0, 0)
    else _r.crossVectors(UP, _d).normalize()
    _u.crossVectors(_d, _r).normalize()
    if (i > 0) run += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1], points[i][2] - points[i - 1][2])
    const p = points[i]
    for (let k = 0; k < 4; k += 1) {
      const ox = CORNERS[k][0] * w
      const oy = CORNERS[k][1] * h
      pos.push(p[0] + _r.x * ox + _u.x * oy, p[1] + _r.y * ox + _u.y * oy, p[2] + _r.z * ox + _u.z * oy)
      uvs.push(k * 0.25, run)
    }
  }
  for (let i = 0; i < n - 1; i += 1) {
    const a0 = i * 4
    for (let k = 0; k < 4; k += 1) {
      const k2 = (k + 1) % 4
      idx.push(a0 + k, a0 + k2, a0 + 4 + k2, a0 + k, a0 + 4 + k2, a0 + 4 + k)
    }
  }
  const last = (n - 1) * 4
  idx.push(0, 2, 1, 0, 3, 2)
  idx.push(last, last + 1, last + 2, last, last + 2, last + 3)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export interface LatticeOpts {
  x: number
  y: number
  z: number
  w: number
  h: number
  color: THREE.ColorRepresentation
  glow: THREE.ColorRepresentation
  cols?: number
  rows?: number
  rotY?: number
  frame?: boolean
}

/** 棂子以纸面为底，正面刨斜口；背面、榫端埋在窗纸和边框内，不另封面。 */
function carvedLattice(b: GeoBuilder, o: LatticeOpts, cols: number, rows: number) {
  const pos: V3 = [o.x, o.y, o.z], rot: V3 = [0, o.rotY ?? 0, 0]
  b.add('window', new THREE.PlaneGeometry(o.w, o.h), { pos, rot, color: o.glow, groundAo: false, jitter: 0 })
  const x = o.w / 2, y = o.h / 2
  const rails: number[] = [], rim: number[] = [], inlay: number[] = []
  // 横木、立木、斜格共用局部平面，最后随整扇门绕 Y 旋转。
  function bar(dst: number[], ax: number, ay: number, bx: number, by: number, half: number, depth: number) {
    const length = Math.hypot(bx - ax, by - ay)
    const nx = (ay - by) / length, ny = (bx - ax) / length
    const face = half * 0.68, shoulder = depth - half * 0.44
    const strip = (a: number, z0: number, c: number, z1: number) => {
      const p = [ax + a * nx, ay + a * ny, z0], q = [bx + a * nx, by + a * ny, z0]
      const r = [ax + c * nx, ay + c * ny, z1], s = [bx + c * nx, by + c * ny, z1]
      dst.push(...p, ...q, ...r, ...q, ...s, ...r)
    }
    strip(-half, 0, -half, shoulder)
    strip(-half, shoulder, -face, depth)
    strip(-face, depth, face, depth)
    strip(face, depth, half, shoulder)
    strip(half, shoulder, half, 0)
  }
  const framed = o.frame !== false, edge = framed ? 0.05 : 0.024, shift = framed ? 0.03 : 0
  for (const s of [-1, 1]) {
    const ex = s * (x + shift), ey = s * (y + shift)
    bar(rim, ex, -y - shift, ex, y + shift, edge, 0.072)
    bar(rim, -x - shift - edge, ey, x + shift + edge, ey, edge, 0.08)
  }
  for (let i = 1; i < cols; i++) {
    const u = o.w * i / cols - x
    bar(rails, u, -y, u, y, 0.017, 0.048)
  }
  for (let j = 1; j < rows; j++) {
    const v = o.h * j / rows - y
    bar(rails, -x, v, x, v, 0.019, 0.053)
  }
  // 上下留白，格心以一对斜棂收成菱花。窄窗只留直棂。
  if (cols > 1 && rows > 1) {
    const rx = Math.min(o.w / cols * 0.4, 0.14), ry = Math.min(o.h / rows * 0.39, 0.165)
    for (let i = 1; i < cols; i++) {
      // 中轴对称，奇数开间取中间一对，偶数开间隔扇布花。
      if (cols % 2 ? Math.abs(2 * i - cols) > 1 : i % 2 === 0) continue
      const u = o.w * i / cols - x, v = o.h * Math.ceil(rows / 2) / rows - y
      const diamond = (sx: number, sy: number, offset: number): V3 => [u + sx * (rx + offset), v + sy * (ry + offset), 0.04]
      const corners = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0]]
      for (let k = 0; k < 4; k++) {
        const [ax, ay] = corners[k], [bx, by] = corners[k + 1]
        const p = diamond(ax, ay, 0), q = diamond(bx, by, 0)
        const a = diamond(ax, ay, -0.025), c = diamond(bx, by, -0.025)
        rails.push(...p, ...q, ...a, ...q, ...c, ...a)
      }
      const t = 0.032, z = 0.056
      inlay.push(u - t, v, z, u, v - t, z, u, v + t, z, u, v + t, z, u, v - t, z, u + t, v, z)
    }
  }
  function add(vertices: number[], color: THREE.ColorRepresentation) {
    if (vertices.length === 0) return
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    b.add('solid', g, { pos, rot, color, jitter: 0.008 })
  }
  add(rim, shade(o.color, 0.73))
  add(rails, o.color)
  add(inlay, 0xc39a58)
}

/** 木格窗：发光窗纸 + 竖横棂条 + 窗框，窗纸顶点色由调用方给亮暖色 */
export function lattice(b: GeoBuilder, o: LatticeOpts) {
  const rot = o.rotY ?? 0
  const cs = Math.cos(rot)
  const sn = Math.sin(rot)
  const px = (lx: number, lz: number) => o.x + lx * cs + lz * sn
  const pz = (lx: number, lz: number) => o.z - lx * sn + lz * cs
  const cols = o.cols ?? 3
  const rows = o.rows ?? 2
  if (refinedStreet) return carvedLattice(b, o, cols, rows)
  const t = 0.045
  b.add('window', box(o.w, o.h, 0.02), { pos: [o.x, o.y, o.z], rot: [0, rot, 0], color: o.glow, groundAo: false })
  for (let i = 0; i <= cols; i += 1) {
    const lx = -o.w / 2 + (o.w * i) / cols
    b.add('solid', box(t, o.h, t * 1.7), { pos: [px(lx, 0.038), o.y, pz(lx, 0.038)], rot: [0, rot, 0], color: o.color })
  }
  for (let j = 0; j <= rows; j += 1) {
    const ly = -o.h / 2 + (o.h * j) / rows
    b.add('solid', box(o.w, t, t * 1.7), { pos: [px(0, 0.038), o.y + ly, pz(0, 0.038)], rot: [0, rot, 0], color: o.color })
  }
  if (o.frame !== false) {
    const fc = shade(o.color, 0.82)
    b.add('solid', box(o.w + 0.16, 0.1, 0.12), { pos: [px(0, 0.02), o.y + o.h / 2 + 0.04, pz(0, 0.02)], rot: [0, rot, 0], color: fc })
    b.add('solid', box(o.w + 0.16, 0.1, 0.12), { pos: [px(0, 0.02), o.y - o.h / 2 - 0.04, pz(0, 0.02)], rot: [0, rot, 0], color: fc })
    b.add('solid', box(0.1, o.h + 0.2, 0.12), { pos: [px(-o.w / 2 - 0.03, 0.02), o.y, pz(-o.w / 2 - 0.03, 0.02)], rot: [0, rot, 0], color: fc })
    b.add('solid', box(0.1, o.h + 0.2, 0.12), { pos: [px(o.w / 2 + 0.03, 0.02), o.y, pz(o.w / 2 + 0.03, 0.02)], rot: [0, rot, 0], color: fc })
  }
}

/** 栏杆：三道横杆 + 立柱，临街二层与戏台通用 */
export function railing(b: GeoBuilder, x0: number, x1: number, y: number, z: number, color: number, posts = 7, h = 0.86) {
  const w = x1 - x0
  if (refinedStreet) b.add('solid', moulding(w, 0.07, 0.085, 0.017), { pos: [(x0 + x1) / 2, y + h, z], color, jitter: 0.01 })
  else b.add('solid', tube([[x0, y + h, z], [x1, y + h, z]], 0.085, 0.07), { color })
  b.add('solid', tube([[x0, y + h * 0.6, z], [x1, y + h * 0.6, z]], 0.05, 0.045), { color: shade(color, 0.9) })
  b.add('solid', tube([[x0, y + 0.08, z], [x1, y + 0.08, z]], 0.06, 0.05), { color: shade(color, 0.82) })
  for (let i = 0; i <= posts; i += 1) {
    const x = x0 + (w * i) / posts
    b.add('solid', box(0.06, h, 0.06), { pos: [x, y + h / 2, z], color: shade(color, 0.95) })
  }
}

/** 灯笼：纸面走 lanternPaper 发光桶，cord 从上盖量到挂钩 */
export function lantern(b: GeoBuilder, x: number, y: number, z: number, s: number, paper: THREE.ColorRepresentation, cap: THREE.ColorRepresentation, cord = 0.34) {
  b.add('solid', cyl(0.014, 0.014, cord, 4), { pos: [x, y + 0.22 * s + cord / 2, z], color: 0x2a2118 })
  b.add('lanternPaper', sph(0.25 * s, 8, 5), { pos: [x, y, z], scale: [1, 0.84, 1], color: paper, groundAo: false })
  // 暗色竹骨：四道竖筋 + 腰箍，白天也读得出灯笼的骨架
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + 0.4
    b.add('solid', box(0.014 * s, 0.3 * s, 0.014 * s), { pos: [x + Math.cos(a) * 0.238 * s, y, z + Math.sin(a) * 0.238 * s], rot: [0, -a, 0], color: 0x2a2118, groundAo: false })
  }
  b.add('solid', new THREE.TorusGeometry(0.248 * s, 0.011 * s, 4, 10), { pos: [x, y, z], rot: [Math.PI / 2, 0, 0], color: 0x3a2a1e, groundAo: false })
  b.add('solid', cyl(0.13 * s, 0.13 * s, 0.05 * s, 6), { pos: [x, y + 0.212 * s, z], color: cap })
  b.add('solid', cyl(0.1 * s, 0.1 * s, 0.04 * s, 6), { pos: [x, y - 0.212 * s, z], color: cap })
  b.add('solid', cyl(0.02 * s, 0.006 * s, 0.2 * s, 4), { pos: [x, y - 0.33 * s, z], color: 0x8c2f2a })
}

export interface ClothOpts {
  w: number
  h: number
  x: number
  y: number
  z: number
  color: THREE.ColorRepresentation
  rot?: V3
  segX?: number
  segY?: number
  sag?: number
}

/** 布幔：带起伏的曲面，比平板更有垂感 */
export function clothPanel(b: GeoBuilder, key: string, o: ClothOpts) {
  const geo = new THREE.PlaneGeometry(o.w, o.h, o.segX ?? 5, o.segY ?? 3)
  const pos = geo.attributes.position as THREE.BufferAttribute
  const sag = o.sag ?? 0.05
  for (let i = 0; i < pos.count; i += 1) {
    const px = pos.getX(i)
    const py = pos.getY(i)
    pos.setZ(i, Math.sin(px * 3.7 + py * 1.1) * sag + Math.sin(py * 5.3 + px * 0.6) * sag * 0.35)
  }
  geo.computeVertexNormals()
  b.add(key, geo, { pos: [o.x, o.y, o.z], rot: o.rot ?? [0, 0, 0], color: o.color })
}

export function jar(b: GeoBuilder, x: number, y: number, z: number, s: number, color: number) {
  if (refinedStreet) {
    const profile = [[0.132, 0], [0.148, 0.026], [0.193, 0.13], [0.197, 0.221], [0.16, 0.298], [0.104, 0.332], [0.1, 0.37]]
    b.add('solid', new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 9), { pos: [x, y, z], scale: s, color, jitter: 0.01 })
    b.add('solid', cyl(0.103, 0.122, 0.048, 9), { pos: [x, y + 0.377 * s, z], scale: s, color: shade(color, 1.35) })
    return
  }
  b.add('solid', cyl(0.15 * s, 0.2 * s, 0.36 * s, 7), { pos: [x, y + 0.18 * s, z], color })
  b.add('solid', cyl(0.13 * s, 0.13 * s, 0.05 * s, 7), { pos: [x, y + 0.38 * s, z], color: shade(color, 1.3) })
  b.add('solid', cyl(0.205 * s, 0.205 * s, 0.03 * s, 7), { pos: [x, y + 0.015 * s, z], color: shade(color, 0.7) })
}

/** 靠墙的落地博古架。返回三层的板面高度，货物按板面定位，层间净空随门楣调整。 */
export function displayShelf(b: GeoBuilder, x: number, z: number, w: number, top: number, beam: number, trim: number) {
  const base = 1.12, floor = 0.44, gap = (top - base) / 3
  const levels = [base, base + gap, base + 2 * gap]
  for (const side of [-1, 1]) {
    const px = x + side * (w / 2 - 0.036)
    b.add('timber', box(0.068, top - floor, 0.33), { pos: [px, (top + floor) / 2, z], color: 0xd9ac84, jitter: 0.008 })
  }
  for (const y of [...levels, top]) {
    b.add('solid', moulding(w + 0.026, 0.06, 0.36, 0.011), { pos: [x, y - 0.03, z], color: shade(beam, 1.18) })
    b.add('solid', box(w - 0.10, 0.012, 0.022), { pos: [x, y - 0.028, z + 0.18], color: shade(trim, 0.76) })
  }
  b.add('timber', box(w - 0.10, base - floor - 0.045, 0.07), { pos: [x, (base + floor - 0.045) / 2, z + 0.11], color: 0xb89071 })
  return levels
}

export function crate(b: GeoBuilder, x: number, y: number, z: number, s: number, color: number, rotY = 0) {
  b.add('solid', box(0.52 * s, 0.44 * s, 0.5 * s), { pos: [x, y + 0.22 * s, z], rot: [0, rotY, 0], color })
  b.add('solid', box(0.54 * s, 0.05 * s, 0.52 * s), { pos: [x, y + 0.44 * s, z], rot: [0, rotY, 0], color: shade(color, 0.7) })
}

export function basket(b: GeoBuilder, x: number, y: number, z: number, r: number, color: number) {
  b.add('solid', cyl(r, r * 0.78, 0.22, 8), { pos: [x, y + 0.11, z], color })
  b.add('solid', cyl(r * 1.04, r * 1.04, 0.035, 8), { pos: [x, y + 0.22, z], color: shade(color, 0.78) })
}

export function gourd(b: GeoBuilder, x: number, y: number, z: number, s: number, color: number) {
  b.add('solid', sph(0.11 * s, 7, 4), { pos: [x, y + 0.12 * s, z], scale: [1, 1.2, 1], color })
  b.add('solid', sph(0.08 * s, 7, 4), { pos: [x, y + 0.26 * s, z], color })
  b.add('solid', cyl(0.012, 0.012, 0.06 * s, 4), { pos: [x, y + 0.33 * s, z], color: 0x6a5a3a })
}

/** 挂在檐下的招幌杆：横挑一根竹竿 */
export function pole(b: GeoBuilder, x: number, y: number, z: number, len: number, color: THREE.ColorRepresentation) {
  b.add('solid', cyl(0.035, 0.045, len, 5), { pos: [x, y, z], rot: [Math.PI / 2, 0, 0], color })
}

/** 修补用的脚手架：竹杆 + 横杆 + 跳板 */
export function scaffold(b: GeoBuilder, x: number, z: number, w: number, h: number, color: number) {
  const n = 3
  for (let i = 0; i < n; i += 1) {
    const px = x - w / 2 + (w * i) / (n - 1)
    b.add('solid', cyl(0.055, 0.06, h, 5), { pos: [px, h / 2, z], color })
    b.add('solid', cyl(0.05, 0.055, h, 5), { pos: [px, h / 2, z + 0.5], color: shade(color, 0.9) })
  }
  for (let j = 0; j < 2; j += 1) {
    const py = 0.75 + j * (h - 1.2)
    b.add('solid', cyl(0.045, 0.045, w, 5), { pos: [x, py, z], rot: [0, 0, Math.PI / 2], color })
    b.add('solid', cyl(0.045, 0.045, w, 5), { pos: [x, py, z + 0.5], rot: [0, 0, Math.PI / 2], color })
    b.add('solid', box(w * 0.9, 0.05, 0.56), { pos: [x, py + 0.06, z + 0.25], color: shade(color, 1.12) })
  }
  b.add('solid', cyl(0.04, 0.04, 1.9, 4), { pos: [x - w * 0.3, 1.0, z + 0.24], rot: [0.5, 0, 0.35], color })
}

/** 靠墙木梯 */
export function ladder(b: GeoBuilder, x: number, y: number, z: number, h: number, lean: number, color: number) {
  for (const sx of [-0.22, 0.22]) {
    b.add('solid', box(0.06, h, 0.06), { pos: [x + sx, y + h / 2, z + Math.sin(lean) * h * 0.5], rot: [lean, 0, 0], color })
  }
  for (let i = 1; i < 5; i += 1) {
    const t = i / 5
    b.add('solid', box(0.46, 0.045, 0.045), { pos: [x, y + h * t, z + Math.sin(lean) * h * t], rot: [lean, 0, 0], color: shade(color, 0.85) })
  }
}

import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import { box, cyl, tube, type V3 } from './shopKit'

// 与山脚青云门同源的朱、青、金。远处的小块鎏金用彩绘色，保留逆光时的轮廓。
const stone = 0xc9c2b1, marble = 0xe4dfc9, slate = 0x757e7e
const red = 0x984936, lacquer = 0x5c302c, ink = 0x202f39
const teal = 0x357a74, gold = 0xe6b75d, bronze = 0xb47836
const signs = [-1, 1]

function block(b: GeoBuilder, pos: V3, size: V3, color: number) {
  b.add('solid', box(...size), { pos, color })
}

function beam(b: GeoBuilder, line: V3[], w: number, h: number, color: number) {
  b.add('solid', tube(line, w, h), { color })
}

/** 四坡共享角脊。内沿可收成一条正脊、攒尖，或留给重檐上的第二层楼身。 */
function roof(b: GeoBuilder, [x, y, z]: V3, [a, rise, d]: V3, lift: number,
  ridge: number, opening = 0, grade = 0, skew = 0) {
  const scale = Math.min(1, d / 6)
  const rows = a > 10 ? 6 : 4
  const pos: number[] = [], uv: number[] = [], indices: number[] = []
  const world = (dx: number, dy: number, dz: number): V3 => [x + dx, y + dy + dx * grade, z + dz + dx * skew]

  // 从正面左角绕檐一周，逐坡展开瓦垄。廊桥的升降与斜交也作用于所有脊饰。
  for (let side = 0; side < 4; side++) {
    const across = side % 2 === 0
    const sign = side < 2 ? 1 : -1
    const n = across && a > 10 ? 18 : 10
    const start = pos.length / 3
    const point = (u: number, t: number): V3 => {
      const dx = (a + (ridge - a) * t) * sign * (across ? u : 1)
      const dz = (d + (opening - d) * t) * sign * (across ? 1 : -u)
      const curl = lift * Math.abs(u) ** 4 * (1 - t) ** 5
      return world(dx, rise * t * (0.23 + 0.77 * t) + curl, dz)
    }
    const edge: V3[] = [], hip: V3[] = []
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= n; i++) {
        const p = point(2 * i / n - 1, j / rows)
        pos.push(...p)
        const dx = p[0] - x, dz = p[2] - z - dx * skew
        uv.push((across ? dx : dz) / 4, (across ? d - Math.abs(dz) : a - Math.abs(dx)) / 4)
        if (j === 0) edge.push(p)
        if (i === n) hip.push(p)
        if (i === n || j === rows) continue
        const k = start + j * (n + 1) + i
        indices.push(k, k + 1, k + n + 1)
        if (j + 1 < rows || (across ? ridge : opening) > 0) indices.push(k + 1, k + n + 2, k + n + 1)
      }
    }
    beam(b, edge.map(([px, py, pz]) => [px, py - 0.24 * scale, pz]), 0.42 * scale, 0.56 * scale, ink)
    beam(b, edge, 0.48 * scale, 0.16 * scale, gold)
    const [hx, hy, hz] = hip[0]
    const sz = across ? sign : -sign
    hip.unshift([hx + sign * scale * 0.8, hy + scale * 1.08, hz + sz * scale * 0.65])
    beam(b, hip, 0.37 * scale, 0.45 * scale, teal)
    if (sz > 0) {
      beam(b, hip.slice(0, 3).map(([px, py, pz]) => [px, py + 0.21 * scale, pz]), 0.42 * scale, 0.2 * scale, gold)
    }
  }
  const tiles = new THREE.BufferGeometry()
  tiles.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  tiles.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  tiles.setIndex(indices)
  tiles.computeVertexNormals()
  b.add('roof', tiles, { color: opening ? 0x537d87 : 0x527387, jitter: 0.02 })
  if (opening || !ridge) return

  const span = (dy: number) => signs.map(s => world(s * ridge, rise + dy * scale, 0))
  beam(b, span(0.18), 0.82 * scale, 0.7 * scale, ink)
  beam(b, span(0.56), 0.86 * scale, 0.19 * scale, gold)
  for (const s of signs) {
    // 正吻从脊两端回卷，特意比坊市屋脊高出一截。
    const tip = (u: number, v: number) => world(s * (ridge + u * scale), rise + v * scale, 0)
    beam(b, [tip(-0.85, 0.3), tip(0.22, 0.55), tip(0.75, 1.44), tip(0.58, 2.2)], 0.76 * scale, 0.78 * scale, teal)
    beam(b, [tip(0.18, 0.58), tip(1.28, 1.08), tip(1.8, 2.1)], 0.52 * scale, 0.36 * scale, gold)
  }
}

/** 石栏只沿临崖面走，桥头与正阶两侧留出口。 */
function parapet(b: GeoBuilder, [x, y, z]: V3, dx: number, dz = 0) {
  const n = Math.ceil(Math.hypot(dx, dz) / 2.6)
  for (let i = 0; i <= n; i++) {
    const px = x + dx * i / n, pz = z + dz * i / n
    block(b, [px, y + 0.64, pz], [0.34, 1.28, 0.34], marble)
    block(b, [px, y + 1.25, pz], [0.48, 0.18, 0.48], stone)
  }
  for (const h of [0.36, 0.96]) {
    beam(b, [[x, y + h, z], [x + dx, y + h, z + dz]], 0.23, 0.22, marble)
  }
}

function terrace(b: GeoBuilder, [x, y, z]: V3, w: number, d: number, depth: number) {
  // 下层埋入山台，石腰内收；最上层为实际桥面落点。
  block(b, [x, y - depth / 2 - 0.36, z], [w - 0.9, depth - 0.72, d - 0.9], slate)
  block(b, [x, y - 0.76, z], [w - 0.45, 0.54, d - 0.45], ink)
  block(b, [x, y - 0.26, z], [w, 0.52, d], stone)
  for (const s of signs) {
    block(b, [x + s * (w / 2 - 0.99), y - depth / 2 - 0.5, z + d / 2 - 0.84], [1.45, depth - 1, 1.45], stone)
  }
}

/** 用比坊市粗的檐柱、斗拱和窗棂；近百米外保持开间节奏，不铺满细格。 */
function gallery(b: GeoBuilder, [x, y, z]: V3, [w, h, d]: V3, bays: number) {
  const front = z + d / 2
  const step = w / bays
  const r = Math.min(0.48, step * 0.115)
  block(b, [x, y + h * 0.5, z], [w - 0.28, h, d - 1.8], 0xefe1c4)
  block(b, [x, y + h * 0.14, z], [w + 0.1, h * 0.28, d - 1.6], lacquer)
  block(b, [x, y + h - 0.54, z], [w + 1.8, 1.2, d + 1.45], lacquer)
  block(b, [x, y + h - 0.93, front + 0.68], [w + 1.9, 0.28, 0.35], gold)
  for (let i = 0; i <= bays; i++) {
    const px = x - w / 2 + i * step
    b.add('solid', cyl(r * 0.9, r, h, 8, true), { pos: [px, y + h * 0.5, front], color: red })
    block(b, [px, y + 0.32, front], [r * 3.1, 0.64, r * 3.1], stone)
    block(b, [px, y + h - 1.13, front + 0.18], [r * 3.3, 0.55, r * 3.8], teal)
    block(b, [px, y + h - 0.64, front + 0.58], [r * 5.2, 0.48, r * 5], red)
    block(b, [px, y + h - 0.29, front + 0.89], [r * 1.9, 0.28, r * 6.5], gold)
    if (i === bays) continue
    const cx = px + step / 2
    const entry = i === (bays - 1) / 2
    const height = h * (entry ? 0.82 : 0.53)
    const cy = y + h * 0.82 - height / 2
    block(b, [cx, cy, front - 0.8], [step * 0.86, height, 0.32], ink)
    for (const s of signs) {
      b.add('window', box(step * 0.29, height - 0.5, 0.15), { pos: [cx + s * step * 0.18, cy, front - 0.63], color: entry ? 0xffc576 : 0xedab66 })
    }
    block(b, [cx, cy + height * 0.17, front - 0.51], [step * 0.75, 0.19, 0.14], lacquer)
  }
  // 山墙和背面檐柱也接到柱础。
  for (const s of signs) {
    const px = x + s * w / 2
    block(b, [px, y + h * 0.5, z - d / 2 + 0.95], [2 * r, h, 2 * r], red)
    block(b, [px, y + h * 0.5, z], [2 * r, h, 2 * r], red)
  }
}

/** 青云门宗徽：金环围青玉，三峰从左右两道如意云头间升起。 */
function crest(b: GeoBuilder, [x, y, z]: V3) {
  b.add('solid', cyl(3.12, 3.12, 0.52, 28), { pos: [x, y, z], rot: [Math.PI / 2, 0, 0], color: ink })
  b.add('window', new THREE.TorusGeometry(2.71, 0.24, 6, 28), { pos: [x, y, z + 0.29], color: 0xffc357 })
  const peak = (u: number, v: number): V3 => [x + u, y + v, z + 0.4]
  b.add('window', tube([peak(-1.76, -0.77), peak(-1.21, 0.47), peak(-0.73, -0.04),
    peak(0, 1.61), peak(0.73, -0.04), peak(1.21, 0.47), peak(1.76, -0.77)], 0.27, 0.49), { color: 0x80ffe5 })
  b.add('window', new THREE.OctahedronGeometry(0.58), { pos: peak(0, -0.76), color: 0xffe58c })
  for (const s of signs) {
    const cloud = (u: number, v: number): V3 => [x + s * u, y + v, z - 0.15]
    beam(b, [cloud(2.7, -0.79), cloud(5, -0.79), cloud(6.5, 0.23), cloud(8.4, 0.23)], 0.56, 0.46, gold)
    beam(b, [cloud(2.8, 0.2), cloud(4.1, 0.2), cloud(4.87, 0.86), cloud(6, 0.86)], 0.5, 0.34, gold)
  }
}

function mainHall(b: GeoBuilder) {
  // 前坪比山体平顶多探出四米。台口在 z=-96，和瀑顶之间留出十二米净空。
  terrace(b, [8, 39, -110], 32, 28, 6)
  block(b, [8, 39.75, -113], [27.6, 1.5, 17], stone)
  block(b, [8, 40.41, -113], [28, 0.38, 17.4], marble)
  for (let i = 0; i < 8; i++) {
    const h = (i + 1) * 0.2
    block(b, [8, 39 + h / 2, -100.75 - i * 0.5], [9.5, h, 0.5], i % 2 ? marble : stone)
  }
  for (const s of signs) {
    const x = 8 + s * 4.8
    beam(b, [[x, 39.22, -100.5], [x, 40.82, -104.5]], 0.62, 0.68, marble)
    parapet(b, [8 + s * 4.9, 40.6, -104.67], s * 8.65)
    parapet(b, [8 + s * 15.5, 39, -96.42], 0, -6.22)
    parapet(b, [8 + s * 15.5, 39, -107.36], 0, -16.2)
  }
  parapet(b, [-7.48, 39, -96.51], 30.96)

  gallery(b, [8, 40.6, -112.5], [25.2, 8.2, 13], 7)
  block(b, [8, 50.48, -112.5], [19.2, 3.86, 10.95], lacquer)
  roof(b, [8, 48.8, -112.5], [17.8, 3.6, 11.4], 2.85, 9.45, 5.45)
  block(b, [8, 52.44, -112.5], [20.4, 0.53, 11.85], teal)
  gallery(b, [8, 52.7, -112.5], [18, 5.2, 10.2], 5)
  roof(b, [8, 57.9, -112.5], [14.4, 6.5, 9], 2.65, 6.6)
  // 仰望时檐底比瓦面更显眼，挑梁从额枋斜撑到弧形檐口。
  for (const s of signs) {
    for (const off of [4, 8, 12]) {
      beam(b, [[8 + s * off, 47.65, -106], [8 + s * off * 1.32, 48.64 + 2.85 * (off * 1.32 / 17.8) ** 4, -101.14]], 0.55, 0.48, red)
    }
    beam(b, [[8 + s * 9, 56.77, -107.4], [8 + s * 12.7, 59.36, -103.58]], 0.58, 0.57, red)
    // 两幅长幡悬在前坪边角，避开正阶和东西两处桥头。
    const x = 8 + s * 13.18
    block(b, [x, 39.65, -98.1], [1.34, 1.3, 1.34], marble)
    block(b, [x, 43.67, -98.1], [0.24, 8.9, 0.24], lacquer)
    block(b, [x, 47.35, -98.1], [2.78, 0.19, 0.25], gold)
    b.add('solid', new THREE.OctahedronGeometry(0.41), { pos: [x, 48.15, -98.1], scale: [1, 1.96, 1], color: gold })
    block(b, [x, 44.38, -97.9], [1.72, 5.92, 0.11], teal)
    for (const h of [41.87, 46.94]) block(b, [x, h, -97.83], [1.73, 0.24, 0.1], gold)
    b.add('solid', box(0.94, 0.94, 0.15), { pos: [x, 44.38, -97.82], rot: [0, 0, Math.PI / 4], color: gold })
  }
  crest(b, [8, 48.18, -100.83])
  b.add('solid', cyl(0.64, 1.29, 1.1), { pos: [8, 65.25, -112.5], color: bronze })
  b.add('window', new THREE.OctahedronGeometry(0.91), { pos: [8, 66.54, -112.5], scale: [1, 1.67, 1], color: 0x96f4d3 })
}

/** 跨谷斜廊：踏步、抱厦、朱栏、栱肋沿同一条桥轴放样，端点正好对接石台。 */
function bridge(b: GeoBuilder, [x, y, z]: V3, [ex, ey, ez]: V3) {
  const dx = ex - x, dy = ey - y, dz = ez - z
  const point = (t: number, h: number, side = 0): V3 => [x + t * dx, y + t * dy + h, z + dz * t + side]
  const steps = Math.ceil(Math.abs(dy) / 0.22)
  const shear = new THREE.Matrix4().makeShear(0, dz / dx, 0, 0, 0, 0)
  for (let i = 0; i < steps; i++) {
    const tread = box(Math.abs(dx) / steps, 0.62, 3.6).applyMatrix4(shear)
    b.add('solid', tread, { pos: point((i + 0.5) / steps, -0.31), color: stone })
  }
  for (const s of signs) {
    const rail = (t: number, h: number) => point(t, h, s * 1.57)
    const arch: V3[] = []
    for (let i = 0; i <= 10; i++) {
      const t = i / 10
      const drop = 0.92 + 3.6 * (2 * t - 1) ** 2
      arch.push(rail(t, -drop))
      if (i % 2 === 0) {
        block(b, rail(t, (4 - drop) / 2), [0.43, 4 + drop, 0.45], red)
        block(b, rail(t, 3.71), [1.04, 0.5, 0.85], teal)
        if (s > 0 && i > 0 && i < 10) {
          b.add('window', cyl(0.28, 0.28, 0.78, 6), { pos: point(t, 3.16, 1.98), color: 0xff9e49 })
        }
      }
    }
    beam(b, arch, 0.79, 0.8, lacquer)
    beam(b, [rail(0, -0.59), rail(1, -0.59)], 0.64, 0.55, red)
    beam(b, [rail(0, 0.94), rail(1, 0.94)], 0.22, 0.21, gold)
    beam(b, [rail(0, 3.97), rail(1, 3.97)], 0.63, 0.54, lacquer)
  }
  roof(b, point(0.5, 4.16), [Math.abs(dx) / 2 + 0.4, 1.28, 2.36], 0.66, 6.55, 0, dy / dx, dz / dx)
}

function sideHalls(b: GeoBuilder) {
  // 西侧藏经阁偏向外侧山肩，正脊从原有宝塔后探出，不再叠一座宝塔。
  terrace(b, [-31, 32.5, -108], 12, 12, 4)
  parapet(b, [-36.55, 32.5, -102.46], 11.1)
  gallery(b, [-32, 32.5, -109.3], [8.55, 6.66, 6.8], 3)
  roof(b, [-32, 39.16, -109.3], [7.7, 4.65, 5.54], 1.72, 3.55)
  bridge(b, [-8, 39, -105], [-25, 32.5, -105])

  // 东侧钟亭留空透山，檐下露出悬钟。台面南侧是斜廊落脚处。
  terrace(b, [47, 30.5, -100], 12, 12, 4)
  parapet(b, [41.52, 30.5, -94.49], 10.96)
  const x = 47.35, z = -101.06
  gallery(b, [x, 30.5, z], [7.4, 4.9, 6.4], 3)
  block(b, [x, 36.16, z], [6.9, 1.65, 5.95], red)
  roof(b, [x, 35.4, z], [6.5, 1.8, 5.97], 1.4, 3.35, 2.74)
  block(b, [x, 37.2, z], [7.62, 0.6, 6.89], lacquer)
  for (const sx of signs) {
    for (const sz of signs) {
      block(b, [x + sx * 3.08, 40.26, z + sz * 2.7], [0.61, 5.65, 0.61], red)
      block(b, [x + sx * 3.08, 42.42, z + sz * 2.7], [1.25, 0.58, 1.27], teal)
    }
  }
  block(b, [x, 42.98, z], [7.78, 0.68, 6.81], lacquer)
  block(b, [x, 42.07, z], [0.38, 1.49, 0.4], ink)
  b.add('solid', cyl(0.85, 1.28, 2.54, 12), { pos: [x, 40.19, z], color: bronze })
  b.add('solid', cyl(1.26, 1.59, 0.45, 12), { pos: [x, 39, z], color: gold })
  roof(b, [x, 43.32, z], [5.55, 4.78, 5.2], 1.66, 0)
  b.add('solid', cyl(0.1, 0.82, 2.77), { pos: [x, 49.07, z], color: gold })
  bridge(b, [24, 39, -105], [41, 30.5, -97])
}

/** 直接挂入坊市根组；这里全为世界米，不再乘山谷缩放。 */
export function buildSectSanctuary(materials: WorldMaterials): THREE.Group {
  const b = new GeoBuilder(materials, 7307)
  mainHall(b)
  sideHalls(b)
  // GeoBuilder 已按材质桶合批，同时保留三块大体量的阴影，给高台根脚和桥下凹谷落层次。
  return b.build('qingyun-sanctuary')
}

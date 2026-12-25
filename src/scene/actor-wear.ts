import * as THREE from 'three'
import { Tailor, type Point, type Ring } from './actor-mesh'

export interface Palette {
  robe: THREE.Color; trim: THREE.Color; shade: THREE.Color; light: THREE.Color
  skin: number; hair: number; boot: number; gold: THREE.Color; jade: THREE.Color
}

const lerp = THREE.MathUtils.lerp

/** 在升序截面环里插值出某个高度的椭圆半径与中心偏移。 */
export function sampleRings(rings: Ring[], y: number) {
  const clamped = Math.max(rings[0][0], Math.min(rings[rings.length - 1][0], y))
  let i = 0
  while (i < rings.length - 2 && clamped > rings[i + 1][0]) i += 1
  const a = rings[i], b = rings[i + 1]
  const u = b[0] === a[0] ? 0 : (clamped - a[0]) / (b[0] - a[0])
  return {
    rx: lerp(a[1], b[1], u), rz: lerp(a[2], b[2], u),
    z: lerp(a[3] ?? 0, b[3] ?? 0, u), x: lerp(a[4] ?? 0, b[4] ?? 0, u),
  }
}

/** 椭圆衣身正面上的点：领缘、盘扣、绣线贴着布面走，不悬空。 */
export function frontPoint(rings: Ring[], x: number, y: number, out = 0.006): Point {
  const r = sampleRings(rings, y)
  const k = Math.max(0, 1 - (x / Math.max(r.rx, 1e-4)) ** 2)
  return [x, y, r.z - (r.rz + out) * Math.sqrt(k)]
}

/** 交领右衽：中衣白领只露一条细边，内襟止于交叠点，外襟自右肩斜压到左腰收进腰带，金线滚边与盘扣。 */
export function crossCollar(t: Tailor, c: Palette, rings: Ring[], opts: { neckY: number; waistY: number; female: boolean }) {
  const { neckY, waistY, female } = opts
  const top = neckY - 0.03
  const span = top - (waistY + 0.02)
  const inner = new THREE.Color(0xe9dfc9)
  const neckX = female ? 0.048 : 0.054
  const edgeX = female ? 0.052 : 0.058
  const crossX = female ? 0.058 : 0.064
  // 中衣白领：沿 V 字走细线，藏在两襟内侧只露一线。
  for (const s of [-1, 1]) {
    const path: Point[] = []
    for (let i = 0; i <= 7; i += 1) {
      const u = i / 7
      path.push(frontPoint(rings, s * neckX * (1 - u * 0.9), top + 0.014 - span * 0.44 * u, 0.004))
    }
    t.cord(inner, path, path.map((_, i) => (i === 0 || i === 7 ? 0.004 : 0.008)), 0.5, 6)
  }
  const under: Point[] = [], over: Point[] = []
  // 右衽：内襟自左颈（观者左）斜到胸口交叠点；外襟自右颈（观者右）压过它收到左腰。
  for (let i = 0; i <= 5; i += 1) {
    const u = i / 5
    under.push(frontPoint(rings, lerp(-edgeX, edgeX * 0.16, u), top + 0.008 - span * 0.46 * u, 0.006))
  }
  for (let i = 0; i <= 11; i += 1) {
    const u = i / 11
    const y = top + 0.008 - span * 0.98 * u
    over.push(frontPoint(rings, lerp(edgeX, -crossX, u), y + 0.002, 0.010))
  }
  t.cord(c.trim, under, under.map((_, i) => (i === 0 || i === 5 ? 0.004 : 0.012)), 0.52, 6)
  t.cord(c.trim, over, over.map((_, i) => (i === 0 || i === 11 ? 0.004 : 0.0135)), 0.5, 6)
  for (const side of [-1, 1]) {
    const edge = over.map(([x, y]) => frontPoint(rings, x + side * 0.008, y, 0.011))
    t.cord(c.gold, edge, edge.map((_, i) => (i === 0 || i === 11 ? 0.0012 : 0.0026)), 0.55, 4)
  }
  for (const u of [0.42, 0.62, 0.82]) {
    const p = frontPoint(rings, lerp(edgeX, -crossX, u), top + 0.01 - span * 0.98 * u, 0.016)
    t.bead(c.gold, p, 0.006, 0.006, 0.0042, 8)
    t.cord(c.gold, [[p[0] - 0.011, p[1], p[2] + 0.003], [p[0], p[1] + 0.001, p[2] - 0.001], [p[0] + 0.011, p[1], p[2] + 0.003]], 0.002, 0.75, 4)
  }
  // 胸前回云绣：只取一小圈，留白给布料本身。
  const cx = female ? 0.078 : 0.088, cy = top - span * 0.34
  const curl: Point[] = []
  for (let i = 0; i <= 12; i += 1) {
    const a = i * 0.55, r = 0.013 * (1 - i * 0.058)
    curl.push(frontPoint(rings, cx + r * Math.cos(a), cy + r * Math.sin(a) * (female ? 0.92 : 0.85), 0.005))
  }
  t.cord(c.gold, curl, 0.002, 0.8, 4)
  t.bead(c.jade, frontPoint(rings, cx, cy, 0.006), 0.0045, 0.0045, 0.003, 6)
}

/** 腰带与腰结。 */
export function sashBand(t: Tailor, c: Palette, rings: Ring[], y: number, h: number) {
  const r = sampleRings(rings, y)
  t.loft(c.trim, [[y - h / 2, r.rx + 0.011, r.rz + 0.011, r.z], [y + h / 2, r.rx + 0.010, r.rz + 0.010, r.z]], 24)
  t.loft(c.shade, [[y - h / 2 - 0.008, r.rx + 0.005, r.rz + 0.005, r.z], [y - h / 2, r.rx + 0.011, r.rz + 0.011, r.z]], 24)
  t.loft(c.shade, [[y + h / 2, r.rx + 0.010, r.rz + 0.010, r.z], [y + h / 2 + 0.006, r.rx + 0.004, r.rz + 0.004, r.z]], 24)
  const kx = 0.05
  const kz = r.z - (r.rz + 0.018) * Math.sqrt(Math.max(0, 1 - (kx / (r.rx + 0.013)) ** 2))
  t.bead(c.trim, [kx, y + 0.002, kz], 0.022, 0.018, 0.014, 10)
  t.bead(c.gold, [kx - 0.006, y + 0.004, kz - 0.011], 0.007, 0.007, 0.005, 8)
}

/** 茶席/灵泉的蒲团坐：褶裥堆叠的盘坐袍摆，双膝隆起，鞋尖从衣褶里露出。 */
export function seatedMound(t: Tailor, c: Palette, base: number) {
  const rings: Ring[] = [
    [base + 0.004, 0.286, 0.232, -0.03], [base + 0.018, 0.302, 0.246, -0.03],
    [base + 0.052, 0.300, 0.243, -0.03], [base + 0.096, 0.284, 0.226, -0.028],
    [base + 0.136, 0.250, 0.196, -0.024], [base + 0.17, 0.204, 0.157, -0.014],
    [base + 0.192, 0.158, 0.118, -0.008], [base + 0.205, 0.128, 0.098, -0.004],
    [base + 0.214, 0.1, 0.082, 0],
  ]
  t.loft(c.robe, rings, 26, 0.024)
  t.loft(c.trim, [[base + 0.012, 0.305, 0.249, -0.03], [base + 0.034, 0.304, 0.248, -0.03]], 26)
  t.loft(c.shade, [[base + 0.036, 0.304, 0.248, -0.03], [base + 0.042, 0.304, 0.248, -0.03]], 26)
  for (const sign of [-1, 1]) {
    const path: Point[] = []
    for (let i = 0; i <= 13; i += 1) {
      const u = i / 13, y = base + 0.19 - 0.157 * u
      const a = sign * (-0.48 + 1.03 * u), r = sampleRings(rings, y)
      path.push([(r.rx + 0.004) * Math.sin(a), y, r.z - (r.rz + 0.004) * Math.cos(a)])
    }
    t.cord(sign === 1 ? c.gold : c.trim, path, path.map((_, i) => (i === 0 || i === 13 ? 0.0015 : sign === 1 ? 0.0032 : 0.0045)), 0.58, 5)
  }
  for (let k = 0; k < 3; k += 1) {
    const y = base + 0.157 - k * 0.03, a = 0.085 + k * 0.04, r = sampleRings(rings, y)
    t.bead(c.gold, [(r.rx + 0.005) * Math.sin(a), y, r.z - (r.rz + 0.005) * Math.cos(a)], 0.005, 0.005, 0.003, 7)
  }
  // 双膝在袍下鼓起，盘坐的轮廓才不是一团布。
  for (const s of [-1, 1]) {
    t.bead(c.robe, [s * 0.152, base + 0.085, -0.168], 0.105, 0.072, 0.112, 14)
    t.bead(c.light, [s * 0.146, base + 0.128, -0.164], 0.07, 0.034, 0.078, 12)
    t.bead(c.boot, [s * 0.046, base + 0.021, -0.243 + s * 0.007], 0.046, 0.025, 0.041, 10)
    t.bead(c.trim, [s * 0.046, base + 0.03, -0.252 + s * 0.007], 0.033, 0.012, 0.022, 8)
  }
}

/** 站姿长袍下摆：两片随大腿摆动的分腿袍片，滚边、金线、褶裥齐全。 */
export function robePanel(t: Tailor, s: number, topY: number, hemY: number, c: Palette) {
  const x = s * 0.086
  const span = topY - hemY
  const rings: Ring[] = [
    [hemY, 0.148, 0.164, -0.004, x], [hemY + span * 0.07, 0.146, 0.162, -0.004, x],
    [hemY + span * 0.31, 0.138, 0.154, 0, x], [hemY + span * 0.55, 0.128, 0.145, 0.003, x],
    [hemY + span * 0.77, 0.112, 0.134, 0.002, x], [hemY + span * 0.92, 0.084, 0.122, 0, x],
    [topY, 0.064, 0.112, 0, x],
  ]
  t.loft(c.robe, rings, 20, 0.015)
  t.loft(c.trim, [[hemY - 0.003, 0.151, 0.167, -0.004, x], [hemY + 0.026, 0.150, 0.166, -0.004, x]], 20)
  t.loft(c.shade, [[hemY + 0.027, 0.149, 0.165, -0.004, x], [hemY + 0.034, 0.149, 0.165, -0.004, x]], 20)
  const line = (angle: number): Point[] => rings.map(([y, rx, rz, z = 0]) => [Math.sin(angle) * rx * 1.012 + x, y, z - Math.cos(angle) * rz * 1.012])
  t.cord(c.gold, line(0.02), 0.0028, 0.55, 4)
  t.cord(c.trim, line(-0.66), 0.0045, 0.5, 4)
  t.cord(c.shade, line(Math.PI * 0.93), 0.0038, 0.6, 4)
}

/** 后拖尾布片：自腰后垂到脚踝，行走时略向后摆。 */
export function backDrape(t: Tailor, topY: number, bottomY: number, c: Palette) {
  const rows: Point[][] = [], count = 11
  for (let i = 0; i <= 9; i += 1) {
    const u = i / 9, y = topY + (bottomY - topY) * u
    const rx = 0.146 + 0.082 * Math.pow(u, 0.8), rz = 0.14 + 0.046 * u, z0 = 0.03 + 0.02 * u
    const half = 0.92 + 0.26 * u
    const row: Point[] = []
    for (let j = 0; j < count; j += 1) {
      const a = (j / (count - 1) * 2 - 1) * half
      const fold = Math.cos(j * 2.5 + i * 0.1) * 0.005 * Math.sin(u * Math.PI)
      row.push([(rx + fold) * Math.sin(a), y, z0 + (rz + fold) * Math.cos(a)])
    }
    rows.push(row)
  }
  t.sheet(c.robe, rows)
  t.cord(c.trim, rows[rows.length - 1], 0.006, 0.7, 5)
  for (const j of [2, 5, 8]) {
    t.cord(c.shade, rows.map(row => [row[j][0], row[j][1], row[j][2] + 0.003]), 0.0033, 0.6, 4)
  }
}

/** 坐姿宽袖垂摆：自前臂下缘垂成一只兜状的袖袋，两头收拢、中段最沉，搭在大腿外侧。 */
export function sleeveCurtain(t: Tailor, c: Palette, elbow: Point, wrist: Point, s: number, bottomY: number) {
  const cols = 8, rowsN = 6
  const rows: Point[][] = []
  for (let i = 0; i < rowsN; i += 1) {
    const v = i / (rowsN - 1)
    const row: Point[] = []
    for (let j = 0; j < cols; j += 1) {
      const u = j / (cols - 1)
      const t0 = 0.06 + 0.94 * u
      const cx = lerp(elbow[0], wrist[0], t0) + s * (0.024 + 0.024 * v)
      const cy = lerp(elbow[1], wrist[1], t0) - 0.042
      const cz = lerp(elbow[2], wrist[2], t0) + 0.006
      const weight = Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.86 + 0.09)), 0.55)
      const fold = Math.sin(j * 1.9 + 0.5) * 0.009 * Math.sin(v * Math.PI)
      row.push([cx + s * fold, cy + (bottomY - cy) * weight * v, cz + 0.012 * v + fold * 0.5])
    }
    rows.push(row)
  }
  t.sheet(c.robe, rows)
  t.cord(c.shade, rows[rowsN - 1], 0.0042, 0.8, 5)
  for (const j of [2, 4, 6]) t.cord(c.shade, rows.map(row => [row[j][0] - s * 0.002, row[j][1], row[j][2] - 0.002]), 0.0024, 0.7, 4)
}

/** 坐姿膝前垂摆：从腰前铺过大腿、翻过膝顶再垂到膝下，盖住座面与膝头。 */
export function seatedSkirt(t: Tailor, c: Palette, o: { lapY: number; kneeZ: number; hemY: number; width: number }) {
  const cols = 15
  const midY = (o.lapY + o.hemY) * 0.5
  const spec: [number, number, number, number][] = [
    [o.lapY + 0.02, -0.095, o.width * 0.74, 0.86],
    [o.lapY + 0.014, lerp(-0.095, o.kneeZ + 0.03, 0.35), o.width * 0.92, 0.82],
    [o.lapY + 0.004, lerp(-0.095, o.kneeZ + 0.03, 0.72), o.width, 0.78],
    [o.lapY - 0.004, o.kneeZ + 0.03, o.width, 0.7],
    [o.lapY - 0.032, o.kneeZ - 0.088, o.width * 0.985, 0.68],
    [midY, o.kneeZ - 0.098, o.width * 0.985, 0.68],
    [o.hemY, o.kneeZ - 0.09, o.width * 1.05, 0.7],
  ]
  const rows: Point[][] = []
  for (const [i, [y, z, hw, wrap]] of spec.entries()) {
    const row: Point[] = []
    for (let j = 0; j < cols; j += 1) {
      const u = (j / (cols - 1)) * 2 - 1
      const pleat = Math.sin(j * 2.3 + i * 0.5) * 0.008 * Math.min(1, i / 3)
      const curve = (1 - wrap) * hw * u * u
      const lift = i >= 4 ? Math.cos(u * Math.PI * 0.5) * 0.004 : 0
      row.push([hw * u, y + lift, z + curve + pleat])
    }
    rows.push(row)
  }
  t.sheet(c.robe, rows)
  t.cord(c.trim, rows[rows.length - 1], 0.007, 0.85, 5)
  t.cord(c.gold, rows[rows.length - 1].map(([x, y, z]) => [x, y + 0.017, z - 0.004]), 0.0026, 0.8, 4)
  for (const s of [-1, 1]) {
    const col = Math.round((cols - 1) / 2) + s * 2
    t.cord(c.trim, rows.slice(2).map((row) => [row[col][0], row[col][1], row[col][2] - 0.004]), 0.005, 0.6, 4)
  }
}

/** 坐姿侧摆：贴着坐面边缘翻下去，不穿过椅面。 */
export function sideSkirt(t: Tailor, c: Palette, s: number, hemY: number) {
  const cols = 8
  const spec: [number, number, number][] = [
    [0.012, 0.192, 0.112], [-0.012, 0.224, 0.12], [-0.036, 0.241, 0.126],
    [-0.08, 0.248, 0.13], [-0.16, 0.253, 0.134], [hemY, 0.258, 0.138],
  ]
  const rows: Point[][] = []
  for (const [i, [y, x, hz]] of spec.entries()) {
    const row: Point[] = []
    for (let j = 0; j < cols; j += 1) {
      const u = (j / (cols - 1)) * 2 - 1
      const fold = Math.sin(j * 2.1 + i * 0.6) * 0.008 * Math.min(1, i / 2)
      row.push([s * (x + fold), y, -0.008 + hz * u + fold * 0.4])
    }
    rows.push(row)
  }
  t.sheet(c.robe, rows)
  t.cord(c.trim, rows[rows.length - 1], 0.0065, 0.85, 5)
}

export function beltCharm(t: Tailor, c: Palette, start: Point, end: Point, horizontal: boolean) {
  const [x, y, z] = start, [ex, ey, ez] = end
  t.cord(c.gold, [[x, y, z], [(x + ex) / 2, y + (ey - y) * 0.35, z + (ez - z) * 0.3], [ex, ey + 0.038, ez]], 0.003, 0.75, 5)
  t.bead(c.gold, [ex, ey + 0.032, ez], 0.008, 0.008, 0.006, 8)
  t.bead(c.jade, [ex, ey + 0.01, ez], 0.017, horizontal ? 0.023 : 0.02, 0.007, 12)
  t.bead(c.jade.clone().multiplyScalar(0.5), [ex, ey + 0.01, ez - 0.003], 0.011, horizontal ? 0.016 : 0.013, 0.005, 10)
  for (const s of [-1, 1]) {
    t.cord(s === 1 ? c.trim : c.gold, [[ex + s * 0.005, ey - 0.011, ez], [ex + s * 0.012, ey - 0.042, ez - 0.005], [ex + s * 0.018, ey - 0.085, ez - 0.006]], [0.0038, 0.0032, 0.0012], 0.8, 5)
  }
}

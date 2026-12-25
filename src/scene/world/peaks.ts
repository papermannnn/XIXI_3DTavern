import * as THREE from 'three'
import { clamp, fbm2, lerp, ridged2, Rng, smoothstep } from './noise'
import type { WorldMaterials } from './materials'
import { WATER_Y } from './district'
import { pineAtlas } from './mountainPines'
import { jadeWash } from './jadeGrove'

/**
 * 山谷地形：高度场解析函数 + 网格 + 远山 + 瀑布 + 雾带 + 松林。
 * 镇子/河道由主线程负责，本文件只碰 x/z 范围之外的谷壁，保证互不干扰。
 */
export interface ValleyAnchor {
  name: string
  x: number
  y: number
  z: number
  note: string
}

// 统一按山谷局部坐标生成水帘、飞沫和水面白沫。
const Y = 0.78
export const FALLS = {
  x: 0,
  zBase: -65.75,
  zTop: -67.55,
  baseY: WATER_Y / Y,
  topY: 24.8,
  width: 7.6,
}

/** 宝塔台地：顶面 y=11.6，平台净尺寸见 flatX/flatZ（外圈 1.3m 是自然收边）。 */
export const PAGODA_PAD = { x: -17, z: -63, y: 11.6, halfX: 6.0, halfZ: 7.0, flatX: 4.8, flatZ: 5.8 }
/** 山腰仙阁台：西侧绝壁上的天然石台。 */
export const SHRINE_LEDGE = { x: -40, z: -86, y: 21.5, radius: 4.4 }

const TOWN = { halfX: 50, z0: -55, z1: 55 }

function outside(x: number, z: number) {
  const dx = Math.max(0, Math.abs(x) - TOWN.halfX)
  const dz = Math.max(0, TOWN.z0 - z, z - TOWN.z1)
  return Math.hypot(dx, dz)
}

// 地标及网格用谷地局部坐标。宗门建筑与山阶在父级世界中，换算不能漏掉纵向压缩。
const XZ = 1.24
const COURTS = [
  { x: 8, z: -112, y: 37.5, halfX: 16, halfZ: 12, apron: 5 },
  { x: -31, z: -108, y: 31, halfX: 6, halfZ: 6, apron: 0 },
  { x: 47, z: -100, y: 29, halfX: 6, halfZ: 6, apron: 0 },
]

// 石脊以峰冠为原点：[x, z, 海拔, 横向展宽, 纵深, 向山脚的偏移]。
// 同一座山用一条宽背、侧峰和短岩指交错咬合，桥上看向北方时主殿两侧留出峡口。
const CRAGS = [
  // 西壁：斜伸入谷的松岗，后接一高一低两重石笋。
  [-82, -70, 32, 61, 47, 18], [-51, -79, 39, 30, 40, 13], [-43, -73, 27, 18, 28, 6],
  [-64, -96, 72, 37, 44, 15], [-59, -91, 60, 20, 28, 10], [-71, -90, 52, 24, 30, -6],
  [-55, -147, 77, 50, 69, -24], [-43, -132, 114, 32, 48, -14], [-48, -126, 94, 24, 33, -12],
  [-36, -137, 82, 21, 36, 9], [-32, -129, 62, 20, 33, -6], [-58, -141, 88, 27, 35, -13],
  [-98, -148, 86, 54, 62, -22], [-85, -162, 111, 39, 61, -14], [-77, -170, 106, 32, 47, 13],
  // 殿后的鞍部；远处石屏只在两翼露头。
  [-26, -153, 41, 52, 51, -19], [-23, -195, 81, 41, 54, -12], [-11, -187, 53, 32, 42, -7],
  [14, -169, 38, 62, 53, 21], [30, -200, 67, 48, 49, 8],
  // 东壁：迎光面长，背光面短；近岸留出观瀑位置和廊桥下的透空。
  [23, -115, 40, 39, 29, 12], [41, -137, 60, 40, 59, -18], [51, -124, 77, 29, 41, 11],
  [58, -119, 65, 25, 30, 8], [43, -141, 71, 18, 31, -8], [65, -161, 113, 47, 53, -17],
  [72, -155, 95, 31, 48, 13], [100, -145, 74, 62, 54, -21], [106, -139, 85, 37, 42, 14],
  [28, -72, 19, 21, 22, -6], [54, -80, 36, 35, 26, -14], [66, -92, 53, 32, 41, 12],
  [61, -88, 48, 20, 27, -8], [82, -83, 31, 55, 39, 17],
  // 转身向两岸、南门：近侧峡隙、远侧长岭。
  [-111, -87, 68, 48, 53, 20], [-99, -36, 44, 47, 76, 21], [-94, -42, 73, 33, 38, 12],
  [-89, -33, 61, 21, 33, 11], [-113, -12, 54, 41, 42, -12], [-80, 8, 27, 32, 47, -15],
  [-138, 27, 99, 44, 58, 18], [-124, 21, 72, 42, 33, 15], [-109, 67, 51, 52, 73, -16],
  [-101, 77, 81, 42, 38, -9], [-92, 81, 69, 34, 31, 11], [-67, 114, 57, 57, 42, 23],
  [-61, 121, 71, 36, 39, 13], [-47, 132, 40, 51, 45, -18], [-21, 174, 63, 44, 52, -19],
  [-33, 182, 88, 49, 47, -14], [8, 115, 22, 53, 45, 13], [22, 173, 66, 48, 48, 20],
  [54, 129, 84, 38, 56, 16], [65, 123, 69, 28, 39, 12], [88, 119, 49, 74, 55, -18],
  [103, 68, 61, 46, 62, -23], [94, 62, 77, 32, 38, 9], [89, 55, 60, 21, 29, 7],
  [84, 26, 32, 41, 65, 14], [149, 9, 97, 58, 71, -18], [132, 17, 77, 42, 36, -14],
  [129, -62, 101, 51, 65, 23], [121, -54, 81, 29, 37, -12], [93, -38, 49, 35, 44, -12],
].map(([x, z, h, w, d, lean]) => ({ x, z, h, w, d, lean }))

function ridgeHeight(x: number, z: number) {
  // 大折线决定山势，小尺度断层同时切过相邻的峰，脊顶留出短平台让孤松扎根。
  const fold = fbm2(x * 0.045 + z * 0.022, z * 0.035 - 6.3, 3) - 0.5
  const fault = fbm2(x * 0.127 - z * 0.028, z * 0.072 + 4.5, 3) - 0.5
  const px = x + 11 * fold + 5.4 * fault
  const pz = z + 8 * (fbm2(z * 0.048, x * 0.063, 3) - 0.5) - 3 * fault
  const rib = ridged2(x * 0.17 + z * 0.032, z * 0.069 - 4.7, 3)
  let height = 0
  for (const peak of CRAGS) {
    if (Math.abs(pz - peak.z) >= peak.d || Math.abs(px - peak.x) >= peak.w + Math.abs(peak.lean)) continue
    const v = (pz - peak.z) / peak.d
    const u = (px - peak.x - peak.lean * v) / peak.w
    // 折面截形，背坡短促，前坡向外探出；软化峰脚接缝但保留两山之间的切口。
    const a = Math.abs(u + 0.19 * v), b = Math.abs(v - 0.19 * u)
    const r = (Math.max(a, b) + 0.32 * Math.min(a, b)) * (1 - 0.24 * v + 0.23 * fault)
    if (r >= 1) continue
    const cliff = 0.37 + 0.081 * Math.sin(peak.x) + 0.085 * fold
    // 冠缘不对称的断阶与基座之间留出台肩，北侧半山的松林沿这些窄平台展开。
    const crown = 0.124 + 0.044 * Math.cos(peak.z) + 0.042 * Math.sin(peak.x + v * 9) + fault * 0.072
    const shape = 1 - 0.086 * smoothstep(0, crown, r)
      - 0.29 * smoothstep(crown, crown + 0.123, r)
      - 0.36 * smoothstep(cliff - 0.086, cliff + 0.084, r)
      - 0.264 * smoothstep(cliff + 0.038, 1, r)
    // 斜伸的岩脚在采样边界前收回，避免长坡被矩形裁成台阶。
    const h = shape * peak.h * (1 - smoothstep(0.78, 1, Math.max(Math.abs(u), Math.abs(v))))
    const joint = Math.max(0, 1 - Math.abs(height - h) / 5)
    height = Math.max(height, h) + 1.25 * joint * joint * smoothstep(0, 8, h)
  }
  const scree = 3 + 7 * smoothstep(0, 26, outside(x, z)) + 8 * fold + 5 * fault
  return Math.max(scree, height * (0.952 + 0.105 * rib + 0.132 * fault))
}

// 建筑台基之下是同一个连续高度场。正面先托住须弥座，再退成窄岩棚和斜坡。
function sanctuaryHeight(x: number, z: number, ground: number) {
  if (z > -82 || z < -138 || x < -51 || x > 67) return ground
  const cut = (fbm2(x * 0.22 + 3.1, z * 0.115, 3) - 0.5) * 3.7
  for (const pad of COURTS) {
    const dx = Math.max(0, Math.abs(x - pad.x) - pad.halfX)
    const front = z - pad.z - pad.halfZ
    const dz = Math.max(0, front - pad.apron, pad.z - pad.halfZ - z)
    const d = Math.hypot(dx, dz)
    if (d >= 13) continue
    const top = pad.y - (pad.apron ? 2.45 * smoothstep(0, pad.apron, front) : 0)
    const edge = d + cut * smoothstep(0, 3.5, d)
    const descent = 0.64 * smoothstep(0.15, 4.6, edge) + 0.36 * smoothstep(4.9, 11, edge)
    ground = lerp(top / Y, ground, descent)
  }
  return ground
}

function hangingValley(x: number, z: number, ground: number) {
  if (Math.abs(x) >= 32 || z <= -94 || z >= -55) return ground
  // 水帘后保留一条完整的石壁；两边错落的岩肋沿溪谷展开，向后托住主殿。
  const ax = Math.abs(x)
  const flute = fbm2(x * 0.34, z * 0.082, 3) - 0.5
  const banks = smoothstep(4.3, 8.2, ax)
  const toe = 66.1 - banks * (3.4 + 4.7 * flute + 1.6 * Math.cos(x * 0.56))
  const front = clamp((-z - toe) / (1.67 + banks * 2.1), 0, 1)
  const width = 1 - smoothstep(12, 26, Math.abs(x - 3) + 3 * flute)
  const shelf = 25.3 + banks * (1.6 + 8 * flute + 2.7 * Math.sin(x * 0.57))
  const lip = lerp(-2.45, shelf, front)
  const base = lerp(lip, Math.max(ground, lip * width), banks)
  // 崖冠由断开的窄台和斜岩片构成。岩脚埋在滩岸，瀑口和塔座分别由水槽和台基裁切。
  const spur = (cx: number, cz: number, w: number, d: number, h: number, lean: number) => {
    const v = (z - cz + flute * 1.35) / d
    const u = (x - cx + flute * 1.6 - lean * v) / w
    const a = Math.abs(u), b = Math.abs(v)
    const r = Math.max(a, b) + 0.22 * Math.min(a, b)
    return h * (1 - 0.16 * smoothstep(0, 0.47, r) - 0.84 * smoothstep(0.36, 1, r))
  }
  const flank = Math.max(
    spur(-7.1, -69.5, 3.5, 10, 34, -1.6), spur(-5.9, -65.7, 1.65, 5.4, 24.5, -0.6),
    spur(7.4, -72.7, 3.1, 8.3, 39, 1.4), spur(11.8, -69.2, 3.4, 9.5, 32, 1),
    spur(18.7, -68, 4.6, 8, 21, 1.3), spur(9.2, -63.9, 3.1, 7, 17, -0.5),
  )
  const cliffs = lerp(base, Math.max(base, flank), smoothstep(4.8, 6.5, ax))
  return lerp(ground, cliffs, smoothstep(-94, -78, z))
}

/** 谷地局部高度；镇内下沉 6cm，河槽另下切，只有登塔道进入铺装边界。 */
export function valleyHeight(x: number, z: number): number {
  const d = outside(x, z)
  const floor = -0.06 - 2.45 * (1 - smoothstep(6, 9.6, Math.abs(x)))
  const sx = Math.abs(x - PAGODA_PAD.x)
  const edge = PAGODA_PAD.z + PAGODA_PAD.halfZ
  if (d === 0 && (sx > 9.5 || z >= -45.5)) return floor

  let h = d === 0 ? floor : ridgeHeight(x, z)
  h = hangingValley(x, z, h)
  h = sanctuaryHeight(x * XZ, z * XZ, h)
  // 主台南崖的山泉槽只切在石座下方，坐标和瀑口、水帘宽度相接。
  if (z <= -67.95 && z > -76) {
    const channel = smoothstep(-76, -71.75, z) * (1 - smoothstep(4.3, 6.2, Math.abs(x)))
    h = lerp(h, 25.26, channel)
  }
  const ledge = Math.hypot(x - SHRINE_LEDGE.x, z - SHRINE_LEDGE.z)
  h = lerp(SHRINE_LEDGE.y, h, smoothstep(SHRINE_LEDGE.radius - 1.3, 7, ledge))
  h = lerp(floor, h, smoothstep(0, 6.5, d))

  // 塔台四边、门前石灯及登山道保留原落点；台阶两边收成土坡而不是直切盒子。
  if (sx < 9.5 && z > -74 && z < -45.5) {
    const dx = Math.max(0, sx - PAGODA_PAD.halfX)
    const dz = Math.max(0, PAGODA_PAD.z - PAGODA_PAD.halfZ - z)
    const shoulder = 1 - smoothstep(0, 3.4, Math.hypot(dx, dz))
    const ramp = 1 - smoothstep(edge, edge + 10.5, z)
    h = lerp(h, lerp(floor, PAGODA_PAD.y, ramp), shoulder)
  }
  return h
}

const C_GRASS = new THREE.Color(0x547958)
const C_GRASS_LIT = new THREE.Color(0xa6ad67)
const C_GRASS_DEEP = new THREE.Color(0x143e3b)
const C_ROCK = new THREE.Color(0x759385)
const C_ROCK_DARK = new THREE.Color(0x132e36)
const C_ROCK_WARM = new THREE.Color(0xbbae92)
const C_WET = new THREE.Color(0x21474a)
const C_HIGH = new THREE.Color(0x235160)

const tmpA = new THREE.Color()
const tmpB = new THREE.Color()

function colorAt(x: number, z: number, y: number, slope: number, ao: number, wet: number, out: THREE.Color) {
  const wash = fbm2(x * 0.046 + 11.2, z * 0.046 - 4.7, 3)
  const vein = fbm2(x * 0.21 + z * 0.052, z * 0.125 - y * 0.018, 2)
  const rock = smoothstep(0.66, 2.35, slope + 0.8 * (vein - 0.4))
  tmpA.copy(C_GRASS_DEEP).lerp(C_GRASS, smoothstep(0.18, 0.77, wash))
  tmpA.lerp(C_GRASS_LIT, smoothstep(0.52, 0.88, vein) * 0.64)
  tmpB.copy(C_ROCK_DARK).lerp(C_ROCK, smoothstep(0.14, 0.85, 0.64 * vein + 0.36 * wash))
  tmpB.lerp(C_ROCK_WARM, smoothstep(0.45, 0.81, wash) * 0.6)
  out.copy(tmpA).lerp(tmpB, rock).lerp(C_HIGH, smoothstep(36, 99, y) * 0.35)
  out.lerp(C_WET, wet * 0.73).multiplyScalar(ao * (0.88 + 0.21 * vein))
}

export function wetness(x: number, z: number) {
  const falls = Math.exp(-((x / 6.5) ** 2) - (((z + 67.0) / 6.0) ** 2))
  const chan = (1 - smoothstep(4.0, 11.0, Math.abs(x))) * (1 - smoothstep(-66, -60, z)) * (1 - smoothstep(70, 90, z))
  return clamp(falls * 0.9 + chan * 0.5, 0, 1)
}

/* ---------------- 地形网格 ---------------- */
// 在瀑口、塔台、台基边缘插入精确采样线；远离镇子后加大间距。
function axis(bands: number[][], fixed: number[]) {
  const values = [...fixed]
  for (const [from, to, step] of bands) {
    for (let n = from; n <= to; n += step) {
      if (!fixed.some(v => Math.abs(v - n) < 0.45)) values.push(n)
    }
  }
  return [...new Set(values)].sort((a, b) => a - b)
}

function lowerCell(axis: number[], pos: number) {
  let lo = 0
  let hi = axis.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (axis[mid] > pos) hi = mid
    else lo = mid
  }
  return lo
}

function reserved(x: number, z: number) {
  if (outside(x, z) < 3.8) return true
  if (Math.abs(x - PAGODA_PAD.x) < 8.5 && z > -73.5) return true
  if (Math.hypot(x - SHRINE_LEDGE.x, z - SHRINE_LEDGE.z) < SHRINE_LEDGE.radius + 1.8) return true
  if (Math.abs(x) < 8.2 && z > -82 && z < -55) return true
  const wx = x * XZ
  const wz = z * XZ
  if (wx >= -11 && wx <= 27 && wz >= -128 && wz <= -93) return true
  if (COURTS.some(p => Math.abs(wx - p.x) <= p.halfX + 3 && Math.abs(wz - p.z) <= p.halfZ + 3)) return true
  if (wx >= -26 && wx <= -8 && Math.abs(wz + 105) < 5) return true
  return wx >= 24 && wx <= 42 && Math.abs(wz + 105 - (wx - 24) * 8 / 17) < 5.5
}

export function buildTerrainMesh(material: THREE.Material) {
  const xs = axis([[-260, -124, 8], [-121, -71, 2.5], [-69, -11, 1], [-10, 15, 0.5], [16, 69, 1], [71, 121, 2.5], [124, 260, 8]],
    [-23, -17, -11, -4.3, 4.3, ...COURTS.flatMap(p => [(p.x - p.halfX) / XZ, (p.x + p.halfX) / XZ])])
  const zs = axis([[-272, -198, 6], [-196, -146, 2.5], [-144, -46, 1], [-43, 85, 4], [88, 264, 5]],
    [-71.75, -70, -67.95, -67.77, -67.15, -66.35, -66.1, -56, -55, -45.5, -95 / XZ,
      ...COURTS.flatMap(p => [(p.z - p.halfZ) / XZ, (p.z + p.halfZ) / XZ])])
  const nx = xs.length
  const nz = zs.length
  const heights = new Float32Array(nx * nz)
  for (let iz = 0; iz < nz; iz += 1) {
    for (let ix = 0; ix < nx; ix += 1) heights[iz * nx + ix] = valleyHeight(xs[ix], zs[iz])
  }
  const positions = new Float32Array(nx * nz * 3)
  const normals = new Float32Array(nx * nz * 3)
  const colors = new Float32Array(nx * nz * 3)
  const rockAttr = new Float32Array(nx * nz)
  const c = new THREE.Color()
  for (let iz = 0; iz < nz; iz += 1) {
    for (let ix = 0; ix < nx; ix += 1) {
      const i = iz * nx + ix
      const x = xs[ix]
      const z = zs[iz]
      const y = heights[i]
      const iL = ix > 0 ? i - 1 : i
      const iR = ix < nx - 1 ? i + 1 : i
      const iU = iz > 0 ? i - nx : i
      const iD = iz < nz - 1 ? i + nx : i
      const dx = xs[ixR(ix, nx)] - xs[ixL(ix, nx)]
      const dz = zs[izD(iz, nz)] - zs[izU(iz, nz)]
      const hx = (heights[iR] - heights[iL]) / Math.max(0.001, dx)
      const hz = (heights[iD] - heights[iU]) / Math.max(0.001, dz)
      const inv = 1 / Math.sqrt(hx * hx + hz * hz + 1)
      normals[i * 3] = -hx * inv
      normals[i * 3 + 1] = inv
      normals[i * 3 + 2] = -hz * inv
      const slope = Math.hypot(hx, hz)
      const iA = iz > 1 ? i - nx * 2 : i
      const iB = iz < nz - 2 ? i + nx * 2 : i
      const iC = ix > 1 ? i - 2 : i
      const iD2 = ix < nx - 2 ? i + 2 : i
      const avg = (heights[iA] + heights[iB] + heights[iC] + heights[iD2]) * 0.25
      const ao = clamp(0.54 + 0.62 * smoothstep(-2.5, 3.1, y - avg), 0.54, 1.16)
      colorAt(x, z, y, slope, ao, wetness(x, z), c)
      positions[i * 3] = x
      positions[i * 3 + 1] = y
      positions[i * 3 + 2] = z
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
      rockAttr[i] = clamp(smoothstep(0.85, 1.9, slope) + smoothstep(50, 90, y) * 0.4, 0, 1)
    }
  }
  const indices: number[] = []
  for (let iz = 0; iz < nz - 1; iz += 1) {
    for (let ix = 0; ix < nx - 1; ix += 1) {
      const a = iz * nx + ix
      const b = a + 1
      const cc = a + nx
      const d = cc + 1
      indices.push(a, cc, d, a, d, b)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.setAttribute('aRock', new THREE.BufferAttribute(rockAttr, 1))
  geo.setIndex(indices)
  geo.computeBoundingSphere()
  const mesh = new THREE.Mesh(geo, material)
  mesh.name = 'valley-terrain'
  mesh.receiveShadow = true
  mesh.castShadow = false
  // 与上面的 a-cc-d / a-d-b 三角剖分一致。按实际斜面插值，拒绝过陡的岩壁。
  function forestFloor(x: number, z: number, ledge = false): number | null {
    if (x <= xs[0] || x >= xs[nx - 1] || z <= zs[0] || z >= zs[nz - 1] || reserved(x, z)) return null
    const ix = lowerCell(xs, x)
    const iz = lowerCell(zs, z)
    const dx = xs[ix + 1] - xs[ix]
    const dz = zs[iz + 1] - zs[iz]
    const u = (x - xs[ix]) / dx
    const v = (z - zs[iz]) / dz
    const i = iz * nx + ix
    const a = heights[i], b = heights[i + 1], c = heights[i + nx], d = heights[i + nx + 1]
    const hx = u > v ? b - a : d - c
    const hz = u > v ? d - b : c - a
    if (Math.hypot(hx / dx, hz / dz) > (ledge ? 4.5 : 1.7)) return null
    const y = a + u * hx + v * hz
    return y > 1.6 && y < (ledge ? 125 : 84) ? y : null
  }
  return { mesh, forestFloor }
}

function ixL(ix: number, _nx: number) { return Math.max(0, ix - 1) }
function ixR(ix: number, nx: number) { return Math.min(nx - 1, ix + 1) }
function izU(iz: number, _nz: number) { return Math.max(0, iz - 1) }
function izD(iz: number, nz: number) { return Math.min(nz - 1, iz + 1) }
export interface ValleyUniforms {
  uTime: { value: number }
  uSunDir: { value: THREE.Vector3 }
  uSunColor: { value: THREE.Color }
  uFog: { value: THREE.Color }
  uCool: { value: THREE.Color }
  uRain: { value: number }
  uWash: { value: THREE.DataTexture }
}

export function createValleyUniforms(): ValleyUniforms {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.67, 0.44).normalize() },
    uSunColor: { value: new THREE.Color(0xffefd2) },
    uFog: { value: new THREE.Color(0xd6ebf3) },
    uCool: { value: new THREE.Color(0x74a3c4) },
    uRain: { value: 0 },
    uWash: { value: jadeWash() },
  }
}

const NOISE_GLSL = [
  'float vhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
  'float vnoise(vec2 p) {',
  '  vec2 i = floor(p); vec2 f = fract(p);',
  '  f = f * f * (3.0 - 2.0 * f);',
  '  return mix(mix(vhash(i), vhash(i + vec2(1.0, 0.0)), f.x), mix(vhash(i + vec2(0.0, 1.0)), vhash(i + vec2(1.0, 1.0)), f.x), f.y);',
  '}',
].join('\n')

// 令节理沿山体向上收拢，裂纹在转折处断开。距离变大时先淡去细纹，保留大片明暗。
const ROCK_GLSL = `
  // 两个偏轴投影避免竖壁在 xz 平面上坍缩。低频岩体、纵皴和横向破裂分别取样。
  vec2 wall = vec2(dot(vWPos.xz, vec2(0.84, -0.53)), vWPos.y + vWPos.z * 0.25);
  vec4 block = texture2D(uWash, vWPos.xz * 0.009 + wall * 0.006);
  vec2 uvStone = wall * vec2(0.039, 0.009) + vec2(0.061, 0.027) * block.rg;
  vec4 flutes = texture2D(uWash, uvStone + vec2(0.0024 * vWPos.y, 0.0));
  vec4 bed = texture2D(uWash, wall * vec2(0.047, 0.103) + 0.059 * flutes.gr);
  vec4 scratch = texture2D(uWash, wall * vec2(0.16, 0.041) + 0.038 * bed.rg);
  float crisp = 1.0 - smoothstep(0.014, 0.064, length(fwidth(uvStone)));
  float ribs = flutes.b, split = scratch.b, grain = scratch.a, flake = bed.g;
  float ink = smoothstep(0.48, 0.91, ribs * 0.74 + split * 0.43) * smoothstep(0.18, 0.72, flake);
  float ochre = smoothstep(0.36, 0.76, 0.55 * block.r + 0.45 * flutes.r);
  vec3 mineral = mix(vec3(0.39, 0.59, 0.68), vec3(1.42, 1.31, 1.09), ochre);
  mineral *= 0.51 + flutes.g * 0.68 + 0.47 * flake - 0.54 * ink + (grain - 0.5) * 0.45 * crisp;
  float moss = smoothstep(0.49, 0.68, 0.44 * block.g + 0.22 * bed.b + 0.34 * scratch.r);
  mineral = mix(mineral, vec3(0.19, 0.53, 0.26) * (0.6 + grain), moss * (1.0 - smoothstep(45.0, 92.0, vWPos.y)));
  diffuseColor.rgb *= mix(vec3(0.61 + 0.75 * block.r + 0.24 * grain), mineral, vRock);
`

// 从同一组岩纹的屏幕微分求视空间法线，侧光能照出沟槽；远处只保留山体大面。
const RELIEF_GLSL = `
  vec3 dpX = -dFdx(vViewPosition), dpY = -dFdy(vViewPosition);
  vec3 across = cross(dpY, normal), along = cross(normal, dpX);
  float det = dot(dpX, across);
  float relief = 0.23 * ribs + 0.065 * split + 0.036 * flake + 0.017 * grain - 0.015 * ink;
  vec3 grad = dFdx(relief) * across + dFdy(relief) * along;
  normal = normalize(normal - sign(det) * grad * (vRock * crisp) / max(0.000001, abs(det)));
`

// 山脚与山腰两层风雾，松林与岩面共用世界坐标，随天光、雨量变化。
const HAZE_GLSL = `
  vec3 toEye = cameraPosition - vWPos;
  float vDist = length(toEye);
  float depth = max(vDist - 24.0, 0.0) / 204.0;
  float air = 1.0 - exp(-depth * (0.15 + depth * 0.57 + uRain * 0.98));
  float crest = smoothstep(22.0, 86.0, vWPos.y);
  vec2 drift = vWPos.xz * 0.021 + vec2(0.009, -0.003) * uTime;
  vec4 vapor = texture2D(uWash, drift * 0.13);
  float wisp = vapor.r + 0.31 * vapor.g;
  float bank = 1.0 - smoothstep(0.0, 11.0, abs(vWPos.y - 7.0 - 13.0 * wisp));
  float cloud = 1.0 - smoothstep(0.0, 13.0, abs(vWPos.y - 32.0 - 18.0 * wisp));
  float band = max(bank, cloud * smoothstep(105.0, 176.0, vDist) * 0.89) * (0.62 + 0.73 * vapor.a);
  float veil = band * smoothstep(40.0, 154.0, vDist) * (0.39 + uRain * 0.21);
  float haze = air * (0.74 - 0.22 * crest) + veil * (1.0 - air);
  vec3 airColor = mix(uFog, uCool, 0.45 + 0.52 * crest - 0.36 * band);
  vec3 nWorld = inverseTransformDirection(normal, viewMatrix);
  float edge = 1.0 - clamp(dot(nWorld, normalize(toEye)), 0.0, 1.0);
  float sunward = smoothstep(-0.16, 0.79, dot(nWorld, uSunDir));
  gl_FragColor.rgb += uSunColor * (0.15 * edge * edge * sunward * (0.17 + 0.83 * crest));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, airColor, min(haze, 0.95));
`

// 使用 Three 已经按逆转置变换的视空间法线，兼容纵向压缩和松树实例矩阵。
function patchValleyMaterial(mat: THREE.MeshToonMaterial, u: ValleyUniforms, terrain: boolean) {
  mat.fog = false
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        ${terrain ? 'attribute float aRock; varying float vRock;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 valleyPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          valleyPos = instanceMatrix * valleyPos;
        #endif
        vWPos = (modelMatrix * valleyPos).xyz;
        ${terrain ? 'vRock = aRock;' : ''}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        ${terrain ? 'varying float vRock;' : ''}
        uniform vec3 uFog, uCool, uSunDir, uSunColor;
        uniform float uTime, uRain;
        uniform sampler2D uWash;`)
      .replace('#include <tonemapping_fragment>', HAZE_GLSL + '\n#include <tonemapping_fragment>')
    if (terrain) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + ROCK_GLSL)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + RELIEF_GLSL)
    }
  }
  mat.customProgramCacheKey = () => (terrain ? 'valley-terrain-jade' : 'valley-pine-jade')
}

export function createTerrainMaterial(materials: WorldMaterials, u: ValleyUniforms) {
  const mat = materials.solid.clone() as THREE.MeshToonMaterial
  mat.vertexColors = true
  mat.side = THREE.FrontSide
  mat.name = 'valley-terrain'
  mat.userData.shared = true
  patchValleyMaterial(mat, u, true)
  return mat
}

export function createPineMaterial(materials: WorldMaterials, u: ValleyUniforms) {
  const mat = materials.leaf.clone() as THREE.MeshToonMaterial
  mat.vertexColors = true
  mat.side = THREE.DoubleSide
  mat.name = 'valley-pine'
  mat.map = pineAtlas()
  mat.alphaTest = 0.26
  mat.userData.shared = true
  patchValleyMaterial(mat, u, false)
  return mat
}

/* ---------------- 远山 ---------------- */
// 山脚向镜头探出，褶皱向山脊收拢。四重山脊共用一次提交和同一套天空雾色。
const RANGES = [
  { radius: 311, top: 125, seed: 4.5, haze: 0.26, ink: 0x305760 },
  { radius: 462, top: 226, seed: 9.8, haze: 0.43, ink: 0x406776 },
  { radius: 675, top: 402, seed: 18.6, haze: 0.61, ink: 0x54728a },
  { radius: 965, top: 676, seed: 26.2, haze: 0.77, ink: 0x6a889a },
]

export function buildRanges(u: ValleyUniforms) {
  const group = new THREE.Group()
  group.name = 'far-ranges'
  const pos: number[] = [], tones: number[] = [], idx: number[] = []
  const segments = 1392
  const rows = [0, 0.40, 0.71, 0.91, 1]
  for (const layer of RANGES) {
    const base = pos.length / 3
    const ink = new THREE.Color(layer.ink)
    const seed = layer.seed
    const heights: number[] = [], folds: number[] = []
    for (let i = 0; i < segments; i += 1) {
      const a = i * 2 * Math.PI / segments
      const x = Math.sin(a), z = -Math.cos(a)
      const spine = smoothstep(0.24, 0.78, fbm2(x * 5.2 + seed, z * 5.2 - seed, 3))
      const foothill = ridged2(x * 11 - seed, z * 11 + seed, 3)
      const notch = ridged2(x * 36 - seed, z * 36 - seed, 4)
      const pass = z < 0 ? 0.55 + 0.45 * smoothstep(0.08, 0.37, Math.abs(x - 0.04)) : 1
      heights.push(layer.top * (0.32 + 0.39 * spine + 0.23 * foothill + 0.12 * notch + 0.035 * ridged2(x * 145, z * 145, 2)) * pass)
      folds.push(foothill + 0.36 * notch)
    }
    for (let i = 0; i < segments; i += 1) {
      const a = i * 2 * Math.PI / segments
      const next = (i + 1) % segments
      const tilt = (heights[next] - heights[(i + segments - 1) % segments]) / layer.top
      for (let j = 0; j < rows.length; j += 1) {
        const t = rows[j]
        const r = layer.radius * (0.97 + 0.07 * folds[i] - (1 - t) * (0.08 + 0.12 * folds[i]))
        pos.push(Math.sin(a) * r, lerp(-38, heights[i], t), -Math.cos(a) * r)
        const light = 0.59 + 0.49 * folds[i] + clamp(tilt * 4.7, -0.4, 0.4) * t
        tones.push(ink.r * light, ink.g * light, ink.b * light, layer.haze)
        if (j === 0) continue
        const l = base + i * rows.length + j, n = base + next * rows.length + j
        idx.push(l - 1, n - 1, l, l, n - 1, n)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('aInk', new THREE.Float32BufferAttribute(tones, 4))
  geo.setIndex(idx)
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...u },
    vertexShader: `
      attribute vec4 aInk;
      varying vec3 vRange;
      varying vec4 vInk;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vRange = p.xyz;
        vInk = aInk;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 vRange;
      varying vec4 vInk;
      uniform vec3 uFog, uCool, uSunDir, uSunColor;
      uniform float uTime, uRain;
      uniform sampler2D uWash;
      void main() {
        vec3 d = vRange - cameraPosition;
        float rise = vRange.y / max(length(d.xz), 1.0);
        vec2 p = normalize(d.xz) * 8.0;
        vec2 uv = vRange.xz * 0.0045 + vec2(0.004, -0.001) * vRange.y;
        vec4 pleat = texture2D(uWash, uv);
        vec4 vein = texture2D(uWash, uv * 3.85 + pleat.rg * 0.15);
        vec4 cloud = texture2D(uWash, p * 0.043 + vec2(uTime * 0.0008, 0.0));
        float low = 1.0 - smoothstep(0.06, 0.30, rise - 0.071 * cloud.g - 0.023 * vein.a);
        float bank = 1.0 - smoothstep(0.005, 0.056, abs(rise - 0.183 - 0.045 * cloud.r));
        float mist = mix(vInk.a, 0.94, clamp(low * 0.64 + bank * cloud.a * 0.54, 0.0, 1.0));
        float day = clamp(dot(uFog, vec3(0.333)) * 1.98, 0.05, 1.0);
        float textureLight = 0.48 + 0.95 * pleat.r + 0.52 * vein.g - 0.35 * vein.b;
        vec3 stone = vInk.rgb * (0.08 + 0.92 * day) * (0.75 + 0.44 * rise) * textureLight;
        float scatter = pow(max(0.0, dot(normalize(d), uSunDir)), 6.0);
        vec3 air = mix(uCool, uFog, 0.16 + 0.56 * low + 0.16 * vInk.a);
        air += uSunColor * (0.15 * scatter * (1.0 - uRain));
        gl_FragColor = vec4(mix(stone, air, mix(mist, 0.96, uRain * 0.76)), 1.0);
      }`,
    side: THREE.DoubleSide,
  })
  mat.userData.shared = true
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'folded-horizon'
  group.add(mesh)
  return group
}

/* ---------------- 瀑布 ---------------- */
function fallsGeometry() {
  // 从山泉到潭面是一张曲面。崖口处共用顶点，俯视和仰视都没有横向拼缝。
  const cols = 26
  const rows = 36
  const sourceRows = 7
  const pos: number[] = [], uvs: number[] = [], idx: number[] = []
  for (let j = 0; j <= rows + sourceRows; j++) {
    const t = Math.min(j / rows, 1)
    const upstream = Math.max(0, j - rows) / sourceRows
    // 在崖唇前完成翻折，水帘上游不能从峡谷平台下面穿过。
    const y = lerp(FALLS.baseY, FALLS.topY, t) + 0.66 * smoothstep(0, 0.14, upstream)
    const z = lerp(FALLS.zBase, FALLS.zTop, t * t) - upstream * upstream * 4.5
    const half = FALLS.width * 0.5 * (1.08 - 0.21 * t - 0.23 * upstream)
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const bend = (0.12 * Math.sin(13 * u) + 0.05 * Math.cos(31 * u)) * t
      const bulge = Math.sin(Math.PI * t) * (0.49 + 0.36 * Math.sin(17 * u + 2 * t))
      pos.push((u - 0.5) * 2 * half + 0.21 * upstream, y, z + bend + bulge)
      uvs.push(u, t + upstream * 0.13)
    }
  }
  for (let j = 0; j < rows + sourceRows; j++) {
    for (let i = 0; i < cols; i += 1) {
      const a = j * (cols + 1) + i
      const b = a + cols + 1
      idx.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(idx)
  geo.computeBoundingSphere()
  return geo
}

export function buildFalls(u: ValleyUniforms) {
  const group = new THREE.Group()
  group.name = 'waterfall'
  const vert = [
    'uniform float uTime;',
    'varying vec2 vUv;',
    'varying float vDist;',
    'void main() {',
    '  vUv = uv;',
    '  vec3 p = position;',
    '  float t = uv.y;',
    '  p.x += sin(uv.x * 9.0 + uTime * 2.2) * 0.09 * (0.35 + 0.65 * (1.0 - t));',
    '  p.z += cos(uv.x * 5.0 + uTime * 1.6) * 0.09 * (1.0 - smoothstep(0.75, 1.0, t));',
    '  vec4 wp = modelMatrix * vec4(p, 1.0);',
    '  vDist = length(wp.xyz - cameraPosition);',
    '  gl_Position = projectionMatrix * viewMatrix * wp;',
    '}',
  ].join('\n')
  const frag = `
    uniform float uTime;
    uniform vec3 uFog, uCool;
    varying vec2 vUv;
    varying float vDist;
    ${NOISE_GLSL}
    void main() {
      float t = min(1.0, vUv.y);
      float drop = 1.0 - t;
      // 下落过程中水束变细、加速，在崖口有固定的分流，近潭处被水雾打散。
      float flow = sqrt(1.15 - vUv.y) - uTime * 0.46;
      float u = vUv.x + drop * 0.066 * (vnoise(vec2(9.0 * vUv.x, 8.0 * flow)) - 0.5);
      float split = 1.0 - 0.8 * exp(-pow(abs((u - 0.34 + 0.04 * drop) / 0.048), 2.0))
        - 0.66 * exp(-pow(abs((u - 0.71 - 0.055 * drop) / 0.067), 2.0));
      float ribbon = vnoise(vec2(u * 12.0, 3.2 + drop * 1.35));
      float strand = vnoise(vec2(u * 42.0 + 0.54 * ribbon, flow * 7.0));
      float foam = vnoise(vec2(u * 83.0 + strand, flow * 21.0));
      float silver = smoothstep(0.25, 0.81, 0.44 * ribbon + 0.37 * strand + 0.19 * foam);
      float edge = smoothstep(0.015, 0.24, min(u, 1.0 - u) + (strand - 0.45) * 0.1);
      float base = 1.0 - smoothstep(0.0, 0.28, t);
      float froth = vnoise(vec2(u * 28.0, flow * 14.0 + strand));
      float alpha = edge * (0.16 + 0.64 * silver + 0.21 * base) * mix(split, 1.0, base * froth);
      vec3 col = mix(vec3(0.062, 0.30, 0.33), vec3(0.94, 1.09, 1.12), 0.08 + silver * 0.79 + froth * 0.20);
      col *= min(vec3(1.0), vec3(0.055, 0.092, 0.15) + uFog * 1.48);
      col = mix(col, mix(uFog, uCool, 0.3), 0.76 * (1.0 - exp(-pow(vDist / 265.0, 1.35))));
      gl_FragColor = vec4(col, alpha);
    }`
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: { uTime: u.uTime, uFog: u.uFog, uCool: u.uCool },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  })
  mat.userData.shared = true
  const sheet = new THREE.Mesh(fallsGeometry(), mat)
  sheet.name = 'falls-sheet'
  sheet.renderOrder = 4
  group.add(sheet)

  // 飞沫：GPU 粒子，位置在顶点着色器里按时间循环，CPU 零开销
  const count = 380
  const seeds = new Float32Array(count * 3)
  const rng = new Rng(7717)
  for (let i = 0; i < count; i += 1) {
    seeds[i * 3] = rng.float()
    seeds[i * 3 + 1] = rng.float()
    seeds[i * 3 + 2] = rng.float()
  }
  const pGeo = new THREE.BufferGeometry()
  pGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3))
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3))
  const pMat = new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uFog: u.uFog, uCool: u.uCool, uBase: { value: new THREE.Vector3(FALLS.x, FALLS.baseY + 0.2, FALLS.zBase + 0.6) } },
    vertexShader: [
      'attribute vec3 aSeed;',
      'uniform float uTime;',
      'uniform vec3 uBase;',
      'varying float vLife;',
      'varying float vDist;',
      'void main() {',
      '  float life = fract(uTime * 0.42 + aSeed.x);',
      '  float rise = (4.2 + 6.5 * aSeed.z) * life * (1.0 - life);',
      '  float spread = 0.51 + life * 0.61;',
      '  vec3 p = uBase;',
      '  p.x += (aSeed.y - 0.5) * 10.5 * spread + sin(uTime * 2.1 + aSeed.z * 6.28) * life * 1.1;',
      '  p.y += rise;',
      '  p.z += (aSeed.z - 0.5) * 3.0 * spread + life * 0.8;',
      '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
      '  vDist = -mv.z;',
      '  vLife = life;',
      '  gl_PointSize = clamp((1.0 + life * 2.4) * 94.0 / max(1.0, -mv.z), 1.0, 9.0);',
      '  gl_Position = projectionMatrix * mv;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uFog;',
      'varying float vLife;',
      'varying float vDist;',
      'void main() {',
      '  vec2 q = gl_PointCoord - 0.5;',
      '  float d = length(q);',
      '  if (d > 0.5) discard;',
      '  float a = (1.0 - smoothstep(0.05, 0.5, d)) * (1.0 - vLife) * 0.32;',
      '  vec3 c = min(vec3(0.94, 0.97, 1.0), vec3(0.12, 0.16, 0.22) + uFog * 1.35);',
      '  gl_FragColor = vec4(c, a);',
      '}',
    ].join('\n'),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  })
  pMat.userData.shared = true
  const spray = new THREE.Points(pGeo, pMat)
  spray.name = 'falls-spray'
  spray.frustumCulled = false
  spray.renderOrder = 5
  group.add(spray)

  const tex = cloudTexture()
  // 外围只用一层很淡的雾气，主落点交给下面的程序化水花
  const foamMat = new THREE.MeshBasicMaterial({ map: tex, color: 0xdff2f8, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })
  foamMat.userData.shared = true
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(18, 12), foamMat)
  foam.rotation.x = -Math.PI / 2
  foam.position.set(FALLS.x, FALLS.baseY + 0.06, FALLS.zBase + 1.2)
  foam.name = 'falls-foam'
  foam.renderOrder = 3
  group.add(foam)

  // 落点水花：贴着水面的一圈白沫 + 向外扩散的涟漪环（程序化，随时间流动）——
  const impactMat = new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uFog: u.uFog },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: ['varying vec2 vUv;', 'void main() {', '  vUv = uv;', '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);', '}'].join('\n'),
    fragmentShader: [
      'precision highp float;',
      'uniform float uTime;',
      'uniform vec3 uFog;',
      'varying vec2 vUv;',
      'float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'float vn(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);',
      '  return mix(mix(h2(i), h2(i+vec2(1.0,0.0)), f.x), mix(h2(i+vec2(0.0,1.0)), h2(i+vec2(1.0,1.0)), f.x), f.y); }',
      'float fbm4(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=vn(p)*a; p=p*2.03+vec2(11.3,7.1); a*=0.5; } return s; }',
      'void main() {',
      '  vec2 q = vUv * 2.0 - 1.0;',
      '  float r = length(q * vec2(1.0, 1.25));',
      '  float ang = atan(q.y, q.x);',
      '  float n = fbm4(vec2(ang * 2.2, r * 5.0 - uTime * 0.55));',
      // 撞击白芯：随声音/水流抖动，边缘用噪声打散，避免圆形贴片感
      '  float core = 1.0 - smoothstep(0.04, 0.46 + n * 0.12, r);',
      '  float fo = (1.0 - smoothstep(0.0, 0.12, abs(r - 0.52 - n * 0.07))) * smoothstep(0.35, 0.7, n);',
      // 三道向外扩散的涟漪
      '  float rings = 0.0;',
      '  for (int i = 0; i < 3; i++) {',
      '    float t = fract(uTime * 0.2 + float(i) / 3.0);',
      '    rings += (1.0 - smoothstep(0.0, 0.045, abs(r - (0.22 + t * 0.68)))) * (1.0 - t) * 0.5;',
      '  }',
      '  float a = clamp(core * 0.9 + fo * 0.55 + rings * 0.7, 0.0, 1.0);',
      '  a *= (1.0 - smoothstep(0.84, 1.0, r)) * 0.86;',
      '  vec3 col = mix(vec3(0.72, 0.84, 0.88), vec3(1.0, 1.0, 0.99), clamp(core + fo, 0.0, 1.0));',
      '  col *= min(vec3(1.0), vec3(0.09, 0.13, 0.18) + uFog * 1.48);',
      '  gl_FragColor = vec4(col, a);',
      '}',
    ].join('\n'),
  })
  impactMat.userData.shared = true
  const impact = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 8.2), impactMat)
  impact.rotation.x = -Math.PI / 2
  impact.position.set(FALLS.x, FALLS.baseY + 0.05, FALLS.zBase + 0.9)
  impact.name = 'falls-impact'
  impact.renderOrder = 4
  group.add(impact)

  return { group, sheet, spray, foam, impact }
}

/* ---------------- 云 / 雾 ---------------- */
let cloudTex: THREE.Texture | null = null
function cloudTexture() {
  if (cloudTex) return cloudTex
  const size = 256
  const cv = document.createElement('canvas')
  cv.width = size
  cv.height = size / 2
  const ctx = cv.getContext('2d')!
  const image = ctx.createImageData(cv.width, cv.height)
  for (let y = 0; y < cv.height; y++) {
    for (let x = 0; x < cv.width; x++) {
      const u = 2 * x / cv.width - 1, v = 2 * y / cv.height - 1
      const swirl = fbm2(u * 3 + 11, v * 2.8 + 2.6, 5)
      const filament = ridged2(u * 6.5, v * 12 + 3 * swirl, 3)
      const band = v + (swirl - 0.5) * 0.6 - 0.12 * Math.sin(4 * u)
      const coverage = (1 - smoothstep(0, 1, u * u + 1.8 * band * band)) * smoothstep(0.22, 0.8, swirl + 0.24 * filament)
      const i = 4 * (y * size + x)
      image.data[i] = image.data[i + 1] = image.data[i + 2] = 255
      image.data[i + 3] = 232 * coverage
    }
  }
  ctx.putImageData(image, 0, 0)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.userData.shared = true
  cloudTex = tex
  return tex
}

interface MistSpec { x: number; y: number; z: number; w: number; h: number; o: number; p: number; c: number }
const MIST: MistSpec[] = [
  { x: 0, y: 3.6, z: -62.5, w: 26, h: 12, o: 0.26, p: 0.4, c: 0xffffff },
  { x: -9, y: 7.5, z: -61.5, w: 22, h: 12, o: 0.22, p: 1.9, c: 0xf2fbff },
  { x: 11, y: 12, z: -63, w: 30, h: 14, o: 0.2, p: 3.1, c: 0xeaf7ff },
  { x: -30, y: 15, z: -98, w: 56, h: 20, o: 0.2, p: 5.2, c: 0xecf8ff },
  { x: 34, y: 19, z: -112, w: 62, h: 22, o: 0.18, p: 2.4, c: 0xe8f5ff },
  { x: -6, y: 25, z: -128, w: 88, h: 24, o: 0.17, p: 4.4, c: 0xe6f4ff },
  { x: 48, y: 32, z: -142, w: 96, h: 26, o: 0.15, p: 0.9, c: 0xe4f2ff },
  { x: -58, y: 38, z: -156, w: 104, h: 28, o: 0.14, p: 6.3, c: 0xe2f0ff },
  { x: 8, y: 52, z: -176, w: 150, h: 34, o: 0.16, p: 3.7, c: 0xeef8ff },
  { x: -34, y: 62, z: -188, w: 132, h: 30, o: 0.15, p: 5.5, c: 0xf0f9ff },
  { x: 62, y: 72, z: -196, w: 120, h: 26, o: 0.13, p: 1.5, c: 0xeaf6ff },
  { x: -78, y: 26, z: -120, w: 70, h: 22, o: 0.15, p: 2.8, c: 0xe8f5ff },
  { x: 74, y: 22, z: -104, w: 60, h: 18, o: 0.16, p: 4.9, c: 0xeaf7ff },
  { x: -40, y: 9, z: -60, w: 26, h: 11, o: 0.2, p: 0.2, c: 0xf4fbff },
  { x: -19, y: 14.5, z: -63, w: 18, h: 8, o: 0.14, p: 2.2, c: 0xf6fcff },
  { x: 0, y: 1.6, z: -62, w: 16, h: 6, o: 0.26, p: 3.4, c: 0xffffff },
  { x: -2, y: 24.5, z: -66, w: 18, h: 7, o: 0.2, p: 1.1, c: 0xffffff },
]

export function buildMist() {
  const group = new THREE.Group()
  group.name = 'valley-mist'
  const tex = cloudTexture()
  const items: { sprite: THREE.Sprite; base: THREE.Vector3; phase: number; opacity: number; drift: number }[] = []
  for (let i = 0; i < MIST.length; i += 1) {
    const m = MIST[i]
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: m.c,
      transparent: true,
      opacity: m.o,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      blending: THREE.NormalBlending,
    })
    mat.userData.shared = true
    const sprite = new THREE.Sprite(mat)
    sprite.position.set(m.x, m.y, m.z)
    sprite.scale.set(m.w, m.h, 1)
    sprite.renderOrder = 2
    sprite.name = 'mist-' + i
    group.add(sprite)
    items.push({ sprite, base: new THREE.Vector3(m.x, m.y, m.z), phase: m.p, opacity: m.o, drift: m.w * 0.06 })
  }
  return { group, items }
}
export { buildPines } from './mountainPines'

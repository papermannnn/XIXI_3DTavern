import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import type { FigureSpec } from './people'
import { Rng, lerp } from './noise'
import { raiment, warp } from './jadeCostume'

type Point = [number, number, number]
type Ring = [y: number, halfWidth: number, depth: number, z?: number, x?: number]
type Dye = THREE.ColorRepresentation
const TAU = Math.PI * 2
const GOLD = 0xe6ba6d, IVORY = 0xffefce
const tint = (color: number, k: number) => new THREE.Color(color).multiplyScalar(k)

export function makeLook(spec: FigureSpec, rng: Rng) {
  const female = spec.gender ? spec.gender === 'female' : rng.chance(0.48)
  const vendor = spec.act === 'greet' || spec.act === 'tend'
  const worker = vendor || spec.act === 'sweep' || spec.act === 'scull' || spec.prop === 'porter' || spec.act === 'tray'
  const scholar = spec.act === 'write' || spec.prop === 'scroll' || spec.seated
  const baseRobe = spec.robe ?? rng.pick([0x437878, 0x526381, 0x9e5645, 0x9580a0, 0x749577, 0xede4d2, 0x904158])
  // 摊主衣色沿用身份动作，但把果摊迎客女子固定到玉青/朱砂的织锦配色，近景更有主次。
  const robe = vendor
    ? spec.act === 'greet' ? (female ? 0x2c6c66 : 0x365c63)
      : spec.act === 'tend' ? (female ? 0x855342 : 0x625548)
        : baseRobe
    : baseRobe
  const light = new THREE.Color(robe).getHSL({ h: 0, s: 0, l: 0 }).l > 0.66
  const accent = rng.pick([0xa6363a, 0x266962, 0xa46432, 0x803d54, 0x325778])
  const trim = light ? accent : rng.pick([0xe7d9b9, 0xe6eee0, 0xffe6b9])
  const mature = !female && spec.gender !== 'androgynous' && (spec.seated || rng.chance(scholar ? 0.75 : 0.25))
  const hair = mature && rng.chance(0.55) ? 0x605553 : rng.pick([0x271f29, 0x31242a, 0x252534, 0x382622])
  const shoulder = (female ? 0.181 : spec.gender === 'androgynous' ? 0.194 : worker ? 0.216 : 0.202) * rng.range(0.96, 1.04)
  return {
    female, worker, mature, hair, shoulder, robe, trim, accent,
    skin: rng.pick([0xffdbb7, 0xf3bf99, 0xeeb489, 0xdca07e, 0xf7cba7]),
    waist: female ? 0.157 : spec.gender === 'androgynous' ? 0.168 : worker ? 0.198 : 0.179,
    hem: worker ? 0.31 : female || scholar ? 0.204 : 0.253,
    style: rng.int(0, 2), edge: tint(robe, 0.35), dark: tint(robe, 0.72),
  }
}
export type FigureLook = ReturnType<typeof makeLook>

// 横截面从 +Z（正脸）起，在 +X 方向展开。曲面、滚边、面部笔触最终都合入同一关节的一次绘制。
function patch(b: GeoBuilder, color: Dye, rows: Point[][], loop = false) {
  const positions: number[] = [], indices: number[] = []
  const n = rows[0].length
  for (let r = 0; r < rows.length; r++) {
    for (let i = 0; i < n; i++) {
      positions.push(...rows[r][i])
      if (!r || (!loop && i === n - 1)) continue
      const a = r * n + i, c = r * n + (i + 1) % n
      indices.push(a, c, a - n, c, c - n, a - n)
    }
  }
  const mesh = new THREE.BufferGeometry()
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  b.add('solid', mesh, { color, jitter: 0.013, groundAo: false })
}

function loft(b: GeoBuilder, dye: Dye, rings: Ring[], sides = 12) {
  patch(b, dye, rings.map(([y, w, d, z = 0, x = 0]) => Array.from({ length: sides }, (_, i): Point => {
    const a = TAU * i / sides
    return [x + Math.sin(a) * w, y, z + Math.cos(a) * d]
  })), true)
}

function oval(b: GeoBuilder, color: Dye, pos: Point, scale: Point, angle = 0, sides = 7) {
  b.add('solid', new THREE.SphereGeometry(1, sides, 4), { pos, scale, rot: [0, 0, angle], color, jitter: 0.01, groundAo: false })
}

// 将领缘与五官投到相邻两条截面的表面，曲线跟随脸颊和胸线转折。
function surface(rings: Ring[], x: number, y: number) {
  let k = 1
  while (k < rings.length - 1 && y < rings[k][0]) k++
  const a = rings[k - 1], c = rings[k]
  const t = (a[0] - y) / (a[0] - c[0])
  const u = x / lerp(a[1], c[1], t)
  return lerp(a[3] ?? 0, c[3] ?? 0, t) + lerp(a[2], c[2], t) * Math.sqrt(Math.max(0, 1 - u * u))
}

/** 从下颌收尖到眉骨，顶发沿前额、鬓角、后颈三个不同的发际高度收口。 */
export function buildHead(materials: WorldMaterials, seed: number, look: FigureLook, spec: FigureSpec) {
  const b = new GeoBuilder(materials, seed)
  const { skin, hair, female, mature, accent, style } = look
  const chin = female ? 0.052 : mature ? 0.077 : 0.067
  const face: Ring[] = [
    [0.326, 0.049, 0.061], [0.286, 0.121, 0.127], [0.228, 0.14, 0.143],
    [0.158, 0.136, 0.135, 0.009], [0.108, 0.119, 0.112, 0.022],
    [0.069, chin, 0.074, 0.038], [0.058, 0.027, 0.039, 0.045], [0.059, 0, 0, 0.045],
  ]
  loft(b, skin, face, 16)
  const ink = 0x241c26
  const asleep = spec.act === 'sleep', down = spec.act === 'tend' || spec.act === 'write'
  const eye = 0.178 - (down ? 0.005 : 0)
  // 笔触从左至右给出中心、宽度。反面同序镜像会翻转法线，故同时反转行序。
  function stroke(dye: Dye, path: Point[], side: number, bias = 0.004) {
    const points = side < 0 ? path.slice().reverse() : path
    patch(b, dye, [1, -1].map(sign => points.map(([x, y, h]): Point => [side * x, y + h * sign, surface(face, x, y) + bias])))
  }
  for (const side of [-1, 1]) {
    oval(b, skin, [side * 0.136, 0.148, 0.002], [0.021, 0.035, 0.021], -side * 0.18)
    if (female) {
      oval(b, GOLD, [side * 0.146, 0.118, 0.018], [0.009, 0.009, 0.009])
      oval(b, style === 1 ? accent : 0x70b8a7, [side * 0.147, 0.098, 0.018], [0.008, 0.016, 0.008])
    }
    const rise = female ? 0.007 : style === 0 ? -0.002 : 0.003
    const lid = down ? 0.005 : female ? 0.012 : 0.009
    if (!asleep) {
      stroke(IVORY, [[0.022, eye - 0.001, 0.001], [0.043, eye, lid], [0.062, eye + 0.001, lid * 0.86], [0.081, eye + rise, 0.001]], side)
      const z = surface(face, 0.049, eye)
      oval(b, ink, [side * 0.049, eye, z + 0.007], [0.012, lid + 0.002, 0.005])
      oval(b, IVORY, [side * 0.047 - 0.003, eye + 0.004, z + 0.012], [0.0033, 0.0033, 0.002], 0, 5)
    }
    const arch = asleep ? -0.005 : lid
    stroke(ink, [[0.021, eye, 0.001], [0.043, eye + arch, 0.0033], [0.066, eye + arch * 0.9, 0.0044], [0.087, eye + rise, 0.0007]], side, 0.008)
    const thickness = female ? 0.0044 : 0.0067
    stroke(hair, [[0.019, 0.208, thickness * 0.55], [0.044, 0.214, thickness], [0.067, 0.216 + rise, thickness * 0.8], [0.092, 0.209 + rise, 0.0007]], side)
    if (mature) stroke(hair, [[0.004, 0.119, 0.003], [0.024, 0.118, 0.006], [0.046, 0.104, 0.001]], side, 0.007)
    if (female) stroke(0xe7967b, [[0.062, 0.146, 0.001], [0.08, 0.146, 0.004], [0.095, 0.15, 0.001]], side)
  }
  loft(b, tint(skin, 0.91), [[0.18, 0.006, 0.006, 0.139], [0.142, 0.013, 0.012, 0.145], [0.134, 0.008, 0.006, 0.139]], 5)
  const smile = spec.act === 'greet' || spec.act === 'fan' ? 0.006 : 0.001
  stroke(female ? 0xa5403f : 0x8b4b42, [[-0.027, 0.106 + smile, 0.001], [-0.008, 0.106, 0.0036], [0.008, 0.106, 0.0036], [0.027, 0.106 + smile, 0.001]], 1)
  if (mature) loft(b, hair, [[0.085, 0.036, 0.022, 0.09], [0.053, 0.034, 0.024, 0.094], [0.008, 0.005, 0.004, 0.116]], 7)
  const cap = spec.hat === 'cap', straw = spec.hat === 'cone'
  const hairline = Array.from({ length: 16 }, (_, i): Point => {
    const a = i * TAU / 16, c = Math.cos(a)
    const y = c > 0.6 ? 0.251 + 0.016 * Math.sin(4 * a + style) : c > 0 ? 0.119 : 0.07 + c * 0.038
    return [Math.sin(a) * 0.145, y, c * 0.155 - 0.003]
  })
  const crown = (y: number, w: number, d: number) => hairline.map((_, i): Point => [w * Math.sin(i * TAU / 16), y, d * Math.cos(i * TAU / 16) - 0.012])
  patch(b, hair, [crown(0.355, 0, 0), crown(0.34, 0.087, 0.1), crown(0.285, 0.145, 0.158), hairline, hairline.map(([x, y, z]) => [x * 0.78, y + 0.018, z * 0.71])], true)
  for (const s of [-1, 1]) {
    loft(b, tint(hair, s > 0 ? 1.3 : 0.86), [
      [0.294, 0.03, 0.027, 0.094, s * 0.077], [0.238, 0.024, 0.025, 0.093, s * 0.104],
      [0.171, 0.013, 0.017, 0.072, s * 0.124], [female ? 0.04 : 0.119, 0.002, 0.002, 0.071, s * 0.122],
    ], 6)
  }
  if (straw) {
    loft(b, 0xd5ad67, [[0.449, 0, 0], [0.428, 0.065, 0.065], [0.307, 0.274, 0.274], [0.283, 0.345, 0.345]], 16)
    loft(b, 0x936437, [[0.284, 0.346, 0.346], [0.27, 0.344, 0.344], [0.282, 0, 0]], 16)
    loft(b, accent, [[0.423, 0.078, 0.078], [0.404, 0.112, 0.112]], 16)
  } else if (cap) {
    loft(b, look.edge, [[0.41, 0, 0, -0.026], [0.39, 0.088, 0.091, -0.026], [0.339, 0.143, 0.157, -0.015], [0.253, 0.153, 0.165]], 12)
    loft(b, accent, [[0.298, 0.157, 0.17], [0.26, 0.158, 0.171]], 12)
    oval(b, GOLD, [0, 0.281, 0.17], [0.019, 0.019, 0.008])
  } else if (female && style === 1) {
    for (const s of [-1, 1]) {
      oval(b, hair, [s * 0.115, 0.301, -0.079], [0.072, 0.079, 0.081], -s * 0.32, 9)
      oval(b, accent, [s * 0.154, 0.295, -0.013], [0.033, 0.032, 0.02])
      oval(b, GOLD, [s * 0.157, 0.294, 0.003], [0.014, 0.014, 0.009])
    }
  } else {
    const width = female ? 0.089 : 0.064
    oval(b, hair, [0, 0.369, -0.063], [width, 0.073, width], 0, 9)
    loft(b, accent, [[0.36, width, width, -0.063], [0.333, width + 0.003, width + 0.004, -0.063]], 10)
    b.add('solid', new THREE.CylinderGeometry(0.006, 0.008, female ? 0.34 : 0.235, 5), { pos: [0, 0.35, -0.055], rot: [0, 0, 1.38], color: GOLD, groundAo: false })
    if (female) {
      oval(b, accent, [-0.149, 0.382, -0.055], [0.031, 0.031, 0.028])
      oval(b, GOLD, [-0.149, 0.383, -0.029], [0.014, 0.014, 0.007])
    }
  }
  if (female || (!cap && !straw && style === 2)) {
    loft(b, hair, [[0.24, 0.102, 0.074, -0.107], [0.09, 0.111, 0.058, -0.134], [-0.037, 0.067, 0.044, -0.176], [-0.16, 0.036, 0.029, -0.213], [-0.23, 0.003, 0.009, -0.221]], 9)
    loft(b, accent, [[-0.009, 0.083, 0.053, -0.168], [-0.043, 0.071, 0.049, -0.176]], 9)
  }
  return b.build('figure-head')
}

const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const cyl = (rt: number, rb: number, h: number, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg)

export function buildTorso(materials: WorldMaterials, seed: number, look: FigureLook, spec: FigureSpec) {
  const b = new GeoBuilder(materials, seed)
  const { skin, robe, trim, accent, edge, dark, shoulder, waist, female } = look
  const chest: Ring[] = [
    [1.325, 0.079, 0.081], [1.293, 0.147, 0.12], [1.243, shoulder + 0.03, 0.141],
    [1.156, shoulder + 0.006, 0.15, 0.009], [1.04, waist + 0.025, 0.134, 0.005],
    [0.953, waist + 0.01, 0.128], [0.90, waist + 0.022, 0.139], [0.853, waist, 0.124],
  ]
  loft(b, robe, chest, 16)
  loft(b, skin, [[1.405, 0.063, 0.067], [1.31, 0.068, 0.07], [1.27, 0.084, 0.082]])
  loft(b, trim, [[1.331, 0.079, 0.081], [1.30, 0.117, 0.112]])
  // 交领的一边压在另一边上，向下收进腰封。褶线在腰上收拢。
  function facing(color: Dye, path: Point[], bias: number) {
    patch(b, color, path.map(([x, y, width]) => [-1, 0, 1].map(s => {
      const u = x + width * s
      return [u, y, surface(chest, u, y) + bias] as Point
    })))
  }
  for (const s of [-1, 1]) {
    facing(dark, [[s * 0.16, 1.16, 0.001], [s * 0.146, 1.04, 0.013], [s * 0.127, 0.953, 0.004], [s * 0.12, 0.899, 0.012]], 0.004)
    facing(dark, [[s * 0.12, 1.04, 0.001], [s * 0.08, 0.95, 0.007], [s * 0.05, 0.899, 0.011]], 0.006)
  }
  const under: Point[] = [[0.058, 1.316, 0.022], [0.074, 1.293, 0.023], [0.061, 1.243, 0.027], [0.012, 1.156, 0.03], [-0.025, 1.106, 0.028]]
  const over: Point[] = [[-0.058, 1.316, 0.022], [-0.074, 1.293, 0.023], [-0.061, 1.243, 0.027], [-0.012, 1.156, 0.032], [0.056, 1.04, 0.029], [0.109, 0.953, 0.024], [0.12, 0.899, 0.022]]
  for (const path of [under, over]) {
    const lift = path === over ? 0.014 : 0.005
    facing(trim, path, lift)
    facing(accent, path.map(([x, y, w]) => [x + (path === over ? -1 : 1) * (w - 0.006), y, 0.004]), lift + 0.004)
  }
  const belt = waist + 0.026
  loft(b, edge, [[0.91, belt - 0.008, 0.145], [0.899, belt, 0.157], [0.812, belt + 0.004, 0.166], [0.799, belt - 0.004, 0.157]], 16)
  loft(b, accent, [[0.886, belt + 0.003, 0.162], [0.836, belt + 0.007, 0.169]], 16)
  loft(b, GOLD, [[0.85, belt + 0.007, 0.17], [0.842, belt + 0.008, 0.171]], 16)
  const x = female ? -0.092 : 0.033, z = female ? 0.154 : 0.17
  oval(b, GOLD, [x, 0.86, z], [0.046, 0.04, 0.017])
  oval(b, 0x4d9785, [x, 0.86, z + 0.012], [0.029, 0.026, 0.012])
  addFigureGear(b, spec)
  return b.build('figure-torso')
}

export function addFigureGear(b: GeoBuilder, spec: FigureSpec) {
  if (spec.sword) {
    b.add('metal', bx(0.085, 1.15, 0.05), { pos: [0.16, 1.0, -0.17], rot: [0.52, 0, -0.16], color: 0x2f4a55 })
    b.add('metal', bx(0.06, 0.2, 0.06), { pos: [0.2, 1.38, -0.24], rot: [0.52, 0, -0.16], color: 0xd9b35f })
    b.add('metal', bx(0.16, 0.035, 0.07), { pos: [0.15, 1.29, -0.19], rot: [0.52, 0, -0.16], color: 0xd9b35f })
  }
  if (spec.staff) b.add('timber', cyl(0.024, 0.032, 2.0, 6), { pos: [0.38, 1.0, 0.06], rot: [0, 0, -0.07], color: 0x6b4a30 })
}

export const UPPER_ARM = 0.287, FOREARM = 0.32

export function buildArm(materials: WorldMaterials, seed: number, look: FigureLook) {
  const b = new GeoBuilder(materials, seed)
  const w = look.worker ? 0.092 : 0.104
  loft(b, look.robe, [
    [0.077, 0, 0], [0.053, w * 0.73, 0.074], [0.006, w, 0.101],
    [-0.10, w * 0.88, 0.092], [-0.182, w, 0.087], [-0.234, w * 0.93, 0.095, -0.008],
    [-0.277, w, 0.098, -0.008], [-0.321, 0.074, 0.083], [-0.351, 0, 0],
  ], 9)
  return b.build('figure-arm')
}

/** 袖筒、内衬、手腕、掌指同属肘节点，曲肘时袖口与手腕的搭接量不变。 */
export function buildSleeve(materials: WorldMaterials, seed: number, side: number, look: FigureLook, holding: boolean) {
  const b = new GeoBuilder(materials, seed)
  const { skin, dark, robe, trim, accent, edge, worker, female } = look
  const w = worker ? 0.071 : female ? 0.095 : 0.089, d = worker ? 0.082 : 0.122
  loft(b, dark, [[0.047, 0.046, 0.048], [0.005, 0.087, 0.089], [-0.05, 0.085, 0.094, -0.008]], 10)
  loft(b, robe, [[-0.05, 0.085, 0.094, -0.008], [-0.124, w * 1.01, d * 0.9, -0.018], [-0.189, w, d, -0.027]], 10)
  loft(b, accent, [[-0.189, w, d, -0.027], [-0.204, w * 1.04, d + 0.003, -0.027]], 10)
  loft(b, trim, [[-0.204, w * 1.04, d + 0.003, -0.027], [-0.244, w * 1.06, d + 0.006, -0.027]], 10)
  loft(b, edge, [[-0.244, w * 1.06, d + 0.006, -0.027], [-0.241, 0.04, 0.045], [-0.23, 0.028, 0.03]], 10)
  loft(b, IVORY, [[-0.223, 0.049, 0.047], [-0.263, 0.044, 0.043], [-0.264, 0.029, 0.031]], 8)
  loft(b, skin, [[-0.24, 0.034, 0.032], [-0.285, 0.031, 0.028], [-0.309, 0.041, 0.029], [-0.338, 0.039, 0.028], [-0.354, 0.026, 0.022]], 8)
  for (let i = 0; i < 3; i++) {
    oval(b, skin, [(i - 1) * 0.02, -0.348, holding ? 0.014 : 0.005], [0.013, (holding ? 0.021 : 0.034) - 0.004 * Math.abs(i - 1), 0.018], 0, 5)
  }
  oval(b, skin, [-side * 0.035, -0.317, 0.02], [0.018, 0.029, 0.019], side * 0.49, 6)
  return b.build('figure-sleeve')
}

/** 鞋底是独立的接触面，鞋帮和绑腿的转轴在踝骨。站立人物合并为一件。 */
export const ANKLE = 0.092, TOE = 0.17, HEEL = 0.078
export function buildLeg(materials: WorldMaterials, seed: number, look: FigureLook, walk: boolean) {
  const b = new GeoBuilder(materials, seed)
  const mid = (TOE - HEEL) / 2, radius = (TOE + HEEL) / 2
  loft(b, 0x292329, [[0.024, 0.069, radius, mid], [0, 0.066, radius, mid], [0, 0, 0, mid]])
  loft(b, 0xcbb494, [[0.034, 0.068, radius, mid], [0.024, 0.069, radius, mid]])
  loft(b, look.edge, [[0.124, 0.052, 0.059], [0.083, 0.062, 0.084, 0.014], [0.062, 0.066, 0.117, 0.046], [0.034, 0.068, radius, mid]])
  oval(b, look.dark, [0, 0.059, 0.122], [0.045, 0.018, 0.048])
  const boot = walk ? b.build('figure-shoe') : null
  const base = boot ? 0 : ANKLE
  loft(b, look.dark, [[base + 0.315, 0.062, 0.064], [base + 0.207, 0.061, 0.061], [base + 0.128, 0.049, 0.051], [base + 0.081, 0.046, 0.048], [base - 0.024, 0.047, 0.046]], 8)
  for (const y of [0.04, 0.073]) loft(b, look.trim, [[base + y + 0.013, 0.049, 0.051], [base + y, 0.049, 0.051]], 8)
  const shin = b.build(boot ? 'figure-shin' : 'figure-leg')
  if (!boot) return shin
  shin.position.y = ANKLE
  boot.add(shin)
  return boot
}

/** 同一组截面抽褶、收腰、翻出内衬。坐姿另裁膝面，不旋转直裙压进凳子。 */
export function buildSkirt(materials: WorldMaterials, seed: number, look: FigureLook, seated: boolean, walking: boolean) {
  const b = new GeoBuilder(materials, seed)
  const { waist, trim, robe, accent, dark, edge, worker } = look
  const hem = seated ? 0.455 : walking ? Math.max(0.256, look.hem) : look.hem
  const width = walking ? 0.323 : worker ? 0.267 : 0.301
  const depth = walking ? 0.345 : worker ? 0.228 : 0.252
  const rings: Ring[] = seated ? [
    [0.853, waist, 0.133], [0.79, 0.22, 0.19, 0.026], [0.749, 0.254, 0.302, 0.114],
    [0.682, 0.271, 0.33, 0.127], [0.554, 0.255, 0.284, 0.166],
  ] : [
    [0.853, waist, 0.133], [0.786, waist + 0.043, 0.173], [0.68, 0.237, 0.207],
    [0.539, width * 0.905, depth * 0.824], [0.41, width * 0.978, depth * 0.97],
  ]
  const z = seated ? 0.254 : 0, w = seated ? 0.248 : width, d = seated ? 0.181 : depth
  rings.push([hem + 0.061, w, d, z], [hem + 0.045, w, d, z], [hem + 0.012, w, d, z],
    [hem, w, d, z], [hem + 0.013, w - 0.012, d - 0.01, z])
  const rows = rings.map(([y, rx, rz, cz = 0]) => Array.from({ length: 32 }, (_, j): Point => {
    const a = j * TAU / 32
    const pleat = Math.min(1, (0.853 - y) * 2.8) * (j % 4 === 2 ? -0.017 : j % 4 === 0 ? 0.006 : 0)
    return [Math.sin(a) * (rx + pleat), y - 0.82 + pleat * 0.26, cz + Math.cos(a) * (rz + pleat)]
  }))
  // 将褶阴影、前襟与滚边染在相同的顶点上，动画时无漂移、无层间闪烁。
  patch(b, robe, rows, true)
  const skirt = b.build('figure-skirt')
  const mesh = skirt.children[0] as THREE.Mesh
  const geometry = mesh.geometry
  const { color, position } = geometry.attributes
  const dyes = [robe, dark, accent, trim, edge].map(c => new THREE.Color(c))
  const uv = new Float32Array(position.count * 2)
  const rowsN = rings.length, colsN = 32, bodyRows = rowsN - 5
  const vAt = (px: number) => 1 - px / 1024
  for (let i = 0; i < position.count; i++) {
    const col = i % colsN, row = Math.floor(i / colsN)
    const wave = (col / colsN * 2) % 2
    const u = wave <= 1 ? wave : 2 - wave
    let v: number
    if (row < bodyRows) v = vAt(392 + 304 * row / Math.max(1, bodyRows - 1))
    else if (row === bodyRows) v = vAt(713)
    else if (row === bodyRows + 1) v = vAt(875)
    else if (row === bodyRows + 2) v = vAt(875)
    else v = vAt(890)
    uv[i * 2] = u; uv[i * 2 + 1] = v
    const pleat = col % 4 === 2 ? 0.75 : col % 4 === 0 ? 1.1 : 0.97
    const shade = row < bodyRows ? pleat * (1 - row * 0.035)
      : row === bodyRows ? 0.84 : row === bodyRows + 1 ? 1.0 : row === bodyRows + 2 ? 1.13 : 0.72
    const dye = row < bodyRows ? 0 : row === bodyRows ? 2 : row === bodyRows + 1 ? 3 : row === bodyRows + 2 ? 4 : 1
    const c = dyes[dye]
    color.setXYZ(i, c.r * shade, c.g * shade, c.b * shade)
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  mesh.material = raiment(materials)
  if (walking) {
    // 两个相对形态只牵动膝下，腰封保持固定；每帧只更新权重。
    geometry.morphTargetsRelative = true
    geometry.morphAttributes.position = [-1, 1].map(side => {
      const delta = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3)
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), z = position.getZ(i)
        const weight = Math.max(0, Math.min(1, -position.getY(i) * 2.7 - 0.24))
        const lead = Math.max(0, Math.min(1, 0.5 + side * x * 4))
        const forward = z > 0 ? lead : 1 - lead
        delta.setXYZ(i, 0, (z > 0 ? 0.032 : 0.011) * weight * forward, z * 0.29 * weight * forward)
      }
      return delta
    })
    mesh.updateMorphTargets()
    geometry.computeBoundingSphere()
  }
  return skirt
}

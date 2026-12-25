import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import { Rng } from './noise'
import { TERRACE, TERRACE_STAIRS } from './district'
import { addMooringDetail, addQuayMasonry, addWatersideLife } from './watersideProps'

/**
 * 街市小件：摊棚、石灯笼、酒坛柴堆、幡旗、水井、灯笼串、驳岸与台地。
 * 全部走 GeoBuilder 合批，一个物件 1~3 个 draw call。
 */

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const cyl = (rt: number, rb: number, h: number, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg)

/** Five trade marks, drawn as simple stroke icons on a lacquered medallion. */
export type StallMark = 'fruit' | 'tea' | 'wine' | 'books' | 'flowers'
const stallGlyphs: Record<StallMark, number[][]> = {
  fruit: [
    [-2.4, 1.3, 0, 2.5], [0, 2.5, 2.4, 1.3], [2.4, 1.3, 3, -0.5], [3, -0.5, 2.2, -2.4],
    [2.2, -2.4, 0, -3.1], [0, -3.1, -2.2, -2.4], [-2.2, -2.4, -3, -0.5], [-3, -0.5, -2.4, 1.3],
    [0, 2.5, 0.5, 4], [0.5, 3.5, 2.6, 3.9], [2.6, 3.9, 1.2, 2.7],
  ],
  tea: [
    [-3.2, 1.2, 3.2, 1.2], [-3.2, 1.2, -2.4, -2.2], [-2.4, -2.2, 2.4, -2.2], [2.4, -2.2, 3.2, 1.2],
    [3.2, 0.6, 4.1, -0.2], [4.1, -0.2, 3.7, -1.6], [3.7, -1.6, 2.9, -1.2],
    [-1.4, 2.2, -0.8, 3.6], [0.2, 2.2, 0.8, 3.6],
  ],
  wine: [
    [-0.9, 4, 0.9, 4], [0.9, 4, 0.9, 1.6], [0.9, 1.6, 2.5, 0.4], [2.5, 0.4, 2.5, -3.5],
    [2.5, -3.5, -2.5, -3.5], [-2.5, -3.5, -2.5, 0.4], [-2.5, 0.4, -0.9, 1.6], [-0.9, 1.6, -0.9, 4],
    [-1.7, -0.5, 1.7, -0.5], [-1.7, -2.2, 1.7, -2.2],
  ],
  books: [
    [-3.2, 1.4, 3.2, 1.4], [-3.2, 0.2, 3.2, 0.2], [-3.2, -1.0, 3.2, -1.0], [-3.2, -2.2, 3.2, -2.2],
    [-2.3, 1.4, -2.3, -2.2], [2.6, -1.0, 2.6, -2.2], [0.2, -0.2, 2.4, -0.2],
  ],
  flowers: [
    [0, 0.6, 0, 4], [0, 0.6, 2.8, 1.8], [2.8, 1.8, 1.8, -2.2], [1.8, -2.2, -1.8, -2.2],
    [-1.8, -2.2, -2.8, 1.8], [-2.8, 1.8, 0, 0.6], [0, 0.6, 0, -3.8],
    [0, -2.2, 1.9, -3.0], [0, -1.4, -1.9, -2.4],
  ],
}

function addStallBeam(b: GeoBuilder, key: string, from: [number, number, number], to: [number, number, number], radius: number, color: number) {
  const a = new THREE.Vector3(...from), z = new THREE.Vector3(...to)
  const axis = new THREE.Vector3().subVectors(z, a)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize())
  const r = new THREE.Euler().setFromQuaternion(q)
  b.add(key, cyl(radius, radius, axis.length(), 6), { pos: [(a.x + z.x) / 2, (a.y + z.y) / 2, (a.z + z.z) / 2], rot: [r.x, r.y, r.z], color })
}

function stallCanopyPoint(u: number, t: number, width: number, frontZ: number, backZ: number, frontY: number, backY: number): [number, number, number] {
  const fold = Math.sin(t * Math.PI)
  return [(u - 0.5) * width, frontY + (backY - frontY) * t - 0.048 * fold * Math.sin(u * Math.PI * 4) ** 2, frontZ + (backZ - frontZ) * t]
}

function makeStallCanopy(width: number, frontZ: number, backZ: number, frontY: number, backY: number) {
  const cols = 16, rows = 6, positions: number[] = [], uvs: number[] = [], indices: number[] = []
  for (let j = 0; j <= rows; j += 1) for (let i = 0; i <= cols; i += 1) {
    const u = i / cols, t = j / rows, p = stallCanopyPoint(u, t, width, frontZ, backZ, frontY, backY)
    positions.push(...p); uvs.push(u, t)
  }
  for (let j = 0; j < rows; j += 1) for (let i = 0; i < cols; i += 1) {
    const a = j * (cols + 1) + i, n = a + cols + 1
    indices.push(a, a + 1, n, a + 1, n + 1, n)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(indices); g.computeVertexNormals()
  return g
}

function addStallSign(b: GeoBuilder, mark: StallMark, x: number, y: number, z: number, lacquer: number) {
  b.add('timber', cyl(0.012, 0.012, 0.37, 4), { pos: [x, y + 0.335, z], color: 0x60432a })
  b.add('timber', cyl(0.205, 0.205, 0.048, 8).rotateX(Math.PI / 2), { pos: [x, y, z], color: 0x583b29 })
  b.add('solid', new THREE.CircleGeometry(0.192, 8, Math.PI / 8), { pos: [x, y, z + 0.027], color: 0xd0ae68, jitter: 0, groundAo: false })
  b.add('solid', new THREE.CircleGeometry(0.174, 8, Math.PI / 8), { pos: [x, y, z + 0.031], color: lacquer, jitter: 0, groundAo: false })
  b.add('solid', new THREE.TorusGeometry(0.176, 0.009, 3, 8), { pos: [x, y, z + 0.034], color: 0xf0d58b, jitter: 0, groundAo: false })
  for (const [ax, ay, bx, by] of stallGlyphs[mark]) {
    const length = Math.hypot(bx - ax, by - ay) * 0.027
    b.add('solid', new THREE.PlaneGeometry(length, 0.022), { pos: [x + (ax + bx) * 0.0135, y + (ay + by) * 0.0135, z + 0.041], rot: [0, 0, Math.atan2(by - ay, bx - ax)], color: 0xffedc0, jitter: 0, groundAo: false })
  }
}

/** 竹木布棚：局部 +z 朝客，前台紧凑，后部保留 z=-0.85 摊主站位。 */
export function buildStall(materials: WorldMaterials, seed: number, role: 'shop' | 'wayfarers' = 'shop'): { group: THREE.Group; lanterns: [number, number, number][]; halfWidth: number; halfDepth: number } {
  const b = new GeoBuilder(materials, seed)
  const rng = new Rng(seed * 31 + 7)
  const W = rng.range(2.66, 2.82), frontZ = 0.78, backZ = -0.80
  const frontY = rng.range(2.33, 2.47), backY = frontY + rng.range(0.34, 0.46)
  const kinds: StallMark[] = ['fruit', 'tea', 'wine', 'books', 'flowers']
  const mark = kinds[((Math.trunc(seed) % kinds.length) + kinds.length) % kinds.length]
  const accents: Record<StallMark, number> = { fruit: 0xa54b35, tea: 0x49684e, wine: 0x74392c, books: 0x36565c, flowers: 0x6b5773 }
  const accent = accents[mark], bamboo = rng.pick([0x8a9460, 0x7a8a52, 0x6e7a4c])
  const canopyTint = rng.pick([0xe9efcf, 0xf0e4bd, 0xd8e9d4, 0xe8dac6])
  const halfWidth = W / 2 + 0.065, halfDepth = 0.865

  // 四根落地竹柱、前后檐梁与斜椽在檐口处连接。
  for (const sx of [-1, 1]) for (const front of [true, false]) {
    const x = sx * W / 2, z = front ? frontZ : backZ, top = front ? frontY : backY
    b.add('solid', cyl(0.043, 0.06, top + 0.04, 6), { pos: [x, (top + 0.04) / 2, z], color: bamboo })
    for (const y of [0.46, 1.08, top - 0.09]) b.add('solid', cyl(0.06, 0.06, 0.042, 6), { pos: [x, y, z], color: 0xc1a067 })
  }
  b.add('timber', cyl(0.052, 0.052, W + 0.1, 8), { pos: [0, frontY, frontZ], rot: [0, 0, Math.PI / 2], color: bamboo })
  b.add('timber', cyl(0.052, 0.052, W + 0.1, 8), { pos: [0, backY, backZ], rot: [0, 0, Math.PI / 2], color: bamboo })
  for (let i = 0; i < 5; i += 1) {
    const x = (i / 4 - 0.5) * W
    addStallBeam(b, 'timber', [x, frontY, frontZ], [x, backY, backZ], 0.03, i === 2 ? 0x5c6640 : bamboo)
  }

  // 坡布有轻微下垂和褶皱，包边沿着布面起伏。
  const aw = W + 0.32, fz = frontZ + 0.26, bz = backZ - 0.26
  const drop = (backY - frontY) * 0.26 / (frontZ - backZ)
  const clothFront = frontY + 0.062 - drop, clothBack = backY + 0.062 + drop
  b.add('clothTeal', makeStallCanopy(aw, fz, bz, clothFront, clothBack), { color: canopyTint, jitter: 0 })
  for (const [y, z] of [[clothFront, fz], [clothBack, bz]]) {

    b.add('solid', cyl(0.022, 0.022, aw, 6), { pos: [0, y, z], rot: [0, 0, Math.PI / 2], color: 0xe7d5a0 })
  }
  for (const u of [0, 1]) {
    const pts = Array.from({ length: 9 }, (_, i) => new THREE.Vector3(...stallCanopyPoint(u, i / 8, aw, fz, bz, clothFront, clothBack)))
    b.add('solid', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.02, 4, false), { color: 0xe7d5a0, jitter: 0 })
  }

  // 临客垂幔用红布和金色滚边，波浪下摆配三枚小穗。
  const vw = W + 0.1, vh = 0.34, valance = new THREE.PlaneGeometry(vw, vh, 24, 1)
  const vp = valance.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < vp.count; i += 1) {
    const x = vp.getX(i), phase = x / vw * Math.PI * 8
    if (vp.getY(i) < 0) vp.setY(i, -0.17 + 0.045 * Math.cos(phase))
    vp.setZ(i, 0.012 * Math.sin(phase))
  }
  valance.computeVertexNormals()
  b.add('cloth', valance, { pos: [0, frontY - 0.15, frontZ + 0.045], color: 0xe9d9ba, jitter: 0 })
  const hem = Array.from({ length: 25 }, (_, i) => {
    const x = (i / 24 - 0.5) * vw, phase = x / vw * Math.PI * 8
    return new THREE.Vector3(x, frontY - 0.15 - 0.17 + 0.045 * Math.cos(phase), frontZ + 0.05 + 0.012 * Math.sin(phase))
  })
  b.add('solid', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hem), 24, 0.011, 4, false), { color: 0xe2bd68, jitter: 0 })
  for (const x of [-W * 0.30, 0, W * 0.30]) {
    b.add('cloth', cyl(0.012, 0.008, 0.17, 4), { pos: [x, frontY - 0.37, frontZ + 0.06], color: 0xe9d9ba })
    b.add('solid', new THREE.ConeGeometry(0.03, 0.065, 5), { pos: [x, frontY - 0.487, frontZ + 0.06], color: accent })
  }

  // 前侧高处的行当牌，笔画与漆面直接合入共享材质桶。
  const signSide = role === 'wayfarers' ? 1 : rng.sign(), signX = signSide * (W / 2 - 0.30)

  if (role === 'shop') addStallSign(b, mark, signX, frontY - 0.52, frontZ, accent)

  // 木框柜台在 +z 前侧，结构最大深度约 0.79，摊主后侧保持畅通。
  const cw = W * 0.91, cd = 0.62, cz = 0.44, cf = cz + cd / 2, panelW = cw / 3 - 0.07
  b.add('timber', box(cw, 0.10, cd), { pos: [0, 0.88, cz], color: 0xffedc9 })
  for (let i = 0; i < 3; i += 1) {
    const x = (i - 1) * cw / 3
    b.add('timber', box(panelW, 0.60, 0.04), { pos: [x, 0.46, cf - 0.065], color: i === 1 ? 0xf0d6ae : 0xe5c18f })
    for (const angle of [-0.56, 0.56]) b.add('solid', box(panelW * 0.56, 0.018, 0.014), { pos: [x, 0.46, cf - 0.038], rot: [0, 0, angle], color: 0xb28a52, jitter: 0 })
    b.add('solid', new THREE.CircleGeometry(0.025, 6), { pos: [x, 0.46, cf - 0.025], color: 0xe0bb69, jitter: 0 })
  }
  for (const sx of [-1, 1]) for (const z of [cz - cd / 2 + 0.055, cf - 0.05]) b.add('timber', box(0.09, 0.84, 0.09), { pos: [sx * (cw / 2 - 0.045), 0.42, z], color: 0x76502f })
  b.add('timber', box(cw, 0.07, 0.075), { pos: [0, 0.14, cf - 0.015], color: 0x6b4a30 })
  b.add('timber', box(cw, 0.07, 0.075), { pos: [0, 0.80, cf - 0.015], color: 0x6b4a30 })
  for (let i = 0; i <= 3; i += 1) b.add('timber', box(0.065, 0.65, 0.075), { pos: [(i - 1.5) * cw / 3, 0.46, cf - 0.015], color: 0x6b4a30 })

  const dx = [-cw * 0.31, 0, cw * 0.31]
  if (role === 'shop') dx.forEach(x => b.add('timber', box(0.61, 0.04, 0.56), { pos: [x, 0.95, cz], color: 0xffdaa3 }))
  if (role === 'wayfarers') {
    // 撤下货盘，铺一条压金边的缎面案毡，给笔尖和名册留出高度。
    b.add('solid', box(cw - 0.06, 0.006, 0.59), { pos: [0, 0.933, cz], color: 0x224949 })
    for (const z of [0.17, 0.71]) b.add('solid', box(cw - 0.09, 0.003, 0.01), { pos: [0, 0.937, z], color: 0xd7b272 })
  } else if (mark === 'fruit') {
    const fruit = [0xc85642, 0xe4a344, 0x80a84d, 0xd8bd61]
    dx.forEach((x, i) => {
      b.add('timber', cyl(0.19, 0.22, 0.13, 8), { pos: [x, 1.035, cz], color: 0xffd897 })
      b.add('timber', new THREE.TorusGeometry(0.19, 0.012, 3, 8), { pos: [x, 1.10, cz], rot: [Math.PI / 2, 0, 0], color: 0xb9975c })
      for (const [ox, oz, k] of [[-0.085, -0.072, 0], [0.085, -0.072, 1], [-0.085, 0.072, 2], [0.085, 0.072, 3]] as [number, number, number][]) b.add('solid', new THREE.SphereGeometry(0.065, 7, 5), { pos: [x + ox, 1.164, cz + oz], color: fruit[(i + k) % fruit.length] })
      b.add('leaf', new THREE.IcosahedronGeometry(0.03, 0), { pos: [x + 0.085, 1.226, cz + 0.072], scale: [1.2, 0.4, 0.7], color: 0x608448 })
    })
  } else if (mark === 'tea') {
    dx.forEach((x, i) => {
      b.add('solid', cyl(0.12, 0.15, 0.255, 8), { pos: [x, 1.0975, cz - 0.035], color: [0x7f9074, 0x9b7950, 0x6c7864][i] })
      b.add('timber', cyl(0.12, 0.12, 0.03, 8), { pos: [x, 1.24, cz - 0.035], color: 0x8a6440 })
      b.add('solid', cyl(0.022, 0.022, 0.07, 6), { pos: [x, 1.29, cz - 0.035], color: 0xbda47b })
      b.add('solid', new THREE.TorusGeometry(0.068, 0.011, 4, 8, Math.PI * 1.5), { pos: [x - 0.15, 1.12, cz - 0.035], color: 0x9a7950 })
      addStallBeam(b, 'solid', [x + 0.10, 1.14, cz], [x + 0.22, 1.19, cz + 0.01], 0.023, 0x8a6440)
      b.add('solid', cyl(0.058, 0.065, 0.09, 8), { pos: [x, 1.015, cz + 0.23], color: 0xbda47b })
      b.add('solid', new THREE.TorusGeometry(0.06, 0.009, 3, 8), { pos: [x, 1.06, cz + 0.23], rot: [Math.PI / 2, 0, 0], color: 0xe1d0a6 })

    })
  } else if (mark === 'wine') {
    dx.forEach((x, i) => {
      b.add('solid', new THREE.SphereGeometry(1, 8, 6), { pos: [x, 1.13, cz], scale: [0.15, 0.16, 0.14], color: [0x9b6544, 0x788779, 0xb69b6c][i] })
      b.add('solid', cyl(0.058, 0.078, 0.11, 7), { pos: [x, 1.28, cz], color: 0x8c6946 })
      b.add('timber', cyl(0.085, 0.085, 0.03, 8), { pos: [x, 1.35, cz], color: 0xb18a4d })
      b.add('solid', new THREE.TorusGeometry(0.143, 0.01, 3, 8), { pos: [x, 1.13, cz], rot: [Math.PI / 2, 0, 0], color: 0xc49b5c })
      b.add('solid', new THREE.PlaneGeometry(0.085, 0.07), { pos: [x, 1.13, cz + 0.143], color: 0xe5d3ac, jitter: 0 })
      b.add('solid', new THREE.PlaneGeometry(0.035, 0.035), { pos: [x, 1.13, cz + 0.155], rot: [0, 0, Math.PI / 4], color: accent, jitter: 0 })
    })
  } else if (mark === 'books') {
    const covers = [0x8c3f32, 0x315b59, 0xa2834e]
    dx.forEach((x, i) => {
      for (let level = 0; level < i + 2; level += 1) {
        const y = 1.017 + level * 0.094, bx = x + (level ? 0.02 : -0.02), bz = cz + level * 0.02, rot = (i - 1) * 0.06 + level * 0.10
        b.add('solid', box(0.38, 0.066, 0.28), { pos: [bx, y, bz], rot: [0, rot, 0], color: 0xe1d4b8, jitter: 0 })
        b.add('solid', box(0.43, 0.014, 0.32), { pos: [bx, y - 0.04, bz], rot: [0, rot, 0], color: covers[(i + level) % 3] })
        b.add('solid', box(0.43, 0.014, 0.32), { pos: [bx, y + 0.04, bz], rot: [0, rot, 0], color: covers[(i + level) % 3] })
      }
    })
  } else {
    const blooms = [0xd86a52, 0xe7b34d, 0xd28aa4, 0xf0d7a0]
    dx.forEach((x, i) => {
      b.add('solid', new THREE.SphereGeometry(1, 8, 6), { pos: [x, 1.06, cz], scale: [0.12, 0.09, 0.11], color: [0x8b6544, 0x728478, 0x987456][i] })
      b.add('solid', cyl(0.052, 0.06, 0.12, 7), { pos: [x, 1.16, cz], color: 0x9e8056 })
      b.add('timber', new THREE.TorusGeometry(0.055, 0.008, 3, 8), { pos: [x, 1.22, cz], rot: [Math.PI / 2, 0, 0], color: 0xbda367 })
      for (let k = 0; k < 3; k += 1) {
        const ox = (k - 1) * 0.09, oz = k === 1 ? 0.035 : -0.035, top = 1.38 + ((i + k) % 2) * 0.045
        addStallBeam(b, 'solid', [x + ox * 0.3, 1.20, cz + oz * 0.3], [x + ox, top, cz + oz], 0.007, 0x567442)
        b.add('leaf', new THREE.IcosahedronGeometry(0.038, 0), { pos: [x + ox * 0.62, 1.29, cz + oz * 0.6], scale: [1.35, 0.42, 0.68], color: 0x68884a })
        b.add('leaf', new THREE.IcosahedronGeometry(0.052, 0), { pos: [x + ox, top, cz + oz], color: blooms[(i + k) % blooms.length] })
      }
    })
  }

  // 暖灯挂在后檐下方，保留灯罩、木盖、灯骨与流苏。
  const lx = -signSide * W * 0.32, ly = frontY - 0.52, lz = frontZ - 0.07
  addStallBeam(b, 'solid', [lx, frontY, frontZ], [lx, ly + 0.19, lz], 0.012, 0x593725)
  b.add('lanternPaper', new THREE.SphereGeometry(0.15, 9, 7), { pos: [lx, ly, lz], scale: [1, 1.16, 1], color: 0xf0a253, groundAo: false })
  b.add('solid', cyl(0.074, 0.074, 0.04, 6), { pos: [lx, ly + 0.18, lz], color: 0x2a2118, groundAo: false })
  b.add('solid', cyl(0.06, 0.06, 0.035, 6), { pos: [lx, ly - 0.18, lz], color: 0x2a2118, groundAo: false })
  for (let k = 0; k < 4; k += 1) {
    const a = k * Math.PI / 2 + 0.3
    b.add('solid', box(0.012, 0.25, 0.012), { pos: [lx + Math.cos(a) * 0.145, ly, lz + Math.sin(a) * 0.145], rot: [0, -a, 0], color: 0x3a2a1e, groundAo: false })
  }
  b.add('solid', new THREE.ConeGeometry(0.03, 0.13, 4), { pos: [lx, ly - 0.275, lz], rot: [Math.PI, 0, 0], color: 0xa8452f, groundAo: false })
  return { group: b.build('stall'), lanterns: [[lx, ly, lz]], halfWidth, halfDepth }
}



/** 桥头灯杆：石墩 + 木杆 + 横挑 + 绳 + 灯笼（有明确受力结构的挂灯） */
export function buildBridgeLamp(materials: WorldMaterials, seed = 1): THREE.Group {
  const b = new GeoBuilder(materials, seed)
  const refined = typeof location === 'undefined' || new URLSearchParams(location.search).get('finish') !== 'legacy'
  if (!refined) {
    b.add('ground', box(0.44, 0.26, 0.44), { pos: [0, 0.13, 0], color: 0x9c9688 })
    b.add('ground', box(0.3, 0.12, 0.3), { pos: [0, 0.32, 0], color: 0xc9c2b1 })
    b.add('timber', cyl(0.075, 0.1, 3.5, 8), { pos: [0, 2.02, 0], color: 0x6b4a30 })
    b.add('solid', cyl(0.11, 0.11, 0.1, 8), { pos: [0, 0.42, 0], color: 0x4a4034 })
    // 横挑（朝街道一侧）
    b.add('timber', box(1.0, 0.09, 0.09), { pos: [0.42, 3.62, 0], color: 0x5a3f28 })
    b.add('solid', box(0.07, 0.55, 0.07), { pos: [0.16, 3.36, 0], rot: [0, 0, -0.62], color: 0x5a3f28 })
    // 绳 + 灯笼
    b.add('timber', cyl(0.014, 0.014, 0.34, 4), { pos: [0.8, 3.45, 0], color: 0x2a2118, groundAo: false })
    b.add('lanternPaper', new THREE.SphereGeometry(0.24, 12, 9), { pos: [0.8, 3.08, 0], scale: [1, 1.16, 1], color: 0xf0a253, groundAo: false })
    b.add('timber', cyl(0.09, 0.09, 0.08, 6), { pos: [0.8, 3.36, 0], color: 0x2a2118 })
    b.add('timber', cyl(0.07, 0.07, 0.07, 6), { pos: [0.8, 2.8, 0], color: 0x2a2118 })
    // 暗色竹骨 + 腰箍 + 流苏
    for (let k = 0; k < 4; k += 1) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4
      b.add('solid', box(0.014, 0.36, 0.014), { pos: [0.8 + Math.cos(a) * 0.232, 3.08, Math.sin(a) * 0.232], rot: [0, -a, 0], color: 0x2a2118, groundAo: false })
    }
    b.add('solid', new THREE.TorusGeometry(0.242, 0.011, 4, 12), { pos: [0.8, 3.08, 0], rot: [Math.PI / 2, 0, 0], color: 0x3a2a1e, groundAo: false })
    b.add('solid', new THREE.ConeGeometry(0.042, 0.18, 4), { pos: [0.8, 2.7, 0], rot: [Math.PI, 0, 0], color: 0xa8452f, groundAo: false })
    // 杆顶的小瓦帽
    b.add('solid', new THREE.ConeGeometry(0.16, 0.16, 6), { pos: [0, 3.88, 0], color: 0x47596e })
    return b.build('bridge-lamp')
  }

  const turn = (points: number[][], sides = 8) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides)
  // 石墩、收分木杆和铜箍。小铜件仍由原有 solid 桶的顶点色描金。
  const brass = 0xc19b5c, ink = 0x38271e
  b.add('ground', turn([[0.205, 0], [0.22, 0.026], [0.22, 0.16], [0.182, 0.21], [0.164, 0.275], [0.108, 0.3]]), { color: 0xa5a395, jitter: 0.018 })
  b.add('solid', turn([[0.122, 0.28], [0.125, 0.33], [0.109, 0.37], [0.109, 0.45], [0.09, 0.464]]), { color: 0x786044 })
  b.add('timber', turn([[0.1, 0.41], [0.086, 1.96], [0.075, 3.79]], 12), { color: 0x855736, jitter: 0.009 })
  for (const [r, y] of [[0.112, 0.434], [0.086, 3.178], [0.085, 3.71]]) {
    b.add('solid', new THREE.CylinderGeometry(r, r, 0.036, 10, 1, true), { pos: [0, y, 0], color: brass })
  }

  // 穿榫横挑，雀替透雕开光，圆销收住起翘的梢头。
  const chamfer = (length: number, height: number, depth: number, cut: number) => {
    const h = height / 2, d = depth / 2
    const shape = new THREE.Shape()
    shape.moveTo(-d + cut, -h).lineTo(d - cut, -h).lineTo(d, -h + cut).lineTo(d, h - cut)
    shape.lineTo(d - cut, h).lineTo(-d + cut, h).lineTo(-d, h - cut).lineTo(-d, -h + cut).closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2).rotateY(Math.PI / 2)
  }
  b.add('timber', chamfer(1, 0.09, 0.09, 0.018), { pos: [0.42, 3.62, 0], color: 0x60412b, jitter: 0.022 })
  b.add('solid', chamfer(0.82, 0.027, 0.058, 0.008), { pos: [0.405, 3.674, 0], color: 0x805939, jitter: 0.025 })
  const corbel = new THREE.Shape()
  corbel.moveTo(0.022, 3.155)
  corbel.quadraticCurveTo(0.056, 3.325, 0.08, 3.566)
  corbel.lineTo(0.54, 3.566)
  corbel.quadraticCurveTo(0.45, 3.52, 0.345, 3.458)
  corbel.quadraticCurveTo(0.21, 3.375, 0.105, 3.18)
  corbel.lineTo(0.022, 3.155)
  const cutout = new THREE.Path()
  cutout.absarc(0.24, 3.444, 0.031, 0, Math.PI * 2, true)
  corbel.holes.push(cutout)
  const corbelGeo = new THREE.ExtrudeGeometry(corbel, { depth: 0.064, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelSegments: 1, curveSegments: 4 })
  b.add('solid', corbelGeo.translate(0, 0, -0.032), { color: 0x68472e, jitter: 0.022 })
  b.add('solid', new THREE.CylinderGeometry(0.056, 0.056, 0.064, 8).rotateZ(Math.PI / 2), { pos: [0.872, 3.62, 0], color: 0xb08b55, jitter: 0.03 })
  b.add('solid', new THREE.ConeGeometry(0.043, 0.142, 6), { pos: [0.956, 3.664, 0], rot: [0, 0, -1.08], color: 0x815737, jitter: 0.025 })
  b.add('solid', new THREE.SphereGeometry(0.023, 6, 3), { pos: [1.013, 3.691, 0], color: 0xc7a15c, jitter: 0.025, groundAo: false })

  const cx = 0.8, cy = 3.08
  b.add('solid', new THREE.TorusGeometry(0.032, 0.009, 3, 8), { pos: [cx, 3.548, 0], color: brass })
  b.add('solid', cyl(0.012, 0.012, 0.153, 5), { pos: [cx, 3.454, 0], color: ink })

  // 纸面与窄竹骨沿同一条母线旋出，罩口由上下木盖封住。
  const ribs = [[0.086, -0.255], [0.17, -0.224], [0.221, -0.166], [0.241, -0.082],
    [0.241, 0.082], [0.221, 0.166], [0.17, 0.224], [0.086, 0.255]]
  b.add('lanternPaper', turn(ribs, 12), { pos: [cx, cy, 0], color: 0xf0a253, jitter: 0, groundAo: false })
  const profile = ribs.map(([r, y]) => new THREE.Vector2(r + 0.004, y))
  for (let k = 0; k < 6; k++) {
    const bone = new THREE.LatheGeometry(profile, 1, (k + 0.5) * Math.PI / 3 - 0.036, 0.072)
    b.add('solid', bone, { pos: [cx, cy, 0], color: ink, jitter: 0 })
  }
  b.add('solid', new THREE.CylinderGeometry(0.245, 0.245, 0.016, 12, 1, true), { pos: [cx, cy, 0], color: 0x73432a })
  for (const s of [-1, 1]) {
    const cap = turn([[0.107, 0.242], [0.111, 0.266], [0.052, 0.293], [0.011, 0.311]], 10)
    if (s < 0) cap.rotateX(Math.PI)
    b.add('timber', cap, { pos: [cx, cy, 0], color: 0x583426 })
  }
  b.add('solid', new THREE.OctahedronGeometry(0.039), { pos: [cx, 2.749, 0], color: brass })
  b.add('solid', turn([[0.002, 2.61], [0.044, 2.6], [0.049, 2.62], [0.031, 2.702], [0.012, 2.724]]), { pos: [cx, 0, 0], color: 0xb23d28 })
  b.add('solid', turn([[0.072, 3.74], [0.162, 3.793], [0.166, 3.822], [0.086, 3.85], [0.018, 3.919]]), { color: 0x455a62 })
  b.add('solid', new THREE.SphereGeometry(0.027, 8, 4), { pos: [0, 3.933, 0], color: brass })
  return b.build('bridge-lamp')
}

/** 石灯笼：夜间沿街形成光的节奏 */
export function buildStoneLantern(materials: WorldMaterials, seed = 1): THREE.Group {
  const b = new GeoBuilder(materials, seed)
  const refined = typeof location === 'undefined' || new URLSearchParams(location.search).get('finish') !== 'legacy'
  if (!refined) {
    b.add('ground', box(0.66, 0.26, 0.66), { pos: [0, 0.13, 0], color: 0xa8a294 })
    b.add('ground', cyl(0.13, 0.19, 1.02, 8), { pos: [0, 0.72, 0], color: 0x9c968a })
    b.add('ground', box(0.56, 0.13, 0.56), { pos: [0, 1.29, 0], color: 0xaeaa9c })
    b.add('lanternPaper', box(0.34, 0.42, 0.34), { pos: [0, 1.56, 0], color: 0xffb45c })
    b.add('solid', box(0.5, 0.1, 0.5), { pos: [0, 1.81, 0], color: 0x8f8a7e })
    b.add('solid', new THREE.ConeGeometry(0.42, 0.36, 4), { pos: [0, 2.0, 0], rot: [0, Math.PI / 4, 0], color: 0x7f7a70 })
    b.add('metal', new THREE.SphereGeometry(0.06, 8, 6), { pos: [0, 2.24, 0], color: 0xd8b25a })
    return b.build('stone-lantern')
  }

  // 仅保留可见剖面，接缝藏进上下构件。八边底座直径 0.66m，灯室六角。
  const turn = (points: number[][], sides = 8) => new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)), sides, sides === 6 ? Math.PI / 6 : 0,
  )
  const stone = 0x999d92, pale = 0xbcb7a5, bronze = 0xc39b56
  b.add('ground', turn([[0.318, 0], [0.33, 0.028], [0.33, 0.156], [0.292, 0.196], [0.228, 0.196], [0.226, 0.241], [0.165, 0.301]]), { color: stone, jitter: 0.02 })
  b.add('ground', turn([[0.182, 0.278], [0.148, 0.398], [0.107, 0.87], [0.133, 1.09], [0.164, 1.14], [0.164, 1.189], [0.228, 1.24]]), { color: pale, jitter: 0.014 })
  // 仰莲以四片斜面共用一条凸脊，瓣根与瓣尖分别沉入台座、柱身。
  const petals: number[] = []
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * Math.PI / 4, s = Math.sin(a), c = Math.cos(a)
    const point = (x: number, y: number, r: number) => [x * c + r * s, y, r * c - x * s]
    const tip = point(0, 0.446, 0.125), foot = point(0, 0.205, 0.201), mid = point(0, 0.299, 0.231)
    const left = point(-0.065, 0.269, 0.17), right = point(0.065, 0.269, 0.17)
    petals.push(...foot, ...right, ...mid, ...right, ...tip, ...mid, ...tip, ...left, ...mid, ...left, ...foot, ...mid)
  }
  const lotus = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(petals, 3))
  b.add('ground', lotus, { color: 0xc3bda7, jitter: 0.018 })
  b.add('ground', turn([[0.198, 1.219], [0.262, 1.255], [0.262, 1.312], [0.236, 1.355], [0.168, 1.355]], 6), { color: stone })

  // 鼓纸、压花和石棂按同一内切六边形布置，灯心维持在局部 y=1.56。
  const pane = new THREE.PlaneGeometry(0.205, 0.414, 2, 2)
  pane.attributes.position.setZ(4, 0.009)
  pane.computeVertexNormals()
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3, sx = Math.sin(a), cz = Math.cos(a)
    b.add('lanternPaper', pane.clone(), { pos: [sx * 0.179, 1.56, cz * 0.179], rot: [0, a, 0], color: 0xffb45c, jitter: 0, groundAo: false })
    b.add('metal', new THREE.RingGeometry(0.049, 0.065, 4), { pos: [sx * 0.192, 1.56, cz * 0.192], rot: [0, a, 0], color: bronze })
    const corner = a + Math.PI / 6
    b.add('solid', new THREE.CylinderGeometry(0.023, 0.029, 0.416, 5, 1, true), { pos: [0.206 * Math.sin(corner), 1.56, 0.206 * Math.cos(corner)], color: 0x756e60 })
  }
  b.add('ground', turn([[0.161, 1.763], [0.239, 1.763], [0.25, 1.788], [0.236, 1.837]], 6), { color: pale })

  // 从檐底绕过滴水连续收到宝顶。每面在边心多采一点，让六角扬起而檐中下垂。
  const rings = [[0.21, 1.812, 0], [0.311, 1.814, 0.065], [0.326, 1.853, 0.079],
    [0.218, 1.921, 0.032], [0.116, 2.008, 0.009], [0.038, 2.152, 0]]
  const positions: number[] = [], indices: number[] = []
  for (const [r, y, lift] of rings) {
    const start = positions.length / 3
    for (let i = 0; i < 12; i++) {
      const a = Math.PI / 6 + i * Math.PI / 6, mid = i % 2 === 1
      const radius = mid ? r * Math.cos(Math.PI / 6) : r
      positions.push(radius * Math.sin(a), y + (mid ? 0 : lift), radius * Math.cos(a))
      if (!start) continue
      const p = start + i, q = start + (i + 1) % 12
      indices.push(p - 12, q - 12, p, q - 12, q, p)
    }
  }
  const roof = new THREE.BufferGeometry()
  roof.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  roof.setIndex(indices)
  roof.computeVertexNormals()
  b.add('solid', roof, { color: 0x50676b, jitter: 0.012 })
  b.add('metal', turn([[0.029, 2.122], [0.064, 2.159], [0.035, 2.181], [0.058, 2.219], [0.044, 2.262], [0.002, 2.3]]), { color: bronze, jitter: 0.01 })
  return b.build('stone-lantern')
}

/** 杂物：酒坛、木箱、柴堆、水缸 */
export function buildClutter(materials: WorldMaterials, seed: number): THREE.Group {
  const b = new GeoBuilder(materials, seed)
  const rng = new Rng(seed * 17 + 3)
  const n = rng.int(3, 5)
  for (let i = 0; i < n; i += 1) {
    const x = rng.range(-0.8, 0.8)
    const z = rng.range(-0.55, 0.55)
    const kind = rng.int(0, 3)
    if (kind === 0) {
      b.add('solid', cyl(0.25, 0.18, 0.52, 9), { pos: [x, 0.26, z], color: 0x8a5a3c })
      b.add('solid', cyl(0.2, 0.2, 0.08, 9), { pos: [x, 0.54, z], color: 0xb8a888 })
    } else if (kind === 1) {
      const rot = rng.range(0, 1.2)
      b.add('timber', box(0.52, 0.42, 0.46), { pos: [x, 0.21, z], rot: [0, rot, 0], color: 0x9a7248 })
      b.add('solid', box(0.52, 0.06, 0.46), { pos: [x, 0.44, z], rot: [0, rot, 0], color: 0x6f4f30 })
    } else if (kind === 2) {
      for (let k = 0; k < 4; k += 1) {
        b.add('solid', cyl(0.07, 0.07, 0.94, 5), { pos: [x + k * 0.1, 0.13 + (k % 2) * 0.1, z], rot: [0, 0, Math.PI / 2], color: 0x6b4a30 })
      }
    } else {
      b.add('solid', cyl(0.32, 0.25, 0.56, 10), { pos: [x, 0.28, z], color: 0x6f7f72 })
      b.add('solid', cyl(0.29, 0.29, 0.05, 10), { pos: [x, 0.56, z], color: 0x4a5a54 })
    }
  }
  return b.build('clutter')
}

/** 幡旗：布面在风里飘 */
export function buildBanner(materials: WorldMaterials, color = 0xc4443a, height = 5.5): THREE.Group {
  const b = new GeoBuilder(materials, 555)
  b.add('timber', cyl(0.055, 0.075, height, 6), { pos: [0, height / 2, 0], color: 0x6b4a30 })
  b.add('metal', new THREE.SphereGeometry(0.09, 8, 6), { pos: [0, height + 0.05, 0], color: 0xd8b25a })
  b.add('solid', box(0.9, 0.05, 0.05), { pos: [0.45, height - 0.18, 0], color: 0x6b4a30 })
  const geo = new THREE.PlaneGeometry(0.86, 2.3, 6, 4)
  const pos = geo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    pos.setZ(i, Math.sin(x * 4 + y * 2) * 0.13)
  }
  geo.computeVertexNormals()
  b.add('cloth', geo, { pos: [0.45, height - 1.4, 0], color })
  return b.build('banner')
}

/** 水井 */
export function buildWell(materials: WorldMaterials): THREE.Group {
  const b = new GeoBuilder(materials, 88)
  b.add('ground', new THREE.CylinderGeometry(1.05, 1.15, 0.8, 12), { pos: [0, 0.4, 0], color: 0xa8a294 })
  b.add('ground', new THREE.TorusGeometry(1.02, 0.1, 6, 16), { pos: [0, 0.8, 0], rot: [Math.PI / 2, 0, 0], color: 0xbab4a4 })
  b.add('solid', cyl(0.9, 0.9, 0.06, 12), { pos: [0, 0.74, 0], color: 0x22303a })
  for (const sign of [1, -1]) {
    b.add('timber', box(0.12, 2.0, 0.12), { pos: [sign * 0.85, 1.6, 0], color: 0x6b4a30 })
  }
  b.add('timber', box(2.0, 0.14, 0.14), { pos: [0, 2.55, 0], color: 0x7a5436 })
  b.add('timber', cyl(0.06, 0.06, 1.9, 6), { pos: [0, 2.5, 0], rot: [0, 0, Math.PI / 2], color: 0x5a3f28 })
  b.add('solid', cyl(0.02, 0.02, 0.7, 4), { pos: [0.5, 2.2, 0], color: 0x3a2a1a })
  b.add('timber', cyl(0.16, 0.13, 0.26, 8), { pos: [0.5, 1.78, 0], color: 0x8a6440 })
  return b.build('well')
}

/** 横跨河面的灯笼串：夜里最抓眼的一条暖光带 */
export function buildLanternString(materials: WorldMaterials, length: number, count = 11): { group: THREE.Group; points: [number, number, number][] } {
  const b = new GeoBuilder(materials, 1234)
  const points: [number, number, number][] = []
  const sag = 1.15
  for (let i = 0; i < count; i += 1) {
    const t0 = i / count
    const t1 = (i + 1) / count
    const y0 = -Math.sin(t0 * Math.PI) * sag
    const y1 = -Math.sin(t1 * Math.PI) * sag
    const len = Math.hypot((t1 - t0) * length, y1 - y0) * 1.02
    b.add('solid', box(len, 0.04, 0.04), { pos: [((t0 + t1) / 2) * length - length / 2, (y0 + y1) / 2, 0], rot: [0, 0, Math.atan2(y1 - y0, (t1 - t0) * length)], color: 0x2a2118 })
  }
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count
    const x = t * length - length / 2
    const y = -Math.sin(t * Math.PI) * sag - 0.36
    b.add('lanternPaper', new THREE.SphereGeometry(0.21, 10, 8), { pos: [x, y, 0], scale: [1, 0.82, 1], color: i % 2 === 0 ? 0xffb45c : 0xff6a4a, groundAo: false })
    b.add('solid', cyl(0.03, 0.03, 0.18, 4), { pos: [x, y + 0.21, 0], color: 0x2a2118 })
    b.add('solid', cyl(0.075, 0.075, 0.035, 6), { pos: [x, y + 0.175, 0], color: 0x2a2118, groundAo: false })
    b.add('solid', cyl(0.06, 0.06, 0.03, 6), { pos: [x, y - 0.175, 0], color: 0x2a2118, groundAo: false })
    for (let k = 0; k < 4; k += 1) {
      const a = (k / 4) * Math.PI * 2 + 0.35
      b.add('solid', box(0.011, 0.25, 0.011), { pos: [x + Math.cos(a) * 0.198, y, Math.sin(a) * 0.198], rot: [0, -a, 0], color: 0x3a2a1e, groundAo: false })
    }
    b.add('solid', new THREE.ConeGeometry(0.03, 0.14, 4), { pos: [x, y - 0.255, 0], rot: [Math.PI, 0, 0], color: 0xa8452f, groundAo: false })
    points.push([x, y, 0])
  }
  return { group: b.build('lantern-string'), points }
}

/** 河岸驳岸：石砌护岸 + 压顶石 + 水埠台阶 */
export function buildQuay(materials: WorldMaterials, side: 1 | -1, from: number, to: number, bridgeZ: number, bridgeWidth: number, waterHalf = 6): THREE.Group {
  const b = new GeoBuilder(materials, side > 0 ? 21 : 22)
  const length = to - from
  const mid = (from + to) / 2
  b.add('quay', box(1.2, 2.4, length), { pos: [side * waterHalf, -1.2, mid], color: 0x9a978c })
  // 近景把整块护岸拆成错缝石皮；桥洞区仍留空，避免压住拱券的负形。
  addQuayMasonry(b, side, from, to, bridgeZ, bridgeWidth, waterHalf)
  // 压顶按块分缝，在桥口断开。桥头不再有凸起的整条石槛。
  for (const [start, end] of [[from, bridgeZ - bridgeWidth / 2], [bridgeZ + bridgeWidth / 2, to]]) {
    const count = Math.ceil((end - start) / 1.68)
    const dz = (end - start) / count
    b.add('ground', box(1.47, 0.19, end - start), { pos: [side * (waterHalf - 0.05), 0.095, (start + end) / 2], color: 0x797e76 })
    for (let i = 0; i < count; i++) {
      const z = start + (i + 0.5) * dz
      b.add('ground', box(1.5, 0.14, dz - 0.018), { pos: [side * (waterHalf - 0.05), 0.15, z], color: i % 3 ? 0xb9b6a7 : 0xacae9e, jitter: 0.018 })
    }
  }
  // 每隔一段下一道水埠台阶
  for (let z = from + 8; z < to - 6; z += 18) {
    if (Math.abs(z - bridgeZ) < bridgeWidth / 2 + 0.8) continue
    for (let k = 0; k < 4; k += 1) {
      b.add('ground', box(0.84, 0.24, 1.5), { pos: [side * (waterHalf - 0.53 - k * 0.41), -0.12 - k * 0.24, z], color: 0xa8a294 })
    }
  }
  // 系船桩
  let postIndex = 0
  for (let z = from + 5; z < to - 4; z += 11) {
    if (Math.abs(z - bridgeZ) < bridgeWidth / 2 + 0.4) continue
    // 系泊桩、磨亮铜箍、盘好的麻绳和一小段垂绳构成可读的岸边工作痕迹。
    addMooringDetail(b, side, z, waterHalf, postIndex)
    // 每隔两根桩留一件生活物：一侧是青釉茶盘，另一侧是待收的鱼篓。
    if (postIndex % 3 === 1) addWatersideLife(b, side, z + 0.16, waterHalf, side > 0 ? postIndex : postIndex + 1)
    postIndex += 1
  }
  return b.build('quay')
}

/** 台地石墙和台面均在踏跺处按 opening 断开，净缝避开侧栏压顶，不能只给碰撞体开口。 */
export function buildTerrace(materials: WorldMaterials, stair: typeof TERRACE_STAIRS[number], from: number, to: number): THREE.Group {
  const { side, z } = stair
  const { height, foot, top, halfWidth, rail, opening } = TERRACE
  const b = new GeoBuilder(materials, side > 0 ? 31 : 32)
  for (const [start, end] of [[from, z - opening], [z + opening, to]]) {
    const length = end - start
    const mid = (start + end) / 2
    b.add('ground', box(1.1, height, length), { pos: [side * 30, height / 2, mid], color: 0x929386 })
    b.add('paving', box(14, 0.3, length), { pos: [side * 37, height - 0.15, mid], color: 0xb8b5a4 })
    b.add('ground', box(1.24, 0.22, length), { pos: [side * 30, height + 0.05, mid], color: 0xbdb8a8 })
    // 砌石墙下深上浅，沿台地重复一组收边。
    for (const y of [0.24, 1.16, 2.24]) {
      b.add('ground', box(1.14, 0.09, length), { pos: [side * 30, y, mid], color: 0x797d76 })
    }
  }
  b.add('paving', box(44 - top, 0.3, opening * 2), { pos: [side * (44 + top) / 2, height - 0.15, z], color: 0xb8b5a4 })
  const n = 15
  const run = (top - foot) / n
  for (let i = 0; i < n; i++) {
    // 取踏面中点处的行走高度，避免整级台阶埋住脚底。
    const h = 0.05 + (height - 0.05) * (i + 0.5) / n
    const cx = side * (foot + (i + 0.5) * run)
    b.add('ground', box(run, h, halfWidth * 2), { pos: [cx, h / 2, z], color: i % 3 ? 0xbdb6a5 : 0xc8c2b3 })
    for (const sign of [-1, 1]) {
      const cz = z + sign * (halfWidth + rail / 2)
      b.add('ground', box(run, h + 0.42, rail), { pos: [cx, (h + 0.42) / 2, cz], color: 0x929589 })
      b.add('ground', box(run, 0.08, rail + 0.04), { pos: [cx, h + 0.46, cz], color: 0xd1ccb9 })
    }
  }
  return b.build('terrace')
}

/** 花盆：靠墙根的一排绿意 */
export function buildPlanter(materials: WorldMaterials, seed: number): THREE.Group {
  const b = new GeoBuilder(materials, seed)
  const rng = new Rng(seed)
  const n = rng.int(1, 3)
  for (let i = 0; i < n; i += 1) {
    const x = rng.range(-0.5, 0.5)
    const z = rng.range(-0.4, 0.4)
    b.add('solid', cyl(0.28, 0.2, 0.42, 9), { pos: [x, 0.21, z], color: 0x8a5a3c })
    b.add('solid', cyl(0.3, 0.3, 0.06, 9), { pos: [x, 0.42, z], color: 0x6f4a30 })
    const leaves = rng.int(3, 6)
    for (let k = 0; k < leaves; k += 1) {
      const a = rng.range(0, Math.PI * 2)
      b.add('leaf', new THREE.IcosahedronGeometry(rng.range(0.16, 0.3), 0), {
        pos: [x + Math.cos(a) * 0.16, 0.5 + rng.range(0, 0.42), z + Math.sin(a) * 0.16],
        scale: [1.2, 0.8, 1.2],
        color: new THREE.Color(0x4f7a3a).lerp(new THREE.Color(0x8fae5a), rng.float()),
      })
    }
  }
  return b.build('planter')
}

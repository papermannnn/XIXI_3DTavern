import * as THREE from 'three'
import { addFigureGear, type FigureLook } from './figureModel'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import type { FigureSpec } from './people'
import { clamp, lerp, smoothstep } from './noise'
import { raiment, warp, type Weave } from './jadeCostume'

// 局部裁片以毫米计，入网格时换回米。截面由上往下，正面为 +Z。
type Dye = THREE.ColorRepresentation
type Point = [number, number, number]
type Ring = [y: number, width: number, depth: number, z?: number, x?: number]
type Vertex = [...Point, Dye, number?]
const TAU = Math.PI * 2
const brass = 0xc08a47, gold = 0xf2cd86, jade = 0x509989, silk = 0xf5e7ce
const mix = (a: Dye, b: Dye, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), k)
const tint = (a: Dye, k: number) => new THREE.Color(a).multiplyScalar(k)

/** 同一关节共用一套顶点、一个 solid 桶。细节与稀疏截面分列在共用索引两端，切换时不重传顶点。 */
class Panels {
  private xyz: number[] = []
  private uv: number[] = []
  private colors: number[] = []
  private seams: number[] = []
  private common: number[] = []
  private fine: number[] = []
  private coarse: number[] = []
  private dye = new THREE.Color()

  // stride: 0 仅近看，1 两档共用，2 远处隔列采样闭合截面。
  grid(rows: number, cols: number, sample: (r: number, i: number) => Vertex, loop = false, stride = 1, weave?: Weave) {
    const base = this.xyz.length / 3
    const seam = loop && !!weave, width = cols + (seam ? 1 : 0)
    const [top, bottom] = weave ? warp[weave[0]] : [32, 32]
    for (let r = 0; r < rows; r++) for (let i = 0; i < width; i++) {
      const [x, y, z, dye, k = 1] = sample(r, i % cols)
      this.uv.push(weave ? (weave[2] ?? 0) + i * weave[1] / (width - 1) : 0, 1 - lerp(top, bottom, r / (rows - 1)) / 1024)
      this.xyz.push(x * 0.001, y * 0.001, z * 0.001)
      const c = this.dye.set(dye)
      this.colors.push(c.r * k, c.g * k, c.b * k)
    }
    if (seam) for (let r = 0; r < rows; r++) this.seams.push(base + r * width, base + r * width + cols)
    const pinched = Array.from({ length: rows }, (_, r) => {
      const a = (base + r * width) * 3, b = a + 3 * Math.floor(cols / 2)
      return loop && Math.abs(this.xyz[a] - this.xyz[b]) + Math.abs(this.xyz[a + 2] - this.xyz[b + 2]) < 1e-8
    })
    const join = (out: number[], step: number) => {
      const last = loop ? cols : width - 1
      // 远档的长曲面同时简化纵向截面。保留两端，袖缘和领口仍然闭合。
      const skip = step > 1 && rows >= 9 ? 2 : 1
      for (let prev = 0; prev < rows - 1; prev += skip) {
        const r = Math.min(prev + skip, rows - 1), offset = (r - prev) * width
        for (let i = 0; i < last; i += step) {
          const next = Math.min(i + step, last) % width
          const a = base + r * width + i, b = base + r * width + next
          if (!pinched[r]) out.push(a, b, a - offset)
          if (!pinched[prev]) out.push(b, b - offset, a - offset)
        }
      }
    }
    join(stride === 1 ? this.common : this.fine, 1)
    if (stride > 1) join(this.coarse, stride)
  }

  loft(rings: Ring[], dye: Dye, sides = 12, stride = 2, weave?: Weave) {
    this.grid(rings.length, sides, (r, i) => {
      const [y, w, d, z = 0, x = 0] = rings[r], a = TAU * i / sides
      return [x + w * Math.sin(a), y, z + d * Math.cos(a), dye]
    }, true, stride, weave)
  }

  bead([x, y, z]: Point, [w, h, d]: Point, dye: Dye, stride = 0, sides = 8) {
    this.grid(5, sides, (r, i) => {
      const a = TAU * i / sides, v = Math.PI * r / 4, k = Math.sin(v)
      return [x + w * k * Math.sin(a), y + h * Math.cos(v), z + d * k * Math.cos(a), dye, 1.16 - r * 0.095]
    }, true, stride)
  }

  build(materials: WorldMaterials, name: string) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    const nearCount = this.fine.length + this.common.length, farStart = this.fine.length
    const farCount = this.common.length + this.coarse.length
    geo.setIndex(this.fine.concat(this.common))
    geo.computeVertexNormals()
    const n = geo.attributes.normal, normal = new THREE.Vector3()
    for (let i = 0; i < this.seams.length; i += 2) {
      const a = this.seams[i], b = this.seams[i + 1]
      normal.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize()
      n.setXYZ(a, normal.x, normal.y, normal.z); n.setXYZ(b, normal.x, normal.y, normal.z)
    }
    geo.computeBoundingSphere()
    const mesh = new THREE.Mesh(geo, raiment(materials))
    mesh.name = 'solid'
    mesh.castShadow = mesh.receiveShadow = true
    if (farStart) {
      if (this.coarse.length) geo.setIndex(this.fine.concat(this.common, this.coarse))
      geo.setDrawRange(0, nearCount)
      let near = true
      // 直接取世界矩阵，含转乘舟船、挂到柜台下的角色。两道距离阈值避免边界抖动。
      mesh.onBeforeRender = (_renderer, _scene, camera) => {
        const a = mesh.matrixWorld.elements, b = camera.matrixWorld.elements
        const d2 = (a[12] - b[12]) ** 2 + (a[13] - b[13]) ** 2 + (a[14] - b[14]) ** 2
        const close = d2 < (near ? 64 : 49)
        if (close !== near) {
          near = close
          geo.setDrawRange(near ? 0 : farStart, near ? nearCount : farCount)
        }
      }
    }
    const joint = new THREE.Group()
    joint.name = name
    return joint.add(mesh)
  }
}

function hats(p: Panels, look: FigureLook, spec: FigureSpec) {
  const { accent, edge } = look
  if (spec.hat === 'cone') {
    const profile: [number, number][] = [[447, 0], [440, 20], [428, 45], [414, 73], [394, 111], [369, 154], [343, 201], [317, 253], [296, 304], [280, 344]]
    const straw = 0xeabe79, light = 0xffe7af, dark = 0x88552e
    p.grid(profile.length, 48, (r, i) => {
      const [y, rad] = profile[r], a = i * TAU / 48, ripple = Math.cos(a * 16) * 1.2 * Math.sin(r * Math.PI / 9)
      const burnish = 0.1 + Math.cos(8 * a - r * 0.12) * 0.07
      return [Math.sin(a) * (rad + ripple), y, Math.cos(a) * (rad + ripple), mix(straw, r % 2 ? light : dark, burnish)]
    }, true, 3, ['straw', 4])
    p.grid(4, 48, (r, i) => {
      const a = i * TAU / 48, rad = [344, 282, 207, 106][r]
      return [Math.sin(a) * rad, [280, 292, 318, 355][r], Math.cos(a) * rad, tint(dark, 1.1 - r * 0.13)]
    }, true, 3, ['straw', 4])
    p.loft([[286, 340, 340], [283, 348, 348], [277, 351, 351], [272, 345, 345], [271, 340, 340]], accent, 48, 3)
    p.loft([[282, 349, 349], [280, 350.5, 350.5]], gold, 48, 0)
    p.loft([[422, 61, 61], [410, 84, 84], [396, 111, 111]], 0xffe3a8, 32, 2, ['cloud', 2])
    const at = (y: number) => {
      let i = 1
      while (i < profile.length - 1 && profile[i][0] > y) i++
      const a = profile[i - 1], b = profile[i], k = (a[0] - y) / (a[0] - b[0])
      return lerp(a[1], b[1], k)
    }
    for (const y of [354, 303]) {
      const rad = at(y)
      p.loft([[y + 1.4, rad, rad], [y + 0.7, rad + 2.4, rad + 2.4], [y - 0.8, rad + 1.1, rad + 1.1]], 0xc99c56, 48, 0)
    }
    for (let k = 0; k < 16; k++) {
      const a = k * TAU / 16
      p.grid(profile.length - 1, 3, (r, i) => {
        const j = r + 1, [y, rad] = profile[j], bend = a + (i - 1) * (j === 1 ? 0.28 : 0.046 / Math.max(1, j - 1))
        const ridge = i === 1 ? 1.5 : 0
        return [Math.sin(bend) * (rad + ridge), y + ridge, Math.cos(bend) * (rad + ridge), i === 1 ? 0xe4c480 : dark]
      }, false, 0)
    }
    p.bead([0, 446, 0], [14, 12, 14], gold, 2, 10)
    p.bead([0, 457, 0], [7.4, 8, 7.4], jade, 0, 8)
    for (const s of [-1, 1]) {
      p.grid(6, 3, (r, i) => {
        const y = [286, 258, 223, 191, 165, 147][r]
        const x = s * [140, 146, 141, 131, 127, 131][r] + (i - 1) * 6
        const z = [13, 24, 39, 47, 52, 54][r] + (i === 1 ? 1.6 : 0)
        return [x, y, z, i === 1 ? mix(accent, 0xffffff, 0.22) : accent]
      }, false, 0)
      p.bead([s * 131, 142, 54], [5.5, 7.5, 4.5], gold, 0, 6)
    }
  } else if (spec.hat === 'cap') {
    const dome: Ring[] = [[411, 0, 0, -18], [405, 48, 57, -20], [389, 92, 104, -20], [366, 126, 139, -18], [331, 146, 157, -12], [287, 155, 165, -5], [251, 158, 170]]
    p.grid(dome.length, 24, (r, i) => {
      const [y, w, d, z = 0] = dome[r], a = i * TAU / 24, q = Math.cos(a)
      const crease = r > 2 ? Math.cos(a * 8 + r * 0.34) * (0.6 + r * 0.18) : 0
      return [Math.sin(a) * (w + crease), y, z + Math.cos(a) * (d + crease), mix(edge, 0x8d919a, 0.07 * (1 + q) + (r === 1 ? 0.05 : 0))]
    }, true, 2)
    p.loft([[299, 157, 168], [289, 160, 171], [260, 161, 172], [252, 158, 170]], accent, 24, 2)
    for (const y of [296, 258]) p.loft([[y + 1.5, 160.5, 171.5], [y + 0.6, 162.2, 173.2], [y - 1.4, 161, 172]], gold, 24, 0)
    for (const k of [0, 4, 8, 12]) {
      p.grid(5, 2, (r, i) => {
        const a = k * TAU / 24 + 0.07 + (i - 0.5) * 0.08, [y, w, d, z = 0] = dome[r + 1]
        return [Math.sin(a) * (w + 2), y, z + Math.cos(a) * (d + 2), tint(edge, 0.78)]
      }, false, 0)
    }
    p.bead([0, 279, 169], [22, 22, 8], gold, 2, 10)
    p.bead([0, 279, 174], [14, 14, 6], accent)
    p.bead([0, 279, 178], [7, 8, 4], jade)
    for (const s of [-1, 1]) {
      p.bead([s * 20, 282, 169], [4.6, 4.6, 3], gold, 0, 6)
      p.loft([[290, 11, 5, -19, s * 161], [262, 14, 6, -25, s * 170], [234, 11, 5, -29, s * 174], [212, 5, 3, -31, s * 173], [203, 1, 1, -30, s * 170]], accent, 8, 2)
      p.bead([s * 171, 201, -30], [4.2, 6.2, 4], gold, 0, 6)
    }
  }
}

/** 近景头、冠帽与首饰合为一张头部网格；远距仅留主体及简化发束，不变换骨架。 */
export function buildHeadFinish(materials: WorldMaterials, _seed: number, look: FigureLook, spec: FigureSpec) {
  const p = new Panels()
  portrait(p, look, spec)
  hairDress(p, look, spec)
  hats(p, look, spec)
  const head = p.build(materials, 'figure-head')
  // 只在头局部缩放。下颌仍搭在颈部，动作枢轴和斗笠净空不变。
  head.scale.set(0.83, 0.89, 0.84)
  head.children[0].position.y = 0.023
  return head
}

function robeNeck(p: Panels, chest: Ring[], skin: Dye, trim: Dye, accent: Dye) {
  p.loft([[1420, 54, 56], [1394, 53, 55], [1355, 54, 58], [1315, 63, 68], [1260, 90, 85]], skin, 20, 2)
  p.loft([[1344, 61, 64, 3], [1330, 74, 78, 3], [1293, 112, 108, 1], [1279, 123, 113]], trim, 24, 2, ['satin', 1])
  p.loft([[1346, 61, 65, 3], [1340, 67, 71, 3]], accent, 24, 0)
  function facing(path: Point[], dye: Dye, edge: Dye, lift: number, arch: number) {
    p.grid(path.length, 9, (r, j) => {
      const [x, y, w] = path[r], t = j / 4 - 1, u = x + w * t
      const piping = t > 0.66 ? edge : t < -0.79 ? mix(dye, 0x483e36, 0.27) : mix(dye, 0xffffff, 0.08 * (1 - t * t))
      return [u, y, front(chest, u, y) + lift + arch * (1 - t * t), piping]
    }, false, 2, ['satin', 0.2])
  }
  const under: Point[] = [[50, 1326, 18], [51, 1290, 26], [27, 1233, 29], [2, 1188, 28], [-18, 1167, 23], [-20, 1159, 13]]
  const over: Point[] = [[-50, 1326, 18], [-53, 1291, 24], [-32, 1237, 29], [2, 1177, 31], [38, 1111, 30], [66, 1052, 27], [92, 983, 25], [109, 938, 20], [116, 894, 17]]
  // 直领里衣在颈下铺开，交领压出弧度，避免前胸出现悬空的两道白条。
  const inset = [[1326, 49], [1310, 54], [1288, 54], [1257, 43], [1220, 28], [1180, 10]]
  p.grid(inset.length, 9, (r, i) => {
    const [y, w] = inset[r], x = (i / 4 - 1) * w
    return [x, y, front(chest, x, y) + 2.6, silk, 0.76 + 0.04 * r]
  }, false, 2, ['satin', 0.28])
  facing(under, mix(trim, 0x8a7768, 0.17), accent, 5.2, 4.1)
  facing(over, trim, accent, 11.5, 5.2)
  // 里布从主襟的内缘翻出。
  p.grid(over.length, 3, (r, i) => {
    const [x, y, w] = over[r], u = x - w + (i - 1) * 2.3
    return [u, y, front(chest, u, y) + 14, i === 1 ? accent : tint(accent, 0.64)]
  })
}

/** 交领压襟、束腰、云扣与垂玉随胸廓起伏；褶线为真实微凸雕，不依赖贴图。 */
export function buildTorsoFinish(materials: WorldMaterials, _seed: number, look: FigureLook, spec: FigureSpec) {
  const { skin, robe, trim, accent, edge, female, dark } = look
  const shoulder = look.shoulder * 1000, waist = look.waist * 1000
  const p = new Panels()
  const chest: Ring[] = [
    [1327, 77, 76], [1310, 111, 105, 1], [1288, 139, 125], [1274, shoulder * 0.72 + 34, 133, 1], [1257, shoulder + 12, 125],
    [1200, shoulder + 7, 131, 4], [1120, shoulder + 4, 137, 7], [1050, waist + 19, 127, 6],
    [980, waist + 16, 131, 4], [925, waist + 20, 137, 1], [878, waist + 6, 131], [849, waist, 124],
  ]
  p.grid(chest.length, 32, (r, i) => {
    const [y, w, d, z = 0] = chest[r], a = i * TAU / 32, f = Math.cos(a)
    // 从腋下向腰封斜收，褶底和褶峰直接织在衣片里，不额外叠面。
    const side = smoothstep(0.24, 0.72, Math.abs(Math.sin(a)))
    const taper = smoothstep(1288, 1095, y) * smoothstep(868, 952, y)
    const phase = 9 * a + 0.73 * Math.sin(3 * a) + Math.sin(a) * (1170 - y) / 93
    const gather = side * taper * (Math.cos(phase) - 0.28 * Math.cos(phase * 2))
    const shade = 1.15 + 0.18 * gather - 0.25 * smoothstep(1070, 875, y) - 0.18 * side * taper
    return [Math.sin(a) * (w + gather * 8), y, z + f * (d + gather * 8), robe, shade]
  }, true, 2, ['satin', 1])
  robeNeck(p, chest, skin, trim, accent)

  // 分层腰封、回纹金线、云头玉扣和短穗。扣饰落在前幅曲面上。
  p.loft([[916, waist + 4, 139], [904, waist + 17, 151], [891, waist + 22, 157], [814, waist + 20, 164], [800, waist + 4, 154], [794, waist - 2, 146]], edge, 24, 2)
  p.loft([[896, waist + 19, 159], [885, waist + 22, 163], [827, waist + 22, 170], [814, waist + 21, 167]], mix(accent, gold, 0.52), 32, 2, ['cloud', 3])
  for (const y of [889, 822]) {
    const w = waist + 22, d = y === 889 ? 163 : 169
    p.loft([[y + 1.7, w + 1, d + 1], [y + 0.6, w + 2, d + 2], [y - 1.7, w + 1, d + 1]], gold, 24, 0)
  }
  p.bead([0, 856, 170], [35, 34, 10], gold, 2, 12)
  p.bead([0, 856, 176], [26, 25, 8], brass, 0, 12)
  p.bead([0, 856, 182], [17, 17, 6], jade, 2, 12)
  p.bead([-4, 861, 187], [5.8, 6.8, 2.8], mix(jade, 0xffffff, 0.45))
  const x = female ? -78 : 87, z = 167 * Math.sqrt(1 - (x / (waist + 22)) ** 2)
  p.bead([x, 856, z], [8, 8, 6], gold)
  p.loft([[853, 3, 3, z, x], [821, 3, 3, z + 13, x], [801, 3, 3, 178, x]], brass, 6, 0)
  p.bead([x, 798, 179], [8, 13, 7], jade)
  p.loft([[790, 4, 4, 180, x], [777, 7, 6, 183, x], [745, 10, 7, 189, x + 3]], accent, 8, 0)
  const group = p.build(materials, 'figure-torso')
  if (spec.sword || spec.staff) {
    const b = new GeoBuilder(materials, _seed)
    addFigureGear(b, spec)
    group.add(...b.build('figure-gear').children)
  }
  return group
}

// 褶皱与袖管共用顶点，两端收平以衔接滚边。
function drape(p: Panels, rings: Ring[], dye: Dye, phase: number) {
  p.grid(rings.length, 24, (r, i) => {
    const [y, w, d, z = 0] = rings[r], a = i * TAU / 24, t = r / (rings.length - 1)
    const twist = 5 * a + 2 * t + phase + 0.5 * Math.sin(a * 3 + 1.5 * t)
    const crease = Math.sin(t * Math.PI) * (Math.cos(twist) + 0.38 * Math.sin(1.8 * twist + 6 * t))
    return [Math.sin(a) * (w + 7 * crease), y + 7 * crease, z + Math.cos(a) * (d + 8 * crease), dye, 1.07 + 0.2 * crease]
  }, true, 3, ['satin', 1])
}

/** 保持腕点；指根包入掌缘，四指按长度错开，握物时指腹卷向道具，拇指反向收拢。 */
function hand(p: Panels, skin: Dye, side: number, holding: boolean) {
  p.loft([[-242, 33, 31], [-279, 30, 26], [-308, 40, 26], [-331, 39, 21], [-343, 30, 14], [-346, 0, 0]], skin)
  const nail = mix(skin, 0xffe5cf, 0.46)
  for (let j = 0; j < 4; j++) {
    const x = side * (j - 1.5) * 17.4, length = [65, 71, 65, 52][j]
    p.grid(6, 8, (r, i) => {
      const a = TAU * i / 8, t = r / 5, w = [11, 10, 9.3, 9, 7.8, 0][r] * (j === 3 ? 0.88 : 1)
      const curl = holding ? Math.sin(t * 2.52) : t * t
      const y = -326 - length * (holding ? 0.52 * curl : t)
      const z = (holding ? 24 * (1 - Math.cos(t * 2.52)) : (12 + j * 4) * curl) - 3
      return [x * (1 + t * (holding ? -0.1 : 0.13)) + Math.sin(a) * w, y, z + Math.cos(a) * w * 1.15,
        i === 4 && (r === 3 || r === 4) ? nail : skin, r === 1 ? 0.85 : 1]
    }, true, 2)
  }
  const reach = holding ? 25 : 49
  p.loft([[-289, 8, 8, 5, -side * 22], [-307, 16, 16, 13, -side * 33],
    [-322, 13, 13, holding ? 31 : 22, -side * 42], [-336, 10, 11, holding ? 38 : 30, -side * reach],
    [-343, 0, 0, holding ? 39 : 32, -side * reach]], skin, 8)
}

export function buildSleeveFinish(materials: WorldMaterials, _seed: number, side: number, look: FigureLook, holding: boolean) {
  const { skin, dark, robe, trim, accent, edge, worker, female } = look
  const p = new Panels()
  const w = worker ? 81 : female ? 99 : 94, d = worker ? 101 : 136
  p.loft([[47, 46, 48], [5, 74, 79], [-50, 79, 92, -12]], dark, 24, 3)
  drape(p, [[-50, 79, 92, -12], [-70, w + 4, d * 0.93, -22], [-91, w + 6, d * 0.94, -32], [-124, w, d * 0.95, -35],
    [-145, w - 3, d * 0.97, -38], [-162, w + 3, d * 0.96, -40], [-189, w, d, -42]], robe, side * 0.83)
  const cuff: Ring = [-201, w + 3, d + 3, -42], hem: Ring = [-242, w + 5, d + 6, -42]
  p.loft([[-189, w, d, -42], cuff], accent, 24, 3)
  p.loft([cuff, hem], mix(trim, gold, 0.52), 24, 3, ['cloud', 3])
  p.loft([hem, [-245, w + 1, d + 2, -42], [-238, w - 3, d - 1, -42], [-218, 40, 45], [-218, 28, 30]], edge, 24, 3)
  p.loft([[-224, 49, 47], [-264, 44, 43], [-264, 29, 31]], silk, 12)
  p.loft([[-195, w + 2, d + 2, -42], [-199, w + 4, d + 4, -42]], gold, 24, 0)
  hand(p, skin, side, holding)
  return p.build(materials, 'figure-sleeve')
}

export function buildArmFinish(materials: WorldMaterials, _seed: number, look: FigureLook) {
  const p = new Panels(), w = look.female ? 71 : look.worker ? 83 : 81
  drape(p, [[68, 0, 0], [59, w * 0.45, 43], [46, w * 0.76, 68], [13, w, 81], [-42, w, 86],
    [-108, w * 0.88, 79], [-153, w * 0.95, 82, -7], [-182, w, 84, -8], [-234, w * 0.95, 86, -12],
    [-277, w + 4, 87, -9], [-312, 66, 73], [-338, 45, 51], [-349, 0, 0]], look.robe, 0.47)
  return p.build(materials, 'figure-arm')
}

// 贴合相邻两截面；用于从脸部轮廓排布五官、从胸背裁出左右衣襟。
function front(rings: Ring[], x: number, y: number) {
  let i = 1
  while (i < rings.length - 1 && rings[i][0] > y) i++
  const a = rings[i - 1], b = rings[i], t = clamp((a[0] - y) / (a[0] - b[0]), 0, 1)
  const u = x / lerp(a[1], b[1], t)
  return lerp(a[3] ?? 0, b[3] ?? 0, t) + lerp(a[2], b[2], t) * Math.sqrt(Math.max(0, 1 - u * u))
}

function portrait(p: Panels, look: FigureLook, spec: FigureSpec) {
  const { skin, female, mature, hair, style } = look
  const oval = female || spec.gender === 'androgynous'
  const jaw = oval ? 69 + style * 3 : mature ? 94 : 86
  const cheek = oval ? 114 : 120
  const face: Ring[] = [
    [320, 54, 72, -13], [283, 105, 115, -8], [242, cheek, 128, -2],
    [206, cheek + 2, 129], [185, cheek + 1, 126, 1], [171, cheek, 125, 2],
    [151, cheek, 125, 5], [127, cheek - 6, 118, 11], [103, jaw + 12, 105, 23],
    [82, jaw, 90, 32], [66, jaw * 0.75, 68, 52], [51, jaw * 0.43, 42, 70],
    [44, 14, 16, 77], [44, 0, 0, 77],
  ]
  // 眼窝、颧弓、鼻根和口轮匝肌共用解析表面。眼妆和唇线取同一深度，侧看仍贴合。
  const spot = (x: number, y: number) => Math.exp(-x * x - y * y)
  const bump = (x: number, y: number) => {
    x = Math.abs(x)
    return 3.8 * spot((x - 48) / 34, (y - 208) / 13) - 6 * spot((x - 45) / 32, (y - 179) / 19)
      + 3.2 * spot((x - 63) / 35, (y - 146) / 21) + 3 * spot(x / 35, (y - 104) / 15)
      - 2.6 * spot(x / 26, (y - 85) / 9) + 3 * spot(x / 24, (y - 67) / 11)
  }
  const faceZ = (x: number, y: number) => front(face, x, y) + bump(x, y)
  const rose = new THREE.Color(0xe27a67), blush = new THREE.Color()
  p.grid(face.length, 48, (r, i) => {
    const [y, w, d, z = 0] = face[r], a = TAU * i / 48, x = Math.sin(a) * w, f = Math.cos(a)
    const cheekTone = spot((Math.abs(x) - 67) / 29, (y - 145) / 23) * (female ? 0.48 : 0.23)
    const eyeTone = spot((Math.abs(x) - 50) / 31, (y - 183) / 20)
    const shadow = 0.28 * smoothstep(213, 278, y) + (1 - smoothstep(48, 99, y)) * (0.42 - 0.32 * f)
    blush.set(skin).lerp(rose, f > 0 ? cheekTone + 0.15 * eyeTone : 0)
    return [x, y, z + d * f + (f > 0 ? bump(x, y) : 0), blush, 1 - shadow - 0.13 * eyeTone]
  }, true, 3)
  // 眉梢收细，瞳色从上眼皮下的墨色过渡到下缘的茶金；镜像时保持面向不变。
  function brush(path: Point[], dye: Dye, s = 1, lift = 2, closeOnly = false) {
    p.grid(2, path.length, (r, i) => {
      const [x, mid, half] = path[s > 0 ? i : path.length - i - 1]
      const y = mid + (r ? -half : half)
      return [s * x, y, faceZ(x, y) + lift, dye]
    }, false, closeOnly ? 0 : 1)
  }
  const asleep = spec.act === 'sleep', down = spec.act === 'write' || spec.act === 'tend'
  const smile = spec.act === 'greet' ? 5 : spec.act === 'fan' ? 3 : 0.5
  const ink = 0x301d27, eye = down ? 173 : 177, lid = down ? 5 : female ? 9 : 7.3
  for (const s of [-1, 1]) {
    p.bead([s * (cheek + 1), 152, -1], [17, 31, 18], skin, 2)
    p.bead([s * (cheek + 6), 154, 11], [9, 18, 6], mix(skin, 0x9f4337, 0.49))
    if (female) {
      const x = s * (cheek + 10)
      p.bead([x, 125, 13], [6, 7, 6], gold, 0, 6)
      p.loft([[123, 1.8, 1.8, 13, x], [107, 1.6, 1.6, 15, x]], brass, 5, 0)
      p.loft([[112, 2, 2, 15, x], [95, 7, 6, 16, x], [89, 5, 4, 16, x], [87, 0, 0, 16, x]], jade, 8, 1)
    }
    const rise = (female ? 4 : 2) + style - 1
    const arch = asleep ? -4 : lid
    if (!asleep) {
      brush([[22, eye - 1, 0.5], [32, eye, lid * 0.7], [44, eye, lid], [55, eye + 1, lid * 0.85], [65, eye + 2, lid * 0.54], [71, eye + rise, 0.6]], 0xfff0db, s)
      const iris = female ? 10.7 : 9.4
      p.grid(5, 7, (r, i) => {
        const u = (i - 3) / 3, v = (2 - r) / 2
        const x = s * 43 + iris * u * Math.sqrt(1 - 0.72 * v * v), y = eye + v * lid * 0.94 - (down ? 0.6 : 0)
        const amber = style === 0 ? 0x925837 : 0x74483c
        return [x, y, faceZ(x, y) + 3.3, Math.abs(u) > 0.8 || r === 4 ? ink : r === 3 ? amber : 0x281c22]
      })
      const x = s * 43 - 3.6, y = eye + lid * 0.35
      p.bead([x, y, faceZ(x, y) + 4.5], [2.6, 2.6, 1.3], 0xfff9df, 0, 6)
      brush([[31, eye - lid * 0.7, 0.3], [45, eye - lid, 0.7], [58, eye - lid * 0.65, 1], [71, eye + rise, 0.2]], 0x98564a, s, 3.7, true)
      brush([[27, eye + lid, 0.2], [43, eye + lid + 6, 1.1], [61, eye + lid + 5, 1.4], [73, eye + rise + 4, 0.2]], mix(skin, 0x843f32, 0.53), s, 1.6, true)
    }
    brush([[21, eye - 1, 0.45], [33, eye + arch * 0.75, 1.7], [45, eye + arch, 2.3], [57, eye + arch * 0.91 + 1, 2.7], [68, eye + rise + 1, 2.2], [77, eye + rise + 3, 0.3]], ink, s, 4.3)
    const w = female ? 3 : mature ? 5.8 : 4.4
    brush([[17, 205, w * 0.29], [29, 207 + smile * 0.4, w], [46, 211 + rise, w * 0.96], [63, 211 + rise, w * 0.73], [76, 207 + rise, w * 0.42], [85, 202 + rise, 0.2]], hair, s)
    if (mature) brush([[2, 117, 1], [16, 115, 5.4], [32, 109, 5], [46, 99, 1]], hair, s, 3.8)
  }

  // 鼻侧融入双颊，不再用独立锥体。唇峰、唇线和下唇反光共用微笑弧线。
  const nose = [[207, 20, 2], [185, 17, 8], [157, 16, 14], [140, 22, oval ? 20 : 24], [134, 21, 16], [128, 14, 4], [125, 9, 0]]
  p.grid(nose.length, 9, (r, i) => {
    const [y, half, h] = nose[r], u = (i - 4) / 4, x = half * u
    const ridge = h * (1 - u * u) ** 3.2 + (r === 4 ? 5 * Math.sin(u * Math.PI) ** 2 : 0)
    return [x, y, faceZ(x, y) + ridge - 0.7, skin, r === 5 ? 0.7 : r === 4 ? 0.91 : 1]
  })
  for (const s of [-1, 1]) brush([[5, 130, 0.35], [10, 131, 1.45], [15, 132, 0.25]], 0x9f5648, s, 5.2, true)
  if (female && spec.act === 'greet') {
    // 迎客的果娘簪桃花，眉间一点花钿。
    brush([[-4, 221, 0.1], [0, 222, 6], [4, 221, 0.1]], 0xb3423c, 1, 2.2, true)
    p.bead([0, 223, faceZ(0, 223) + 2.7], [1.5, 2, 1], gold, 0, 5)
  }
  const lip = female ? 0xc84c50 : 0xa86250
  p.grid(4, 9, (r, i) => {
    const u = (i - 4) / 4, x = u * (female ? 26 : 29), v = 1 - u * u
    const y = 102 + smile * u * u + v * [4 + 3 * Math.sin(Math.PI * u) ** 2, 0, -2, -7][r]
    return [x, y, faceZ(x, y) + 1.6 + (r === 2 ? 3 : 1) * v, [lip, 0x682d32, lip, mix(lip, skin, 0.42)][r]]
  })
  if (mature) p.loft([[84, 31, 14, 109], [61, 35, 21, 104], [38, 25, 18, 104], [7, 2, 3, 119]], hair)
}

/** 发冠沿额角、耳前和后颈分别收口；发束上的青墨亮带随梳向弯折，不另加透明片。 */
function hairDress(p: Panels, look: FigureLook, spec: FigureSpec) {
  const { hair, female, style, accent } = look
  const sheen = mix(hair, 0x879cb1, 0.23), shadow = tint(hair, 0.52)
  const pin = spec.hat !== 'cap' && spec.hat !== 'cone'
  const angle = (style - 1) * 0.16
  p.grid(7, 32, (r, i) => {
    const a = i * TAU / 32, c = Math.cos(a), f = smoothstep(0.34, 0.81, c)
    const line = 78 + 46 * c + f * (129 - 12 * Math.cos(a * 5 + style) + 4 * Math.sin(a * 11))
    const t = (5 - r) / 5, sweep = a + t * angle
    const y = [353, 345, 318, 283, lerp(line, 283, 0.5), line, line + 15][r]
    const k = [0, 0.51, 0.87, 1, 1.025, 1, 0.78][r]
    const glint = r === 2 || r === 4 ? (i % 4 === 2 ? 0.78 : 0.24) : 0
    return [Math.sin(sweep) * 130 * k, y, Math.cos(sweep) * 151 * k - 12, r === 6 ? shadow : mix(hair, sheen, glint)]
  }, true, 2, ['ink', 1])

  function lock(path: Ring[], nearOnly = false) {
    p.grid(path.length, 8, (r, i) => {
      const [y, w, d, z = 0, x = 0] = path[r], t = r / (path.length - 1)
      const a = TAU * i / 8 + t * 0.56, edge = i === 0 || i === 4
      const light = edge ? Math.sin(t * Math.PI) ** 2 : i === 1 || i === 5 ? 0.22 : 0
      const dye = i === 2 || i === 6 ? shadow : mix(hair, sheen, light)
      return [x + w * Math.sin(a), y, z + d * Math.cos(a), dye]
    }, true, nearOnly ? 0 : 2, ['ink', 1])
  }
  for (const s of [-1, 1]) {
    const longer = (style === 2 ? 1 : -1) === s
    const tip = female ? (longer ? -2 : 49) : (longer ? 86 : 115)
    lock([[321, 14, 12, 88, 26 * s], [287, 34, 24, 111, 56 * s], [256, 27, 21, 101, 84 * s],
      [218, 18, 18, 76, 108 * s], [160, 12, 14, 60, 117 * s], [130, 9, 11, 55, 116 * s],
      [tip, 0.5, 0.5, 63, s * (female ? 106 : 113)]])
    lock([[277, 15, 15, 100, 81 * s], [230, 8, 8, 95, 100 * s], [191, 5, 6, 82, 106 * s],
      [142, 1, 1, 81, 101 * s]], true)
    // 偏分前发的弯锋和层叠发梢。
    if (longer) lock([[309, 27, 14, 109, -s * 6], [279, 35, 17, 131, 17 * s],
      [255, 25, 12, 134, 33 * s], [234, 10, 6, 131, s * 54], [218, 0.6, 0.5, 118, s * 69]])
    else lock([[302, 21, 15, 112, 6 * s], [272, 30, 13, 128, 28 * s],
      [256, 18, 9, 120, 51 * s], [232, 1, 1, 109, s * 77]])
  }
  if (female || (pin && style === 2)) {
    lock([[240, 100, 66, -103], [123, 102, 66, -118], [38, 86, 52, -151], [-21, 61, 43, -172],
      [-84, 54, 42, -193, -5], [-170, 29, 25, -215, 18], [-229, 2, 2, -217, 26]])
    lock([[25, 36, 24, -185, -32], [-52, 35, 24, -204, -29], [-136, 19, 16, -223, -12], [-200, 1, 1, -231, -18]], true)
    p.loft([[-6, 76, 54, -167], [-31, 67, 50, -175]], accent)
    p.loft([[-24, 71, 53, -172], [-29, 70, 52, -174]], gold, 12, 0)
  }
  if (female && spec.hat === 'cone') {
    const s = style === 1 ? 1 : -1
    for (let j = 0; j < 5; j++) {
      const a = j * TAU / 5
      p.bead([s * 126 + 17 * Math.sin(a), 224 + Math.cos(a) * 17, 89], [13, 14, 8], j % 2 ? 0xf29380 : 0xffc0a4, 0, 7)
    }
    p.bead([s * 126, 224, 98], [10, 10, 7], gold)
    p.bead([s * 126, 225, 104], [5, 5, 3], jade)
    for (const n of [0, 1]) {
      const x = s * (140 + 12 * n), end = 107 + n * 29
      p.loft([[217, 1.8, 1.8, 83, s * 134], [193, 2, 2, 81, x], [end, 1.4, 1.4, 78, x]], gold, 5, 0)
      p.bead([x, end, 78], [5, 6, 5], gold, 0, 6)
      p.bead([x, end - 14, 78], [6, 12, 6], 0x79c8b4, 0, 7)
    }
  }
  if (!pin) return
  if (female && style === 1) {
    for (const s of [-1, 1]) {
      const x = s * 112
      p.bead([x, 309, -73], [64, 72, 76], hair, 2, 12)
      p.bead([s * 146, 302, -9], [26, 24, 19], accent, 2)
      p.bead([s * 151, 303, 6], [12, 12, 6], gold)
      p.bead([s * 151, 305, 11], [6, 6, 4], jade)
    }
  } else {
    const w = female ? 82 : 61
    p.bead([0, 367, -62], [w, 73, w], hair, 2, 16)
    p.loft([[364, w, w, -62], [333, w + 3, w + 3, -62]], accent)
    p.loft([[359, w + 2, w + 2, -62], [351, w + 4, w + 4, -62]], brass, 12, 0)
    const span = female ? 154 : 113
    p.grid(2, 6, (r, i) => {
      const a = i * TAU / 6, x = r ? span : -span
      return [x, 355 - x * 0.2 + Math.sin(a) * 5, -53 + Math.cos(a) * 5, gold]
    }, true)
    p.bead([-span, 355 + span * 0.2, -53], [18, 18, 18], jade, 2)
    if (female) {
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5
        p.bead([-span + Math.sin(a) * 17, 386 + Math.cos(a) * 17, -44], [12, 12, 8], accent, 0, 6)
      }
      p.bead([-span, 386, -34], [10, 10, 6], gold)
      p.loft([[376, 2, 2, -40, -span], [294, 1.7, 1.7, -41, -span - 7]], gold, 5, 0)
      p.bead([-span - 7, 282, -41], [7, 15, 7], jade)
    }
  }
}
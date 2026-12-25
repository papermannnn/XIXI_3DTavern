import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import type { Collider } from '../first-person'
import { Rng, clamp } from './noise'
import { basket, box, clothPanel, crate, cyl, displayShelf, gourd, jar, lattice, moulding, pole, railing, refinedStreet, shade, tube } from './shopKit'
import { panelUV, porchPost, rolledTiles, valance } from './jadeJoinery'
import { createSignMaterial, SIGN_UV, type SignStyle } from './shopSign'
import { isLockedStatus, shopHints } from '../../data/backendZh'

/**
 * 坊市：17 个主景体量（26 个开间）+ 27 个户外节点 = 53 个稳定编码槽位。
 * - 主景体量由 architecture.buildBuilding 按分区生成，门面各自承载锚点与状态。
 *   本文件提供缝合用的附属结构、行业小景节点、台地踏跺与地面暖光池。
 * - 全部走 GeoBuilder 合批；匾额使用 fixture 真实名称。
 */

const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)

const uvPlane = panelUV

const NODE_SIGN: SignStyle = {
  plate: '#33241a', plateDark: '#1d130c', gold: '#d9b063', goldDark: '#8a6428',
  cloth: '#b0512e', ink: '#f6e8c8', wear: 0.12,
}

interface Ng { b: GeoBuilder }

function nodeGeo(materials: WorldMaterials, seed: number, name: string, glyph: string): Ng {
  const sign = createSignMaterial(materials, name, glyph, NODE_SIGN)
  return { b: new GeoBuilder({ ...materials, sign }, seed) }
}

/** 挂在横挑上的木匾：节点小景的招牌，站在街面能读出这是哪一摊 */
function hangPlaque(ng: Ng, w: number, x: number, y: number, z: number, ry = 0) {
  const h = w / 4.13
  ng.b.add('solid', bx(w + 0.16, h + 0.16, 0.08), { pos: [x, y, z], rot: [0, ry, 0], color: 0x241610 })
  ng.b.add('sign', uvPlane(w, h, SIGN_UV.plate), { pos: [x, y, z + 0.05], rot: [0, ry, 0], groundAo: false })
}

/** 暂缺槽位立待建围板，未登记实例立同款告示架；都不画营业柜台、窗灯或灯笼。 */
export function buildPlotNotice(materials: WorldMaterials, label: '待建' | '未登记建筑', w: number, signW = w - 0.2, h = 2.2): THREE.Group {
  const ng = nodeGeo(materials, 723, label, '告')
  const { b } = ng
  const top = Math.max(2.15, h)
  const panelTop = top - 0.22, panelH = panelTop - 0.2, innerW = Math.max(1, w - 0.26)
  b.add('ground', bx(w + 0.08, 0.2, 0.62), { pos: [0, 0.1, 0], color: 0x958e80 })
  const planks = Math.max(2, Math.round(innerW / 0.42))
  for (let i = 0; i < planks; i += 1) {
    b.add('timber', bx(innerW / planks - 0.028, panelH, 0.1), {
      pos: [-innerW / 2 + (i + 0.5) * innerW / planks, (panelTop + 0.2) / 2, -0.04],
      color: i % 2 ? 0x806f58 : 0x74644f,
    })
  }
  for (const s of [-1, 1]) {
    b.add('timber', bx(0.13, top - 0.16, 0.16), { pos: [s * (w / 2 - 0.09), (top + 0.16) / 2, 0.04], color: 0x513b2b })
    b.add('solid', bx(innerW * 1.02, 0.085, 0.07), { pos: [0, 0.88, 0.065], rot: [0, 0, s * 0.24], color: 0x9b8360 })
  }
  b.add('solid', bx(w + 0.1, 0.15, 0.25), { pos: [0, top - 0.08, 0], color: 0x473328 })
  const signH = signW / 4.13, signY = top - 0.34 - signH / 2
  hangPlaque(ng, signW, 0, signY, 0.19)
  return b.build('plot-notice')
}

/** 立杆挑匾：杆 + 横挑 + 匾 + 小灯，节点小景的标准门面 */
function plaquePost(ng: Ng, seed: number, name: string, x: number, z: number, h = 2.5, side: 1 | -1 = 1) {
  const rng = new Rng(seed)
  ng.b.add('ground', bx(0.5, 0.22, 0.5), { pos: [x, 0.11, z], color: 0xa8a294 })
  ng.b.add('timber', cyl(0.055, 0.07, h, 6), { pos: [x, h / 2, z], color: 0x6b4a30 })
  // 横挑、匾额、灯笼一律挂在立杆朝街一侧（+z），与 side 无关；side 只决定灯笼挂左还是挂右
  ng.b.add('timber', bx(0.9, 0.06, 0.06), { pos: [x, h - 0.1, z + 0.28], color: 0x5a3f28 })
  hangPlaque(ng, 0.9, x, h - 0.48, z + 0.55, 0)
  lanternAt(ng, x + 0.3 * side, h - 0.86, z + 0.3, 0.72)
}

function lanternAt(ng: Ng, x: number, y: number, z: number, s = 1, paper: number = 0xe8a24a) {
  ng.b.add('solid', cyl(0.014, 0.014, 0.3, 4), { pos: [x, y + 0.16 * s + 0.15, z], color: 0x2a2118 })
  ng.b.add('lanternPaper', new THREE.SphereGeometry(0.22 * s, 9, 6), { pos: [x, y, z], scale: [1, 0.86, 1], color: paper, groundAo: false })
  ng.b.add('solid', cyl(0.12 * s, 0.12 * s, 0.05, 6), { pos: [x, y + 0.2 * s, z], color: 0x6a4a2a })
  ng.b.add('solid', cyl(0.085 * s, 0.085 * s, 0.04, 6), { pos: [x, y - 0.19 * s, z], color: 0x4a3524, groundAo: false })
  for (let k = 0; k < 4; k += 1) {
    const a = (k / 4) * Math.PI * 2 + 0.4
    ng.b.add('solid', bx(0.012 * s, 0.26 * s, 0.012 * s), { pos: [x + Math.cos(a) * 0.21 * s, y, z + Math.sin(a) * 0.21 * s], rot: [0, -a, 0], color: 0x3a2a1e, groundAo: false })
  }
  ng.b.add('solid', new THREE.ConeGeometry(0.035 * s, 0.16 * s, 4), { pos: [x, y - 0.3 * s, z], rot: [Math.PI, 0, 0], color: 0xa8452f, groundAo: false })
}

/** 结伴处：复用街市的匾额图集，把侧幡朝向南口。局部 +z 面街，+x 向南。 */
export function buildWayfarersKit(materials: WorldMaterials, lampY: number): THREE.Group {
  const ng = nodeGeo(materials, 701, '结伴处', '伴')
  const b = ng.b
  const brass = 0xe5b763, ink = 0x2f514c, paper = 0xffe6ad, seal = 0xb33c25
  // 后梁下悬窄背帘，掌册人低头时，正中射线也不会穿过棚子误点茶楼。
  b.add('timber', bx(1.66, 0.05, 0.05), { pos: [0, 2.52, -0.78], color: 0x815b39 })
  for (const x of [-0.71, 0.71]) b.add('solid', cyl(0.012, 0.012, 0.37, 5), { pos: [x, 2.705, -0.78], color: brass })
  b.add('clothTeal', new THREE.PlaneGeometry(1.5, 1.82), { pos: [0, 1.61, -0.78], color: 0xc9dccb, jitter: 0 })
  for (const x of [-0.70, 0.70]) b.add('solid', bx(0.018, 1.82, 0.012), { pos: [x, 1.61, -0.77], color: brass })
  // 从南侧斜看时，横匾沿檐偏向南口，窄屏也能完整读到。
  const plaqueX = 0.17
  hangPlaque(ng, 1.2, plaqueX, lampY + 0.24, 0.94)
  for (const x of [-0.49, 0.49]) b.add('solid', bx(0.035, 0.04, 0.20), { pos: [plaqueX + x, lampY + 0.44, 0.86], color: brass })
  lanternAt(ng, 1.01, lampY + 0.04, 0.63, 0.76, 0xffc971)
  b.add('timber', bx(0.05, 0.05, 1.16), { pos: [1.35, 2.22, 0.20], color: 0x825633 })
  b.add('sign', uvPlane(0.74, 0.94, SIGN_UV.banner), { pos: [1.35, 1.75, 0.06], rot: [0, Math.PI / 2, 0], groundAo: false })
  b.add('solid', bx(0.038, 0.04, 0.79), { pos: [1.35, 1.28, 0.06], color: brass })

  // 摊开的双页名册，右页落在掌册人执笔的范围。
  b.add('solid', bx(0.74, 0.012, 0.46), { pos: [0, 0.942, 0.395], color: 0x9d492d })
  for (const x of [-0.177, 0.177]) {
    b.add('solid', bx(0.342, 0.006, 0.425), { pos: [x, 0.951, 0.395], color: paper, jitter: 0 })
    for (let i = 0; i < 6; i++) {
      b.add('solid', bx(0.011, 0.002, 0.18 + i % 3 * 0.045), { pos: [x + (i - 2.5) * 0.05, 0.955, 0.365], color: ink })
    }
  }
  b.add('solid', bx(0.05, 0.003, 0.05), { pos: [0.285, 0.956, 0.55], color: seal })

  // 立在案边的行路图：山形、朱砂路标、金头卷轴。
  b.add('timber', bx(0.69, 0.54, 0.05), { pos: [-0.81, 1.206, 0.29], color: 0x633e26 })
  b.add('solid', bx(0.63, 0.49, 0.012), { pos: [-0.81, 1.206, 0.32], color: paper })
  for (const y of [0.974, 1.438]) {
    b.add('solid', cyl(0.026, 0.026, 0.72).rotateZ(Math.PI / 2), { pos: [-0.81, y, 0.33], color: brass })
  }
  for (const [x, y] of [[-1.02, 1.33], [-0.91, 1.36], [-0.65, 1.14]]) {
    for (const side of [-1, 1]) b.add('solid', bx(0.10, 0.018, 0.007), { pos: [x + side * 0.03, y, 0.333], rot: [0, 0, -side * 0.9], color: ink })
  }
  const route = [[-1.035, 1.07], [-0.87, 1.19], [-0.75, 1.18], [-0.60, 1.35]]
  route.forEach(([x, y], i) => {
    b.add('solid', cyl(0.024, 0.024, 0.028).rotateX(Math.PI / 2), { pos: [x, y, 0.34], color: seal })
    if (!i) return
    const [u, v] = route[i - 1]
    b.add('solid', bx(Math.hypot(x - u, y - v), 0.012, 0.007), { pos: [(x + u) / 2, (y + v) / 2, 0.335], rot: [0, 0, Math.atan2(y - v, x - u)], color: seal })
  })
  for (const [y, z] of [[1.01, 0.35], [1.01, 0.51], [1.135, 0.43]]) {
    b.add('solid', cyl(0.074, 0.074, 0.52).rotateZ(Math.PI / 2), { pos: [0.825, y, z], color: paper })
    b.add('solid', cyl(0.078, 0.078, 0.052).rotateZ(Math.PI / 2), { pos: [0.825, y, z], color: seal })
  }
  return b.build('wayfarers-register')
}

/** 一小片烧余/火光：发光桶 + 炭块，配点位光由 market 控制 */
function embers(ng: Ng, x: number, y: number, z: number, r = 0.5) {
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + r
    ng.b.add('ground', bx(0.16, 0.12, 0.16), { pos: [x + Math.cos(a) * r * 0.7, y + 0.05, z + Math.sin(a) * r * 0.7], rot: [0, a, 0], color: 0x3a3632 })
  }
  ng.b.add('lanternPaper', new THREE.SphereGeometry(r * 0.55, 8, 6), { pos: [x, y + 0.14, z], scale: [1.2, 0.5, 1.2], color: 0xff9a3a, groundAo: false })
}
// ---------------------------------------------------------------- 业节点：七处 gathering

/** 熔铁坊：敞炉 + 风箱 + 铁水槽 + 铁料车，工坊巷的热源 */
export function buildSmelterNode(materials: WorldMaterials, name: string, seed = 670): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Sm')
  const b = ng.b
  b.add('ground', bx(3.4, 0.24, 2.8), { pos: [0, 0.12, 0], color: 0x9a9184 })
  // 敞炉：砖座 + 炉膛 + 炉口发光 + 小烟囱
  b.add('plaster', bx(2.0, 1.0, 1.5), { pos: [-0.5, 0.74, 0], color: 0x8a7460 })
  b.add('plaster', cyl(0.62, 0.78, 1.5, 8), { pos: [-0.5, 2.0, 0], color: 0x7d6753 })
  b.add('solid', cyl(0.5, 0.5, 0.16, 8), { pos: [-0.5, 2.8, 0], color: 0x4c4a46 })
  b.add('solid', bx(0.9, 0.6, 0.12), { pos: [0.45, 0.9, 0], color: 0x3a3632 })
  b.add('lanternPaper', bx(0.6, 0.4, 0.06), { pos: [0.47, 0.92, 0.01], color: 0xff9a3a, groundAo: false })
  // 风箱 + 鼓风管
  b.add('timber', bx(0.9, 0.5, 0.55), { pos: [-1.9, 0.55, 0.7], rot: [0, 0.5, 0], color: 0x6b4a30 })
  b.add('timber', cyl(0.05, 0.05, 0.8, 5), { pos: [-1.45, 0.55, 0.5], rot: [0, 0.5, Math.PI / 2], color: 0x5a3f28 })
  b.add('solid', cyl(0.09, 0.09, 1.1, 6), { pos: [-0.95, 1.0, 0.35], rot: [0.5, 0, 0.7], color: 0x4c4a46 })
  // 铁水槽 + 成型铁锭
  b.add('ground', bx(1.6, 0.3, 0.5), { pos: [1.15, 0.36, 0.5], color: 0x6a645c })
  b.add('lanternPaper', bx(1.2, 0.05, 0.28), { pos: [1.15, 0.53, 0.5], color: 0xffb055, groundAo: false })
  for (let i = 0; i < 4; i += 1) {
    b.add('solid', bx(0.34, 0.16, 0.2), { pos: [1.0 + (i % 2) * 0.4, 0.32 + Math.floor(i / 2) * 0.18, -0.62], rot: [0, 0.1 * i, 0], color: 0x55555c })
  }
  // 铁料车
  b.add('timber', bx(1.1, 0.3, 0.8), { pos: [0.9, 0.5, -1.35], color: 0x7a5a38 })
  for (const s of [-0.45, 0.45]) b.add('timber', cyl(0.2, 0.2, 0.08, 8), { pos: [0.9 + s, 0.2, -1.35], rot: [0, 0, Math.PI / 2], color: 0x4a4038 })
  b.add('solid', bx(0.6, 0.3, 0.5), { pos: [0.9, 0.8, -1.35], color: 0x55555c })
  embers(ng, -0.5, 0.24, 0.9, 0.42)
  plaquePost(ng, seed + 1, name, 1.9, 1.35, 2.5, 1)
  return ng.b.build('node-smelter')
}

/** 伐木林：原木垛 + 锯架 + 树墩 + 木板堆 */
export function buildLumberNode(materials: WorldMaterials, name: string, seed = 130): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Wd')
  const b = ng.b
  b.add('ground', bx(4.6, 0.14, 3.4), { pos: [0, 0.07, 0], color: 0x8f7f62 })
  // 原木垛：三层交互码放
  const logCols = [0x8a6a44, 0x7a5c3a, 0x93744c]
  for (let row = 0; row < 3; row += 1) {
    const n = 4 - row
    for (let i = 0; i < n; i += 1) {
      b.add('timber', cyl(0.17, 0.17, 3.2, 7), { pos: [-1.35 + i * 0.4 + row * 0.2, 0.17 + row * 0.31, -1.0], rot: [Math.PI / 2, 0, 0], color: logCols[(i + row) % 3] })
    }
  }
  // 锯架上的待锯原木 + 木锯
  for (const sx of [-0.2, 0.5]) b.add('timber', bx(0.12, 0.72, 0.5), { pos: [sx, 0.36, 0.9], rot: [0, 0.12, 0], color: 0x6b4a30 })
  b.add('timber', cyl(0.15, 0.15, 1.4, 7), { pos: [0.15, 0.8, 0.9], rot: [0, 0, Math.PI / 2], color: 0x8a6a44 })
  b.add('metal', bx(0.95, 0.07, 0.12), { pos: [0.15, 0.98, 0.9], rot: [0, 0, 0.06], color: 0x9a9aa2 })
  b.add('timber', bx(0.14, 0.2, 0.05), { pos: [0.56, 0.93, 0.9], color: 0x5a3f28 })
  // 树墩 + 斧
  b.add('timber', cyl(0.3, 0.36, 0.42, 8), { pos: [1.7, 0.21, -0.4], color: 0x7a5c3a })
  b.add('metal', bx(0.3, 0.2, 0.05), { pos: [1.55, 0.55, -0.28], rot: [0.9, 0.4, 0.4], color: 0x8a8a92 })
  b.add('timber', cyl(0.03, 0.035, 0.7, 5), { pos: [1.66, 0.5, -0.22], rot: [0.9, 0.4, 0.4], color: 0x6b4a30 })
  // 木板堆 + 树皮
  for (let i = 0; i < 5; i += 1) b.add('timber', bx(1.3, 0.06, 0.34), { pos: [0.9, 0.05 + i * 0.075, 1.55], rot: [0, 0.03 * i, 0], color: 0xa8834f })
  b.add('leaf', new THREE.IcosahedronGeometry(0.34, 0), { pos: [-1.7, 0.2, 1.3], scale: [1.5, 0.5, 1.1], color: 0x6a5138 })
  plaquePost(ng, seed + 1, name, -2.1, 1.5, 2.5, 1)
  return ng.b.build('node-lumber')
}

/** 铁矿山：岩口 + 木支架矿洞 + 矿车 + 矿石堆 */
export function buildMineNode(materials: WorldMaterials, name: string, seed = 650): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Or')
  const b = ng.b
  // 岩体（几个大面片岩块拼出洞口山体）
  const rock = [0x6f6d64, 0x7d7a6e, 0x63615a]
  for (let i = 0; i < 5; i += 1) {
    const s = 0.9 + (i % 3) * 0.28
    b.add('ground', new THREE.IcosahedronGeometry(s, 0), { pos: [-0.6 + (i % 2) * 1.7, 0.2 + i * 0.42, -1.1 - (i % 2) * 0.5], rot: [i * 0.7, i * 1.3, i * 0.4], scale: [1.25, 0.72, 1], color: rock[i % 3] })
  }
  // 矿洞口：木框架 + 洞内暗部
  b.add('solid', bx(2.2, 0.24, 0.3), { pos: [0, 2.06, -0.62], rot: [0.16, 0, 0], color: 0x5a4630 })
  for (const sx of [-1, 1]) {
    b.add('timber', bx(0.2, 2.1, 0.24), { pos: [sx * 1.0, 1.02, -0.58], rot: [sx * 0.1, 0, 0], color: 0x6b5238 })
  }
  b.add('solid', bx(1.7, 1.7, 0.1), { pos: [0, 1.0, -0.74], color: 0x201c18 })
  // 铁轨 + 矿车（半截在洞里）
  for (const sx of [-0.45, 0.45]) {
    b.add('timber', bx(0.1, 0.08, 3.4), { pos: [sx, 0.06, 0.7], color: 0x5a4630 })
  }
  b.add('solid', bx(1.0, 0.5, 0.7), { pos: [0, 0.45, -0.2], rot: [0, 0, 0], color: 0x55555c })
  b.add('solid', bx(1.04, 0.08, 0.74), { pos: [0, 0.72, -0.2], color: 0x44444a })
  for (const s of [-0.4, 0.4]) for (const zz of [-0.5, 0.1]) b.add('timber', cyl(0.17, 0.17, 0.07, 8), { pos: [s, 0.17, zz], rot: [0, 0, Math.PI / 2], color: 0x3c3a36 })
  // 矿石堆 + 镐
  for (let i = 0; i < 6; i += 1) {
    b.add('ground', new THREE.IcosahedronGeometry(0.22 + (i % 2) * 0.1, 0), { pos: [1.3 + (i % 3) * 0.34, 0.18, -0.5 + Math.floor(i / 3) * 0.4], rot: [i, i * 2, 0], color: i % 2 ? 0x5c5a52 : 0x6d6a5e })
  }
  b.add('metal', cyl(0.03, 0.03, 0.8, 5), { pos: [1.7, 0.5, 0.6], rot: [0.6, 0, 1.1], color: 0x6a6a72 })
  b.add('metal', bx(0.26, 0.12, 0.05), { pos: [1.5, 0.72, 0.68], rot: [0.6, 0, 1.1], color: 0x7a7a82 })
  plaquePost(ng, seed + 1, name, -2.2, 1.2, 2.5, 1)
  return ng.b.build('node-mine')
}

/** 采石场：裁好的石料 + 三脚吊架 + 凿具 */
export function buildQuarryNode(materials: WorldMaterials, name: string, seed = 140): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'St')
  const b = ng.b
  b.add('ground', bx(4.8, 0.14, 3.6), { pos: [0, 0.07, 0], color: 0x9c968a })
  const stoneCols = [0xc2bbaa, 0xb4ad9c, 0xcac3b2]
  // 码好的石料
  for (let r = 0; r < 2; r += 1) {
    for (let i = 0; i < 3 - r; i += 1) {
      b.add('ground', bx(1.0, 0.5, 0.6), { pos: [-1.4 + i * 1.06 + r * 0.5, 0.39 + r * 0.52, -1.0], rot: [0, 0.02 * i, 0], color: stoneCols[(i + r) % 3] })
    }
  }
  // 三脚吊架 + 挂石
  for (const a of [0, 2.1, 4.2]) {
    b.add('timber', cyl(0.07, 0.09, 3.4, 6), { pos: [1.3 + Math.cos(a) * 0.75, 1.7, 0.6 + Math.sin(a) * 0.75], rot: [Math.sin(a) * 0.24, 0, -Math.cos(a) * 0.24], color: 0x6b4a30 })
  }
  b.add('solid', cyl(0.015, 0.015, 1.15, 4), { pos: [1.3, 2.0, 0.6], color: 0x3a2f22 })
  b.add('ground', bx(0.7, 0.44, 0.5), { pos: [1.3, 1.34, 0.6], color: 0xb4ad9c })
  // 凿具 + 半成品
  b.add('ground', bx(0.9, 0.4, 0.6), { pos: [-0.3, 0.3, 1.1], rot: [0, 0.3, 0], color: 0xcac3b2 })
  b.add('metal', cyl(0.03, 0.03, 0.5, 5), { pos: [-0.2, 0.55, 1.1], rot: [0, 0.4, Math.PI / 2 + 0.2], color: 0x7a7a82 })
  b.add('timber', cyl(0.055, 0.07, 0.3, 6), { pos: [0.1, 0.55, 1.0], rot: [0, 0.2, 1.4], color: 0x8a6a44 })
  b.add('ground', new THREE.IcosahedronGeometry(0.3, 0), { pos: [2.0, 0.18, -0.6], scale: [1.3, 0.5, 1], color: 0xa39d8e })
  plaquePost(ng, seed + 1, name, -2.3, 1.4, 2.5, 1)
  return ng.b.build('node-quarry')
}

/** 炭窑：馒头窑 + 窑口 + 柴堆 + 炭篓 */
export function buildKilnNode(materials: WorldMaterials, name: string, seed = 660): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Kl')
  const b = ng.b
  b.add('ground', bx(4.0, 0.2, 3.2), { pos: [0, 0.1, 0], color: 0x8f8274 })
  // 窑体：半球 + 抹泥壳 + 顶烟口
  const dome = new THREE.SphereGeometry(1.5, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2)
  b.add('plaster', dome, { pos: [0, 0.2, 0], scale: [1.15, 0.92, 1], color: 0x7d7364 })
  b.add('ground', cyl(0.3, 0.34, 0.3, 8), { pos: [0, 1.68, 0], color: 0x565048 })
  b.add('solid', cyl(0.18, 0.18, 0.1, 8), { pos: [0, 1.86, 0], color: 0x302c28 })
  // 窑口：拱门 + 火光
  b.add('solid', bx(1.0, 1.0, 0.3), { pos: [0, 0.6, 1.28], color: 0x4c453c })
  b.add('lanternPaper', bx(0.62, 0.6, 0.08), { pos: [0, 0.52, 1.32], color: 0xff9a3a, groundAo: false })
  b.add('ground', bx(1.4, 0.12, 0.9), { pos: [0, 0.14, 1.75], color: 0x6a6156 })
  embers(ng, 0, 0.2, 1.45, 0.4)
  // 柴堆
  for (let i = 0; i < 7; i += 1) {
    b.add('timber', cyl(0.07, 0.08, 1.7, 5), { pos: [1.8, 0.1 + Math.floor(i / 4) * 0.16, -0.9 + (i % 4) * 0.2], rot: [0, 0.1 * i, Math.PI / 2], color: 0x6b4a30 })
  }
  // 炭篓两只
  for (const sx of [-1.4, -1.9]) {
    b.add('timber', cyl(0.32, 0.26, 0.5, 8), { pos: [sx, 0.25, 1.0], color: 0x8a744e })
    b.add('solid', cyl(0.26, 0.26, 0.06, 8), { pos: [sx, 0.52, 1.0], color: 0x2e2a26 })
  }
  plaquePost(ng, seed + 1, name, -2.4, -1.1, 2.5, -1)
  return ng.b.build('node-kiln')
}

/** 秘境拾荒队：破布棚 + 杂物堆 + 篝火圈 + 挂灯 */
export function buildCampNode(materials: WorldMaterials, name: string, seed = 680): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Ru')
  const b = ng.b
  b.add('ground', bx(4.4, 0.12, 3.6), { pos: [0, 0.06, 0], color: 0x86796a })
  // 两面破布棚
  clothPanel(b, 'cloth', { w: 2.0, h: 1.3, x: -0.9, y: 1.05, z: -1.1, color: 0x6a5a48, rot: [-1.15, 0.1, 0.06], segX: 5, segY: 2, sag: 0.07 })
  for (const sx of [-1.8, -0.05]) b.add('timber', cyl(0.045, 0.06, 1.7, 5), { pos: [sx, 0.85, -1.35], rot: [-0.16, 0, 0], color: 0x6b4a30 })
  clothPanel(b, 'cloth', { w: 1.5, h: 1.1, x: 1.25, y: 0.95, z: -1.3, color: 0x5a6452, rot: [-1.2, -0.12, -0.04], segX: 4, segY: 2, sag: 0.06 })
  for (const sx of [0.6, 1.9]) b.add('timber', cyl(0.04, 0.055, 1.5, 5), { pos: [sx, 0.75, -1.5], rot: [-0.2, 0, 0], color: 0x5a4630 })
  // 杂物：箱子、陶罐、散件
  crate(b, -1.7, 0, 0.4, 0.9, 0x7a6244, 0.3)
  crate(b, -1.55, 0.42, 0.5, 0.7, 0x6a5238, 0.8)
  jar(b, 1.6, 0, 0.3, 1.0, 0x6f7f72)
  b.add('solid', new THREE.IcosahedronGeometry(0.2, 0), { pos: [0.9, 0.2, 0.6], rot: [0.4, 0.8, 0.2], color: 0x8a5aa8 })
  b.add('metal', tube([[0.4, 0.06, 1.2], [0.9, 0.1, 1.0], [1.3, 0.05, 1.3]], 0.05, 0.03), { color: 0x9a9aa2 })
  // 篝火圈
  embers(ng, 0.1, 0.12, 0.4, 0.55)
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2
    b.add('ground', bx(0.22, 0.14, 0.16), { pos: [0.1 + Math.cos(a) * 0.62, 0.07, 0.4 + Math.sin(a) * 0.62], rot: [0, a, 0], color: 0x565048 })
  }
  // 挂灯杆
  b.add('timber', cyl(0.05, 0.065, 2.4, 5), { pos: [2.0, 1.2, 1.4], color: 0x5a4630 })
  b.add('timber', bx(0.7, 0.05, 0.05), { pos: [1.7, 2.3, 1.4], color: 0x4a3a28 })
  lanternAt(ng, 1.45, 2.05, 1.4, 0.7, 0xd8543c)
  plaquePost(ng, seed + 1, name, -2.1, 1.6, 2.4, 1)
  return ng.b.build('node-camp')
}

/** 线索追查处：线索墙 + 案桌 + 红绳标记 */
export function buildClueNode(materials: WorldMaterials, name: string, seed = 690): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Cl')
  const b = ng.b
  // 线索板墙：木框 + 底板 + 钉着的纸条 + 红绳
  b.add('timber', bx(2.6, 1.8, 0.1), { pos: [0, 1.5, -0.5], color: 0x6b4a30 })
  b.add('plaster', bx(2.36, 1.56, 0.06), { pos: [0, 1.5, -0.44], color: 0xd8ccb2 })
  const rng = new Rng(seed)
  for (let i = 0; i < 9; i += 1) {
    const px = -0.95 + (i % 3) * 0.95 + rng.range(-0.08, 0.08)
    const py = 1.85 - Math.floor(i / 3) * 0.52
    b.add('sign', bx(0.42, 0.3, 0.02), { pos: [px, py, -0.4], rot: [0, 0, rng.range(-0.1, 0.1)], color: 0xe8dcc0, groundAo: false })
  }
  for (const pts of [[[-0.8, 1.8], [0.2, 1.5], [0.9, 1.85]], [[-0.6, 1.1], [0.5, 1.35], [1.0, 1.1]], [[-0.9, 1.5], [-0.2, 1.15]]]) {
    const v: [number, number, number][] = pts.map((p) => [p[0], p[1], -0.34])
    b.add('solid', tube(v, 0.014, 0.014), { color: 0xb03830 })
  }
  b.add('solid', bx(2.8, 0.14, 0.24), { pos: [0, 2.46, -0.5], color: 0x5a4630 })
  // 支柱
  for (const sx of [-1.1, 1.1]) b.add('timber', cyl(0.07, 0.085, 2.4, 6), { pos: [sx, 1.2, -0.5], color: 0x6b4a30 })
  // 案桌 + 卷宗 + 镇纸
  b.add('timber', bx(1.5, 0.08, 0.8), { pos: [0.3, 0.86, 0.6], color: 0x8a6a48 })
  for (const [sx, sz] of [[-0.55, 0.3], [0.55, 0.3], [-0.55, -0.3], [0.55, -0.3]] as const) {
    b.add('timber', bx(0.08, 0.84, 0.08), { pos: [0.3 + sx, 0.43, 0.6 + sz], color: 0x6b4a30 })
  }
  b.add('sign', bx(0.5, 0.06, 0.36), { pos: [0.1, 0.93, 0.6], rot: [0, 0.2, 0], color: 0xe8dcc0, groundAo: false })
  b.add('solid', bx(0.22, 0.05, 0.07), { pos: [0.62, 0.92, 0.66], color: 0x4a4038 })
  b.add('timber', cyl(0.07, 0.09, 0.3, 6), { pos: [0.85, 1.05, 0.5], color: 0x6b4a30 })
  b.add('timber', cyl(0.24, 0.3, 0.34, 6), { pos: [-0.9, 0.17, 0.75], color: 0x7a8a52 })
  lanternAt(ng, 1.35, 2.2, -0.2, 0.72)
  plaquePost(ng, seed + 1, name, -1.9, 1.2, 2.5, 1)
  return ng.b.build('node-clue')
}
// ---------------------------------------------------------------- 业节点：市井与训练

/** 任务栏：双柱大告示板 + 顶檐 + 长凳 */
export function buildBoardNode(materials: WorldMaterials, name: string, seed = 430): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Bd')
  const b = ng.b
  b.add('ground', bx(3.8, 0.2, 1.6), { pos: [0, 0.1, 0], color: 0x9c968a })
  for (const sx of [-1.55, 1.55]) {
    b.add('timber', bx(0.24, 2.7, 0.28), { pos: [sx, 1.45, -0.3], color: 0x6b4a30 })
    b.add('ground', bx(0.5, 0.24, 0.5), { pos: [sx, 0.12, -0.3], color: 0x8a8478 })
  }
  b.add('timber', bx(3.5, 1.6, 0.12), { pos: [0, 1.85, -0.36], color: 0x7a5c3a })
  b.add('plaster', bx(3.26, 1.36, 0.06), { pos: [0, 1.85, -0.29], color: 0xd8ccb2 })
  const rng = new Rng(seed)
  for (let i = 0; i < 8; i += 1) {
    b.add('sign', bx(0.62, 0.34, 0.02), { pos: [-1.2 + (i % 4) * 0.8, 2.2 - Math.floor(i / 4) * 0.5, -0.25], rot: [0, 0, rng.range(-0.08, 0.08)], color: 0xe8dcc0, groundAo: false })
  }
  // 顶檐：单坡小瓦
  const canopy = new THREE.BoxGeometry(3.9, 0.1, 1.0)
  b.add('roof', canopy, { pos: [0, 2.98, -0.14], rot: [-0.3, 0, 0], color: 0x59697a })
  b.add('solid', bx(3.9, 0.08, 0.1), { pos: [0, 2.82, 0.32], color: 0x5a3f28 })
  // 长凳 + 脚印石
  b.add('timber', bx(2.2, 0.1, 0.44), { pos: [0, 0.42, 0.85], color: 0x8a6a48 })
  for (const sx of [-0.85, 0.85]) b.add('timber', bx(0.12, 0.42, 0.4), { pos: [sx, 0.21, 0.85], color: 0x6b4a30 })
  hangPlaque(ng, 1.1, 0, 2.62, -0.2)
  return ng.b.build('node-board')
}

/** 身法桩：一排梅花桩 + 草靶 + 兵器架 */
export function buildStakesNode(materials: WorldMaterials, name: string, seed = 160): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Pk')
  const b = ng.b
  b.add('ground', new THREE.CircleGeometry(3.0, 18).rotateX(-Math.PI / 2), { pos: [0, 0.03, 0], color: 0xbfae8c })
  const rng = new Rng(seed)
  // 梅花桩：五点，高矮不一
  const spots: [number, number][] = [[-0.9, -0.5], [0.9, -0.5], [0, 0.4], [-1.1, 1.1], [1.1, 1.1]]
  spots.forEach(([px, pz], i) => {
    const h = rng.range(0.55, 1.0)
    b.add('timber', cyl(0.13, 0.16, h, 7), { pos: [px, h / 2, pz], rot: [0, rng.range(0, 3), i === 2 ? 0.05 : 0], color: 0x7a5c3a })
    b.add('timber', cyl(0.17, 0.17, 0.06, 7), { pos: [px, h + 0.03, pz], color: 0x8a6a44 })
  })
  // 草靶：木架 + 草捆
  for (const sx of [-1.9, 1.9]) {
    b.add('timber', cyl(0.07, 0.09, 2.3, 6), { pos: [sx, 1.15, -1.4], color: 0x6b4a30 })
    b.add('timber', cyl(0.07, 0.09, 2.3, 6), { pos: [sx + 0.5, 1.15, -1.4], color: 0x6b4a30 })
    b.add('timber', bx(0.1, 0.1, 0.7), { pos: [sx + 0.25, 2.0, -1.4], color: 0x5a3f28 })
    b.add('leaf', new THREE.CylinderGeometry(0.42, 0.5, 1.1, 8), { pos: [sx + 0.25, 1.15, -1.4], color: 0xa8945a })
  }
  // 兵器架：长枪 + 木刀
  for (const sx of [-2.4, -2.1, -1.8]) {
    b.add('timber', cyl(0.045, 0.05, 2.0, 5), { pos: [sx, 1.0, 1.3], rot: [0.12, 0, 0.06 * sx], color: 0x6b4a30 })
    b.add('metal', bx(0.08, 0.4, 0.03), { pos: [sx - 0.1, 1.85, 1.42], rot: [0.12, 0, 0.06 * sx], color: 0x9a9aa2 })
  }
  for (const sx of [-2.6, -1.6]) b.add('timber', bx(0.1, 0.9, 0.1), { pos: [sx, 0.45, 1.3], color: 0x5a3f28 })
  b.add('timber', bx(1.3, 0.08, 0.1), { pos: [-2.1, 0.9, 1.3], color: 0x5a3f28 })
  plaquePost(ng, seed + 1, name, 2.7, 0.9, 2.5, -1)
  return ng.b.build('node-stakes')
}

/** 嬗变祭坛：石坛 + 铜火钵 + 四柱灵石 */
export function buildAltarNode(materials: WorldMaterials, name: string, seed = 410): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Al')
  const b = ng.b
  b.add('ground', new THREE.CylinderGeometry(2.2, 2.5, 0.3, 8), { pos: [0, 0.15, 0], color: 0xb4ad9c })
  b.add('ground', new THREE.CylinderGeometry(1.7, 1.9, 0.3, 8), { pos: [0, 0.45, 0], color: 0xc2bbaa })
  // 坛面符纹（一圈发光刻线）
  b.add('lanternPaper', new THREE.TorusGeometry(1.2, 0.03, 4, 24).rotateX(Math.PI / 2), { pos: [0, 0.62, 0], color: 0x7fd8c8, groundAo: false })
  // 中央铜火钵
  b.add('metal', cyl(0.34, 0.22, 0.5, 8), { pos: [0, 0.88, 0], color: 0x8a6a3c })
  b.add('metal', cyl(0.4, 0.36, 0.12, 8), { pos: [0, 1.16, 0], color: 0xa8834c })
  embers(ng, 0, 1.2, 0, 0.26)
  // 四角灵石柱
  for (const [sx, sz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]] as const) {
    b.add('ground', bx(0.34, 1.15, 0.26), { pos: [sx, 0.85, sz], rot: [0, 0.78, 0], color: 0x9a9488 })
    b.add('lanternPaper', bx(0.08, 0.5, 0.03), { pos: [sx, 0.9, sz + 0.14 * Math.sign(sz || 1)], color: 0x7fd8c8, groundAo: false })
  }
  // 供盘
  b.add('metal', cyl(0.16, 0.12, 0.08, 8), { pos: [0.6, 0.68, 0.3], color: 0xa8834c })
  for (let i = 0; i < 3; i += 1) b.add('solid', cyl(0.014, 0.014, 0.3, 4), { pos: [0.55 + i * 0.05, 0.85, 0.3], rot: [0, 0, 0.12 * (i - 1)], color: 0x8a6a4a })
  plaquePost(ng, seed + 1, name, -2.5, 0.2, 2.6, 1)
  return ng.b.build('node-altar')
}

/** 许愿池：八角石池 + 莲座水口 + 满池愿钱 */
export function buildPoolNode(materials: WorldMaterials, name: string, seed = 230): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Ws')
  const b = ng.b
  b.add('ground', new THREE.CylinderGeometry(2.35, 2.6, 0.62, 8), { pos: [0, 0.31, 0], color: 0xb8b2a2 })
  b.add('ground', new THREE.CylinderGeometry(1.95, 1.95, 0.1, 8), { pos: [0, 0.6, 0], color: 0xa39d8e })
  // 池水
  b.add('glass', new THREE.CylinderGeometry(1.88, 1.88, 0.06, 8), { pos: [0, 0.56, 0], color: 0x6fd0c8 })
  // 愿钱：几枚沉底的铜钱 + 浮着的荷花
  for (let i = 0; i < 7; i += 1) {
    const a = i * 0.9, r = 0.5 + (i % 3) * 0.42
    b.add('metal', cyl(0.09, 0.09, 0.014, 8), { pos: [Math.cos(a) * r, 0.52, Math.sin(a) * r], color: 0xd8b25a })
  }
  for (const [px, pz, s] of [[0.7, 0.3, 1], [-0.5, -0.6, 0.8], [-0.2, 0.8, 0.7]] as const) {
    b.add('leaf', new THREE.CylinderGeometry(0.24 * s, 0.2 * s, 0.04, 8), { pos: [px, 0.58, pz], color: 0x4f7a3a })
    b.add('leaf', new THREE.SphereGeometry(0.09 * s, 7, 5), { pos: [px + 0.04, 0.64, pz], scale: [1, 0.7, 1.3], color: 0xe8a8b8 })
  }
  // 中央莲座水口
  b.add('ground', cyl(0.3, 0.42, 0.9, 8), { pos: [0, 1.0, 0], color: 0xa8a294 })
  b.add('ground', new THREE.SphereGeometry(0.34, 9, 7), { pos: [0, 1.5, 0], scale: [1, 0.8, 1], color: 0xc2bbaa })
  b.add('metal', tube([[0, 1.66, 0], [0.12, 1.86, 0.08], [0.3, 1.92, 0.02]], 0.06, 0.08), { color: 0xd8b25a })
  // 四角石灯柱
  for (const [sx, sz] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]] as const) {
    b.add('ground', bx(0.4, 1.0, 0.4), { pos: [sx, 0.5, sz], color: 0xa8a294 })
    lanternAt(ng, sx, 1.18, sz, 0.78)
  }
  plaquePost(ng, seed + 1, name, 2.8, 1.6, 2.6, 1)
  return ng.b.build('node-pool')
}

/** 幸运大转盘：彩轮 + 指针 + 奖品架，转盘由 market.update 驱动旋转 */
export function buildWheelNode(materials: WorldMaterials, name: string, seed = 270): { group: THREE.Group; wheel: THREE.Group } {
  const ng = nodeGeo(materials, seed, name, 'Lk')
  const b = ng.b
  b.add('ground', bx(3.4, 0.16, 2.6), { pos: [0, 0.08, 0], color: 0x9c9184 })
  // 底柜 + 台面
  b.add('timber', bx(2.6, 0.9, 0.9), { pos: [0, 0.53, -0.4], color: 0x8a5a3c })
  b.add('solid', bx(2.7, 0.08, 1.0), { pos: [0, 1.0, -0.4], color: 0xb08a5a })
  // A 字架
  for (const sx of [-0.95, 0.95]) b.add('timber', bx(0.14, 2.9, 0.14), { pos: [sx, 1.95, -0.4], rot: [0, 0, sx > 0 ? -0.12 : 0.12], color: 0x6b4a30 })
  b.add('timber', bx(2.2, 0.12, 0.12), { pos: [0, 3.1, -0.4], color: 0x5a3f28 })
  // 布幔顶
  clothPanel(b, 'cloth', { w: 2.9, h: 0.8, x: 0, y: 3.35, z: -0.15, color: 0xc9782f, rot: [-1.2, 0, 0], segX: 6, segY: 2, sag: 0.05 })
  // 彩轮（独立组，绕 Z 轴转）
  const wheel = new THREE.Group()
  const wb = new GeoBuilder(materials, seed * 7 + 3)
  const cols = [0xc4443a, 0xd8b45e, 0x2f7d7a, 0xc9782f, 0x8a5aa8, 0x6f9a5c, 0x3f6f9a, 0xc98a34]
  for (let i = 0; i < 8; i += 1) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2
    const r0 = 0.16, r1 = 1.06
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      Math.cos(a0) * r0, Math.sin(a0) * r0, 0.06, Math.cos(a1) * r0, Math.sin(a1) * r0, 0.06, Math.cos(a1) * r1, Math.sin(a1) * r1, 0.06,
      Math.cos(a0) * r0, Math.sin(a0) * r0, 0.06, Math.cos(a1) * r1, Math.sin(a1) * r1, 0.06, Math.cos(a0) * r1, Math.sin(a0) * r1, 0.06,
      Math.cos(a1) * r1, Math.sin(a1) * r1, 0.02, Math.cos(a0) * r0, Math.sin(a0) * r0, 0.02, Math.cos(a0) * r1, Math.sin(a0) * r1, 0.02,
    ], 3))
    g.computeVertexNormals()
    wb.add('solid', g, { color: cols[i], groundAo: false })
    const am = (a0 + a1) / 2
    wb.add('solid', cyl(0.035, 0.035, 0.1, 6), { pos: [Math.cos(am) * 1.0, Math.sin(am) * 1.0, 0.1], rot: [Math.PI / 2, 0, 0], color: 0xd8b45e })
  }
  wb.add('solid', cyl(0.16, 0.16, 0.22, 8), { pos: [0, 0, 0.04], rot: [Math.PI / 2, 0, 0], color: 0x8a6a3c })
  wb.add('metal', new THREE.TorusGeometry(1.08, 0.045, 5, 20), { pos: [0, 0, 0.04], color: 0xd8b25a })
  wheel.add(wb.build('wheel-disc'))
  wheel.position.set(0, 2.28, -0.28)
  // 指针
  b.add('metal', bx(0.07, 0.5, 0.05), { pos: [0, 1.32, -0.14], rot: [0, 0, 0.25], color: 0xd8b25a })
  // 奖品架
  for (let i = 0; i < 4; i += 1) {
    jar(b, -0.9 + i * 0.6, 1.04, -0.4, 0.7, i % 2 ? 0x8f5a3c : 0x6f7f72)
  }
  basket(b, -1.1, 1.04, 0.35, 0.26, 0xb08a5a)
  crate(b, 1.35, 0, 0.5, 0.8, 0x9a7248, 0.4)
  plaquePost(ng, seed + 1, name, -1.9, 1.1, 2.6, 1)
  const group = b.build('node-wheel')
  group.add(wheel)
  return { group, wheel }
}

/** 个人交易市场：三张草席摊 + 竹伞 + 散货 */
export function buildFleaNode(materials: WorldMaterials, name: string, seed = 400): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Mk')
  const b = ng.b
  b.add('ground', bx(4.6, 0.1, 3.4), { pos: [0, 0.05, 0], color: 0xa89c84 })
  const rng = new Rng(seed)
  // 三张摊位席
  const mats: [number, number][] = [[-1.3, -0.4], [0.3, -0.6], [1.4, 0.4]]
  mats.forEach(([mx, mz], i) => {
    b.add('timber', bx(1.5, 0.06, 1.1), { pos: [mx, 0.09, mz], rot: [0, rng.range(-0.2, 0.2), 0], color: 0xb0985e })
    for (let k = 0; k < 3; k += 1) {
      const kind = rng.int(0, 2)
      const gx = mx + rng.range(-0.5, 0.5), gz = mz + rng.range(-0.35, 0.35)
      if (kind === 0) basket(b, gx, 0.12, gz, 0.2, 0xb08a5a)
      else if (kind === 1) jar(b, gx, 0.12, gz, 0.8, 0x8f5a3c)
      else b.add('solid', bx(0.34, 0.2, 0.24), { pos: [gx, 0.22, gz], rot: [0, rng.range(0, 2), 0], color: 0x9a7248 })
    }
    if (i < 2) {
      // 竹伞
      b.add('timber', cyl(0.035, 0.045, 2.3, 5), { pos: [mx, 1.15, mz], color: 0x8a9460 })
      b.add('clothTeal', new THREE.ConeGeometry(1.0, 0.42, 9), { pos: [mx, 2.2, mz], color: i ? 0x3f6f9a : 0xc9782f })
      b.add('timber', cyl(0.02, 0.02, 0.3, 4), { pos: [mx, 2.42, mz], color: 0x5c6640 })
    }
  })
  // 招牌凳
  b.add('timber', bx(1.0, 0.07, 0.5), { pos: [-2.0, 0.5, 0.9], rot: [0, 0.4, 0], color: 0x8a6a48 })
  for (const [sx, sz] of [[-2.35, 0.75], [-1.65, 1.05]] as const) b.add('timber', bx(0.09, 0.5, 0.09), { pos: [sx, 0.25, sz], color: 0x6b4a30 })
  hangPlaque(ng, 0.9, -2.0, 0.95, 1.2, 0.4)
  return ng.b.build('node-flea')
}

/** 鲜花店：花架 + 花桶 + 遮阳布 */
export function buildFlowerNode(materials: WorldMaterials, name: string, seed = 290): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Fl')
  const b = ng.b
  b.add('ground', bx(3.0, 0.12, 2.4), { pos: [0, 0.06, 0], color: 0x9a9184 })
  // 双层花架
  b.add('timber', bx(2.4, 0.07, 0.7), { pos: [0, 0.62, -0.5], color: 0x8a6a48 })
  b.add('timber', bx(2.4, 0.07, 0.7), { pos: [0, 1.18, -0.5], color: 0x8a6a48 })
  for (const sx of [-1.1, 1.1]) for (const sz of [-0.75, -0.25]) b.add('timber', bx(0.09, 1.22, 0.09), { pos: [sx, 0.61, sz], color: 0x6b4a30 })
  const fCols = [0xe8a8b8, 0xd8543c, 0xf2d06a, 0xc48ac8, 0xf6f0e2, 0x8fae5a]
  const rng = new Rng(seed)
  let fi = 0
  for (let row = 0; row < 2; row += 1) {
    for (let i = 0; i < 5; i += 1) {
      const px = -0.95 + i * 0.48
      const py = 0.66 + row * 0.56
      b.add('solid', cyl(0.12, 0.09, 0.16, 7), { pos: [px, py, -0.5], color: 0x8a5a3c })
      b.add('leaf', new THREE.IcosahedronGeometry(0.13, 0), { pos: [px + rng.range(-0.04, 0.04), py + 0.2, -0.5 + rng.range(-0.04, 0.04)], color: fCols[fi++ % fCols.length] })
    }
  }
  // 地上花桶
  for (const [px, pz] of [[-0.9, 0.5], [0.1, 0.6], [1.0, 0.45]] as const) {
    b.add('timber', cyl(0.24, 0.2, 0.34, 8), { pos: [px, 0.17, pz], color: 0x7a8a52 })
    for (let k = 0; k < 4; k += 1) {
      const a = k * 1.7
      b.add('leaf', new THREE.SphereGeometry(0.11, 6, 5), { pos: [px + Math.cos(a) * 0.13, 0.42, pz + Math.sin(a) * 0.13], color: fCols[(k + 2) % fCols.length] })
    }
  }
  // 遮阳布
  clothPanel(b, 'cloth', { w: 2.7, h: 0.85, x: 0, y: 1.72, z: 0.15, color: 0x7a9a5c, rot: [-1.15, 0, 0], segX: 5, segY: 2, sag: 0.05 })
  for (const sx of [-1.2, 1.2]) b.add('timber', cyl(0.04, 0.05, 1.8, 5), { pos: [sx, 0.9, 0.1], rot: [-0.12, 0, 0], color: 0x8a9460 })
  // 水壶
  b.add('metal', cyl(0.14, 0.17, 0.24, 7), { pos: [1.55, 0.18, -0.3], color: 0x8a8a92 })
  b.add('metal', tube([[1.66, 0.26, -0.3], [1.86, 0.34, -0.3]], 0.04, 0.05), { color: 0x8a8a92 })
  plaquePost(ng, seed + 1, name, 1.9, 1.3, 2.4, -1)
  return ng.b.build('node-flower')
}
// ---------------------------------------------------------------- 业节点：八处 work 小景

/** 搬运工歇脚处：货箱垛 + 扁担架 + 绳圈 */
export function buildPorterNode(materials: WorldMaterials, name: string, seed = 320): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Lk')
  const b = ng.b
  b.add('ground', bx(2.6, 0.1, 2.0), { pos: [0, 0.05, 0], color: 0x9a9184 })
  crate(b, -0.6, 0, -0.2, 1.0, 0x9a7248, 0.2)
  crate(b, -0.5, 0.46, -0.1, 0.85, 0x8a6238, 0.5)
  crate(b, 0.45, 0, 0.3, 0.9, 0x7a5c3a, 0.9)
  // A 字扁担架
  for (const sx of [0.9, 1.35]) b.add('timber', cyl(0.045, 0.055, 1.5, 5), { pos: [sx, 0.75, 0.2], rot: [0, 0, sx > 1.1 ? -0.14 : 0.14], color: 0x8a6a44 })
  b.add('timber', cyl(0.03, 0.03, 1.3, 5), { pos: [1.12, 1.42, 0.2], rot: [0, 0, Math.PI / 2], color: 0x6b4a30 })
  b.add('timber', bx(0.4, 0.26, 0.3), { pos: [0.9, 1.22, 0.2], rot: [0, 0.1, 0], color: 0x9a7248 })
  b.add('timber', bx(0.4, 0.26, 0.3), { pos: [1.35, 1.22, 0.2], rot: [0, -0.08, 0], color: 0x8a6238 })
  // 绳圈 + 麻袋
  b.add('solid', new THREE.TorusGeometry(0.24, 0.035, 4, 10).rotateX(Math.PI / 2), { pos: [-1.0, 0.06, 0.6], color: 0x8a744e })
  b.add('solid', new THREE.SphereGeometry(0.26, 7, 5), { pos: [-0.95, 0.24, 0.6], scale: [1, 0.72, 1], color: 0xb8a476 })
  hangPlaque(ng, 0.8, 0, 1.8, -0.85)
  b.add('timber', cyl(0.04, 0.05, 1.9, 5), { pos: [0, 0.95, -0.9], color: 0x6b4a30 })
  b.add('timber', bx(0.6, 0.05, 0.05), { pos: [0, 1.86, -0.75], color: 0x5a3f28 })
  return ng.b.build('node-porter')
}

/** 酒馆服务生茶水摊：条案 + 茶壶 + 托盘 */
export function buildWaiterNode(materials: WorldMaterials, name: string, seed = 330): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Te')
  const b = ng.b
  b.add('ground', bx(1.9, 0.1, 1.3), { pos: [0, 0.05, 0], color: 0x9a9184 })
  b.add('timber', bx(1.3, 0.07, 0.6), { pos: [0, 0.82, 0], color: 0x8a6a48 })
  for (const [sx, sz] of [[-0.55, 0.2], [0.55, 0.2], [-0.55, -0.2], [0.55, -0.2]] as const) b.add('timber', bx(0.08, 0.8, 0.08), { pos: [sx, 0.41, sz], color: 0x6b4a30 })
  // 茶壶 + 倒扣的碗 + 托盘
  b.add('solid', cyl(0.13, 0.16, 0.2, 8), { pos: [-0.3, 0.95, 0], color: 0x6f7f72 })
  b.add('solid', cyl(0.05, 0.03, 0.1, 6), { pos: [-0.3, 1.1, 0], color: 0x6f7f72 })
  b.add('solid', tube([[-0.18, 0.95, 0], [-0.08, 0.99, 0.04]], 0.025, 0.03), { color: 0x6f7f72 })
  for (let i = 0; i < 4; i += 1) b.add('solid', cyl(0.06, 0.05, 0.05, 7), { pos: [0.15 + (i % 2) * 0.16, 0.88, -0.08 + Math.floor(i / 2) * 0.16], color: 0xd8cba8 })
  b.add('timber', cyl(0.16, 0.13, 0.03, 8), { pos: [0.42, 0.87, 0.12], color: 0xb08a5a })
  // 茶案后沿：架脚撑起布巾横杆和茶盏搁板，让壶把与杯口在眼高下分层。
  for (const x of [-0.35, 0.35]) b.add('timber', bx(0.042, 0.86, 0.045), { pos: [x, 1.28, -0.27], color: 0x624029 })
  b.add('timber', moulding(0.78, 0.085, 0.19, 0.012), { pos: [0, 1.135, -0.196], color: 0x936239 })
  for (const x of [-0.22, -0.06]) b.add('solid', cyl(0.066, 0.035, 0.076, 14), { pos: [x, 1.215, -0.19], color: 0x91b9ad })
  b.add('timber', cyl(0.03, 0.03, 0.7, 8), { pos: [0, 1.35, -0.28], rot: [0, 0, Math.PI / 2], color: 0x5a3f28 })
  b.add('cloth', bx(0.2, 0.3, 0.02), { pos: [0.18, 1.18, -0.28], color: 0xd8dcd0 })
  hangPlaque(ng, 0.72, 0, 1.62, -0.3)
  return ng.b.build('node-waiter')
}

/** 巡逻守卫岗：兵器架 + 木盾 + 腰牌案 */
export function buildGuardNode(materials: WorldMaterials, name: string, seed = 340): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Gd')
  const b = ng.b
  b.add('ground', bx(2.2, 0.1, 1.6), { pos: [0, 0.05, 0], color: 0x9a9184 })
  // 兵器架：三杆长枪
  for (let i = 0; i < 3; i += 1) {
    b.add('timber', cyl(0.04, 0.045, 2.3, 5), { pos: [-0.5 + i * 0.22, 1.15, -0.3], rot: [0.1, 0, 0.03 * (i - 1)], color: 0x6b4a30 })
    b.add('metal', bx(0.07, 0.44, 0.03), { pos: [-0.5 + i * 0.22 - 0.1, 2.15, -0.26], rot: [0.1, 0, 0.03 * (i - 1)], color: 0x9a9aa2 })
  }
  for (const sx of [-0.72, 0.1]) b.add('timber', bx(0.1, 1.0, 0.1), { pos: [sx, 0.5, -0.3], color: 0x5a3f28 })
  b.add('timber', bx(0.95, 0.08, 0.08), { pos: [-0.3, 0.92, -0.3], color: 0x5a3f28 })
  // 圆木盾立在架上
  b.add('timber', cyl(0.42, 0.42, 0.07, 12), { pos: [0.62, 0.85, -0.32], rot: [0.18, 0, 0.12], color: 0x7a5c3a })
  b.add('metal', new THREE.TorusGeometry(0.42, 0.03, 4, 14).rotateX(0.18).rotateY(0.12), { pos: [0.62, 0.85, -0.32], color: 0x8a6a3c })
  b.add('metal', cyl(0.1, 0.1, 0.05, 8), { pos: [0.62, 0.85, -0.27], rot: [0.18, 0, 0.12], color: 0xd8b25a })
  // 腰牌小案
  b.add('timber', bx(0.6, 0.06, 0.4), { pos: [0.5, 0.72, 0.4], color: 0x8a6a48 })
  b.add('timber', cyl(0.05, 0.06, 0.7, 5), { pos: [0.5, 0.36, 0.4], color: 0x6b4a30 })
  hangPlaque(ng, 0.78, 0, 1.9, 0.4)
  b.add('timber', cyl(0.04, 0.05, 2.0, 5), { pos: [0, 1.0, 0.32], color: 0x6b4a30 })
  return ng.b.build('node-guard')
}

/** 赌场荷官桌：方桌 + 骰盅 + 筹码 + 四凳 */
export function buildDealerNode(materials: WorldMaterials, name: string, seed = 370): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Di')
  const b = ng.b
  b.add('ground', bx(2.6, 0.1, 2.6), { pos: [0, 0.05, 0], color: 0x9a9184 })
  b.add('timber', bx(1.5, 0.1, 1.5), { pos: [0, 0.86, 0], color: 0x7a5a38 })
  b.add('clothTeal', bx(1.34, 0.02, 1.34), { pos: [0, 0.92, 0], color: 0x274f4c })
  b.add('solid', cyl(0.5, 0.5, 0.02, 12), { pos: [0, 0.935, 0], color: 0x2a4644 })
  for (const [sx, sz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]] as const) b.add('timber', bx(0.1, 0.84, 0.1), { pos: [sx, 0.43, sz], color: 0x5a3f28 })
  // 骰盅 + 骰子 + 筹码堆
  b.add('solid', cyl(0.09, 0.11, 0.14, 8), { pos: [0.25, 1.01, 0.2], color: 0x4a3626 })
  b.add('solid', cyl(0.1, 0.1, 0.03, 8), { pos: [0.25, 1.09, 0.2], color: 0x6a5238 })
  for (let i = 0; i < 3; i += 1) {
    b.add('solid', bx(0.045, 0.045, 0.045), { pos: [-0.2 + i * 0.06, 0.95 + i * 0.02, -0.15], rot: [i, i * 2, 0], color: 0xe8e2d2 })
  }
  for (const [px, pz] of [[-0.4, 0.3], [0.35, -0.35], [-0.15, -0.4]] as const) {
    for (let i = 0; i < 4; i += 1) b.add('solid', cyl(0.05, 0.05, 0.016, 8), { pos: [px, 0.945 + i * 0.018, pz], color: i % 2 ? 0xd8b25a : 0xc4443a })
  }
  // 临巷三面设座，靠墙一侧留给荷官站立。
  for (const [sx, sz] of [[-1.08, 0], [1.08, 0], [0, 1.08]] as const) {
    b.add('timber', cyl(0.26, 0.3, 0.44, 8), { pos: [sx, 0.22, sz], color: 0x7a8a52 })
    b.add('solid', cyl(0.28, 0.28, 0.05, 8), { pos: [sx, 0.46, sz], color: 0x8a9460 })
  }
  // 灯杆
  b.add('timber', cyl(0.05, 0.06, 2.5, 5), { pos: [1.15, 1.25, 1.15], color: 0x6b4a30 })
  b.add('timber', bx(2.48, 0.065, 0.08), { pos: [0, 2.42, 1.15], color: 0x5a3f28 })
  for (const x of [-0.85, 0.85]) lanternAt(ng, x, 1.99, 1.15, 0.72, 0xd8543c)
  // 横匾悬在通巷一侧，正面可读且能直接点到，无需横贯两栋楼的背屏。
  hangPlaque(ng, 1.05, 0, 1.55, 1.15)
  b.add('timber', cyl(0.05, 0.06, 2.5, 6), { pos: [-1.15, 1.25, 1.15], color: 0x6b4a30 })
  for (const x of [-0.4, 0.4]) b.add('solid', cyl(0.012, 0.012, 0.63, 5), { pos: [x, 2.075, 1.15], color: 0xa48147 })
  return ng.b.build('node-dealer')
}

/** 信使快递：邮包架 + 包裹堆 + 小旗 */
export function buildCourierNode(materials: WorldMaterials, name: string, seed = 360): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Co')
  const b = ng.b
  b.add('ground', bx(2.4, 0.1, 1.8), { pos: [0, 0.05, 0], color: 0x9a9184 })
  // 邮包架：木框 + 钩上的褡裢
  for (const sx of [-0.7, 0.7]) b.add('timber', cyl(0.055, 0.07, 1.9, 5), { pos: [sx, 0.95, -0.3], color: 0x6b4a30 })
  b.add('timber', bx(1.7, 0.1, 0.1), { pos: [0, 1.8, -0.3], color: 0x5a3f28 })
  for (let i = 0; i < 3; i += 1) {
    b.add('timber', bx(0.3, 0.24, 0.12), { pos: [-0.5 + i * 0.5, 1.62, -0.3], color: i % 2 ? 0x8a6a44 : 0x7a5c3a })
    b.add('solid', tube([[-0.5 + i * 0.5, 1.74, -0.3], [-0.5 + i * 0.5, 1.8, -0.3]], 0.015, 0.02), { color: 0x3a2f22 })
  }
  // 包裹堆 + 竹篓
  b.add('timber', bx(0.5, 0.3, 0.4), { pos: [0.6, 0.17, 0.3], rot: [0, 0.3, 0], color: 0x9a7248 })
  b.add('timber', bx(0.44, 0.28, 0.36), { pos: [0.55, 0.46, 0.35], rot: [0, 0.8, 0], color: 0x8a6238 })
  b.add('timber', cyl(0.26, 0.2, 0.4, 7), { pos: [-0.75, 0.22, 0.35], color: 0x8a9460 })
  // 小旗
  b.add('timber', cyl(0.035, 0.045, 2.4, 5), { pos: [-1.0, 1.2, 0.6], color: 0x6b4a30 })
  b.add('cloth', bx(0.34, 0.24, 0.02), { pos: [-0.83, 2.2, 0.6], color: 0x3f6f9a })
  hangPlaque(ng, 0.8, 0, 2.0, 0.35)
  b.add('timber', cyl(0.04, 0.05, 2.1, 5), { pos: [0, 1.05, 0.35], color: 0x6b4a30 })
  b.add('timber', bx(0.55, 0.05, 0.05), { pos: [0, 2.05, 0.22], color: 0x5a3f28 })
  return ng.b.build('node-courier')
}

/** 夜间睡岗：披檐窝棚 + 长凳 + 卷被 + 酒葫芦 */
export function buildSleeperNode(materials: WorldMaterials, name: string, seed = 380): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Nw')
  const b = ng.b
  b.add('ground', bx(2.8, 0.1, 2.0), { pos: [0, 0.05, 0], color: 0x8f8578 })
  // 窝棚：两柱 + 斜披
  for (const sx of [-0.9, 0.9]) {
    b.add('timber', cyl(0.06, 0.075, 1.9, 6), { pos: [sx, 0.95, -0.7], color: 0x6b4a30 })
    b.add('timber', cyl(0.05, 0.06, 1.3, 6), { pos: [sx, 0.55, 0.5], rot: [0.6, 0, 0], color: 0x5a3f28 })
  }
  const roof = new THREE.BoxGeometry(2.4, 0.08, 1.9)
  b.add('leaf', roof, { pos: [0, 1.95, -0.1], rot: [-0.55, 0, 0], color: 0x5c6a48 })
  b.add('timber', bx(2.4, 0.07, 0.08), { pos: [0, 1.62, 0.72], color: 0x5a3f28 })
  // 长凳铺板 + 卷被
  b.add('timber', bx(1.9, 0.1, 0.7), { pos: [0, 0.4, 0.1], color: 0x8a6a48 })
  for (const sx of [-0.8, 0.8]) b.add('timber', bx(0.12, 0.38, 0.64), { pos: [sx, 0.19, 0.1], color: 0x6b4a30 })
  b.add('cloth', new THREE.CylinderGeometry(0.14, 0.14, 1.1, 8).rotateZ(Math.PI / 2), { pos: [0, 0.56, 0.02], color: 0x6a7a8a })
  // 更锣 + 酒葫芦
  b.add('metal', cyl(0.2, 0.22, 0.12, 10), { pos: [-1.2, 0.1, 0.5], rot: [0.4, 0, 0.2], color: 0x6a5a42 })
  gourd(b, 1.15, 0.46, 0.35, 0.8, 0xc8a24a)
  // 没点的纸灯笼挂在棚柱
  b.add('solid', cyl(0.012, 0.012, 0.26, 4), { pos: [0.85, 1.6, -0.55], color: 0x2a2118 })
  b.add('plaster', new THREE.SphereGeometry(0.17, 8, 6), { pos: [0.85, 1.42, -0.55], scale: [1, 0.9, 1], color: 0xcabfa4 })
  hangPlaque(ng, 0.76, 0, 1.7, -0.9)
  return ng.b.build('node-sleeper')
}

/** 后院猪圈：篱笆圈 + 石槽 + 猪 + 草料 */
export function buildPigstyNode(materials: WorldMaterials, name: string, seed = 390): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Pg')
  const b = ng.b
  b.add('ground', bx(3.6, 0.1, 3.0), { pos: [0, 0.05, 0], color: 0x8f8578 })
  // 篱笆：三面围，开口朝街
  const fence = (x0: number, z0: number, x1: number, z1: number) => {
    const dx = x1 - x0, dz = z1 - z0
    const len = Math.hypot(dx, dz)
    const ry = Math.atan2(dx, dz)
    const n = Math.max(2, Math.round(len / 0.55))
    for (let i = 0; i <= n; i += 1) {
      const t = i / n
      b.add('timber', cyl(0.04, 0.05, 0.85, 5), { pos: [x0 + dx * t, 0.42, z0 + dz * t], color: 0x7a5c3a })
    }
    for (const hy of [0.35, 0.68]) {
      b.add('timber', box(Math.hypot(dx, dz) * 0.02 + 0.05, 0.07, 0.05), { pos: [(x0 + x1) / 2, hy, (z0 + z1) / 2], rot: [0, ry, 0], color: 0x6b4a30 })
    }
  }
  fence(-1.5, -1.2, 1.5, -1.2)
  fence(-1.5, -1.2, -1.5, 1.2)
  fence(1.5, -1.2, 1.5, 1.2)
  // 猪棚一角
  const shed = new THREE.BoxGeometry(1.2, 0.07, 1.0)
  b.add('leaf', shed, { pos: [0.85, 1.0, -0.6], rot: [-0.3, 0, 0], color: 0x5c6a48 })
  for (const sx of [0.35, 1.35]) b.add('timber', cyl(0.05, 0.06, 1.0, 5), { pos: [sx, 0.5, -0.9], color: 0x6b4a30 })
  // 猪：低模粉豚
  const pig = 0xd89a8a
  b.add('solid', new THREE.SphereGeometry(0.32, 8, 6), { pos: [0.2, 0.34, 0.2], scale: [1.4, 0.95, 0.9], color: pig })
  b.add('solid', new THREE.SphereGeometry(0.16, 7, 5), { pos: [0.62, 0.4, 0.2], color: pig })
  b.add('solid', cyl(0.05, 0.07, 0.08, 6), { pos: [0.76, 0.38, 0.2], rot: [0, 0, Math.PI / 2], color: 0xc47f72 })
  for (const sx of [-0.1, 0.1]) b.add('solid', new THREE.ConeGeometry(0.06, 0.1, 4), { pos: [0.6, 0.54, 0.2 + sx], rot: [0.2, 0, 0], color: 0xc47f72 })
  for (const lx of [0.42, 0.06]) for (const lz of [0.08, 0.32]) b.add('solid', cyl(0.045, 0.05, 0.18, 5), { pos: [lx, 0.09, lz], color: pig })
  // 石槽 + 草料
  b.add('ground', bx(0.8, 0.24, 0.4), { pos: [-0.9, 0.16, 0.4], color: 0x9a9488 })
  b.add('leaf', new THREE.IcosahedronGeometry(0.2, 0), { pos: [-0.9, 0.3, 0.4], scale: [1.4, 0.5, 0.9], color: 0xa8945a })
  b.add('timber', cyl(0.16, 0.13, 0.3, 7), { pos: [1.0, 0.17, 0.5], color: 0x8a6a44 })
  hangPlaque(ng, 0.8, -1.0, 1.5, 0.8)
  // 立柱在匾后顶住背板，不能压到牌面
  b.add('timber', cyl(0.04, 0.05, 1.7, 5), { pos: [-1.0, 0.85, 0.72], color: 0x6b4a30 })
  return ng.b.build('node-pigsty')
}
// ---------------------------------------------------------------- 碑林 · 戏台 · 悟道室

/** 酒馆老板的雕像：石台 + 雕像；locked 时罩布封闭，built 时揭幕 */
export function buildStatueNode(materials: WorldMaterials, name: string, status: string, seed = 300): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Id')
  const b = ng.b
  const locked = isLockedStatus(status)
  b.add('ground', new THREE.CylinderGeometry(1.5, 1.7, 0.35, 8), { pos: [0, 0.17, 0], color: 0xb4ad9c })
  b.add('ground', new THREE.CylinderGeometry(1.1, 1.2, 0.4, 8), { pos: [0, 0.52, 0], color: 0xc2bbaa })
  if (locked) {
    // 未解锁：整像罩着粗麻布， ropes 捆紧，前立木屏 + 禁牌
    b.add('plaster', new THREE.CylinderGeometry(0.62, 0.78, 2.0, 9), { pos: [0, 1.72, 0], color: 0x9a9184 })
    b.add('plaster', new THREE.SphereGeometry(0.55, 9, 7), { pos: [0, 2.86, 0], scale: [0.9, 1, 0.9], color: 0x9a9184 })
    for (const hy of [1.15, 1.9, 2.6]) {
      b.add('solid', new THREE.TorusGeometry(0.68 - (hy - 1.9) * (hy > 1.9 ? 0.22 : -0.1), 0.035, 4, 12).rotateX(Math.PI / 2), { pos: [0, hy, 0], color: 0x6a5a44 })
    }
    b.add('solid', bx(1.7, 1.1, 0.08), { pos: [0, 0.95, 1.35], rot: [0.06, 0, 0], color: 0x6b4a30 })
    b.add('sign', uvPlane(0.5, 0.7, SIGN_UV.banner), { pos: [0, 1.0, 1.42], groundAo: false })
    for (const sx of [-0.7, 0.7]) b.add('timber', cyl(0.05, 0.06, 1.5, 5), { pos: [sx, 0.75, 1.5], color: 0x5a3f28 })
    // 台沿四盆未摆的供品
    for (const sx of [-1.0, 1.0]) {
      b.add('timber', cyl(0.16, 0.13, 0.26, 7), { pos: [sx, 0.8, 0.8], color: 0x8a6a44 })
    }
  } else {
    // 已揭幕：抱剑而立的店祖像
    b.add('solid', cyl(0.3, 0.42, 1.3, 8), { pos: [0, 1.4, 0], color: 0x8a94a0 })
    b.add('solid', new THREE.SphereGeometry(0.24, 8, 6), { pos: [0, 2.2, 0], scale: [0.9, 1, 0.9], color: 0x8a94a0 })
    b.add('solid', new THREE.SphereGeometry(0.2, 8, 6), { pos: [0, 2.5, -0.03], scale: [1, 0.9, 0.9], color: 0x6a7480 })
    b.add('metal', box(0.09, 1.3, 0.05), { pos: [0.34, 1.7, -0.1], rot: [0, 0, -0.12], color: 0xb8935a })
    b.add('solid', new THREE.TorusGeometry(0.5, 0.06, 5, 16).rotateX(Math.PI / 2), { pos: [0, 0.78, 0], color: 0x9a9488 })
    // 供案 + 香炉
    b.add('ground', bx(1.3, 0.7, 0.5), { pos: [0, 0.85, 1.15], color: 0xa8a294 })
    b.add('solid', cyl(0.16, 0.12, 0.2, 8), { pos: [0, 1.3, 1.15], color: 0x7a6a52 })
    for (let i = 0; i < 3; i += 1) {
      b.add('solid', cyl(0.01, 0.01, 0.3, 4), { pos: [-0.06 + i * 0.06, 1.5, 1.15], color: 0x8a6a4a })
      b.add('lanternPaper', new THREE.SphereGeometry(0.024, 6, 5), { pos: [-0.06 + i * 0.06, 1.66, 1.15], color: 0xff8a3a, groundAo: false })
    }
  }
  // 台基四角的石灯柱
  for (const [sx, sz] of [[-1.25, -1.25], [1.25, -1.25], [-1.25, 1.25], [1.25, 1.25]] as const) {
    b.add('ground', bx(0.3, 0.8, 0.3), { pos: [sx, 0.4, sz], color: 0xa8a294 })
    lanternAt(ng, sx, 0.95, sz, 0.6)
  }
  return ng.b.build('node-statue')
}

/** 小屋两坡由檐口向脊顶展开；反坡反转绕序，使两面法线均朝上。 */
function tiledSlope(sign: number, edge: number, ridge: number, run: number, base: number, rise: number) {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    -edge, base, sign * run, edge, base, sign * run,
    -ridge, base + rise, 0, ridge, base + rise, 0,
  ], 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([
    -edge * TILE_U, 0, edge * TILE_U, 0,
    -ridge * TILE_U, run * TILE_V, ridge * TILE_U, run * TILE_V,
  ], 2))
  geo.setIndex(sign > 0 ? [0, 1, 3, 0, 3, 2] : [0, 3, 1, 0, 2, 3])
  geo.computeVertexNormals()
  return geo
}

/** 听曲阁：临水戏台（台上架空 + 背屏 + 两侧灯柱） */
export function buildStageNode(materials: WorldMaterials, name: string, seed = 210): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Mu')
  const b = ng.b
  // 台基：石墩入水，台面架高 0.9
  for (const [sx, sz] of [[-2.5, -1.4], [2.5, -1.4], [-2.5, 1.4], [2.5, 1.4], [0, -1.4], [0, 1.4]] as const) {
    b.add('ground', bx(0.5, 1.3, 0.5), { pos: [sx, 0.2, sz], color: 0x9a9488 })
  }
  b.add('timber', bx(5.6, 0.16, 3.4), { pos: [0, 0.95, 0], color: 0x7a5a38 })
  b.add('timber', bx(5.8, 0.06, 3.6), { pos: [0, 1.06, 0], color: 0x94744a })
  // 台口栏杆
  railing(b, -2.7, 2.7, 1.06, 1.66, 0x6b4a30, 9, 0.8)
  // 两侧栏：三道横杆 + 立柱（z 向）
  for (const sx of [-2.7, 2.7]) {
    for (const [hy, th] of [[1.86, 0.085], [1.62, 0.05], [1.14, 0.06]] as const) {
      b.add('solid', tube([[sx, hy, -1.7], [sx, hy, 1.7]], th, th * 0.8), { color: hy > 1.8 ? 0x6b4a30 : shade(0x6b4a30, 0.88) })
    }
    for (const sz of [-1.7, 0, 1.7]) b.add('solid', bx(0.07, 0.8, 0.07), { pos: [sx, 1.46, sz], color: shade(0x6b4a30, 0.95) })
  }
  // 背屏：金底朱框
  b.add('solid', bx(4.6, 2.5, 0.14), { pos: [0, 2.4, -1.3], color: 0x8a2f26 })
  b.add('sign', bx(4.3, 2.2, 0.03), { pos: [0, 2.4, -1.21], color: 0xd8b45e, groundAo: false })
  // 只保留两侧垂布；中间那条会压住背屏“听曲阁”的“曲”字。
  for (const sx of [-2.2, 2.2]) b.add('solid', bx(0.5, 1.9, 0.05), { pos: [sx, 2.4, -1.16], color: 0x8a5aa8 })
  b.add('solid', bx(4.9, 0.16, 0.3), { pos: [0, 3.7, -1.28], color: 0x5a3f28 })
  // 台顶：歇山小顶（两坡 + 翘角）
  const roofA = 3.1, roofB = 2.1, roofH = 1.05
  for (const sz of [-1, 1]) {
    const g = tiledSlope(sz, roofA + 0.2, roofA * 0.999, roofB + 0.3, 3.78, roofH)
    b.add('roof', g, { color: 0x47635f })
    b.add('solid', tube([[-roofA - 0.2, 3.78, sz * (roofB + 0.3)], [roofA * 0.999, 3.78 + roofH, 0]], 0.08, 0.1), { color: 0x3a4c48 })
    b.add('solid', tube([[roofA + 0.2, 3.78, sz * (roofB + 0.3)], [roofA * 0.999, 3.78 + roofH, 0]], 0.08, 0.1), { color: 0x3a4c48 })
  }
  b.add('solid', tube([[-roofA, 3.78 + roofH + 0.05, 0], [roofA, 3.78 + roofH + 0.05, 0]], 0.24, 0.18), { color: 0x3a4c48 })
  // 四根台柱
  for (const sx of [-2.5, 2.5]) for (const sz of [-1.3, 1.3]) {
    b.add('solid', cyl(0.14, 0.15, 2.7, 7), { pos: [sx, 1.14 + 1.35, sz], color: 0x8a3a2c })
  }
  // 两侧灯柱 + 鼓
  for (const sx of [-3.1, 3.1]) {
    b.add('timber', cyl(0.06, 0.08, 2.6, 6), { pos: [sx, 1.06 + 1.3, 1.2], color: 0x6b4a30 })
    lanternAt(ng, sx, 2.5, 1.2, 0.8, 0xd8543c)
  }
  b.add('solid', cyl(0.5, 0.56, 0.5, 10), { pos: [-2.0, 1.4, -0.6], color: 0xa8322a })
  b.add('solid', cyl(0.54, 0.54, 0.05, 10), { pos: [-2.0, 1.68, -0.6], color: 0xe0c890 })
  hangPlaque(ng, 1.3, 0, 3.44, 1.55)
  return ng.b.build('node-stage')
}

/** 悟道室：台地上的独室小屋，月洞窗 + 篱笆 */
export function buildHermitNode(materials: WorldMaterials, name: string, seed = 170): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'En')
  const b = ng.b
  b.add('ground', bx(3.4, 0.2, 3.0), { pos: [0, 0.1, 0], color: 0xa8a294 })
  // 屋身
  b.add('plaster', bx(2.5, 2.0, 2.2), { pos: [0, 1.2, 0], color: 0xe8e0cc })
  b.add('solid', bx(2.7, 0.14, 2.4), { pos: [0, 2.24, 0], color: 0x6b4a30 })
  // 悬山小顶
  for (const sz of [-1, 1]) {
    b.add('roof', tiledSlope(sz, 1.6, 1.55, 1.55, 2.3, 0.85), { color: 0x556b66 })
  }
  b.add('solid', tube([[-1.55, 3.18, 0], [1.55, 3.18, 0]], 0.2, 0.16), { color: 0x465a55 })
  // 月洞窗（正对街面）
  b.add('solid', new THREE.TorusGeometry(0.42, 0.06, 5, 16), { pos: [0, 1.5, 1.12], color: 0x6b4a30 })
  b.add('window', new THREE.CircleGeometry(0.4, 16), { pos: [0, 1.5, 1.1], color: 0xffd9a0, groundAo: false })
  // 门（虚掩）+ 竹帘
  b.add('solid', bx(0.66, 1.5, 0.06), { pos: [0.8, 0.95, 1.13], rot: [0, -0.35, 0], color: 0x7a5c3a })
  // 篱笆一圈 + 蒲团
  for (let i = 0; i <= 7; i += 1) {
    const px = -1.5 + i * 0.5
    if (Math.abs(px - 0.8) < 0.5) continue
    b.add('timber', cyl(0.035, 0.045, 0.7, 5), { pos: [px, 0.55, 1.6], color: 0x8a9460 })
  }
  b.add('timber', cyl(0.3, 0.34, 0.14, 8), { pos: [-1.0, 0.27, 1.9], color: 0x7a8a52 })
  // 香炉 + 竹
  b.add('ground', cyl(0.14, 0.1, 0.2, 7), { pos: [1.4, 0.3, 1.7], color: 0x7a6a52 })
  for (let i = 0; i < 3; i += 1) b.add('timber', cyl(0.03, 0.045, 1.6 - i * 0.3, 5), { pos: [1.7 + i * 0.12, 0.8 - i * 0.15, 1.4], rot: [0.06 * i, 0, 0.05 * i], color: 0x7a8a52 })
  hangPlaque(ng, 0.8, 0, 2.62, 1.2)
  return ng.b.build('node-hermit')
}
/** 英灵碑林：三座石碑 + 香案 + 松枝，青石底色 */
export function buildSteleNode(materials: WorldMaterials, name: string, seed = 280): THREE.Group {
  const ng = nodeGeo(materials, seed, name, 'Me')
  const b = ng.b
  b.add('ground', bx(6.4, 0.18, 3.4), { pos: [0, 0.09, 0], color: 0xa8a294 })
  const steles: [number, number, number][] = [[-1.9, 0.1, 1.9], [0, -0.05, 2.3], [1.9, 0.12, 1.7]]
  for (const [px, rot, h] of steles) {
    b.add('ground', bx(1.0, 0.4, 0.6), { pos: [px, 0.38, -0.6], color: 0x9a9488 })
    b.add('ground', bx(0.72, h, 0.26), { pos: [px, 0.58 + h / 2, -0.6], rot: [0, rot * 0.05, 0], color: 0xbcb6a6 })
    b.add('ground', bx(0.9, 0.2, 0.4), { pos: [px, 0.58 + h + 0.08, -0.6], rot: [0, rot * 0.05, 0], color: 0x8f8a7e })
    b.add('sign', bx(0.4, h * 0.52, 0.02), { pos: [px, 0.62 + h * 0.5, -0.46], rot: [0, rot * 0.05, 0], color: 0x3a3630, groundAo: false })
  }
  // 香案 + 香炉
  b.add('ground', bx(1.2, 0.7, 0.5), { pos: [0, 0.53, 1.0], color: 0xa8a294 })
  b.add('solid', cyl(0.15, 0.11, 0.22, 8), { pos: [0, 0.99, 1.0], color: 0x7a6a52 })
  for (let i = 0; i < 3; i += 1) {
    b.add('solid', cyl(0.01, 0.01, 0.28, 4), { pos: [-0.06 + i * 0.06, 1.18, 1.0], color: 0x8a6a4a })
    b.add('lanternPaper', new THREE.SphereGeometry(0.02, 6, 5), { pos: [-0.06 + i * 0.06, 1.33, 1.0], color: 0xff8a3a, groundAo: false })
  }
  // 白菊供盘
  b.add('timber', cyl(0.18, 0.14, 0.06, 8), { pos: [0.75, 0.91, 1.0], color: 0x8a6a44 })
  for (let i = 0; i < 5; i += 1) {
    const a = i * 1.26
    b.add('leaf', new THREE.SphereGeometry(0.06, 6, 5), { pos: [0.75 + Math.cos(a) * 0.09, 0.97, 1.0 + Math.sin(a) * 0.09], color: 0xf2ede0 })
  }
  // 两侧矮松
  for (const sx of [-2.6, 2.6]) {
    b.add('timber', cyl(0.09, 0.12, 1.1, 6), { pos: [sx, 0.55, -1.0], color: 0x5a4630 })
    for (const [py, s] of [[1.2, 0.62], [1.5, 0.5], [1.78, 0.36]] as const) {
      b.add('leaf', new THREE.IcosahedronGeometry(s, 0), { pos: [sx, py, -1.0], scale: [1.4, 0.5, 1.2], color: 0x4f6a52 })
    }
  }
  plaquePost(ng, seed + 1, name, -3.1, 1.4, 2.5, 1)
  return ng.b.build('node-steles')
}

/** 无冕终庭：开敞四柱亭 + 攒尖顶 + 评案石桌 */
export function buildPavilionNode(materials: WorldMaterials, name: string, seed = 310): THREE.Group {
  const stoneCol = 0x9a9488
  const ng = nodeGeo(materials, seed, name, 'Ct')
  const b = ng.b
  b.add('ground', new THREE.CylinderGeometry(2.6, 2.9, 0.42, 8), { pos: [0, 0.21, 0], color: 0xb4ad9c })
  b.add('ground', new THREE.CylinderGeometry(2.2, 2.2, 0.1, 8), { pos: [0, 0.47, 0], color: 0xc2bbaa })
  // 四柱 + 额枋
  const R = 1.85
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + (i * Math.PI) / 2
    const px = Math.cos(a) * R, pz = Math.sin(a) * R
    b.add('solid', cyl(0.15, 0.17, 3.0, 8), { pos: [px, 2.0, pz], color: 0x8a3a2c })
    b.add('ground', cyl(0.24, 0.28, 0.16, 8), { pos: [px, 0.6, pz], color: stoneCol })
  }
  for (let i = 0; i < 4; i += 1) {
    const a0 = Math.PI / 4 + (i * Math.PI) / 2
    const a1 = a0 + Math.PI / 2
    b.add('solid', tube([
      [Math.cos(a0) * R, 3.4, Math.sin(a0) * R],
      [Math.cos((a0 + a1) / 2 + Math.PI / 4 * 0) * (R * 1.02), 3.42, Math.sin((a0 + a1) / 2) * (R * 1.02)],
      [Math.cos(a1) * R, 3.4, Math.sin(a1) * R],
    ], 0.14, 0.14), { color: 0x6a5a44 })
  }
  // 挂落 + 座凳（八角圈凳）
  b.add('solid', new THREE.TorusGeometry(R - 0.1, 0.05, 4, 20).rotateX(Math.PI / 2), { pos: [0, 2.95, 0], color: 0x9a3a2c })
  b.add('timber', new THREE.CylinderGeometry(R - 0.55, R - 0.62, 0.42, 8), { pos: [0, 0.68, 0], color: 0x8a6a48 })
  // 中央石桌（评案）：竖碑为主，莲灯退到桌侧，不再把碑做成桌面上的扁盒。
  b.add('ground', cyl(0.55, 0.6, 0.72, 8), { pos: [0, 0.84, 0], color: 0x9a9488 })
  b.add('ground', cyl(0.8, 0.8, 0.09, 8), { pos: [0, 1.25, 0], color: 0xa8a294 })
  b.add('ground', bx(0.68, 0.14, 0.34), { pos: [0, 1.36, 0], color: 0x8f8a7e })
  b.add('ground', bx(0.58, 1.05, 0.18), { pos: [0, 1.95, 0], color: 0xbcb6a6 })
  b.add('ground', bx(0.76, 0.14, 0.24), { pos: [0, 2.54, 0], color: 0x8f8a7e })
  b.add('sign', bx(0.4, 0.72, 0.02), { pos: [0, 1.98, 0.1], color: 0x3a3630, groundAo: false })
  b.add('metal', cyl(0.11, 0.19, 0.17, 8), { pos: [0.58, 1.38, 0], color: 0xad8947 })
  b.add('lanternPaper', cyl(0.15, 0.12, 0.34, 8), { pos: [0.58, 1.63, 0], color: 0xffcb81, groundAo: false })
  b.add('solid', cyl(0.09, 0.2, 0.1, 8), { pos: [0.58, 1.84, 0], color: 0x4c625d })
  // 攒尖顶
  const roof = hipRoofGeometry(2.75, 2.75, 1.15, 0.5, 8, 5)
  b.add('roof', roof, { pos: [0, 3.52, 0], color: 0x5d6a62 })
  b.add('metal', cyl(0.07, 0.1, 0.55, 6), { pos: [0, 4.85, 0], color: 0xd8b25a })
  b.add('metal', new THREE.SphereGeometry(0.12, 8, 6), { pos: [0, 5.18, 0], color: 0xd8b25a })
  // 亭角灯
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + (i * Math.PI) / 2
    lanternAt(ng, Math.cos(a) * (R + 0.15), 3.0, Math.sin(a) * (R + 0.15), 0.62)
  }
  hangPlaque(ng, 1.15, 0, 3.62, 2.35)
  return ng.b.build('node-pavilion')
}
import { hipRoofGeometry, resolveState, TILE_PITCH, TILE_U, TILE_V } from './architecture'

import { FURNACE, TERRACE } from './district'

/**
 * 全场附属结构（一个 GeoBuilder 合批）。门面统一回嵌后，只保留能贴在街沿、
 * 不压门柱/檐口/台基的作坊器物、药架、丹炉小庭和汤池竹篱。
 * 全部使用世界坐标，不随单体建筑旋转；碰撞盒按实际落位维护。
 */
export function buildAnnexes(materials: WorldMaterials, colliders: Collider[]): THREE.Group {
  const b = new GeoBuilder(materials, 20261216)
  const block = (label: string, x: number, z: number, w: number, d: number) => {
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, label })
  }
  const stoneDark = 0x9a9488
  const wood = 0x6b4a30
  const woodLight = 0x8a6a44

  // —— 铁匠铺：淬火槽、铁砧、铁料堆与木桶落在两座临街棚之间的净空地，不碰门面和台基。 ——
  block('forge-trough', -10.95, 30.1, 1.4, 0.6)
  b.add('ground', bx(1.4, 0.5, 0.6), { pos: [-10.95, 0.29, 30.1], color: stoneDark })
  b.add('solid', bx(1.2, 0.14, 0.44), { pos: [-10.95, 0.56, 30.1], color: 0x44525a })
  block('forge-anvil', -10.95, 33.05, 0.56, 0.32)
  b.add('solid', bx(0.5, 0.22, 0.2), { pos: [-10.95, 0.51, 33.05], color: 0x3c3c42 })
  b.add('solid', bx(0.28, 0.5, 0.22), { pos: [-10.95, 0.29, 33.05], color: 0x5a4630 })
  block('forge-ingots', -10.95, 31.5, 0.95, 0.55)
  for (let i = 0; i < 4; i += 1) b.add('solid', bx(0.34, 0.15, 0.2), { pos: [-10.95 + (i % 2) * 0.38, 0.3 + Math.floor(i / 2) * 0.17, 31.5], rot: [0, 0.2 * i, 0], color: 0x55555c })
  block('forge-barrel', -10.95, 27.05, 0.72, 0.72)
  b.add('timber', cyl(0.34, 0.3, 0.6, 9), { pos: [-10.95, 0.34, 27.05], color: 0x6f5a42 })

  // —— 杏林医馆：晒药架与药圃盆贴街沿排开，后缝墙/前廊梁柱已随门面回嵌撤去。 ——
  for (const rz of [4.9, 1.5]) {
    block('herb-rack', 10.86, rz, 1.36, 0.46)
    b.add('timber', bx(1.45, 0.12, 0.46), { pos: [10.86, 1.56, rz], color: wood })
    for (const sx of [-0.6, 0.6]) b.add('timber', cyl(0.05, 0.06, 1.5, 5), { pos: [10.86 + sx, 0.75, rz], color: wood })
    for (let i = 0; i < 4; i += 1) {
      b.add('solid', cyl(0.09, 0.11, 0.2, 7), { pos: [10.86 - 0.45 + i * 0.3, 1.72, rz], color: 0x8fa07a })
      b.add('solid', cyl(0.1, 0.1, 0.04, 7), { pos: [10.86 - 0.45 + i * 0.3, 1.84, rz], color: 0xc8b48a })
    }
    b.add('timber', bx(1.34, 0.08, 0.38), { pos: [10.86, 0.4, rz], color: woodLight })
  }
  for (const pz of [5.72, -2.3]) {
    block('herb-pot', 10.86, pz, 0.64, 0.64)
    b.add('solid', cyl(0.3, 0.24, 0.4, 8), { pos: [10.86, 0.24, pz], color: 0x8a5a3c })
    b.add('leaf', new THREE.IcosahedronGeometry(0.24, 0), { pos: [10.86, 0.56, pz], scale: [1.2, 0.8, 1.2], color: 0x7f8f4a })
  }

  // —— 丹房庭前：移入丹房与药铺之间的北侧小院（原落在回嵌门面内的石板坪）。 ——
  b.add('ground', bx(3.4, 0.1, 5.3), { pos: [16.0, 0.06, -6.45], color: 0xa89c8c })
  const { x: fx, z: fz } = FURNACE
  block('furnace', fx, fz, 1.8, 1.8)
  block('herb-basket', 17.15, -4.85, 0.56, 0.56)
  for (const z of [-8.25, -4.55]) {
    block('court-rail', 14.38, z, 0.14, 1.5)
    for (const end of [-0.7, 0.7]) {
      b.add('solid', cyl(0.06, 0.07, 0.8, 5), { pos: [14.38, 0.44, z + end], color: 0x9a3a2c })
    }
    b.add('solid', bx(0.08, 0.1, 1.4), { pos: [14.38, 0.82, z], color: 0x9a3a2c })
  }
  b.add('ground', cyl(0.75, 0.9, 0.55, 9), { pos: [fx, 0.31, fz], color: stoneDark })
  b.add('metal', cyl(0.5, 0.62, 0.85, 9), { pos: [fx, 1.0, fz], color: 0x6f5a42 })
  b.add('metal', cyl(0.58, 0.5, 0.16, 9), { pos: [fx, 1.5, fz], color: 0x8a6a3c })
  b.add('lanternPaper', cyl(0.3, 0.3, 0.1, 8), { pos: [fx, 1.45, fz], color: 0xff9a3a, groundAo: false })
  for (const sx of [-0.55, 0.55]) b.add('solid', cyl(0.05, 0.07, 0.7, 5), { pos: [fx + sx, 0.75, fz], color: 0x5a3f28 })
  b.add('timber', cyl(0.28, 0.22, 0.5, 8), { pos: [17.15, 0.29, -4.85], color: 0x8a744e })
  b.add('leaf', new THREE.IcosahedronGeometry(0.22, 0), { pos: [17.15, 0.58, -4.85], scale: [1.3, 0.7, 1.3], color: 0x5d7f3e })

  // —— 灵泉汤池：两段竹篱把门廊空出来，汤桶与布巾架收在篱后和檐下。 ——
  for (const z of [-12.35, -7.65]) {
    block('spring-fence', -11.05, z, 0.12, 2.28)
    for (const offset of [-1.08, -0.36, 0.36, 1.08]) {
      b.add('timber', cyl(0.05, 0.06, 1.15, 5), { pos: [-11.05, 0.58, z + offset], color: 0x8a9460 })
    }
    for (const hy of [0.45, 0.85]) {
      b.add('timber', cyl(0.03, 0.03, 2.2, 4), { pos: [-11.05, hy, z], rot: [Math.PI / 2, 0, 0], color: 0x6e7a4c })
    }
  }
  block('spring-bucket', -10.6, -10.85, 0.64, 0.64)
  b.add('timber', cyl(0.32, 0.28, 0.62, 9), { pos: [-10.6, 0.35, -10.85], color: 0x6f5a42 })
  b.add('solid', cyl(0.3, 0.3, 0.05, 9), { pos: [-10.6, 0.68, -10.85], color: 0x8a7a5c })
  block('towel-rack', -11.62, -7.95, 0.16, 1.1)
  b.add('timber', bx(0.1, 0.1, 1.1), { pos: [-11.62, 1.3, -7.95], color: wood })
  for (const dz of [-0.45, 0.45]) b.add('timber', cyl(0.045, 0.055, 1.3, 5), { pos: [-11.62, 0.65, -7.95 + dz], color: wood })
  for (const dz of [-0.3, 0, 0.3]) b.add('cloth', bx(0.02, 0.5, 0.27), { pos: [-11.62, 1.05, -7.95 + dz], color: 0xd8dcd0 })

  // —— 东岸后巷：临河四店背墙的窗格、挑檐与晒药架，把长白墙做出进深；贴墙布置、不新增碰撞。 ——
  const alleyWindow = (wallX: number, z: number, y: number, w = 1.0, h = 0.82) => {
    b.add('timber', bx(0.08, h + 0.16, w + 0.16), { pos: [wallX + 0.04, y, z], color: wood })
    b.add('window', bx(0.03, h, w), { pos: [wallX + 0.09, y, z], color: 0x9c7850, groundAo: false })
    for (const k of [-0.32, 0, 0.32]) b.add('timber', bx(0.05, h, 0.045), { pos: [wallX + 0.115, y, z + k * w], color: 0x3c2c1f, groundAo: false })
    for (const k of [-0.24, 0.24]) b.add('timber', bx(0.05, 0.045, w), { pos: [wallX + 0.115, y + k * h, z], color: 0x3c2c1f, groundAo: false })
    b.add('timber', bx(0.12, 0.1, w + 0.34), { pos: [wallX + 0.07, y - h / 2 - 0.08, z], color: wood })
    b.add('roof', bx(0.34, 0.07, w + 0.36), { pos: [wallX + 0.16, y + h / 2 + 0.17, z], rot: [0, 0, -0.3], color: 0x4c5a6a })
  }
  // 茶戏楼 / 医馆 / 杏林 / 丹房 的背墙（墙面外皮 x≈18.6–18.9）。
  for (const z of [26.4, 29.6]) alleyWindow(18.93, z, 2.1)
  for (const z of [11.5, 14.8]) alleyWindow(18.83, z, 2.05)
  for (const z of [0.5, 5.9]) alleyWindow(18.63, z, 2.0)
  for (const z of [-19.0, -14.8]) alleyWindow(18.83, z, 2.1)
  // 杏林背墙的晒药架：横杆、斜撑和一排垂下的药草。
  b.add('timber', cyl(0.035, 0.035, 1.9, 6), { pos: [18.86, 2.16, 3.2], rot: [Math.PI / 2, 0, 0], color: wood })
  for (const z of [2.35, 4.05]) {
    b.add('timber', bx(0.26, 0.06, 0.06), { pos: [18.74, 2.1, z], color: wood })
    b.add('timber', bx(0.05, 0.32, 0.05), { pos: [18.83, 1.94, z], rot: [0, 0, -0.5], color: wood })
  }
  for (let i = 0; i < 5; i += 1) {
    const hz = 2.48 + i * 0.36
    b.add('timber', cyl(0.012, 0.012, 0.16, 4), { pos: [18.88, 2.06, hz], color: 0x3c2c1f, groundAo: false })
    b.add('leaf', new THREE.IcosahedronGeometry(0.115, 0), { pos: [18.9, 1.9, hz], scale: [0.9, 1.5, 0.9], color: i % 2 ? 0x6f8a4a : 0x8a9a5c })
  }

  // —— 东岸台地石墙：扶壁、壁灯与爬藤，给服务带与台阶口一段有节奏的挡墙。 ——
  const wallPilaster = (z: number) => {
    b.add('ground', bx(0.16, 2.54, 0.42), { pos: [29.41, 1.27, z], color: 0x888a7e })
    b.add('ground', bx(0.22, 0.32, 0.54), { pos: [29.39, 0.16, z], color: 0x797d76 })
    b.add('ground', bx(0.22, 0.14, 0.52), { pos: [29.39, 2.47, z], color: 0xbdb8a8 })
  }
  const wallLantern = (z: number) => {
    b.add('timber', bx(0.36, 0.055, 0.06), { pos: [29.28, 2.32, z], color: wood })
    b.add('timber', cyl(0.012, 0.012, 0.16, 4), { pos: [29.12, 2.22, z], color: 0x2a2118 })
    b.add('lanternPaper', new THREE.SphereGeometry(0.17, 8, 6), { pos: [29.12, 2.03, z], scale: [1, 1.25, 1], color: 0xe8a04c, groundAo: false })
    b.add('timber', cyl(0.085, 0.085, 0.05, 7), { pos: [29.12, 2.25, z], color: wood })
    b.add('timber', cyl(0.075, 0.075, 0.045, 7), { pos: [29.12, 1.81, z], color: wood })
  }
  for (const z of [-36.2, -32.8, -29.4, -26.0, -22.6, 23.4, 27.0, 30.6, 34.2, 37.8]) wallPilaster(z)
  for (const z of [-31.1, -24.3, 28.8, 36.0]) wallLantern(z)
  const ivyRng = new Rng(20261225)
  for (const [z, n] of [[-34.6, 7], [-28.0, 6], [24.9, 7], [33.6, 6], [39.8, 5]] as const) {
    for (let i = 0; i < n; i += 1) {
      b.add('leaf', new THREE.IcosahedronGeometry(ivyRng.range(0.13, 0.23), 0), {
        pos: [29.38 + ivyRng.range(-0.03, 0.03), ivyRng.range(1.45, 2.62), z + ivyRng.range(-0.75, 0.75)],
        scale: [0.45, 1.15, 1.0],
        color: new THREE.Color(0x4f7a3a).lerp(new THREE.Color(0x8fae5a), ivyRng.float()),
      })
    }
  }

  return b.build('annexes')
}

/** 合批石灯可能是一整条街；按灯纸的世界空间顶点聚类，而不是取网格包围盒中心。 */
function lanternCenters(root: THREE.Group, paper: THREE.Material) {
  const clusters: { center: THREE.Vector3; count: number }[] = []
  const p = new THREE.Vector3()
  root.updateMatrixWorld(true)
  root.traverseVisible(node => {
    if (!(node instanceof THREE.Mesh)) return
    const procedural = node.material === paper
    if (!procedural && node.material.name !== 'M_silk_lamp' && node.material.name !== 'M_bridge_lanternPaper') return
    const pos = node.geometry.getAttribute('position'), color = node.geometry.getAttribute('color')
    // 灯罩直径小于 0.75m；最近簇的快速路径也能合并跨格的六片石灯灯纸。
    let lamp: typeof clusters[number] | undefined
    for (let i = 0; i < pos.count; i++) {
      if (procedural && color && (color.getX(i) < 0.4 || color.getX(i) < color.getY(i))) continue
      p.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld)
      if (p.y < 1 || p.y > 5.5 || Math.abs(p.x) > 46 || p.z < -57 || p.z > 45) continue
      if (!lamp || lamp.center.distanceToSquared(p) > 0.75 ** 2) {
        lamp = clusters.find(c => c.center.distanceToSquared(p) <= 0.75 ** 2)
        if (!lamp) {
          lamp = { center: p.clone(), count: 0 }
          clusters.push(lamp)
        }
      }
      lamp.center.lerp(p, 1 / ++lamp.count)
    }
  })
  return clusters.map(lamp => lamp.center)
}

/** 在石板着色器里取一次辐照度；不叠平面，石缝、台阶边缘及水面不会浮起亮片。 */
export function buildGlowPools(root: THREE.Group, materials: WorldMaterials) {
  const lamps = lanternCenters(root, materials.lanternPaper)
  const canvas = document.createElement('canvas')
  const size = 1024, span = 112, half = span / 2, zMin = -62
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  // Three 只采 lightMap.rgb。先铺不透明黑底，让衰减真正写入 RGB 而不是 alpha。
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  ctx.globalCompositeOperation = 'lighter'
  ctx.scale(size / span, size / span)
  ctx.translate(half, -zMin)
  for (const { x, y, z } of lamps) {
    const height = Math.max(1, y - (Math.abs(x) > TERRACE.foot ? TERRACE.height : 0))
    const r = Math.min(4.6, 1.8 + height * 0.77)
    const pool = ctx.createRadialGradient(x, z, 0, x, z, r)
    pool.addColorStop(0, '#ff7829')
    pool.addColorStop(0.28, '#bf4915')
    pool.addColorStop(0.6, '#431906')
    pool.addColorStop(1, '#000')
    ctx.globalAlpha = Math.min(0.94, 2.2 / height)
    ctx.fillStyle = pool
    ctx.fillRect(x - r, z - r, r * 2, r * 2)
  }
  const map = new THREE.CanvasTexture(canvas)
  map.name = 'market-lantern-lightmap'
  map.flipY = false
  map.repeat.set(1 / span, 1 / span)
  map.offset.set(half / span, -zMin / span)
  map.updateMatrix()
  map.userData.sourceCount = lamps.length
  // 纹理所有权交给 disposeMaterials；避免和粒子重复释放。
  const paving = materials.paving as THREE.MeshStandardMaterial
  paving.lightMap = map
  paving.lightMapIntensity = 0
  paving.needsUpdate = true

  // 每盏灯两粒余烬。一次提交，顶点着色器计算漂移和寿命，不逐帧重写缓冲。
  const geometry = new THREE.BufferGeometry().setFromPoints(lamps.flatMap(p => [p, p]))
  const uniforms = { time: { value: 0 }, strength: { value: 0 } }
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float time, strength;
      varying float intensity;
      void main() {
        float seed = float(gl_VertexID) * 2.39996;
        float age = fract(0.32*time + seed);
        float a = seed + age*2.3;
        vec3 p = position + vec3(cos(a)*.36, age*.65 - .18, sin(a)*.36);
        vec4 eye = modelViewMatrix * vec4(p, 1.0);
        intensity = strength * sin(age*3.14159) * (1.0 - smoothstep(8., 28., -eye.z));
        gl_PointSize = clamp(32. / max(1., -eye.z), 2., 11.);
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying float intensity;
      void main() {
        vec2 d = gl_PointCoord - .5;
        float a = max(0., 1. - 4.*dot(d,d));
        gl_FragColor = vec4(1.4, .53, .12, intensity*a*a);
      }`,
  })
  const sparks = new THREE.Points(geometry, material)
  sparks.name = 'glow-sparks'
  sparks.userData.skipReflection = true
  sparks.visible = false
  return {
    sparks,
    update(time: number, lantern: number, lowQuality: boolean) {
      sparks.visible = !lowQuality && lantern > 0.18 && lamps.length > 0
      uniforms.time.value = time
      uniforms.strength.value = clamp((lantern - 0.18) * 0.58, 0, 0.74)
    },
    dispose() {
      sparks.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}

// ---------------------------------------------------------------- 独立门面（53 个稳定编码槽位的点击表面）

export interface ShopBayOpts {
  name: string
  glyph: string
  status: string
  seed: number
  /** 开间宽 */
  w: number
  /** 檐口高（大致等于体量墙高） */
  h: number
  beam: number
  wall: number
  accent: number
  trim: number
  roof: number
  role?: 'main' | 'side' | 'gate' | 'stall'
  /** 商铺类别：决定柜台货品 */
  cat?: string
  /** 建筑模板 code（英文标识，用于不依赖中文名的品类判断） */
  code?: string
}

/** 柜面坐标以台板顶面为准；陈列分成高低两组，留出当中递物的位置。 */
function bayGoods(b: GeoBuilder, o: ShopBayOpts, x: number, y: number, width: number, hand: number) {
  const a = x - hand * width * 0.24, c = x + hand * width * 0.24
  const z = 0.56
  const brass = o.trim
  const celadon = 0x81aaa0
  const hints = shopHints(o.name)
  const code = o.code ?? ''
  const cloth = /tailor|silk|weav|cloth|loom/i.test(code) || hints.cloth
  const alchemy = /alchemy|pill|furnace|cauldron/i.test(code) || hints.alchemy
  const auction = o.cat === 'auction' || /auction|insurance|buyback/i.test(code) || hints.auction
  const food = /inn|dining|tavern|restaurant|food|kitchen/i.test(code) || hints.food
  const round = (px: number, base: number, rt: number, rb: number, h: number, color: number) => {
    b.add('solid', cyl(rt, rb, h, 8), { pos: [px, y + base + h / 2, z], color })
  }
  if (cloth) {
    // 两层绸匹，露出卷芯与缚带。
    for (const [i, color] of [0x448b84, 0xc55842, 0xe4bd79].entries()) {
      const py = y + (i === 2 ? 0.28 : 0.10), pz = z + [0.11, -0.11, 0][i]
      b.add('solid', cyl(0.1, 0.1, 0.64, 8), { pos: [a, py, pz], rot: [0, 0, 1.571], color })
      b.add('solid', cyl(0.104, 0.104, 0.066, 8, true), { pos: [a, py, pz], rot: [0, 0, 1.571], color: 0xf3d7a2 })
      b.add('solid', cyl(0.035, 0.035, 0.7, 6), { pos: [a, py, pz], rot: [0, 0, 1.571], color: 0x744433 })
    }
    round(c, 0, 0.13, 0.14, 0.28, o.accent)
    round(c, 0.28, 0.15, 0.15, 0.036, brass)
  } else if (alchemy) {
    // 铜炉、双耳、宝珠顶和葫芦。
    round(a, 0, 0.115, 0.17, 0.08, brass)
    round(a, 0.08, 0.22, 0.14, 0.22, 0x54766a)
    round(a, 0.30, 0.07, 0.235, 0.10, brass)
    b.add('solid', new THREE.OctahedronGeometry(0.069), { pos: [a, y + 0.45, z], color: o.accent })
    for (const s of [-1, 1]) {
      b.add('solid', tube([[a + s * 0.19, y + 0.25, z], [a + s * 0.29, y + 0.32, z], [a + s * 0.29, y + 0.40, z]], 0.042, 0.042), { color: brass })
    }
    gourd(b, c, y, z, 1.05, 0xd68b36)
  } else if (o.cat === 'medical' || o.cat === 'gathering') {
    basket(b, a, y, z, 0.18, 0xb79050)
    for (let i = -2; i <= 2; i += 1) {
      b.add('solid', new THREE.OctahedronGeometry(0.1), { pos: [a + i * 0.065, y + 0.33, z + (i % 2) * 0.065],
        rot: [i * 0.24, i, -i * 0.4], scale: [0.64, 2.1, 0.48], color: i % 2 ? 0x5c8955 : 0x95ab52 })
    }
    for (const s of [-1, 1]) {
      const px = c + s * 0.15, h = s < 0 ? 0.21 : 0.33
      round(px, 0, 0.115, 0.13, h, s < 0 ? celadon : 0x466d67)
      round(px, h, 0.09, 0.105, 0.05, 0x9b663e)
      b.add('solid', new THREE.PlaneGeometry(0.085, 0.105), { pos: [px, y + h * 0.53, z + 0.13], rot: [0, 0, 0.78], color: 0xf8dea0 })
    }
  } else if (auction) {
    round(a, 0, 0.23, 0.19, 0.08, 0x703128)
    round(a, 0.08, 0.21, 0.23, 0.035, brass)
    b.add('solid', new THREE.OctahedronGeometry(0.18), { pos: [a, y + 0.29, z], scale: [0.9, 1.36, 0.9], color: 0x4db79d })
    for (let i = -1; i <= 1; i += 1) {
      round(c + i * 0.19, 0, 0.082, 0.082, i === 0 ? 0.22 : 0.13, 0xe1b65a)
    }
  } else if (o.cat === 'equipment') {
    // 工坊：错层的梯形料锭，旁置盘好的铜丝。
    for (let i = 0; i < 3; i += 1) {
      b.add('solid', cyl(0.12, 0.16, 0.135, 4).rotateY(Math.PI / 4), { pos: [a + [0.16, -0.16, 0][i], y + (i === 2 ? 0.202 : 0.067), z],
        scale: [1.18, 1, 1.6], color: i === 2 ? 0xc2874d : 0x818b9b })
    }
    for (let i = 0; i < 3; i += 1) {
      b.add('solid', new THREE.TorusGeometry(0.15, 0.039, 4, 8), { pos: [c, y + 0.04 + i * 0.076, z], rot: [Math.PI / 2, 0, 0], color: 0xd48b51 })
    }
  } else {
    if (food) {
      // 蒸笼露出白馒头。
      for (const h of [0, 0.14]) {
        round(a, h, 0.215, 0.21, 0.115, 0xd9a968)
        round(a, h + 0.115, 0.22, 0.22, 0.025, 0x896241)
      }
      for (let i = 0; i < 3; i += 1) {
        b.add('solid', new THREE.SphereGeometry(0.086, 6, 4), { pos: [a + Math.cos(i * 2.1) * 0.11, y + 0.3, z + Math.sin(i * 2.1) * 0.11], color: 0xffebc5 })
      }
    } else {
      b.add('solid', new THREE.SphereGeometry(0.18, 8, 5), { pos: [a, y + 0.13, z], scale: [1, 0.8, 1], color: 0x974731 })
      round(a, 0.23, 0.07, 0.13, 0.05, 0x753624)
      round(a, 0.28, 0.033, 0.03, 0.044, brass)
      b.add('solid', tube([[a + hand * 0.12, y + 0.12, z], [a + hand * 0.23, y + 0.17, z], [a + hand * 0.29, y + 0.26, z]], 0.06, 0.06), { color: 0x974731 })
      b.add('solid', new THREE.TorusGeometry(0.086, 0.022, 4, 8), { pos: [a - hand * 0.178, y + 0.16, z], color: 0x753624 })
    }
    round(c, 0, 0.23, 0.19, 0.035, 0x683a28)
    for (const s of [-1, 1]) {
      round(c + s * 0.1, 0.035, 0.081, 0.05, 0.092, celadon)
      round(c + s * 0.1, 0.127, 0.066, 0.066, 0.004, 0x914f25)
    }
  }
}

/** 瓦面、檐枋和瓦当共用起翘曲线；两头收在开间界内，联排时不相穿。 */
function bayEaves(b: GeoBuilder, o: ShopBayOpts) {
  const { w, h, roof, beam, trim } = o
  const edge = w / 2 - 0.055
  const n = refinedStreet ? Math.round(2 * edge / TILE_PITCH) : Math.ceil(w / 0.32)
  const yAt = (x: number, t: number) => h + 0.145 - t * (0.57 - t * 0.245) + t * 0.115 * (x / edge) ** 6
  const tile = new THREE.PlaneGeometry(2 * edge, 1, n, 2)
  const { position, uv } = tile.attributes
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i), t = 0.5 - position.getY(i)
    position.setXYZ(i, x, yAt(x, t), t * 1.16)
    // 瓦纹从檐口向上，和主体共用 22 垄 × 14 行模数。
    uv.setXY(i, (x + edge) * TILE_U, (1 - t) * 1.16 * TILE_V)
  }
  tile.computeVertexNormals()
  b.add('roof', tile, { color: roof, jitter: refinedStreet ? 0.008 : 0.05 })
  if (refinedStreet) rolledTiles(b, edge, n, yAt, roof, beam)
  const fascia: [number, number, number][] = []
  for (let i = 0; i <= n; i += 1) {
    const x = edge * (2 * i / n - 1)
    fascia.push([x, yAt(x, 1) - 0.055, 1.125])
    if (!refinedStreet && i < n) {
      const cx = x + edge / n
      b.add('solid', new THREE.CircleGeometry(0.06, 8), { pos: [cx, yAt(cx, 1) - 0.041, 1.196], color: shade(roof, 1.26) })
    }
  }
  b.add('solid', tube(fascia, 0.13, 0.13), { color: shade(roof, 0.48) })
  if (refinedStreet) {
    // 昂头承住挑檐的第二道枋；两层间留阴缝，端头跟随翼角抬升。
    b.add('solid', tube(fascia.map(([x, y]) => [x, y - 0.086, 0.985]), 0.156, 0.108), { color: shade(beam, 0.74) })
    b.add('solid', tube(fascia.map(([x, y]) => [x, y - 0.067, 1.066]), 0.024, 0.019), { color: shade(trim, 0.85) })
    b.add('solid', moulding(w - 0.18, 0.13, 0.26, 0.018), { pos: [0, h - 0.24, 0.65], color: beam })
  }
  for (const s of [-1, 1]) {
    const x = s * edge, post = s * (w / 2 - 0.215)
    b.add('solid', tube([[x, yAt(x, 0), 0], [x, yAt(x, 0.5), 0.58], [x, yAt(x, 1), 1.16]], 0.09, 0.1), { color: shade(roof, 0.76) })
    if (refinedStreet) continue
    // 柱头挑栱，斜撑一直咬进外檐。
    b.add('solid', tube([[post, h - 0.61, 0.43], [post, h - 0.48, 0.72], [post, h - 0.22, 1.1]], 0.125, 0.135), { color: beam })
    b.add('solid', bx(0.34, 0.13, 0.54), { pos: [post, h - 0.33, 0.55], color: shade(beam, 1.34) })
    b.add('solid', bx(0.095, 0.095, 0.03), { pos: [post, h - 0.33, 0.827], rot: [0, 0, Math.PI / 4], color: trim })
  }
}

/**
 * 一个 plot 的独立门面：小披檐 + 双柱 + 匾额（真实名称）+ 门窗 + 柜台/货品 + 檐灯。
 * 状态语义沿用 buildBuilding：open 暖窗亮柜 / closed 排门昏暗 / building 脚手架 / upgrading 半修 / ruin 破板。
 * 返回的 Group 就是 `plot:<id>` 节点，直接挂在 market.root 下供射线点击。
 */
export function buildShopBay(materials: WorldMaterials, o: ShopBayOpts): THREE.Group {
  const state = resolveState(o.status)
  const lit = state === 'open' || state === 'upgrading'
  const broken = state === 'ruin' || state === 'building'
  const glow = lit ? 0xffda95 : state === 'closed' ? 0x6b4a28 : 0x3a2e22
  const wear = state === 'ruin' ? 0.9 : state === 'building' ? 0.55 : state === 'upgrading' ? 0.3 : state === 'closed' ? 0.28 : 0.04
  const accent = new THREE.Color(o.accent).getHexString()
  const signStyle: SignStyle = {
    plate: state === 'ruin' ? '#3c2e24' : '#3a2418',
    plateDark: state === 'ruin' ? '#241a14' : '#1c110b',
    gold: state === 'ruin' ? '#a08a58' : '#d9b063',
    goldDark: state === 'ruin' ? '#5a4a2c' : '#8a6428',
    cloth: '#' + accent,
    ink: '#f6e8c8',
    wear,
  }
  const signMat = createSignMaterial(materials, o.name || 'Unnamed', o.glyph, signStyle)
  const b = new GeoBuilder({ ...materials, sign: signMat }, o.seed)
  const w = o.w
  const h = o.h
  const hw = w / 2
  const stone = 0xbdb6a6
  const role = o.role ?? 'main'
  const stepH = 0.16
  const rng = new Rng(o.seed)
  const hand = rng.sign()
  const dark = shade(o.beam, 0.57)
  const hints = shopHints(o.name)
  const code = o.code ?? ''
  const cloth = /tailor|silk|weav|cloth|loom/i.test(code) || hints.cloth
  const baths = /spring|bath|spa|onsen|thermal/i.test(code) || hints.bath
  const retreat = /sanatorium|retreat|clinic|healing|medical|quiet/i.test(code) || hints.retreat
  const hall = role === 'gate' || baths || retreat || ['memorial', 'training', 'task'].includes(o.cat ?? '')
  const openW = Math.min(w - 0.94, clamp(w * (role === 'main' ? 0.54 : 0.50), 1.64, hall ? 2.35 : 3.35))
  const openTop = h - 1.01
  const sill = 0.44 // 与主体木地板齐平；石台前缘仍为 z=0.96，只有踏步伸到 1.19。
  b.add('solid', moulding(w - 0.012, stepH, 1.32, 0.021), { pos: [0, stepH / 2, 0.3], color: 0xa9a294 })
  b.add('solid', moulding(w * 0.5, stepH * 0.55, 0.34, 0.016), { pos: [0, stepH * 0.28, 1.02], color: 0xb8b1a1 })
  // 仅把营业中的内堂退入主体；两侧、门楣与暗背板仍完全覆盖 plot 射线。
  const recessed = refinedStreet && lit
  const backZ = recessed ? -0.74 : 0.051
  if (recessed) {
    const cheek = (w - openW) / 2
    for (const s of [-1, 1]) {
      b.add('solid', bx(cheek, h - stepH, 0.10), { pos: [s * (hw - cheek / 2), (stepH + h) / 2, -0.026], color: o.wall })
      b.add('solid', bx(0.082, openTop - sill, 0.83), { pos: [s * (openW / 2 + 0.031), (sill + openTop) / 2, -0.341], color: shade(o.beam, 0.63) })
    }
    // 深门楣顶面下收 30mm，与二层栌斗底（h - 0.019）留 11mm 净缝。
    const lintelTop = h - 0.03
    b.add('solid', bx(openW, lintelTop - openTop, 0.82), { pos: [0, (openTop + lintelTop) / 2, -0.386], color: dark })
    b.add('solid', bx(openW, sill - stepH, 0.10), { pos: [0, (stepH + sill) / 2, -0.026], color: dark })
  } else {
    b.add('solid', bx(w, h - stepH, 0.1), { pos: [0, (stepH + h) / 2, -0.026], color: o.wall })
  }
  b.add('solid', bx(openW + 0.12, openTop - sill, 0.045), { pos: [0, (openTop + sill) / 2, backZ], color: 0x35221e })
  b.add('solid', moulding(w - 0.24, 0.14, 0.37, 0.018), { pos: [0, sill - 0.05, 0.27], color: dark })
  b.add('solid', moulding(w - 0.20, 0.26, 0.45, 0.021), { pos: [0, h - 0.23, 0.31], color: o.beam })
  b.add('solid', moulding(w - 0.39, 0.15, 0.46, 0.017), { pos: [0, openTop + 0.06, 0.25], color: dark })
  for (const s of [-1, 1]) {
    const px = s * (hw - 0.215)
    if (refinedStreet) porchPost(b, px, h, o)
    else {
      b.add('solid', cyl(0.116, 0.142, h - 0.64, 8, true), { pos: [px, h / 2 + 0.14, 0.45], color: o.beam })
      b.add('solid', cyl(0.165, 0.196, 0.285, 8), { pos: [px, stepH + 0.1425, 0.45], color: shade(stone, 0.83) })
      b.add('solid', cyl(0.159, 0.177, 0.078, 8), { pos: [px, 0.473, 0.45], color: stone })
      b.add('solid', cyl(0.135, 0.135, 0.048, 8, true), { pos: [px, h - 0.659, 0.45], color: o.trim })
    }
    b.add('solid', bx(0.12, openTop - sill, 0.405), { pos: [s * (openW / 2 + 0.05), (sill + openTop) / 2, 0.225], color: o.beam })
    const span = (w - openW) / 2 - 0.465
    const wx = s * (openW / 2 + 0.11 + span / 2)
    b.add('timber', bx(span + 0.06, 0.57, 0.13), { pos: [wx, 0.735, 0.10], color: 0xe9cfaa })
    b.add('solid', bx(span + 0.11, 0.085, 0.25), { pos: [wx, 1.025, 0.16], color: o.beam })
    if (broken || span < 0.23) continue
    if (span > 1.19 && (hall || o.cat === 'medical' || o.cat === 'leisure')) {
      // 月洞窗：外圈收口，棂条按弦长截断。
      const r = Math.min(span * 0.405, 0.635), cy = 1.78
      b.add('window', new THREE.CircleGeometry(r, 16), { pos: [wx, cy, 0.069], color: glow, groundAo: false })
      b.add('solid', cyl(r * 0.93, r + 0.045, 0.13, 16, true), { pos: [wx, cy, 0.092], rot: [Math.PI / 2, 0, 0], color: o.beam })
      for (const k of [-0.44, 0.44]) {
        b.add('solid', bx(0.039, r * 1.74, 0.044), { pos: [wx + k * r, cy, 0.108], color: dark })
        b.add('solid', bx(r * 1.74, 0.039, 0.046), { pos: [wx, cy + k * r, 0.123], color: dark })
      }
    } else {
      const paneH = openTop - 1.29
      lattice(b, { x: wx, y: 1.135 + paneH / 2, z: 0.083, w: span - 0.075, h: paneH, color: o.beam, glow,
        cols: Math.max(1, Math.round(span / 0.29)), rows: span < 0.45 ? 2 : 3, frame: false })
    }
  }
  bayEaves(b, o)

  // 匾面与下沿平行，整块金线框位于灯笼和招幌之间。
  const banner = state === 'open' && role === 'main'
  const signW = Math.min(clamp(w * 0.55, 1.42, 2.64), w - (banner && w >= 3.6 ? 1.98 : 1.38))
  const signH = signW / 4.13, signY = h - 0.315 - signH / 2
  b.add('solid', moulding(signW + 0.13, signH + 0.12, 0.135, 0.024), { pos: [0, signY, 0.713], color: 0x311d16 })
  for (const s of [-1, 1]) {
    b.add('solid', bx(0.095, signH + 0.13, 0.32), { pos: [s * signW * 0.365, signY + 0.042, 0.51], color: dark })
    b.add('solid', bx(signW + 0.19, 0.031, 0.16), { pos: [0, signY + s * (signH / 2 + 0.041), 0.723], color: o.trim })
  }
  b.add('sign', panelUV(signW, signH, SIGN_UV.plate), { pos: [0, signY, 0.791], groundAo: false })
  if (lit) {
    // 前柜与背窗相隔一米多；博古架靠窗的一侧放置，避免透光面全被遮住。
    const rackW = recessed && !hall ? Math.min(1.17, openW * 0.42) : 0
    const paneW = hall ? openW * 0.46 : openW - rackW - (recessed ? 0.21 : 0.35)
    const paneH = openTop - 1.64
    lattice(b, { x: hand * rackW / 2, y: 1.38 + paneH / 2, z: backZ + 0.058, w: paneW, h: paneH, color: dark,
      glow: shade(glow, 0.73), cols: Math.ceil(paneW / 0.39), rows: hall ? 3 : 2, frame: false })
    if (rackW) {
      const x = -hand * ((openW - rackW) / 2 - 0.042), z = -0.514
      const levels = displayShelf(b, x, z, rackW, openTop - 0.19, o.beam, o.trim)
      for (const [i, y] of levels.entries()) {
        if (cloth) {
          for (const dz of [-0.071, 0.071]) {
            b.add('solid', cyl(0.068, 0.068, rackW - 0.19, 12), { pos: [x, y + 0.068, z + dz], rot: [0, 0, Math.PI / 2], color: [0x77a69a, 0xba594a, 0xceb889][i] })
            b.add('solid', cyl(0.072, 0.072, 0.056, 12, true), { pos: [x, y + 0.068, z + dz], rot: [0, 0, Math.PI / 2], color: 0xe7cb97 })
          }
        } else if (o.cat === 'equipment' || i === 1) {
          b.add('solid', moulding(rackW - 0.22, 0.16, 0.25, 0.013), { pos: [x, y + 0.08, z], color: shade(o.beam, 1.6) })
          b.add('solid', bx(rackW - 0.2, 0.031, 0.265), { pos: [x, y + 0.164, z], color: dark })
          b.add('solid', bx(0.08, 0.075, 0.022), { pos: [x, y + 0.123, z + 0.133], color: o.trim })
        } else {
          const count = rackW > 1 ? 3 : 2
          for (let j = 0; j < count; j++) {
            const px = x + ((j + 0.5) / count - 0.5) * (rackW - 0.14)
            jar(b, px, y, z + 0.02 * Math.sin(i + j), 0.47 + ((o.seed + i + j) % 3) * 0.073, [0x83ac98, 0xb7754d, 0xe3d2ae][(i + j) % 3])
          }
        }
      }
    }
    if (hall) {
      // 从两边门轴向外半掩，格心、裙板及铜铺首随门扇转动。
      const leafW = Math.min(openW * 0.36, 0.69), angle = baths ? 0.52 : 0.77
      const cx = (openW - leafW * Math.cos(angle)) / 2, cz = 0.238 + leafW * Math.sin(angle) / 2
      for (const s of [-1, 1]) {
        const yaw = s * angle
        b.add('timber', bx(leafW, openTop - sill - 0.04, 0.078), { pos: [s * cx, (sill + openTop) / 2, cz], rot: [0, yaw, 0], color: 0xe1bb91 })
        lattice(b, { x: s * cx + Math.sin(yaw) * 0.054, y: 1.89, z: cz + Math.cos(yaw) * 0.054, rotY: yaw,
          w: leafW - 0.16, h: 0.84, color: o.beam, glow: shade(glow, 0.58), cols: 2, rows: 2, frame: false })
        const hx = s * (cx - leafW * 0.29 * Math.cos(angle)) + Math.sin(yaw) * 0.068
        const hz = cz + leafW * 0.29 * Math.sin(angle) + Math.cos(yaw) * 0.068
        b.add('solid', cyl(0.059, 0.075, 0.067, 8).rotateX(Math.PI / 2), { pos: [hx, 1.32, hz], rot: [0, yaw, 0], color: o.trim })
        b.add('solid', new THREE.TorusGeometry(0.061, 0.013, 4, 8), { pos: [hx, 1.25, hz + 0.022], rot: [0, yaw, 0], color: o.trim })
      }
    } else {
      const gap = openW > 2.72 ? 0.62 : 0
      const cw = openW - gap - 0.08, cx = -hand * gap / 2, top = 1.2
      const panels = Math.max(2, Math.round(cw / 0.65)), pitch = (cw - 0.14) / panels
      b.add('solid', bx(cw - 0.12, top - stepH - 0.09, 0.39), { pos: [cx, (top + stepH - 0.09) / 2, 0.53], color: dark })
      for (let i = 0; i < panels; i += 1) {
        const px = cx + (i - (panels - 1) / 2) * pitch
        b.add('timber', bx(pitch - 0.052, 0.52, 0.07), { pos: [px, 0.735, 0.735], color: i % 2 ? 0xe8cbaa : 0xffe6b9 })
        b.add('solid', bx(0.143, 0.143, 0.021), { pos: [px, 0.748, 0.779], rot: [0, 0, Math.PI / 4], color: o.accent })
        b.add('solid', cyl(0.029, 0.043, 0.03, 6), { pos: [px, 0.748, 0.8], rot: [Math.PI / 2, 0, 0], color: o.trim })
      }
      b.add('solid', bx(cw - 0.055, 0.11, 0.48), { pos: [cx, 0.414, 0.54], color: o.beam })
      b.add('solid', bx(cw - 0.04, 0.09, 0.49), { pos: [cx, top - 0.14, 0.55], color: o.beam })
      b.add('solid', moulding(cw, 0.1, 0.57, 0.018), { pos: [cx, top - 0.05, 0.56], color: shade(o.beam, 1.47) })
      b.add('solid', bx(cw - 0.045, 0.018, 0.022), { pos: [cx, top - 0.078, 0.844], color: o.trim })
      bayGoods(b, o, cx, top, cw, hand)
    }
    const silk = baths || (!hall && (o.cat === 'leisure' || o.cat === 'medical' || cloth))
    if (refinedStreet) {
      if (silk || !hall) valance(b, openW, openTop - 0.014, o, o.seed, silk, baths)
    } else if (silk) {
      // 分片门帘随开间变宽，折褶与下摆弧度都从吊杆往下渐增。
      const count = baths ? 2 : Math.ceil(openW / 0.68), pitch = openW / count
      for (let i = 0; i < count; i += 1) {
        const drop = baths ? 0.69 : rng.range(0.255, 0.36)
        const curtain = new THREE.PlaneGeometry(pitch - 0.023, drop, 6, 2)
        const p = curtain.attributes.position
        for (let k = 0; k < p.count; k += 1) {
          const a = p.getX(k) / pitch, t = 0.5 - p.getY(k) / drop
          p.setY(k, p.getY(k) + t * (a * a * 0.22 - 0.045))
          p.setZ(k, t * (0.048 + 0.032 * Math.sin(a * 14)))
        }
        curtain.computeVertexNormals()
        b.add('solid', curtain, { pos: [(i - (count - 1) / 2) * pitch, openTop - drop / 2, 0.468], color: baths ? 0x477582 : shade(o.accent, i % 2 ? 0.79 : 1) })
      }
    }
  } else if (state === 'closed' || state === 'building') {
    const count = Math.ceil(openW / 0.44), pitch = openW / count
    for (let i = 0; i < count; i += 1) {
      b.add('timber', bx(pitch - 0.019, openTop - sill, 0.084), { pos: [(i + 0.5) * pitch - openW / 2, (openTop + sill) / 2, 0.219], color: i % 2 ? 0xcaa681 : 0xac916e })
    }
    b.add('solid', bx(openW, 0.155, 0.095), { pos: [0, 1.44, 0.301], color: dark })
    if (state === 'closed') {
      b.add('solid', bx(0.25, 0.25, 0.033), { pos: [0, 1.44, 0.359], rot: [0, 0, Math.PI / 4], color: 0x98382d })
      b.add('solid', cyl(0.07, 0.085, 0.043, 8), { pos: [0, 1.44, 0.392], rot: [Math.PI / 2, 0, 0], color: o.trim })
    }
  } else {
    for (const s of [-1, 1]) {
      b.add('timber', bx(openW + 0.29, 0.19, 0.081), { pos: [0, 1.38 + s * 0.19, 0.448 + s * 0.043], rot: [0, 0, s * 0.32], color: 0xae9775 })
    }
    for (let i = 0; i < 5; i += 1) {
      b.add('solid', new THREE.IcosahedronGeometry(0.18, 0), { pos: [openW / 2 + 0.08 * Math.sin(i * 2), 0.62 + i * 0.27, 0.475], scale: [1, 1.35, 0.68], color: i % 2 ? 0x5d7f3e : 0x6f8f46 })
    }
  }
  if (state === 'building' || state === 'upgrading') {
    // 沿台边架单排竹架，升级只搭半架，不穿柜面、匾额或步道。
    const full = state === 'building', sw = full ? w - 0.51 : Math.min(w * 0.28, 1.38)
    const x = full ? 0 : hand * (hw - sw / 2 - 0.22), z = 0.899, bamboo = 0xb39860
    for (const s of [-1, 1]) {
      b.add('solid', cyl(0.037, 0.044, openTop - stepH, 5), { pos: [x + s * sw / 2, (openTop + stepH) / 2, z], color: bamboo })
    }
    for (const y of [0.73, openTop - 0.26]) {
      b.add('solid', cyl(0.035, 0.035, sw + 0.19, 5), { pos: [x, y, z + 0.018], rot: [0, 0, Math.PI / 2], color: bamboo })
    }
    b.add('solid', tube([[x - sw / 2, 0.73, z], [x + sw / 2, openTop - 0.26, z]], 0.057, 0.057), { color: 0x8c754c })
  }

  // 幌杆伸至挑栱外，字面、上下压条共面向街。
  if (banner) {
    const x = hand * (hw - 0.328), y = h - 0.505
    pole(b, x, y, 0.75, 0.81, dark)
    b.add('sign', panelUV(0.466, 0.596, SIGN_UV.banner), { pos: [x, y - 0.31, 1.084], groundAo: false })
    for (const dy of [0, -0.62]) {
      b.add('solid', cyl(0.021, 0.021, 0.552, 6), { pos: [x, y + dy, 1.084], rot: [0, 0, Math.PI / 2], color: o.trim })
    }
  }
  const lantN = state === 'open' ? (w >= 3.6 ? 2 : 1) : state === 'closed' || state === 'upgrading' ? 1 : 0
  const margin = hw - signW / 2, paired = banner && lantN === 2 && margin < 1.24
  for (let i = 0; i < lantN; i += 1) {
    const side = i === 0 || paired ? -hand : hand
    const offset = paired ? margin * (i === 0 ? 0.326 : 0.766) : (margin - (i === 1 && banner ? 0.61 : 0)) / 2
    const x = side * (signW / 2 + offset), y = h - (paired && i === 1 ? 0.956 : 0.755), z = 0.995
    const r = paired ? 0.171 : 0.198, ly = hall ? 0.206 : 0.176
    const cord = h - y - ly - 0.17
    b.add('solid', cyl(0.012, 0.012, cord, 4, true), { pos: [x, y + ly + cord / 2, z], color: 0x42291e })
    const rings = [-1, -0.68, 0, 0.68, 1].map(k => new THREE.Vector2(r * (1 - 0.42 * k ** 4), ly * k))
    b.add('lanternPaper', new THREE.LatheGeometry(rings, 8), { pos: [x, y, z], color: !lit ? 0x84482e : i === 0 && !baths ? 0xf06338 : 0xffbc61, groundAo: false })
    for (const s of [-1, 1]) {
      b.add('solid', cyl(r * 0.64, r * 0.64, 0.043, 8), { pos: [x, y + s * ly, z], color: shade(o.trim, 0.72) })
    }
    b.add('solid', cyl(0.017, 0.041, 0.118, 5), { pos: [x, y - ly - 0.076, z], color: 0x9b3025 })
  }
  const g = b.build('shop-bay')
  g.userData.bayLanterns = lantN
  return g
}

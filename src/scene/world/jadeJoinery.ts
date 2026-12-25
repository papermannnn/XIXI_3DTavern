import * as THREE from 'three'
import type { GeoBuilder } from './build'
import { box, cyl, moulding, shade, tube, type V3 } from './shopKit'
import { SIGN_UV, type UVRect } from './shopSign'

type Color = THREE.ColorRepresentation
interface Finish { beam: number; trim: number; accent: number }

/** 同一开间的细构件按颜色成片入桶；看不见的榫端和背板不封口。 */
function skin(b: GeoBuilder, points: number[], color: Color, key = 'solid') {
  if (!points.length) return
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  b.add(key, geo, { color, jitter: 0.008 })
}

/** 栌斗、横栱、散斗与出跳的昂头。最上皮贴住檐下的连檐木。 */
export function bracket(b: GeoBuilder, x: number, top: number, z: number, p: Finish, inside: number) {
  const timber = shade(p.beam, 1.56), dark = shade(p.beam, 0.64)
  const ox = x + inside * 0.133
  b.add('solid', box(0.296, 0.105, 0.326), { pos: [x, top - 0.37, z + 0.026], color: dark })
  b.add('solid', tube([[x, top - 0.373, z - 0.08], [x, top - 0.254, z + 0.235], [x, top - 0.113, z + 0.448], [x, top - 0.107, z + 0.59]], 0.143, 0.126), { color: timber })
  const arm: V3[] = [[-0.307, 0], [-0.21, -0.015], [-0.095, -0.095], [0.07, -0.095], [0.264, -0.008], [0.359, 0]]
    .map(([u, v]) => [ox + u * inside, top - 0.17 + v, z + 0.204])
  b.add('solid', tube(arm, 0.178, 0.115), { color: shade(p.beam, 1.18) })
  for (const dir of [-1, 1]) {
    const px = ox + inside * (0.024 + dir * 0.255)
    b.add('solid', box(0.137, 0.116, 0.185), { pos: [px, top - 0.079, z + 0.21], color: dark })
    b.add('solid', box(0.165, 0.029, 0.204), { pos: [px, top - 0.078, z + 0.223], color: shade(p.trim, 0.72) })
  }
  b.add('solid', box(0.14, 0.13, 0.07), { pos: [x, top - 0.112, z + 0.596], color: p.accent })
  b.add('solid', box(0.072, 0.072, 0.022), { pos: [x, top - 0.108, z + 0.633], rot: [0, 0, Math.PI / 4], color: p.trim })
}

/** 柱础由覆盆、鼓镜、收颈三段旋成；木柱有收分，槛下以乌漆和铜箍隔潮。 */
export function porchPost(b: GeoBuilder, x: number, h: number, p: Finish) {
  const z = 0.45
  const foot = [[0.196, 0.16], [0.196, 0.235], [0.153, 0.267], [0.172, 0.339], [0.166, 0.389], [0.128, 0.422], [0.145, 0.465]]
  b.add('solid', new THREE.LatheGeometry(foot.map(a => new THREE.Vector2(...a)), 12), { pos: [x, 0, z], color: 0x979385, jitter: 0.009 })
  b.add('timber', cyl(0.113, 0.141, h - 0.86, 16, true), { pos: [x, h / 2 + 0.03, z], color: shade(p.beam, 1.16), jitter: 0.006 })
  b.add('solid', cyl(0.143, 0.146, 0.142, 16, true), { pos: [x, 0.525, z], color: shade(p.beam, 0.48) })
  for (const [y, r] of [[0.598, 0.145], [h - 0.744, 0.127]]) {
    b.add('solid', cyl(r, r + 0.005, 0.033, 16, true), { pos: [x, y, z], color: p.trim, jitter: 0 })
  }
  bracket(b, x, h - 0.277, z, p, -Math.sign(x))
}

/** 直接沿瓦垄起伏生出半圆筒瓦、内凹瓦当、滴水和挑椽，不用每片瓦一份几何。 */
export function rolledTiles(b: GeoBuilder, edge: number, count: number, yAt: (x: number, t: number) => number, roof: number, beam: number) {
  const rolls: number[] = [], cups: number[] = [], lips: number[] = [], rafters: number[] = []
  const pitch = 2 * edge / count
  for (let i = 0; i < count; i++) {
    const x = -edge + pitch * (i + 0.5), y = yAt(x, 1)
    const ring = (k: number, r: number, h: number, z: number): V3 => [x + Math.cos(k * Math.PI / 4) * r, h + Math.sin(k * Math.PI / 4) * r, z]
    for (let j = 0; j < 8; j++) {
      const p = ring(j, 0.081, y - 0.009, 1.219), q = ring(j + 1, 0.081, y - 0.009, 1.219)
      const a = ring(j, 0.057, y - 0.009, 1.234), c = ring(j + 1, 0.057, y - 0.009, 1.234)
      lips.push(...p, ...q, ...a, ...a, ...q, ...c)
      cups.push(...a, ...c, x, y - 0.009, 1.217)
      if (j >= 4) continue
      const u = ring(j, 0.078, yAt(x, 0.5) - 0.009, 0.58), v = ring(j + 1, 0.078, yAt(x, 0.5) - 0.009, 0.58)
      const s = ring(j, 0.077, yAt(x, 0) - 0.009, 0), t = ring(j + 1, 0.077, yAt(x, 0) - 0.009, 0)
      rolls.push(...p, ...u, ...q, ...u, ...v, ...q, ...u, ...s, ...v, ...s, ...t, ...v)
    }
    const xx = x + pitch / 2, yy = yAt(xx, 1)
    if (i < count - 1) lips.push(xx - 0.085, yy, 1.204, xx, yy - 0.118, 1.23, xx + 0.085, yy, 1.204)
    const a = yAt(x, 0.16) - 0.096, c = y - 0.115
    const l = x - 0.042, r = x + 0.042
    rafters.push(l, a, 0.18, r, a, 0.18, l, c, 1.13, r, a, 0.18, r, c, 1.13, l, c, 1.13)
  }
  skin(b, rolls, shade(roof, 0.99))
  skin(b, lips, shade(roof, 1.51))
  skin(b, cups, shade(roof, 0.54))
  skin(b, rafters, shade(beam, 1.67))
}

/** 在同一幅匾额下半幅取样，绣片和柜门不额外建纹理或材质。 */
export function panelUV(w: number, h: number, rect: UVRect, nx = 1, ny = 1) {
  const g = new THREE.PlaneGeometry(w, h, nx, ny)
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, rect.u0 + uv.getX(i) * (rect.u1 - rect.u0), rect.v0 + uv.getY(i) * (rect.v1 - rect.v0))
  return g
}

/** 雀替下的竹卷帘或织金短帘。卷轴、提绳均从同一遮阳片的实际下沿起算。 */
export function valance(b: GeoBuilder, w: number, top: number, p: Finish, seed: number, silk: boolean, bath: boolean) {
  const count = silk ? bath ? 2 : Math.ceil(w / 0.78) : w > 2.8 ? 2 : 1
  const pitch = w / count, z = 0.475
  b.add('solid', cyl(0.028, 0.028, w + 0.162, 8), { pos: [0, top, z], rot: [0, 0, Math.PI / 2], color: p.trim })
  for (let k = 0; k < count; k++) {
    const h = bath ? 0.59 : silk ? 0.29 + Math.sin(seed + 2.3 * k) * 0.038 : 0.175 + 0.075 * (1 + Math.sin(seed + 3.2 * k))
    const x = pitch * (k + 0.5 - count / 2)
    const g = panelUV(pitch - 0.022, h, silk ? SIGN_UV.silk : SIGN_UV.blind, silk ? 12 : 4, 3)
    const a = g.attributes.position
    for (let j = 0; j < a.count; j++) {
      const u = a.getX(j) / pitch, v = 0.5 - a.getY(j) / h
      const fold = Math.sin(u * 15 + 0.8 * v + k) + 0.23 * Math.sin(u * 29 - v)
      a.setY(j, a.getY(j) - v * (silk ? 0.063 * (1 - 4 * u * u) + 0.017 * fold : 0))
      a.setZ(j, 0.045 * v + (silk ? 0.038 * (0.7 + 0.46 * v) * fold : 0.02 * Math.sin(v * Math.PI)))
    }
    g.computeVertexNormals()
    b.add('sign', g, { pos: [x, top - h / 2, z + 0.026], groundAo: false })
    if (silk) continue
    const y = top - h, fz = z + 0.07
    b.add('solid', cyl(0.053, 0.053, pitch - 0.012, 10), { pos: [x, y, fz], rot: [0, 0, Math.PI / 2], color: 0xb28554 })
    for (const d of [-1, 1]) {
      const xx = x + d * pitch * 0.36
      b.add('solid', cyl(0.057, 0.057, 0.045, 10, true), { pos: [xx, y, fz], rot: [0, 0, Math.PI / 2], color: p.beam })
      b.add('solid', box(0.014, h, 0.014), { pos: [xx, top - h / 2, fz + 0.044], color: 0x74402a })
    }
  }
}

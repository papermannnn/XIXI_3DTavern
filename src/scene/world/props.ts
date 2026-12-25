import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import { hipRoofGeometry } from './architecture'

const TAU = Math.PI * 2
const OCT = Math.PI / 4
const A0 = Math.PI / 8
const TILE = 1 / 2.3

const C = {
  stone: 0xc9c2b1, stoneDark: 0x9c9688,
  wall: 0xefe1c4, wallShade: 0xd8c4a0,
  // 朱漆偏赭：再降一档饱和（toon + gradeSat 1.18 后仍是沉稳砖朱，而不是纯红）
  red: 0x8b4c3d, redDark: 0x5c3329, redBright: 0x9b5c4b,
  gold: 0xd9b35f, goldDeep: 0xae8038,
  teal: 0x3f7f78, tealDeep: 0x2d5d5a,
  roof: 0x8b98a2, roofDark: 0x3f4a53, roofLight: 0xa7b2ba,
  wood: 0x6b3a26, woodDark: 0x3a2418,
  paper: 0xf5d493, ember: 0xd04930, apricot: 0xf0a253,
}

type Vec3 = [number, number, number]
type Dir = [number, number, number]

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const cyl = (rt: number, rb: number, h: number, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg)

function pushTri(pos: number[], idx: number[], p: Vec3[], dir: Dir) {
  const base = pos.length / 3
  for (const v of p) pos.push(v[0], v[1], v[2])
  const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2]
  const bx = p[2][0] - p[0][0], by = p[2][1] - p[0][1], bz = p[2][2] - p[0][2]
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx
  if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) idx.push(base, base + 2, base + 1)
  else idx.push(base, base + 1, base + 2)
}

function pushQuad(pos: number[], idx: number[], p: Vec3[], dir: Dir) {
  const base = pos.length / 3
  for (const v of p) pos.push(v[0], v[1], v[2])
  const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2]
  const bx = p[2][0] - p[0][0], by = p[2][1] - p[0][1], bz = p[2][2] - p[0][2]
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx
  if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) idx.push(base, base + 2, base + 1, base, base + 3, base + 2)
  else idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

function finish(pos: number[], idx: number[], uvs?: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  if (uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  return g
}

function orient(g: THREE.BufferGeometry, dir: Dir) {
  const ix = g.index
  const p = g.attributes.position
  if (!ix || !p) return g
  for (let t = 0; t < ix.count; t += 3) {
    const a = ix.getX(t), b = ix.getX(t + 1), c = ix.getX(t + 2)
    const ax = p.getX(b) - p.getX(a), ay = p.getY(b) - p.getY(a), az = p.getZ(b) - p.getZ(a)
    const bx = p.getX(c) - p.getX(a), by = p.getY(c) - p.getY(a), bz = p.getZ(c) - p.getZ(a)
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx
    if (nx * nx + ny * ny + nz * nz < 1e-10) continue
    if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) {
      for (let i = 0; i < ix.count; i += 3) {
        const x = ix.getX(i), y = ix.getX(i + 1)
        ix.setX(i, y)
        ix.setX(i + 1, x)
      }
      ix.needsUpdate = true
    }
    break
  }
  return g
}

function surface(nu: number, nv: number, fn: (u: number, v: number) => Vec3, uvFn: ((u: number, v: number) => [number, number]) | null, dir: Dir | null): THREE.BufferGeometry {
  const pos: number[] = []
  const uvs: number[] = []
  const idx: number[] = []
  for (let j = 0; j <= nv; j += 1) {
    for (let i = 0; i <= nu; i += 1) {
      const u = i / nu, v = j / nv
      const p = fn(u, v)
      pos.push(p[0], p[1], p[2])
      if (uvFn) {
        const q = uvFn(u, v)
        uvs.push(q[0], q[1])
      }
    }
  }
  for (let j = 0; j < nv; j += 1) {
    for (let i = 0; i < nu; i += 1) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1
      idx.push(a, c, b, b, c, d)
    }
  }
  const g = finish(pos, idx, uvFn ? uvs : undefined)
  if (dir) orient(g, dir)
  g.computeVertexNormals()
  return g
}

/** 八角棱柱：平直的面片 + 顶底封口，柱/塔身/台基共用 */
function prism(rb: number, rt: number, h: number, sides = 8, off = A0, caps = true): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i < sides; i += 1) {
    const a = off + (i * TAU) / sides, b = off + ((i + 1) * TAU) / sides, am = (a + b) / 2
    pushQuad(pos, idx, [
      [Math.cos(a) * rb, 0, Math.sin(a) * rb],
      [Math.cos(b) * rb, 0, Math.sin(b) * rb],
      [Math.cos(b) * rt, h, Math.sin(b) * rt],
      [Math.cos(a) * rt, h, Math.sin(a) * rt],
    ], [Math.cos(am), 0, Math.sin(am)])
  }
  if (caps) {
    for (let i = 0; i < sides; i += 1) {
      const a = off + (i * TAU) / sides, b = off + ((i + 1) * TAU) / sides
      pushTri(pos, idx, [[0, h, 0], [Math.cos(a) * rt, h, Math.sin(a) * rt], [Math.cos(b) * rt, h, Math.sin(b) * rt]], [0, 1, 0])
      pushTri(pos, idx, [[0, 0, 0], [Math.cos(b) * rb, 0, Math.sin(b) * rb], [Math.cos(a) * rb, 0, Math.sin(a) * rb]], [0, -1, 0])
    }
  }
  return finish(pos, idx)
}

/** 八角环带：台基压边、平座、栏板、檐口 */
function ringBox(rIn: number, rOut: number, y0: number, y1: number, sides = 8, off = A0): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i < sides; i += 1) {
    const a = off + (i * TAU) / sides, b = off + ((i + 1) * TAU) / sides, am = (a + b) / 2
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b)
    const o0b: Vec3 = [ca * rOut, y0, sa * rOut], o1b: Vec3 = [cb * rOut, y0, sb * rOut]
    const o0t: Vec3 = [ca * rOut, y1, sa * rOut], o1t: Vec3 = [cb * rOut, y1, sb * rOut]
    const i0b: Vec3 = [ca * rIn, y0, sa * rIn], i1b: Vec3 = [cb * rIn, y0, sb * rIn]
    const i0t: Vec3 = [ca * rIn, y1, sa * rIn], i1t: Vec3 = [cb * rIn, y1, sb * rIn]
    const d: Dir = [Math.cos(am), 0, Math.sin(am)]
    pushQuad(pos, idx, [o0b, o1b, o1t, o0t], d)
    pushQuad(pos, idx, [i0b, i1b, i1t, i0t], [-d[0], 0, -d[2]])
    pushQuad(pos, idx, [i0t, o0t, o1t, i1t], [0, 1, 0])
    pushQuad(pos, idx, [i0b, o0b, o1b, i1b], [0, -1, 0])
  }
  return finish(pos, idx)
}

/** 沿折线扫掠矩形截面：桥面、栏杆、压边都用真实曲面而非方块拼接 */
function sweep(pts: [number, number][], width: number, height: number, zc: number, cap = true): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  const z0 = zc - width / 2, z1 = zc + width / 2
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]
    const yt0 = y0 + height / 2, yb0 = y0 - height / 2
    const yt1 = y1 + height / 2, yb1 = y1 - height / 2
    pushQuad(pos, idx, [[x0, yt0, z0], [x1, yt1, z0], [x1, yt1, z1], [x0, yt0, z1]], [0, 1, 0])
    pushQuad(pos, idx, [[x0, yb0, z0], [x1, yb1, z0], [x1, yb1, z1], [x0, yb0, z1]], [0, -1, 0])
    pushQuad(pos, idx, [[x0, yb0, z0], [x1, yb1, z0], [x1, yt1, z0], [x0, yt0, z0]], [0, 0, -1])
    pushQuad(pos, idx, [[x0, yb0, z1], [x1, yb1, z1], [x1, yt1, z1], [x0, yt0, z1]], [0, 0, 1])
  }
  if (cap) {
    const [xf, yf] = pts[0]
    pushQuad(pos, idx, [[xf, yf - height / 2, z0], [xf, yf - height / 2, z1], [xf, yf + height / 2, z1], [xf, yf + height / 2, z0]], [-1, 0, 0])
    const [xl, yl] = pts[pts.length - 1]
    pushQuad(pos, idx, [[xl, yl - height / 2, z0], [xl, yl - height / 2, z1], [xl, yl + height / 2, z1], [xl, yl + height / 2, z0]], [1, 0, 0])
  }
  return finish(pos, idx)
}

function ribbon(xs: number[], top: number[], bot: number[], z: number, dirZ: number): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i < xs.length - 1; i += 1) {
    pushQuad(pos, idx, [
      [xs[i], top[i], z], [xs[i + 1], top[i + 1], z],
      [xs[i + 1], bot[i + 1], z], [xs[i], bot[i], z],
    ], [0, 0, dirZ])
  }
  return finish(pos, idx)
}

function bottomStrip(xs: number[], ys: number[], z0: number, z1: number): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i < xs.length - 1; i += 1) {
    pushQuad(pos, idx, [
      [xs[i], ys[i], z0], [xs[i + 1], ys[i + 1], z0],
      [xs[i + 1], ys[i + 1], z1], [xs[i], ys[i], z1],
    ], [0, -1, 0])
  }
  return finish(pos, idx)
}

function bandAlong(pts: Vec3[], drop: number, dir: Dir): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i], p1 = pts[i + 1]
    pushQuad(pos, idx, [p0, p1, [p1[0], p1[1] - drop, p1[2]], [p0[0], p0[1] - drop, p0[2]]], dir)
  }
  return finish(pos, idx)
}

function lantern(b: GeoBuilder, x: number, y: number, z: number, s = 1, tone = C.apricot) {
  b.add('metal', cyl(0.016 * s, 0.016 * s, 0.34 * s, 4), { pos: [x, y + 0.29 * s, z], color: C.woodDark, groundAo: false })
  b.add('metal', cyl(0.075 * s, 0.08 * s, 0.05 * s, 8), { pos: [x, y + 0.15 * s, z], color: C.gold, groundAo: false })
  b.add('lanternPaper', new THREE.SphereGeometry(0.17 * s, 12, 8), { pos: [x, y, z], scale: [1, 1.18, 1], color: tone, jitter: 0.012, groundAo: false })
  // 竖向灯筋 + 腰箍：让灯笼有骨架而不是一颗发光球
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2
    b.add('metal', box(0.012 * s, 0.34 * s, 0.012 * s), { pos: [x + Math.cos(a) * 0.152 * s, y, z + Math.sin(a) * 0.152 * s], rot: [0, -a, 0], color: C.woodDark, groundAo: false })
  }
  b.add('metal', new THREE.TorusGeometry(0.165 * s, 0.009 * s, 4, 12), { pos: [x, y + 0.04 * s, z], rot: [Math.PI / 2, 0, 0], color: C.gold, groundAo: false })
  b.add('metal', new THREE.TorusGeometry(0.128 * s, 0.008 * s, 4, 12), { pos: [x, y + 0.1 * s, z], rot: [Math.PI / 2, 0, 0], color: C.gold, groundAo: false })
  b.add('metal', new THREE.TorusGeometry(0.128 * s, 0.008 * s, 4, 12), { pos: [x, y - 0.1 * s, z], rot: [Math.PI / 2, 0, 0], color: C.gold, groundAo: false })
  b.add('metal', cyl(0.062 * s, 0.05 * s, 0.05 * s, 8), { pos: [x, y - 0.18 * s, z], color: C.gold, groundAo: false })
  b.add('cloth', new THREE.ConeGeometry(0.055 * s, 0.2 * s, 5), { pos: [x, y - 0.3 * s, z], rot: [Math.PI, 0, 0], color: C.ember, groundAo: false })
}

/** 塔檐曲面：八棱起翘，角脊处抬升最高；UV 按瓦垄/坡长铺 */
function pagodaRoof(rEave: number, rTop: number, h: number, lift: number): THREE.BufferGeometry {
  const slope = Math.hypot(rEave - rTop, h) * 1.15
  return surface(48, 8, (u, v) => {
    const a = A0 + u * TAU
    const cw = Math.pow(Math.max(0, Math.cos(8 * (a - A0))), 4)
    const r = (rEave * (1 - v) + rTop * v) * (1 + 0.05 * cw * (1 - v))
    const y = h * Math.pow(v, 1.55) + lift * cw * Math.pow(1 - v, 2.1)
    return [Math.cos(a) * r, y, Math.sin(a) * r]
  }, (u, v) => [u * TAU * rEave * TILE, v * slope * TILE], [0, 1, 0])
}

function eaveSkirt(r: number, lift: number, drop: number, seg = 48): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  const ring: { a: number; x: number; y: number; z: number }[] = []
  for (let i = 0; i <= seg; i += 1) {
    const a = A0 + (i / seg) * TAU
    const cw = Math.pow(Math.max(0, Math.cos(8 * (a - A0))), 4)
    ring.push({ a, x: Math.cos(a) * r * (1 + 0.05 * cw), y: lift * cw, z: Math.sin(a) * r * (1 + 0.05 * cw) })
  }
  for (let i = 0; i < seg; i += 1) {
    const p0 = ring[i], p1 = ring[i + 1]
    const am = (p0.a + p1.a) / 2
    pushQuad(pos, idx, [
      [p0.x, p0.y, p0.z], [p1.x, p1.y, p1.z],
      [p1.x, p1.y - drop, p1.z], [p0.x, p0.y - drop, p0.z],
    ], [Math.cos(am), 0, Math.sin(am)])
    pushQuad(pos, idx, [
      [p0.x, p0.y - drop, p0.z], [p1.x, p1.y - drop, p1.z],
      [p1.x * 0.955, p1.y - drop, p1.z * 0.955], [p0.x * 0.955, p0.y - drop, p0.z * 0.955],
    ], [0, -1, 0])
  }
  return finish(pos, idx)
}

function ridgeTube(rEave: number, rTop: number, h: number, lift: number, a: number): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = []
  for (let i = 6; i >= 0; i -= 1) {
    const v = i / 6
    const r = (rEave * (1 - v) + rTop * v) * (1 + 0.05 * (1 - v))
    const y = h * Math.pow(v, 1.55) + lift * Math.pow(1 - v, 2.1) + 0.045
    pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r))
  }
  const ex = Math.cos(a), ez = Math.sin(a)
  pts.push(new THREE.Vector3(ex * (rEave + 0.16), lift + 0.13, ez * (rEave + 0.16)))
  pts.push(new THREE.Vector3(ex * (rEave + 0.36), lift + 0.34, ez * (rEave + 0.36)))
  pts.push(new THREE.Vector3(ex * (rEave + 0.5), lift + 0.54, ez * (rEave + 0.5)))
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.055, 5, false)
}

function finial(b: GeoBuilder, y: number) {
  b.add('solid', prism(0.58, 0.44, 0.24, 8), { pos: [0, y, 0], color: C.redDark })
  b.add('metal', cyl(0.075, 0.1, 2.0, 8), { pos: [0, y + 1.1, 0], color: C.gold })
  for (let i = 0; i < 7; i += 1) {
    b.add('metal', new THREE.TorusGeometry(0.27 - i * 0.024, 0.034, 5, 16), { pos: [0, y + 0.34 + i * 0.2, 0], rot: [Math.PI / 2, 0, 0], color: C.gold })
  }
  b.add('metal', new THREE.SphereGeometry(0.16, 10, 8), { pos: [0, y + 1.98, 0], color: C.gold })
  b.add('metal', new THREE.ConeGeometry(0.11, 0.36, 8), { pos: [0, y + 2.2, 0], color: C.gold })
  b.add('metal', new THREE.SphereGeometry(0.07, 8, 6), { pos: [0, y + 2.4, 0], color: 0xffe6b0, groundAo: false })
}

export function buildPagoda(materials: WorldMaterials, opts: { tiers?: number; radius?: number; tierHeight?: number } = {}): THREE.Group {
  const tiers = Math.max(1, Math.floor(opts.tiers ?? 6))
  const radius = opts.radius ?? 3.5
  const tierH = opts.tierHeight ?? 3.4
  const b = new GeoBuilder(materials, 6101)
  const baseTop = 1.12
  const bodyH = tierH * 0.74
  const roofH = tierH * 0.355

  // 八角高台基 + 正面踏跺
  b.add('ground', prism(radius + 1.2, radius + 1.02, baseTop, 8), { color: C.stone })
  b.add('ground', ringBox(radius + 1.0, radius + 1.18, 0, 0.14, 8), { color: C.stoneDark })
  b.add('ground', ringBox(radius + 0.98, radius + 1.08, baseTop - 0.1, baseTop, 8), { color: C.stoneDark })
  b.add('ground', ringBox(radius + 1.06, radius + 1.14, 0.5, 0.56, 8), { color: C.stoneDark })
  for (let i = 0; i < 4; i += 1) {
    const sh = (i + 1) * 0.28
    b.add('ground', box(2.8, sh, 0.36), { pos: [0, sh / 2, 5.42 - i * 0.36], color: i % 2 ? C.stone : C.stoneDark })
  }
  for (const sx of [-1, 1]) {
    b.add('ground', box(0.18, 1.12, 1.5), { pos: [sx * 1.48, 0.56, 4.9], color: C.stoneDark })
  }

  // 台基石栏：正面留出踏跺
  const railR = radius + 0.78
  for (let i = 0; i < 8; i += 1) {
    const a = A0 + (i * OCT)
    b.add('ground', box(0.14, 0.62, 0.14), { pos: [Math.cos(a) * railR, 1.43, Math.sin(a) * railR], color: C.stone })
    b.add('ground', new THREE.SphereGeometry(0.085, 8, 6), { pos: [Math.cos(a) * railR, 1.76, Math.sin(a) * railR], color: C.stone })
  }
  for (let i = 0; i < 8; i += 1) {
    if (i === 1) continue
    const a0 = A0 + i * OCT, a1 = a0 + OCT, am = (a0 + a1) / 2
    const len = 2 * railR * Math.sin(OCT / 2) * 0.97
    for (const yy of [1.3, 1.55]) {
      b.add('ground', box(len, 0.08, 0.1), { pos: [Math.cos(am) * railR * Math.cos(OCT / 2), yy, Math.sin(am) * railR * Math.cos(OCT / 2)], rot: [0, -am - Math.PI / 2, 0], color: C.stone })
    }
  }

  let y = baseTop
  let topY = baseTop
  for (let t = 0; t < tiers; t += 1) {
    const top = t === tiers - 1
    const r = radius * (1 - 0.085 * t)
    const rNext = radius * (1 - 0.085 * (t + 1))
    const bh = bodyH * (1 - 0.01 * t)
    const rh = roofH * (1 - 0.035 * t)
    const lift = 0.54 * (1 - 0.03 * t)
    const eaveR = r + 1.32 - 0.03 * t
    const roofBase = y + bh
    const rTop = top ? 0.34 : rNext + 0.15

    // 平座与塔身
    if (t > 0) {
      b.add('solid', ringBox(r * 0.88, r + 0.62, y - 0.13, y, 8), { color: C.wood })
      b.add('solid', ringBox(r + 0.58, r + 0.64, y - 0.02, y + 0.04, 8), { color: C.gold })
      for (let i = 0; i < 8; i += 1) {
        const a = A0 + i * OCT
        b.add('solid', box(0.5, 0.12, 0.12), { pos: [Math.cos(a) * (r + 0.28), y - 0.2, Math.sin(a) * (r + 0.28)], rot: [0, -a, 0], color: C.redDark })
      }
    }
    b.add('solid', prism(r * 0.93, r * 0.93, bh, 8), { pos: [0, y, 0], color: 0xf7efdb })
    b.add('solid', prism(r * 0.945, r * 0.945, bh * 0.2, 8), { pos: [0, y, 0], color: 0xe2d6b4 })
    b.add('solid', ringBox(r * 0.9, r + 0.1, y - 0.1, y + 0.12, 8), { color: C.redDark })
    b.add('solid', ringBox(r * 0.9, r + 0.08, y + 0.12, y + 0.17, 8), { color: C.gold })

    // 八角朱柱与金箍
    for (let i = 0; i < 8; i += 1) {
      const a = A0 + i * OCT
      const cr = r * 0.96
      const px = Math.cos(a) * cr, pz = Math.sin(a) * cr
      b.add('solid', cyl(0.14, 0.17, bh, 8), { pos: [px, y + bh / 2, pz], color: C.red })
      for (const yy of [y + 0.28, y + bh - 0.28]) {
        b.add('metal', new THREE.TorusGeometry(0.16, 0.022, 4, 12), { pos: [px, yy, pz], rot: [Math.PI / 2, 0, 0], color: C.gold })
      }
    }

    // 每面暖窗：窗纸 + 棂条 + 窗楣
    for (let i = 0; i < 8; i += 1) {
      const a = i * OCT
      const ap = r * 0.93 * Math.cos(OCT / 2)
      const faceW = 2 * r * 0.93 * Math.sin(OCT / 2)
      const ww = Math.min(1.34, faceW * 0.52)
      const wh = bh * 0.5
      const dist = ap + 0.01
      const px = Math.cos(a) * dist, pz = Math.sin(a) * dist
      const ry = Math.PI / 2 - a
      const cy = y + bh * 0.53
      if (t === 0 && i === 2) {
        const tx = -Math.sin(a), tz = Math.cos(a)
        b.add('solid', box(1.95, 1.95, 0.12), { pos: [Math.cos(a) * (dist + 0.02), y + 1.06, Math.sin(a) * (dist + 0.02)], rot: [0, ry, 0], color: C.woodDark })
        b.add('solid', box(1.62, 1.72, 0.08), { pos: [Math.cos(a) * (dist + 0.08), y + 1.02, Math.sin(a) * (dist + 0.08)], rot: [0, ry, 0], color: C.redDark })
        for (const side of [-1, 1]) {
          const ox = Math.cos(a) * (dist + 0.12) + tx * side * 0.38
          const oz = Math.sin(a) * (dist + 0.12) + tz * side * 0.38
          b.add('solid', box(0.66, 1.62, 0.05), { pos: [ox, y + 1.02, oz], rot: [0, ry, 0], color: C.red })
          for (let row = 0; row < 3; row += 1) {
            for (const col of [-1, 1]) {
              b.add('metal', new THREE.SphereGeometry(0.032, 6, 5), { pos: [ox + tx * col * 0.16, y + 0.52 + row * 0.42, oz + tz * col * 0.16], color: C.gold })
            }
          }
        }
        b.add('metal', new THREE.TorusGeometry(0.06, 0.014, 4, 10), { pos: [Math.cos(a) * (dist + 0.15) + tx * 0.1, y + 1.0, Math.sin(a) * (dist + 0.15) + tz * 0.1], rot: [0, ry, 0], color: C.gold })
        b.add('metal', new THREE.TorusGeometry(0.06, 0.014, 4, 10), { pos: [Math.cos(a) * (dist + 0.15) - tx * 0.1, y + 1.0, Math.sin(a) * (dist + 0.15) - tz * 0.1], rot: [0, ry, 0], color: C.gold })
        b.add('metal', box(2.0, 0.14, 0.2), { pos: [Math.cos(a) * (dist + 0.03), y + 2.05, Math.sin(a) * (dist + 0.03)], rot: [0, ry, 0], color: C.gold })
        b.add('ground', box(1.9, 0.12, 0.36), { pos: [Math.cos(a) * (dist + 0.04), y + 0.06, Math.sin(a) * (dist + 0.04)], rot: [0, ry, 0], color: C.stoneDark })
        continue
      }
      b.add('solid', box(ww + 0.18, wh + 0.18, 0.08), { pos: [px, cy, pz], rot: [0, ry, 0], color: C.woodDark })
      // 夜间只点亮少量窗：每层按固定错位挑几扇更亮，其余压暗
      const tonePick = (i * 5 + t * 7 + 3) % 6
      const winTone = tonePick === 0 ? 0xfff0c4 : tonePick <= 2 ? C.paper : 0xb99e70
      b.add('window', box(ww, wh, 0.035), { pos: [Math.cos(a) * (dist + 0.045), cy, Math.sin(a) * (dist + 0.045)], rot: [0, ry, 0], color: winTone, jitter: 0.01, groundAo: false })
      const tx = -Math.sin(a), tz = Math.cos(a)
      for (let k = -1; k <= 1; k += 1) {
        const off = k * ww * 0.31
        b.add('solid', box(0.035, wh, 0.045), { pos: [Math.cos(a) * (dist + 0.075) + tx * off, cy, Math.sin(a) * (dist + 0.075) + tz * off], rot: [0, ry, 0], color: C.woodDark })
      }
      for (let k = -1; k <= 1; k += 1) {
        b.add('solid', box(ww, 0.035, 0.045), { pos: [Math.cos(a) * (dist + 0.075), cy + k * wh * 0.28, Math.sin(a) * (dist + 0.075)], rot: [0, ry, 0], color: C.woodDark })
      }
      b.add('solid', box(ww + 0.3, 0.08, 0.18), { pos: [Math.cos(a) * (dist + 0.02), cy - wh / 2 - 0.1, Math.sin(a) * (dist + 0.02)], rot: [0, ry, 0], color: C.redDark })
      for (const side of [-1, 1]) {
        b.add('solid', box(0.055, wh + 0.18, 0.09), { pos: [Math.cos(a) * (dist + 0.05) + tx * side * (ww / 2 + 0.05), cy, Math.sin(a) * (dist + 0.05) + tz * side * (ww / 2 + 0.05)], rot: [0, ry, 0], color: C.gold })
      }
    }

    // 额枋彩画 + 斗拱
    const bandY = roofBase - 0.42
    b.add('solid', ringBox(r * 0.9, r + 0.06, bandY, bandY + 0.3, 8), { color: C.red })
    b.add('solid', ringBox(r + 0.04, r + 0.1, bandY + 0.3, bandY + 0.36, 8), { color: C.gold })
    b.add('solid', ringBox(r + 0.04, r + 0.1, bandY - 0.06, bandY, 8), { color: C.gold })
    for (let i = 0; i < 8; i += 1) {
      const a = i * OCT, d = r + 0.07
      b.add('solid', box(0.5, 0.18, 0.035), { pos: [Math.cos(a) * d, bandY + 0.15, Math.sin(a) * d], rot: [0, Math.PI / 2 - a, 0], color: i % 2 ? C.teal : C.gold })
    }
    for (let i = 0; i < 16; i += 1) {
      const a = A0 + (i * OCT) / 2, d = r + 0.2
      const px = Math.cos(a) * d, pz = Math.sin(a) * d
      b.add('solid', box(0.42, 0.1, 0.42), { pos: [px, roofBase - 0.28, pz], rot: [0, -a, 0], color: C.teal })
      b.add('solid', box(0.3, 0.1, 0.3), { pos: [px, roofBase - 0.18, pz], rot: [0, -a, 0], color: C.gold })
      b.add('solid', box(0.2, 0.12, 0.2), { pos: [px, roofBase - 0.07, pz], rot: [0, -a, 0], color: C.redDark })
    }

    // 平座栏杆
    if (t > 0) {
      for (let i = 0; i < 16; i += 1) {
        const a = A0 + (i * OCT) / 2, rr = r + 0.56
        b.add('solid', box(0.07, 0.7, 0.07), { pos: [Math.cos(a) * rr, y + 0.35, Math.sin(a) * rr], color: C.red })
        if (i % 2 === 0) b.add('metal', new THREE.SphereGeometry(0.055, 6, 5), { pos: [Math.cos(a) * rr, y + 0.72, Math.sin(a) * rr], color: C.gold })
      }
      b.add('solid', ringBox(r + 0.53, r + 0.59, y + 0.3, y + 0.35, 8), { color: C.red })
      b.add('solid', ringBox(r + 0.53, r + 0.6, y + 0.66, y + 0.7, 8), { color: C.gold })
    }

    // 重檐：瓦面、檐口、角脊、瓦当、灯笼
    // 塔身琉璃与深灰瓦：白天也要和坊市屋顶拉开色阶
    b.add('roof', pagodaRoof(eaveR, rTop, rh, lift), { pos: [0, roofBase, 0], color: t % 2 ? 0x556a80 : 0x47596e })
    b.add('solid', eaveSkirt(eaveR, lift, 0.17), { pos: [0, roofBase, 0], color: 0x35414e })
    for (let i = 0; i < 32; i += 1) {
      const a = A0 + (i / 32) * TAU
      const cw = Math.pow(Math.max(0, Math.cos(8 * (a - A0))), 4)
      const rr = eaveR * (1 + 0.05 * cw)
      b.add('solid', box(0.1, 0.14, 0.1), { pos: [Math.cos(a) * (rr + 0.01), roofBase + lift * cw - 0.04, Math.sin(a) * (rr + 0.01)], rot: [0, -a, 0], color: 0xbcc6d0 })
    }
    for (let i = 0; i < 8; i += 1) {
      const a = A0 + i * OCT
      b.add('solid', ridgeTube(eaveR, rTop, rh, lift, a), { pos: [0, roofBase, 0], color: 0x35414e })
      const ex = Math.cos(a), ez = Math.sin(a)
      b.add('metal', new THREE.SphereGeometry(0.075, 8, 6), { pos: [ex * (eaveR + 0.5), roofBase + lift + 0.54, ez * (eaveR + 0.5)], color: C.gold })
      b.add('metal', new THREE.ConeGeometry(0.06, 0.22, 6), { pos: [ex * (eaveR + 0.5), roofBase + lift + 0.68, ez * (eaveR + 0.5)], color: C.gold })
    }
    b.add('solid', ringBox(rTop - 0.02, rTop + 0.2, roofBase + rh - 0.12, roofBase + rh + 0.06, 8), { color: C.redDark })
    b.add('solid', ringBox(rTop + 0.08, rTop + 0.22, roofBase + rh + 0.06, roofBase + rh + 0.1, 8), { color: C.gold })
    if (t < 4) {
      for (let i = 0; i < 8; i += 2) {
        const a = A0 + i * OCT
        const lx = Math.cos(a) * (r + 0.48), lz = Math.sin(a) * (r + 0.48)
        const ly = roofBase - 0.55
        b.add('metal', cyl(0.012, 0.012, 0.8, 4), { pos: [lx, ly + 0.755, lz], color: C.goldDeep, groundAo: false })
        lantern(b, lx, ly, lz, 0.82, t % 2 ? C.apricot : C.ember)
      }
    }

    topY = roofBase + rh
    y = roofBase + rh
  }
  finial(b, topY)
  return b.build('pagoda')
}

/** 山门：三开间、双重大屋顶、八字影壁——立于登山石阶顶端，正对坊市 */
export function buildMountainGate(materials: WorldMaterials, width = 8.6): THREE.Group {
  const b = new GeoBuilder(materials, 8421)
  const half = width / 2
  const inner = width / 5
  const cols = [-half, -inner, inner, half]
  const colH = 5.35

  for (const x of cols) {
    b.add('ground', prism(0.74, 0.64, 0.26, 12, 0), { pos: [x, 0, 0], color: C.stoneDark })
    b.add('ground', cyl(0.52, 0.58, 0.4, 12), { pos: [x, 0.31, 0], color: C.stone })
    b.add('solid', cyl(0.3, 0.34, colH, 12), { pos: [x, colH / 2, 0], color: C.red })
    b.add('metal', new THREE.TorusGeometry(0.31, 0.04, 5, 14), { pos: [x, 0.66, 0], rot: [Math.PI / 2, 0, 0], color: C.gold })
    b.add('metal', new THREE.TorusGeometry(0.31, 0.04, 5, 14), { pos: [x, colH - 0.5, 0], rot: [Math.PI / 2, 0, 0], color: C.gold })
  }
  b.add('solid', box(width - 0.6, 0.4, 0.56), { pos: [0, colH - 0.24, 0], color: C.red })
  b.add('metal', box(width - 0.54, 0.05, 0.6), { pos: [0, colH - 0.03, 0], color: C.gold })
  b.add('metal', box(width - 0.54, 0.05, 0.6), { pos: [0, colH - 0.45, 0], color: C.gold })
  for (let i = 0; i < 12; i += 1) {
    const x = -width / 2 + 0.5 + ((width - 1) * i) / 11
    b.add('solid', box(0.3, 0.12, 0.26), { pos: [x, colH - 0.06, 0], color: C.teal })
    b.add('solid', box(0.22, 0.1, 0.22), { pos: [x, colH + 0.06, 0], color: C.gold })
  }
  // 双重大屋顶：下层五间、上层三间，飞檐上翘
  paifangRoof(b, 0, colH + 0.14, half - 0.12, 1.05, 1.42, 0.44, 0x47596e)
  const upY = colH + 0.14 + 1.42 + 0.34
  paifangRoof(b, 0, upY, half * 0.56, 0.85, 1.0, 0.36, 0x556a80)
  b.add('solid', box(1.7, 0.34, 1.7), { pos: [0, upY + 0.5, 0], color: C.redDark })

  // 匾额「青云门」
  b.add('solid', box(3.0, 0.95, 0.68), { pos: [0, colH - 1.02, 0], color: 0x241a16 })
  b.add('metal', box(3.1, 0.06, 0.72), { pos: [0, colH - 0.52, 0], color: C.gold })
  b.add('metal', box(3.1, 0.06, 0.72), { pos: [0, colH - 1.52, 0], color: C.gold })

  // 八字影壁：白墙 + 灰瓦压顶，把「门」的感觉立起来
  for (const sx of [-1, 1]) {
    const wx = sx * (half + 1.15)
    b.add('plaster', box(2.6, 2.55, 0.34), { pos: [wx, 1.27, 0], color: 0xe9dcc0 })
    b.add('solid', box(2.72, 0.1, 0.4), { pos: [wx, 2.62, 0], color: 0x47596e })
    b.add('solid', box(0.34, 2.5, 0.1), { pos: [sx * (half + 0.2), 1.25, 0], color: 0xc9c2b1 })
    b.add('ground', box(3.0, 0.2, 1.0), { pos: [wx, 0.1, 0], color: C.stoneDark })
  }

  // 檐下双灯
  for (const sx of [-1, 1]) {
    b.add('metal', box(0.05, 0.05, 0.5), { pos: [sx * 2.9, colH - 1.5, 0.24], color: C.gold, groundAo: false })
    lantern(b, sx * 2.9, colH - 1.9, 0.48, 1.0, sx > 0 ? C.apricot : C.ember)
  }

  const group = b.build('mountain-gate')
  const mat = plaqueMaterial('青云门', 'Azuregate')
  if (mat) {
    const geo = new THREE.PlaneGeometry(2.7, 0.86)
    for (const sz of [-1, 1]) {
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(0, colH - 1.02, sz * 0.36)
      mesh.rotation.y = sz > 0 ? 0 : Math.PI
      mesh.castShadow = false
      mesh.receiveShadow = false
      mesh.name = 'plaque'
      group.add(mesh)
    }
  }
  return group
}


function archBand(a: number, rise: number, springY: number, th: number, z0: number, z1: number): THREE.BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  const seg = 26
  for (let i = 0; i < seg; i += 1) {
    const t0 = (i / seg) * Math.PI, t1 = ((i + 1) / seg) * Math.PI
    const ix0 = a * Math.cos(t0), iy0 = springY + rise * Math.sin(t0)
    const ix1 = a * Math.cos(t1), iy1 = springY + rise * Math.sin(t1)
    const ox0 = (a + th) * Math.cos(t0), oy0 = springY + (rise + th) * Math.sin(t0)
    const ox1 = (a + th) * Math.cos(t1), oy1 = springY + (rise + th) * Math.sin(t1)
    pushQuad(pos, idx, [[ix0, iy0, z1], [ix1, iy1, z1], [ox1, oy1, z1], [ox0, oy0, z1]], [0, 0, z1 > z0 ? 1 : -1])
    const tm = (t0 + t1) / 2
    pushQuad(pos, idx, [[ox0, oy0, z0], [ox1, oy1, z0], [ox1, oy1, z1], [ox0, oy0, z1]], [Math.cos(tm), Math.sin(tm), 0])
    pushQuad(pos, idx, [[ix0, iy0, z0], [ix1, iy1, z0], [ix1, iy1, z1], [ix0, iy0, z1]], [-Math.cos(tm), -Math.sin(tm), 0])
  }
  return finish(pos, idx)
}

/** 拱肩处也要给拱券留厚度；两端切线水平，行走与桥板共用曲线。 */
const BRIDGE_CROWN = 2.22
export function bridgeHeight(x: number, span: number): number {
  if (!(span > 0)) return 0
  const t = Math.max(-1, Math.min(1, (2 * x) / span))
  return BRIDGE_CROWN * (1 - t * t) ** 2
}

export function buildBridge(materials: WorldMaterials, span = 13, width = 4): THREE.Group {
  const b = new GeoBuilder(materials, 7711)
  const half = span / 2
  const n = 36
  const xs: number[] = []
  for (let i = 0; i <= n; i += 1) xs.push(-half + (span * i) / n)
  const hs = xs.map((x) => bridgeHeight(x, span))
  const deckW = width + 0.5

  // 真实弧面桥板：沿 X 连续扫掠，顶面即 bridgeHeight
  b.add('ground', sweep(xs.map((x, i) => [x, hs[i] - 0.15] as [number, number]), deckW, 0.3, 0), { color: C.stone, jitter: 0.025 })
  for (let i = 1; i < 7; i += 1) {
    const x = -half + (span * i) / 7
    b.add('ground', box(0.14, 0.016, width - 0.7), { pos: [x, bridgeHeight(x, span) + 0.009, 0], color: C.stoneDark, jitter: 0.02 })
  }
  for (const sz of [-1, 1]) {
    b.add('ground', sweep(xs.map((x, i) => [x, hs[i] + 0.04] as [number, number]), 0.3, 0.18, sz * (width / 2 - 0.06)), { color: C.stoneDark })
  }

  // 石拱：主拱券 + 拱肩墙 + 桥台，桥洞真实镂空
  const archA = span * 0.355
  const springY = -1.15
  const rise = BRIDGE_CROWN - 0.59 - springY
  const archY = (x: number) => springY + rise * Math.sqrt(Math.max(0, 1 - (x * x) / (archA * archA)))
  const vaultW = width - 0.52
  b.add('ground', surface(28, 1, (u, v) => [archA * Math.cos(Math.PI * u), springY + rise * Math.sin(Math.PI * u), -vaultW / 2 + vaultW * v], null, [0, -1, 0]), { color: C.stone, jitter: 0.02 })
  for (const sz of [-1, 1]) {
    const zO = sz * (width / 2 - 0.02)
    const zI = sz * (width / 2 - 0.26)
    const top = hs.map((h) => h - 0.3)
    const bot = xs.map((x) => (Math.abs(x) <= archA ? archY(x) : springY - 0.05))
    b.add('ground', ribbon(xs, top, bot, zO, sz), { color: C.stone, jitter: 0.03 })
    b.add('ground', ribbon(xs, top, bot, zI, -sz), { color: C.stone, jitter: 0.03 })
    b.add('ground', bottomStrip(xs, bot, zO, zI), { color: C.stone, jitter: 0.03 })
    b.add('ground', archBand(archA, rise, springY, 0.32, zO, sz * (width / 2 + 0.12)), { color: C.stone, jitter: 0.025 })
    const linePts: THREE.Vector3[] = []
    for (let i = 0; i <= 28; i += 1) {
      const t = (i / 28) * Math.PI
      linePts.push(new THREE.Vector3(archA * Math.cos(t), springY + rise * Math.sin(t), sz * (width / 2 + 0.13)))
    }
    b.add('solid', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(linePts), 32, 0.035, 4, false), { color: C.stoneDark })
    for (const sx of [-1, 1]) {
      const px = sx * (archA + 0.03)
      const yTop = bridgeHeight(px, span) - 0.32
      b.add('ground', box(0.2, Math.max(0.2, yTop - springY), 0.08), { pos: [px, (yTop + springY) / 2, sz * (width / 2 + 0.01)], color: C.stoneDark })
    }
  }
  for (const sx of [-1, 1]) {
    const ax = sx * (half - 1.0)
    b.add('ground', box(2.0, 1.3, width + 0.6), { pos: [ax, -0.66, 0], color: C.stoneDark })
    b.add('ground', box(2.0, 0.12, width + 0.7), { pos: [ax, -0.12, 0], color: C.stone })
    b.add('ground', box(2.0, 0.12, width + 0.7), { pos: [ax, -0.68, 0], color: C.stone })
  }

  // 赭朱栏杆：降饱和、望柱减密（每侧 8 根）、金饰只留栏头
  const zRail = width / 2 - 0.18
  const bays = Math.max(5, Math.round(span / 1.85))
  const posts: number[] = []
  for (let i = 0; i <= bays; i += 1) posts.push(-half + 0.28 + ((span - 0.56) * i) / bays)
  for (const sz of [-1, 1]) {
    const z = sz * zRail
    const railPts = xs.map((x) => [x, bridgeHeight(x, span) + 1.1] as [number, number])
    b.add('solid', sweep(railPts, 0.15, 0.13, z), { color: C.red })
    b.add('solid', sweep(railPts.map(([x, y]) => [x, y - 0.48] as [number, number]), 0.09, 0.09, z), { color: C.stoneDark })
    b.add('solid', sweep(railPts.map(([x, y]) => [x, y - 0.86] as [number, number]), 0.1, 0.1, z), { color: C.stone })
    for (const x of posts) {
      const h = bridgeHeight(x, span)
      b.add('solid', box(0.22, 0.16, 0.22), { pos: [x, h + 0.08, z], color: C.redDark })
      b.add('solid', box(0.14, 1.0, 0.14), { pos: [x, h + 0.66, z], color: C.red })
      b.add('solid', box(0.2, 0.06, 0.2), { pos: [x, h + 1.06, z], color: C.redDark })
      b.add('metal', box(0.18, 0.045, 0.18), { pos: [x, h + 1.12, z], color: C.gold })
      b.add('metal', new THREE.SphereGeometry(0.07, 8, 6), { pos: [x, h + 1.22, z], color: C.gold })
    }
    for (let i = 0; i < posts.length - 1; i += 1) {
      for (const q of [0.25, 0.5, 0.75]) {
        const x = posts[i] + (posts[i + 1] - posts[i]) * q
        const h = bridgeHeight(x, span)
        b.add('solid', box(0.04, 0.78, 0.05), { pos: [x, h + 0.62, z], color: C.redDark })
      }
      if (i % 2 === 0) {
        // 栏间宝瓶：深绿琉璃小瓶 + 暗色瓶口，不再点金
        const x = (posts[i] + posts[i + 1]) / 2
        const vy = bridgeHeight(x, span) + 0.56
        const vz = sz * (zRail + 0.08)
        b.add('solid', cyl(0.045, 0.062, 0.15, 8), { pos: [x, vy + 0.075, vz], color: 0x2f5f57 })
        b.add('solid', new THREE.SphereGeometry(0.062, 8, 6), { pos: [x, vy + 0.19, vz], color: 0x2f5f57 })
        b.add('solid', cyl(0.066, 0.066, 0.026, 8), { pos: [x, vy + 0.23, vz], color: C.redDark })
        b.add('solid', cyl(0.066, 0.066, 0.026, 8), { pos: [x, vy, vz], color: C.redDark })
      }
    }
  }

  // 桥头望柱与悬灯
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (half - 0.24), h = bridgeHeight(x, span), z = sz * zRail
      b.add('solid', box(0.26, 1.5, 0.26), { pos: [x, h + 0.75, z], color: C.red })
      b.add('metal', box(0.3, 0.06, 0.3), { pos: [x, h + 1.5, z], color: C.gold })
      b.add('metal', new THREE.ConeGeometry(0.11, 0.3, 4), { pos: [x, h + 1.68, z], rot: [0, Math.PI / 4, 0], color: C.gold })
      b.add('metal', box(0.06, 0.06, 0.5), { pos: [x, h + 1.42, z + sz * 0.28], color: C.gold })
      lantern(b, x, h + 1.08, z + sz * 0.55, 0.9, sz > 0 ? C.apricot : C.ember)
    }
  }
  return b.build('bridge')
}

function paifangRoof(b: GeoBuilder, x: number, y: number, a: number, bd: number, h: number, lift: number, tone: number) {
  b.add('roof', hipRoofGeometry(a, bd, h, lift, 20, 10), { pos: [x, y, 0], color: tone })
  const seg = 20
  for (const sz of [-1, 1]) {
    const pts: Vec3[] = []
    for (let i = 0; i <= seg; i += 1) {
      const u = (i / seg) * 2 - 1
      pts.push([x + u * a, y + lift * Math.pow(Math.abs(u), 3.4), sz * bd])
    }
    b.add('solid', bandAlong(pts, 0.16, [0, 0, sz]), { color: C.roofDark })
    // 筒瓦下沿和滴水；檐下留一道暗朱封檐板。
    b.add('timber', bandAlong(pts.map(([px, py, pz]) => [px, py - .105, pz + .004 * sz]), .084, [0, 0, sz]), { color: C.redDark })
    const tiles = Math.round(a * 10)
    for (let i = 0; i <= tiles; i++) {
      const u = 2 * i / tiles - 1
      const py = y + lift * Math.abs(u) ** 3.4
      const px = x + a * u
      b.add('solid', cyl(.066, .074, .15, 9), { pos: [px, py - .025, sz * (bd - .012)], rot: [sz * Math.PI / 2, 0, 0], color: 0x506672, jitter: .01 })
      b.add('solid', cyl(.039, .047, .018, 8), { pos: [px, py - .025, sz * (bd + .065)], rot: [sz * Math.PI / 2, 0, 0], color: 0x9caa9f, jitter: .01 })
    }
  }
  for (const sx of [-1, 1]) {
    const pts: Vec3[] = []
    for (let i = 0; i <= seg; i += 1) {
      const u = (i / seg) * 2 - 1
      pts.push([x + sx * a, y + lift * Math.pow(Math.abs(u), 3.4), u * bd])
    }
    b.add('solid', bandAlong(pts, 0.16, [sx, 0, 0]), { color: C.roofDark })
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = x + sx * a, cy = y + lift, cz = sz * bd
      // 与 hipRoofGeometry 的庑殿屋面同曲率；正脊至垂脊、翼角连续。
      const ridge: THREE.Vector3[] = []
      for (let i = 10; i >= 0; i--) {
        const t = i / 10
        const dx = a - t * bd, dz = bd * (1 - t)
        const curl = lift * ((dx / a) * (1 - t)) ** 3.4 * Math.max(0, 1 - 2 * t)
        ridge.push(new THREE.Vector3(x + sx * dx, y + h * t ** 1.5 + curl + .044, sz * dz))
      }
      ridge.push(new THREE.Vector3(cx + sx * .16, cy + .18, cz + sz * .12),
        new THREE.Vector3(cx + sx * .30, cy + .41, cz + sz * .21))
      b.add('solid', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ridge), 16, .081, 8, false), { color: 0x3d5259, jitter: 0 })
      const pts = [
        new THREE.Vector3(cx, cy, cz),
        new THREE.Vector3(cx + sx * 0.1, cy + 0.08, cz + sz * 0.1),
        new THREE.Vector3(cx + sx * 0.24, cy + 0.26, cz + sz * 0.18),
        new THREE.Vector3(cx + sx * 0.34, cy + 0.48, cz + sz * 0.24),
      ]
      b.add('metal', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.05, 5, false), { color: C.gold })
      b.add('metal', new THREE.SphereGeometry(0.06, 8, 6), { pos: [cx + sx * 0.34, cy + 0.48, cz + sz * 0.24], color: C.gold })
    }
  }
  const rh = Math.max(0.12, a - bd)
  b.add('solid', box(rh * 2 + 0.4, 0.16, 0.2), { pos: [x, y + h + 0.05, 0], color: C.roofDark })
  b.add('metal', new THREE.SphereGeometry(0.09, 8, 6), { pos: [x - rh, y + h + 0.12, 0], color: C.gold })
  b.add('metal', new THREE.SphereGeometry(0.09, 8, 6), { pos: [x + rh, y + h + 0.12, 0], color: C.gold })
  b.add('metal', new THREE.SphereGeometry(0.11, 10, 8), { pos: [x, y + h + 0.2, 0], color: C.gold })
  b.add('metal', new THREE.SphereGeometry(0.07, 8, 6), { pos: [x, y + h + 0.34, 0], color: C.gold })
}

function plaqueMaterial(chinese = '青山坊', english = 'Azurepeak Ward'): THREE.MeshBasicMaterial | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 336
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
  let previous: boolean | undefined
  // The language switch updates html.lang. Refresh on the next visible frame, without a persistent watcher.
  const draw = () => {
    const en = document.documentElement.lang.startsWith('en')
    if (en === previous) return
    previous = en
    const wood = ctx.createLinearGradient(0, 0, 0, 336)
    wood.addColorStop(0, '#100e0c')
    wood.addColorStop(0.46, '#3e2119')
    wood.addColorStop(1, '#1a1210')
    ctx.fillStyle = wood
    ctx.fillRect(0, 0, 1024, 336)
    for (let i = 0; i < 92; i++) {
      ctx.strokeStyle = i % 3 ? 'rgba(243,175,93,.052)' : 'rgba(0,0,0,.12)'
      ctx.lineWidth = 1 + i % 2
      ctx.beginPath()
      ctx.moveTo(0, i * 4)
      ctx.bezierCurveTo(250, i * 4 + Math.sin(i) * 16, 410, i * 4 - 18, 1024, i * 4 + 5)
      ctx.stroke()
    }
    const gilt = ctx.createLinearGradient(0, 10, 0, 310)
    gilt.addColorStop(0, '#ad762d')
    gilt.addColorStop(.36, '#fff0b3')
    gilt.addColorStop(.68, '#e2b869')
    gilt.addColorStop(1, '#956335')
    ctx.strokeStyle = gilt
    ctx.lineWidth = 6
    ctx.strokeRect(13, 13, 998, 310)
    ctx.lineWidth = 3
    ctx.strokeRect(31, 31, 962, 274)
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      ctx.save()
      ctx.translate(sx < 0 ? 1024 : 0, sy < 0 ? 336 : 0)
      ctx.scale(sx, sy)
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(29, 100)
      ctx.lineTo(66, 100)
      ctx.lineTo(66, 65)
      ctx.lineTo(110, 65)
      ctx.lineTo(110, 29)
      ctx.stroke()
      ctx.restore()
    }
    ctx.fillStyle = '#af3926'
    ctx.fillRect(879, 210, 52, 58)
    ctx.fillStyle = '#ffe4a2'
    ctx.font = 'bold 42px KaiTi, STKaiti, serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('雲', 905, 241)
    ctx.save()
    ctx.fillStyle = gilt
    ctx.shadowColor = '#090503'
    ctx.shadowBlur = 6
    ctx.shadowOffsetY = 8
    if (en) {
      ctx.font = 'bold 104px Georgia, serif'
      ctx.fillText(english, 495, 177, 720)
    } else {
      ctx.font = 'bold 212px KaiTi, STKaiti, Kaiti SC, Noto Serif CJK SC, serif'
      Array.from(chinese).forEach((glyph, i) => ctx.fillText(glyph, 257 + i * 242, 179))
    }
    ctx.restore()
    tex.needsUpdate = true
  }
  draw()
  mat.onBeforeRender = draw
  return mat
}

/** 双柱单间，柱距和柱础半径同时供街道碰撞使用。 */
export const STREET_GATE = { half: 3.35, foot: 0.6 }
export function buildPaifang(materials: WorldMaterials): THREE.Group {
  const b = new GeoBuilder(materials, 8311)
  const { half, foot } = STREET_GATE
  const width = half * 2
  const cols = [-half, half]
  const colH = 4.45
  // 石鼓柱础、朱漆立柱、金箍
  for (const x of cols) {
    const hc = colH
    // 覆盆柱础沿回转剖面收分，最外径严格服从 STREET_GATE 的碰撞半径。
    const footProfile = [[foot, 0], [foot, .08], [.57, .111], [.52, .132], [.51, .17], [.43, .193],
      [.41, .227], [.44, .264], [.462, .307], [.456, .347], [.42, .392], [.368, .413], [.37, .436], [.33, .463], [.267, .463]]
    b.add('ground', new THREE.LatheGeometry(footProfile.map(([r, y]) => new THREE.Vector2(r, y)), 28), { pos: [x, 0, 0], color: C.stone, jitter: .01 })
    b.add('timber', cyl(.263, .302, hc - .43, 32), { pos: [x, hc / 2 + .215, 0], color: 0xb55039, jitter: .008 })
    for (const [y, r] of [[.525, .31], [.66, .306], [3.18, .284], [3.31, .283]]) {
      b.add('metal', cyl(r, r, .039, 24), { pos: [x, y, 0], color: C.gold, jitter: .01 })
    }
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12
      b.add('metal', new THREE.SphereGeometry(.026, 7, 5), { pos: [x + Math.cos(a) * .302, .59, Math.sin(a) * .302], color: C.goldDeep })
    }
    b.add('solid', box(0.66, 0.16, 0.66), { pos: [x, hc - 0.3, 0], color: C.gold })
    b.add('solid', box(0.54, 0.12, 0.54), { pos: [x, hc - 0.17, 0], color: C.teal })
    b.add('solid', box(0.42, 0.12, 0.42), { pos: [x, hc - 0.05, 0], color: C.gold })
  }
  // 通长额枋和短棂格，匾额两侧留空透出山色。
  b.add('solid', box(width + 0.64, 0.36, 0.52), { pos: [0, 4.35, 0], color: C.red })
  for (const y of [4.17, 4.53]) {
    b.add('metal', box(width + 0.69, 0.045, 0.56), { pos: [0, y, 0], color: C.gold })
  }
  b.add('solid', box(width, 0.16, 0.36), { pos: [0, 3.5, 0], color: C.tealDeep })
  // 雀替以柱为根向内托枋，透空云卷与桥栏呼应。
  for (const sign of [-1, 1]) {
    const x = sign * half
    for (const side of [-1, 1]) {
      const points = [[.18, 2.78], [.31, 2.88], [.47, 3.106], [.73, 3.29], [1.1, 3.32], [1.28, 3.43]]
      const curve = new THREE.CatmullRomCurve3(points.map(([dx, y]) => new THREE.Vector3(x - sign * dx, y, side * .118)))
      b.add('solid', new THREE.TubeGeometry(curve, 16, .087, 8), { color: C.tealDeep, jitter: .01 })
      const curl = new THREE.CatmullRomCurve3(Array.from({ length: 22 }, (_, i) => {
        const a = (i / 21) * 2.7 * Math.PI, r = .19 * (1 - i / 28)
        return new THREE.Vector3(x - sign * (.521 + Math.cos(a) * r), 3.237 + Math.sin(a) * r, side * .16)
      }))
      b.add('metal', new THREE.TubeGeometry(curl, 23, .028, 6), { color: C.goldDeep, jitter: .01 })
      for (let i = 0; i < 3; i++) {
        b.add('timber', box(.73 + i * .25, .115, .28), { pos: [x, 3.91 + i * .134, side * (.232 + i * .087)], color: i === 1 ? C.teal : C.red, jitter: .012 })
        for (const edge of [-1, 1]) {
          b.add('solid', box(.195, .123, .35), { pos: [x + edge * (.256 + i * .115), 3.972 + i * .134, side * (.255 + i * .087)], color: i === 1 ? C.red : C.tealDeep })
        }
      }
    }
    for (let j = 0; j < 4; j++) {
      const dx = sign * (1.49 + .421 * j)
      b.add('timber', box(.042, .626, .152), { pos: [dx, 3.873, 0], color: C.wood })
      for (const sy of [-1, 1]) for (const sx of [-1, 1]) {
        b.add('solid', box(.041, .249, .102), { pos: [dx + sx * .085, 3.876 + sy * .091, .001], rot: [0, 0, sx * sy * .75], color: C.tealDeep })
      }
      b.add('metal', box(.109, .109, .186), { pos: [dx, 3.875, 0], rot: [0, 0, Math.PI / 4], color: C.gold })
    }
  }

  // 匾额：深漆底、金框、两面“青山坊”
  b.add('solid', box(2.45, 0.8, 0.62), { pos: [0, 3.95, 0], color: 0x241a16 })
  for (const sz of [-1, 1]) {
    b.add('metal', box(2.55, 0.07, 0.06), { pos: [0, 4.37, sz * 0.33], color: C.gold })
    b.add('metal', box(2.55, 0.07, 0.06), { pos: [0, 3.53, sz * 0.33], color: C.gold })
    b.add('metal', box(0.07, 0.9, 0.06), { pos: [-1.24, 3.95, sz * 0.33], color: C.gold })
    b.add('metal', box(0.07, 0.9, 0.06), { pos: [1.24, 3.95, sz * 0.33], color: C.gold })
  }
  b.add('metal', new THREE.SphereGeometry(0.09, 8, 6), { pos: [0, 3.42, 0], color: C.gold })
  b.add('metal', new THREE.ConeGeometry(0.07, 0.22, 6), { pos: [0, 3.27, 0], rot: [Math.PI, 0, 0], color: C.gold })

  // 檐下通长檩条与悬挑椽尾。
  for (const s of [-1, 1]) {
    b.add('timber', cyl(.092, .092, width + .57, 12), { pos: [0, 4.42, s * .63], rot: [0, 0, Math.PI / 2], color: C.red })
    for (let i = -12; i <= 12; i++) {
      b.add('timber', box(.097, .106, .559), { pos: [i * .285, 4.53 + .4 * Math.abs(i * .285 / 4.18) ** 3.4, s * .843], color: C.wood, jitter: .01 })
    }
  }

  b.add('solid', box(width + 0.4, 0.18, 1.44), { pos: [0, 4.51, 0], color: C.redDark })
  paifangRoof(b, 0, 4.6, half + 0.83, 1.16, 1.28, 0.4, C.roof)
  for (const sx of [-1, 1]) {
    b.add('metal', box(0.05, 0.05, 0.68), { pos: [sx * 1.72, 3.5, 0.28], color: C.gold })
    lantern(b, sx * 1.72, 3.0, 0.54, 0.9, sx > 0 ? C.apricot : C.ember)
  }

  const group = b.build('paifang')
  const mat = plaqueMaterial()
  if (mat) {
    const geo = new THREE.PlaneGeometry(2.2, 0.72)
    for (const sz of [-1, 1]) {
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(0, 3.95, sz * 0.34)
      mesh.rotation.y = sz > 0 ? 0 : Math.PI
      mesh.castShadow = false
      mesh.receiveShadow = false
      mesh.name = 'plaque'
      group.add(mesh)
    }
  }
  return group
}

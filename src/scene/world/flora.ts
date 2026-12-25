import * as THREE from 'three'
import type { WorldMaterials } from './materials'
import { Rng, clamp } from './noise'
import { MeshBuilder, addCard, addTube, createFoliageTextures, QUAD_UV } from './foliage'
import { toonGradient } from './build'

/** 摆放点由主线程给出：scale < 0.75 的松树走远景 LOD */
export type TreeSpot = { x: number; y: number; z: number; scale: number; rot: number; kind: 'pine' | 'pink' | 'white' | 'bamboo' | 'peach' }

interface Template {
  kind: TreeSpot['kind']
  far: boolean
  trunk: THREE.BufferGeometry
  cards: THREE.BufferGeometry
}

interface Anchor {
  p: THREE.Vector3
  dir: THREE.Vector3
  size: number
  inner: boolean
}

interface Palette {
  lit: number
  mid: number
  shade: number
  deep: number
  bark: number
}

const PALETTE: Record<'pink' | 'white' | 'peach', Palette> = {
  pink: { lit: 0xffe3ee, mid: 0xffb2cf, shade: 0xd2759d, deep: 0x9b4c6f, bark: 0x3d2b26 },
  white: { lit: 0xfffdf7, mid: 0xf5e7e9, shade: 0xcbb6c2, deep: 0x968494, bark: 0x41302b },
  peach: { lit: 0xffe9d5, mid: 0xffbe9b, shade: 0xdd8767, deep: 0xa65c47, bark: 0x45302a },
}

const UP = new THREE.Vector3(0, 1, 0)

function mix3(out: THREE.Color, a: THREE.Color, b: THREE.Color, c: THREE.Color, t: number): THREE.Color {
  if (t < 0.5) out.copy(a).lerp(b, t * 2)
  else out.copy(b).lerp(c, (t - 0.5) * 2)
  return out
}

interface GrowCtx {
  mb: MeshBuilder
  rng: Rng
  anchors: Anchor[]
  bark: THREE.Color
  maxDepth: number
  limbs: number
  gnarl: number
  anchorSize: number
}

/** 递归生长：每段沿曲线放样，子枝从父枝上任意位置分出，形成连续分叉 */
function growBranch(ctx: GrowCtx, start: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, depth: number) {
  const { mb, rng } = ctx
  const steps = depth === 0 ? 10 : depth === 1 ? 6 : 4
  const pts: THREE.Vector3[] = [start.clone()]
  const tan: THREE.Vector3[] = [dir.clone().normalize()]
  const d = dir.clone().normalize()
  const gnarl = ctx.gnarl * (depth === 0 ? 0.85 : depth === 1 ? 1.0 : 1.2)
  const lift = depth === 0 ? 0.1 : depth === 1 ? 0.05 : 0.12
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps
    d.x += rng.range(-1, 1) * gnarl
    d.z += rng.range(-1, 1) * gnarl
    d.y += rng.range(-1, 1) * gnarl * 0.55 + lift
    if (depth > 0 && pts[i - 1].y > 5.0) d.y -= 0.24
    if (depth === 0) {
      d.x -= pts[i - 1].x * 0.16
      d.z -= pts[i - 1].z * 0.16
    }
    d.normalize()
    pts.push(pts[i - 1].clone().addScaledVector(d, (length / steps) * (1 - 0.22 * t)))
    tan.push(d.clone())
  }
  const taper = depth === 0 ? 0.56 : depth === 1 ? 0.71 : 0.78
  const radii: number[] = []
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    radii.push(Math.max(0.007, radius * (1 - taper * t) * (1 + 0.09 * Math.sin(t * 7.3 + radius * 41))))
  }
  addTube(mb, pts, radii, ctx.bark, depth * 13 + length, {
    sides: depth === 0 ? 12 : depth === 1 ? 7 : depth === 2 ? 5 : 4,
    moss: depth === 0 ? 0.55 : 0.16,
    ao: depth === 0 ? 1 : 0.4,
  })
  if (depth >= ctx.maxDepth) {
    ctx.anchors.push({ p: pts[steps].clone(), dir: tan[steps].clone(), size: ctx.anchorSize * rng.range(0.85, 1.2), inner: false })
    if (rng.chance(0.55)) {
      const i = rng.int(2, Math.max(2, steps - 1))
      ctx.anchors.push({ p: pts[i].clone(), dir: tan[i].clone(), size: ctx.anchorSize * rng.range(0.5, 0.78), inner: true })
    }
    return
  }
  const kids = depth === 0 ? ctx.limbs : rng.int(2, 3)
  for (let k = 0; k < kids; k += 1) {
    const t = depth === 0 ? 0.4 + ((k + 0.5) / kids) * 0.56 + rng.range(-0.05, 0.05) : rng.range(0.35, 1)
    const i = clamp(Math.round(t * steps), 1, steps)
    const p = pts[i]
    const out = new THREE.Vector3(p.x, 0, p.z)
    if (out.lengthSq() < 0.02) out.set(rng.range(-1, 1), 0.15, rng.range(-1, 1))
    out.normalize()
    if (depth === 0) out.applyAxisAngle(UP, k * 2.4)
    const tang = new THREE.Vector3().crossVectors(out, UP).normalize()
    const childDir = tan[i].clone().multiplyScalar(depth === 0 ? 0.45 : 0.6)
    childDir.addScaledVector(out, depth === 0 ? 0.55 : 0.4)
    childDir.addScaledVector(tang, rng.range(-0.32, 0.32))
    childDir.y += depth === 0 ? 0.29 : 0.31
    childDir.normalize()
    const childLen = length * (depth === 0 ? rng.range(0.66, 0.86) : depth === 1 ? rng.range(0.5, 0.66) : rng.range(0.48, 0.64))
    const childR = Math.max(0.009, radii[i] * rng.range(0.62, 0.8))
    growBranch(ctx, p.clone().addScaledVector(childDir, -childR * 0.7), childDir, childLen, childR, depth + 1)
  }
}

function pickVariant(rng: Rng, inner: boolean): number {
  const r = rng.float()
  if (inner) return r < 0.4 ? 3 : r < 0.82 ? 0 : 2
  if (r < 0.5) return 0
  if (r < 0.7) return 2
  if (r < 0.88) return 1
  return 3
}

/** 花簇：每根末梢挂一坨云团，卡片沿球面外法线铺开，顶亮底暗 */
function placeClusters(cards: MeshBuilder, rng: Rng, anchors: Anchor[], pal: Palette) {
  const lit = new THREE.Color(pal.lit)
  const mid = new THREE.Color(pal.mid)
  const shade = new THREE.Color(pal.shade)
  const deep = new THREE.Color(pal.deep)
  const white = new THREE.Color(0xffffff)
  const c = new THREE.Color()
  for (const a of anchors) {
    const count = rng.int(4, 6)
    const lift = clamp((a.p.y - 1.4) / 4.4, 0, 1)
    for (let i = 0; i < count; i += 1) {
      const theta = rng.range(0, Math.PI * 2)
      const phi = Math.acos(clamp(rng.range(-0.8, 1), -1, 1))
      const dir = new THREE.Vector3(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta))
      dir.addScaledVector(a.dir, 0.8)
      if (dir.y < -0.3) dir.y = -0.3
      dir.normalize()
      const pos = a.p.clone().addScaledVector(dir, a.size * rng.range(0.3, 1.0))
      const nrm = dir.clone().lerp(UP, 0.26).normalize()
      const size = rng.range(1.0, 1.55) * (0.72 + 0.42 * a.size)
      if (pos.y - size * 0.52 < 2.3) continue
      const roll = rng.range(0, Math.PI * 2)
      const variant = pickVariant(rng, a.inner)
      const t = clamp(0.1 + 0.33 * (nrm.y * 0.5 + 0.5) + 0.59 * lift + rng.range(-0.16, 0.14), 0, 1)
      if (variant === 3) {
        c.copy(white).multiplyScalar(0.68 + 0.3 * t)
        addCard(cards, pos, nrm, size * 0.92, roll, QUAD_UV[3], c, 0.34, 1)
      } else {
        mix3(c, shade, mid, lit, t)
        if (a.inner) c.lerp(deep, 0.35)
        addCard(cards, pos, nrm, size, roll, QUAD_UV[variant], c, 0.46, 0.9 + 0.2 * t)
      }
    }
  }
}

function squashY(geo: THREE.BufferGeometry, knee: number, k: number) {
  const pos = geo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i)
    if (y > knee) pos.setY(i, knee + (y - knee) * k)
  }
  pos.needsUpdate = true
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
}

function buildBlossom(seed: number, kind: 'pink' | 'white' | 'peach'): Template {
  const rng = new Rng(seed)
  const pal = PALETTE[kind]
  const mb = new MeshBuilder()
  const cards = new MeshBuilder()
  const anchors: Anchor[] = []
  const ctx: GrowCtx = {
    mb, rng, anchors,
    bark: new THREE.Color(pal.bark),
    maxDepth: 3,
    limbs: rng.int(4, 5),
    gnarl: 0.24,
    anchorSize: 0.95,
  }
  const start = new THREE.Vector3(rng.range(-0.12, 0.12), -0.35, rng.range(-0.12, 0.12))
  const dir = new THREE.Vector3(rng.range(-0.2, 0.2), 1, rng.range(-0.2, 0.2)).normalize()
  growBranch(ctx, start, dir, rng.range(2.8, 3.2), rng.range(0.24, 0.30), 0)
  // 冠心补几团暗花，避免树冠空心
  for (let i = 0; i < 5; i += 1) {
    anchors.push({
      p: new THREE.Vector3(rng.range(-0.7, 0.7), rng.range(2.7, 3.8), rng.range(-0.7, 0.7)),
      dir: UP.clone(),
      size: rng.range(0.55, 0.85),
      inner: true,
    })
  }
  const trunk = mb.build()
  // 冠顶高度归一：只压缩 4.2m 以上的骨架与挂点，卡片尺寸不受影响
  let top = 0
  for (const a of anchors) top = Math.max(top, a.p.y)
  const knee = 4.2
  const k = top > 5.5 ? (5.5 - knee) / (top - knee) : 1
  if (k < 0.99) {
    squashY(trunk, knee, k)
    for (const a of anchors) if (a.p.y > knee) a.p.y = knee + (a.p.y - knee) * k
  }
  placeClusters(cards, rng, anchors, pal)
  const cardGeo = cards.build()
  // 整树统一缩放，把成树高度收进 5.5 - 6.4m
  trunk.computeBoundingBox()
  cardGeo.computeBoundingBox()
  const maxY = Math.max(trunk.boundingBox ? trunk.boundingBox.max.y : 0, cardGeo.boundingBox ? cardGeo.boundingBox.max.y : 0)
  const s = maxY > 6.4 ? 6.4 / maxY : maxY < 5.5 ? Math.min(1.12, 5.6 / maxY) : 1
  if (Math.abs(s - 1) > 0.005) {
    trunk.scale(s, s, s)
    cardGeo.scale(s, s, s)
    trunk.computeBoundingBox()
    trunk.computeBoundingSphere()
    cardGeo.computeBoundingBox()
    cardGeo.computeBoundingSphere()
  }
  return { kind, far: false, trunk, cards: cardGeo }
}

/** 山松：云片状针叶层，越靠下越宽，枝干先横后翘 */
function buildPine(seed: number, far: boolean): Template {
  const rng = new Rng(seed)
  const mb = new MeshBuilder()
  const cards = new MeshBuilder()
  const h = far ? rng.range(6.4, 7.6) : rng.range(7.0, 8.4)
  const maxR = far ? rng.range(1.5, 1.75) : rng.range(1.8, 2.0)
  const bark = new THREE.Color(0x4d3628)
  const steps = far ? 5 : 8
  const pts: THREE.Vector3[] = []
  const radii: number[] = []
  let p = new THREE.Vector3(rng.range(-0.12, 0.12), -0.4, rng.range(-0.12, 0.12))
  const d = new THREE.Vector3(rng.range(-0.14, 0.14), 1, rng.range(-0.14, 0.14)).normalize()
  for (let i = 0; i <= steps; i += 1) {
    pts.push(p.clone())
    radii.push(Math.max(0.03, 0.27 * (1 - 0.82 * (i / steps))))
    d.x += rng.range(-0.12, 0.12) - p.x * 0.06
    d.z += rng.range(-0.12, 0.12) - p.z * 0.06
    d.normalize()
    p = p.clone().addScaledVector(d, (h + 0.4) / steps)
  }
  addTube(mb, pts, radii, bark, seed, { sides: far ? 4 : 6, moss: 0.5 })
  const tiers = far ? 4 : 6
  const tint = new THREE.Color()
  for (let i = 0; i < tiers; i += 1) {
    const t = i / (tiers - 1)
    const y = h * (0.38 + 0.57 * t) + rng.range(-0.22, 0.22)
    const r = maxR * (1 - 0.66 * t) * rng.range(0.88, 1.1)
    const az = rng.range(0, Math.PI * 2) + t * 2.3
    const ti = Math.min(steps, Math.round((0.38 + 0.57 * t) * steps))
    const from = new THREE.Vector3(pts[ti].x * 0.8, y, pts[ti].z * 0.8)
    const reach = r * rng.range(0.2, 0.3)
    const to = new THREE.Vector3(Math.cos(az) * reach, y + rng.range(0.05, 0.28), Math.sin(az) * reach)
    addTube(mb, [from, from.clone().lerp(to, 0.55).add(new THREE.Vector3(0, 0.1, 0)), to], [0.075, 0.05, 0.028], bark, seed + i, { sides: 4, ao: 0.5, moss: 0.2 })
    const n = far ? 5 : rng.int(9, 11)
    for (let k = 0; k < n; k += 1) {
      const a = az + (k / n) * Math.PI * 2 + rng.range(-0.3, 0.3)
      const rr = r * rng.range(0.1, 0.52)
      const nrm = new THREE.Vector3(Math.cos(a) * 0.62, 1, Math.sin(a) * 0.62).normalize()
      const size = (far ? 1.55 : 1.05) * rng.range(0.88, 1.14) * (0.82 + 0.09 * r)
      const lum = 0.78 + 0.3 * t + rng.range(-0.06, 0.06)
      tint.setRGB(lum * 0.94, lum, lum * 1.06)
      const px = to.x + Math.cos(a) * rr
      const pz = to.z + Math.sin(a) * rr
      addCard(cards, new THREE.Vector3(px, y + rng.range(-0.12, 0.26) - rr * 0.1, pz), nrm, size, rng.range(0, 6.283), QUAD_UV[k % 4], tint, 0.2, 1)
      if (!far && k % 3 === 0) {
        const nd = new THREE.Vector3(Math.cos(a) * 0.9, -0.42, Math.sin(a) * 0.9).normalize()
        tint.setRGB(lum * 0.58, lum * 0.66, lum * 0.8)
        addCard(cards, new THREE.Vector3(to.x + Math.cos(a) * r * 0.5, y - 0.18, to.z + Math.sin(a) * r * 0.5), nd, size * 0.8, rng.range(0, 6.283), QUAD_UV[1], tint, 0.18, 1)
      }
    }
  }
  const top = new THREE.Vector3(pts[steps].x, h * 0.95, pts[steps].z)
  const crown = far ? 2 : 4
  for (let i = 0; i < crown; i += 1) {
    const a = rng.range(0, Math.PI * 2)
    tint.setRGB(1.06, 1.1, 1.02)
    addCard(cards, top.clone().add(new THREE.Vector3(Math.cos(a) * 0.24, rng.range(-0.1, 0.32), Math.sin(a) * 0.24)), new THREE.Vector3(Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4).normalize(), 1.15, rng.range(0, 6.283), QUAD_UV[2], tint, 0.22, 1)
  }
  return { kind: 'pine', far, trunk: mb.build(), cards: cards.build() }
}

/** 竹丛：细杆带竹节色环，上部短枝挂叶 */
function buildBamboo(seed: number, far: boolean): Template {
  const rng = new Rng(seed)
  const mb = new MeshBuilder()
  const cards = new MeshBuilder()
  const culm = new THREE.Color(0x7e9956)
  const tint = new THREE.Color()
  const culms = far ? 6 : rng.int(8, 10)
  for (let i = 0; i < culms; i += 1) {
    const a = rng.range(0, Math.PI * 2)
    const rad = rng.range(0, 0.26)
    const bx = Math.cos(a) * rad
    const bz = Math.sin(a) * rad
    const h = rng.range(3.7, 5.5)
    const leanX = Math.cos(a) * rng.range(0.035, 0.13)
    const leanZ = Math.sin(a) * rng.range(0.035, 0.13)
    const n = 8
    const pts: THREE.Vector3[] = []
    const radii: number[] = []
    for (let k = 0; k <= n; k += 1) {
      const t = k / n
      pts.push(new THREE.Vector3(bx + leanX * h * t * t, -0.25 + h * t, bz + leanZ * h * t * t))
      radii.push(0.047 * (1 - 0.64 * t))
    }
    const jointPts: THREE.Vector3[] = [], jointR: number[] = []
    pts.forEach((p, k) => {
      if (k && !far) {
        jointPts.push(p.clone().lerp(pts[k - 1], 0.05), p.clone().lerp(pts[k - 1], 0.027))
        jointR.push(radii[k], radii[k] * 1.18)
      }
      jointPts.push(p); jointR.push(radii[k])
    })
    addTube(mb, jointPts, jointR, culm, seed + i, { sides: far ? 4 : 7, nodeGap: far ? 0 : h / n, streak: 0.52, ao: 0.52, moss: 0.28, wobble: 0.015, twist: 0.015 })
    for (let b = 0; b < 4; b += 1) {
      const bi = Math.round(rng.range(0.55, 0.95) * n)
      const base = pts[bi]
      const ba = rng.range(0, Math.PI * 2)
      const blen = rng.range(0.19, 0.44)
      const tip = base.clone().add(new THREE.Vector3(Math.cos(ba) * blen, blen * 0.35, Math.sin(ba) * blen))
      addTube(mb, [base, base.clone().lerp(tip, 0.6), tip], [0.019, 0.013, 0.008], culm, seed + b, { sides: 3, streak: 0.2, ao: 0, wobble: 0.02 })
      const leaves = far ? 2 : rng.int(2, 4)
      for (let l = 0; l < leaves; l += 1) {
        const la = rng.range(0, Math.PI * 2)
        const nrm = new THREE.Vector3(Math.cos(la), rng.range(0.08, 0.88), Math.sin(la)).normalize()
        const pos = tip.clone().add(new THREE.Vector3(Math.cos(la) * 0.08, rng.range(-0.14, 0.06), Math.sin(la) * 0.08))
        const lum = rng.range(0.7, 1.0)
        tint.setRGB(lum * 1.02, lum, lum * 0.9)
        addCard(cards, pos, nrm, rng.range(0.56, 0.86), rng.range(0, 6.283), QUAD_UV[rng.int(0, 3)], tint, 0.26, 1)
      }
    }
  }
  return { kind: 'bamboo', far, trunk: mb.build(), cards: cards.build() }
}

/* ------------------------------ 材质与风 ------------------------------ */

const CARD_WIND = [
  '#ifdef USE_INSTANCING',
  '  vec3 iOrigin = instanceMatrix[3].xyz;',
  '#else',
  '  vec3 iOrigin = vec3(0.0);',
  '#endif',
  'float floraPhase = iOrigin.x * 0.23 + iOrigin.z * 0.19;',
  'float floraGust = sin(uTime * 0.53 + floraPhase) * 0.62 + sin(uTime * 1.29 + floraPhase * 1.7) * 0.27 + sin(uTime * 2.71 + floraPhase * 3.1) * 0.11;',
  'float floraAmp = uAmp * (0.55 + 0.45 * sin(iOrigin.y * 0.31 + floraPhase));',
  'transformed.x += floraGust * floraAmp;',
  'transformed.z += cos(uTime * 0.47 + floraPhase * 1.4) * floraAmp * 0.85;',
  'float floraFlutter = sin(uTime * 3.3 + transformed.x * 2.4 + transformed.y * 1.9 + floraPhase * 4.7) * floraAmp * 0.55;',
  'transformed += normalize(objectNormal) * floraFlutter;',
].join('\n')

const BARK_WIND = [
  '#ifdef USE_INSTANCING',
  '  vec3 iOrigin = instanceMatrix[3].xyz;',
  '#else',
  '  vec3 iOrigin = vec3(0.0);',
  '#endif',
  'float floraPhase = iOrigin.x * 0.23 + iOrigin.z * 0.19;',
  'float floraGust = sin(uTime * 0.53 + floraPhase) * 0.62 + sin(uTime * 1.29 + floraPhase * 1.7) * 0.27;',
  'float floraH = max(transformed.y, 0.0);',
  'float floraK = floraH * floraH * 0.0055 * uAmp;',
  'transformed.x += floraGust * floraK;',
  'transformed.z += cos(uTime * 0.47 + floraPhase * 1.4) * floraK * 0.8;',
].join('\n')

const RIM_FRAG = [
  '#ifdef USE_COLOR',
  'float floraRim = pow(1.0 - clamp(dot(normalize(normal), normalize(vFloraView)), 0.0, 1.0), 3.0);',
  'gl_FragColor.rgb += diffuseColor.rgb * uRim * floraRim;',
  '#endif',
].join('\n')

function patchToon(mat: THREE.MeshToonMaterial, uTime: { value: number }, amp: number, rim: number, bark: boolean) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime
    shader.uniforms.uAmp = { value: amp }
    shader.uniforms.uRim = { value: rim }
    let vs = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uTime;\nuniform float uAmp;' + (bark ? '' : '\nvarying vec3 vFloraView;'),
    )
    if (!bark) vs = vs.replace('#include <project_vertex>', '#include <project_vertex>\nvFloraView = -mvPosition.xyz;')
    vs = vs.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (bark ? BARK_WIND : CARD_WIND))
    shader.vertexShader = vs
    if (!bark && rim > 0) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uRim;\nvarying vec3 vFloraView;')
        .replace('#include <dithering_fragment>', RIM_FRAG + '\n#include <dithering_fragment>')
    }
  }
  mat.customProgramCacheKey = () => (bark ? 'flora-bark' : rim > 0 ? 'flora-card-rim' : 'flora-card')
}

const VARIANTS: Record<TreeSpot['kind'], number> = { pink: 4, white: 2, peach: 2, pine: 3, bamboo: 2 }

export function buildGrove(materials: WorldMaterials, spots: TreeSpot[]): { group: THREE.Group; update: (time: number) => void } {
  const group = new THREE.Group()
  group.name = 'flora'
  const uTime = { value: 0 }
  const tex = createFoliageTextures(5127)
  const solid = materials.solid as THREE.MeshToonMaterial | undefined
  const ownGradient = !(solid && solid.isMeshToonMaterial && solid.gradientMap)
  const grad = ownGradient ? toonGradient() : (solid as THREE.MeshToonMaterial).gradientMap
  const ownedTex: THREE.Texture[] = [tex.blossom, tex.needle, tex.bamboo]
  if (ownGradient) ownedTex.push(grad as THREE.Texture)
  const ownedMat: THREE.Material[] = []
  const ownedGeo: THREE.BufferGeometry[] = []

  const bark = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: grad })
  const blossom = new THREE.MeshToonMaterial({ color: 0xffffff, map: tex.blossom, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.31, gradientMap: grad })
  const needle = new THREE.MeshToonMaterial({ color: 0xffffff, map: tex.needle, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.34, gradientMap: grad })
  const needleFar = new THREE.MeshToonMaterial({ color: 0xffffff, map: tex.needle, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.22, gradientMap: grad })
  const bamboo = new THREE.MeshToonMaterial({ color: 0xffffff, map: tex.bamboo, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.24, gradientMap: grad })
  patchToon(bark, uTime, 0.42, 0, true)
  patchToon(blossom, uTime, 0.062, 0.15, false)
  patchToon(needle, uTime, 0.05, 0.06, false)
  patchToon(needleFar, uTime, 0.05, 0, false)
  patchToon(bamboo, uTime, 0.085, 0.07, false)
  ownedMat.push(bark, blossom, needle, needleFar, bamboo)

  const cache = new Map<string, Template>()
  const getTemplate = (kind: TreeSpot['kind'], variant: number, far: boolean): Template => {
    const key = kind + ':' + variant + (far ? ':far' : '')
    let tpl = cache.get(key)
    if (!tpl) {
      if (kind === 'pine') tpl = buildPine(1000 + variant * 131 + (far ? 7000 : 0), far)
      else if (kind === 'bamboo') tpl = buildBamboo(2200 + variant * 137, far)
      else tpl = buildBlossom(3300 + variant * 149, kind)
      cache.set(key, tpl)
    }
    return tpl
  }

  const buckets = new Map<Template, { spot: TreeSpot; tint: THREE.Color; sx: number; sy: number; sz: number }[]>()
  const rng = new Rng(9931)
  spots.forEach((spot, index) => {
    const far = (spot.kind === 'pine' || spot.kind === 'bamboo') && spot.scale < 0.75
    const count = far ? (spot.kind === 'bamboo' ? 1 : 2) : VARIANTS[spot.kind]
    const tpl = getTemplate(spot.kind, index % count, far)
    let list = buckets.get(tpl)
    if (!list) {
      list = []
      buckets.set(tpl, list)
    }
    const warm = rng.range(-0.035, 0.04)
    list.push({
      spot,
      tint: new THREE.Color(1 + warm, 1 + rng.range(-0.03, 0.03), 1 - warm * 0.7),
      sx: 1 + rng.range(-0.05, 0.05),
      sy: 1 + rng.range(-0.06, 0.06),
      sz: 1 + rng.range(-0.05, 0.05),
    })
  })

  const dummy = new THREE.Object3D()
  for (const [tpl, list] of buckets) {
    const cardMat = tpl.kind === 'pine' ? (tpl.far ? needleFar : needle) : tpl.kind === 'bamboo' ? bamboo : blossom
    const trunkMesh = new THREE.InstancedMesh(tpl.trunk, bark, list.length)
    const cardMesh = new THREE.InstancedMesh(tpl.cards, cardMat, list.length)
    trunkMesh.name = 'flora-trunk-' + tpl.kind
    cardMesh.name = 'flora-cards-' + tpl.kind
    list.forEach((entry, i) => {
      const s = entry.spot
      dummy.position.set(s.x, s.y - 0.05 * s.scale, s.z)
      dummy.rotation.set(0, s.rot, 0)
      dummy.scale.set(s.scale * entry.sx, s.scale * entry.sy, s.scale * entry.sz)
      dummy.updateMatrix()
      trunkMesh.setMatrixAt(i, dummy.matrix)
      cardMesh.setMatrixAt(i, dummy.matrix)
      trunkMesh.setColorAt(i, entry.tint)
      cardMesh.setColorAt(i, entry.tint)
    })
    for (const mesh of [trunkMesh, cardMesh]) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.computeBoundingSphere()
      mesh.frustumCulled = true
      mesh.castShadow = !tpl.far
      mesh.receiveShadow = true
      group.add(mesh)
    }
    ownedGeo.push(tpl.trunk, tpl.cards)
  }

  group.userData.dispose = () => {
    for (const g of ownedGeo) g.dispose()
    for (const m of ownedMat) m.dispose()
    for (const t of ownedTex) t.dispose()
  }

  return {
    group,
    update: (time: number) => {
      uTime.value = time
    },
  }
}

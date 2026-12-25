import * as THREE from 'three'
import { Rng, clamp, fbm2 } from './noise'

/** 顶点累加器：把上百段枝干 / 叶卡合并成一个索引几何体，一棵树一次 draw call */
export class MeshBuilder {
  private pos: number[] = []
  private nor: number[] = []
  private uvs: number[] = []
  private col: number[] = []
  private idx: number[] = []

  get count(): number {
    return this.pos.length / 3
  }

  vertex(px: number, py: number, pz: number, nx: number, ny: number, nz: number, u: number, v: number, r: number, g: number, b: number): number {
    this.pos.push(px, py, pz)
    this.nor.push(nx, ny, nz)
    this.uvs.push(u, v)
    this.col.push(r, g, b)
    return this.pos.length / 3 - 1
  }

  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d)
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    geo.setIndex(this.idx)
    geo.computeBoundingSphere()
    return geo
  }
}

const UP = new THREE.Vector3(0, 1, 0)

export interface TubeOptions {
  sides?: number
  twist?: number
  wobble?: number
  streak?: number
  ao?: number
  nodeGap?: number
  moss?: number
}

/** 沿曲线放样的锥形圆管：平行移动坐标架保证法线连续，剪影不会断开 */
export function addTube(mb: MeshBuilder, pts: THREE.Vector3[], radii: number[], base: THREE.Color, seed: number, opts: TubeOptions = {}) {
  const rings = pts.length
  if (rings < 2) return
  const sides = Math.max(3, opts.sides ?? 6)
  const tan: THREE.Vector3[] = []
  for (let i = 0; i < rings; i += 1) {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(rings - 1, i + 1)]
    tan.push(new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize())
  }
  const nrm: THREE.Vector3[] = []
  const bin: THREE.Vector3[] = []
  const ref = Math.abs(tan[0].y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP
  nrm.push(new THREE.Vector3().crossVectors(ref, tan[0]).normalize())
  bin.push(new THREE.Vector3().crossVectors(tan[0], nrm[0]).normalize())
  const q = new THREE.Quaternion()
  for (let i = 1; i < rings; i += 1) {
    q.setFromUnitVectors(tan[i - 1], tan[i])
    const n = nrm[i - 1].clone().applyQuaternion(q)
    n.addScaledVector(tan[i], -n.dot(tan[i]))
    if (n.lengthSq() < 1e-6) n.set(1, 0, 0)
    n.normalize()
    nrm.push(n)
    bin.push(new THREE.Vector3().crossVectors(tan[i], n).normalize())
  }
  const first = mb.count
  const streak = opts.streak ?? 1
  const ao = opts.ao ?? 1
  const nodeGap = opts.nodeGap ?? 0
  const wobble = opts.wobble ?? 0.06
  const twist = opts.twist ?? 0.3
  for (let i = 0; i < rings; i += 1) {
    const tw = i * twist + seed * 0.7
    for (let j = 0; j <= sides; j += 1) {
      const a = (j / sides) * Math.PI * 2 + tw
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      const dx = nrm[i].x * ca + bin[i].x * sa
      const dy = nrm[i].y * ca + bin[i].y * sa
      const dz = nrm[i].z * ca + bin[i].z * sa
      const r = radii[i] * (1 + wobble * Math.sin(a * 3 + i * 1.3 + seed))
      const px = pts[i].x + dx * r
      const py = pts[i].y + dy * r
      const pz = pts[i].z + dz * r
      const up = dy * 0.5 + 0.5
      const st = fbm2(ca * 2.6 + seed, py * 1.1 + sa * 1.7, 2)
      let shade = 0.6 + 0.5 * up + (st - 0.5) * 0.32 * streak
      const aoK = 0.72 + 0.28 * clamp(py / 2.4, 0, 1)
      shade *= 1 - (1 - aoK) * ao
      if (nodeGap > 0) {
        const f = ((py / nodeGap) % 1 + 1) % 1
        if (i % 3 === 2) shade *= 1.43
        else if (i % 3 === 1) shade *= 0.65 + f * 0.12
      }
      let r0 = base.r * shade
      let g0 = base.g * shade
      let b0 = base.b * shade
      if (opts.moss) {
        const m = clamp(1 - py / 1.5, 0, 1) * opts.moss * (0.35 + st)
        r0 += (0.085 - r0) * m
        g0 += (0.125 - g0) * m
        b0 += (0.06 - b0) * m
      }
      mb.vertex(px, py, pz, dx, dy, dz, j / sides, py * 0.3, r0, g0, b0)
    }
  }
  const row = sides + 1
  for (let i = 0; i < rings - 1; i += 1) {
    for (let j = 0; j < sides; j += 1) {
      const a = first + i * row + j
      mb.quad(a, a + 1, a + row + 1, a + row)
    }
  }
}

/** 图集四个象限：花团 / 花枝 / 疏花 / 叶簇（针叶、竹叶同构） */
export const QUAD_UV: [number, number, number, number][] = [
  [0.008, 0.508, 0.492, 0.992],
  [0.508, 0.508, 0.992, 0.992],
  [0.008, 0.008, 0.492, 0.492],
  [0.508, 0.008, 0.992, 0.492],
]

const _n = new THREE.Vector3()
const _t = new THREE.Vector3()
const _b = new THREE.Vector3()
const _ref = new THREE.Vector3()

/** 一张微鼓的叶卡：法线向球面外翻，出体积感；顶点色做顶亮底暗 */
export function addCard(mb: MeshBuilder, center: THREE.Vector3, normal: THREE.Vector3, size: number, roll: number, uv: readonly number[], color: THREE.Color, bend: number, lum: number) {
  _n.copy(normal).normalize()
  _ref.set(0, 1, 0)
  if (Math.abs(_n.y) > 0.94) _ref.set(1, 0, 0)
  _t.crossVectors(_ref, _n).normalize().applyAxisAngle(_n, roll)
  _b.crossVectors(_n, _t).normalize()
  const half = size * 0.5
  const steps = 2
  const first = mb.count
  for (let iy = 0; iy <= steps; iy += 1) {
    for (let ix = 0; ix <= steps; ix += 1) {
      const u = (ix / steps) * 2 - 1
      const v = (iy / steps) * 2 - 1
      const z = bend * half * (1 - (u * u + v * v) * 0.55)
      const px = center.x + _t.x * u * half + _b.x * v * half + _n.x * z
      const py = center.y + _t.y * u * half + _b.y * v * half + _n.y * z
      const pz = center.z + _t.z * u * half + _b.z * v * half + _n.z * z
      const k = bend * 2.2
      let nx = _n.x + (_t.x * u + _b.x * v) * k
      let ny = _n.y + (_t.y * u + _b.y * v) * k
      let nz = _n.z + (_t.z * u + _b.z * v) * k
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz)
      const shade = (0.82 + 0.28 * (v * 0.5 + 0.5)) * lum
      mb.vertex(
        px, py, pz, nx * inv, ny * inv, nz * inv,
        uv[0] + (ix / steps) * (uv[2] - uv[0]),
        uv[1] + (iy / steps) * (uv[3] - uv[1]),
        color.r * shade, color.g * shade, color.b * shade,
      )
    }
  }
  const row = steps + 1
  for (let iy = 0; iy < steps; iy += 1) {
    for (let ix = 0; ix < steps; ix += 1) {
      const a = first + iy * row + ix
      mb.quad(a, a + 1, a + 1 + row, a + row)
    }
  }
}

/* ------------------------------ 程序化叶簇图集 ------------------------------ */

function makeCanvas(size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d context unavailable')
  return { canvas, ctx }
}

/** 把颜色外扩进透明像素：消除 mipmap 采到黑边 / 白边的问题 */
function bleed(ctx: CanvasRenderingContext2D, size: number, passes: number) {
  const img = ctx.getImageData(0, 0, size, size)
  let src = new Uint8ClampedArray(img.data)
  for (let p = 0; p < passes; p += 1) {
    const dst = new Uint8ClampedArray(src)
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * 4
        if (src[i + 3] > 6) continue
        let r = 0, g = 0, b = 0, n = 0
        for (let k = 0; k < 4; k += 1) {
          const nx = x + (k === 0 ? -1 : k === 1 ? 1 : 0)
          const ny = y + (k === 2 ? -1 : k === 3 ? 1 : 0)
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue
          const j = (ny * size + nx) * 4
          if (src[j + 3] <= 6) continue
          r += src[j]; g += src[j + 1]; b += src[j + 2]; n += 1
        }
        if (n > 0) {
          dst[i] = r / n; dst[i + 1] = g / n; dst[i + 2] = b / n
        }
      }
    }
    src = dst
  }
  img.data.set(src)
  ctx.putImageData(img, 0, 0)
}

function finish(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function drawLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, wid: number, rng: Rng) {
  const ca = Math.cos(ang)
  const sa = Math.sin(ang)
  const px = -sa
  const py = ca
  const v = 0.09 + rng.float() * 0.91
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.quadraticCurveTo(x + ca * len * 0.45 + px * wid, y + sa * len * 0.45 + py * wid, x + ca * len, y + sa * len)
  ctx.quadraticCurveTo(x + ca * len * 0.45 - px * wid, y + sa * len * 0.45 - py * wid, x, y)
  const leaf = ctx.createLinearGradient(x, y, x + ca * len, y + sa * len)
  leaf.addColorStop(0, '#264935')
  leaf.addColorStop(0.52, 'rgb(' + Math.round(45 + v * 84) + ',' + Math.round(87 + v * 78) + ',' + Math.round(52 + v * 42) + ')')
  leaf.addColorStop(1, '#b2bf67')
  ctx.fillStyle = leaf
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.quadraticCurveTo(x + ca * len * 0.5, y + sa * len * 0.5, x + ca * len * 0.9, y + sa * len * 0.9)
  ctx.strokeStyle = 'rgba(232,244,196,0.5)'
  ctx.lineWidth = Math.max(1, wid * 0.16)
  ctx.stroke()
}

function drawBlossom(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rng: Rng) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rng.range(-Math.PI, Math.PI))
  ctx.scale(r, r * rng.range(0.58, 1))
  const petal = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1)
  petal.addColorStop(0, '#ce7068')
  petal.addColorStop(0.47, rng.pick(['#fac7cf', '#f8e4df', '#ebc6cf']))
  petal.addColorStop(1, '#fffdf0')
  for (let i = 0; i < 5; i++) {
    ctx.rotate(Math.PI * 0.4)
    ctx.beginPath(); ctx.moveTo(0, 0)
    ctx.bezierCurveTo(-0.67, -0.44, -0.53, -1.19, 0, -0.92)
    ctx.bezierCurveTo(0.44, -1.17, 0.65, -0.51, 0, 0)
    ctx.fillStyle = petal; ctx.fill()
    ctx.strokeStyle = 'rgba(140,45,39,0.52)'
    ctx.lineWidth = 0.033; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0.08, -0.44); ctx.stroke()
    ctx.fillStyle = '#ffc35d'
    ctx.beginPath(); ctx.arc(0.08, -0.44, 0.074, 0, 6.29); ctx.fill()
  }
  ctx.restore()
}

function drawBlossoms(ctx: CanvasRenderingContext2D, s: number, variant: number, rng: Rng) {
  const cx = s * 0.5
  const cy = s * 0.5
  const R = s * 0.45
  if (variant === 3) {
    for (let i = 0; i < 44; i += 1) {
      const a = rng.range(0, Math.PI * 2)
      const rr = R * Math.sqrt(rng.float()) * 0.67
      drawLeaf(ctx, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, rng.range(0, Math.PI * 2), s * rng.range(0.1, 0.17), s * rng.range(0.026, 0.044), rng)
    }
    return
  }
  if (variant === 1) {
    ctx.beginPath()
    ctx.moveTo(cx - R * 0.55, cy + R * 0.62)
    ctx.quadraticCurveTo(cx - R * 0.05, cy + R * 0.12, cx + R * 0.62, cy - R * 0.5)
    ctx.strokeStyle = 'rgb(88,62,52)'
    ctx.lineWidth = s * 0.013
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx + R * 0.02, cy + R * 0.06)
    ctx.quadraticCurveTo(cx + R * 0.2, cy - R * 0.34, cx + R * 0.06, cy - R * 0.66)
    ctx.stroke()
  }
  const count = variant === 2 ? 65 : variant === 1 ? 53 : 123
  for (let i = 0; i < count; i += 1) {
    let x = cx
    let y = cy
    if (variant === 1) {
      const t = rng.float()
      x = cx - R * 0.55 + t * R * 1.2 + rng.range(-0.1, 0.1) * R
      y = cy + R * 0.62 - t * R * 1.12 + rng.range(-0.12, 0.12) * R
    } else {
      const a = rng.range(0, Math.PI * 2)
      const rr = R * Math.sqrt(rng.float()) * 0.9
      x = cx + Math.cos(a) * rr
      y = cy + Math.sin(a) * rr
    }
    drawBlossom(ctx, x, y, s * rng.range(0.024, 0.048), rng)
  }
}

function drawNeedles(ctx: CanvasRenderingContext2D, s: number, variant: number, rng: Rng) {
  const cx = s * 0.5
  const baseY = s * (variant === 1 ? 0.62 : 0.72)
  const R = s * 0.44
  ctx.beginPath()
  ctx.ellipse(cx, baseY, R * 0.3, R * 0.19, 0, 0, Math.PI * 2)
  ctx.fillStyle = 'rgb(32,54,38)'
  ctx.fill()
  const count = variant === 3 ? 130 : variant === 2 ? 64 : 92
  const spread = variant === 3 ? 1.5 : 1.18
  for (let i = 0; i < count; i += 1) {
    const a = -Math.PI / 2 + rng.range(-spread, spread)
    const len = R * rng.range(0.42, 1.0)
    const droop = variant === 1 ? rng.range(0.25, 0.62) : rng.range(0.02, 0.26)
    const ex = cx + Math.cos(a) * len
    const ey = baseY + Math.sin(a) * len * 0.85 + len * droop * 0.8
    const mx = cx + Math.cos(a) * len * 0.55
    const my = baseY + Math.sin(a) * len * 0.55 - len * 0.09
    const g = rng.float()
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * R * 0.1, baseY + Math.sin(a) * R * 0.1)
    ctx.quadraticCurveTo(mx, my, ex, ey)
    ctx.strokeStyle = 'rgb(' + Math.round(52 + g * 96) + ',' + Math.round(82 + g * 86) + ',' + Math.round(44 + g * 40) + ')'
    ctx.lineWidth = rng.range(s * 0.0045, s * 0.0095)
    ctx.lineCap = 'round'
    ctx.stroke()
  }
}

function drawBamboo(ctx: CanvasRenderingContext2D, s: number, variant: number, rng: Rng) {
  const count = variant === 3 ? 7 : variant === 1 ? 5 : 4
  const cx = s * 0.5
  const cy = s * (variant === 1 ? 0.54 : 0.61)
  for (let i = 0; i < count; i += 1) {
    const ang = -Math.PI * 0.5 + (i - (count - 1) / 2) * rng.range(0.34, 0.5) + rng.range(-0.12, 0.12)
    const len = s * rng.range(0.29, 0.41)
    const wid = s * rng.range(0.044, 0.069)
    drawLeaf(ctx, cx + rng.range(-0.1, 0.1) * s, cy + rng.range(-0.07, 0.07) * s, ang, len, wid, rng)
  }
}

function makeAtlas(size: number, seed: number, draw: (ctx: CanvasRenderingContext2D, s: number, variant: number, rng: Rng) => void): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(size)
  const half = size / 2
  for (let v = 0; v < 4; v += 1) {
    ctx.save()
    ctx.translate((v % 2) * half, Math.floor(v / 2) * half)
    ctx.beginPath(); ctx.rect(6, 6, half - 12, half - 12); ctx.clip()
    draw(ctx, half, v, new Rng(seed + v * 977))
    ctx.restore()
  }
  bleed(ctx, size, 2)
  return finish(canvas)
}

export interface FoliageTextures {
  blossom: THREE.CanvasTexture
  needle: THREE.CanvasTexture
  bamboo: THREE.CanvasTexture
}

export function createFoliageTextures(seed: number): FoliageTextures {
  return {
    blossom: makeAtlas(1024, seed + 11, drawBlossoms),
    needle: makeAtlas(1024, seed + 29, drawNeedles),
    bamboo: makeAtlas(512, seed + 47, drawBamboo),
  }
}

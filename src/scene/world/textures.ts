import * as THREE from 'three'
import { fbm2, noise2, Rng } from './noise'

function makeCanvas(size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  return { canvas, ctx: canvas.getContext('2d')! }
}

function finish(canvas: HTMLCanvasElement, repeat: number | [number, number] = 1, srgb = true) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  const r = typeof repeat === 'number' ? [repeat, repeat] : repeat
  tex.repeat.set(r[0], r[1])
  tex.anisotropy = 8
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** 筒瓦：沿坡向的圆管状筒瓦 + 横向瓦垄。uv.x 沿檐口方向，uv.y 沿坡向。 */
export function roofTileTexture(rng: Rng): THREE.Texture {
  const size = 512
  const { canvas, ctx } = makeCanvas(size)
  const rows = 14
  const cols = 22
  ctx.fillStyle = '#43474d'
  ctx.fillRect(0, 0, size, size)
  const cw = size / cols
  for (let c = 0; c < cols; c += 1) {
    const x = c * cw
    const grad = ctx.createLinearGradient(x, 0, x + cw, 0)
    const jitter = rng.range(-0.05, 0.05)
    // 中性灰：屋顶颜色全部交给顶点色去染，才能一街十色而不脏
    grad.addColorStop(0, '#3c4046')
    grad.addColorStop(0.18 + jitter, '#767b82')
    grad.addColorStop(0.5, '#b9bdc2')
    grad.addColorStop(0.82 + jitter, '#6d7278')
    grad.addColorStop(1, '#33373c')
    ctx.fillStyle = grad
    ctx.fillRect(x, 0, cw, size)
  }
  const ch = size / rows
  for (let r = 0; r < rows; r += 1) {
    const y = r * ch
    const grad = ctx.createLinearGradient(0, y, 0, y + ch)
    grad.addColorStop(0, 'rgba(255,255,255,0.20)')
    grad.addColorStop(0.12, 'rgba(0,0,0,0.02)')
    grad.addColorStop(0.85, 'rgba(0,0,0,0.16)')
    grad.addColorStop(1, 'rgba(0,0,0,0.55)')
    ctx.fillStyle = grad
    ctx.fillRect(0, y, size, ch)
  }
  for (let i = 0; i < 2600; i += 1) {
    const a = rng.range(0.02, 0.1)
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(180,200,210,' + a + ')' : 'rgba(10,16,20,' + a + ')'
    ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(1, 3), rng.range(1, 4))
  }
  return finish(canvas, 1)
}

/** 灰泥墙：只画暖白底与灰浆斑驳。返潮由 jadeSurface 按世界高度处理，避免每块墙、每层楼都长出水线。 */
export function plasterTexture(rng: Rng): THREE.Texture {
  const size = 256
  const { canvas, ctx } = makeCanvas(size)
  ctx.fillStyle = '#efe4cd'
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 900; i += 1) {
    const a = rng.range(0.02, 0.07)
    ctx.fillStyle = rng.chance(0.6) ? 'rgba(198,182,152,' + a + ')' : 'rgba(255,250,235,' + a * 0.8 + ')'
    const w = rng.range(6, 44)
    ctx.fillRect(rng.range(0, size), rng.range(0, size), w, rng.range(2, 10))
  }
  return finish(canvas, 1)
}

/** 木纹：竖向纹理，用于立柱、梁、栏杆 */
export function woodTexture(rng: Rng): THREE.Texture {
  const size = 256
  const { canvas, ctx } = makeCanvas(size)
  ctx.fillStyle = '#8a6642'
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 240; i += 1) {
    const x = rng.range(0, size)
    const w = rng.range(1, 5)
    const a = rng.range(0.06, 0.22)
    ctx.fillStyle = rng.chance(0.65) ? 'rgba(74,48,28,' + a + ')' : 'rgba(206,170,124,' + a + ')'
    ctx.fillRect(x, 0, w, size)
  }
  for (let i = 0; i < 34; i += 1) {
    const x = rng.range(0, size)
    const y = rng.range(0, size)
    const r = rng.range(2, 6)
    ctx.strokeStyle = 'rgba(58,36,20,0.45)'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * rng.range(1.6, 2.6), 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  return finish(canvas, 1)
}

/** 石板路：不规则青石板 + 缝隙苔色 */
export function stoneTexture(rng: Rng): THREE.Texture {
  const size = 512
  const { canvas, ctx } = makeCanvas(size)
  ctx.fillStyle = '#4d4f4c'
  ctx.fillRect(0, 0, size, size)
  const cells = 6
  const cw = size / cells
  for (let gy = 0; gy < cells; gy += 1) {
    for (let gx = 0; gx < cells; gx += 1) {
      const cx = gx * cw + rng.range(2, 6)
      const cy = gy * cw + rng.range(2, 6)
      const w = cw - rng.range(5, 12)
      const h = cw - rng.range(5, 12)
      const base = rng.range(0.62, 0.9)
      const light = Math.round(150 * base)
      ctx.fillStyle = 'rgb(' + (light + 16) + ',' + (light + 14) + ',' + (light + 6) + ')'
      ctx.beginPath()
      const jx = () => rng.range(-3, 3)
      ctx.moveTo(cx + jx(), cy + jx())
      ctx.lineTo(cx + w + jx(), cy + jx())
      ctx.lineTo(cx + w + jx(), cy + h + jx())
      ctx.lineTo(cx + jx(), cy + h + jx())
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = 'rgba(30,34,30,0.5)'
      ctx.lineWidth = 2
      ctx.stroke()
    }
  }
  for (let i = 0; i < 1200; i += 1) {
    const a = rng.range(0.03, 0.12)
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(90,120,70,' + a + ')' : 'rgba(20,26,24,' + a + ')'
    ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(2, 8), rng.range(2, 6))
  }
  return finish(canvas, 1)
}

/** 布幔 / 招牌底布：底色 + 云纹 + 边饰 */
export function clothTexture(rng: Rng, base = '#b8352f', ink = '#f5e6c8'): THREE.Texture {
  const size = 256
  const { canvas, ctx } = makeCanvas(size)
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)
  ctx.strokeStyle = ink
  ctx.globalAlpha = 0.85
  ctx.lineWidth = 3
  for (let i = 0; i < 5; i += 1) {
    const y = 30 + i * 44
    ctx.beginPath()
    ctx.moveTo(14, y)
    ctx.bezierCurveTo(70, y - 22, 120, y + 22, 240, y - 6)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(60 + i * 24, y + 6, 9, 0, Math.PI * 1.4)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  ctx.fillStyle = ink
  ctx.fillRect(0, 0, size, 8)
  ctx.fillRect(0, size - 8, size, 8)
  for (let i = 0; i < 500; i += 1) {
    ctx.fillStyle = 'rgba(0,0,0,' + rng.range(0.02, 0.07) + ')'
    ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(1, 4), rng.range(1, 4))
  }
  return finish(canvas, 1)
}

/** 宣纸 / 灯笼罩面：纤维质感，透光用 emissive */
export function paperTexture(rng: Rng): THREE.Texture {
  const size = 256
  const { canvas, ctx } = makeCanvas(size)
  ctx.fillStyle = '#f6e2c0'
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 1800; i += 1) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(196,160,110,' + rng.range(0.03, 0.1) + ')' : 'rgba(255,248,232,' + rng.range(0.03, 0.1) + ')'
    ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(3, 14), 1)
  }
  return finish(canvas, 1)
}

/** 柔和光斑：灯晕、雾团、萤火通用 */
export function glowSprite(inner = [255, 236, 190], outer = [255, 180, 90]) {
  const size = 128
  const { canvas, ctx } = makeCanvas(size)
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(' + inner[0] + ',' + inner[1] + ',' + inner[2] + ',1)')
  grad.addColorStop(0.35, 'rgba(' + inner[0] + ',' + inner[1] + ',' + inner[2] + ',0.55)')
  grad.addColorStop(1, 'rgba(' + outer[0] + ',' + outer[1] + ',' + outer[2] + ',0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  return finish(canvas, 1)
}

/** 花瓣精灵：一片带渐变的桃瓣 */
export function petalSprite() {
  const size = 64
  const { canvas, ctx } = makeCanvas(size)
  ctx.clearRect(0, 0, size, size)
  const grad = ctx.createLinearGradient(0, 8, size, size - 8)
  grad.addColorStop(0, 'rgba(255,252,250,1)')
  grad.addColorStop(0.45, 'rgba(255,206,222,1)')
  grad.addColorStop(1, 'rgba(244,150,186,1)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.ellipse(size / 2, size / 2, size * 0.42, size * 0.26, Math.PI / 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(220,120,160,0.5)'
  ctx.lineWidth = 1.5
  ctx.stroke()
  return finish(canvas, 1)
}

/** 径向柔雾：云海与山谷雾气 */
export function mistSprite() {
  const size = 256
  const { canvas, ctx } = makeCanvas(size)
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255,255,255,0.85)')
  grad.addColorStop(0.42, 'rgba(255,255,255,0.36)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 90; i += 1) {
    const a = 0.05 + noise2(i * 3.1, i * 1.7) * 0.12
    ctx.fillStyle = 'rgba(255,255,255,' + a + ')'
    const r = 14 + fbm2(i * 2.3, 5.1, 3) * 46
    const x = size / 2 + (fbm2(i * 1.7, 9.3, 3) - 0.5) * size * 0.8
    const y = size / 2 + (fbm2(i * 4.1, 3.3, 3) - 0.5) * size * 0.7
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  return finish(canvas, 1)
}

export interface WorldTextures {
  roofTile: THREE.Texture
  plaster: THREE.Texture
  wood: THREE.Texture
  stone: THREE.Texture
  clothRed: THREE.Texture
  clothTeal: THREE.Texture
  paper: THREE.Texture
  glow: THREE.Texture
  petal: THREE.Texture
  mist: THREE.Texture
}

export function createTextures(seed = 20260501): WorldTextures {
  const rng = new Rng(seed)
  return {
    roofTile: roofTileTexture(rng),
    plaster: plasterTexture(rng),
    wood: woodTexture(rng),
    stone: stoneTexture(rng),
    clothRed: clothTexture(rng, '#b8352f', '#f5e6c8'),
    clothTeal: clothTexture(rng, '#1f6d70', '#e8f0e0'),
    paper: paperTexture(rng),
    glow: glowSprite(),
    petal: petalSprite(),
    mist: mistSprite(),
  }
}

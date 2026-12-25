import * as THREE from 'three'
import type { WorldMaterials } from './materials'

/** 匾额 / 招幌 / 绣帘 / 竹帘共用一张 512×256 画布；每店仍只有一次招牌绘制。 */
const FONT = '"KaiTi","STKaiti","Kaiti SC","Songti SC","SimSun",serif'
const CW = 512
const CH = 256
const MIN_FONT = 40

export interface UVRect { u0: number; v0: number; u1: number; v1: number }

const rect = (x: number, y: number, w: number, h: number): UVRect => ({ u0: x / CW, v0: 1 - (y + h) / CH, u1: (x + w) / CW, v1: 1 - y / CH })
export const SIGN_UV: { plate: UVRect; banner: UVRect; silk: UVRect; blind: UVRect } = {
  plate: rect(8, 8, 496, 120),
  banner: rect(408, 136, 88, 112),
  silk: rect(12, 136, 174, 112),
  blind: rect(196, 136, 204, 112),
}

export interface SignStyle { plate: string; plateDark: string; gold: string; goldDark: string; cloth: string; ink: string; wear: number }

/** 旧版传进来的是 Fg / Hb / Mu 等英文缩写；牌面只留行当汉字，不把缩写印到中式店面上。 */
const TRADE: Record<string, string> = {
  fg: '器', hb: '药', mu: '茶', ga: '膳', tr: '武', bd: '宿', st: '祠', tk: '榜', au: '拍', mk: '市', wk: '工', sh: '肆',
  restaurant: '膳', tea: '茶', pharmacy: '药', workshop: '工', stage: '戏', shop: '肆', stall: '市',
}
function cjkName(name: string, glyph: string): string {
  // 保留所有商号和自定义名字；英文客户端未提供中文名时只题行当，不伪造店名。
  const chinese = name.match(/[\u3400-\u9fff]+/g)?.join('')
  if (chinese) return chinese
  return cjkGlyph(glyph) === '肆' ? '市肆' : cjkGlyph(glyph) + '坊'
}
function cjkGlyph(glyph: string): string {
  const g = (glyph || '').trim()
  if (/[\u3400-\u9fff]/.test(g)) return g.slice(0, 1)
  return TRADE[g.toLowerCase()] ?? TRADE[g.slice(0, 2).toLowerCase()] ?? '肆'
}
function hashText(text: string) { let h = 2166136261; for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0 }
function seeded(seed: number) { let a = seed >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296 } }
function platePath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath()
}
function cloudFret(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.7; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(x - s, y); ctx.lineTo(x - s * 0.32, y); ctx.quadraticCurveTo(x, y, x, y + s * 0.62)
  ctx.quadraticCurveTo(x, y + s * 0.15, x + s * 0.5, y + s * 0.15); ctx.quadraticCurveTo(x + s, y + s * 0.15, x + s, y - s * 0.46)
  ctx.moveTo(x - s * 0.66, y - s * 0.34); ctx.quadraticCurveTo(x - s * 0.25, y - s * 0.34, x - s * 0.08, y - s * 0.65)
  ctx.stroke(); ctx.restore()
}
function goldText(ctx: CanvasRenderingContext2D, line: string, cx: number, cy: number, fs: number, st: SignStyle, spacing = 0) {
  const chars = Array.from(line), widths = chars.map(c => ctx.measureText(c).width), total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1)
  const scale = Math.min(1, 400 / total)
  ctx.save(); ctx.translate(cx, cy); ctx.scale(scale, 1); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  let x = -total / 2
  chars.forEach((c, i) => {
    const px = x + widths[i] / 2; x += widths[i] + spacing
    ctx.fillStyle = 'rgba(8,4,2,0.78)'; ctx.fillText(c, px + 1.8, 3.6)
    ctx.fillStyle = st.goldDark; ctx.fillText(c, px + 0.8, 1.7)
    const g = ctx.createLinearGradient(0, -fs * 0.56, 0, fs * 0.56)
    g.addColorStop(0, '#fff4cf'); g.addColorStop(0.33, st.gold); g.addColorStop(0.67, st.gold); g.addColorStop(1, '#7b5721')
    ctx.fillStyle = g; ctx.fillText(c, px, 0)
    ctx.strokeStyle = 'rgba(255,246,214,0.24)'; ctx.lineWidth = 0.8; ctx.strokeText(c, px, -0.7)
  })
  ctx.restore()
}

/** 匾额：老漆木底、织纹暗花、回纹云角、描金楷字、朱砂小印。 */
function drawPlate(ctx: CanvasRenderingContext2D, name: string, st: SignStyle, rand: () => number) {
  const x = 8, y = 8, w = 496, h = 120
  const grad = ctx.createLinearGradient(0, y, 0, y + h)
  grad.addColorStop(0, st.plate); grad.addColorStop(0.48, st.plateDark); grad.addColorStop(1, '#120b07')
  platePath(ctx, x, y, w, h, 8); ctx.fillStyle = grad; ctx.fill()
  ctx.save(); platePath(ctx, x, y, w, h, 8); ctx.clip()
  for (let i = 0; i < 54; i += 1) {
    const yy = y + rand() * h
    ctx.fillStyle = rand() < 0.52 ? 'rgba(255,222,164,' + (0.012 + rand() * 0.036).toFixed(3) + ')' : 'rgba(0,0,0,' + (0.04 + rand() * 0.09).toFixed(3) + ')'
    ctx.fillRect(x, yy, w, 0.6 + rand() * 1.8)
  }
  ctx.strokeStyle = 'rgba(208,162,90,0.09)'; ctx.lineWidth = 1
  for (let i = -6; i < 16; i += 1) {
    ctx.beginPath(); ctx.moveTo(x + i * 38, y); ctx.lineTo(x + i * 38 + 74, y + h); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(x + i * 38 + 74, y); ctx.lineTo(x + i * 38, y + h); ctx.stroke()
  }
  const gloss = ctx.createLinearGradient(x, y, x + w * 0.65, y + h)
  gloss.addColorStop(0, 'rgba(255,244,213,0.13)'); gloss.addColorStop(0.38, 'rgba(255,244,213,0.025)'); gloss.addColorStop(1, 'rgba(255,244,213,0)')
  ctx.fillStyle = gloss; ctx.fillRect(x, y, w, h); ctx.restore()

  ctx.strokeStyle = st.goldDark; ctx.lineWidth = 8; platePath(ctx, x + 4, y + 4, w - 8, h - 8, 7); ctx.stroke()
  ctx.strokeStyle = st.gold; ctx.lineWidth = 2.4; platePath(ctx, x + 11, y + 11, w - 22, h - 22, 5); ctx.stroke()
  ctx.strokeStyle = 'rgba(255,236,190,0.47)'; ctx.lineWidth = 1; platePath(ctx, x + 15, y + 15, w - 30, h - 30, 4); ctx.stroke()
  ctx.strokeStyle = st.gold; ctx.lineWidth = 1.4; platePath(ctx, x + 21, y + 21, w - 42, h - 42, 4); ctx.stroke()
  for (const cx of [x + 28, x + w - 28]) for (const cy of [y + 28, y + h - 28]) {
    const sx = cx < x + w / 2 ? 1 : -1, sy = cy < y + h / 2 ? 1 : -1
    cloudFret(ctx, cx, cy, 10, st.gold)
    ctx.fillStyle = st.gold; ctx.beginPath(); ctx.arc(cx - sx * 13, cy - sy * 13, 2.2, 0, 6.3); ctx.fill()
  }
  const raw = (name.trim() || '灵市').replace(/\s+/g, ' ')
  const hasCJK = /[\u3400-\u9fff]/.test(raw)
  if (hasCJK) {
    const chars = Array.from(raw.replace(/\s+/g, '')).slice(0, 7)
    const fs = chars.length <= 2 ? 78 : chars.length === 3 ? 76 : chars.length === 4 ? 72 : chars.length === 5 ? 65 : 54
    ctx.font = '700 ' + fs + 'px ' + FONT
    goldText(ctx, chars.join(''), x + 242, y + h / 2 + 3, fs, st, chars.length <= 4 ? 12 : 5)
  } else {
    const words = raw.split(' ').filter(Boolean); let lines = [raw], fs = 82
    const measure = (n: number, line: string) => { ctx.font = '700 ' + n + 'px ' + FONT; return ctx.measureText(line).width }
    let maxW = measure(fs, raw), fitX = Math.min(1, 396 / maxW)
    if (fs * fitX < 48 && words.length > 1) {
      let split = 1, best = Infinity
      for (let i = 1; i < words.length; i += 1) { const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length); if (d < best) { best = d; split = i } }
      lines = [words.slice(0, split).join(' '), words.slice(split).join(' ')]; fs = 52
      maxW = Math.max(...lines.map(line => measure(fs, line))); fitX = Math.min(1, 396 / maxW)
    }
    if (fs * fitX < MIN_FONT) { fs = MIN_FONT; maxW = Math.max(...lines.map(line => measure(fs, line))); fitX = Math.min(1, 396 / maxW) }
    ctx.save(); ctx.translate(x + 42 + 198, y + h / 2 + 2); ctx.scale(fitX, 1); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    lines.forEach((line, i) => {
      const ty = (i - (lines.length - 1) / 2) * fs * 0.58
      ctx.fillStyle = 'rgba(12,6,3,0.72)'; ctx.fillText(line, 1.5, ty + 3.5)
      const g = ctx.createLinearGradient(0, ty - fs * 0.55, 0, ty + fs * 0.55)
      g.addColorStop(0, '#fff7d8'); g.addColorStop(0.4, st.gold); g.addColorStop(0.62, st.gold); g.addColorStop(1, '#7d5a24')
      ctx.fillStyle = g; ctx.fillText(line, 0, ty)
    }); ctx.restore()
  }
  // 朱文小印，只用几何篆线，不是英文字母。
  const sx0 = x + w - 34, sy0 = y + h - 38
  ctx.fillStyle = '#9e3027'; platePath(ctx, sx0 - 11, sy0 - 11, 22, 22, 3); ctx.fill()
  ctx.strokeStyle = 'rgba(255,224,194,0.8)'; ctx.lineWidth = 1.2; ctx.strokeRect(sx0 - 7, sy0 - 7, 14, 14)
  ctx.beginPath(); ctx.moveTo(sx0 - 4, sy0 - 4); ctx.lineTo(sx0 + 4, sy0 - 4); ctx.lineTo(sx0 + 4, sy0 + 1); ctx.lineTo(sx0 - 1, sy0 + 1); ctx.moveTo(sx0 - 4, sy0 + 4); ctx.lineTo(sx0 + 4, sy0 + 4); ctx.stroke()
  if (st.wear > 0.02) {
    ctx.save(); platePath(ctx, x, y, w, h, 8); ctx.clip()
    ctx.fillStyle = 'rgba(120,104,78,' + (0.08 + st.wear * 0.25).toFixed(3) + ')'; ctx.fillRect(x, y, w, h)
    ctx.strokeStyle = 'rgba(20,12,8,' + (0.25 + st.wear * 0.4).toFixed(3) + ')'; ctx.lineWidth = 1.2
    for (let i = 0; i < 6; i += 1) { const px = x + 28 + rand() * (w - 56); ctx.beginPath(); ctx.moveTo(px, y + 4); ctx.lineTo(px + rand() * 24 - 12, y + 32 + rand() * 70); ctx.stroke() }
    ctx.restore()
  }
}

/** 竖幌：行当单字，云头压边、束腰收底、双线绣框。 */
function drawBanner(ctx: CanvasRenderingContext2D, glyph: string, st: SignStyle, rand: () => number) {
  const x = 408, y = 136, w = 88, h = 112
  const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, st.cloth); g.addColorStop(0.5, st.cloth); g.addColorStop(1, '#1c0f0a')
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h)
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.globalAlpha = 0.22
  for (let i = 0; i < 34; i += 1) { ctx.fillStyle = rand() < 0.5 ? '#fff1cd' : '#160d08'; ctx.fillRect(x, y + rand() * h, w, 0.65 + rand()) }
  ctx.globalAlpha = 1; ctx.restore()
  ctx.strokeStyle = st.ink; ctx.lineWidth = 3; ctx.strokeRect(x + 4.5, y + 4.5, w - 9, h - 9)
  ctx.strokeStyle = st.gold; ctx.lineWidth = 1.1; ctx.strokeRect(x + 9, y + 9, w - 18, h - 18)
  for (const cx of [x + w / 2, x + 17, x + w - 17]) { ctx.fillStyle = st.gold; ctx.beginPath(); ctx.arc(cx, y + 15, 2.2, 0, 6.3); ctx.fill() }
  cloudFret(ctx, x + w / 2, y + 38, 9, st.gold)
  ctx.font = '700 58px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  const token = cjkGlyph(glyph)
  ctx.fillStyle = 'rgba(18,8,4,0.55)'; ctx.fillText(token, x + w / 2 + 1.6, y + h / 2 + 5)
  ctx.fillStyle = st.ink; ctx.fillText(token, x + w / 2, y + h / 2 + 2)
  ctx.strokeStyle = st.gold; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x + 22, y + h - 23); ctx.lineTo(x + w - 22, y + h - 23); ctx.stroke()
  for (let i = 0; i < 7; i += 1) { ctx.fillStyle = st.gold; ctx.fillRect(x + 14 + i * 9, y + h - 15, 2, 8 + (i % 2) * 2) }
  if (st.wear > 0.2) { ctx.fillStyle = 'rgba(120,104,78,' + (st.wear * 0.28).toFixed(3) + ')'; ctx.fillRect(x, y, w, h) }
}

/** 绣帘：云纹团花、海水江崖边和双道金线，随帘面褶皱受光。 */
function drawSilk(ctx: CanvasRenderingContext2D, st: SignStyle, rand: () => number) {
  const x = 12, y = 136, w = 388, h = 112
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
  const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, st.cloth); g.addColorStop(0.65, st.cloth); g.addColorStop(1, '#21120d')
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h)
  ctx.globalAlpha = 0.16; ctx.strokeStyle = '#ffe2a8'; ctx.lineWidth = 1
  for (let i = -12; i < 40; i += 1) { ctx.beginPath(); ctx.moveTo(x + i * 12, y); ctx.lineTo(x + i * 12 + 22, y + h); ctx.stroke() }
  ctx.globalAlpha = 1
  for (let k = 0; k < 5; k += 1) {
    const cx = x + 46 + k * 76, cy = y + 39 + (k % 2) * 6
    ctx.strokeStyle = 'rgba(242,210,148,0.78)'; ctx.lineWidth = 1.5
    for (const r of [15, 22]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.3); ctx.stroke() }
    for (let j = 0; j < 6; j += 1) { const a = j * 1.047; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11, 4, 0, 6.3); ctx.stroke() }
    ctx.fillStyle = 'rgba(242,210,148,0.85)'; ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, 6.3); ctx.fill()
  }
  ctx.fillStyle = 'rgba(15,9,7,0.5)'; ctx.fillRect(x, y + h - 25, w, 25)
  ctx.strokeStyle = st.gold; ctx.lineWidth = 2.2
  for (let i = 0; i < 8; i += 1) { const px = x + i * 54; ctx.beginPath(); ctx.arc(px + 20, y + h - 24, 14, Math.PI, 0); ctx.stroke() }
  ctx.strokeStyle = st.gold; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(x, y + 8); ctx.lineTo(x + w, y + 8); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(x, y + h - 27); ctx.lineTo(x + w, y + h - 27); ctx.stroke()
  for (let i = 0; i < 12; i += 1) { ctx.fillStyle = st.gold; ctx.fillRect(x + 10 + i * 33 + rand() * 3, y + h - 9, 2.5, 8) }
  ctx.restore()
}

/** 竹帘：密排篾丝、双股棕绳、上下素锦包边和一枚小玉牌。 */
function drawBlind(ctx: CanvasRenderingContext2D, st: SignStyle) {
  const x = 12, y = 136, w = 388, h = 112
  ctx.fillStyle = '#9c7b4f'; ctx.fillRect(x, y, w, h)
  for (let i = 0; i < 22; i += 1) {
    const yy = y + i * 5.1, gr = ctx.createLinearGradient(0, yy, 0, yy + 5)
    gr.addColorStop(0, i % 3 === 0 ? '#b39161' : '#a38354'); gr.addColorStop(0.48, '#c3a374'); gr.addColorStop(0.72, '#9a794e'); gr.addColorStop(1, '#6e5435')
    ctx.fillStyle = gr; ctx.fillRect(x, yy, w, 4.8)
    ctx.fillStyle = 'rgba(48,30,16,0.3)'; ctx.fillRect(x, yy + 4.6, w, 0.8)
  }
  for (let i = 0; i < 5; i += 1) { ctx.fillStyle = 'rgba(70,42,23,0.72)'; ctx.fillRect(x + 26 + i * 82, y, 2.2, h); ctx.fillStyle = 'rgba(230,205,156,0.45)'; ctx.fillRect(x + 28.5 + i * 82, y, 1.2, h) }
  for (const yy of [y, y + h - 11]) { ctx.fillStyle = '#4b2b20'; ctx.fillRect(x, yy, w, 11); ctx.fillStyle = st.gold; ctx.fillRect(x, yy + 3.5, w, 1.1); ctx.fillRect(x, yy + 7.2, w, 1.1) }
  for (let i = 0; i < 6; i += 1) {
    const cx = x + 38 + i * 63
    ctx.fillStyle = '#314b43'; ctx.beginPath(); ctx.arc(cx, y + 51, 8.5, 0, 6.3); ctx.fill()
    ctx.strokeStyle = st.gold; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(cx, y + 51, 8.5, 0, 6.3); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(cx - 4, y + 51); ctx.lineTo(cx, y + 46); ctx.lineTo(cx + 4, y + 51); ctx.lineTo(cx, y + 56); ctx.closePath(); ctx.stroke()
  }
}

/** 城门匾额图集：一张 512x256 画布竖排若干块横匾，返回材质与每块匾的 UV 区间（自上而下） */
export function createPlaqueAtlas(materials: WorldMaterials, texts: string[], st: SignStyle): { material: THREE.MeshToonMaterial; rects: UVRect[] } {
  const canvas = document.createElement('canvas'); canvas.width = CW; canvas.height = CH
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Sign canvas unavailable')
  ctx.clearRect(0, 0, CW, CH)
  const n = Math.max(1, texts.length), band = Math.floor(CH / n), rects: UVRect[] = []
  texts.forEach((text, i) => {
    const y0 = i * band + 4, h = band - 8
    ctx.save(); ctx.translate(0, y0); ctx.scale(1, h / 120); ctx.translate(0, -8)
    drawPlate(ctx, text, st, seeded(hashText(text + '|' + i))); ctx.restore()
    rects.push({ u0: 8 / CW, v0: 1 - (y0 + h) / CH, u1: 504 / CW, v1: 1 - y0 / CH })
  })
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true
  const solid = materials.solid as THREE.MeshToonMaterial | undefined
  const gradientMap = solid && solid.isMeshToonMaterial ? solid.gradientMap : null
  const mat = new THREE.MeshToonMaterial({ map: tex, gradientMap: gradientMap ?? null, color: 0xffffff, side: THREE.DoubleSide, emissive: new THREE.Color(0x2a1b0c) })
  mat.name = 'gate-plaque'
  return { material: mat, rects }
}

export function createSignMaterial(materials: WorldMaterials, name: string, glyph: string, st: SignStyle): THREE.MeshToonMaterial {
  const canvas = document.createElement('canvas'); canvas.width = CW; canvas.height = CH
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Sign canvas unavailable')
  ctx.clearRect(0, 0, CW, CH)
  const rand = seeded(hashText(name + glyph))
  drawPlate(ctx, cjkName(name, glyph), st, rand)
  drawBanner(ctx, glyph, st, rand)
  ctx.save(); ctx.translate(12, 0); ctx.scale(174 / 388, 1); ctx.translate(-12, 0)
  drawSilk(ctx, st, rand)
  ctx.restore()
  ctx.save(); ctx.translate(196, 0); ctx.scale(204 / 388, 1); ctx.translate(-12, 0)
  drawBlind(ctx, st)
  ctx.restore()
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true
  const solid = materials.solid as THREE.MeshToonMaterial | undefined
  const gradientMap = solid && solid.isMeshToonMaterial ? solid.gradientMap : null
  const mat = new THREE.MeshToonMaterial({ map: tex, gradientMap: gradientMap ?? null, color: 0xffffff, side: THREE.DoubleSide, emissive: new THREE.Color(0x2a1b0c) })
  mat.name = 'shop-sign'
  return mat
}

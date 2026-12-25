import * as THREE from 'three'
import { appearanceOf } from '../data/appearance'
import { dressActor } from './actor-rig'
import { attachArmorToActor, attachArtifactToActor, createArtifact, disposeEvidenceObject, type ArtifactModel, type PortraitMember } from './evidence-artifacts'

export interface TravelStageOptions {
  host: HTMLElement
  members: PortraitMember[]
  departing?: boolean
  /** Called once if the live stage can no longer draw (for example, a lost GL context). */
  onStateChange?: (state: 'fallback') => void
}

export interface TravelStage {
  setMembers: (members: PortraitMember[], departing?: boolean) => void
  capture: (title: string, subtitle: string) => string
  dispose: () => void
}

export type PortraitStatus = 'present' | 'fallen' | 'departed'

export function portraitStatus(member: PortraitMember, departing: boolean): PortraitStatus {
  return member.fallen ? 'fallen' : departing ? 'departed' : 'present'
}

const SERIF = '"Noto Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", SimSun, Georgia, serif'
const CAMERA_Y = 1.18
const CAMERA_Z = 7.4
const LOOK_Y = 1.06
const FOCUS_Z = 0.5
const CAMERA_SPAN = 6.9
const STILL_TIME = 0.6
const JPEG_LIMIT = 400 * 1024 - 1

function font(weight: number, size: number) {
  return weight + ' ' + size + 'px ' + SERIF
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.min(radius, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function trackedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, tracking: number) {
  const previous = ctx.textAlign
  ctx.textAlign = 'left'
  let cursor = x
  for (const ch of Array.from(text)) {
    ctx.fillText(ch, cursor, y)
    cursor += ctx.measureText(ch).width + tracking
  }
  ctx.textAlign = previous
}

function centeredTracked(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, tracking: number) {
  let width = 0
  for (const ch of Array.from(text)) width += ctx.measureText(ch).width + tracking
  width -= tracking
  trackedText(ctx, text, cx - width / 2, y, tracking)
}

function fitSize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startSize: number, minSize: number, weight: number) {
  let size = Math.round(startSize)
  while (size > minSize) {
    ctx.font = font(weight, size)
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 2
  }
  size = Math.max(Math.round(minSize), size)
  ctx.font = font(weight, size)
  return size
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  const isCjk = (ch: string) => {
    const code = ch.codePointAt(0) ?? 0
    return (code >= 0x2e80 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff)
  }
  for (const paragraph of String(text).replace(/\r/g, '').split('\n')) {
    if (!paragraph.trim()) { lines.push(''); continue }
    const tokens: string[] = []
    let cluster = ''
    for (const ch of Array.from(paragraph)) {
      if (isCjk(ch)) { if (cluster) { tokens.push(cluster); cluster = '' } tokens.push(ch) }
      else if (/\s/.test(ch)) { if (cluster) { tokens.push(cluster); cluster = '' } tokens.push(ch) }
      else cluster += ch
    }
    if (cluster) tokens.push(cluster)
    let line = ''
    const appendToken = (token: string) => {
      if (!line && !token.trim()) return
      if (ctx.measureText(line + token).width <= maxWidth) { line += token; return }
      if (line) { lines.push(line.trimEnd()); line = '' }
      if (!token.trim()) return
      if (ctx.measureText(token).width <= maxWidth) { line = token; return }
      let fragment = ''
      for (const ch of Array.from(token)) {
        if (fragment && ctx.measureText(fragment + ch).width > maxWidth) { lines.push(fragment); fragment = ch }
        else fragment += ch
      }
      line = fragment
    }
    for (const token of tokens) appendToken(token)
    if (line) lines.push(line.trimEnd())
  }
  return lines.length ? lines : ['']
}

function wrapFitted(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startSize: number, minSize: number, maxLines: number, weight: number) {
  let size = Math.round(startSize)
  const minimum = Math.round(minSize)
  for (;;) {
    ctx.font = font(weight, size)
    const lines = wrapLines(ctx, text, maxWidth)
    if (lines.length <= maxLines || size <= minimum) return { lines, size, leading: size * 1.28 }
    size = Math.max(minimum, size - 2)
  }
}

function makeGlowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.22, 'rgba(255,255,255,.62)')
  gradient.addColorStop(0.52, 'rgba(255,255,255,.18)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 256, 256)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function makePavingTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  let seed = 0x9e3779b9
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
  ctx.fillStyle = '#17242b'
  ctx.fillRect(0, 0, 512, 512)
  const rows = 5, rowH = 512 / rows
  for (let row = 0; row < rows; row += 1) {
    let x = row % 2 ? -74 : -18
    while (x < 512) {
      const width = 82 + random() * 84
      const tone = 48 + Math.floor(random() * 22)
      ctx.fillStyle = 'rgb(' + (tone - 5) + ',' + (tone + 8) + ',' + (tone + 14) + ')'
      ctx.fillRect(x + 2, row * rowH + 2, width - 4, rowH - 4)
      const shade = ctx.createLinearGradient(x, row * rowH, x + width, row * rowH + rowH)
      shade.addColorStop(0, 'rgba(209,224,222,.055)')
      shade.addColorStop(0.5, 'rgba(209,224,222,0)')
      shade.addColorStop(1, 'rgba(0,8,14,.12)')
      ctx.fillStyle = shade
      ctx.fillRect(x + 2, row * rowH + 2, width - 4, rowH - 4)
      ctx.fillStyle = 'rgba(190,208,205,.07)'
      ctx.fillRect(x + 3, row * rowH + 3, width - 6, 1)
      x += width
    }
    ctx.fillStyle = 'rgba(5,13,18,.72)'
    ctx.fillRect(0, row * rowH - 1, 512, 3)
  }
  for (let i = 0; i < 850; i += 1) {
    const px = random() * 512, py = random() * 512, a = 0.025 + random() * 0.065
    ctx.fillStyle = random() > 0.84 ? 'rgba(122,151,128,' + a + ')' : 'rgba(206,223,221,' + a + ')'
    ctx.fillRect(px, py, 1 + random() * 2.4, 1 + random() * 1.2)
  }
  for (let i = 0; i < 16; i += 1) {
    const px = random() * 512, py = random() * 512, r = 12 + random() * 28
    const moss = ctx.createRadialGradient(px, py, 0, px, py, r)
    moss.addColorStop(0, 'rgba(57,83,60,.26)')
    moss.addColorStop(1, 'rgba(57,83,60,0)')
    ctx.fillStyle = moss
    ctx.fillRect(px - r, py - r, r * 2, r * 2)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function makeWoodTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  ctx.fillStyle = '#624333'
  ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 120; i += 1) {
    const px = (i * 73 + 19) % 256
    const width = i % 5 === 0 ? 2.2 : 0.7 + (i % 3) * 0.35
    ctx.strokeStyle = i % 4 === 0 ? 'rgba(31,19,15,.25)' : 'rgba(218,173,131,.105)'
    ctx.lineWidth = width
    ctx.beginPath()
    for (let y = -8; y <= 264; y += 12) {
      const sway = Math.sin(y * 0.031 + i * 1.71) * (2.2 + (i % 7) * 0.3)
      if (y === -8) ctx.moveTo(px + sway, y)
      else ctx.lineTo(px + sway, y)
    }
    ctx.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function makePaperTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256; canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  const glow = ctx.createLinearGradient(0, 0, 0, 128)
  glow.addColorStop(0, '#c98d50'); glow.addColorStop(0.36, '#ffda98');
  glow.addColorStop(0.68, '#f5bd73'); glow.addColorStop(1, '#9f623b')
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 256, 128)
  for (let x = 8; x < 256; x += 20) {
    ctx.fillStyle = 'rgba(87,39,24,.25)'; ctx.fillRect(x, 0, 2, 128)
    ctx.fillStyle = 'rgba(255,233,185,.18)'; ctx.fillRect(x + 2, 0, 1, 128)
  }
  for (let i = 0; i < 90; i += 1) {
    const px = (i * 53 + 7) % 256, py = (i * 29 + 3) % 128
    ctx.fillStyle = i % 3 === 0 ? 'rgba(116,62,32,.16)' : 'rgba(255,239,201,.15)'
    ctx.fillRect(px, py, 2 + i % 4, 1 + i % 2)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.anisotropy = 4
  return texture
}

function makeWindowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  const glow = ctx.createRadialGradient(130, 146, 8, 130, 146, 178)
  glow.addColorStop(0, '#ffe5a8'); glow.addColorStop(0.45, '#efb86c');
  glow.addColorStop(0.9, '#ad7040'); glow.addColorStop(1, '#7c4d30')
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 256, 256)
  ctx.globalAlpha = 0.08; ctx.fillStyle = '#4d2c1d'
  for (let i = 0; i < 22; i += 1) ctx.fillRect((i * 47) % 256, 0, 1 + i % 3, 256)
  ctx.globalAlpha = 1
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function makePlaqueTexture(main: string, sub: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024; canvas.height = 352
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  const ground = ctx.createLinearGradient(0, 0, 0, 352)
  ground.addColorStop(0, '#16343b'); ground.addColorStop(0.52, '#0b212a'); ground.addColorStop(1, '#08171e')
  ctx.fillStyle = ground; ctx.fillRect(0, 0, 1024, 352)
  ctx.strokeStyle = '#caa063'; ctx.lineWidth = 10; ctx.strokeRect(17, 17, 990, 318)
  ctx.strokeStyle = 'rgba(229,191,125,.36)'; ctx.lineWidth = 2; ctx.strokeRect(34, 34, 956, 284)
  ctx.fillStyle = '#e7c484'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 6
  ctx.font = font(700, 172)
  centeredTracked(ctx, main, 512, 147, main.length <= 3 ? 44 : 20)
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0
  ctx.fillStyle = 'rgba(217,178,113,.88)'; ctx.font = font(500, 29)
  centeredTracked(ctx, sub, 512, 298, 8)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8
  return texture
}

function makeBannerTexture(glyph: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 256; canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  const ground = ctx.createLinearGradient(0, 0, 0, 512)
  ground.addColorStop(0, '#8c392f'); ground.addColorStop(0.5, '#682823'); ground.addColorStop(1, '#461b1c')
  ctx.fillStyle = ground; ctx.fillRect(0, 0, 256, 512)
  ctx.strokeStyle = 'rgba(223,177,104,.75)'; ctx.lineWidth = 5; ctx.strokeRect(14, 14, 228, 484)
  ctx.strokeStyle = 'rgba(223,177,104,.3)'; ctx.lineWidth = 2; ctx.strokeRect(27, 27, 202, 458)
  ctx.fillStyle = '#e7c180'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.font = font(700, 160); ctx.fillText(glyph, 128, 260)
  ctx.font = font(500, 25); centeredTracked(ctx, '青芜', 128, 62, 8)
  centeredTracked(ctx, '佳酿', 128, 452, 7)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8
  return texture
}

function makeNameplateTexture(name: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 160
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  const ground = ctx.createLinearGradient(0, 0, 0, 160)
  ground.addColorStop(0, '#2e211c'); ground.addColorStop(1, '#17191b')
  ctx.fillStyle = ground; ctx.fillRect(0, 0, 512, 160)
  ctx.strokeStyle = 'rgba(220,173,103,.7)'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, 496, 144)
  const display = name.trim() || '无名旅人'
  ctx.fillStyle = '#f1dfc1'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  const size = fitSize(ctx, display, 430, 58, 25, 500)
  ctx.font = font(500, size)
  ctx.fillText(display, 256, size > 40 ? 61 : 69, 444)
  ctx.fillStyle = 'rgba(216,175,112,.9)'; ctx.font = font(500, 23)
  ctx.fillText('留灯 · IN MEMORIAM', 256, 128)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8
  return texture
}

interface RosterCell { lines: string[]; status: string }
interface RosterLayout {
  cols: number; rows: number; cellW: number; nameSize: number; nameLineHeight: number;
  statusSize: number; statusLineHeight: number; statusGap: number; rowGap: number;
  rowHeight: number; maxNameLines: number; blockHeight: number; hasStatus: boolean;
  cells: RosterCell[]; empty: boolean
}
interface InscriptionLayout {
  scale: number; padX: number; padTop: number; padBottom: number; footerHeight: number;
  titleLines: string[]; titleSize: number; titleLineHeight: number;
  subtitleLines: string[]; subtitleSize: number; subtitleLineHeight: number;
  gapTitleSubtitle: number; gapBeforeDivider: number; gapAfterDivider: number; dividerHeight: number;
  roster: RosterLayout
}

function rosterStatusText(status: PortraitStatus) {
  return status === 'fallen' ? '留灯 · IN MEMORIAM' : status === 'departed' ? '远行 · ON THE ROAD' : ''
}

function layoutRoster(ctx: CanvasRenderingContext2D, width: number, members: PortraitMember[], departing: boolean, s: number): RosterLayout {
  const n = members.length
  const empty: RosterLayout = { cols: 1, rows: 0, cellW: width, nameSize: Math.round(20 * s), nameLineHeight: 28, statusSize: 12, statusLineHeight: 18, statusGap: 0, rowGap: 0, rowHeight: 0, maxNameLines: 1, blockHeight: Math.round(42 * s), hasStatus: false, cells: [], empty: true }
  if (!n) return empty
  const names = members.map(member => member.name.trim() || '无名旅人')
  const statuses = members.map(member => rosterStatusText(portraitStatus(member, departing)))
  const hasStatus = statuses.some(Boolean)
  const minimum = Math.max(12, Math.round(15 * s))
  const maximum = Math.round(30 * s)
  const tryColumns = (cols: number, allowedLines: number) => {
    const cellW = width / cols
    const textWidth = Math.max(28, cellW - Math.round(22 * s))
    for (let size = maximum; size >= minimum; size -= 1) {
      ctx.font = font(500, size)
      const wrapped = names.map(name => wrapLines(ctx, name, textWidth))
      const most = Math.max(...wrapped.map(lines => lines.length))
      if (most <= allowedLines) return { cols, size, wrapped, most, cellW }
    }
    return null
  }
  let chosen = tryColumns(n <= 6 ? n : Math.ceil(n / 2), 1)
  if (!chosen && n > 2) chosen = tryColumns(Math.ceil(n / 2), 2)
  if (!chosen) {
    const cols = n <= 2 ? n : Math.ceil(n / 2)
    const cellW = width / cols
    const textWidth = Math.max(20, cellW - Math.round(22 * s))
    ctx.font = font(500, minimum)
    const wrapped = names.map(name => wrapLines(ctx, name, textWidth))
    chosen = { cols, size: minimum, wrapped, most: Math.max(...wrapped.map(lines => lines.length)), cellW }
  }
  const nameLineHeight = Math.round(chosen.size * 1.28)
  const statusSize = Math.max(10, Math.round(13.5 * s))
  const statusLineHeight = hasStatus ? Math.round(statusSize * 1.52) : 0
  const statusGap = hasStatus ? Math.round(4 * s) : 0
  const rows = Math.ceil(n / chosen.cols)
  const rowGap = Math.round(12 * s)
  const rowHeight = chosen.most * nameLineHeight + statusGap + statusLineHeight
  return {
    cols: chosen.cols, rows, cellW: chosen.cellW, nameSize: chosen.size, nameLineHeight,
    statusSize, statusLineHeight, statusGap, rowGap, rowHeight, maxNameLines: chosen.most,
    blockHeight: rows * rowHeight + (rows - 1) * rowGap, hasStatus,
    cells: chosen.wrapped.map((lines, i) => ({ lines, status: statuses[i] })), empty: false,
  }
}

function measureInscription(ctx: CanvasRenderingContext2D, width: number, title: string, subtitle: string, members: PortraitMember[], departing: boolean): InscriptionLayout {
  const s = Math.min(1.04, Math.max(0.68, width / 1440))
  const cleanTitle = (title || '').trim() || '仙途留影 · A Travel Portrait'
  const cleanSubtitle = (subtitle || '').trim()
  const padX = Math.round(56 * s)
  const contentW = width - padX * 2
  const titleFit = wrapFitted(ctx, cleanTitle, contentW, Math.round(58 * s), Math.round(32 * s), 2, 600)
  const subtitleFit = cleanSubtitle ? wrapFitted(ctx, cleanSubtitle, contentW, Math.round(24 * s), Math.round(15 * s), 2, 400) : { lines: [] as string[], size: 0, leading: 0 }
  const roster = layoutRoster(ctx, contentW, members, departing, s)
  const padTop = Math.round(26 * s), padBottom = Math.round(28 * s)
  const gapTitleSubtitle = Math.round(5 * s)
  const gapBeforeDivider = Math.round(22 * s)
  const dividerHeight = Math.max(1, Math.round(1.4 * s))
  const gapAfterDivider = Math.round(18 * s)
  const titleLineHeight = Math.round(titleFit.leading)
  const subtitleLineHeight = Math.round(subtitleFit.leading)
  let footerHeight = padTop + titleFit.lines.length * titleLineHeight
  if (subtitleFit.lines.length) footerHeight += gapTitleSubtitle + subtitleFit.lines.length * subtitleLineHeight
  footerHeight += gapBeforeDivider + dividerHeight + gapAfterDivider + roster.blockHeight + padBottom
  return { scale: s, padX, padTop, padBottom, footerHeight, titleLines: titleFit.lines, titleSize: titleFit.size, titleLineHeight, subtitleLines: subtitleFit.lines, subtitleSize: subtitleFit.size, subtitleLineHeight, gapTitleSubtitle, gapBeforeDivider, gapAfterDivider, dividerHeight, roster }
}

function drawSeal(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, s: number) {
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 8 * s; ctx.shadowOffsetY = 2 * s
  roundedRect(ctx, x, y, size, size, size * 0.11)
  ctx.fillStyle = '#943f32'; ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.strokeStyle = 'rgba(246,209,147,.8)'; ctx.lineWidth = Math.max(1, 1.2 * s); ctx.stroke()
  ctx.fillStyle = '#f5dfb6'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.font = font(600, Math.max(12, Math.round(size * 0.32)))
  ctx.fillText('青', x + size / 2, y + size * 0.3)
  ctx.fillText('芜', x + size / 2, y + size * 0.68)
  ctx.restore()
}

function drawTravelWatermark(ctx: CanvasRenderingContext2D, width: number, imageHeight: number) {
  const s = Math.min(1.04, Math.max(0.68, width / 1440))
  const topHeight = Math.min(imageHeight * 0.2, Math.round(160 * s))
  const shade = ctx.createLinearGradient(0, 0, 0, topHeight)
  shade.addColorStop(0, 'rgba(4,13,20,.66)'); shade.addColorStop(0.58, 'rgba(4,13,20,.24)'); shade.addColorStop(1, 'rgba(4,13,20,0)')
  ctx.save(); ctx.fillStyle = shade; ctx.fillRect(0, 0, width, topHeight)
  const padX = Math.round(32 * s), top = Math.round(25 * s), seal = Math.round(43 * s)
  drawSeal(ctx, padX, top, seal, s)
  const x = padX + seal + Math.round(13 * s)
  ctx.textAlign = 'left'; ctx.textBaseline = 'top'
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 7 * s; ctx.shadowOffsetY = 2 * s
  ctx.fillStyle = 'rgba(247,232,203,.96)'; ctx.font = font(600, Math.max(13, Math.round(21 * s)))
  ctx.fillText('青芜酒馆 · 仙途留影', x, top + 1 * s)
  ctx.fillStyle = 'rgba(231,193,132,.9)'; ctx.font = font(500, Math.max(9, Math.round(11 * s)))
  trackedText(ctx, 'QINGWU TAVERN · A TRAVEL PORTRAIT', x, top + Math.round(27 * s), Math.max(1, Math.round(1.6 * s)))
  ctx.restore()
}

function drawTravelFooter(ctx: CanvasRenderingContext2D, width: number, top: number, layout: InscriptionLayout) {
  const { scale: s, padX, roster } = layout
  ctx.save()
  const ground = ctx.createLinearGradient(0, top, 0, top + layout.footerHeight)
  ground.addColorStop(0, '#0a1d26'); ground.addColorStop(0.45, '#081922'); ground.addColorStop(1, '#06141c')
  ctx.fillStyle = ground; ctx.fillRect(0, top, width, layout.footerHeight)
  const bloom = ctx.createRadialGradient(width * 0.15, top + layout.footerHeight * 0.3, 0, width * 0.15, top + layout.footerHeight * 0.3, width * 0.5)
  bloom.addColorStop(0, 'rgba(60,120,123,.14)'); bloom.addColorStop(1, 'rgba(60,120,123,0)')
  ctx.fillStyle = bloom; ctx.fillRect(0, top, width, layout.footerHeight)
  ctx.fillStyle = 'rgba(225,182,109,.7)'; ctx.fillRect(0, top, width, Math.max(1, Math.round(1.3 * s)))
  ctx.textBaseline = 'top'; ctx.textAlign = 'left'
  ctx.fillStyle = '#f1e2c7'; ctx.font = font(600, layout.titleSize)
  let cursor = top + layout.padTop
  for (const line of layout.titleLines) { ctx.fillText(line, padX, cursor); cursor += layout.titleLineHeight }
  if (layout.subtitleLines.length) {
    cursor += layout.gapTitleSubtitle
    ctx.fillStyle = '#d7b987'; ctx.font = font(400, layout.subtitleSize)
    for (const line of layout.subtitleLines) { ctx.fillText(line, padX, cursor); cursor += layout.subtitleLineHeight }
  }
  const dividerY = cursor + layout.gapBeforeDivider
  const rule = ctx.createLinearGradient(padX, 0, width - padX, 0)
  rule.addColorStop(0, 'rgba(222,179,106,.65)'); rule.addColorStop(0.6, 'rgba(222,179,106,.22)'); rule.addColorStop(1, 'rgba(222,179,106,.5)')
  ctx.fillStyle = rule; ctx.fillRect(padX, dividerY, width - padX * 2, layout.dividerHeight)
  const midY = dividerY + layout.dividerHeight / 2
  ctx.save(); ctx.translate(width / 2, midY); ctx.rotate(Math.PI / 4)
  ctx.fillStyle = '#d9b06d'; ctx.fillRect(-3.2 * s, -3.2 * s, 6.4 * s, 6.4 * s); ctx.restore()
  const rosterTop = dividerY + layout.dividerHeight + layout.gapAfterDivider
  if (roster.empty) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'
    ctx.fillStyle = 'rgba(181,195,189,.82)'; ctx.font = font(400, roster.nameSize)
    ctx.fillText('门前清影，静候来客 · The gate is quiet tonight', width / 2, rosterTop + (roster.blockHeight - roster.nameSize * 1.3) / 2)
  } else {
    const n = roster.cells.length
    for (let row = 0; row < roster.rows; row += 1) {
      const count = Math.min(roster.cols, n - row * roster.cols)
      const rowWidth = count * roster.cellW
      const startX = padX + (width - padX * 2 - rowWidth) / 2
      const y = rosterTop + row * (roster.rowHeight + roster.rowGap)
      for (let column = 0; column < count; column += 1) {
        const cell = roster.cells[row * roster.cols + column]
        const center = startX + roster.cellW * (column + 0.5)
        ctx.textAlign = 'center'; ctx.textBaseline = 'top'
        ctx.fillStyle = '#f5ecdc'; ctx.font = font(500, roster.nameSize)
        cell.lines.forEach((line, i) => ctx.fillText(line, center, y + i * roster.nameLineHeight, roster.cellW - 8 * s))
        if (cell.status) {
          ctx.fillStyle = '#d2ac72'; ctx.font = font(500, roster.statusSize)
          ctx.fillText(cell.status, center, y + roster.maxNameLines * roster.nameLineHeight + roster.statusGap, roster.cellW - 8 * s)
        }
      }
    }
  }
  ctx.restore()
}

function paintInscription(ctx: CanvasRenderingContext2D, width: number, renderHeight: number, layout: InscriptionLayout) {
  drawTravelWatermark(ctx, width, renderHeight)
  drawTravelFooter(ctx, width, renderHeight, layout)
}

type RoofOptions = { width: number; depth: number; ridgeY: number; eaveY: number; lift: number; ridgeColor: number; eaveColor: number; cornerColor: number; seed: number }

function buildEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const flickers: { light: THREE.PointLight; base: number; phase: number; speed: number; amount: number }[] = []
  const mists: { mesh: THREE.Mesh; x: number; distance: number; phase: number; speed: number }[] = []
  const glowTex = makeGlowTexture()
  const pavingTex = makePavingTexture()
  const woodTex = makeWoodTexture()
  const paperTex = makePaperTexture()
  const windowTex = makeWindowTexture()
  const plaqueTex = makePlaqueTexture('青芜酒馆', 'QINGWU TAVERN')
  const bannerTex = makeBannerTexture('酒')
  const unitBox = new THREE.BoxGeometry(1, 1, 1)
  const unitPlane = new THREE.PlaneGeometry(1, 1)
  const unitSphere = new THREE.SphereGeometry(1, 20, 14)
  const icoGeo = new THREE.IcosahedronGeometry(1, 1)
  const stone = new THREE.MeshStandardMaterial({ color: 0x4a5e68, roughness: 0.86, metalness: 0.04 })
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0x263b45, roughness: 0.9, metalness: 0.04 })
  const stoneEdge = new THREE.MeshStandardMaterial({ color: 0x3c535d, roughness: 0.72, metalness: 0.08 })
  const plaster = new THREE.MeshStandardMaterial({ color: 0x354d56, roughness: 0.95, metalness: 0.01 })
  const timber = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xeee1d3, roughness: 0.72, metalness: 0.06 })
  const lacquer = new THREE.MeshStandardMaterial({ color: 0x382724, roughness: 0.54, metalness: 0.12 })
  const bronze = new THREE.MeshStandardMaterial({ color: 0xbc9257, roughness: 0.38, metalness: 0.55 })
  const tileDisc = new THREE.MeshStandardMaterial({ color: 0x668588, roughness: 0.44, metalness: 0.26 })
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x1a3d3e, roughness: 0.95, metalness: 0.01, flatShading: true })
  const pineHigh = new THREE.MeshStandardMaterial({ color: 0x2d514e, roughness: 0.92, metalness: 0.02, flatShading: true })
  const bark = new THREE.MeshStandardMaterial({ color: 0x322a29, roughness: 0.96 })
  const windowMat = new THREE.MeshBasicMaterial({ map: windowTex, toneMapped: false })
  const warmSeam = new THREE.MeshBasicMaterial({ color: 0xffb56c, toneMapped: false })
  const lanternPaper = new THREE.MeshStandardMaterial({ map: paperTex, color: 0xfff1d4, emissive: 0xffffff, emissiveMap: paperTex, emissiveIntensity: 0.82, roughness: 0.52, metalness: 0.03 })
  const lanternHalo = new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffae65, transparent: true, opacity: 0.21, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
  const lampGlow = new THREE.MeshStandardMaterial({ color: 0xffce8a, emissive: 0xff9949, emissiveIntensity: 1.35, roughness: 0.58 })
  const tasselMat = new THREE.MeshStandardMaterial({ color: 0x9d4033, roughness: 0.86 })
  const plaqueMat = new THREE.MeshStandardMaterial({ map: plaqueTex, color: 0xf4e9d6, roughness: 0.56, metalness: 0.06 })
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.86, metalness: 0.02, side: THREE.DoubleSide })
  const floorMap = pavingTex.clone()
  floorMap.repeat.set(8, 8)
  floorMap.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const floorMat = new THREE.MeshStandardMaterial({ map: floorMap, color: 0xd8e0df, roughness: 0.78, metalness: 0.08 })
  const daisMap = pavingTex.clone()
  daisMap.repeat.set(1.55, 1.55)
  daisMap.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const daisTopMat = new THREE.MeshStandardMaterial({ map: daisMap, color: 0xcfd9d7, roughness: 0.58, metalness: 0.12 })

  function addBox(parent: THREE.Object3D, material: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, cast = false, receive = false) {
    const mesh = new THREE.Mesh(unitBox, material)
    mesh.scale.set(sx, sy, sz)
    mesh.position.set(x, y, z)
    mesh.castShadow = cast
    mesh.receiveShadow = receive
    parent.add(mesh)
    return mesh
  }

  function addCylinder(parent: THREE.Object3D, material: THREE.Material, rt: number, rb: number, height: number, x: number, y: number, z: number, segments = 14) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, height, segments), material)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }

  function addGlow(parent: THREE.Object3D, x: number, y: number, z: number, width: number, height: number, color: number, opacity: number) {
    const material = new THREE.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
    const mesh = new THREE.Mesh(unitPlane, material)
    mesh.position.set(x, y, z)
    mesh.scale.set(width, height, 1)
    parent.add(mesh)
    return mesh
  }

  // Sky: a softened indigo dome with a warm glow left over the far ridges.
  const skyGeometry = new THREE.SphereGeometry(88, 36, 20)
  const skyPosition = skyGeometry.getAttribute('position')
  const skyColors = new Float32Array(skyPosition.count * 3)
  const zenith = new THREE.Color(0x061321), middle = new THREE.Color(0x173849), horizon = new THREE.Color(0x4b6b74), below = new THREE.Color(0x1e3a46)
  const skyColor = new THREE.Color()
  for (let i = 0; i < skyPosition.count; i += 1) {
    const y = skyPosition.getY(i) / 88
    if (y < 0) skyColor.copy(horizon).lerp(below, Math.min(1, -y * 2))
    else if (y < 0.26) skyColor.copy(horizon).lerp(middle, y / 0.26)
    else skyColor.copy(middle).lerp(zenith, Math.min(1, (y - 0.26) / 0.62))
    skyColors[i * 3] = skyColor.r; skyColors[i * 3 + 1] = skyColor.g; skyColors[i * 3 + 2] = skyColor.b
  }
  skyGeometry.setAttribute('color', new THREE.BufferAttribute(skyColors, 3))
  const sky = new THREE.Mesh(skyGeometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }))
  sky.name = 'sky-dome'; sky.frustumCulled = false; sky.renderOrder = -100; scene.add(sky)
  const seedValue = (i: number) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }
  const starPositions = new Float32Array(190 * 3), starColors = new Float32Array(190 * 3)
  for (let i = 0; i < 190; i += 1) {
    starPositions[i * 3] = (seedValue(i + 0.11) * 2 - 1) * 48
    starPositions[i * 3 + 1] = 3.2 + seedValue(i + 0.67) * 18
    starPositions[i * 3 + 2] = -68 - seedValue(i + 0.32) * 6
    const warm = seedValue(i + 3.4) > 0.72, bright = 0.45 + seedValue(i + 0.9) * 0.55
    starColors[i * 3] = bright * (warm ? 1 : 0.78); starColors[i * 3 + 1] = bright * 0.89; starColors[i * 3 + 2] = bright * (warm ? 0.62 : 1)
  }
  const starGeometry = new THREE.BufferGeometry()
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
  starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3))
  const starMaterial = new THREE.PointsMaterial({ size: 0.115, vertexColors: true, transparent: true, opacity: 0.66, depthWrite: false, sizeAttenuation: true, fog: false, toneMapped: false, blending: THREE.AdditiveBlending })
  const stars = new THREE.Points(starGeometry, starMaterial); stars.name = 'stars'; stars.frustumCulled = false; scene.add(stars)
  addGlow(scene, 0, 1.8, -54, 54, 23, 0xf3ad6b, 0.18)
  const moon = new THREE.Mesh(new THREE.CircleGeometry(1.28, 48), new THREE.MeshBasicMaterial({ color: 0xfff1d5, fog: false, toneMapped: false }))
  moon.position.set(-9.5, 12.05, -50); scene.add(moon)
  addGlow(scene, -9.5, 12.05, -50.15, 7.4, 7.4, 0xffe2b1, 0.21)
  addGlow(scene, -7.9, 11.65, -49.94, 10.8, 0.95, 0xb8ced2, 0.11)

  function addMountainLayer(z: number, base: number, range: number, peaks: [number, number, number][], topColor: number, bottomColor: number, seed: number, detail: number) {
    const columns = 96, rows = 6
    const step = range * 2 / columns
    const heights: number[] = []
    for (let i = 0; i <= columns; i += 1) {
      const x = -range + i * step
      let h = 0
      for (const [center, amplitude, width] of peaks) h += amplitude * Math.exp(-(((x - center) / width) ** 2))
      h += detail * (0.56 * Math.sin(x * 0.71 + seed) + 0.24 * Math.sin(x * 1.73 + seed * 2.1) + 0.2 * Math.sin(x * 3.3 + seed * 0.7))
      heights.push(Math.max(0.24, h))
    }
    const positions: number[] = [], colors: number[] = [], indices: number[] = []
    const fractions = [0, 0.13, 0.3, 0.52, 0.77, 1]
    const top = new THREE.Color(topColor), bottom = new THREE.Color(bottomColor), current = new THREE.Color()
    for (let i = 0; i <= columns; i += 1) {
      const x = -range + i * step
      const topY = base + heights[i]
      const slope = (heights[Math.min(columns, i + 1)] - heights[Math.max(0, i - 1)]) / (step * 2)
      const shade = 0.92 + Math.max(-0.14, Math.min(0.14, -slope * 0.14)) + 0.045 * Math.sin(i * 1.41 + seed)
      for (const fraction of fractions) {
        positions.push(x, topY - fraction * (topY - base), z + fraction * 0.9)
        current.copy(bottom).lerp(top, Math.pow(1 - fraction, 1.35)).multiplyScalar(shade)
        colors.push(current.r, current.g, current.b)
      }
    }
    for (let i = 0; i < columns; i += 1) for (let row = 0; row < rows - 1; row += 1) {
      const a = i * rows + row, b = a + rows
      indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true }))
    mesh.name = 'mountain-ridge'; mesh.frustumCulled = false; scene.add(mesh)
  }
  addMountainLayer(-43, -2, 38, [[-29, 9.4, 5], [-21, 11.2, 4.2], [-13, 9.6, 3.8], [-8, 8, 2.6], [-1.8, 10.5, 2.8], [5.5, 12, 3.3], [13, 10.3, 3.3], [21, 11.8, 4], [29, 9.7, 4.6]], 0x7793a0, 0x365766, 1.7, 0.68)
  addMountainLayer(-28, -1.5, 30, [[-22, 5.3, 3.4], [-15, 6.2, 3], [-9.5, 4.8, 2.2], [-4.5, 3.3, 1.8], [1.5, 4.9, 2.2], [7.2, 6.5, 2.6], [13, 5.5, 2.8], [19, 6.1, 3.2], [25, 5, 3.4]], 0x4c6e7e, 0x1e3d4b, 3.1, 0.46)
  addMountainLayer(-18, -1.2, 23, [[-19, 3.3, 3], [-12, 2.8, 2.7], [-6.5, 1.7, 1.9], [6.3, 1.9, 2], [11.5, 3.2, 2.5], [18, 3.8, 2.8]], 0x385b67, 0x142f3b, 5.2, 0.3)

  // Courtyard, round dais and threshold stones.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), floorMat)
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, -0.1, -5.5); floor.receiveShadow = true; scene.add(floor)
  const lowerDais = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.8, 0.08, 72), stoneDark)
  lowerDais.position.y = -0.065; lowerDais.receiveShadow = true; lowerDais.castShadow = true; scene.add(lowerDais)
  const upperDais = new THREE.Mesh(new THREE.CylinderGeometry(2.46, 2.54, 0.085, 72), stoneEdge)
  upperDais.position.y = -0.0425; upperDais.receiveShadow = true; upperDais.castShadow = true; scene.add(upperDais)
  const daisTop = new THREE.Mesh(new THREE.CircleGeometry(2.45, 72), daisTopMat)
  daisTop.rotation.x = -Math.PI / 2; daisTop.position.y = 0.0015; daisTop.receiveShadow = true; scene.add(daisTop)
  const daisRim = new THREE.Mesh(new THREE.TorusGeometry(2.46, 0.027, 8, 96), bronze)
  daisRim.rotation.x = Math.PI / 2; daisRim.position.y = -0.006; scene.add(daisRim)
  addBox(scene, stoneDark, 6.1, 0.12, 4.0, 0, -0.06, -5.08, false, true)
  addBox(scene, stoneEdge, 3.45, 0.055, 0.78, 0, -0.028, -2.77, false, true)
  addBox(scene, stoneEdge, 6.2, 0.03, 0.16, 0, -0.02, -3.1, false, true)

  function roofHeightAt(x: number, z: number, o: RoofOptions) {
    const u = Math.min(1, Math.abs(x) / (o.width / 2))
    const v = Math.min(1, Math.abs(z) / (o.depth / 2))
    return o.ridgeY - (o.ridgeY - o.eaveY) * Math.pow(v, 1.16) + o.lift * Math.pow(u, 5.5) * Math.pow(v, 1.7)
  }

  function addRoof(parent: THREE.Object3D, o: RoofOptions) {
    const group = new THREE.Group(); group.name = 'glazed-roof'; parent.add(group)
    const segX = 32, segZ = 9
    const positions: number[] = [], colors: number[] = [], indices: number[] = []
    const top = new THREE.Color(o.ridgeColor), bottom = new THREE.Color(o.eaveColor), corner = new THREE.Color(o.cornerColor), paint = new THREE.Color()
    for (let iz = 0; iz <= segZ; iz += 1) for (let ix = 0; ix <= segX; ix += 1) {
      const x = -o.width / 2 + ix * o.width / segX, z = -o.depth / 2 + iz * o.depth / segZ
      positions.push(x, roofHeightAt(x, z, o), z)
      const u = Math.min(1, Math.abs(x) / (o.width / 2)), v = Math.min(1, Math.abs(z) / (o.depth / 2))
      paint.copy(top).lerp(bottom, Math.pow(v, 0.78)).lerp(corner, Math.min(0.7, Math.pow(u, 4) * Math.pow(v, 2) * 0.7))
      paint.multiplyScalar(0.92 + 0.07 * Math.sin(ix * 1.7 + iz * 2.3 + o.seed))
      colors.push(paint.r, paint.g, paint.b)
    }
    for (let iz = 0; iz < segZ; iz += 1) for (let ix = 0; ix < segX; ix += 1) {
      const a = iz * (segX + 1) + ix, b = a + segX + 1
      indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices); geometry.computeVertexNormals()
    const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.27, side: THREE.DoubleSide, emissive: 0x0b2028, emissiveIntensity: 0.48 })
    const roofMesh = new THREE.Mesh(geometry, roofMat); group.add(roofMesh)
    const slopeLength = Math.hypot(o.depth / 2, o.ridgeY - o.eaveY)
    for (let i = 0; i < 15; i += 1) {
      const x = -o.width * 0.44 + i * (o.width * 0.88 / 14)
      const rafter = new THREE.Mesh(unitBox, timber)
      rafter.scale.set(0.04, 0.035, slopeLength)
      rafter.position.set(x, (o.ridgeY + o.eaveY) / 2 - 0.06, o.depth * 0.25)
      rafter.rotation.x = Math.atan2(o.ridgeY - o.eaveY, o.depth / 2)
      group.add(rafter)
    }
    const eavePoints: THREE.Vector3[] = []
    for (let i = 0; i <= 24; i += 1) {
      const x = -o.width / 2 + o.width * i / 24
      eavePoints.push(new THREE.Vector3(x, roofHeightAt(x, o.depth / 2, o) - 0.025, o.depth / 2 + 0.012))
    }
    const fascia = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(eavePoints), 48, 0.042, 6, false), lacquer)
    group.add(fascia)
    const discGeometry = new THREE.CylinderGeometry(0.039, 0.039, 0.052, 10)
    for (let x = -o.width / 2 + 0.12; x <= o.width / 2 - 0.1; x += 0.185) {
      const disc = new THREE.Mesh(discGeometry, tileDisc)
      disc.rotation.x = Math.PI / 2
      disc.position.set(x, roofHeightAt(x, o.depth / 2, o) + 0.012, o.depth / 2 + 0.032)
      group.add(disc)
    }
    addBox(group, lacquer, o.width * 0.72, 0.1, 0.14, 0, o.ridgeY + 0.05, 0)
    addBox(group, bronze, o.width * 0.73, 0.022, 0.155, 0, o.ridgeY + 0.108, 0)
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.24, 6), bronze)
      horn.position.set(side * o.width * 0.36, o.ridgeY + 0.21, 0); horn.rotation.z = -side * 0.55; group.add(horn)
    }
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 8), bronze); finial.position.y = o.ridgeY + 0.17; group.add(finial)
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 8), bronze); spike.position.y = o.ridgeY + 0.32; group.add(spike)
  }

  function makeWindow(width: number, height: number) {
    const group = new THREE.Group()
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), windowMat); group.add(pane)
    addBox(group, lacquer, width + 0.11, 0.065, 0.07, 0, height / 2, 0.028)
    addBox(group, lacquer, width + 0.11, 0.065, 0.07, 0, -height / 2, 0.028)
    addBox(group, lacquer, 0.07, height, 0.07, -width / 2, 0, 0.028)
    addBox(group, lacquer, 0.07, height, 0.07, width / 2, 0, 0.028)
    const columns = Math.max(1, Math.round(width / 0.22) - 1), rows = Math.max(1, Math.round(height / 0.3))
    for (let i = 1; i <= columns; i += 1) addBox(group, lacquer, 0.024, height, 0.035, -width / 2 + width * i / (columns + 1), 0, 0.036)
    for (let i = 1; i <= rows; i += 1) addBox(group, lacquer, width, 0.024, 0.035, 0, -height / 2 + height * i / (rows + 1), 0.037)
    return group
  }

  function addPine(x: number, z: number, height: number, seed: number) {
    const tree = new THREE.Group(); tree.name = 'mountain-pine'; tree.position.set(x, -0.03, z); scene.add(tree)
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.17, height * 0.64, 7), bark)
    trunk.position.y = height * 0.32; trunk.rotation.z = 0.035 * Math.sin(seed); tree.add(trunk)
    for (let layer = 0; layer < 4; layer += 1) {
      const t = layer / 3, y = height * (0.42 + t * 0.48), width = height * (0.24 - t * 0.065)
      for (const offset of [-1, 0, 1]) {
        const blob = new THREE.Mesh(icoGeo, (layer + (offset > 0 ? 1 : 0)) % 3 === 0 ? pineHigh : pineMat)
        const wobble = Math.sin(seed + layer * 2.1 + offset * 1.4)
        blob.position.set(offset * width * 0.58 + wobble * width * 0.14, y + offset * width * 0.07, Math.sin(seed * 1.3 + layer + offset) * width * 0.26)
        blob.scale.set(width * (0.72 + 0.12 * Math.abs(wobble)), width * 0.24, width * 0.48)
        blob.rotation.y = seed + layer + offset
        tree.add(blob)
      }
    }
  }

  function addHangingLantern(parent: THREE.Object3D, x: number, topY: number, z: number, radius: number, withLight: boolean) {
    const root = new THREE.Group(); root.name = 'paper-lantern'; root.position.set(x, topY, z); parent.add(root)
    const cordLength = radius * 0.9
    const centerY = -(cordLength + radius * 1.08)
    addCylinder(root, lacquer, 0.006, 0.007, cordLength, 0, -cordLength / 2, 0, 6)
    const body = new THREE.Mesh(unitSphere, lanternPaper); body.scale.set(radius, radius * 1.18, radius); body.position.y = centerY; root.add(body)
    addCylinder(root, bronze, radius * 0.45, radius * 0.72, radius * 0.22, 0, centerY + radius * 1.1, 0, 14)
    addCylinder(root, lacquer, radius * 0.72, radius * 0.45, radius * 0.22, 0, centerY - radius * 1.1, 0, 14)
    for (const dy of [-0.56, 0, 0.56]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(radius * (dy === 0 ? 0.99 : 0.86), radius * 0.019, 4, 26), dy === 0 ? bronze : lacquer)
      hoop.rotation.x = Math.PI / 2; hoop.position.y = centerY + dy * radius; root.add(hoop)
    }
    const halo = new THREE.Mesh(unitPlane, lanternHalo); halo.position.set(0, centerY, radius * 1.04); halo.scale.set(radius * 7.6, radius * 7.6, 1); root.add(halo)
    const bead = new THREE.Mesh(unitSphere, bronze); bead.scale.setScalar(radius * 0.09); bead.position.y = centerY - radius * 1.35; root.add(bead)
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.15, radius * 0.62, 8), tasselMat)
    tassel.position.y = centerY - radius * 1.53; tassel.scale.set(0.6, 1, 0.6); root.add(tassel)
    if (withLight) {
      const light = new THREE.PointLight(0xffb16a, 8.5, 5.6, 2)
      light.position.set(0, centerY + 0.02, 0.15); root.add(light)
      flickers.push({ light, base: 8.5, phase: flickers.length * 1.93 + 0.4, speed: 2.2, amount: 0.045 })
    }
    return root
  }

  function addStoneLamp(x: number, z: number) {
    const root = new THREE.Group(); root.name = 'courtyard-lamp'; root.position.set(x, 0, z); scene.add(root)
    addBox(root, stoneDark, 0.38, 0.09, 0.38, 0, 0.045, 0)
    addBox(root, stone, 0.29, 0.08, 0.29, 0, 0.13, 0)
    addCylinder(root, stone, 0.062, 0.085, 0.26, 0, 0.3, 0, 10)
    addBox(root, stone, 0.3, 0.055, 0.3, 0, 0.445, 0)
    addBox(root, lampGlow, 0.165, 0.19, 0.165, 0, 0.57, 0)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(root, lacquer, 0.026, 0.21, 0.026, sx * 0.088, 0.57, sz * 0.088)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.265, 0.17, 4), stoneDark); cap.rotation.y = Math.PI / 4; cap.position.y = 0.745; root.add(cap)
    const knob = new THREE.Mesh(unitSphere, bronze); knob.scale.setScalar(0.035); knob.position.y = 0.845; root.add(knob)
    const halo = new THREE.Mesh(unitPlane, lanternHalo); halo.position.set(0, 0.57, 0.092); halo.scale.set(0.95, 0.95, 1); root.add(halo)
    const light = new THREE.PointLight(0xffb06b, 3.8, 3.2, 2); light.position.set(0, 0.61, 0.15); root.add(light)
    flickers.push({ light, base: 3.8, phase: x * 0.8 + 2.6, speed: 2.6, amount: 0.055 })
  }

  // Gate: lacquered timbers, a hand painted plaque, glazed roof, then the inn behind it.
  const gate = new THREE.Group(); gate.name = 'qingwu-gate'; gate.position.set(0, 0, -4.05); scene.add(gate)
  for (const side of [-1, 1]) {
    const column = addCylinder(gate, timber, 0.128, 0.152, 2.43, side * 2.0, 1.27, 0, 16); column.castShadow = true
    addBox(gate, stoneDark, 0.47, 0.2, 0.47, side * 2.0, 0.1, 0, true)
    addBox(gate, stoneEdge, 0.37, 0.075, 0.37, side * 2.0, 0.23, 0, true)
    addCylinder(gate, bronze, 0.158, 0.158, 0.045, side * 2.0, 0.5, 0, 16)
    addCylinder(gate, bronze, 0.15, 0.15, 0.04, side * 2.0, 2.27, 0, 16)
    addBox(gate, lacquer, 0.22, 0.09, 0.25, side * 2.0, 2.29, 0.05, true)
  }
  addBox(gate, timber, 4.78, 0.14, 0.2, 0, 2.045, 0, true)
  addBox(gate, timber, 5.18, 0.22, 0.24, 0, 2.49, 0, true)
  addBox(gate, bronze, 4.82, 0.018, 0.215, 0, 2.372, 0)
  for (const x of [-1.7, -0.85, 0, 0.85, 1.7]) {
    addBox(gate, bronze, 0.07, 0.17, 0.15, x, 2.3, 0.05)
    addBox(gate, lacquer, 0.29, 0.055, 0.22, x, 2.385, 0.05)
  }
  addBox(gate, bronze, 1.41, 0.55, 0.055, 0, 2.2, 0.118)
  addBox(gate, lacquer, 1.33, 0.47, 0.06, 0, 2.2, 0.14)
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.265, 0.435), plaqueMat); plaque.position.set(0, 2.2, 0.176); gate.add(plaque)
  addRoof(gate, { width: 5.5, depth: 1.76, ridgeY: 2.98, eaveY: 2.58, lift: 0.31, ridgeColor: 0x4a6d77, eaveColor: 0x1c3542, cornerColor: 0x8ba8aa, seed: 1.3 })
  addHangingLantern(gate, -1.55, 2.555, 0.58, 0.205, true)
  addHangingLantern(gate, 1.55, 2.555, 0.58, 0.205, true)

  for (const side of [-1, 1]) {
    addBox(scene, plaster, 2.68, 1.76, 0.25, side * 3.58, 0.9, -4.16, false, true)
    addBox(scene, stoneDark, 2.73, 0.3, 0.32, side * 3.58, 0.15, -4.15, false, true)
    addBox(scene, lacquer, 2.84, 0.15, 0.48, side * 3.58, 1.86, -4.16)
    addBox(scene, tileDisc, 2.9, 0.055, 0.54, side * 3.58, 1.96, -4.16)
    const roundWindow = new THREE.Mesh(new THREE.CircleGeometry(0.37, 32), windowMat); roundWindow.position.set(side * 3.28, 1.22, -4.02); scene.add(roundWindow)
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.395, 0.036, 8, 32), stoneDark); frame.position.set(side * 3.28, 1.22, -4.012); scene.add(frame)
    addBox(scene, lacquer, 0.042, 0.72, 0.04, side * 3.28, 1.22, -3.995)
    addBox(scene, lacquer, 0.72, 0.042, 0.04, side * 3.28, 1.22, -3.995)
  }
  addPine(-3.55, -4.95, 4.5, 1.1); addPine(3.5, -5.05, 4.8, 2.3)
  addPine(-4.6, -5.7, 5.4, 3.4); addPine(4.45, -5.9, 5.25, 4.1)
  addPine(-2.95, -5.3, 3.8, 5.2); addPine(2.9, -5.45, 4.0, 6.4)

  const tavern = new THREE.Group(); tavern.name = 'qingwu-tavern'; tavern.position.set(0, 0, -6.25); scene.add(tavern)
  addBox(tavern, plaster, 4.65, 2.56, 0.22, 0, 1.28, 0, false, true)
  addBox(tavern, stoneDark, 4.85, 0.31, 0.3, 0, 0.155, 0.06, false, true)
  addBox(tavern, timber, 4.82, 0.16, 0.24, 0, 2.24, 0.14, true)
  for (const x of [-2.2, 2.2]) addBox(tavern, timber, 0.15, 2.38, 0.2, x, 1.27, 0.12, true)
  for (const x of [-0.6, 0.6]) addBox(tavern, timber, 0.11, 2.08, 0.18, x, 1.05, 0.12, true)
  addBox(tavern, timber, 1.38, 0.14, 0.21, 0, 1.71, 0.13, true)
  addBox(tavern, lacquer, 1.05, 1.58, 0.075, 0, 0.84, 0.135, false)
  for (const side of [-1, 1]) {
    addBox(tavern, lacquer, 0.48, 1.54, 0.085, side * 0.255, 0.83, 0.15, false)
    addBox(tavern, timber, 0.43, 0.025, 0.024, side * 0.255, 0.14, 0.2)
    addBox(tavern, bronze, 0.026, 1.36, 0.024, side * 0.49, 0.83, 0.2)
    for (let row = 0; row < 3; row += 1) for (let column = 0; column < 2; column += 1) {
      const stud = new THREE.Mesh(unitSphere, bronze); stud.scale.setScalar(0.018); stud.position.set(side * (0.14 + column * 0.21), 0.31 + row * 0.44, 0.2); tavern.add(stud)
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0055, 6, 18), bronze); ring.position.set(side * 0.13, 0.92, 0.208); tavern.add(ring)
  }
  addBox(tavern, warmSeam, 0.022, 1.5, 0.012, 0, 0.84, 0.201)
  const transom = makeWindow(0.82, 0.215); transom.position.set(0, 1.91, 0.155); tavern.add(transom)
  for (const side of [-1, 1]) {
    const window = makeWindow(0.82, 0.88); window.position.set(side * 1.33, 1.19, 0.158); tavern.add(window)
  }
  const tavernBanner = new THREE.Mesh(new THREE.PlaneGeometry(0.255, 0.72), bannerMat); tavernBanner.position.set(1.95, 1.63, 0.22); tavern.add(tavernBanner)
  addBox(tavern, bronze, 0.3, 0.024, 0.03, 1.95, 1.995, 0.22)
  addBox(tavern, bronze, 0.3, 0.024, 0.03, 1.95, 1.265, 0.22)
  addRoof(tavern, { width: 5.25, depth: 2.08, ridgeY: 3.43, eaveY: 2.56, lift: 0.33, ridgeColor: 0x557783, eaveColor: 0x193440, cornerColor: 0x91acad, seed: 4.8 })
  addHangingLantern(tavern, -1.22, 2.535, 0.72, 0.145, false)
  addHangingLantern(tavern, 1.22, 2.535, 0.72, 0.145, false)
  const tavernLight = new THREE.PointLight(0xffad65, 3.2, 3.8, 2); tavernLight.position.set(0, 1.95, 0.9); tavern.add(tavernLight)
  flickers.push({ light: tavernLight, base: 3.2, phase: 4.1, speed: 1.8, amount: 0.035 })
  addStoneLamp(-2.12, -0.65); addStoneLamp(2.12, -0.65)

  const motePositions = new Float32Array(68 * 3), moteColors = new Float32Array(68 * 3)
  for (let i = 0; i < 68; i += 1) {
    motePositions[i * 3] = (seedValue(i * 1.2 + 8) * 2 - 1) * 4.2
    motePositions[i * 3 + 1] = 0.18 + seedValue(i * 2.4 + 3) * 2.6
    motePositions[i * 3 + 2] = -3.4 + seedValue(i * 0.77 + 17) * 5.2
    const warm = i % 4 !== 0; moteColors[i * 3] = warm ? 1 : 0.65; moteColors[i * 3 + 1] = warm ? 0.7 : 0.9; moteColors[i * 3 + 2] = warm ? 0.36 : 0.93
  }
  const moteGeometry = new THREE.BufferGeometry()
  moteGeometry.setAttribute('position', new THREE.BufferAttribute(motePositions, 3))
  moteGeometry.setAttribute('color', new THREE.BufferAttribute(moteColors, 3))
  const moteMaterial = new THREE.PointsMaterial({ size: 0.028, vertexColors: true, transparent: true, opacity: 0.76, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  const motes = new THREE.Points(moteGeometry, moteMaterial); motes.name = 'lantern-motes'; scene.add(motes)

  function addMist(x: number, y: number, z: number, width: number, height: number, color: number, opacity: number, distance: number, speed: number, phase: number) {
    const material = new THREE.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.NormalBlending, toneMapped: false, fog: false })
    const mesh = new THREE.Mesh(unitPlane, material); mesh.position.set(x, y, z); mesh.scale.set(width, height, 1); scene.add(mesh)
    mists.push({ mesh, x, distance, phase, speed })
  }
  addMist(-1.8, 1.9, -8.4, 10, 1.25, 0x9ebdbe, 0.15, 0.8, 0.075, 0.2)
  addMist(3.0, 3.0, -18, 14, 1.6, 0xa2c0c4, 0.14, 1.2, 0.055, 1.4)
  addMist(-4.0, 3.0, -27, 20, 2.1, 0xb7cad0, 0.12, 1.3, 0.05, 2.7)
  addMist(0.2, 0.8, -7.1, 9.5, 0.78, 0x8baeb1, 0.12, 0.6, 0.08, 0.55)

  return (time: number) => {
    for (const item of flickers) {
      item.light.intensity = item.base * (1 + item.amount * Math.sin(time * item.speed + item.phase) + item.amount * 0.37 * Math.sin(time * item.speed * 2.17 + item.phase * 1.4))
    }
    for (const mist of mists) mist.mesh.position.x = mist.x + Math.sin(time * mist.speed + mist.phase) * mist.distance
    starMaterial.opacity = 0.63 + 0.09 * Math.sin(time * 0.47)
    motes.rotation.y = Math.sin(time * 0.12) * 0.03
    motes.position.y = Math.sin(time * 0.27) * 0.045
  }
}

type Gear = NonNullable<PortraitMember['gear']>
const CUE_PALETTE: Record<Gear['cue'], { main: number; light: number }> = {
  tide: { main: 0x4f9de0, light: 0x9bdcff },
  ember: { main: 0xe09a46, light: 0xffd28a },
  mist: { main: 0x72bfa9, light: 0xb3eed4 },
}

const SLOT_TABLE: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [],
  [[0, 0.12]],
  [[-0.4, 0.08], [0.4, 0.08]],
  [[-0.67, 0], [0, 0.2], [0.67, 0]],
  [[-0.96, 0], [-0.32, 0.16], [0.32, 0.16], [0.96, 0]],
  [[-1.3, -0.08], [-0.65, 0.04], [0, 0.16], [0.65, 0.04], [1.3, -0.08]],
  [[-1.6, -0.15], [-0.96, -0.01], [-0.32, 0.13], [0.32, 0.13], [0.96, -0.01], [1.6, -0.15]],
]

interface TravelSlot { x: number; z: number; turn: number }

function slotTurn(x: number) {
  return x === 0 ? 0 : Math.sign(x) * (0.03 + Math.min(0.085, Math.abs(x) * 0.045))
}

function slotLayout(count: number): TravelSlot[] {
  if (count < SLOT_TABLE.length) return SLOT_TABLE[Math.max(0, count)].map(([x, z]) => ({ x, z, turn: slotTurn(x) }))
  const spacing = Math.min(0.62, 4.2 / Math.max(1, count - 1))
  return Array.from({ length: count }, (_, i) => {
    const x = (i - (count - 1) / 2) * spacing
    return { x, z: 0.12 - Math.abs(x) * 0.085, turn: slotTurn(x) }
  })
}

function copyMembers(members: PortraitMember[]): PortraitMember[] {
  return members.map(member => ({
    name: typeof member.name === 'string' ? member.name : '',
    look: member.look ? { ...member.look } : undefined,
    gear: member.gear ? { ...member.gear } : undefined,
    armor: Boolean(member.armor),
    fallen: Boolean(member.fallen),
  }))
}

function makeSkyLantern(main: number, light: number) {
  const root = new THREE.Group(); root.name = 'departing-lantern'
  const paper = new THREE.MeshStandardMaterial({ color: light, emissive: main, emissiveIntensity: 1.05, roughness: 0.58, metalness: 0.02, side: THREE.DoubleSide })
  const profile = [
    new THREE.Vector2(0.075, 0), new THREE.Vector2(0.127, 0.055), new THREE.Vector2(0.156, 0.14),
    new THREE.Vector2(0.148, 0.23), new THREE.Vector2(0.107, 0.3), new THREE.Vector2(0.06, 0.345),
    new THREE.Vector2(0.001, 0.355),
  ]
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 22), paper); root.add(body)
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9945c, roughness: 0.4, metalness: 0.48 })
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.009, 5, 18), metal); rim.rotation.x = Math.PI / 2; rim.position.y = 0.012; root.add(rim)
  const tasselMaterial = new THREE.MeshStandardMaterial({ color: 0x9d4033, roughness: 0.86 })
  const thread = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.052, 5), tasselMaterial); thread.position.y = -0.022; root.add(thread)
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.023, 0.135, 6), tasselMaterial); tassel.position.y = -0.108; root.add(tassel)
  const haloMaterial = new THREE.MeshBasicMaterial({ map: makeGlowTexture(), color: light, transparent: true, opacity: 0.33, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), haloMaterial); halo.position.set(0, 0.15, 0.025); root.add(halo)
  return root
}

function makeSeatLamp(name: string, accent: number) {
  const root = new THREE.Group(); root.name = 'empty-seat-lamp'
  const stone = new THREE.MeshStandardMaterial({ color: 0x3e5058, roughness: 0.86, metalness: 0.05 })
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0x22343d, roughness: 0.9, metalness: 0.04 })
  const metal = new THREE.MeshStandardMaterial({ color: 0xb89663, roughness: 0.4, metalness: 0.55 })
  const paper = new THREE.MeshStandardMaterial({ color: 0xffd39a, emissive: 0xff9845, emissiveIntensity: 1.08, roughness: 0.53, metalness: 0.02 })
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.68, roughness: 0.34, metalness: 0.2 })
  const addMesh = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); root.add(mesh); return mesh
  }
  addMesh(new THREE.CylinderGeometry(0.27, 0.31, 0.06, 8), stoneDark, 0, 0.03, 0)
  addMesh(new THREE.CylinderGeometry(0.21, 0.235, 0.052, 8), stone, 0, 0.086, 0)
  const lotus = addMesh(new THREE.TorusGeometry(0.168, 0.02, 5, 24), metal, 0, 0.12, 0); lotus.rotation.x = Math.PI / 2
  const accentRing = addMesh(new THREE.TorusGeometry(0.155, 0.007, 4, 24), accentMat, 0, 0.143, 0); accentRing.rotation.x = Math.PI / 2
  addMesh(new THREE.CylinderGeometry(0.044, 0.066, 0.32, 12), stone, 0, 0.3, 0)
  addMesh(new THREE.CylinderGeometry(0.085, 0.06, 0.042, 12), metal, 0, 0.472, 0)
  addMesh(new THREE.CylinderGeometry(0.116, 0.078, 0.038, 12), metal, 0, 0.502, 0)
  const body = addMesh(new THREE.SphereGeometry(0.112, 16, 12), paper, 0, 0.625, 0); body.scale.y = 1.32
  for (let i = 0; i < 4; i += 1) {
    const angle = Math.PI / 4 + i * Math.PI / 2
    addMesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.265, 5), metal, Math.cos(angle) * 0.128, 0.63, Math.sin(angle) * 0.128)
  }
  addMesh(new THREE.CylinderGeometry(0.06, 0.09, 0.032, 12), metal, 0, 0.785, 0)
  const cap = addMesh(new THREE.ConeGeometry(0.228, 0.13, 4), stoneDark, 0, 0.86, 0); cap.rotation.y = Math.PI / 4
  const knob = addMesh(new THREE.SphereGeometry(0.035, 10, 8), metal, 0, 0.956, 0)
  const board = addMesh(new THREE.BoxGeometry(0.395, 0.14, 0.024), stoneDark, 0, 0.225, 0.251)
  const plaqueMaterial = new THREE.MeshStandardMaterial({ map: makeNameplateTexture(name), color: 0xf5ead6, roughness: 0.58, metalness: 0.04 })
  addMesh(new THREE.PlaneGeometry(0.37, 0.1156), plaqueMaterial, 0, 0.225, 0.267)
  const halo = addMesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({ map: makeGlowTexture(), color: 0xffb469, transparent: true, opacity: 0.23, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }), 0, 0.61, -0.01)
  const light = new THREE.PointLight(0xffae67, 2.7, 2.9, 2); light.position.set(0, 0.62, 0.16); root.add(light)
  const phase = (Array.from(name).reduce((sum, ch) => sum + (ch.codePointAt(0) ?? 0), 0) % 13) * 0.47
  const haloMaterial = halo.material as THREE.MeshBasicMaterial
  const update = (time: number) => {
    light.intensity = 2.7 * (1 + 0.055 * Math.sin(time * 2.6 + phase) + 0.018 * Math.sin(time * 5.1 + phase * 1.7))
    haloMaterial.opacity = 0.22 + 0.032 * Math.sin(time * 1.8 + phase)
  }
  return { group: root, update }
}

function encodeJpegUnderLimit(sourceCanvas: HTMLCanvasElement): string {
  let source = sourceCanvas
  for (let pass = 0; pass < 5; pass += 1) {
    const qualities = pass === 0 ? [0.9, 0.84, 0.78, 0.72, 0.66, 0.6, 0.54, 0.48, 0.42, 0.36] : [0.82, 0.74, 0.66, 0.58, 0.5, 0.42, 0.34, 0.28]
    for (const quality of qualities) {
      const url = source.toDataURL('image/jpeg', quality)
      if (url.indexOf('data:image/jpeg') === 0 && url.length <= JPEG_LIMIT) return url
    }
    const nextWidth = Math.max(420, Math.round(source.width * 0.8))
    const nextHeight = Math.max(1, Math.round(source.height * nextWidth / source.width))
    const next = document.createElement('canvas'); next.width = nextWidth; next.height = nextHeight
    const ctx = next.getContext('2d'); if (!ctx) return ''
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, nextWidth, nextHeight); source = next
  }
  return ''
}

export function createTravelStage(options: TravelStageOptions): TravelStage {
  const host = options.host
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
  const canvas = renderer.domElement
  const gl = renderer.getContext()
  if (gl.isContextLost()) throw new Error('WebGL context is unavailable')
  renderer.setClearColor(0x0a1c27, 1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  canvas.setAttribute('aria-hidden', 'true')
  host.appendChild(canvas)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0b202c)
  scene.fog = new THREE.FogExp2(0x1e3c49, 0.0115)
  const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 180)
  camera.position.set(0, CAMERA_Y, CAMERA_Z)
  camera.lookAt(0, LOOK_Y, FOCUS_Z)
  const dynamic = new THREE.Group(); dynamic.name = 'travel-party'; scene.add(dynamic)
  let disposed = false, sizeValid = false, viewW = 1, viewH = 1, raf = 0, reduced = false
  let departing = false, departingSince: number | null = null
  let snapshotMembers: PortraitMember[] = copyMembers(options.members)
  let envUpdate: (time: number) => void = () => {}
  let updateEnvironment: (time: number) => void = () => {}
  let resizeObserver: ResizeObserver | undefined
  let motionQuery: MediaQueryList | undefined
  let actors: { rig: ReturnType<typeof dressActor>; eyes: THREE.Object3D | null }[] = []
  let artifacts: ArtifactModel[] = []
  let lamps: { update: (time: number) => void }[] = []
  let departingLanterns: { update: (elapsed: number, time: number) => void }[] = []
  const startTime = performance.now() / 1000
  const timeNow = () => performance.now() / 1000 - startTime

  function applyCamera(count: number, aspect: number) {
    const index = Math.max(0, Math.min(6, count))
    const wantHeights = [3.38, 3.3, 3.38, 3.46, 3.56, 3.66, 3.76]
    const wantWidths = [3.35, 1.4, 2.02, 2.78, 3.42, 4.14, 4.72]
    let wantH = wantHeights[index], wantW = wantWidths[index]
    if (count > 6) wantW = Math.max(wantW, 0.62 * count + 1.15)
    const visibleHeight = Math.max(wantH, wantW / Math.max(0.45, aspect))
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((visibleHeight / 2) / CAMERA_SPAN))
    camera.aspect = aspect
    camera.position.set(0, CAMERA_Y, CAMERA_Z)
    camera.lookAt(0, LOOK_Y, FOCUS_Z)
    camera.updateProjectionMatrix()
  }

  function clearDynamic() {
    disposeEvidenceObject(dynamic)
    dynamic.clear()
    actors = []; artifacts = []; lamps = []; departingLanterns = []
  }

  function rebuildDynamic() {
    clearDynamic()
    const slots = slotLayout(snapshotMembers.length)
    applyCamera(snapshotMembers.length, camera.aspect)
    for (let i = 0; i < snapshotMembers.length; i += 1) {
      const member = snapshotMembers[i], slot = slots[i]
      const cue = member.gear?.cue ?? 'ember'
      if (member.fallen) {
        const lamp = makeSeatLamp(member.name, CUE_PALETTE[cue].main)
        lamp.group.position.set(slot.x, 0, slot.z)
        dynamic.add(lamp.group); lamps.push(lamp); continue
      }
      if (departing) {
        const palette = CUE_PALETTE[cue]
        const lantern = makeSkyLantern(palette.main, palette.light); lantern.name = 'departing-lantern:' + i
        dynamic.add(lantern)
        const start = new THREE.Vector3(slot.x * 0.82, 0.82 + (i % 2) * 0.1, slot.z + 0.14)
        const drift = slot.x === 0 ? (i % 2 ? 1 : -1) : Math.sign(slot.x)
        const target = new THREE.Vector3(slot.x * 1.22 + drift * 0.58 + Math.sin(i * 1.7) * 0.32, 3.55 + (i % 3) * 0.35, -9.3 - (i % 3) * 1.35 - (i % 2) * 0.7)
        const phase = i * 1.37 + 0.4
        departingLanterns.push({ update: (elapsed, time) => {
          const local = Math.max(0, elapsed - i * 0.22)
          const u = 1 - Math.exp(-local / 4.5), ease = u * u * (3 - 2 * u)
          lantern.position.set(
            start.x + (target.x - start.x) * ease + Math.sin(ease * Math.PI * 1.5 + phase) * (1 - ease) * 0.24,
            start.y + (target.y - start.y) * ease + Math.sin(time * 0.9 + phase) * (0.018 + 0.045 * ease),
            start.z + (target.z - start.z) * ease,
          )
          lantern.scale.setScalar(0.8 - 0.26 * ease)
          lantern.rotation.z = Math.sin(time * 1.1 + phase) * 0.035 * (1 - ease)
        } })
        continue
      }
      const source = new THREE.Group(); source.name = 'traveler:' + member.name
      const rig = dressActor(source, member.name, member.look ?? appearanceOf(member.name))
      const actor = rig.group
      actor.position.set(slot.x, 0, slot.z)
      actor.rotation.y = Math.PI - slot.turn
      dynamic.add(actor)
      rig.update(0, 0, 0, 0, 0)
      scene.updateMatrixWorld(true)
      const eyes = actor.getObjectByName('M_eyes') ?? null; if (eyes) eyes.scale.y = 1
      actors.push({ rig, eyes })
      if (member.armor) attachArmorToActor(actor, CUE_PALETTE[cue].main)
      if (member.gear) {
        const artifact = createArtifact({ id: member.gear.id, kind: member.gear.kind, cue: member.gear.cue })
        attachArtifactToActor(actor, artifact, member.gear.kind)
        artifacts.push(artifact)
      }
    }
    scene.updateMatrixWorld(true)
  }

  function renderFrame(time: number) {
    const stateTime = reduced ? STILL_TIME : time
    const elapsed = departing ? (reduced ? 7 : Math.max(0, time - (departingSince ?? time))) : 0
    for (const actor of actors) {
      actor.rig.update(stateTime, 0, 0, 0, 0)
      if (actor.eyes) actor.eyes.scale.y = 1
    }
    for (const artifact of artifacts) artifact.update(stateTime, 1)
    for (const lamp of lamps) lamp.update(stateTime)
    for (const lantern of departingLanterns) lantern.update(elapsed, stateTime)
    updateEnvironment(stateTime)
    renderer.render(scene, camera)
  }

  function renderNow() {
    if (disposed || !sizeValid) return
    try { renderFrame(reduced ? STILL_TIME : timeNow()) } catch { fail() }
  }

  function resize() {
    if (disposed) return
    const width = host.clientWidth, height = host.clientHeight
    if (width < 2 || height < 2) { sizeValid = false; return }
    viewW = width; viewH = height; sizeValid = true
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
    renderer.setSize(width, height, false)
    applyCamera(snapshotMembers.length, width / height)
    renderFrame(reduced ? STILL_TIME : timeNow())
  }

  function safeResize() {
    if (disposed) return
    try { resize() } catch { fail() }
  }

  function frame(nowMs: number) {
    raf = 0
    if (disposed || reduced) return
    if (sizeValid) {
      try { renderFrame(nowMs / 1000 - startTime) } catch { fail(); return }
    }
    raf = requestAnimationFrame(frame)
  }

  function startLoop() { if (disposed || reduced || raf) return; raf = requestAnimationFrame(frame) }
  function stopLoop() { if (raf) cancelAnimationFrame(raf); raf = 0 }

  function handleMotionChange() {
    if (disposed) return
    reduced = Boolean(motionQuery?.matches)
    if (reduced) { stopLoop(); renderNow() } else { startLoop(); renderNow() }
  }

  function handleContextLost(event: Event) {
    event.preventDefault()
    fail()
  }

  function fail() {
    if (disposed) return
    dispose()
    options.onStateChange?.('fallback')
  }

  function dispose() {
    if (disposed) return
    disposed = true
    stopLoop()
    resizeObserver?.disconnect()
    motionQuery?.removeEventListener('change', handleMotionChange)
    window.removeEventListener('resize', safeResize)
    canvas.removeEventListener('webglcontextlost', handleContextLost)
    try { disposeEvidenceObject(scene) } finally {
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
      scene.clear()
    }
  }

  function setMembers(members: PortraitMember[], nextDeparting?: boolean) {
    if (disposed) return
    const next = Boolean(nextDeparting)
    if (next !== departing) { departing = next; departingSince = next ? timeNow() : null }
    snapshotMembers = copyMembers(members)
    try { rebuildDynamic() } catch { fail(); return }
    renderNow()
  }

  function capture(rawTitle: string, rawSubtitle: string): string {
    if (disposed || !sizeValid) return ''
    if (gl.isContextLost()) return ''
    const liveW = host.clientWidth, liveH = host.clientHeight
    if (liveW < 2 || liveH < 2) return ''
    if (liveW !== viewW || liveH !== viewH) { try { resize() } catch { return '' } }
    try {
      const aspect = liveW / liveH
      let renderW = 1440, renderH = Math.round(renderW / aspect)
      if (renderH > 1280) { renderH = 1280; renderW = Math.round(renderH * aspect) }
      renderW = Math.max(420, renderW)
      const measureCanvas = document.createElement('canvas'); measureCanvas.width = measureCanvas.height = 8
      const measureCtx = measureCanvas.getContext('2d'); if (!measureCtx) return ''
      const layout = measureInscription(measureCtx, renderW, String(rawTitle ?? ''), String(rawSubtitle ?? ''), snapshotMembers, departing)
      renderer.setPixelRatio(1)
      renderer.setSize(renderW, renderH, false)
      renderFrame(reduced ? STILL_TIME : timeNow())
      if (gl.isContextLost()) return ''
      const out = document.createElement('canvas'); out.width = renderW; out.height = renderH + layout.footerHeight
      const ctx = out.getContext('2d'); if (!ctx) return ''
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(renderer.domElement, 0, 0, renderW, renderH)
      paintInscription(ctx, renderW, renderH, layout)
      return encodeJpegUnderLimit(out)
    } catch { return '' } finally {
      try {
        if (!disposed) {
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
          renderer.setSize(viewW, viewH, false)
          renderFrame(reduced ? STILL_TIME : timeNow())
        }
      } catch { fail() }
    }
  }

  try {
    updateEnvironment = buildEnvironment(scene, renderer)
    scene.add(new THREE.HemisphereLight(0xa3c9dc, 0x3e3030, 1.28))
    const key = new THREE.DirectionalLight(0xffe6c8, 2.65)
    key.position.set(3.4, 5.8, 4.2); key.target.position.set(0, 0.9, -0.4)
    key.castShadow = true; key.shadow.mapSize.set(1536, 1536)
    key.shadow.camera.left = -5.2; key.shadow.camera.right = 5.2; key.shadow.camera.top = 5; key.shadow.camera.bottom = -1.4
    key.shadow.camera.near = 0.5; key.shadow.camera.far = 20; key.shadow.camera.updateProjectionMatrix()
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025
    scene.add(key, key.target)
    const fill = new THREE.DirectionalLight(0x78b5dd, 1.25); fill.position.set(-4.1, 3.25, 3.5); scene.add(fill)
    const coolRim = new THREE.DirectionalLight(0x76ccdc, 1.8); coolRim.position.set(-3.3, 3.3, -3.8); scene.add(coolRim)
    const warmRim = new THREE.DirectionalLight(0xffb36c, 1.35); warmRim.position.set(2.8, 2.7, -3.3); scene.add(warmRim)
    envUpdate = updateEnvironment
    departing = Boolean(options.departing); departingSince = departing ? timeNow() : null
    rebuildDynamic()
    reduced = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false
    if (typeof window.matchMedia === 'function') {
      motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
      motionQuery.addEventListener('change', handleMotionChange)
    }
    resizeObserver = new ResizeObserver(safeResize); resizeObserver.observe(host)
    window.addEventListener('resize', safeResize)
    canvas.addEventListener('webglcontextlost', handleContextLost)
    resize()
    if (!reduced) startLoop()
    return { setMembers, capture, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

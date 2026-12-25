/** 画面体检：把截图拆成色块网格 + 亮度 ASCII + 区域统计，用于无图像输入时判断构图。 */
import { decodePng } from './imgstat.mjs'

const path = process.argv[2]
const cols = Number(process.argv[3] ?? 24)
const rows = Number(process.argv[4] ?? 12)
const { width, height, rgb } = decodePng(path)

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b

let sum = 0, dark = 0, blown = 0, sat = 0
const hist = new Array(8).fill(0)
for (let i = 0; i < width * height; i += 1) {
  const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]
  const l = lum(r, g, b)
  sum += l
  if (l < 12) dark += 1
  if (l > 246) blown += 1
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
  sat += mx === 0 ? 0 : (mx - mn) / mx
  hist[Math.min(7, Math.floor(l / 32))] += 1
}
const n = width * height
console.log('== ' + path + ' ' + width + 'x' + height)
console.log('mean=' + (sum / n).toFixed(1) + '  dark=' + ((dark / n) * 100).toFixed(1) + '%  blown=' + ((blown / n) * 100).toFixed(1) + '%  sat=' + (sat / n).toFixed(3))
console.log('hist(32)=' + hist.map((v) => ((v / n) * 100).toFixed(1)).join('/'))

const cell = (cx, cy) => {
  const x0 = Math.floor((cx * width) / cols), x1 = Math.floor(((cx + 1) * width) / cols)
  const y0 = Math.floor((cy * height) / rows), y1 = Math.floor(((cy + 1) * height) / rows)
  let r = 0, g = 0, b = 0, c = 0, l2 = 0
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    const i = (y * width + x) * 3
    r += rgb[i]; g += rgb[i + 1]; b += rgb[i + 2]; l2 += lum(rgb[i], rgb[i + 1], rgb[i + 2]); c += 1
  }
  const ar = r / c, ag = g / c, ab = b / c
  let vr = 0
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    const i = (y * width + x) * 3
    const l = lum(rgb[i], rgb[i + 1], rgb[i + 2])
    vr += (l - l2 / c) ** 2
  }
  return { hex: hex(ar, ag, ab), lum: l2 / c, std: Math.sqrt(vr / c) }
}

const ramp = ' .:-=+*#%@'
console.log('\n-- 色块（上=远/天，下=近/地）--')
for (let cy = 0; cy < rows; cy += 1) {
  const line = []
  const shade = []
  for (let cx = 0; cx < cols; cx += 1) {
    const c = cell(cx, cy)
    line.push(c.hex)
    shade.push(ramp[Math.min(9, Math.floor((c.lum / 255) * 10))])
  }
  console.log(line.join(' '))
  console.log('   ' + shade.join(''))
}

const band = (y0, y1) => {
  let r = 0, g = 0, b = 0, c = 0, s = 0, ss = 0
  for (let y = y0; y < y1; y += 2) for (let x = 0; x < width; x += 2) {
    const i = (y * width + x) * 3
    r += rgb[i]; g += rgb[i + 1]; b += rgb[i + 2]; c += 1
    const l = lum(rgb[i], rgb[i + 1], rgb[i + 2]); s += l; ss += l * l
  }
  const mean = s / c
  return { hex: hex(r / c, g / c, b / c), lum: +mean.toFixed(1), std: +Math.sqrt(ss / c - mean * mean).toFixed(1) }
}
console.log('\nsky   ' + JSON.stringify(band(0, Math.floor(height * 0.28))))
console.log('mid   ' + JSON.stringify(band(Math.floor(height * 0.28), Math.floor(height * 0.62))))
console.log('ground ' + JSON.stringify(band(Math.floor(height * 0.62), height)))

// 细节密度：Sobel 梯度均值
let edge = 0, ec = 0
for (let y = 1; y < height - 1; y += 3) for (let x = 1; x < width - 1; x += 3) {
  const i = (y * width + x) * 3
  const gx = Math.abs(lum(rgb[i + 3], rgb[i + 4], rgb[i + 5]) - lum(rgb[i - 3], rgb[i - 2], rgb[i - 1]))
  const gy = Math.abs(lum(rgb[i + width * 3], rgb[i + width * 3 + 1], rgb[i + width * 3 + 2]) - lum(rgb[i - width * 3], rgb[i - width * 3 + 1], rgb[i - width * 3 + 2]))
  edge += gx + gy; ec += 1
}
console.log('edge density=' + (edge / ec).toFixed(2))
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

export function decodePng(path) {
  const buf = readFileSync(path)
  let pos = 8, width = 0, height = 0, bitDepth = 0, colorType = 0
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9] }
    else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  if (bitDepth !== 8) throw new Error('only 8-bit PNG supported')
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0
  if (!channels) throw new Error('unsupported color type ' + colorType)
  const raw = inflateSync(Buffer.concat(idat)), stride = width * channels
  const out = Buffer.alloc(width * height * 3), prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), cur = Buffer.alloc(stride)
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? cur[i - channels] : 0, b = prev[i], c = i >= channels ? prev[i - channels] : 0
      let v = line[i]
      if (filter === 1) v += a; else if (filter === 2) v += b; else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      cur[i] = v & 255
    }
    for (let x = 0; x < width; x += 1) { const s = x * channels, d = (y * width + x) * 3; out[d] = cur[s]; out[d + 1] = channels >= 3 ? cur[s + 1] : cur[s]; out[d + 2] = channels >= 3 ? cur[s + 2] : cur[s] }
    prev.set(cur)
  }
  return { width, height, rgb: out }
}

export function analyseImage({ width, height, rgb }) {
  const n = width * height
  let sum = 0, dark = 0, blown = 0, sat = 0
  const lum = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
    lum[i] = l; sum += l
    if (l < 12) dark += 1
    if (l > 246) blown += 1
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
    sat += mx === 0 ? 0 : (mx - mn) / mx
  }
  let sq = 0
  const mean = sum / n
  for (let i = 0; i < n; i += 1) sq += (lum[i] - mean) ** 2
  let edge = 0, ec = 0
  for (let y = 1; y < height - 1; y += 2) for (let x = 1; x < width - 1; x += 2) {
    const i = y * width + x
    const gx = Math.abs(lum[i + 1] - lum[i - 1]), gy = Math.abs(lum[i + width] - lum[i - width])
    edge += gx + gy; ec += 1
  }
  return {
    width, height,
    meanLuma: +(mean).toFixed(1),
    darkPct: +((dark / n) * 100).toFixed(2),
    blownPct: +((blown / n) * 100).toFixed(2),
    saturation: +(sat / n).toFixed(3),
    lumaStd: +Math.sqrt(sq / n).toFixed(1),
    edgeDensity: +(edge / ec).toFixed(2),
  }
}

export function analysePng(path) { return analyseImage(decodePng(path)) }

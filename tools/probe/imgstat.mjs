import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

// 极简 PNG 解码（只支持 Chrome 截图用的 8bit RGB/RGBA、非隔行）+ ASCII 亮度图
export function decodePng(path) {
  const buf = readFileSync(path)
  let pos = 8
  let width = 0, height = 0, bitDepth = 0, colorType = 0
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4)
      bitDepth = data[8]; colorType = data[9]
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  if (bitDepth !== 8) throw new Error('only 8-bit PNG supported')
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0
  if (!channels) throw new Error('unsupported color type ' + colorType)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const out = Buffer.alloc(width * height * 3)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const cur = Buffer.alloc(stride)
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? cur[i - channels] : 0
      const b = prev[i]
      const c = i >= channels ? prev[i - channels] : 0
      let v = line[i]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      cur[i] = v & 0xff
    }
    for (let x = 0; x < width; x += 1) {
      const s = x * channels
      const d = (y * width + x) * 3
      out[d] = cur[s]; out[d + 1] = channels >= 3 ? cur[s + 1] : cur[s]; out[d + 2] = channels >= 3 ? cur[s + 2] : cur[s]
    }
    prev = cur
  }
  return { width, height, rgb: out }
}

export function analyse(path, cols = 64, rows = 26) {
  const { width, height, rgb } = decodePng(path)
  const lum = new Float64Array(width * height)
  let sum = 0
  const hist = new Array(16).fill(0)
  for (let i = 0; i < width * height; i += 1) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
    lum[i] = l
    sum += l
    hist[Math.min(15, Math.floor(l / 16))] += 1
  }
  const mean = sum / (width * height)
  let variance = 0
  for (let i = 0; i < width * height; i += 1) variance += (lum[i] - mean) ** 2
  const std = Math.sqrt(variance / (width * height))
  const dark = hist.slice(0, 1).reduce((a, b) => a + b, 0) / (width * height)
  const ramp = ' .:-=+*#%@'
  const lines = []
  for (let ry = 0; ry < rows; ry += 1) {
    let line = ''
    for (let rx = 0; rx < cols; rx += 1) {
      const x0 = Math.floor((rx * width) / cols), x1 = Math.floor(((rx + 1) * width) / cols)
      const y0 = Math.floor((ry * height) / rows), y1 = Math.floor(((ry + 1) * height) / rows)
      let acc = 0, n = 0
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { acc += lum[y * width + x]; n += 1 }
      const v = n ? acc / n : 0
      line += ramp[Math.min(ramp.length - 1, Math.floor((v / 255) * ramp.length * 1.6))]
    }
    lines.push(line)
  }
  return { width, height, mean: +mean.toFixed(2), std: +std.toFixed(2), darkRatio: +dark.toFixed(3), histogram: hist, ascii: lines.join('\n') }
}

if (process.argv[1] && process.argv[1].endsWith('imgstat.mjs')) {
  const target = process.argv[2]
  const result = analyse(target)
  console.log(`# ${target} ${result.width}x${result.height} mean=${result.mean} std=${result.std} dark=${result.darkRatio}`)
  console.log(result.ascii)
}

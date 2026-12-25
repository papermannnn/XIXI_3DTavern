// 确定性随机与程序化噪声：同一 seed 每次生成完全相同的山形、屋顶与植被。
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Rng {
  private next: () => number
  constructor(seed: number) {
    this.next = mulberry32(seed)
  }
  float() { return this.next() }
  range(min: number, max: number) { return min + this.next() * (max - min) }
  int(min: number, max: number) { return Math.floor(this.range(min, max + 1)) }
  pick<T>(list: readonly T[]): T { return list[Math.min(list.length - 1, Math.floor(this.next() * list.length))] }
  chance(p: number) { return this.next() < p }
  sign() { return this.next() < 0.5 ? -1 : 1 }
}

function hash2(x: number, y: number) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

/** 二维值噪声，返回 0..1 */
export function noise2(x: number, y: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = fade(xf)
  const v = fade(yf)
  const a = hash2(xi, yi)
  const b = hash2(xi + 1, yi)
  const c = hash2(xi, yi + 1)
  const d = hash2(xi + 1, yi + 1)
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
}

/** 分形噪声，返回 0..1 */
export function fbm2(x: number, y: number, octaves = 4, lacunarity = 2.02, gain = 0.5) {
  let sum = 0
  let amp = 1
  let norm = 0
  let fx = x
  let fy = y
  for (let i = 0; i < octaves; i += 1) {
    sum += noise2(fx, fy) * amp
    norm += amp
    amp *= gain
    fx *= lacunarity
    fy *= lacunarity
  }
  return sum / norm
}

/** 山脊噪声：把 fbm 折起来，得到锋利山脊 */
export function ridged2(x: number, y: number, octaves = 5) {
  let sum = 0
  let amp = 1
  let norm = 0
  let fx = x
  let fy = y
  for (let i = 0; i < octaves; i += 1) {
    const n = 1 - Math.abs(noise2(fx, fy) * 2 - 1)
    sum += n * n * amp
    norm += amp
    amp *= 0.5
    fx *= 2.03
    fy *= 2.03
  }
  return sum / norm
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

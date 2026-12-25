import * as THREE from 'three'

export type Surface = 'timber' | 'plank' | 'slate' | 'lime' | 'damask' | 'glaze' | 'patina' | 'silk' | 'lantern'

// 纹样的实际宽高（米）；木纹长轴沿 U，青砖一组横向三块，织物经纬与回纹同尺度。
export const repeatMetres: Record<Surface, [number, number]> = {
  timber: [2.36, 0.65], plank: [2.49, 2.45], slate: [2.36, 2.36], lime: [3.41, 3.41],
  damask: [0.52, 0.52], glaze: [0.19, 0.19], patina: [0.46, 0.46], silk: [2.68, 2.26], lantern: [0.22, 0.16],
}

const tau = Math.PI * 2
const saturate = (x: number) => Math.max(0, Math.min(1, x))
const byte = (x: number) => Math.round(255 * saturate(x))
const fract = (x: number) => x - Math.floor(x)
const fade = (v: number) => v * v * (3 - 2 * v)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

// 整数周期的双三次平滑值噪声，不消耗全局随机序列，也不会在 mip 边界留下明缝。
function lattice(x: number, y: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 4271
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return (h ^ (h >>> 16)) / 2147483648
}

function noise(u: number, v: number, w: number, h = w) {
  const x = fract(u) * w, y = fract(v) * h, i = Math.floor(x), j = Math.floor(y)
  const ix = (i + 1) % w, jy = (j + 1) % h, s = fade(x - i)
  return mix(mix(lattice(i, j), lattice(ix, j), s), mix(lattice(i, jy), lattice(ix, jy), s), fade(y - j))
}

function texture(kind: string, bytes: Uint8Array, size: number) {
  const map = new THREE.DataTexture(bytes, size, size)
  map.name = `venue:${kind}`
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true; map.anisotropy = 4; map.needsUpdate = true
  map.userData.shared = true
  return map
}

/** 只在场馆第一次用到时烘焙；RGB 均是线性调色系数，凹凸另由周期高度场差分得出。 */
export function bakeSurface(kind: Surface) {
  const size = ['timber', 'plank', 'slate', 'silk'].includes(kind) ? 256 : 128
  const rgb = new Uint8Array(size * size * 4), heights = new Float32Array(size * size)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = (i + 0.5) / size, v = (j + 0.5) / size, k = j * size + i
    const dust = lattice(i, j), broad = noise(u, v, 4), fleck = noise(u, v, 34)
    let level: number, height: number, warm = 0, green = 0
    if (kind === 'timber' || kind === 'plank') {
      // 年轮绕节疤弯折，粗导管和细纤维不使用同一条正弦波。工坊地面大板再错缝分条。
      const boards = kind === 'plank', row = Math.floor(v * 8), offset = boards ? lattice(row, 3) : 0
      const x = u + offset, y = v + offset * 0.13
      const dx = fract(x + 0.16) - 0.5, dy = fract(y - 0.13) - 0.5
      const knot = Math.exp(-(dx * dx * 89 + dy * dy * 162))
      const warp = 0.026 * noise(x, y, 3, 6) + 0.009 * noise(x, y, 6, 10) + 0.09 * knot
      const t = y + warp * (boards ? 0.42 : 1)
      const ring = Math.sin(tau * (t * (boards ? 37 : 14) + 0.35 * noise(x, t, 3, 11)))
      const pore = Math.max(0, ring) ** 8, grain = noise(x, t, 9, 108)
      const seam = boards ? saturate(1 - Math.min(Math.min(fract(v * 8), 1 - fract(v * 8)) * 19, Math.abs(fract(x) - 0.5) * 155)) : 0
      level = 0.83 + 0.09 * broad + 0.07 * grain + 0.045 * ring - 0.21 * pore - 0.135 * knot + 0.032 * dust - 0.46 * seam + 0.072 * offset
      warm = (level - 0.72) * 0.14; height = 0.25 * grain + 0.14 * ring - 0.44 * pore - 2.3 * seam
    } else if (kind === 'slate') {
      const warp = broad * 0.115 + 0.042 * noise(u, v, 9) + 0.012 * fleck
      const bed = noise(u + warp, v + warp, 5, 14), chip = noise(u, v, 87)
      const vein = saturate(1 - 20 * Math.abs(noise(u, v + warp, 3, 6) - 0.33)) * (0.65 + 0.35 * fleck)
      const pit = Math.max(0, -chip - 0.47) * 0.44
      level = 0.81 + 0.11 * broad + 0.094 * bed + 0.072 * fleck + 0.044 * dust - pit + 0.22 * vein
      warm = 0.038 * bed; green = 0.037 * broad; height = 0.72 * bed + 0.23 * fleck + 0.15 * chip + 0.185 * vein - pit
    } else if (kind === 'damask') {
      // 交替的四瓣团花与菱形暗纹，织线在远处自动滤掉。
      const x = Math.abs(u - 0.5), y = Math.abs(v - 0.5), r = Math.sqrt(x * x + y * y)
      const petal = Math.abs(r - 0.204 - 0.072 * Math.cos(4 * Math.atan2(y, x)))
      const motif = saturate(1 - 74 * Math.min(petal, Math.abs(x + y - 0.46), Math.abs(r - 0.074)))
      const yarn = Math.cos(u * tau * 32) * Math.cos(v * tau * 32)
      level = 0.795 + 0.084 * yarn + 0.047 * fleck + 0.061 * broad + 0.038 * dust + 0.19 * motif
      warm = 0.085 * motif; green = 0.04 * motif; height = yarn * 0.27 + motif * 0.43 + 0.1 * fleck
    } else if (kind === 'silk') {
      // 三扇一幅：错层远山留雾、赭日和松针般的飞白。位置用屏风局部坐标，不随视点滑移。
      const ridge = 0.49 + 0.245 * noise(u, 0.65, 5) + 0.068 * noise(u, 0.28, 17) + 0.022 * noise(u, 0.42, 54)
      const front = 0.235 + 0.145 * noise(u, 0.14, 6) + 0.04 * noise(u, 0.41, 21)
      const farWash = fade(saturate((ridge - v) * 50)) * saturate(1 - (ridge - v) * 3.2)
      const nearWash = fade(saturate((front - v) * 100)) * saturate(1 - (front - v) * 2.7)
      const sun = saturate(1 - 400 * ((u - 0.73) ** 2 + (v - 0.81) ** 2))
      const wash = (0.41 * farWash + 0.72 * nearWash) * (1 + 0.19 * noise(u, v, 67, 11))
      level = 0.89 + 0.045 * dust + 0.03 * broad - wash - 0.42 * sun
      warm = -0.23 * wash + 0.38 * sun; green = 0.045 * wash - 0.20 * sun; height = dust * 0.07
    } else if (kind === 'lantern') {
      const rib = Math.max(0, Math.cos(tau * v * 4)) ** 8
      level = 0.90 - 0.48 * rib + 0.04 * broad + 0.05 * dust; warm = 0.13 * rib; height = 0.38 * rib
    } else if (kind === 'patina') {
      const oxide = fade(saturate((broad + fleck * 0.58 + dust * 0.18 - 0.25) * 1.65))
      level = 0.875 + noise(u, v, 7, 51) * 0.056 + 0.053 * dust - 0.23 * oxide
      green = 0.17 * oxide; warm = -0.257 * oxide; height = 0.12 * dust + 0.14 * oxide
    } else if (kind === 'glaze') {
      const craze = saturate(1 - Math.abs(noise(u + fleck * 0.009, v, 9) - 0.12) * 16)
      level = 0.885 - 0.14 * craze + 0.058 * broad + 0.043 * fleck + 0.025 * dust
      warm = 0.038 * broad; height = 0.09 * fleck - 0.03 * craze + 0.035 * dust
    } else {
      level = 0.86 + 0.050 * broad + 0.038 * noise(u, v, 11) + 0.031 * fleck + 0.048 * dust
      warm = 0.019 * broad; height = 0.14 * fleck + 0.08 * dust
    }
    heights[k] = height
    rgb[k * 4] = byte(level + warm); rgb[k * 4 + 1] = byte(level + green)
    rgb[k * 4 + 2] = byte(level - warm); rgb[k * 4 + 3] = 255
  }
  const map = texture(kind, rgb, size)
  if (kind === 'silk' || kind === 'lantern') return { map, normal: null }
  const bytes = new Uint8Array(rgb.length)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = j * size + i, mask = size - 1
    const nx = heights[j * size + ((i - 1) & mask)] - heights[j * size + ((i + 1) & mask)]
    const ny = heights[((j - 1) & mask) * size + i] - heights[((j + 1) & mask) * size + i]
    const s = 0.5 / Math.sqrt(nx * nx + ny * ny + 1)
    bytes[k * 4] = byte(0.5 + s * nx); bytes[k * 4 + 1] = byte(0.5 + s * ny)
    bytes[k * 4 + 2] = byte(0.5 + s); bytes[k * 4 + 3] = 255
  }
  return { map, normal: texture(kind + ':relief', bytes, size) }
}

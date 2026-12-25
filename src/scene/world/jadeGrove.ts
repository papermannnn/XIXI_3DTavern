import * as THREE from 'three'
import { Rng, clamp } from './noise'

// 四路可平铺的云气、皴笔和岩理。CPU 字节表跨场景保留；GPU 贴图由各自的场景释放。
let wash: Uint8Array | undefined
export function jadeWash() {
  const size = 256
  if (!wash) {
    const rng = new Rng(76234)
    const table = Float32Array.from({ length: size * size }, () => rng.float())
    const data = new Uint8Array(size * size * 4)
    const sample = (x: number, y: number, mask: number, offset: number) => {
      const i = Math.floor(x), j = Math.floor(y)
      let u = x - i, v = y - j
      u *= u * (3 - 2 * u); v *= v * (3 - 2 * v)
      const a = i & mask, b = (i + 1) & mask
      const c = ((j & mask) << 8) + offset, d = (((j + 1) & mask) << 8) + offset
      return (table[c + a] * (1 - u) + table[c + b] * u) * (1 - v)
        + (table[d + a] * (1 - u) + table[d + b] * u) * v
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let soft = 0, warp = 0, ridges = 0, grit = 0
        for (let k = 0; k < 5; k++) {
          const scale = 8 << k, weight = 1 / (1 << k)
          const u = x * scale / size, v = y * scale / size
          const f = sample(u, v, scale - 1, 0), g = sample(u, v, scale - 1, 128)
          soft += f * weight
          warp += g * weight
          ridges += (1 - Math.abs(f * 2 - 1)) * weight
          grit += (g - 0.5) / (6 - k)
        }
        const i = 4 * (y * size + x)
        data[i] = clamp(128 + (soft - 0.969) * 173, 0, 255)
        data[i + 1] = clamp(128 + (warp - 0.969) * 173, 0, 255)
        data[i + 2] = clamp((ridges - 0.48) * 187, 0, 255)
        data[i + 3] = clamp(128 + grit * 178, 0, 255)
      }
    }
    wash = data
  }
  const tex = new THREE.DataTexture(wash, size, size)
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

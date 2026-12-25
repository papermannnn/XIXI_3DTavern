import * as THREE from 'three'
import { mulberry32 } from './noise'

// 共享木纹：沿纤维方向弯曲，色差和凹凸来自同一高度场，不在每件物品上重复画木节。
export function grainMaps() {
  const n = 256, rand = mulberry32(3371)
  const surface = new Uint8Array(n * n * 4)
  const relief = new Uint8Array(n * n)
  const tau = Math.PI * 2
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x * tau / n, v = y * tau / n
    const p = u + 0.043 * Math.sin(2 * v + Math.sin(3 * u)) + 0.014 * Math.cos(3 * v + 7 * u)
    const grain = 0.55 * Math.cos(11 * p) + 0.27 * Math.cos(33 * p + v) + 0.18 * Math.sin(71 * p)
    const pore = rand() - 0.5, i = y * n + x
    const level = 146 + 16 * grain + 13 * pore
    surface.set([level, level * 0.77, level * 0.55, 255], 4 * i)
    relief[i] = 149 + 45 * grain + 48 * pore
  }
  const map = new THREE.DataTexture(surface, n, n)
  map.colorSpace = THREE.SRGBColorSpace
  const bump = new THREE.DataTexture(relief, n, n, THREE.RedFormat)
  for (const t of [map, bump]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.magFilter = THREE.LinearFilter
    t.generateMipmaps = true
    t.anisotropy = 4
    t.needsUpdate = true
  }
  return { map, bump }
}

// 环境光只给物体的粗糙度和金属高光提供反射，背景仍由实时天空绘制。
export function silkSky() {
  const width = 256, height = width / 2
  const data = new Uint8Array(width * height * 4)
  const sky = new THREE.Color(0x7fafe6), horizon = new THREE.Color(0xffeee0)
  const earth = new THREE.Color(0x92806f), c = new THREE.Color()
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const az = x * Math.PI * 2 / width, elevation = (y + 0.5) / height * 2 - 1
    const silhouette = 0.11 + 0.06 * Math.sin(5 * az) + 0.025 * Math.sin(13 * az)
    if (elevation < silhouette) c.copy(earth).multiplyScalar(elevation < 0 ? 0.8 : 0.34)
    else c.copy(horizon).lerp(sky, Math.sqrt(elevation))
    const i = (y * width + x) * 4
    data[i] = c.r * 255; data[i + 1] = c.g * 255; data[i + 2] = c.b * 255; data[i + 3] = 255
  }
  const map = new THREE.DataTexture(data, width, height)
  map.mapping = THREE.EquirectangularReflectionMapping
  map.magFilter = map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

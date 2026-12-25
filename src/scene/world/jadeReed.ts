import * as THREE from 'three'
import { mulberry32 } from './noise'

/** 一次生成可平铺河床，和水面分开取样。石、沙、藻永远锚定床面，折射和焦散单独运动。 */
export function gravelBed() {
  const rand = mulberry32(712031)
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const sand = ctx.getImageData(0, 0, size, size)
  for (let i = 0; i < sand.data.length; i += 4) {
    const d = 105 + rand() * 43
    sand.data[i] = d * 0.87; sand.data[i + 1] = d; sand.data[i + 2] = d * 0.82; sand.data[i + 3] = 255
  }
  ctx.putImageData(sand, 0, 0)
  function scatter(radius: number, draw: () => void) {
    const x = rand() * size, y = rand() * size, yaw = rand() * Math.PI * 2
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      if (Math.abs(x + dx - size / 2) > size / 2 + radius || Math.abs(y + dy - size / 2) > size / 2 + radius) continue
      ctx.save(); ctx.translate(x + dx, y + dy); ctx.rotate(yaw); draw(); ctx.restore()
    }
  }
  const stone = ['#99a998', '#baa785', '#70817b', '#b2b9aa', '#718474', '#5d706d', '#d6c9ab']
  for (let i = 0; i < 1400; i++) {
    const a = 1.4 + 16 * rand() ** 4, b = a * (0.42 + 0.54 * rand())
    const tint = stone[Math.floor(rand() * stone.length)]
    scatter(a + 5, () => {
      ctx.beginPath(); ctx.ellipse(0, 1.3, a + 1.6, b + 1.3, 0, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(18,38,33,0.52)'; ctx.fill()
      ctx.scale(a, b)
      const g = ctx.createRadialGradient(-0.21, -0.28, 0.04, -0.08, -0.05, 1.12)
      g.addColorStop(0, '#d0d5ba'); g.addColorStop(0.35, tint); g.addColorStop(0.72, tint); g.addColorStop(1, '#384c49')
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill()
    })
  }
  for (let i = 0; i < 21; i++) {
    const length = 22 + 29 * rand()
    scatter(length + 6, () => {
      for (let n = 0; n < 9; n++) {
        const x = length * (n - 4) * 0.16, z = length * (0.54 + 0.4 * Math.sin(n * 13.4))
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(x - 8, z * 0.48, x, z)
        ctx.quadraticCurveTo(x + 1, z * 0.53, 0, 0)
        ctx.fillStyle = ['#284a36', '#527140', '#809054'][n % 3]; ctx.fill()
      }
    })
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.name = 'stream-gravel-eelgrass'
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 4
  return texture
}

/** 岸脚零散的菖蒲，弯曲叶片共享一批。根、叶尖的色差兼作缝隙遮蔽。 */
export function rushes(bank: number, length: number) {
  const rand = mulberry32(491131)
  const pos: number[] = [], rgb: number[] = [], idx: number[] = []
  for (const side of [-1, 1]) {
    for (let z = -length * 0.33; z < length * 0.47; z += 2.3 + rand() * 6.1) {
      const x = side * (bank - 0.1 - 0.34 * rand())
      const height = 0.18 + 0.43 * rand()
      for (let blade = 0; blade < 17; blade++) {
        const rootX = x + 0.17 * (rand() - 0.5), rootZ = z + (rand() - 0.5) * 0.52
        const a = rand() * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a)
        const lean = rand(), h = height * (0.58 + rand() * 0.57), width = 0.009 + rand() * 0.015
        const hue = new THREE.Color(rand() > 0.5 ? 0x91ad50 : 0x5f995d)
        for (let i = 0; i <= 4; i++) {
          const t = i / 4, arc = t * t * h * lean, w = width * (1 - t ** 2) + 0.0005
          const k = pos.length / 3
          for (const s of [-1, 1]) {
            pos.push(rootX + dx * arc + s * w * dz, -0.095 + h * (t - lean * t ** 3 * 0.49), rootZ + dz * arc - s * w * dx)
            const light = (0.12 + 0.92 * t) * (1 + s * 0.15)
            rgb.push(hue.r * light, hue.g * light, hue.b * light)
          }
          if (i) idx.push(k - 2, k - 1, k, k, k - 1, k + 1)
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3))
  geo.setIndex(idx); geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))
  mesh.name = 'bank-sweetflag'
  mesh.receiveShadow = true
  return mesh
}

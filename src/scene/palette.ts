import * as THREE from 'three'

// 低多边形东方水墨：底色取青灰与墨黑，暖色只留给灯火与酒液。
export const INK = {
  void: 0x0b0f13,
  mist: 0x9fb2b8,
  porcelain: '#dfe6e3',
  paper: '#e8e2d4',
  gold: '#d8ab5a',
  jade: '#5fae9a',
  blood: '#c0563f',
}

export const MATERIAL_KEYS = ['wood', 'timberDark', 'stone', 'cloth', 'metal', 'bronze', 'paper', 'glass', 'lacquer', 'seatEmpty', 'seatTaken', 'seatMine'] as const
export type MaterialKey = typeof MATERIAL_KEYS[number]

export function buildMaterials(): Record<MaterialKey, THREE.MeshStandardMaterial> {
  const make = (color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.86, metalness: 0.04, ...opts })

  return {
    wood: make(0x6b4f39),
    timberDark: make(0x3f2f24),
    stone: make(0x59616a, { roughness: 0.95 }),
    cloth: make(0x7c3b3a, { roughness: 0.98 }),
    metal: make(0x8d949c, { metalness: 0.55, roughness: 0.42 }),
    bronze: make(0x9a7434, { metalness: 0.6, roughness: 0.38 }),
    paper: make(0xd9cdb4, { roughness: 0.95 }),
    glass: make(0x9fc4c0, { transparent: true, opacity: 0.5, roughness: 0.2, metalness: 0.1 }),
    lacquer: make(0x2a2f33, { roughness: 0.55 }),
    seatEmpty: make(0x4a5a5f, { emissive: 0x0d1a1c, emissiveIntensity: 0.6 }),
    seatTaken: make(0x8a6a3d, { emissive: 0x2a1c08, emissiveIntensity: 0.9 }),
    seatMine: make(0x4fae94, { emissive: 0x0f3a30, emissiveIntensity: 1.1 }),
  }
}

export function makeGroundTexture(): THREE.Texture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#2c3238'
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 420; i += 1) {
    const a = 0.02 + Math.random() * 0.05
    ctx.fillStyle = `rgba(200, 214, 214, ${a})`
    const w = 8 + Math.random() * 42
    ctx.fillRect(Math.random() * size, Math.random() * size, w, 1)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(6, 6)
  return tex
}

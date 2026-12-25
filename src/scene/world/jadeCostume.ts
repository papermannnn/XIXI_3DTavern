import * as THREE from 'three'
import type { WorldMaterials } from './materials'
import { mulberry32 } from './noise'

// 布帛、篾片、金线与青丝共用一张线性染色图。横向循环，纵向留出缩小过滤的边距。
export const warp = { straw: [74, 374], satin: [392, 696], cloud: [713, 887], ink: [904, 1016] } as const
export type Weave = readonly [band: keyof typeof warp, repeats: number, offset?: number]

function loom() {
  const sheet = document.createElement('canvas')
  sheet.width = sheet.height = 1024
  const c = sheet.getContext('2d')!
  const random = mulberry32(4421)
  c.fillStyle = '#fff'
  c.fillRect(0, 0, 1024, 1024)
  // 挑一压一的斜纹篾。每根竹篾都有折入处的暗口、圆边及沿纤维方向的色差。
  c.fillStyle = '#947358'
  c.fillRect(0, 64, 1024, 320)
  c.save()
  c.beginPath(); c.rect(0, 64, 1024, 320); c.clip()
  for (let j = 0; j < 20; j++) for (let i = -2; i < 34; i++) {
    const x = 32 * i + 16 * (j % 2), y = 64 + j * 16
    const k = 0.86 + 0.14 * random()
    c.save(); c.translate(x, y); c.transform(1, 0, j % 2 ? -0.22 : 0.22, 1, 0, 0)
    c.globalAlpha = k
    const band = c.createLinearGradient(0, 0, 0, 16)
    band.addColorStop(0, '#af9272'); band.addColorStop(0.2, '#fffbe8')
    band.addColorStop(0.65, '#ece0cb'); band.addColorStop(1, '#b69c75')
    c.fillStyle = band; c.fillRect(0, 0, 31, 15.3)
    c.fillStyle = '#fff9cf55'; c.fillRect(0, 4 + random() * 5, 31, 1)
    c.fillStyle = '#97745477'; c.fillRect(0, 0, 2, 16)
    c.restore()
  }
  c.restore()

  // 如意云头与成对卷草。衣身为同色暗花，领口、腰封、袖缘另用捻金织带。
  function cloud(x: number, y: number, scale: number) {
    c.save(); c.translate(x, y); c.scale(scale, scale); c.lineCap = 'round'
    c.beginPath()
    c.moveTo(-111, 37); c.bezierCurveTo(-58, 36, -83, -20, -36, -12)
    c.bezierCurveTo(-35, -64, 34, -60, 35, -13)
    c.bezierCurveTo(82, -24, 53, 33, 112, 37)
    c.bezierCurveTo(56, 45, 49, 14, 22, 14)
    c.bezierCurveTo(-4, 14, -1, 37, -34, 33)
    c.bezierCurveTo(-52, 28, -47, 3, -32, 5); c.bezierCurveTo(-18, 7, -22, 20, -29, 17)
    c.moveTo(11, -2); c.bezierCurveTo(-9, 8, -28, -18, -6, -28)
    c.bezierCurveTo(11, -35, 23, -13, 6, -13)
    c.stroke()
    for (const s of [-1, 1]) {
      c.save(); c.scale(s, 1); c.beginPath(); c.moveTo(55, -32)
      c.quadraticCurveTo(90, -41, 114, -9); c.quadraticCurveTo(80, -12, 55, -32); c.fill(); c.restore()
    }
    c.restore()
  }
  c.fillStyle = '#d3d9df'; c.fillRect(0, 384, 1024, 320)
  c.fillStyle = c.strokeStyle = '#f8f2e4'; c.lineWidth = 5
  for (let j = 0; j < 3; j++) for (let i = -1; i <= 4; i++) for (const dx of [-1024, 0, 1024]) cloud(i * 256 + (j % 2 ? 0 : 128) + dx, 439 + j * 104, 0.92)
  c.fillStyle = '#55354a'; c.fillRect(0, 704, 1024, 192)
  c.fillStyle = c.strokeStyle = '#fff0b9'; c.lineWidth = 7
  for (let i = -1; i < 4; i++) for (const dx of [-1024, 0, 1024]) cloud(128 + i * 256 + dx, 802, 1.06)
  for (const y of [719, 735, 865, 881]) {
    c.fillRect(0, y - 2, 1024, 4)
    for (let x = 0; x < 1024; x += 16) c.fillRect(x, y < 800 ? 725 : 870, 9, 5)
  }
  for (let y = 385; y < 896; y += 3) {
    c.fillStyle = y % 2 ? '#411e3627' : '#ffffff33'; c.fillRect(0, y, 1024, 1)
  }
  c.fillStyle = '#b5b8be'; c.fillRect(0, 896, 1024, 128)
  for (let i = 0; i < 1024; i += 2) {
    c.strokeStyle = random() > 0.5 ? '#2425397a' : '#e4eeff99'; c.lineWidth = 0.6 + random() * 2.2
    c.beginPath(); c.moveTo(i, 896); c.quadraticCurveTo(i + 13, 948, i - 6, 1024); c.stroke()
  }
  const map = new THREE.CanvasTexture(sheet)
  map.name = '云头织锦·竹篾·发丝'; map.wrapS = THREE.RepeatWrapping; map.anisotropy = 4
  return map
}

/** 场景材质库统一释放图和材质；Node 离线几何检查不要求有 DOM。 */
export function raiment(materials: WorldMaterials) {
  if (typeof document === 'undefined') return materials.solid
  if (!materials.jadeRaiment) {
    const map = loom()
    const mat = new THREE.MeshStandardMaterial({ map, roughnessMap: map, roughness: 0.76, vertexColors: true })
    mat.name = '绫罗与青丝'; mat.userData.shared = true
    materials.jadeRaiment = mat
  }
  return materials.jadeRaiment
}

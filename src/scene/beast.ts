import * as THREE from 'three'
import { cloneLoaded } from '../three/loader'
import type { BeastLook } from '../data/beast-appearance'
import { isBirdSpecies } from '../data/backendZh'

/**
 * 灵兽外观（D3）：资产来自 Blender（SM_beast_quad_L0 / SM_beast_bird_L0），
 * 这里只做材质换色 —— M_fur 主毛色、M_fur_dark 花纹、M_horn 角爪、M_eye 眼睛。
 *
 * 花纹没有贴图：用 M_fur_dark 的 4 档颜色表达 pattern 0..3，保持低模大色块风格。
 */
const PATTERN_TINT = [0x2b2b2b, 0xf0e6d2, 0x7a4a2a, 0xd8d8d8]

export function buildBeast(beast: { name: string; species?: string | null }, look: BeastLook): THREE.Group | null {
  const key = isBirdSpecies(beast.species ?? beast.name) ? 'SM_beast_bird_L0' : 'SM_beast_quad_L0'
  const node = cloneLoaded(key) ?? cloneLoaded('SM_beast_quad_L0')
  if (!node) return null

  const fur = new THREE.Color().setHSL(look.hue / 360, 0.45, 0.58)
  const dark = new THREE.Color(PATTERN_TINT[look.pattern % PATTERN_TINT.length])
  const horn = new THREE.Color(look.rarityColor)

  node.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const cloned = list.map((material) => {
      const source = material as THREE.MeshStandardMaterial
      const next = source.clone()
      const name = next.name ?? ''
      if (name.startsWith('M_fur_dark')) next.color.copy(dark)
      else if (name.startsWith('M_fur')) next.color.copy(fur)
      else if (name.startsWith('M_horn')) next.color.copy(horn)
      else if (name.startsWith('M_eye')) {
        next.emissive = new THREE.Color(look.rarityColor)
        next.emissiveIntensity = 0.8
      }
      next.flatShading = true
      next.needsUpdate = true
      return next
    })
    mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0]
  })

  const group = new THREE.Group()
  group.name = `beast:${beast.name}`
  group.add(node)
  return group
}

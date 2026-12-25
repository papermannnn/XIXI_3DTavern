import * as THREE from 'three'
import { bakeSurface, repeatMetres, type Surface } from './surfaceMaps'

function surfaceFor(name: string): Surface | undefined {
  if (/^M_(wood|wood_light|dark|earth|earth_dark)$/.test(name)) return name === 'M_wood_light' ? 'plank' : 'timber'
  if (/^M_(stone|stone_dark|wet_stone|rock_blue|rock_light|moss|moss_dark)$/.test(name)) return 'slate'
  if (/^M_plaster$/.test(name)) return 'lime'
  if (/^M_(cloth|cloth_deep|indigo|indigo_deep|jade_deep|straw)$/.test(name)) return 'damask'
  if (/^M_(paper_cool|paper_warm2)$/.test(name)) return 'silk'
  if (/^M_(jade|jade_soft|terracotta|paper|paper_warm)$/.test(name)) return 'glaze'
  if (/^M_(brass|brass_dark|bronze|iron|gold)$/.test(name)) return 'patina'
  if (/^M_(glow_amber|glow_red|glow_jade)$/.test(name)) return 'lantern'
}

function normalStrength(surface: Surface) {
  if (surface === 'timber' || surface === 'plank') return 0.24
  if (surface === 'slate') return 0.32
  if (surface === 'damask' || surface === 'silk') return 0.16
  if (surface === 'patina') return 0.20
  if (surface === 'lantern') return 0.08
  return 0.12
}

function materialProfile(surface: Surface, source: THREE.MeshStandardMaterial) {
  switch (surface) {
    case 'timber': return { roughness: Math.max(0.56, source.roughness * 0.92), metalness: Math.min(0.08, source.metalness) }
    case 'plank': return { roughness: 0.78, metalness: 0.025 }
    case 'slate': return { roughness: source.name === 'M_wet_stone' ? 0.34 : 0.86, metalness: 0.025 }
    case 'lime': return { roughness: 0.94, metalness: 0.0 }
    case 'damask': return { roughness: 0.88, metalness: 0.0 }
    case 'silk': return { roughness: 0.82, metalness: 0.0 }
    case 'glaze': return { roughness: source.name === 'M_jade' ? 0.24 : 0.32, metalness: source.name === 'M_jade' ? 0.08 : 0.02 }
    case 'patina': return { roughness: source.name === 'M_gold' ? 0.28 : 0.43, metalness: source.name === 'M_iron' ? 0.64 : 0.58 }
    case 'lantern': return { roughness: source.name.startsWith('M_glow') ? 0.36 : 0.58, metalness: source.name.startsWith('M_glow') ? 0.0 : 0.18 }
  }
}

/** 新精修默认开启；?finish=legacy 只退回纯色基线，便于同机位 A/B。 */
export function venueFinishEnabled() {
  return typeof location === 'undefined' || new URLSearchParams(location.search).get('finish') !== 'legacy'
}

/**
 * 场馆级材质精修。只克隆并作用于本场景合批副本；sourceCache 内的 GLB 根节点、
 * loader 的共享座位材质和交互节点都不在这里写入。纹理按场景实例归属，可整体释放。
 */
export class VenueFinish {
  private readonly maps = new Map<Surface, { map: THREE.DataTexture; normal: THREE.DataTexture | null }>()
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>()
  private disposed = false
  constructor(readonly enabled = venueFinishEnabled()) {}

  private map(surface: Surface) {
    let pair = this.maps.get(surface)
    if (!pair) { pair = bakeSurface(surface); pair.map.colorSpace = THREE.SRGBColorSpace; this.maps.set(surface, pair) }
    return pair
  }

  material(source: THREE.Material) {
    if (!this.enabled || this.disposed || !(source instanceof THREE.MeshStandardMaterial) || source.map) return source
    const surface = surfaceFor(source.name)
    if (!surface || source.name.startsWith('M_seat')) return source
    const key = [source.uuid, surface, source.color.getHex(), source.emissive.getHex(), source.emissiveIntensity,
      source.opacity, source.transparent, source.side, source.roughness, source.metalness].join(':')
    const cached = this.materials.get(key)
    if (cached) return cached
    const mat = source.clone()
    const pair = this.map(surface)
    const profile = materialProfile(surface, source)
    mat.map = pair.map
    mat.normalMap = pair.normal
    mat.normalScale.set(normalStrength(surface), normalStrength(surface))
    mat.roughness = profile.roughness
    mat.metalness = profile.metalness
    // albedo 由贴图承担微差；母材色轻抬一档，避免室内暗部把木、石压成一整片黑。
    mat.color.multiplyScalar(surface === 'patina' ? 1.04 : surface === 'glaze' ? 1.09 : 1.16)
    if (surface === 'timber' || surface === 'plank' || surface === 'lime') mat.flatShading = false
    if (surface === 'slate') mat.flatShading = source.name.includes('rock') || source.name.includes('stone')
    if (surface === 'lantern') { mat.emissiveIntensity = Math.max(source.emissiveIntensity, 0.55); mat.toneMapped = false }
    mat.userData.venueOwned = true
    mat.userData.surface = surface
    mat.needsUpdate = true
    this.materials.set(key, mat)
    return mat
  }

  /** 对无法合批的多材质 / 交互网格做一次副本材质替换，绝不改 GLB sourceCache。 */
  applyObject(root: THREE.Object3D) {
    if (!this.enabled || this.disposed) return
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return
      const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const refined = sources.map((source) => this.material(source))
      if (!refined.some((material, i) => material !== sources[i])) return
      const copy = mesh.geometry.clone()
      copy.userData.venueGeometry = true
      const first = refined.find((material) => material.userData.surface) as THREE.Material | undefined
      if (first) this.project(copy, first)
      mesh.geometry = copy
      mesh.material = Array.isArray(mesh.material) ? refined : refined[0]
    })
  }

  // 将世界坐标烘入 UV：梁、墙、地板、近景桌面都保持统一米制尺度，不会贴图随节点漂移。
  project(g: THREE.BufferGeometry, mat: THREE.Material) {
    const surface = mat.userData.surface as Surface | undefined
    if (!surface || !(mat instanceof THREE.MeshStandardMaterial) || mat.map !== this.maps.get(surface)?.map) return
    const p = g.getAttribute('position'), n = g.getAttribute('normal')
    if (!p || !n) return
    const uv = new Float32Array(p.count * 2), metres = repeatMetres[surface]
    for (let i = 0; i < p.count; i++) {
      const faceUp = Math.abs(n.getY(i)) > 0.6,
        axisX = Math.abs(n.getX(i)) > Math.abs(n.getZ(i)),
        a = faceUp ? p.getX(i) : axisX ? p.getZ(i) : p.getX(i),
        b = faceUp ? p.getZ(i) : p.getY(i)
      uv[i * 2] = a / metres[0]
      uv[i * 2 + 1] = b / metres[1]
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    for (const pair of this.maps.values()) { pair.map.dispose(); pair.normal?.dispose() }
    this.maps.clear(); this.materials.clear()
  }
}

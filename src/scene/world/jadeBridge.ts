import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { assetUrl, type ManifestFile } from '../../three/loader'
import { silkFinish } from './silkStalls'

/** Both levels and all embedded maps belong exclusively to one visit to town. */
export function disposeJadeBridge(root: THREE.Group | null) {
  if (!root) return
  root.removeFromParent()
  const geometry = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  const images = new Set<ImageBitmap>()
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return
    geometry.add(node.geometry)
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) materials.add(m)
  })
  for (const g of geometry) g.dispose()
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v)
    m.dispose()
  }
  for (const tex of textures) {
    if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap) images.add(tex.image)
    tex.dispose()
  }
  for (const image of images) image.close()
  root.clear()
}

export async function loadJadeBridge(low: boolean): Promise<THREE.Group | null> {
  if (!silkFinish) return null
  try {
    const res = await fetch(assetUrl('manifest-jade-bridge.json'))
    if (!res.ok) throw new Error('bridge manifest: ' + res.status)
    const manifest: ManifestFile = await res.json()
    const loader = new GLTFLoader()
    const load = async (lod: number) => {
      const entry = manifest.assets.find(a => a.lod === lod && a.asset_key === 'SM_jade_bridge_L' + lod)
      if (!entry) return null
      try {
        const { scene } = await loader.loadAsync(assetUrl(entry.file))
        if (!scene.getObjectByName('JadeBridge')) {
          disposeJadeBridge(scene)
          return null
        }
        return scene
      } catch (err) {
        console.warn('[market] ' + entry.asset_key, err)
        return null
      }
    }
    const [near, far] = low ? [null, await load(1)] : await Promise.all([load(0), load(1)])
    if (!near && !far) return null
    const root = new THREE.Group()
    root.name = 'bridge'
    const levels = new THREE.LOD()
    for (const model of [near, far]) {
      if (!model) continue
      model.name = model === near ? 'jade:L0' : 'jade:L1'
      model.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return
        node.castShadow = node.receiveShadow = true
        // ReflectionPass traverses meshes even in an inactive LOD branch.
        node.userData.skipReflection = !!far && model === near
      })
      model.visible = levels.levels.length === 0
      levels.addLevel(model, model.visible ? 0 : 26, .12)
    }
    return root.add(levels)
  } catch (err) {
    console.warn('[market] falling back to stone bridge', err)
    return null
  }
}

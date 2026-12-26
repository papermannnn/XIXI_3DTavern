import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { assetUrl, type ManifestFile } from '../../three/loader'

// Only the market owns these assets. Never change the main loader's cached GLBs.
export const silkFinish = typeof location === 'undefined' || new URLSearchParams(location.search).get('finish') !== 'legacy'
const goods = ['fruit', 'tea', 'wine', 'books', 'flowers'] as const
const canopy = [0x9f3e30, 0x207065, 0x762e40, 0x32577b, 0x885470]

function release(roots: THREE.Object3D[], variants: THREE.Material[]) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>(variants)
  const textures = new Set<THREE.Texture>()
  for (const root of roots) root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return
    geometries.add(node.geometry)
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) materials.add(m)
  })
  for (const g of geometries) g.dispose()
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v)
    m.dispose()
  }
  const images = new Set<ImageBitmap>()
  for (const t of textures) {
    if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) images.add(t.image)
    t.dispose()
  }
  for (const image of images) image.close()
}

// Each file holds an aligned frame and five mutually exclusive merchandise groups.
// A missing level must never suppress the other level or block entering town.
export async function loadSilkStalls(low: boolean) {
  if (!silkFinish) return null
  try {
    const res = await fetch(assetUrl('manifest-silk.json'))
    if (!res.ok) throw new Error('manifest-silk: ' + res.status)
    const manifest: ManifestFile = await res.json()
    const loader = new GLTFLoader()
    async function load(lod: number) {
      const key = 'SM_silk_stalls_L' + lod
      const entry = manifest.assets.find(a => a.asset_key === key && a.lod === lod)
      if (!entry) return null
      try {
        const { scene } = await loader.loadAsync(assetUrl(entry.file))
        if (['frame', ...goods].some(name => !scene.getObjectByName(name))) {
          release([scene], [])
          throw new Error('missing component in ' + key)
        }
        return scene
      } catch (error) {
        console.warn('[market] ' + key, error)
        return null
      }
    }
    const [near, far] = low ? [null, await load(1)] : await Promise.all([load(0), load(1)])
    const roots = [near, far].filter((r): r is THREE.Group => !!r)
    if (!roots.length) return null
    const variants = new Map<string, THREE.MeshStandardMaterial>()
    const lamps = new Set<THREE.MeshStandardMaterial>()
    const mounts: THREE.Group[] = []
    function build(index: number) {
      const kind = index % goods.length
      const group = new THREE.Group()
      group.name = 'stall'
      // Slot 1 owns the wayfarer register; its desk items are mounted by market.ts.
      const frameOnly = index === 1
      group.userData.trade = frameOnly ? 'wayfarers' : goods[kind]
      const levels = new THREE.LOD()
      for (const source of roots) {
        const model = new THREE.Group()
        model.name = source === near ? 'silk:L0' : 'silk:L1'
        model.add(source.getObjectByName('frame')!.clone(true))
        if (!frameOnly) model.add(source.getObjectByName(goods[kind])!.clone(true))
        function finish(m: THREE.Material) {
          if (!(m instanceof THREE.MeshStandardMaterial)) return m
          if (m.name === 'M_silk_lamp') lamps.add(m)
          if (m.name !== 'M_silk_canopy') return m
          const key = m.uuid + ':' + kind
          if (!variants.has(key)) {
            const variant = m.clone()
            variant.color.setHex(canopy[kind])
            variants.set(key, variant)
          }
          return variants.get(key)!
        }
        model.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return
          node.castShadow = node.receiveShadow = true
          node.material = Array.isArray(node.material) ? node.material.map(finish) : finish(node.material)
        })
        model.visible = levels.levels.length === 0
        levels.addLevel(model, model.visible ? 0 : 12, 0.12)
      }
      group.add(levels)
      mounts.push(group)
      return { group, halfWidth: 1.435, halfDepth: 0.865, lanterns: [[0.98, 1.90, 0.61] as [number, number, number]] }
    }
    return { build, update(lantern: number) {
      for (const paper of lamps) paper.emissiveIntensity = 0.19 + lantern * 1.42
    }, dispose() {
      // Detach clones first: the engine subsequently disposes its procedural tree.
      for (const group of mounts) group.removeFromParent()
      release(roots, [...variants.values()])
    } }
  } catch (error) {
    console.warn('[market] using procedural stalls', error)
    return null
  }
}

export type SilkStalls = Awaited<ReturnType<typeof loadSilkStalls>>
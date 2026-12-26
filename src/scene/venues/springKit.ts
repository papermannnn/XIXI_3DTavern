import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { assetUrl, type ManifestFile } from '../../three/loader'
import { venueFinishEnabled } from './finish'

const PARTS = ['spring_cliff', 'spring_peaks', 'spring_lantern', 'spring_entry_rock'] as const

// Only dispose this GLB's resources. The original scene and its loader cache remain reusable.
function release(source: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  const images = new Set<ImageBitmap>()
  source.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return
    geometries.add(node.geometry)
    for (const mat of Array.isArray(node.material) ? node.material : [node.material]) materials.add(mat)
  })
  for (const g of geometries) g.dispose()
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v)
    m.dispose()
  }
  for (const texture of textures) {
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) images.add(texture.image)
    texture.dispose()
  }
  for (const bitmap of images) bitmap.close()
}

function meshes(source: THREE.Group, name: typeof PARTS[number]) {
  const part = source.getObjectByName(name)
  const result: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = []
  part?.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return
    const g = node.geometry
    if (!(node.material instanceof THREE.MeshStandardMaterial) || !g.index?.count ||
        ['position', 'normal', 'color', 'uv'].some(key => !g.getAttribute(key))) throw Error(`Invalid ${name}`)
    result.push(node)
  })
  const expected = name === 'spring_lantern' ? 4 : name === 'spring_entry_rock' ? 2 : 1
  if (result.length !== expected) throw Error(`Missing ${name} primitives`)
  return result
}

function prepare(source: THREE.Group, lod: number) {
  const [walls, peaks, lamps, entries] = PARTS.map(key => meshes(source, key))
  if (![...walls, ...peaks].every(m => m.material.map && m.material.normalMap) ||
      !lamps.some(m => m.material.name === 'M_spring_paper' && m.material.emissive.getHex())) throw Error('Incomplete spring materials')
  source.updateMatrixWorld(true)
  const group = new THREE.Group()
  group.name = 'silk-spring:L' + lod
  let disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    group.removeFromParent()
    for (const m of group.children) if (m instanceof THREE.InstancedMesh) m.dispose()
    group.clear()
    release(source)
  }
  // Install after the floor-contact pass, before the scene merges ordinary SM_ props.
  function install(root: THREE.Group) {
    if (disposed || group.parent) return
    const items = (key: string) => root.children.filter(n => n.name === key)
    const cliff = items('SM_spring_cliff_shell_L0')
    const ridge = items('SM_spring_far_peaks_L0')
    const lanterns = items('SM_spring_stone_lantern_L0')
    const entryRocks = items('SM_spring_entry_rock_L0')
    const old = [...cliff, ...ridge, ...lanterns, ...entryRocks]
    if (cliff.length !== 1 || ridge.length !== 1 || lanterns.length !== 7 || entryRocks.length !== 2 || old.some(n => n.userData.anchorKey)) {
      dispose()
      return
    }
    try {
      for (const n of old) n.updateMatrix()
      for (const [mesh, place] of [[walls[0], cliff[0]], [peaks[0], ridge[0]]] as const) {
        const part = new THREE.Mesh(mesh.geometry, mesh.material)
        part.name = mesh === walls[0] ? 'spring-cliff' : 'spring-ridges'
        part.matrix.multiplyMatrices(place.matrix, mesh.matrixWorld)
        part.matrixAutoUpdate = false
        part.castShadow = part.receiveShadow = mesh === walls[0]
        group.add(part)
      }
      const matrix = new THREE.Matrix4()
      for (const primitive of lamps) {
        const batch = new THREE.InstancedMesh(primitive.geometry, primitive.material, lanterns.length)
        group.add(batch)
        batch.name = 'spring-lamps:' + primitive.material.name
        batch.castShadow = batch.receiveShadow = primitive.material.name !== 'M_spring_paper'
        lanterns.forEach((oldLamp, index) => batch.setMatrixAt(index, matrix.multiplyMatrices(oldLamp.matrix, primitive.matrixWorld)))
        batch.instanceMatrix.needsUpdate = true
        batch.computeBoundingSphere()
      }
      for (const primitive of entries) {
        const batch = new THREE.InstancedMesh(primitive.geometry, primitive.material, entryRocks.length)
        group.add(batch)
        batch.name = 'spring-entry-rocks:' + primitive.material.name
        batch.castShadow = batch.receiveShadow = true
        entryRocks.forEach((oldRock, index) => batch.setMatrixAt(index, matrix.multiplyMatrices(oldRock.matrix, primitive.matrixWorld)))
        batch.instanceMatrix.needsUpdate = true
        batch.computeBoundingSphere()
      }
    } catch (err) {
      dispose()
      if (import.meta.env.DEV) console.warn('[spring] using original geometry', err)
      return
    }
    root.remove(...old)
    root.add(group)
  }
  return { install, dispose }
}

export type SpringSilk = ReturnType<typeof prepare>

export async function loadSilkSpring(low: boolean): Promise<SpringSilk | null> {
  if (!venueFinishEnabled()) return null
  try {
    const res = await fetch(assetUrl('manifest-silk-spring.json'))
    if (!res.ok) return null
    const manifest: ManifestFile = await res.json()
    const loader = new GLTFLoader()
    for (const lod of low ? [1] : [0, 1]) {
      const key = 'SM_silk_spring_L' + lod
      const entry = manifest.assets.find(a => a.asset_key === key && a.lod === lod && a.scene_id === 'hot_spring')
      if (!entry || entry.file !== `gltf/${key}.glb`) continue
      let scene: THREE.Group | undefined
      try {
        scene = (await loader.loadAsync(assetUrl(entry.file))).scene
        return prepare(scene, lod)
      } catch (err) {
        if (scene) release(scene)
        if (import.meta.env.DEV) console.warn('[spring] unavailable ' + key, err)
      }
    }
  } catch (err) {
    if (import.meta.env.DEV) console.warn('[spring] using original assets', err)
  }
  return null
}

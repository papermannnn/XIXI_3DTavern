import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

// 资产加载层：只认 assets/manifest.json，不手写 .glb 路径。
// 单件资产在 Blender 里已经 baked 世界朝向与原点，这里只做 clone / 换材质。

export interface AssetEntry {
  asset_key: string
  file: string
  scene_id: string
  size_m: [number, number, number]
  lod: number
  material_slots: string[]
  triangles: number
  vertices: number
  note?: string
}

export interface ManifestFile {
  version: number
  generated_by: string
  scene_id: string
  assets: AssetEntry[]
}

export type SeatState = 'empty' | 'taken' | 'mine'

let manifestPromise: Promise<Map<string, AssetEntry>> | null = null
const sourceCache = new Map<string, THREE.Object3D>()
const loadLog: { key: string; ms: number; triangles: number }[] = []

// 资产清单分文件产出（每个 Blender 批次一份），前端合并成一张表：
//   manifest.json         大堂批次（build_hall.py）
//   manifest-venue.json   场所套件（build_venue.py）
//   manifest-actors.json  角色批次（build_actors.py）
//   manifest-facade.json  建筑门面批次（build_facade.py）
//   manifest-beasts.json  灵兽批次（build_beasts.py）
//   manifest-refine.json  五景精修批次（build_refine.py）
//   manifest-story.json   第一夜故事信物（build_story.py）
/** 把 publicDir 内的相对路径（如 gltf/x.glb）拼到 BASE_URL 下，去掉首尾多余斜杠。 */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, '')
  return `${base}/${path.replace(/^\/+/, '')}`
}

const MANIFESTS = [
  'manifest.json',
  'manifest-venue.json',
  'manifest-actors.json',
  'manifest-facade.json',
  'manifest-beasts.json',
  'manifest-refine.json',
  'manifest-story.json',
].map(assetUrl)

export async function loadManifest(): Promise<Map<string, AssetEntry>> {
  if (!manifestPromise) {
    manifestPromise = Promise.all(
      MANIFESTS.map(async (path) => {
        const res = await fetch(path)
        // 可选清单 404 不算错（批次还没产出）
        if (!res.ok) return [] as AssetEntry[]
        const file = (await res.json()) as ManifestFile
        return file.assets
      }),
    ).then((groups) => {
      const map = new Map<string, AssetEntry>()
      for (const list of groups) for (const asset of list) map.set(asset.asset_key, asset)
      if (!map.size) throw new Error('No asset manifest is available.')
      return map
    })
  }
  return manifestPromise
}

export function assetLoadLog() {
  return loadLog.slice()
}

async function loadSource(key: string): Promise<THREE.Object3D> {
  const cached = sourceCache.get(key)
  if (cached) return cached
  const manifest = await loadManifest()
  const entry = manifest.get(key)
  if (!entry) throw new Error(`Asset not found in manifest: ${key}`)
  const started = performance.now()
  const gltf = await new GLTFLoader().loadAsync(assetUrl(entry.file))
  const root = gltf.scene
  root.name = key
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true
      obj.receiveShadow = true
      const mesh = obj as THREE.Mesh
      mesh.frustumCulled = true
    }
  })
  sourceCache.set(key, root)
  loadLog.push({ key, ms: Math.round(performance.now() - started), triangles: entry.triangles })
  return root
}

// 名字必须是 M_seat：换色时靠材质名识别槽位，换上去的实例也必须能再次被识别（否则只能换一次）
// 三态材质是**全局共享**的单例，拆场景时不能被 dispose，否则下次换色会重新上传
const SEAT_MATERIALS: Record<SeatState, THREE.MeshStandardMaterial> = {
  empty: new THREE.MeshStandardMaterial({ name: 'M_seat', color: 0x46565b, roughness: 0.82, metalness: 0.08, flatShading: true, emissive: 0x0a1214, emissiveIntensity: 0.6 }),
  taken: new THREE.MeshStandardMaterial({ name: 'M_seat', color: 0x9a7a45, roughness: 0.72, metalness: 0.1, flatShading: true, emissive: 0x241a08, emissiveIntensity: 0.9 }),
  mine: new THREE.MeshStandardMaterial({ name: 'M_seat', color: 0x54c2a4, roughness: 0.6, metalness: 0.12, flatShading: true, emissive: 0x0f3a30, emissiveIntensity: 1.2 }),
}

for (const material of Object.values(SEAT_MATERIALS)) material.userData.shared = true

export function setSeatState(root: THREE.Object3D, state: SeatState) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const material = mesh.material
    if (Array.isArray(material)) {
      mesh.material = material.map((m) => (m.name?.startsWith('M_seat') ? SEAT_MATERIALS[state] : m))
    } else if ((material as THREE.Material)?.name?.startsWith('M_seat')) {
      mesh.material = SEAT_MATERIALS[state]
    }
  })
}

export async function instantiate(key: string, options: { seatState?: SeatState } = {}): Promise<THREE.Object3D> {
  const source = await loadSource(key)
  const cloned = source.clone(true)
  cloned.name = key
  if (options.seatState) setSeatState(cloned, options.seatState)
  return cloned
}

export async function preload(keys: string[]): Promise<void> {
  await Promise.all(keys.map((key) => loadSource(key)))
}

/** 预加载一批「可能还没产出」的资产：缺哪个跳过哪个，不抛错 */
export async function preloadOptional(keys: string[]): Promise<string[]> {
  const missing: string[] = []
  await Promise.all(
    keys.map(async (key) => {
      try {
        await loadSource(key)
      } catch {
        missing.push(key)
      }
    }),
  )
  return missing
}

/** 同步取已加载资产的克隆（角色这类要即时出场的用）；没预加载就返回 null */
export function cloneLoaded(key: string): THREE.Object3D | null {
  const source = sourceCache.get(key)
  if (!source) return null
  const cloned = source.clone(true)
  cloned.name = key
  return cloned
}

export function isLoaded(key: string) {
  return sourceCache.has(key)
}

export function assetStats() {
  const manifestAssets = [...sourceCache.keys()]
  return { loaded: manifestAssets.length, keys: manifestAssets, log: assetLoadLog() }
}

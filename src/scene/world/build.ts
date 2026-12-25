import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clamp, mulberry32 } from './noise'

/**
 * 几何累加器：把成百上千个小构件按「材质桶」合并成极少的 draw call。
 * 合并前统一补齐 position / normal / uv / color 四件套，并烘焙一层「近地压暗」AO。
 * 非索引几何 + 逐面法线 = 天然的平面着色。
 */
export interface AddOptions {
  pos?: [number, number, number]
  rot?: [number, number, number]
  scale?: number | [number, number, number]
  color?: THREE.ColorRepresentation
  jitter?: number
  groundAo?: boolean
}

function normalize(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  let out: THREE.BufferGeometry = geo
  if (out.index) {
    const converted = out.toNonIndexed()
    out.dispose?.()
    out = converted
  }
  if (!out.attributes.normal) out.computeVertexNormals()
  if (!out.attributes.uv) {
    const count = out.attributes.position.count
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
  }
  return out
}

export class GeoBuilder {
  private materials: Record<string, THREE.Material>
  private buckets = new Map<string, { material: THREE.Material; list: THREE.BufferGeometry[] }>()
  private seed: number
  aoFloor = 0.66
  aoHeight = 1.9

  constructor(materials: Record<string, THREE.Material>, seed = 1) {
    this.materials = materials
    this.seed = seed
  }

  add(key: string, geo: THREE.BufferGeometry, options: AddOptions = {}) {
    const material = this.materials[key]
    if (!material) throw new Error('Unknown material bucket: ' + key)
    const g = normalize(geo)
    const matrix = new THREE.Matrix4()
    const pos = options.pos ?? [0, 0, 0]
    const rot = options.rot ?? [0, 0, 0]
    const scl = typeof options.scale === 'number' ? [options.scale, options.scale, options.scale] : options.scale ?? [1, 1, 1]
    matrix.compose(
      new THREE.Vector3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      new THREE.Vector3(scl[0], scl[1], scl[2]),
    )
    g.applyMatrix4(matrix)

    const count = g.attributes.position.count
    const posAttr = g.attributes.position
    const colors = new Float32Array(count * 3)
    const base = new THREE.Color(options.color ?? 0xffffff)
    const jitter = options.jitter ?? 0.05
    const rand = mulberry32(this.seed + count * 7 + this.buckets.size * 131)
    const useAo = options.groundAo !== false
    for (let i = 0; i < count; i += 3) {
      const j = 1 + (rand() - 0.5) * 2 * jitter
      for (let k = 0; k < 3; k += 1) {
        const y = posAttr.getY(i + k)
        const ao = useAo ? this.aoFloor + (1 - this.aoFloor) * clamp(y / this.aoHeight, 0, 1) : 1
        const shade = j * ao
        colors[(i + k) * 3] = base.r * shade
        colors[(i + k) * 3 + 1] = base.g * shade
        colors[(i + k) * 3 + 2] = base.b * shade
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const bucket = this.buckets.get(key)
    if (bucket) bucket.list.push(g)
    else this.buckets.set(key, { material, list: [g] })
    return this
  }

  /** 合并成实体网格。组内每个材质桶一个 draw call。 */
  build(name = 'merged'): THREE.Group {
    const group = new THREE.Group()
    group.name = name
    for (const [key, bucket] of this.buckets) {
      if (!bucket.list.length) continue
      const merged = bucket.list.length === 1 ? bucket.list[0] : mergeGeometries(bucket.list, false)
      if (!merged) {
        console.warn('[geo] 合并失败：' + key)
        continue
      }
      if (bucket.list.length > 1) for (const g of bucket.list) g.dispose()
      merged.computeBoundingSphere()
      const mesh = new THREE.Mesh(merged, bucket.material)
      mesh.name = key
      mesh.castShadow = true
      mesh.receiveShadow = true
      group.add(mesh)
    }
    this.buckets.clear()
    return group
  }
}

/** 卡通渐变：5 档柔和色阶，直接光被打成带状，是二次元质感的主要来源 */
export function toonGradient(levels: number[] = [0.3, 0.55, 0.74, 0.9, 1.0]) {
  const data = new Uint8Array(levels.length * 4)
  levels.forEach((v, i) => {
    const byte = Math.round(clamp(v, 0, 1) * 255)
    data[i * 4] = byte
    data[i * 4 + 1] = byte
    data[i * 4 + 2] = byte
    data[i * 4 + 3] = 255
  })
  const tex = new THREE.DataTexture(data, levels.length, 1, THREE.RGBAFormat)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry?.dispose?.()
    const list = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const material of list) {
      if (material?.userData?.shared) continue
      material?.dispose?.()
    }
  })
}

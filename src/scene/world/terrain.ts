import * as THREE from 'three'
import type { WorldMaterials } from './materials'
import {
  FALLS,
  PAGODA_PAD,
  SHRINE_LEDGE,
  buildFalls,
  buildMist,
  buildPines,
  buildRanges,
  buildTerrainMesh,
  createPineMaterial,
  createTerrainMaterial,
  createValleyUniforms,
  valleyHeight,
  type ValleyAnchor,
} from './peaks'

export { FALLS, PAGODA_PAD, SHRINE_LEDGE, valleyHeight }
export type { ValleyAnchor }

/**
 * 坐标均在山谷根节点内，世界缩放为 (1.24, 0.78, 1.24)。
 * 镇内此接口给出街面标高；山阶、台地等精确高度请用 valleyHeight。
 */
export function terrainHeight(x: number, z: number): number {
  if (Math.abs(x) <= 50 && z >= -55 && z <= 55) return 0
  return valleyHeight(x, z)
}

interface ValleyWeather {
  skyMid: THREE.Color
  rain: number
  sunDir: THREE.Vector3
  sunColor: THREE.Color
}

export interface ValleyRefs {
  group: THREE.Group
  dispose: () => void
  update: (time: number, fog: THREE.Color, weather?: ValleyWeather) => void
  /** 返回可植树三角面上的局部标高，建筑、河道、陡崖和树线以上返回 null。 */
  forestFloor: (x: number, z: number) => number | null
  anchors: ValleyAnchor[]
}

export const VALLEY_ANCHORS: ValleyAnchor[] = [
  {
    name: 'pagoda-pad',
    x: PAGODA_PAD.x,
    y: PAGODA_PAD.y,
    z: PAGODA_PAD.z,
    note: 'Hilltop pagoda pad: top at y=11.6, level area x -21.8..-12.2 / z -68.8..-57.2 (9.6×11.6 m), 1.3 m natural edge, cliffs on all sides.',
  },
  {
    name: 'shrine-ledge',
    x: SHRINE_LEDGE.x,
    y: SHRINE_LEDGE.y,
    z: SHRINE_LEDGE.z,
    note: 'Mid-slope shrine ledge: y=21.5, level radius about 3.2 m; mountain on the west, gorge on the east.',
  },
  {
    name: 'falls-top',
    x: FALLS.x,
    y: FALLS.topY,
    z: FALLS.zTop,
    note: 'Falls lip sits on the cliff edge; the source is the short stream below the main hall terrace.',
  },
  {
    name: 'falls-base',
    x: FALLS.x,
    y: FALLS.baseY,
    z: -64.0,
    note: 'Falls plunge point: water surface at -0.88, spray and foam radius about 5 m; the channel runs south from here.',
  },
]

/**
 * 构建整座山谷：地形 + 远山 + 瀑布 + 雾带 + 松林。
 * Mesh 几何交给引擎；瀑布粒子和按场景创建的雾材质由山谷释放。
 */
export function buildValley(materials: WorldMaterials): ValleyRefs {
  const uniforms = createValleyUniforms()
  const group = new THREE.Group()
  group.name = 'valley'

  const terrainMaterial = createTerrainMaterial(materials, uniforms)
  const pineMaterial = createPineMaterial(materials, uniforms)

  const { mesh: terrain, forestFloor } = buildTerrainMesh(terrainMaterial)
  group.add(terrain)

  const ranges = buildRanges(uniforms)
  group.add(ranges)

  const falls = buildFalls(uniforms)
  group.add(falls.group)

  const mist = buildMist()
  group.add(mist.group)

  const pines = buildPines(pineMaterial, (x, z) => forestFloor(x, z, true))
  group.add(pines)

  const mistColor = new THREE.Color()
  const update = (time: number, fog: THREE.Color, weather?: ValleyWeather) => {
    uniforms.uTime.value = time
    if (weather) {
      uniforms.uSunDir.value.copy(weather.sunDir)
      uniforms.uSunColor.value.copy(weather.sunColor)
    }
    uniforms.uFog.value.copy(fog)
    uniforms.uRain.value = weather?.rain ?? 0
    uniforms.uCool.value.copy(fog).lerp(weather?.skyMid ?? fog, 0.64)
    uniforms.uCool.value.r *= 0.78
    mistColor.copy(fog).lerp(uniforms.uCool.value, 0.16).multiplyScalar(1.24)
    falls.foam.material.color.copy(mistColor)
    for (let i = 0; i < mist.items.length; i += 1) {
      const item = mist.items[i]
      const s = item.sprite
      s.position.x = item.base.x + Math.sin(time * 0.05 + item.phase) * item.drift
      s.position.y = item.base.y + Math.sin(time * 0.075 + item.phase * 1.7) * 0.55
      const mat = s.material as THREE.SpriteMaterial
      mat.color.copy(mistColor)
      mat.opacity = item.opacity * (0.86 + 0.14 * Math.sin(time * 0.13 + item.phase * 2.3) + uniforms.uRain.value * 0.35)
    }
  }

  const dispose = () => {
    // 引擎只遍历 Mesh。云雾贴图与 Sprite 几何是跨场景共用的，不在此处释放。
    pineMaterial.map?.dispose()
    pineMaterial.dispose()
    terrainMaterial.dispose()
    uniforms.uWash.value.dispose()
    ranges.traverse(node => { if (node instanceof THREE.Mesh) node.material.dispose() })
    falls.spray.geometry.dispose()
    falls.spray.material.dispose()
    falls.sheet.material.dispose()
    falls.foam.material.dispose()
    falls.impact.material.dispose()
    for (const { sprite } of mist.items) sprite.material.dispose()
  }

  return { group, update, dispose, forestFloor, anchors: VALLEY_ANCHORS }
}

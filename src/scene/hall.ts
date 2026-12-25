import * as THREE from 'three'
import { instantiate, setSeatState, type SeatState } from '../three/loader'
import { buildHallGallery, type HallGalleryLayout } from './hall-gallery'
import {
  HEARTH_LIGHT_POS,
  LANTERN_HANG_Y,
  SHELL_FLOOR_Y,
  type SceneLayout,
} from '../data/placement'

/** 独立地板资产（SM_floor_L0）的厚度：底面在 y=0，行走面在 y=0.2 */
const FLOOR_ASSET_TOP = 0.2

export interface HallRefs {
  root: THREE.Group
  /** seat_key -> 座位 .glb 实例 */
  seatNodes: Map<string, THREE.Object3D>
  anchorPoints: Map<string, THREE.Vector3>
  lanterns: THREE.Object3D[]
  hearthLight: THREE.PointLight | null
  lanternLights: THREE.PointLight[]
  stats: { meshes: number; triangles: number }
}

export function countStats(root: THREE.Object3D) {
  let meshes = 0
  let triangles = 0
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    meshes += 1
    const geo = mesh.geometry as THREE.BufferGeometry
    const index = geo.getIndex()
    const pos = geo.getAttribute('position')
    const instances = mesh instanceof THREE.InstancedMesh ? mesh.count : 1
    triangles += instances * (index?.count ?? pos?.count ?? 0) / 3
  })
  return { meshes, triangles: Math.round(triangles) }
}

function place(node: THREE.Object3D, pos: readonly number[], yaw = 0) {
  node.position.set(pos[0], pos[1], pos[2])
  node.rotation.y = yaw
}

/**
 * 按布局 JSON 搭出任意场景（大堂 / 茶舍 / 灵泉）。
 * 本函数不含任何手写坐标：位置、朝向、资产 key 全部来自 src/data/placement/*.json。
 */
export async function buildScene(layout: SceneLayout & { gallery?: HallGalleryLayout }, options: { customLights?: boolean } = {}): Promise<HallRefs> {
  const root = new THREE.Group()
  root.name = layout.scene_id
  const seatNodes = new Map<string, THREE.Object3D>()
  const lanterns: THREE.Object3D[] = []
  const lanternLights: THREE.PointLight[] = []

  // 1) 建筑壳（大堂）或基础地板（茶舍 / 灵泉）
  if (layout.shell) {
    const shell = await instantiate(layout.shell)
    shell.position.y = -SHELL_FLOOR_Y
    root.add(shell)
  }
  if (layout.floor) {
    const floor = await instantiate(layout.floor)
    floor.position.y = -FLOOR_ASSET_TOP
    root.add(floor)
  }

  // 2) 固定陈设
  const props = await Promise.all(layout.props.map((prop) => instantiate(prop.asset)))
  layout.props.forEach((prop, i) => {
    place(props[i], prop.pos, prop.yaw ?? 0)
    props[i].name = props[i].name || prop.asset
    if (prop.anchor) props[i].userData.anchorKey = prop.anchor
    root.add(props[i])
  })

  // 整段东楼共用一个可拾取根节点。旧六级梯已从陈设和预加载清单移除。
  if (layout.gallery) root.add(buildHallGallery(layout.gallery, layout.colliders))

  // 3) 桌子 / 泉池：asset 为空 = 纯语义分组；几何已经由 props 摆过的，不再重复实例化
  const coveredByProp = (table: (typeof layout.tables)[number]) =>
    layout.props.some(
      (p) =>
        p.asset === table.asset &&
        Math.abs(p.pos[0] - table.center[0]) < 0.01 &&
        Math.abs(p.pos[2] - table.center[2]) < 0.01,
    )
  const withAsset = layout.tables.filter((t) => Boolean(t.asset) && !coveredByProp(t))
  const tableNodes = await Promise.all(withAsset.map((t) => instantiate(t.asset)))
  withAsset.forEach((table, i) => {
    place(tableNodes[i], table.center)
    tableNodes[i].userData.tableKey = table.key
    tableNodes[i].userData.anchorKey = 'tables'
    root.add(tableNodes[i])
  })
  for (const table of layout.tables) {
    if (table.asset) continue
    const marker = new THREE.Object3D()
    marker.name = `group:${table.key}`
    marker.position.set(table.center[0], 0, table.center[2])
    marker.userData.tableKey = table.key
    root.add(marker)
  }

  // 4) 桌面小物
  if (layout.tableware.length) {
    const ware = await Promise.all(layout.tableware.map(() => instantiate('SM_tableware_L0')))
    layout.tableware.forEach((w, i) => {
      place(ware[i], w.pos, w.yaw ?? 0)
      root.add(ware[i])
    })
  }

  // 5) 座位
  const seatInstances = await Promise.all(layout.seats.map((s) => instantiate(s.asset)))
  layout.seats.forEach((seat, i) => {
    const node = seatInstances[i]
    place(node, seat.pos, seat.yaw)
    node.name = `seat:${seat.seatKey}`
    node.userData.seatKey = seat.seatKey
    seatNodes.set(seat.seatKey, node)
    root.add(node)
  })

  // 6) 灯笼（吊点枢轴，绕顶棚吊点摆动）
  if (layout.lanterns.length) {
    const lanternNodes = await Promise.all(layout.lanterns.map(() => instantiate('SM_lantern_L0')))
    layout.lanterns.forEach((pos, i) => {
      const pivot = new THREE.Group()
      pivot.name = `lantern-pivot:${i}`
      pivot.position.set(pos[0], LANTERN_HANG_Y, pos[2])
      lanternNodes[i].position.set(0, -LANTERN_HANG_Y, 0)
      pivot.add(lanternNodes[i])
      lanterns.push(pivot)
      root.add(pivot)
      if (!options.customLights) {
        const light = new THREE.PointLight(0xffb066, 26, 15, 1.7)
        light.position.set(pos[0], 4.45, pos[2])
        root.add(light)
        lanternLights.push(light)
      }
    })
  }

  // 7) 横梁
  if (layout.beams.length) {
    const beams = await Promise.all(layout.beams.map(() => instantiate('SM_beam_L0')))
    layout.beams.forEach((pos, i) => {
      place(beams[i], pos)
      root.add(beams[i])
    })
  }

  // 7.5) 露天场所没有顶棚挡光，补两盏高位柔光，避免整场发黑
  if (!layout.shell && !options.customLights) {
    const fillA = new THREE.PointLight(0xbfd2dc, 42, 26, 1.5)
    fillA.position.set(0, 6.4, -2.0)
    root.add(fillA)
    const fillB = new THREE.PointLight(0xd8c39a, 34, 24, 1.5)
    fillB.position.set(0, 5.6, 6.5)
    root.add(fillB)
  }

  // 8) 壁炉火光（只有带 hearth 锚点的场景）
  let hearthLight: THREE.PointLight | null = null
  if (layout.anchors.hearth && !options.customLights) {
    hearthLight = new THREE.PointLight(0xff8a45, 45, 18, 1.7)
    hearthLight.position.set(HEARTH_LIGHT_POS[0], HEARTH_LIGHT_POS[1], HEARTH_LIGHT_POS[2])
    root.add(hearthLight)
  }

  const anchorPoints = new Map<string, THREE.Vector3>()
  for (const [key, pos] of Object.entries(layout.anchors)) {
    anchorPoints.set(key, new THREE.Vector3(pos[0], pos[1], pos[2]))
  }

  return { root, seatNodes, anchorPoints, lanterns, hearthLight, lanternLights, stats: countStats(root) }
}

export function applySeatState(node: THREE.Object3D | undefined, state: SeatState) {
  if (!node) return
  setSeatState(node, state)
}

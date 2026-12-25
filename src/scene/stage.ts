import * as THREE from 'three'
import { SPIRIT_ROOT_COLOR, type Look } from '../data/appearance'
import { buildStandingStoryActor, type StoryActor } from './actors'

/**
 * 演出舞台（D1）：只播服务端已经裁定的事实。
 *
 * 出发过场：三名队员从大厅中央走向门口，踏进门洞光柱后淡出。
 * 全部是视觉层，不参与任何判定；时长与镜头都由这里控制。
 */
export interface StageCue {
  /** 每帧推进；返回 true 表示演出结束 */
  update: (dt: number) => boolean
  dispose: () => void
}

const PARTY: { name: string; look: Look }[] = [
  { name: 'Lin Qiao', look: { gender: 'Female', root: 'metal', realm: 'foundation', robeColor: SPIRIT_ROOT_COLOR.metal, hairBun: true } },
  { name: 'Shen An', look: { gender: 'Male', root: 'wood', realm: 'qi_refining', robeColor: SPIRIT_ROOT_COLOR.wood, hairBun: false } },
  { name: 'Su Wenxue', look: { gender: 'Female', root: 'fire', realm: 'qi_refining', robeColor: SPIRIT_ROOT_COLOR.fire, hairBun: true } },
]

function setFigureOpacity(node: THREE.Object3D, opacity: number) {
  node.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    list.forEach((m) => {
      const std = m as THREE.MeshStandardMaterial
      std.transparent = opacity < 1 || std.transparent
      std.opacity = Math.max(0, opacity)
    })
  })
}

export function playDeparture(scene: THREE.Scene, options: { doorZ: number; fromZ?: number } ): StageCue {
  const group = new THREE.Group()
  group.name = 'stage:departure'
  const fromZ = options.fromZ ?? 4.2
  const doorZ = options.doorZ
  const pathLen = doorZ - fromZ

  const figures: { node: StoryActor; offset: number; x: number; z: number }[] = []
  PARTY.forEach((member, i) => {
    const node = buildStandingStoryActor(member.name, member.look, { lantern: i === 0 })
    if (!node) return
    const x = (i - 1) * 0.62
    const z = fromZ + (i % 2) * 0.35
    node.position.set(x, 0, z)
    node.rotation.y = Math.PI
    node.update(0, 0, 0)
    group.add(node)
    figures.push({ node, offset: i * 0.18, x, z })
  })

  // 门口光柱：低模圆柱 + 加法混合，只为氛围
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.35, 4.2, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  )
  beam.position.set(0, 2.3, doorZ - 0.6)
  group.add(beam)

  const light = new THREE.PointLight(0xffc98a, 0, 12, 2)
  light.position.set(0, 2.4, doorZ - 1.2)
  group.add(light)

  scene.add(group)

  let t = 0
  const total = 3.0

  return {
    update(dt: number) {
      t += dt
      const p = Math.min(1, t / total)
      for (const { node, offset, x, z } of figures) {
        const local = Math.max(0, Math.min(1, (p - offset) / (1 - offset)))
        const dist = pathLen * local
        node.position.set(x, 0, z + pathLen * local)
        node.update(t, dist, pathLen)
        const fade = local > 0.72 ? 1 - (local - 0.72) / 0.28 : 1
        setFigureOpacity(node, fade)
        if (node.lantern) {
          const l = node.lantern
          l.arm.rotation.x = l.arm.rotation.x * 0.5 + 0.07
          l.arm.rotation.z = 0.15
          l.elbow.rotation.x = l.elbow.rotation.x * 0.6 + 0.16
          l.group.rotation.x = -(l.arm.rotation.x + l.elbow.rotation.x)
          l.group.rotation.z = -l.arm.rotation.z
          l.light.visible = fade > 0.02
          l.light.intensity = l.base * fade
        }
      }
      const beamP = Math.sin(Math.min(1, p * 1.4) * Math.PI)
      ;(beam.material as THREE.MeshBasicMaterial).opacity = beamP * 0.26
      beam.rotation.y = t * 0.6
      light.intensity = beamP * 18
      return p >= 1
    },
    dispose() {
      scene.remove(group)
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.geometry?.dispose?.()
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        list.forEach((m) => m?.dispose?.())
      })
    },
  }
}
// —————————————————————————————— D2：三类演出（突破 / 炼丹 / 秘境）
//
// 全部是「已裁定事实」的视觉化：数值、成败都由服务端给，这里只负责把结果演出来。
// 现在没有可用的真实事件源（写接口未授权），所以由 HUD 的「演出预演」按钮触发。

function additiveMaterial(color: number, opacity: number) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
}

/** 突破：地面光柱 + 三道雷弧 + 一次全屏白闪 */
export function playBreakthrough(scene: THREE.Scene, options: { x?: number; z?: number } = {}): StageCue {
  const group = new THREE.Group()
  group.name = 'stage:breakthrough'
  const x = options.x ?? 0
  const z = options.z ?? 1.5

  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 6.2, 14, 1, true), additiveMaterial(0xbfe0ff, 0))
  column.position.set(x, 3.1, z)
  group.add(column)

  const bolts: THREE.Line[] = []
  for (let i = 0; i < 3; i += 1) {
    const points: THREE.Vector3[] = []
    const baseX = x + (i - 1) * 0.5
    for (let s = 0; s <= 6; s += 1) {
      points.push(new THREE.Vector3(baseX + (Math.random() - 0.5) * 0.7, 7.4 - s * 0.75, z + (Math.random() - 0.5) * 0.7))
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points)
    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xdff0ff, transparent: true, opacity: 0 }))
    bolts.push(line)
    group.add(line)
  }

  const flash = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }))
  flash.position.set(x, 2, z + 8)
  group.add(flash)

  const light = new THREE.PointLight(0xcfe6ff, 0, 22, 1.8)
  light.position.set(x, 3, z)
  group.add(light)

  scene.add(group)
  let t = 0
  const total = 3.4

  return {
    update(dt: number) {
      t += dt
      const p = Math.min(1, t / total)
      const rise = Math.sin(Math.min(1, p * 1.2) * Math.PI)
      ;(column.material as THREE.MeshBasicMaterial).opacity = rise * 0.5
      column.scale.y = 0.6 + p * 0.6
      light.intensity = rise * 60
      bolts.forEach((bolt, i) => {
        const local = Math.max(0, Math.sin((p * 6 - i * 0.7) * Math.PI))
        ;(bolt.material as THREE.LineBasicMaterial).opacity = local * 0.9
      })
      const flashP = Math.max(0, Math.sin((p - 0.45) * Math.PI * 3))
      ;(flash.material as THREE.MeshBasicMaterial).opacity = p > 0.4 && p < 0.8 ? flashP * 0.5 : 0
      return p >= 1
    },
    dispose() {
      scene.remove(group)
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        mesh.geometry?.dispose?.()
        const material = mesh.material as THREE.Material | THREE.Material[]
        const list = Array.isArray(material) ? material : material ? [material] : []
        list.forEach((m) => m.dispose())
      })
    },
  }
}

/** 炼丹：炉火脉动 → 成丹金光 / 炸炉红烟 */
export function playAlchemy(scene: THREE.Scene, options: { x?: number; z?: number; success?: boolean } = {}): StageCue {
  const group = new THREE.Group()
  group.name = 'stage:alchemy'
  const x = options.x ?? 0
  const z = options.z ?? 1.5
  const success = options.success ?? true

  const furnace = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 1.0, 10), new THREE.MeshStandardMaterial({ color: 0x3a3230, roughness: 0.9, flatShading: true }))
  furnace.position.set(x, 0.5, z)
  group.add(furnace)

  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), additiveMaterial(success ? 0xffd27a : 0xff6a3a, 0))
  glow.position.set(x, 1.05, z)
  group.add(glow)

  const light = new THREE.PointLight(success ? 0xffc46a : 0xff6a3a, 0, 12, 2)
  light.position.set(x, 1.3, z)
  group.add(light)

  const burst = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.55, 20), additiveMaterial(success ? 0xffe6a8 : 0xc0442a, 0))
  burst.rotation.x = -Math.PI / 2
  burst.position.set(x, 0.08, z)
  group.add(burst)

  scene.add(group)
  let t = 0
  const total = 3.0

  return {
    update(dt: number) {
      t += dt
      const p = Math.min(1, t / total)
      const pulse = 0.55 + Math.sin(t * 9) * 0.35
      ;(glow.material as THREE.MeshBasicMaterial).opacity = p < 0.72 ? pulse * 0.7 : Math.max(0, 0.7 - (p - 0.72) * 2.5)
      glow.scale.setScalar(1 + p * (success ? 1.6 : 0.9))
      light.intensity = p < 0.72 ? pulse * 18 : Math.max(0, 18 - (p - 0.72) * 60)
      if (p > 0.72) {
        const q = (p - 0.72) / 0.28
        ;(burst.material as THREE.MeshBasicMaterial).opacity = (1 - q) * 0.8
        burst.scale.setScalar(1 + q * 5)
      }
      return p >= 1
    },
    dispose() {
      scene.remove(group)
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        mesh.geometry?.dispose?.()
        const material = mesh.material as THREE.Material | THREE.Material[]
        const list = Array.isArray(material) ? material : material ? [material] : []
        list.forEach((m) => m.dispose())
      })
    },
  }
}

/** 秘境：地面传送阵开合 */
export function playPortal(scene: THREE.Scene, options: { x?: number; z?: number } = {}): StageCue {
  const group = new THREE.Group()
  group.name = 'stage:portal'
  const x = options.x ?? 0
  const z = options.z ?? 9.2

  const ring = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.5, 28), additiveMaterial(0x9fd8ff, 0))
  ring.rotation.x = -Math.PI / 2
  ring.position.set(x, 0.05, z)
  group.add(ring)

  const inner = new THREE.Mesh(new THREE.CircleGeometry(1.2, 28), additiveMaterial(0x2a4a6a, 0))
  inner.rotation.x = -Math.PI / 2
  inner.position.set(x, 0.04, z)
  group.add(inner)

  const light = new THREE.PointLight(0x9fd8ff, 0, 14, 2)
  light.position.set(x, 1.2, z)
  group.add(light)

  scene.add(group)
  let t = 0
  const total = 2.6
  return {
    update(dt: number) {
      t += dt
      const p = Math.min(1, t / total)
      const open = Math.sin(Math.min(1, p * 1.15) * Math.PI)
      ;(ring.material as THREE.MeshBasicMaterial).opacity = open * 0.9
      ;(inner.material as THREE.MeshBasicMaterial).opacity = open * 0.45
      ring.rotation.z = t * 1.6
      inner.rotation.z = -t * 1.1
      ring.scale.setScalar(0.6 + open * 0.6)
      inner.scale.setScalar(0.6 + open * 0.6)
      light.intensity = open * 24
      return p >= 1
    },
    dispose() {
      scene.remove(group)
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        mesh.geometry?.dispose?.()
        const material = mesh.material as THREE.Material | THREE.Material[]
        const list = Array.isArray(material) ? material : material ? [material] : []
        list.forEach((m) => m.dispose())
      })
    },
  }
}

import * as THREE from 'three'
import { speechLevel } from '../data/audio'
import { cloneLoaded } from '../three/loader'
import { buildActor, buildDrinkProp, buildStandingStoryActor, type SeatedActor, type StoryActor } from './actors'
import type { SceneLayout } from '../data/placement'
import type { FirstNightChoice, FirstNightStage } from '../data/first-night'
import { SPIRIT_ROOT_COLOR, type Look } from '../data/appearance'
import type { SeatSnapshot } from '../types'

export interface FirstNightShot {
  pos: [number, number, number]
  target: [number, number, number]
  fov: number
  duration: number
}

const MARA: Look = {
  gender: 'Female',
  root: 'fire',
  realm: 'foundation',
  robeColor: SPIRIT_ROOT_COLOR.fire,
  hairBun: true,
}

const LOOKS: Record<FirstNightChoice, Look> = {
  lin: { gender: 'Female', root: 'metal', realm: 'foundation', robeColor: SPIRIT_ROOT_COLOR.metal, hairBun: true },
  shen: { gender: 'Male', root: 'wood', realm: 'qi_refining', robeColor: SPIRIT_ROOT_COLOR.wood, hairBun: false },
}

export const FIRST_NIGHT_SHOTS: Record<Exclude<FirstNightStage, 'closed'>, FirstNightShot> = {
  arrival: { pos: [-0.3, 1.68, 6.15], target: [-1.95, 1.1, 2.05], fov: 44, duration: 1200 },
  hearing: { pos: [-0.9, 1.45, 4.5], target: [-1.9, 1.08, 2.1], fov: 42, duration: 1150 },
  choice: { pos: [0.1, 1.55, 5.2], target: [-1.7, 1.06, 1.95], fov: 46, duration: 1000 },
  departing: { pos: [1.65, 1.66, 4.85], target: [-0.15, 1.1, 6.0], fov: 49, duration: 900 },
  away: { pos: [-0.15, 1.55, 4.55], target: [-1.85, 1.05, 2.15], fov: 44, duration: 1500 },
  returning: { pos: [0.68, 1.55, 4.1], target: [0, 1.14, 8.45], fov: 45, duration: 900 },
  report: { pos: [0.95, 1.58, 4.8], target: [-1.55, 1.1, 2.35], fov: 45, duration: 1400 },
}

function seatSnapshot(seatKey: string, name: string, look: Look, id: number): SeatSnapshot {
  return {
    id,
    seat_key: seatKey,
    zone: 'table',
    table_key: null,
    table_label: null,
    label: name,
    adventurer: { id, name, is_mine: false, appearance: look },
    drink: null,
    food: null,
    chatter: null,
    incoming_treat_requests: [],
  }
}

function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(255,210,142,0.68)')
  gradient.addColorStop(0.35, 'rgba(255,166,92,0.24)')
  gradient.addColorStop(1, 'rgba(255,150,70,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(canvas)
}

function glowSprite(opacity: number, scale: number, color = 0xffb469) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(),
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }))
  sprite.scale.setScalar(scale)
  return sprite
}

/** cloneLoaded 只复制节点，故事道具还要单独持有几何与材质，方便分场释放。 */
function cloneStoryAsset(key: string): THREE.Object3D {
  const root = cloneLoaded(key)
  if (!root) throw new Error(`Story asset not preloaded: ${key}`)
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry = mesh.geometry.clone()
    const material = mesh.material
    mesh.material = Array.isArray(material) ? material.map((m) => m.clone()) : material.clone()
  })
  return root
}

/** 仅用于故事道具。GLB 为纯色，只有辉光精灵的贴图属于实例。 */
export function disposeStoryProp(root: THREE.Object3D | null) {
  if (!root) return
  root.removeFromParent()
  root.traverse((obj) => {
    const sprite = obj as THREE.Sprite
    if (sprite.isSprite) {
      sprite.material.map?.dispose()
      sprite.material.dispose()
      return
    }
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) material.dispose()
  })
}

/** 只含烛台和烛芯，火焰由各场景单独驱动。 */
export function createStoryCandlestick(): THREE.Object3D {
  return cloneStoryAsset('SM_story_candlestick_L0')
}

/** 序章战报和常驻大堂各持有独立的信物。 */
export function createFirstNightKeepsake(choice: FirstNightChoice): THREE.Group {
  const group = new THREE.Group()
  group.name = `first-night:keepsake:${choice}`
  const isLin = choice === 'lin'
  const model = cloneStoryAsset(isLin ? 'SM_story_bell_clapper_L0' : 'SM_story_pine_cone_L0')
  const glow = isLin ? glowSprite(0.42, 0.48, 0xffb45c) : glowSprite(0.28, 0.44, 0x80c7d6)
  glow.position.y = isLin ? 0.08 : 0.1
  group.add(model, glow)
  return group
}

function setOpacity(group: THREE.Object3D, opacity: number) {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      if (!material) continue
      if (opacity < 0.999) material.transparent = true
      material.opacity = opacity
    }
  })
}

function smooth(t: number) {
  const p = Math.max(0, Math.min(1, t))
  return p * p * (3 - 2 * p)
}

/**
 * 第一夜的 3D 导演层：一名常客、一盏灯、两份未选的道路。
 * 它只播放本地写好的序章，不提交请求，也不碰服务端座位、库存或委托。
 */
export class FirstNightScene {
  readonly root = new THREE.Group()
  readonly targets: THREE.Object3D[] = []
  private mara: SeatedActor | null = null
  private patron: SeatedActor | null = null
  private candlestick: THREE.Object3D
  private candle: THREE.PointLight
  private faceFill: THREE.PointLight
  private flame: THREE.Mesh
  private keyLight: THREE.SpotLight
  private rimLight: THREE.PointLight
  private backlight: THREE.PointLight
  private doorGlow: THREE.Sprite
  private doorLight: THREE.PointLight
  private doorRim: THREE.PointLight
  private glow: THREE.Sprite
  private dust: THREE.Points
  private dustBase: Float32Array
  private steam: THREE.Points
  private steamBase: Float32Array
  private walker: StoryActor | null = null
  private returner: StoryActor | null = null
  private keepsake: THREE.Group | null = null
  private stage: FirstNightStage = 'closed'
  private choice: FirstNightChoice | null = null
  private elapsed = 0

  constructor(private scene: THREE.Scene, private layout: SceneLayout, private camera: THREE.PerspectiveCamera) {
    this.root.name = 'first-night:stage'
    this.root.visible = false

    const maraSeat = layout.seats.find((s) => s.seatKey === 'table_c_3')
    if (maraSeat) {
      const mara = buildActor(seatSnapshot('first_night_mara', 'Mara Voss', MARA, -101), { seatY: maraSeat.seatY })
      if (mara) {
        mara.group.position.set(maraSeat.pos[0], maraSeat.pos[1] + maraSeat.seatY, maraSeat.pos[2])
        mara.group.rotation.y = maraSeat.yaw
        mara.halo.visible = false
        mara.group.userData.storyAction = 'mara'
        mara.group.userData.storyLabel = 'Mara Voss — speak to her'
        this.mara = mara
        this.root.add(mara.group)
        this.targets.push(mara.group)
      }
    }

    // 远处一个背对镜头的常客，让房间不只剩下一张等待的桌子。
    const patronSeat = layout.seats.find((s) => s.seatKey === 'table_d_1')
    if (patronSeat) {
      const patronLook: Look = { gender: 'Male', root: 'earth', realm: 'qi_refining', robeColor: 0x665d4d, hairBun: false }
      const patron = buildActor(seatSnapshot('first_night_patron', 'Old Ruan', patronLook, -102), { seatY: patronSeat.seatY })
      if (patron) {
        patron.group.position.set(patronSeat.pos[0], patronSeat.pos[1] + patronSeat.seatY, patronSeat.pos[2])
        patron.group.rotation.y = patronSeat.yaw
        patron.halo.visible = false
        patron.group.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (!mesh.isMesh) return
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const material of materials) {
            const standard = material as THREE.MeshStandardMaterial
            if (standard.color) standard.color.multiplyScalar(0.58)
          }
        })
        this.patron = patron
        this.root.add(patron.group)
      }
    }

    // 桌面：茶、封口的信、一支小蜡烛。聚焦光先落在人和灯上。
    const cup = buildDrinkProp('tea')
    cup.position.set(-1.55, 0.756, 2.52)
    this.root.add(cup)
    const letter = new THREE.Group()
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.2), new THREE.MeshStandardMaterial({ color: 0xe3d5b5, roughness: 0.95, emissive: 0x3d2d18, emissiveIntensity: 0.3, side: THREE.DoubleSide }))
    paper.rotation.x = -Math.PI / 2
    paper.rotation.z = -0.28
    const seal = new THREE.Mesh(new THREE.CircleGeometry(0.033, 10), new THREE.MeshStandardMaterial({ color: 0x9e3528, emissive: 0x521610, emissiveIntensity: 0.5, side: THREE.DoubleSide }))
    seal.rotation.x = -Math.PI / 2
    seal.rotation.z = -0.28
    seal.position.set(0.065, 0.004, 0.025)
    letter.add(paper, seal)
    // 信纸向内收 4cm：原先最外侧的纸角探出圆桌沿 3cm 悬空。
    letter.position.set(-2.24, 0.76, 2.66)
    this.root.add(letter)

    this.flame = new THREE.Mesh(new THREE.SphereGeometry(0.027, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffd590, toneMapped: false }))
    this.flame.scale.set(0.85, 1.8, 0.85)
    this.candlestick = createStoryCandlestick()
    this.candlestick.position.set(-2.29, 0.755, 2.94)
    this.flame.position.copy(this.candlestick.position)
    this.flame.position.y += 0.25
    this.root.add(this.flame, this.candlestick)

    // 正面柔光：只靠烛火与顶光时，下半张脸落在阴影里，五官像画在纸面上的扁平面具。
    this.faceFill = new THREE.PointLight(0xffd7ab, 7.5, 6.5, 2)
    this.faceFill.position.set(-1.05, 2.15, 4.1)
    this.root.add(this.faceFill)

    this.glow = glowSprite(0.24, 2.6, 0xffad62)
    this.glow.position.set(-1.95, 1.46, 2.1)
    this.root.add(this.glow)

    this.candle = new THREE.PointLight(0xffb05c, 10, 4.4, 2)
    this.candle.position.copy(this.flame.position)
    this.candle.position.y += 0.035
    this.root.add(this.candle)
    this.keyLight = new THREE.SpotLight(0xffc186, 82, 10, Math.PI / 5.4, 0.64, 1.6)
    this.keyLight.position.set(-0.95, 3.42, 3.35)
    this.keyLight.target.position.set(-1.9, 1.05, 2.0)
    this.root.add(this.keyLight, this.keyLight.target)
    this.rimLight = new THREE.PointLight(0x77a9c6, 13, 5.4, 2)
    this.rimLight.position.set(-3.15, 1.95, 1.62)
    this.root.add(this.rimLight)
    this.backlight = new THREE.PointLight(0xffd3a0, 4.5, 7, 2)
    this.backlight.position.set(0.1, 1.95, 5.45)
    this.root.add(this.backlight)

    // 送行 / 归来：把光留在门口。没有它，镜头一转过去只有一堵黑墙。
    this.doorGlow = glowSprite(0.22, 4.8, 0xffb06a)
    this.doorGlow.position.set(0, 2.18, 9.72)
    this.doorGlow.visible = false
    this.root.add(this.doorGlow)
    this.doorLight = new THREE.PointLight(0xffb778, 34, 11, 1.7)
    this.doorLight.position.set(0.15, 2.25, 8.35)
    this.doorLight.visible = false
    this.root.add(this.doorLight)
    this.doorRim = new THREE.PointLight(0x7ea9c6, 22, 9.5, 1.8)
    this.doorRim.position.set(0.1, 2.45, 9.55)
    this.doorRim.visible = false
    this.root.add(this.doorRim)

    const dustCount = 54
    this.dustBase = new Float32Array(dustCount * 3)
    for (let i = 0; i < dustCount; i += 1) {
      const a = i * 2.39996
      const r = 0.4 + ((i * 17) % 19) / 19 * 1.55
      this.dustBase[i * 3] = -1.9 + Math.cos(a) * r
      this.dustBase[i * 3 + 1] = 0.95 + ((i * 11) % 23) / 23 * 1.8
      this.dustBase[i * 3 + 2] = 2.15 + Math.sin(a) * r * 0.55
    }
    this.dust = new THREE.Points(this.particleGeometry(this.dustBase), new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.022, transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending }))
    this.root.add(this.dust)

    const steamCount = 16
    this.steamBase = new Float32Array(steamCount * 3)
    for (let i = 0; i < steamCount; i += 1) {
      this.steamBase[i * 3] = -1.55 + (((i * 7) % 13) / 13 - 0.5) * 0.08
      this.steamBase[i * 3 + 1] = 0.95 + ((i * 5) % 17) / 17 * 0.62
      this.steamBase[i * 3 + 2] = 2.52 + (((i * 11) % 17) / 17 - 0.5) * 0.06
    }
    this.steam = new THREE.Points(this.particleGeometry(this.steamBase), new THREE.PointsMaterial({ color: 0xc7d0c8, size: 0.027, transparent: true, opacity: 0.23, depthWrite: false }))
    this.root.add(this.steam)
    this.scene.add(this.root)
  }

  private particleGeometry(base: Float32Array) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3))
    return geometry
  }

  private clearWalkingActors() {
    for (const node of [this.walker, this.returner]) {
      if (!node) continue
      this.root.remove(node)
      node.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.geometry?.dispose?.()
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const material of list) material?.dispose?.()
      })
    }
    this.walker = null
    this.returner = null
    if (this.keepsake) {
      disposeStoryProp(this.keepsake)
      this.keepsake = null
    }
  }

  private makeWalker(): StoryActor | null {
    if (!this.choice) return null
    const node = buildStandingStoryActor(this.choice === 'lin' ? 'Lin Qiao' : 'Shen An', LOOKS[this.choice], { lantern: true })
    if (!node) return null
    this.root.add(node)
    return node
  }


  setStage(stage: FirstNightStage, choice: FirstNightChoice | null) {
    this.stage = stage
    this.choice = choice
    this.elapsed = 0

    if (this.mara) this.mara.group.userData.storyAction = stage === 'arrival' ? 'mara' : ''
    if (stage === 'closed') {
      if (import.meta.env.DEV) delete (window as unknown as { __tavernMouth?: unknown }).__tavernMouth
      return
    }
    this.root.visible = true
    this.doorGlow.visible = stage === 'departing' || stage === 'returning'
    this.doorLight.visible = this.doorGlow.visible
    this.doorRim.visible = this.doorGlow.visible
    if (this.mara) this.mara.group.visible = true
    this.clearWalkingActors()
    if (stage === 'arrival' || stage === 'hearing' || stage === 'choice') {
      if (this.mara) this.mara.group.visible = true
    } else if (stage === 'departing') {
      if (this.mara) this.mara.group.visible = false
      this.walker = this.makeWalker()
      if (this.walker) {
        this.walker.position.set(-0.45, 0, 4.05)
        this.walker.rotation.y = Math.PI
        this.walker.update(0, 0, 0)
      }
    } else if (stage === 'returning' || stage === 'report') {
      if (this.mara) this.mara.group.visible = true
      this.returner = this.makeWalker()
      if (this.returner) {
        if (stage === 'returning') {
          this.returner.position.set(0, 0, 9.35)
          this.returner.rotation.y = 0
          setOpacity(this.returner, 0)
          this.returner.update(0, 0, 0)
        } else {
          // 归来后站到圆桌左前空位：原站位 (-0.62, 3.04) 与 c4 椅背/座面重叠，且背对镜头挡住桌面。
          this.returner.position.set(-2.65, 0, 3.65)
          this.returner.rotation.y = -0.42
          setOpacity(this.returner, 1)
          this.returner.update(0, 0, 0)
        }
      }
      if (stage === 'report' && choice) {
        this.keepsake = createFirstNightKeepsake(choice)
        this.keepsake.position.set(-1.90, 0.755, 3.32)
        this.keepsake.rotation.y = 0.08
        this.root.add(this.keepsake)
      }
    }
  }

  update(dt: number, t: number) {
    if (!this.root.visible) return
    this.elapsed += dt
    const pulse = 0.88 + Math.sin(t * 8.7) * 0.08 + Math.sin(t * 15.3) * 0.04
    this.candle.intensity = 10 * pulse
    this.keyLight.intensity = 82 * (0.96 + Math.sin(t * 2.2) * 0.04)
    this.flame.scale.set(0.85 + Math.sin(t * 10) * 0.08, 1.8 + Math.sin(t * 13) * 0.16, 0.85)
    this.glow.material.opacity = 0.22 + Math.sin(t * 1.5) * 0.025
    if (this.doorGlow.visible) {
      const returning = this.stage === 'returning'
      this.doorLight.intensity = 34 * (returning ? 1.12 : 0.92) * (0.95 + Math.sin(t * 2.7) * 0.05)
      this.doorRim.intensity = 22 * (returning ? 1.2 : 0.86) * (0.93 + Math.sin(t * 2.1) * 0.07)
      this.doorGlow.material.opacity = (returning ? 0.29 : 0.22) + Math.sin(t * 1.8) * 0.02
    }
    this.dust.rotation.y = Math.sin(t * 0.22) * 0.08
    const dust = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < dust.count; i += 1) {
      dust.setY(i, this.dustBase[i * 3 + 1] + Math.sin(t * 0.37 + i) * 0.045)
    }
    dust.needsUpdate = true
    const steam = this.steam.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < steam.count; i += 1) {
      const phase = (t * 0.12 + i * 0.137) % 1
      steam.setY(i, 0.95 + phase * 0.65)
      steam.setX(i, this.steamBase[i * 3] + Math.sin(t * 0.8 + i * 2) * 0.04)
    }
    steam.needsUpdate = true

    // 口型按「正在发声的音源归属」路由：同一页若有多人，只有说话的人动嘴。
    // speechLevel(owner) 在音源不属于该角色时返回 0，不再依赖阶段名硬编码。
    const maraVoice = speechLevel('mara')
    const returnerVoice = speechLevel('returner')
    if (import.meta.env.DEV) {
      ;(window as unknown as { __tavernMouth?: { mara: number; returner: number; stage: FirstNightStage } }).__tavernMouth = {
        mara: maraVoice,
        returner: returnerVoice,
        stage: this.stage,
      }
    }
    if (this.mara?.update) {
      // 随镜头方位自然转向看着她说话的人：写死的偏航曾让她的视线落在玩家旁边。
      const weight = this.stage === 'arrival' || this.stage === 'hearing' ? 1 : this.stage === 'choice' ? 0.35 : this.stage === 'report' ? 0.12 : 0
      const bearing = Math.atan2(this.camera.position.x - this.mara.group.position.x, this.camera.position.z - this.mara.group.position.z)
      this.mara.update(t, 0, 0, maraVoice, THREE.MathUtils.clamp(bearing, -0.5, 0.5) * weight)
    }
    this.patron?.update?.(t)

    if (this.stage === 'departing' && this.walker) {
      const p = Math.min(1, this.elapsed / 3.0)
      const e = smooth(p)
      const total = Math.hypot(0.45, 4.65)
      this.walker.position.set(-0.45 + 0.45 * e, 0, 4.05 + 4.65 * e)
      this.walker.rotation.y = Math.PI
      this.walker.update(t, total * e, total)
      const fade = p < 0.82 ? 1 : Math.max(0, 1 - (p - 0.82) / 0.18)
      setOpacity(this.walker, fade)
      this.updateLantern(this.walker, fade, t)
    }
    if (this.stage === 'returning' && this.returner) {
      const p = Math.min(1, this.elapsed / 2.7)
      const e = 1 - Math.pow(1 - p, 3)
      const total = Math.hypot(0.12, 2.05)
      this.returner.position.set(-0.12 * e, 0, 9.35 - 2.05 * e)
      this.returner.rotation.y = -0.12 * smooth(p)
      this.returner.update(t, total * e, total)
      const fade = Math.min(1, this.elapsed / 0.35)
      setOpacity(this.returner, fade)
      this.updateLantern(this.returner, fade, t)
    }
    if (this.stage === 'report' && this.returner) {
      this.returner.update(t, 0, 0, returnerVoice)
      this.updateLantern(this.returner, 1, t)
    }
  }

  /** 纸灯随手臂摆动但始终垂下，火光随透明度一起明灭。 */
  private updateLantern(actor: StoryActor, fade: number, t: number) {
    const lantern = actor.lantern
    if (!lantern) return
    // 提灯的右臂摆幅收一半并略向外张，灯身垂在身侧，不扫进袍摆。
    lantern.arm.rotation.x = lantern.arm.rotation.x * 0.5 + 0.07
    lantern.arm.rotation.z = 0.15
    lantern.elbow.rotation.x = lantern.elbow.rotation.x * 0.6 + 0.16
    lantern.group.rotation.x = -(lantern.arm.rotation.x + lantern.elbow.rotation.x)
    lantern.group.rotation.z = -lantern.arm.rotation.z
    lantern.light.visible = fade > 0.02
    lantern.light.intensity = lantern.base * fade * (0.92 + Math.sin(t * 7.3) * 0.06 + Math.sin(t * 13.1) * 0.04)
  }

  dispose() {
    // engine closes the first night by disposing the scene directly (not via setStage),
    // so the DEV mouth readout has to be cleared here as well.
    if (import.meta.env.DEV) delete (window as unknown as { __tavernMouth?: unknown }).__tavernMouth
    this.scene.remove(this.root)
    this.clearWalkingActors()
    disposeStoryProp(this.candlestick)
    this.flame.geometry.dispose()
    this.glow.material.map?.dispose()
    this.doorGlow.material.map?.dispose()
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh && !(obj as THREE.Sprite).isSprite && !(obj as THREE.Points).isPoints) return
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined
      const list = Array.isArray(material) ? material : material ? [material] : []
      for (const item of list) item?.dispose?.()
    })
  }
}

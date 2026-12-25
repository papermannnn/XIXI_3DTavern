import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { applySeatState, buildScene, type HallRefs } from './hall'
import { createVenue, type VenueRuntime } from './venues'
import { loadSilkSpring } from './venues/springKit'
import { buildMountainMarket, type MarketWorld } from './world/market'
import { loadSilkStalls } from './world/silkStalls'
import { loadJadeBridge, disposeJadeBridge } from './world/jadeBridge'
import { WorldEnvironment, type EnvPresetName } from './world/environment'
import { buildBeast } from './beast'
import type { BeastLook } from '../data/beast-appearance'
import type { BuildingInstance } from '../api/buildings'
import { buildActor, buildCat, buildDrinkProp, buildFoodProp, type ActorHandle } from './actors'
import { seats } from '../data/tavern-store'
import {
  SCENES,
  sceneAssetKeys,
  sceneColliders,
  seatPlacementIn,
  type SceneId,
  type SceneLayout,
} from '../data/placement'
import { FirstPersonController } from './first-person'
import { playAlchemy, playBreakthrough, playDeparture, playPortal, type StageCue } from './stage'
import { assetLoadLog, preload, preloadOptional, type SeatState } from '../three/loader'
import type { SeatSnapshot } from '../types'
import { FirstNightScene, FIRST_NIGHT_SHOTS, createFirstNightKeepsake, createStoryCandlestick, disposeStoryProp } from './first-night'
import type { FirstNightChoice, FirstNightStage } from '../data/first-night'
import type { SecondNightEnding, SecondNightStage } from '../data/second-night'

export type PickResult =
  | { kind: 'seat'; seatKey: string }
  | { kind: 'anchor'; anchorKey: string }
  | { kind: 'cat'; catKey: string }
  | { kind: 'story'; action: string }

export interface EngineCallbacks {
  onPick: (result: PickResult | null) => void
  onHover: (label: string | null) => void
  /** 资产加载完成、首帧渲染后回调，用于关掉加载遮罩 */
  onReady?: (stats: HallStats) => void
}

export interface HallStats {
  meshes: number
  triangles: number
  assets: number
  loadMs: number
  sceneId: string
}

/** fps = 第一人称漫游（口径 5 的默认视角）；orbit = 调试环视（F 键切换） */
export type CameraMode = 'fps' | 'orbit'

const BEAST_ASSETS = ['SM_beast_quad_L0', 'SM_beast_bird_L0']

const ACTOR_ASSETS = [
  'SM_adventurer_male_seated_L0',
  'SM_adventurer_female_seated_L0',
  'SM_adventurer_male_stand_L0',
  'SM_adventurer_female_stand_L0',
]

const SEAT_STATE_LABEL: Record<SeatState, string> = {
  empty: 'Empty',
  taken: 'Taken',
  mine: 'Your seat',
}

export class TavernEngine {
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private clock = new THREE.Clock()
  private hall: HallRefs | null = null
  private layout: SceneLayout = SCENES.tavern_hall
  private sceneId: SceneId = 'tavern_hall'
  private actors = new Map<string, ActorHandle>()
  private props = new Map<string, THREE.Group>()
  private raf = 0
  private callbacks: EngineCallbacks
  private container: HTMLElement
  private dust: THREE.Points
  private mist: THREE.Points
  private hovered: THREE.Object3D | null = null
  private disposed = false
  private loadRevision = 0
  private cameraMode: CameraMode = 'fps'
  private fps: FirstPersonController
  private dragStart: { x: number; y: number; moved: number } | null = null
  private frameDeltas: number[] = []
  private lastFrameAt = 0
  private collectFrames = 0
  private frameResolve: ((deltas: number[]) => void) | null = null
  private cue: StageCue | null = null
  private beast: THREE.Object3D | null = null
  private world: WorldEnvironment | null = null
  private market: MarketWorld | null = null
  private venue: VenueRuntime | null = null
  private baseFogNear = 10
  private baseFogFar = 32
  private ambientLight!: THREE.AmbientLight
  private hemisphereLight!: THREE.HemisphereLight
  private moonLight!: THREE.DirectionalLight
  private fillLight!: THREE.DirectionalLight
  private lanternFactor = 1
  private hearthFactor = 1
  private firstNight: FirstNightScene | null = null
  private storyActive = false
  private storyShot: {
    fromPos: THREE.Vector3
    fromTarget: THREE.Vector3
    toPos: THREE.Vector3
    toTarget: THREE.Vector3
    startedAt: number
    duration: number
  } | null = null
  private storyLookTarget = new THREE.Vector3(0, 1.1, 0.4)
  private keepsakeChoice: FirstNightChoice | null = null
  private keepsake: THREE.Group | null = null
  private secondNightScene: {
    root: THREE.Group
    flame: THREE.Mesh
    light: THREE.PointLight
    stage: SecondNightStage
    ending: SecondNightEnding | null
  } | null = null

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container
    this.callbacks = callbacks

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8))
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x0b0f13)
    this.scene.fog = new THREE.Fog(0x121a1f, 10, 32)

    this.camera = new THREE.PerspectiveCamera(46, container.clientWidth / container.clientHeight, 0.1, 120)
    this.camera.position.set(0, 6.2, 14.2)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.target.set(0, 1.1, 0.4)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.075
    this.controls.minDistance = 3
    this.controls.maxDistance = 26
    this.controls.minPolarAngle = 0.25
    this.controls.maxPolarAngle = Math.PI / 2.15
    this.controls.maxTargetRadius = 8
    this.controls.enabled = false
    this.controls.update()

    // 第一人称（B1）：眼高 1.62m，大堂边界 + 家具 AABB 推挤
    this.fps = new FirstPersonController(this.renderer.domElement, this.camera, {
      eyeHeight: 1.62,
      bounds: this.layout.bounds,
      colliders: sceneColliders(this.layout),
    })
    this.fps.setEnabled(true)
    this.fps.teleport(this.layout.spawn.x, this.layout.spawn.z, this.layout.spawn.yaw)

    this.buildLights()
    this.dust = this.buildParticles(360, 0.028, 0xd8e4e0, 0.5)
    this.mist = this.buildParticles(120, 0.06, 0x8fb0b4, 0.22)
    this.scene.add(this.dust, this.mist)

    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp)
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove)
    this.renderer.domElement.addEventListener('pointerleave', this.onPointerLeave)
    window.addEventListener('resize', this.onResize)
    window.addEventListener('keydown', this.onKeyDown)

    this.animate()
  }

  /** 加载全部 .glb 并搭场景。App 在 onMounted 里 await 它。 */
  async load(): Promise<HallStats> {
    return this.loadScene('tavern_hall')
  }

  /**
   * 坊市（C2）：53 个建筑槽位按模板 code 落位；实例 id 仅维持点击和面板链路。
   * 自带天空、山谷、河道、昼夜与后处理，渲染走 EffectComposer。
   */
  async loadTown(buildings: BuildingInstance[]): Promise<HallStats> {
    const revision = ++this.loadRevision
    const started = performance.now()
    const layout = SCENES.town
    // 让切换遮罩先渲染一帧，避免长任务卡住淡入
    const compact = this.isCompact()
    const [stalls, bridge] = await Promise.all([
      loadSilkStalls(compact), loadJadeBridge(compact), new Promise(resolve => window.setTimeout(resolve, 32)),
    ])
    if (revision !== this.loadRevision || this.disposed) {
      stalls?.dispose()
      disposeJadeBridge(bridge)
      throw new DOMException('Superseded scene', 'AbortError')
    }
    this.teardownScene()
    this.sceneId = 'town'
    this.layout = layout

    const market = buildMountainMarket(buildings, stalls, bridge)
    this.market = market
    this.hall = market
    this.scene.add(market.root)

    this.camera.far = 2400
    this.camera.updateProjectionMatrix()
    this.dust.visible = false
    this.mist.visible = false
    this.scene.background = null

    const env = new WorldEnvironment(this.renderer, this.scene, this.camera, market.materials, market.textures, market.canopies)
    this.world = env
    // 仅供本地验收；生产构建不暴露场景和引擎引用。
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('debug')) {
      ;(globalThis as unknown as Record<string, unknown>).__market = {
        THREE, scene: this.scene, camera: this.camera, market, env, engine: this,
      }
    }
    env.attachLanterns(market.lanternBindings)
    this.applyQualityTier()

    this.fps.setColliders(market.colliders)
    this.fps.setGroundHeight(market.groundAt)
    this.setBounds(market.bounds)
    this.fps.teleport(market.spawn.x, market.spawn.z, market.spawn.yaw)
    if (this.cameraMode === 'orbit') this.setCameraMode('orbit')

    const loadMs = Math.round(performance.now() - started)
    const stats: HallStats = {
      meshes: market.stats.meshes,
      triangles: market.stats.triangles,
      assets: market.stats.assets,
      loadMs,
      sceneId: 'town',
    }
    this.callbacks.onReady?.(stats)
    return stats
  }

  /** 切换氛围预设（午后 / 黄昏 / 蓝调 / 星夜 / 细雨） */
  setAtmosphere(name: EnvPresetName) {
    if (this.world) {
      this.world.setPreset(name)
      this.world.setAuto(false)
    } else {
      this.venue?.setAtmosphere(name)
    }
  }

  atmosphereNow(): EnvPresetName {
    return this.world?.presetName ?? (this.venue?.atmosphereNow() ?? 'afternoon')
  }

  setAtmosphereAuto(enabled: boolean) {
    this.world?.setAuto(enabled)
  }

  atmosphereAuto(): boolean {
    return this.world?.autoEnabled ?? false
  }

  /** 切换场景（C5）：预加载 → 拆旧场 → 建新场 → 复位玩家 → 同步座位 */
  async loadScene(id: SceneId): Promise<HallStats> {
    const revision = ++this.loadRevision
    const started = performance.now()
    const layout = SCENES[id]
    const optional = id === 'hot_spring' ? loadSilkSpring(this.isCompact()) : null
    let hall: HallRefs
    try {
      await preload([...sceneAssetKeys(layout), ...ACTOR_ASSETS, ...BEAST_ASSETS])
      if (revision !== this.loadRevision || this.disposed) throw new DOMException('Superseded scene', 'AbortError')
      hall = await buildScene(layout, { customLights: true })
    } catch (err) {
      ;(await optional)?.dispose()
      throw err
    }
    const springKit = await optional
    if (revision !== this.loadRevision || this.disposed) {
      springKit?.dispose()
      this.disposeTree(hall.root)
      throw new DOMException('Superseded scene', 'AbortError')
    }
    this.teardownScene()
    this.sceneId = id
    this.layout = layout
    this.hall = hall
    this.scene.add(this.hall.root)
    this.venue = createVenue(id, {
      scene: this.scene,
      camera: this.camera,
      renderer: this.renderer,
      hall: this.hall,
      springKit,
      layout,
      baseLights: { ambient: this.ambientLight, hemi: this.hemisphereLight, moon: this.moonLight, fill: this.fillLight },
    })
    if (!this.venue) this.applyFog()
    this.dust.visible = this.mist.visible = !this.venue
    this.fps.setColliders(sceneColliders(layout))
    this.setBounds(layout.bounds)
    this.fps.teleport(layout.spawn.x, layout.spawn.z, layout.spawn.yaw)
    this.syncSeats()
    if (id === 'tavern_hall') this.attachKeepsake()
    this.buildAnchorCats()
    this.applyQualityTier()
    const loadMs = Math.round(performance.now() - started)

    const log = assetLoadLog()
    const perAsset = log.map((l) => `${l.key} ${l.ms}ms/${l.triangles}t`).join(' · ')
    // eslint-disable-next-line no-console
    console.log(`[assets] ${log.length} 个 .glb 加载完成，共 ${log.reduce((s, l) => s + l.ms, 0)}ms（串行耗时累加）`)
    // eslint-disable-next-line no-console
    console.log('[assets] 单件耗时：' + perAsset)
    // eslint-disable-next-line no-console
    console.log(`[hall] meshes=${this.hall.stats.meshes} triangles=${this.hall.stats.triangles} 建场=${loadMs}ms`)

    const stats: HallStats = {
      meshes: this.hall.stats.meshes,
      triangles: this.hall.stats.triangles,
      assets: log.length,
      loadMs,
      sceneId: id,
    }
    this.callbacks.onReady?.(stats)
    return stats
  }

  private buildLights() {
    // 暖底 + 冷顶：地面靠灯火、墙面靠环境光，避免整厅一片死黑
    this.ambientLight = new THREE.AmbientLight(0x9a8f7c, 0.55)
    this.hemisphereLight = new THREE.HemisphereLight(0x9fb8c0, 0x2a1d12, 0.5)
    this.scene.add(this.ambientLight, this.hemisphereLight)

    this.moonLight = new THREE.DirectionalLight(0xa9c4d6, 1.15)
    this.moonLight.position.set(-8, 12, 9)
    this.moonLight.castShadow = true
    this.moonLight.shadow.mapSize.set(2048, 2048)
    this.moonLight.shadow.camera.left = -16
    this.moonLight.shadow.camera.right = 16
    this.moonLight.shadow.camera.top = 16
    this.moonLight.shadow.camera.bottom = -16
    this.moonLight.shadow.bias = -0.0008
    this.scene.add(this.moonLight)

    this.fillLight = new THREE.DirectionalLight(0xd8ab5a, 0.42)
    this.fillLight.position.set(7, 5, 6)
    this.scene.add(this.fillLight)
  }

  /** 五景结束/回坊市前恢复基础光的颜色、位置和曝光。 */
  private restoreBaseLightLook() {
    this.ambientLight.color.setHex(0x9a8f7c)
    this.hemisphereLight.color.setHex(0x9fb8c0)
    this.hemisphereLight.groundColor.setHex(0x2a1d12)
    this.moonLight.color.setHex(0xa9c4d6)
    this.moonLight.position.set(-8, 12, 9)
    this.fillLight.color.setHex(0xd8ab5a)
    this.fillLight.position.set(7, 5, 6)
    this.renderer.toneMappingExposure = 1.1
  }

  private buildParticles(count: number, size: number, color: number, opacity: number): THREE.Points {
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 24
      positions[i * 3 + 1] = Math.random() * 6.4 + 0.2
      positions[i * 3 + 2] = (Math.random() - 0.5) * 18
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.PointsMaterial({ color, size, transparent: true, opacity, depthWrite: false, sizeAttenuation: true })
    return new THREE.Points(geo, mat)
  }

  /** 拆掉当前场景：壳、角色、道具、猫，全部释放几何与材质 */
  private teardownScene() {
    if (this.venue) {
      this.venue.dispose()
      this.venue = null
      this.restoreBaseLightLook()
    }
    if (this.firstNight) {
      this.firstNight.dispose()
      this.firstNight = null
    }
    this.disposeSecondNight()
    this.storyActive = false
    this.storyShot = null
    this.restoreHallLighting()
    if (this.world) {
      this.world.dispose()
      this.world = null
    }
    if (this.market) {
      if (import.meta.env.DEV) {
        const debug = globalThis as typeof globalThis & { __market?: { market: MarketWorld } }
        if (debug.__market?.market === this.market) delete debug.__market
      }
      this.market.disposeWorld()
      this.market = null
    }
    this.fps.setGroundHeight(null)
    if (this.sceneId === 'town') {
      this.camera.far = 120
      this.camera.updateProjectionMatrix()
      this.dust.visible = true
      this.mist.visible = true
      this.scene.background = new THREE.Color(0x0b0f13)
    }
    if (this.hall) {
      disposeStoryProp(this.keepsake)
      this.scene.remove(this.hall.root)
      this.disposeTree(this.hall.root)
      this.hall = null
      this.keepsake = null
    }
    for (const actor of this.actors.values()) {
      this.scene.remove(actor.group)
      this.disposeTree(actor.group)
    }
    this.actors.clear()
    for (const prop of this.props.values()) {
      this.scene.remove(prop)
      this.disposeTree(prop)
    }
    this.props.clear()
    // 先收集再删除：遍历 children 时删元素会让后面的索引错位
    const cats: THREE.Object3D[] = []
    this.scene.traverse((obj) => {
      if (obj.userData.catKey) cats.push(obj)
    })
    for (const cat of cats) {
      this.scene.remove(cat)
      this.disposeTree(cat)
    }
    this.hovered = null
    this.cue?.dispose()
    this.cue = null
    if (this.beast) {
      this.scene.remove(this.beast)
      this.disposeTree(this.beast)
      this.beast = null
    }
  }

  /** 不同场景的雾距：室内近、露天远；坊市的雾由 WorldEnvironment 按昼夜托管 */
  private applyFog() {
    if (this.sceneId === 'town') return
    if (this.layout.kind === 'interior') this.scene.fog = new THREE.Fog(0x121a1f, 10, 32)
    else this.scene.fog = new THREE.Fog(0x101a20, 18, 62)
  }

  private setBounds(bounds: SceneLayout['bounds']) {
    const fps = this.fps as unknown as { bounds: SceneLayout['bounds'] }
    fps.bounds = bounds
  }

  private disposeTree(root: THREE.Object3D) {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry?.dispose?.()
      const list = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
      for (const material of list) {
        // 共享材质（座位三态）不归任何场景所有，不能释放
        if (material?.userData?.shared) continue
        const map = (material as THREE.MeshStandardMaterial).map
        if (map && !map.userData?.shared) map.dispose()
        material?.dispose?.()
      }
    })
  }

  private seatState(seat: SeatSnapshot): SeatState {
    if (!seat.adventurer) return 'empty'
    return seat.adventurer.is_mine ? 'mine' : 'taken'
  }

  /** 座位三态 + 角色 + 桌上酒杯/餐盘。数据变化后调用（数据来自服务端，见 B4）。 */
  syncSeats() {
    if (!this.hall || this.storyActive || !this.venue) return
    const occupied = new Set(seats.filter(s => s.adventurer).map(s => s.seat_key))
    for (const [key, actor] of this.actors) {
      if (occupied.has(key)) continue
      this.scene.remove(actor.group)
      this.disposeTree(actor.group)
      this.actors.delete(key)
      const prop = this.props.get(`prop:${key}`)
      if (prop) {
        this.scene.remove(prop)
        this.disposeTree(prop)
        this.props.delete(`prop:${key}`)
      }
      applySeatState(this.hall.seatNodes.get(key), 'empty')
    }
    for (const seat of seats) {
      const node = this.hall.seatNodes.get(seat.seat_key)
      if (!node) continue
      const state = this.seatState(seat)
      applySeatState(node, state)

      const existing = this.actors.get(seat.seat_key)
      if (existing && (!seat.adventurer || existing.adventurerId !== seat.adventurer.id)) {
        this.scene.remove(existing.group)
        this.disposeTree(existing.group)
        this.actors.delete(seat.seat_key)
      }
      if (seat.adventurer && !this.actors.has(seat.seat_key)) {
        const seatAt = seatPlacementIn(this.layout, seat.seat_key)
        if (!seatAt) continue
        // 洞府床位只读：有人=静卧剪影+鞋履，不再生成酒客坐姿。
        const handle = this.sceneId === 'dorm'
          ? this.venue?.buildOccupant?.(seat, seatAt) ?? null
          : buildActor(seat, { seatY: seatAt?.seatY ?? 0.46 })
        if (handle) {
          const p = seatAt
          if (p) {
            const floorAnchored = Boolean(handle.group.userData.floorAnchored)
            handle.group.position.set(p.pos[0], p.pos[1] + (floorAnchored ? 0 : p.seatY), p.pos[2])
            handle.group.rotation.y = p.yaw
          }
          this.scene.add(handle.group)
          this.actors.set(seat.seat_key, handle)
        }
      }

      const propKey = `prop:${seat.seat_key}`
      const old = this.props.get(propKey)
      if (old) {
        this.scene.remove(old)
        // 轮询每次都会重建酒杯/餐盘：不释放几何与材质会稳定涨显存
        this.disposeTree(old)
        this.props.delete(propKey)
      }
      const place = seatPlacementIn(this.layout, seat.seat_key)
      if (seat.adventurer && place && (seat.drink || seat.food)) {
        const holder = new THREE.Group()
        const bar = seat.zone === 'bar'
        // 吧凳朝 -Z（朝吧台），酒杯要落在吧台台面内侧，所以取负向偏移
        const forward = new THREE.Vector3(0, 0, bar ? -0.52 : -0.54)
        forward.applyAxisAngle(new THREE.Vector3(0, 1, 0), place.yaw)
        holder.position.set(place.pos[0] + forward.x, place.topY, place.pos[2] + forward.z)
        holder.rotation.y = place.yaw
        if (seat.drink) {
          const cup = buildDrinkProp(seat.drink.key)
          cup.position.set(-0.12, 0, 0)
          holder.add(cup)
        }
        if (seat.food) {
          const food = buildFoodProp(seat.food.key)
          food.position.set(0.14, 0, 0)
          holder.add(food)
        }
        this.scene.add(holder)
        this.props.set(propKey, holder)
      }
    }
    if (this.sceneId === 'dorm' && this.venue?.refreshOccupants) {
      this.venue.refreshOccupants([...this.actors.values()].map((a) => a.group))
    }
  }

  private buildAnchorCats() {
    if (!this.hall) return
    // 炉边猫趴在地面，窗边猫在窗下地板上（窗台只有 12cm 露在墙内，放不下猫）
    const catSpots: [string, number, number, number, number][] = [
      ['hearth', 28, 1.4, 0, 0.5],
      ['window', 46, 0.5, 0, 0.9],
    ]
    for (const [anchorKey, hue, dx, dy, dz] of catSpots) {
      const point = this.hall.anchorPoints.get(anchorKey)
      if (!point) continue
      const cat = buildCat(hue)
      cat.position.set(point.x + dx, dy, point.z + dz)
      cat.userData.catKey = anchorKey === 'hearth' ? 'tavern_cat_calico_bobtail_wick' : 'tavern_cat_golden_shaded_british_shorthair_kabi'
      cat.userData.anchorKey = anchorKey
      this.scene.add(cat)
    }
  }

  private pickTargets(): THREE.Object3D[] {
    if (this.storyActive) {
      return this.firstNight?.targets.filter((node) => Boolean(node.userData.storyAction)) ?? []
    }
    if (!this.hall) return []
    const targets: THREE.Object3D[] = [...this.hall.seatNodes.values()]
    for (const actor of this.actors.values()) targets.push(actor.group)
    this.scene.traverse((obj) => {
      if (obj.userData.catKey) targets.push(obj)
    })
    // 可拾取的固定陈设（吧台/壁炉/告示板/楼梯）
    this.hall.root.children.forEach((child) => {
      if (child.userData.anchorKey) targets.push(child)
    })
    return targets
  }

  private pick(): THREE.Intersection | null {
    const origin = this.fps.isLocked() ? new THREE.Vector2(0, 0) : this.pointer
    this.raycaster.setFromCamera(origin, this.camera)
    const hits = this.raycaster.intersectObjects(this.pickTargets(), true)
    return hits.length ? hits[0] : null
  }

  private resolve(obj: THREE.Object3D | null): PickResult | null {
    let node: THREE.Object3D | null = obj
    while (node) {
      if (node.userData.storyAction) return { kind: 'story', action: node.userData.storyAction as string }
      if (node.userData.catKey) return { kind: 'cat', catKey: node.userData.catKey as string }
      if (node.userData.seatKey) return { kind: 'seat', seatKey: node.userData.seatKey as string }
      if (node.userData.anchorKey) return { kind: 'anchor', anchorKey: node.userData.anchorKey as string }
      node = node.parent
    }
    return null
  }

  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    this.dragStart = { x: event.clientX, y: event.clientY, moved: 0 }
    this.updatePointer(event)
  }

  private onPointerUp = (event: PointerEvent) => {
    if (event.button !== 0 || !this.dragStart) return
    const moved = this.dragStart.moved
    this.dragStart = null
    if (moved > 6) return
    this.updatePointer(event)
    const hit = this.pick()
    this.callbacks.onPick(hit ? this.resolve(hit.object) : null)
  }

  private onPointerMove = (event: PointerEvent) => {
    if (this.dragStart) {
      const dx = event.clientX - this.dragStart.x
      const dy = event.clientY - this.dragStart.y
      this.dragStart.x = event.clientX
      this.dragStart.y = event.clientY
      this.dragStart.moved += Math.abs(dx) + Math.abs(dy)
      if (this.cameraMode === 'fps') this.fps.lookDrag(dx, dy)
      return
    }
    this.updatePointer(event)
    const hit = this.pick()
    const resolved = hit ? this.resolve(hit.object) : null
    if (hit) {
      if (this.hovered !== hit.object) {
        this.hovered = hit.object
        this.renderer.domElement.style.cursor = 'pointer'
      }
      if (resolved?.kind === 'story') {
        let label = 'Mara Voss'
        let node: THREE.Object3D | null = hit.object
        while (node) {
          if (node.userData.storyLabel) { label = node.userData.storyLabel as string; break }
          node = node.parent
        }
        this.callbacks.onHover(label)
      } else if (resolved?.kind === 'seat') {
        const seat = seats.find((s) => s.seat_key === resolved.seatKey)
        const state = seat ? SEAT_STATE_LABEL[this.seatState(seat)] : null
        this.callbacks.onHover(seat ? `${seat.label}${seat.adventurer ? ` · ${seat.adventurer.name}` : ` · ${state}`}` : null)
      } else if (resolved?.kind === 'cat') {
        this.callbacks.onHover('Tavern cat · chance encounter')
      } else if (resolved?.kind === 'anchor') {
        this.callbacks.onHover(resolved.anchorKey === 'wayfarers' ? 'Wayfarers’ Register · Find a party' : null)
      } else {
        this.callbacks.onHover(null)
      }
    } else {
      this.hovered = null
      this.renderer.domElement.style.cursor = 'grab'
      this.callbacks.onHover(null)
    }
  }

  private onPointerLeave = () => {
    this.hovered = null
    this.callbacks.onHover(null)
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (this.storyActive || event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable]')) return
    if (event.key === 'f' || event.key === 'F') {
      this.setCameraMode(this.cameraMode === 'fps' ? 'orbit' : 'fps')
    }
  }

  setCameraMode(mode: CameraMode) {
    if (this.storyActive) return
    this.cameraMode = mode
    const firstPerson = mode === 'fps'
    this.fps.setEnabled(firstPerson)
    this.controls.enabled = !firstPerson
    // 调试环视：相机放在顶棚下方（壳是合批网格，无法单独隐藏顶棚），俯看布局
    this.camera.fov = firstPerson ? 58 : 85
    this.camera.updateProjectionMatrix()
    if (firstPerson) {
      this.fps.update(0)
    } else if (this.world) {
      // 坊市环视：把镜头抬到街口上方，一眼看完整条街、廊桥与远山
      this.controls.minDistance = 2
      this.controls.maxDistance = 150
      this.controls.maxTargetRadius = 60
      this.camera.position.set(6, 13, 48)
      this.controls.target.set(0, 5, -14)
      this.controls.maxPolarAngle = Math.PI * 0.86
      this.controls.update()
    } else {
      const at = this.fps.positionNow()
      this.camera.position.set(at.x, 6.85, Math.max(-4, Math.min(8, at.z + 1.6)))
      this.controls.target.set(at.x, 0, Math.max(-5, Math.min(7, at.z - 1.2)))
      this.controls.maxPolarAngle = Math.PI / 2.2
      this.controls.update()
    }
  }

  /** 锁定鼠标进入沉浸漫游（ESC 退出） */
  lockPointer() {
    if (this.cameraMode !== 'fps') this.setCameraMode('fps')
    this.fps.requestLock()
  }

  isPointerLocked() {
    return this.fps.isLocked()
  }

  /** 触屏左摇杆（App 层转发） */
  moveInput(x: number, y: number) {
    this.fps.moveInput(x, y)
  }

  /** 触屏右半屏拖动（App 层转发） */
  lookInput(dx: number, dy: number) {
    this.fps.lookInput(dx, dy)
  }

  cameraModeNow(): CameraMode {
    return this.cameraMode
  }

  private updatePointer(event: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
  }

  private onResize = () => {
    if (this.disposed) return
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
    this.world?.resize(w, h)
  }

  /** 聚焦座位：调试环视模式下把镜头挪过去；第一人称模式下不抢相机（玩家自己走过去） */
  focusSeat(seatKey: string) {
    if (this.cameraMode !== 'orbit') return
    const p = seatPlacementIn(this.layout, seatKey)
    if (!p) return
    const [x, , z] = p.pos
    this.controls.target.lerp(new THREE.Vector3(x, 0.9, z), 0.85)
    const dir = new THREE.Vector3(x * 0.35, 3.4, z + 5.2)
    this.camera.position.lerp(dir, 0.7)
    this.controls.update()
  }

  /** 回到大堂门口的第一人称初始位 */
  resetView() {
    this.setCameraMode('fps')
    this.fps.teleport(this.layout.spawn.x, this.layout.spawn.z, this.layout.spawn.yaw)
  }

  /** 走到某个座位旁并面向它（入座流程用） */
  walkToSeat(seatKey: string) {
    const p = seatPlacementIn(this.layout, seatKey)
    if (!p) return
    this.setCameraMode('fps')
    // 站在座椅背后 1.35m（与朝向相反），低头看坐面；背面座/池边座不会站进桌案或水里
    this.fps.teleport(p.pos[0] + Math.sin(p.yaw) * 1.35, p.pos[2] + Math.cos(p.yaw) * 1.35)
    this.fps.lookAt(p.pos[0], p.pos[2], p.seatY + 0.25)
  }

  /** 固定机位：绕开轨道控制器的极角钳制，直接摆相机并 lookAt */
  setFreeCamera(pos: [number, number, number], target: [number, number, number]) {
    this.cameraMode = 'orbit'
    this.fps.setEnabled(false)
    this.controls.enabled = false
    // 坊市远景需要把主峰宗门和瀑布一起收进画面；室内仍使用更紧的预设。
    this.camera.fov = this.world ? 58 : 46
    this.camera.updateProjectionMatrix()
    this.camera.position.set(pos[0], pos[1], pos[2])
    this.camera.lookAt(target[0], target[1], target[2])
    this.camera.updateMatrixWorld(true)
  }

  /** 直接摆相机（验收取证 / 场景过场用） */
  setCamera(pos: [number, number, number], target: [number, number, number]) {
    this.camera.position.set(pos[0], pos[1], pos[2])
    this.controls.target.set(target[0], target[1], target[2])
    this.controls.update()
  }

  /** 当前场景统计（HUD / 验收脚本读取） */
  stats() {
    return this.hall ? { ...this.hall.stats, sceneId: this.sceneId } : null
  }

  currentScene() {
    return this.sceneId
  }

  /**
   * 几何审计（A6 硬验收）：把每件实例的世界包围盒与三角面数吐出来，
   * 供验收脚本检查「是否落地、是否出界、是否互相穿插」。
   */
  audit() {
    if (!this.hall) return []
    const rows: {
      name: string
      min: [number, number, number]
      max: [number, number, number]
      triangles: number
      seat?: string
    }[] = []
    const box = new THREE.Box3()
    this.hall.root.updateWorldMatrix(true, true)
    for (const child of this.hall.root.children) {
      if ((child as THREE.PointLight).isLight) continue
      box.setFromObject(child)
      if (box.isEmpty()) continue
      let triangles = 0
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        const geo = mesh.geometry as THREE.BufferGeometry
        const index = geo.getIndex()
        const pos = geo.getAttribute('position')
        triangles += index ? index.count / 3 : pos ? pos.count / 3 : 0
      })
      rows.push({
        name: child.name || child.userData.assetKey || 'unnamed',
        min: [+box.min.x.toFixed(3), +box.min.y.toFixed(3), +box.min.z.toFixed(3)],
        max: [+box.max.x.toFixed(3), +box.max.y.toFixed(3), +box.max.z.toFixed(3)],
        triangles: Math.round(triangles),
        seat: child.userData.seatKey as string | undefined,
      })
    }
    return rows
  }

  /**
   * 采样 N 帧的帧间隔，返回 fps 统计（A6 / D5 性能验收用）。
   * 不阻塞渲染，结束后 resolve。
   */
  measureFps(frames = 300): Promise<{ frames: number; avg: number; min: number; low1: number; p50: number; p95: number; ms: number }> {
    return new Promise((resolve) => {
      this.frameDeltas = []
      this.collectFrames = frames
      this.lastFrameAt = 0
      this.frameResolve = (deltas) => {
        const sorted = [...deltas].sort((a, b) => a - b)
        const avg = deltas.reduce((s, d) => s + d, 0) / deltas.length
        const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]
        resolve({
          frames: deltas.length,
          avg: Math.round(1000 / avg),
          min: Math.round(1000 / sorted[sorted.length - 1]),
          low1: Math.round(1000 / pick(0.99)),
          p50: Math.round(1000 / pick(0.5)),
          p95: Math.round(1000 / pick(0.95)),
          ms: Math.round(avg * 100) / 100,
        })
      }
    })
  }

  /** 渲染一帧（截图前调用，保证画面是最新的） */
  renderNow() {
    if (this.world) this.world.render()
    else this.renderer.render(this.scene, this.camera)
  }

  /** 当前场景里已落座的角色（验收脚本核对 3D 是否跟着数据变） */
  actorsNow() {
    return [...this.actors.entries()].map(([seatKey, actor]) => {
      let meshes = 0
      let triangles = 0
      actor.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        meshes += 1
        const geo = mesh.geometry as THREE.BufferGeometry
        const index = geo.getIndex()
        const pos = geo.getAttribute('position')
        triangles += index ? index.count / 3 : pos ? pos.count / 3 : 0
      })
      const box = new THREE.Box3().setFromObject(actor.group)
      return {
        seatKey,
        adventurerId: actor.adventurerId,
        pos: actor.group.position.toArray().map((v) => +v.toFixed(3)),
        meshes,
        triangles: Math.round(triangles),
        size: [+(box.max.x - box.min.x).toFixed(2), +(box.max.y - box.min.y).toFixed(2), +(box.max.z - box.min.z).toFixed(2)],
      }
    })
  }

  /**
   * 画质档位（D5）：触屏 / 小屏自动降档——关阴影、限像素比、减少点光。
   * 桌面档保持 2x 像素比 + 阴影。
   */
  private isCompact() {
    const coarse = window.matchMedia('(pointer: coarse)').matches
    const small = Math.min(window.innerWidth, window.innerHeight) < 720
    return coarse || small
  }

  applyQualityTier() {
    const low = this.isCompact()
    this.renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = !low
    this.world?.setQuality(low)
    this.venue?.setQuality(low)
    if (this.hall) {
      this.hall.lanternLights.forEach((light, i) => {
        light.visible = !low || i % 2 === 0
      })
    }
    return { tier: low ? 'mobile' : 'desktop', pixelRatio: low ? 1 : Math.min(window.devicePixelRatio, 2), shadows: !low }
  }

  /** 玩家脚点坐标（验收脚本核对） */
  playerNow() {
    return this.fps.positionNow().toArray().map((v) => +v.toFixed(2))
  }

  /** 相机状态（验收脚本核对） */
  cameraNow() {
    return {
      mode: this.cameraMode,
      pos: this.camera.position.toArray().map((v) => +v.toFixed(2)),
      rot: [+this.camera.rotation.x.toFixed(2), +this.camera.rotation.y.toFixed(2)],
    }
  }

  /** 走到锚点附近并面向它（告示板等交互用） */
  walkToAnchor(anchorKey: string) {
    const point = this.hall?.anchorPoints.get(anchorKey)
    if (!point) return
    this.setCameraMode('fps')
    if (this.sceneId === 'town') {
      // 坊市锚点本身就是街面上可站的位置：直接站到锚点，面向该 plot 的门面中心
      this.fps.teleport(point.x, point.z)
      const node = this.hall?.root.getObjectByName(anchorKey)
      if (node) {
        node.updateWorldMatrix(true, true)
        const box = new THREE.Box3().setFromObject(node)
        const cx = (box.min.x + box.max.x) / 2
        const cz = (box.min.z + box.max.z) / 2
        this.fps.lookAt(cx, cz, Math.min(point.y + 1.7, (box.min.y + box.max.y) / 2))
      } else {
        this.fps.lookAt(point.x, point.z, point.y + 1.2)
      }
      return
    }
    // 五景优先用布局里标定的安全站位（避开池水/吧台/家具）；旧数据回退到原算法
    const stand = this.layout.anchorStand?.[anchorKey]
    if (stand) {
      this.fps.teleport(stand[0], stand[1])
    } else {
      const cx = (this.layout.bounds.minX + this.layout.bounds.maxX) / 2
      const cz = (this.layout.bounds.minZ + this.layout.bounds.maxZ) / 2
      const dx = point.x - cx
      const dz = point.z - cz
      const len = Math.hypot(dx, dz) || 1
      this.fps.teleport(point.x - (dx / len) * 1.7, point.z - (dz / len) * 1.7)
    }
    this.fps.lookAt(point.x, point.z, point.y)
  }

  /** 锚点在屏幕上的像素位置（验收脚本用） */
  screenOfAnchor(anchorKey: string) {
    const point = this.hall?.anchorPoints.get(anchorKey)
    if (!point) return null
    this.camera.updateMatrixWorld(true)
    let v: THREE.Vector3
    if (this.sceneId === 'town') {
      // 坊市锚点是站位点（脚下）；屏幕取点要投到该 plot 的可点击门面中心
      const node = this.hall?.root.getObjectByName(anchorKey)
      if (node) {
        node.updateWorldMatrix(true, true)
        const box = new THREE.Box3().setFromObject(node)
        const c = box.getCenter(new THREE.Vector3())
        v = new THREE.Vector3(c.x, Math.min(Math.max(c.y, box.min.y + 0.5), box.max.y - 0.5), c.z)
      } else {
        v = new THREE.Vector3(point.x, point.y + 1.1, point.z)
      }
    } else {
      v = new THREE.Vector3(point.x, point.y, point.z)
    }
    v.project(this.camera)
    const rect = this.renderer.domElement.getBoundingClientRect()
    return {
      x: Math.round(rect.left + (v.x * 0.5 + 0.5) * rect.width),
      y: Math.round(rect.top + (-v.y * 0.5 + 0.5) * rect.height),
    }
  }

  /** 验收脚本：直接问「这个屏幕坐标会选中什么」 */
  pickAt(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
    const hit = this.pick()
    return hit ? { object: hit.object.name || hit.object.type, distance: +hit.distance.toFixed(2), result: this.resolve(hit.object) } : null
  }

  /** 座位在屏幕上的像素位置（验收脚本模拟真实点击用） */
  screenOfSeat(seatKey: string) {
    const p = seatPlacementIn(this.layout, seatKey)
    if (!p) return null
    this.camera.updateMatrixWorld(true)
    // 瞄准坐面本身（不是坐面上方），否则射线会越过凳子打到吧台/桌子上
    const v = new THREE.Vector3(p.pos[0], p.seatY - 0.04, p.pos[2])
    v.project(this.camera)
    const rect = this.renderer.domElement.getBoundingClientRect()
    return {
      x: Math.round(rect.left + (v.x * 0.5 + 0.5) * rect.width),
      y: Math.round(rect.top + (-v.y * 0.5 + 0.5) * rect.height),
    }
  }

  /** 第一夜：进入 / 推进 / 退出本地序章。结束后恢复真实座位与灯光。 */
  setFirstNight(stage: FirstNightStage, choice: FirstNightChoice | null) {
    if (stage === 'closed') {
      if (this.firstNight) {
        this.firstNight.dispose()
        this.firstNight = null
      }
      this.storyActive = false
      this.storyShot = null
      this.restoreHallLighting()
      if (this.sceneId === 'tavern_hall') {
        for (const actor of this.actors.values()) actor.group.visible = true
        for (const prop of this.props.values()) prop.visible = true
        this.syncSeats()
        this.resetView()
      }
      this.callbacks.onHover(null)
      return
    }
    if (this.sceneId !== 'tavern_hall') return
    this.storyActive = true
    if (this.keepsake) this.keepsake.visible = false
    this.applyFirstNightLighting()
    if (!this.firstNight) this.firstNight = new FirstNightScene(this.scene, this.layout, this.camera)
    this.firstNight.setStage(stage, choice)
    for (const actor of this.actors.values()) actor.group.visible = false
    for (const prop of this.props.values()) prop.visible = false
    this.callbacks.onHover(null)
    const shot = FIRST_NIGHT_SHOTS[stage]
    // Portrait screens leave the report card over the lower half; aim lower so the
    // tabletop signal and the returning person remain above the reading surface.
    const target = this.camera.aspect < 0.75 && stage === 'report'
      ? ([-1.98, 0.08, 3.12] as [number, number, number])
      : shot.target
    this.moveStoryShot(shot.pos, target, shot.fov, shot.duration)
  }


  private applyFirstNightLighting() {
    // 压暗环境光与整排灯笼，只把光留在桌子、那盏烛火和她的脸上。
    this.ambientLight.intensity = 0.13
    this.hemisphereLight.intensity = 0.2
    this.moonLight.intensity = 0.4
    this.fillLight.intensity = 0.08
    this.lanternFactor = 0.15
    this.hearthFactor = 0.28
    this.renderer.toneMappingExposure = 1.22
    this.scene.fog = new THREE.Fog(0x090d11, 6.5, 24)
    this.venue?.setStoryDim?.(true)
  }

  private restoreHallLighting() {
    this.ambientLight.intensity = 0.55
    this.hemisphereLight.intensity = 0.5
    this.moonLight.intensity = 1.15
    this.fillLight.intensity = 0.42
    this.lanternFactor = 1
    this.hearthFactor = 1
    this.renderer.toneMappingExposure = 1.1
    this.venue?.setStoryDim?.(false)
    if (this.venue) this.venue.setAtmosphere(this.venue.atmosphereNow())
    else if (this.sceneId !== 'town') this.applyFog()
  }

  private moveStoryShot(
    toPos: [number, number, number],
    toTarget: [number, number, number],
    fov: number,
    duration: number,
  ) {
    const fromPos = this.camera.position.clone()
    const direction = new THREE.Vector3()
    this.camera.getWorldDirection(direction)
    const fromTarget = fromPos.clone().addScaledVector(direction, 3)
    this.storyShot = {
      fromPos,
      fromTarget,
      toPos: new THREE.Vector3(toPos[0], toPos[1], toPos[2]),
      toTarget: new THREE.Vector3(toTarget[0], toTarget[1], toTarget[2]),
      startedAt: performance.now(),
      duration,
    }
    this.storyLookTarget.copy(fromTarget)
    this.cameraMode = 'orbit'
    this.fps.setEnabled(false)
    this.controls.enabled = false
    this.camera.fov = fov
    this.camera.updateProjectionMatrix()
  }

  private attachKeepsake() {
    if (this.keepsake) {
      disposeStoryProp(this.keepsake)
      this.keepsake = null
    }
    if (this.sceneId !== 'tavern_hall' || !this.hall || !this.keepsakeChoice) return
    const keepsake = createFirstNightKeepsake(this.keepsakeChoice)
    keepsake.position.set(-1.90, 0.755, 3.32)
    keepsake.rotation.y = 0.08
    keepsake.visible = !this.storyActive
    this.hall.root.add(keepsake)
    this.keepsake = keepsake
  }

  /** 序章结束后，把带回桌面的那一件小物留在正常大堂里；只是余韵，不进背包。 */
  setFirstNightKeepsake(choice: FirstNightChoice | null) {
    this.keepsakeChoice = choice
    this.attachKeepsake()
  }

  private disposeSecondNight() {
    if (!this.secondNightScene) return
    disposeStoryProp(this.secondNightScene.root)
    this.secondNightScene = null
  }

  /** 第二夜：在茶舍柜台点亮正式 GLB 烛台，并摆上第一夜带回的信物。 */
  setSecondNight(stage: SecondNightStage, source: FirstNightChoice | null, ending: SecondNightEnding | null) {
    if (stage === 'closed') {
      this.disposeSecondNight()
      return
    }
    if (this.sceneId !== 'tea_house' || !this.hall) return
    if (!this.secondNightScene) {
      const root = new THREE.Group()
      root.name = 'second-night:stage'
      const candlestick = createStoryCandlestick()
      candlestick.position.set(-8.94, 1.04, -5.59)
      root.add(candlestick)
      const flame = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 6, 4),
        new THREE.MeshBasicMaterial({ color: 0xffd590, toneMapped: false }),
      )
      flame.scale.set(0.85, 1.7, 0.85)
      flame.position.set(-8.94, 1.29, -5.59)
      root.add(flame)
      const light = new THREE.PointLight(0xffb066, 18, 5.5, 2)
      light.position.set(-8.94, 1.34, -5.48)
      root.add(light)
      if (source) {
        const keepsake = createFirstNightKeepsake(source)
        keepsake.position.set(-8.55, 1.04, -5.42)
        keepsake.rotation.y = 0.28
        root.add(keepsake)
      }
      this.scene.add(root)
      this.secondNightScene = { root, flame, light, stage, ending }
      return
    }
    this.secondNightScene.stage = stage
    this.secondNightScene.ending = ending
  }


  /** 出发过场（D1/D2）：只在服务端确认出发之后调用 */
  playDeparture() {
    this.cue?.dispose()
    const doorZ = this.layout.anchors.door?.[2] ?? 9.4
    this.cue = playDeparture(this.scene, { doorZ })
  }

  /** 灵兽登场（D3）：外观由 life_id 派生，资产来自 Blender */
  summonBeast(beast: { name: string; species?: string | null }, look: BeastLook) {
    const group = buildBeast(beast, look)
    if (!group) return false
    if (this.beast) {
      this.scene.remove(this.beast)
      this.disposeTree(this.beast)
    }
    const spot = this.hall?.anchorPoints.get('hearth') ?? new THREE.Vector3(0, 0, -3)
    group.position.set(spot.x + 1.6, 0, spot.z + 1.2)
    group.rotation.y = 0.6
    this.scene.add(group)
    this.beast = group
    return true
  }

  /** 事件演出（D2）：breakthrough / alchemy / alchemy-fail / portal */
  playCue(kind: 'breakthrough' | 'alchemy' | 'alchemy-fail' | 'portal') {
    this.cue?.dispose()
    const tables = this.layout.anchors.tables ?? [0, 0, 1.5]
    const door = this.layout.anchors.door ?? [0, 0, 9.2]
    if (kind === 'breakthrough') this.cue = playBreakthrough(this.scene, { x: tables[0], z: tables[2] })
    else if (kind === 'alchemy') this.cue = playAlchemy(this.scene, { x: tables[0], z: tables[2], success: true })
    else if (kind === 'alchemy-fail') this.cue = playAlchemy(this.scene, { x: tables[0], z: tables[2], success: false })
    else this.cue = playPortal(this.scene, { x: door[0], z: door[2] - 0.8 })
  }

  stageRunning() {
    return this.cue !== null
  }

  /** 世界坐标下的座位朝向与坐面高度（验收脚本核对） */
  seatAudit() {
    return seats.map((seat) => {
      const p = seatPlacementIn(this.layout, seat.seat_key)
      const node = this.hall?.seatNodes.get(seat.seat_key)
      const box = new THREE.Box3()
      if (node) box.setFromObject(node)
      return {
        seatKey: seat.seat_key,
        zone: seat.zone,
        placement: p ? { pos: p.pos, yaw: +p.yaw.toFixed(3), seatY: p.seatY } : null,
        box: node ? { min: box.min.toArray().map((v) => +v.toFixed(3)), max: box.max.toArray().map((v) => +v.toFixed(3)) } : null,
      }
    })
  }

  private animate = () => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.animate)
    const now = performance.now()
    if (this.collectFrames > 0 && this.lastFrameAt > 0) {
      this.frameDeltas.push(now - this.lastFrameAt)
      this.collectFrames -= 1
      if (this.collectFrames === 0 && this.frameResolve) {
        const fn = this.frameResolve
        this.frameResolve = null
        fn(this.frameDeltas)
      }
    }
    this.lastFrameAt = now

    const dt = Math.min(0.06, this.clock.getDelta())
    const t = this.clock.elapsedTime
    if (this.storyShot) {
      const p = Math.min(1, (performance.now() - this.storyShot.startedAt) / this.storyShot.duration)
      const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
      this.camera.position.lerpVectors(this.storyShot.fromPos, this.storyShot.toPos, e)
      this.storyLookTarget.lerpVectors(this.storyShot.fromTarget, this.storyShot.toTarget, e)
      this.camera.lookAt(this.storyLookTarget)
      if (p >= 1) this.storyShot = null
    } else if (this.cameraMode === 'fps') this.fps.update(dt)
    else if (this.controls.enabled) this.controls.update()

    if (this.hall) {
      const flicker = 0.86 + Math.sin(t * 7.1) * 0.08 + Math.sin(t * 13.7) * 0.05
      if (this.hall.hearthLight) this.hall.hearthLight.intensity = 45 * flicker * this.hearthFactor
      this.hall.lanternLights.forEach((light, i) => {
        light.intensity = 26 * (0.92 + Math.sin(t * 3.1 + i * 1.7) * 0.08) * this.lanternFactor
      })
      this.hall.lanterns.forEach((lantern, i) => {
        lantern.rotation.z = Math.sin(t * 0.7 + i) * 0.03
        lantern.rotation.x = Math.cos(t * 0.55 + i * 1.3) * 0.02
      })
    }
    for (const actor of this.actors.values()) {
      actor.halo.rotation.z = t * 0.35
      // 细微表情与呼吸只动脸部、袖肩局部，不再压扁整个角色（脚底不会离地）。
      actor.update?.(t)
    }
    this.venue?.update(t, dt)
    if (this.firstNight) this.firstNight.update(dt, t)
    if (this.secondNightScene) {
      const second = this.secondNightScene
      const base = second.ending === 'knock' ? 28 : second.ending === 'listen' ? 19 : 14
      second.light.intensity = base * (0.94 + Math.sin(t * 8.7) * 0.06)
      second.flame.scale.set(0.85 + Math.sin(t * 10) * 0.08, 1.7 + Math.sin(t * 13) * 0.16, 0.85)
    }
    if (this.cue && this.cue.update(dt)) {
      this.cue.dispose()
      this.cue = null
    }
    this.dust.rotation.y = t * 0.014
    this.mist.position.y = Math.sin(t * 0.22) * 0.35

    if (this.world) {
      this.world.update(dt, t)
      this.market?.update(t, this.world, this.cameraMode === 'fps' ? { x: this.camera.position.x, z: this.camera.position.z } : undefined)
      this.world.render()
    } else {
      this.renderer.render(this.scene, this.camera)
    }
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp)
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove)
    this.renderer.domElement.removeEventListener('pointerleave', this.onPointerLeave)
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('keydown', this.onKeyDown)
    if (this.venue || this.market) this.teardownScene()
    else {
      this.cue?.dispose()
      this.firstNight?.dispose()
    }
    for (const field of [this.dust, this.mist]) {
      field.geometry.dispose()
      const materials = Array.isArray(field.material) ? field.material : [field.material]
      for (const m of materials) m.dispose()
    }
    this.moonLight.shadow.dispose()
    this.fps.dispose()
    this.controls.dispose()
    this.renderer.dispose()
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }
  }
}

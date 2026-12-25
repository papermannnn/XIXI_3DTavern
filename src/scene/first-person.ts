import * as THREE from 'three'

/** 轴对齐碰撞盒（简化碰撞：不做物理引擎，只用 AABB + 圆推挤） */
export interface Collider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  label?: string
}

export interface FirstPersonOptions {
  /** 眼高（米）。站立 1.62，坐下后 1.20 */
  eyeHeight?: number
  walkSpeed?: number
  runSpeed?: number
  radius?: number
  /** 大堂可行走边界 */
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number }
  colliders?: Collider[]
}

/**
 * 第一人称漫游控制器（口径 5）。
 *
 * - 桌面：WASD/方向键移动，鼠标（PointerLock）转视角，Shift 疾走。
 * - 触屏：由 App 层把左摇杆 / 右滑动的输入喂进来（moveInput / lookInput）。
 * - 碰撞：大堂边界 + 家具 AABB 圆推挤，不做物理引擎、不做跳跃。
 */
export class FirstPersonController {
  readonly camera: THREE.PerspectiveCamera
  private element: HTMLElement
  private eyeHeight: number
  private walkSpeed: number
  private runSpeed: number
  private radius: number
  private bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  private colliders: Collider[]
  /** 行走地面高度（坊市的廊桥拱面、台地都靠它抬脚） */
  private groundHeight: (x: number, z: number) => number = () => 0

  private position = new THREE.Vector3(0, 0, 8.2)
  private velocity = new THREE.Vector3()
  private yaw = Math.PI
  private pitch = -0.06
  private keys = new Set<string>()
  private touchMove = new THREE.Vector2()
  private touchLook = new THREE.Vector2()
  private locked = false
  private enabled = false
  private headBob = 0
  private bobPhase = 0

  constructor(element: HTMLElement, camera: THREE.PerspectiveCamera, options: FirstPersonOptions = {}) {
    this.element = element
    this.camera = camera
    this.eyeHeight = options.eyeHeight ?? 1.62
    this.walkSpeed = options.walkSpeed ?? 3.1
    this.runSpeed = options.runSpeed ?? 5.4
    this.radius = options.radius ?? 0.34
    this.bounds = options.bounds ?? { minX: -12.4, maxX: 12.4, minZ: -7.0, maxZ: 10.0 }
    this.colliders = options.colliders ?? []

    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    document.addEventListener('pointerlockchange', this.onPointerLockChange)
    document.addEventListener('mousemove', this.onMouseMove)
    this.applyCamera()
  }

  setColliders(colliders: Collider[]) {
    this.colliders = colliders
  }

  setGroundHeight(fn: ((x: number, z: number) => number) | null) {
    this.groundHeight = fn ?? (() => 0)
    this.applyCamera()
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (!enabled) {
      this.keys.clear()
      this.velocity.set(0, 0, 0)
      this.headBob = 0
      this.touchMove.set(0, 0)
      this.touchLook.set(0, 0)
      this.releaseLock()
    }
  }

  isLocked() {
    return this.locked
  }

  requestLock() {
    if (!this.enabled) return
    const el = this.element as HTMLElement & { requestPointerLock?: () => void }
    el.requestPointerLock?.()
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock()
  }

  /** 传送玩家（场景切换 / 入座） */
  teleport(x: number, z: number, yaw?: number) {
    this.position.set(x, 0, z)
    this.velocity.set(0, 0, 0)
    this.headBob = this.bobPhase = 0
    if (typeof yaw === 'number') {
      this.yaw = yaw
      this.pitch = -0.02
    }
    this.applyCamera()
  }

  /** 朝 (x, y, z) 看：同时算 yaw 与 pitch，避免「走过去却看不到座位」 */
  lookAt(x: number, z: number, y = 1) {
    const dx = x - this.position.x
    const dz = z - this.position.z
    const dist = Math.hypot(dx, dz) || 1
    this.yaw = Math.atan2(-dx, -dz)
    this.pitch = Math.atan2(y - this.camera.position.y, dist)
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch))
    this.applyCamera()
  }

  positionNow() {
    return this.position.clone()
  }

  /** 触屏左摇杆：x/y ∈ [-1,1]（y 正 = 前） */
  moveInput(x: number, y: number) {
    this.touchMove.set(x, y)
  }

  /** 触屏右半屏拖动：像素增量 */
  lookInput(dx: number, dy: number) {
    this.touchLook.x += dx
    this.touchLook.y += dy
  }

  /** 未锁指针时的拖拽视角（像素增量） */
  lookDrag(dx: number, dy: number) {
    if (!this.enabled) return
    this.yaw -= dx * 0.0035
    this.pitch -= dy * 0.0035
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch))
    this.applyCamera()
  }

  private onPointerLockChange = () => {
    this.locked = document.pointerLockElement === this.element
  }

  private onMouseMove = (event: MouseEvent) => {
    if (!this.locked || !this.enabled) return
    this.yaw -= event.movementX * 0.0022
    this.pitch -= event.movementY * 0.0022
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch))
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (!this.enabled || event.defaultPrevented || event.target instanceof HTMLElement && event.target.closest('input,textarea,select,button,[contenteditable]')) return
    this.keys.add(event.code)
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(event.code)) event.preventDefault()
  }

  private onKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code)
  }

  private moveVector(): THREE.Vector2 {
    let x = 0
    let y = 0
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1
    x += this.touchMove.x
    y += this.touchMove.y
    const len = Math.hypot(x, y)
    if (len > 1) {
      x /= len
      y /= len
    }
    return new THREE.Vector2(x, y)
  }

  update(dt: number) {
    if (!this.enabled) return

    // 触屏视角增量（桌面走 pointerlock 的 movementX/Y）
    if (this.touchLook.lengthSq() > 0) {
      this.yaw -= this.touchLook.x * 0.004
      this.pitch -= this.touchLook.y * 0.004
      this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch))
      this.touchLook.set(0, 0)
    }

    const input = this.moveVector()
    const running = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
    const speed = running ? this.runSpeed : this.walkSpeed

    const sin = Math.sin(this.yaw)
    const cos = Math.cos(this.yaw)
    // 前方向 = (-sin, -cos)，右方向 = (cos, -sin)
    const wishX = input.x * cos - input.y * sin
    const wishZ = -input.x * sin - input.y * cos

    // 以秒为单位的阻尼；松键时更快停稳，低帧率下也不会突然跳到全速。
    const blend = 1 - Math.exp(-(input.lengthSq() ? 14 : 22) * dt)
    this.velocity.x += (wishX * speed - this.velocity.x) * blend
    this.velocity.z += (wishZ * speed - this.velocity.z) * blend

    // 把长帧拆成小于半径的位移，圆心不会越过窄柱或栏杆。
    const dx = this.velocity.x * dt, dz = this.velocity.z * dt
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / Math.max(0.05, this.radius * 0.65)))
    const startX = this.position.x, startZ = this.position.z
    for (let i = 0; i < steps; i++) {
      this.position.x += dx / steps
      this.position.z += dz / steps
      this.resolveCollisions()
    }
    // 用碰撞后的实际步幅驱动镜头，贴墙滑行时保留切向速度，顶住墙时停止起伏。
    if (dt > 0) {
      const movedX = this.position.x - startX, movedZ = this.position.z - startZ
      const distance = Math.min(Math.hypot(dx, dz), Math.hypot(movedX, movedZ))
      this.bobPhase += distance * 3.2
      const bob = Math.sin(this.bobPhase) * Math.min(0.022, distance / dt * 0.005)
      this.headBob += (bob - this.headBob) * (1 - Math.exp(-18 * dt))
    }
    this.applyCamera()
  }

  private resolveCollisions() {
    // 拐角处一次推挤可能把玩家送回相邻碰撞盒。空旷处仍只扫描一次。
    for (let pass = 0; pass < 3; pass++) {
      const { x, z } = this.position
      this.resolveContacts()
      if (Math.abs(this.position.x - x) + Math.abs(this.position.z - z) < 1e-6) break
    }
  }

  private resolveContacts() {
    const r = this.radius
    const b = this.bounds
    this.position.x = Math.max(b.minX + r, Math.min(b.maxX - r, this.position.x))
    this.position.z = Math.max(b.minZ + r, Math.min(b.maxZ - r, this.position.z))

    for (const box of this.colliders) {
      const closestX = Math.max(box.minX, Math.min(box.maxX, this.position.x))
      const closestZ = Math.max(box.minZ, Math.min(box.maxZ, this.position.z))
      const dx = this.position.x - closestX
      const dz = this.position.z - closestZ
      const distSq = dx * dx + dz * dz
      if (distSq >= r * r) continue
      const dist = Math.sqrt(distSq)
      if (dist > 0.0001) {
        const push = (r - dist) / dist
        this.position.x += dx * push
        this.position.z += dz * push
        const into = (this.velocity.x * dx + this.velocity.z * dz) / distSq
        if (into < 0) {
          this.velocity.x -= into * dx
          this.velocity.z -= into * dz
        }
      } else {
        // 圆心落在盒内：朝最近的边推出去
        const left = Math.abs(this.position.x - box.minX)
        const right = Math.abs(box.maxX - this.position.x)
        const near = Math.abs(this.position.z - box.minZ)
        const far = Math.abs(box.maxZ - this.position.z)
        const min = Math.min(left, right, near, far)
        if (min === left) this.position.x = box.minX - r
        else if (min === right) this.position.x = box.maxX + r
        else if (min === near) this.position.z = box.minZ - r
        else this.position.z = box.maxZ + r
      }
    }
  }

  private applyCamera() {
    const ground = this.groundHeight(this.position.x, this.position.z)
    this.camera.position.set(this.position.x, ground + this.eyeHeight + this.headBob, this.position.z)
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.y = this.yaw
    this.camera.rotation.x = this.pitch
    this.camera.rotation.z = 0
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    document.removeEventListener('pointerlockchange', this.onPointerLockChange)
    document.removeEventListener('mousemove', this.onMouseMove)
    this.releaseLock()
  }
}

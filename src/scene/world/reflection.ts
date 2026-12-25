import * as THREE from 'three'

/**
 * 山溪镜面的私有代理批。源场景只读：提取桥、塔、石灯、桥灯、临河窗纸与檐灯，
 * 把世界坐标烘成主体、灯纸两个无索引批次。代理按水面高度上下翻转，用原相机在原视口绘制，
 * 因而倒影与真实透视/视差一致，不需要第二台相机或递归重画整个坊市。
 * 这个文件不 import water.ts；由 WaterSurface 持有并释放全部 GPU 私有资源。
 */

const KIND_BODY = 0
const KIND_WINDOW = 1
const KIND_PAPER = 2

interface Batch {
  position: number[]
  color: number[]
  kind: number[]
  triangles: number
}

function newBatch(): Batch {
  return { position: [], color: [], kind: [], triangles: 0 }
}

interface MeshSource {
  mesh: THREE.Mesh
  kind: number
  section: string
}

const HERO_NAMES = new Set(['bridge', 'pagoda', 'stone-lantern', 'bridge-lamp'])

/** CPU 端只做一次：烘焙代理批（不是着色器逐帧计算）。 */
export class ReflectionPass {
  readonly target: THREE.WebGLRenderTarget
  // 独立模板缓冲只标记「镜像代理实际覆盖」的像素，水面据此区分空天空与透明倒影。
  readonly info = { triangles: 0, hero: 0, lights: 0, vertices: 0 }
  ready = false
  sampleReady = false

  private readonly scene = new THREE.Scene()
  private readonly mirror = new THREE.Group()
  private readonly material: THREE.ShaderMaterial
  private readonly bodyTint = { value: new THREE.Color(0.42, 0.62, 0.73) }
  private readonly windowTint = { value: new THREE.Color(0.9, 0.62, 0.3) }
  private readonly paperTint = { value: new THREE.Color(1.1, 0.72, 0.36) }
  private readonly tintSource = new Map<number, THREE.Color>()
  private readonly meshParts: THREE.Mesh[] = []
  private readonly bufferSize = new THREE.Vector2()
  private readonly clearColor = new THREE.Color()
  private readonly view = new Float64Array(32)
  private hasView = false
  private dirty = true
  private low = false
  private disposed = false
  private failed = false
  private waterY = 0

  constructor() {
    this.scene.name = 'stream-reflection-proxy'
    this.mirror.name = 'stream-reflection-mirror'
    this.scene.add(this.mirror)
    this.material = new THREE.ShaderMaterial({
      name: 'stream-reflection-proxy-material',
      uniforms: {
        uBodyTint: this.bodyTint,
        uWindowTint: this.windowTint,
        uPaperTint: this.paperTint,
      },
      vertexShader: [
        'attribute float aKind;',
        'attribute vec3 color;',
        'varying vec3 vColor;',
        'varying float vKind;',
        'void main() {',
        '  vColor = color;',
        '  vKind = aKind;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}',
      ].join('\n'),
      fragmentShader: [
        'precision highp float;',
        'uniform vec3 uBodyTint;',
        'uniform vec3 uWindowTint;',
        'uniform vec3 uPaperTint;',
        'varying vec3 vColor;',
        'varying float vKind;',
        'void main() {',
        '  vec3 c = vColor;',
        '  if (vKind < 0.5) c *= uBodyTint;',
        '  else if (vKind < 1.5) c *= uWindowTint;',
        '  else c *= uPaperTint;',
        '  gl_FragColor = vec4(c, 1.0);',
        '}',
      ].join('\n'),
      depthTest: true,
      depthWrite: true,
      transparent: false,
      blending: THREE.NoBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    })
    this.target = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    })
    this.target.texture.name = 'stream-reflection-linear-half'
    this.target.texture.colorSpace = THREE.NoColorSpace
    this.scene.matrixWorldAutoUpdate = true
  }

  /** root 完成构建后调用一次；只读取它的矩阵和几何，不保存其引用、不改其材质。 */
  prepare(root: THREE.Group, waterMesh: THREE.Mesh): void {
    if (this.ready || this.disposed) return
    root.updateMatrixWorld(true)
    const tmp = new THREE.Vector3()
    this.waterY = waterMesh.getWorldPosition(tmp).y

    const hero: Batch = newBatch()
    const lights: Batch = newBatch()
    const heroSources: MeshSource[] = []
    const lightSources: MeshSource[] = []

    root.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return
      // 桥的精细层由主场景独占；船上的灯随船移动，不能烘在静态倒影里。
      if (mesh === waterMesh || mesh.userData.skipReflection === true || !mesh.visible || !mesh.geometry) return
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
      if (!mat) return
      const section = (mesh.name || '').toLowerCase()
      const materialName = (mat.name || '').toLowerCase()
      const joined = section + ' ' + materialName
      const kind = joined.includes('lanternpaper') ? KIND_PAPER : joined.includes('window') ? KIND_WINDOW : KIND_BODY
      const tintable = mat as THREE.MeshBasicMaterial
      if (kind !== KIND_BODY && tintable.color) {
        if (!this.tintSource.has(kind)) this.tintSource.set(kind, tintable.color)
      }
      let isHero = false
      let cursor: THREE.Object3D | null = mesh
      while (cursor && cursor !== root) {
        const name = cursor.name.toLowerCase()
        if (HERO_NAMES.has(name)) { isHero = true; break }
        cursor = cursor.parent
      }
      if (isHero) {
        if (kind === KIND_BODY && (mat.transparent || mat.depthWrite === false)) return
        heroSources.push({ mesh, kind, section })
      } else if (kind !== KIND_BODY) {
        if (mat.transparent) return
        lightSources.push({ mesh, kind, section })
      }
    })

    // 先桥塔、灯柱；再临河窗纸与檐灯。总额有限，低配只降 RT 取样数，不丢主要倒影。
    const HERO_TRIANGLES = 90000
    const LIGHT_TRIANGLES = 32000
    for (const source of heroSources) {
      if (hero.triangles >= HERO_TRIANGLES) break
      this.appendMesh(hero, source.mesh, source.kind, HERO_TRIANGLES, null)
    }
    for (const source of lightSources) {
      if (lights.triangles >= LIGHT_TRIANGLES) break
      this.appendMesh(lights, source.mesh, source.kind, LIGHT_TRIANGLES, (x, _y, z) => Math.abs(x) <= 24 && z >= -55 && z <= 48)
    }

    const heroMesh = this.makeProxyMesh(hero, 'stream-reflection-heroes')
    const lightMesh = this.makeProxyMesh(lights, 'stream-reflection-lights')
    if (heroMesh) this.mirror.add(heroMesh)
    if (lightMesh) this.mirror.add(lightMesh)
    this.mirror.position.y = 2 * this.waterY
    this.mirror.scale.y = -1

    const wsrc = this.tintSource.get(KIND_WINDOW)
    const psrc = this.tintSource.get(KIND_PAPER)
    if (wsrc) this.windowTint.value.copy(wsrc)
    if (psrc) this.paperTint.value.copy(psrc)

    this.info.hero = hero.triangles
    this.info.lights = lights.triangles
    this.info.triangles = hero.triangles + lights.triangles
    this.info.vertices = (this.info.triangles * 3)
    this.ready = true
    this.dirty = true
    this.hasView = false
  }

  private appendMesh(batch: Batch, mesh: THREE.Mesh, kind: number, budget: number, near: ((x: number, y: number, z: number) => boolean) | null): void {
    const geo = mesh.geometry
    const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined
    if (!pos) return
    const colAttr = geo.getAttribute('color') as THREE.BufferAttribute | undefined
    const index = geo.getIndex()
    const count = index ? index.count : pos.count
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    const mc = (mat as THREE.MeshBasicMaterial).color
    const useVertexColor = !!colAttr && (mat as THREE.MeshBasicMaterial).vertexColors === true
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
    for (let i = 0; i + 2 < count; i += 3) {
      if (batch.triangles >= budget) break
      const ia = index ? index.getX(i) : i
      const ib = index ? index.getX(i + 1) : i + 1
      const ic = index ? index.getX(i + 2) : i + 2
      a.fromBufferAttribute(pos, ia).applyMatrix4(mesh.matrixWorld)
      b.fromBufferAttribute(pos, ib).applyMatrix4(mesh.matrixWorld)
      c.fromBufferAttribute(pos, ic).applyMatrix4(mesh.matrixWorld)
      const cx = (a.x + b.x + c.x) / 3
      const cy = (a.y + b.y + c.y) / 3
      const cz = (a.z + b.z + c.z) / 3
      // 不取任何低于水面的源顶点，上下翻转后代理绝不会反窜到水上。
      if (Math.min(a.y, b.y, c.y) < this.waterY) continue
      if (near && !near(cx, cy, cz)) continue
      batch.position.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
      const writeColor = (idx: number) => {
        let r = 1, g = 1, bl = 1
        if (useVertexColor && colAttr) {
          r = colAttr.getX(idx); g = colAttr.getY(idx); bl = colAttr.getZ(idx)
        }
        if (kind === KIND_BODY && mc) { r *= mc.r; g *= mc.g; bl *= mc.b }
        batch.color.push(r, g, bl)
        batch.kind.push(kind)
      }
      writeColor(ia)
      writeColor(ib)
      writeColor(ic)
      batch.triangles += 1
    }
  }

  private makeProxyMesh(batch: Batch, name: string): THREE.Mesh | null {
    if (!batch.triangles) return null
    const geo = new THREE.BufferGeometry()
    geo.name = name + '-geometry'
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(batch.position), 3))
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(batch.color), 3))
    geo.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(batch.kind), 1))
    geo.computeBoundingSphere()
    const mesh = new THREE.Mesh(geo, this.material)
    mesh.name = name
    mesh.frustumCulled = true
    mesh.matrixAutoUpdate = true
    mesh.renderOrder = -1
    this.meshParts.push(mesh)
    return mesh
  }

  /** 每帧只做 18 个浮点拷贝：把真实窗纸/灯笼材质色和天空色喂给代理。 */
  syncLighting(sunColor: THREE.Color, skyColor: THREE.Color): void {
    const bt = this.bodyTint.value
    const br = skyColor.r * 0.68 + sunColor.r * 0.2
    const bg = skyColor.g * 0.68 + sunColor.g * 0.2
    const bb = skyColor.b * 0.68 + sunColor.b * 0.2
    let changed = Math.abs(bt.r - br) + Math.abs(bt.g - bg) + Math.abs(bt.b - bb) > 0.0015
    bt.setRGB(br, bg, bb)
    for (const kind of [KIND_WINDOW, KIND_PAPER]) {
      const src = this.tintSource.get(kind)
      if (!src) continue
      const u = kind === KIND_WINDOW ? this.windowTint.value : this.paperTint.value
      if (Math.abs(u.r - src.r) + Math.abs(u.g - src.g) + Math.abs(u.b - src.b) > 0.0015) changed = true
      u.copy(src)
    }
    if (changed) this.dirty = true
  }

  setQuality(low: boolean): void {
    if (low === this.low) return
    this.low = low
    this.dirty = true
  }

  private fitTarget(width: number, height: number): boolean {
    const aspect = width / Math.max(1, height)
    let w = this.low ? 384 : 768
    let h = Math.round(w / aspect)
    const cap = this.low ? 240 : 512
    if (h > cap) { h = cap; w = Math.round(h * aspect) }
    w = Math.max(48, w)
    h = Math.max(48, h)
    if (this.target.width === w && this.target.height === h) return false
    this.target.setSize(w, h)
    return true
  }

  private consumeView(camera: THREE.Camera): boolean {
    const world = camera.matrixWorld.elements
    const proj = camera.projectionMatrix.elements
    let changed = !this.hasView
    for (let i = 0; i < 16; i += 1) {
      if (this.view[i] !== world[i] || this.view[16 + i] !== proj[i]) changed = true
      this.view[i] = world[i]
      this.view[16 + i] = proj[i]
    }
    this.hasView = true
    return changed
  }

  /**
   * 在 WaterSurface.mesh.onBeforeRender 中调用。临时借用 renderer 画一次私有 RT：
   * 保存目标、视口、清屏色、autoClear、阴影更新和 info，用 finally 逐个还回去。
   * 代理场景没有灯、没有透明件，也没有任何 onBeforeRender，故不会递归。
   */
  draw(renderer: THREE.WebGLRenderer, camera: THREE.Camera): boolean {
    if (!this.ready || this.disposed || this.failed) return this.sampleReady
    renderer.getDrawingBufferSize(this.bufferSize)
    if (this.bufferSize.x < 2 || this.bufferSize.y < 2) return this.sampleReady
    const resized = this.fitTarget(this.bufferSize.x, this.bufferSize.y)
    const moved = this.consumeView(camera)
    if (!this.dirty && !resized && !moved) return this.sampleReady

    this.dirty = false
    const previousTarget = renderer.getRenderTarget()
    const previousFace = renderer.getActiveCubeFace()
    const previousLevel = renderer.getActiveMipmapLevel()
    const previousAutoClear = renderer.autoClear
    const previousColorClear = renderer.autoClearColor
    const previousDepthClear = renderer.autoClearDepth
    const previousStencilClear = renderer.autoClearStencil
    const previousShadowAuto = renderer.shadowMap.autoUpdate
    const previousShadowNeeds = renderer.shadowMap.needsUpdate
    const previousInfoAuto = renderer.info.autoReset
    const previousInfo = {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      points: renderer.info.render.points,
      lines: renderer.info.render.lines,
      frame: renderer.info.render.frame,
    }
    renderer.getClearColor(this.clearColor)
    const previousAlpha = renderer.getClearAlpha()
    let ok = false
    try {
      renderer.autoClear = true
      renderer.autoClearColor = true
      renderer.autoClearDepth = true
      renderer.autoClearStencil = true
      renderer.shadowMap.autoUpdate = false
      renderer.info.autoReset = false
      renderer.setRenderTarget(this.target)
      renderer.setClearColor(0x000000, 0)
      renderer.render(this.scene, camera)
      ok = true
    } catch (error) {
      this.failed = true
      console.warn('[water] private reflection pass disabled after render error', error)
    } finally {
      renderer.setRenderTarget(previousTarget, previousFace, previousLevel)
      renderer.autoClear = previousAutoClear
      renderer.autoClearColor = previousColorClear
      renderer.autoClearDepth = previousDepthClear
      renderer.autoClearStencil = previousStencilClear
      renderer.shadowMap.autoUpdate = previousShadowAuto
      renderer.shadowMap.needsUpdate = previousShadowNeeds
      renderer.info.autoReset = previousInfoAuto
      renderer.info.render.calls = previousInfo.calls
      renderer.info.render.triangles = previousInfo.triangles
      renderer.info.render.points = previousInfo.points
      renderer.info.render.lines = previousInfo.lines
      renderer.info.render.frame = previousInfo.frame
      renderer.setClearColor(this.clearColor, previousAlpha)
    }
    if (ok) this.sampleReady = true
    else this.dirty = true
    return this.sampleReady
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.ready = false
    this.sampleReady = false
    for (const mesh of this.meshParts) mesh.geometry.dispose()
    this.meshParts.length = 0
    this.mirror.clear()
    this.scene.clear()
    this.material.dispose()
    this.target.dispose()
    this.tintSource.clear()
  }
}
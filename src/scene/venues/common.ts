import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { HallRefs } from '../hall'
import { countStats } from '../hall'
import type { SceneLayout, SeatPlacement } from '../../data/placement'
import type { SeatSnapshot } from '../../types'
import type { ActorHandle } from '../actors'
import { VenueFinish } from './finish'
import type { SpringSilk } from './springKit'
import { createContactShadows, createHalos, type Halo } from './details'

export type VenueMood = 'afternoon' | 'night'

export interface VenueBaseLights {
  ambient: THREE.AmbientLight
  hemi: THREE.HemisphereLight
  moon: THREE.DirectionalLight
  fill: THREE.DirectionalLight
}

export interface VenueContext {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  renderer: THREE.WebGLRenderer
  hall: HallRefs
  layout: SceneLayout
  baseLights: VenueBaseLights
  springKit?: SpringSilk | null
}

export interface VenueRuntime {
  root: THREE.Group
  mood: VenueMood
  setAtmosphere(name: string): void
  atmosphereNow(): VenueMood
  setQuality(low: boolean): void
  update(t: number, dt: number): void
  dispose(): void
  setStoryDim?(dim: boolean): void
  buildOccupant?(seat: SeatSnapshot, place: SeatPlacement): ActorHandle | null
  refreshOccupants?(groups: THREE.Object3D[]): void
}

/** GLB 已按槽分 mesh。多材质及动态对象在合并入口完整保留。 */
export function mergeObjectGroups(objects: THREE.Object3D[], finish?: VenueFinish): THREE.Group {
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>()
  for (const obj of objects) {
    obj.updateWorldMatrix(true, true)
    obj.traverse((node) => {
      const mesh = node as THREE.Mesh
      if (!mesh.isMesh || Array.isArray(mesh.material)) return
      const mat = finish?.material(mesh.material) ?? mesh.material
      const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
      const clean = new THREE.BufferGeometry()
      const pos = source.getAttribute('position')
      clean.setAttribute('position', pos.clone())
      const nor = source.getAttribute('normal')
      if (nor) clean.setAttribute('normal', nor.clone()); else clean.computeVertexNormals()
      const uv = source.getAttribute('uv')
      if (uv) clean.setAttribute('uv', uv.clone())
      else if (finish) clean.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2))
      if (source !== mesh.geometry) source.dispose()
      clean.applyMatrix4(mesh.matrixWorld)
      finish?.project(clean, mat)
      const geo = clean
      const list = buckets.get(mat) ?? []
      list.push(geo)
      buckets.set(mat, list)
    })
  }
  const out = new THREE.Group()
  for (const [material, geos] of buckets) {
    const merged = mergeGeometries(geos, false)
    for (const g of geos) g.dispose()
    if (!merged) continue
    const mesh = new THREE.Mesh(merged, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = `merged:${material.name || material.uuid.slice(0, 6)}`
    out.add(mesh)
  }
  return out
}

/** 合并非可点击、非独立交互的静态陈设，压低 draw call；碰撞仍由 layout JSON 驱动。 */
function mergeStaticChildren(root: THREE.Object3D, finish: VenueFinish, exclude?: (obj: THREE.Object3D) => boolean) {
  const candidates = root.children.filter((child) => {
    if (!child.name.startsWith('SM_') || exclude?.(child)) return false
    let hasMesh = false, keep = false
    child.traverse((obj) => {
      const data = obj.userData, mesh = obj as THREE.Mesh
      if (data.preserve || data.anchorKey || data.seatKey || data.tableKey || data.storyAction || data.catKey) keep = true
      if (!mesh.isMesh) return
      hasMesh = true
      if (Array.isArray(mesh.material) || (mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) keep = true
    })
    return hasMesh && !keep
  })
  if (!candidates.length) return null
  const merged = mergeObjectGroups(candidates, finish)
  if (!merged.children.length) return null
  merged.name = 'venue-merged-static'
  for (const c of candidates) {
    root.remove(c)
    // 精修入口曾把共享 GLB 的几何换成场馆自有副本；合批后释放，切景不残留。
    c.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (mesh.isMesh && mesh.geometry.userData?.venueGeometry) mesh.geometry.dispose()
    })
  }
  root.add(merged)
  return merged
}

export function refreshHallStats(hall: HallRefs) {
  hall.stats = countStats(hall.root)
}

export function disposeVenueObject(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const geo = mesh.geometry as THREE.BufferGeometry & { userData?: { shared?: boolean } }
    if (!geo.userData?.shared) geo.dispose()
    const list = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const material of list) {
      if (material.userData?.shared) continue
      const standard = material as THREE.MeshStandardMaterial
      // 精修贴图由 VenueFinish 统一归属与释放；直接挂在共享源材质上的 owned 贴图才逐项释放。
      if (standard.map?.userData.owned) standard.map.dispose()
      if (standard.normalMap?.userData.owned) standard.normalMap.dispose()
      material.dispose()
    }
  })
}

export abstract class VenueBase implements VenueRuntime {
  readonly root = new THREE.Group()
  mood: VenueMood = 'afternoon'
  protected readonly ctx: VenueContext
  private readonly finish = new VenueFinish()
  private readonly optional: THREE.Object3D[] = []
  private halos?: ReturnType<typeof createHalos>
  protected low = false
  protected readonly waterMeshes: THREE.Mesh[] = []
  protected readonly particles: DriftParticles[] = []
  protected readonly updaters: ((t: number, dt: number) => void)[] = []
  protected readonly waterMaterials: { material: THREE.ShaderMaterial; update?: (t: number) => void }[] = []
  protected readonly lights: { light: THREE.PointLight; base: number; phase: number; flicker: number }[] = []
  private elapsed = 0

  constructor(ctx: VenueContext, name: string) {
    this.ctx = ctx
    this.root.name = `venue:${name}`
    ctx.scene.add(this.root)
  }

  protected mergeScenery(exclude?: (obj: THREE.Object3D) => boolean) {
    const root = this.ctx.hall.root
    if (this.finish.enabled) {
      const shadows = createContactShadows(root)
      if (shadows) this.addDecor(shadows)
    }
    this.ctx.springKit?.install(root)
    this.finish.applyObject(root)
    mergeStaticChildren(root, this.finish, exclude)
  }

  protected addDecor(node: THREE.Object3D, optional = false) {
    this.root.add(node)
    if (optional) this.optional.push(node)
    node.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
      for (const material of materials) {
        if (material instanceof THREE.ShaderMaterial && material.uniforms.uTime) this.animateShader(material)
      }
    })
  }

  protected addHalos(entries: Halo[]) {
    this.halos = createHalos(entries)
    this.addDecor(this.halos)
    this.halos.material.uniforms.uStrength.value = this.mood === 'night' ? 0.60 : 0.33
  }

  protected addWater(mesh: THREE.Mesh) {
    this.ctx.hall.root.add(mesh)
    this.waterMeshes.push(mesh)
  }

  protected addDrift(opts: DriftOptions) {
    const field = new DriftParticles(opts)
    this.root.add(field.points)
    this.particles.push(field)
    return field
  }

  protected animateShader(material: THREE.ShaderMaterial, update?: (t: number) => void) {
    this.waterMaterials.push({ material, update })
  }

  protected addPointLight(color: number, intensity: number, distance: number, decay: number, pos: [number, number, number], flicker = 0.05) {
    const light = new THREE.PointLight(color, intensity, distance, decay)
    light.position.set(pos[0], pos[1], pos[2])
    light.castShadow = false
    this.root.add(light)
    this.lights.push({ light, base: intensity, phase: this.lights.length * 1.73, flicker })
    return light
  }

  protected setBaseLights(opts: {
    ambientColor: number; ambientIntensity: number
    hemiSky: number; hemiGround: number; hemiIntensity: number
    moonColor: number; moonIntensity: number; moonPos: [number, number, number]
    fillColor: number; fillIntensity: number; fillPos: [number, number, number]
  }) {
    const { ambient, hemi, moon, fill } = this.ctx.baseLights
    ambient.color.setHex(opts.ambientColor); ambient.intensity = opts.ambientIntensity
    hemi.color.setHex(opts.hemiSky); hemi.groundColor.setHex(opts.hemiGround); hemi.intensity = opts.hemiIntensity
    moon.color.setHex(opts.moonColor); moon.intensity = opts.moonIntensity; moon.position.set(...opts.moonPos)
    fill.color.setHex(opts.fillColor); fill.intensity = opts.fillIntensity; fill.position.set(...opts.fillPos)
  }

  protected setMoodFog(background: number, fogColor: number, fogNear: number, fogFar: number, exposure: number) {
    this.ctx.scene.background = new THREE.Color(background)
    this.ctx.scene.fog = new THREE.Fog(fogColor, fogNear, fogFar)
    this.ctx.renderer.toneMappingExposure = exposure
    if (this.halos) this.halos.material.uniforms.uStrength.value = this.mood === 'night' ? 0.60 : 0.33
  }

  abstract applyMood(mood: VenueMood): void

  setAtmosphere(name: string) {
    this.mood = name === 'night' ? 'night' : 'afternoon'
    this.applyMood(this.mood)
  }

  atmosphereNow(): VenueMood { return this.mood }

  setQuality(low: boolean) {
    for (const field of this.particles) field.setQuality(low)
    this.low = low
    for (const node of this.optional) node.visible = !low
  }

  /** 序章/过场需要压暗时，临时收起 venue 自己的灯光与粒子；结束后由引擎恢复氛围。 */
  setStoryDim(dim: boolean) {
    this.root.visible = !dim
  }

  update(_clock: number, _dt: number) {
    if (document.hidden) return
    const t = (this.elapsed += Math.min(_dt, 0.06))
    for (const wm of this.waterMaterials) { wm.material.uniforms.uTime.value = t; wm.update?.(t) }
    for (const field of this.particles) field.update(t)
    for (const l of this.lights) l.light.intensity = l.base * (1 - l.flicker + l.flicker * (0.5 + 0.5 * Math.sin(t * 2.3 + l.phase)) + l.flicker * 0.3 * Math.sin(t * 7.7 + l.phase * 2.1))
    for (const fn of this.updaters) fn(t, _dt)
  }

  dispose() {
    this.ctx.scene.remove(this.root)
    this.ctx.springKit?.dispose()
    this.finish.dispose()
    this.optional.length = 0
    this.halos = undefined
    disposeVenueObject(this.root)
    for (const mesh of this.waterMeshes) {
      mesh.parent?.remove(mesh)
      disposeVenueObject(mesh)
    }
    for (const field of this.particles) field.dispose()
    this.particles.length = 0
    this.updaters.length = 0
    this.waterMaterials.length = 0
    this.root.clear()
    this.waterMeshes.length = 0
    this.lights.length = 0
  }
}

// ------------------------------------------------------------------ 粒子场
export interface DriftOptions {
  count: number
  center: [number, number, number]
  spreadX: number; height: number; spreadZ: number
  color: number; size: number; speed: number; drift: number; opacity: number
  additive?: boolean; startFade?: number; endFade?: number
  /** 多点蒸汽源：同一粒子场按位点散布，无需每张茶桌额外 draw call。 */
  sites?: [number, number, number][]
}

export class DriftParticles {
  readonly points: THREE.Points
  private readonly material: THREE.ShaderMaterial
  private readonly count: number
  private readonly baseSize: number
  private readonly geometry: THREE.BufferGeometry

  constructor(opts: DriftOptions) {
    this.count = opts.count
    this.baseSize = opts.size
    const positions = new Float32Array(opts.count * 3)
    const seeds = new Float32Array(opts.count)
    for (let i = 0; i < opts.count; i += 1) {
      const site = opts.sites?.[i % opts.sites.length]
      positions[i * 3] = (site?.[0] ?? 0) + (Math.random() - 0.5) * opts.spreadX
      positions[i * 3 + 1] = Math.random() * opts.height
      positions[i * 3 + 2] = (site?.[2] ?? 0) + (Math.random() - 0.5) * opts.spreadZ
      seeds[i] = Math.random()
    }
    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 }, uHeight: { value: opts.height }, uSpeed: { value: opts.speed }, uDrift: { value: opts.drift },
        uSize: { value: opts.size }, uColor: { value: new THREE.Color(opts.color) }, uOpacity: { value: opts.opacity },
        uStart: { value: opts.startFade ?? 0.12 }, uEnd: { value: opts.endFade ?? 0.72 },
      },
      vertexShader: [
        'attribute float aSeed;',
        'uniform float uTime, uHeight, uSpeed, uDrift, uSize, uStart, uEnd;',
        'varying float vAlpha;',
        'void main() {',
        '  vec3 p = position;',
        '  float ph = fract(position.y / uHeight + uTime * uSpeed * (0.55 + aSeed * 0.9) + aSeed * 7.0);',
        '  p.y = ph * uHeight;',
        '  p.x += sin(uTime * 0.55 + aSeed * 19.0 + ph * 6.0) * uDrift;',
        '  p.z += cos(uTime * 0.47 + aSeed * 13.0 + ph * 5.0) * uDrift * 0.65;',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  gl_Position = projectionMatrix * mv;',
        '  gl_PointSize = uSize * (220.0 / max(1.0, -mv.z));',
        '  vAlpha = (0.55 + aSeed * 0.45) * smoothstep(0.0, uStart, ph) * (1.0 - smoothstep(uEnd, 1.0, ph));',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uColor; uniform float uOpacity; varying float vAlpha;',
        'void main() {',
        '  vec2 c = gl_PointCoord - 0.5; float d = length(c);',
        '  if (d > 0.5) discard;',
        '  float a = (1.0 - smoothstep(0.05, 0.5, d)) * uOpacity * vAlpha;',
        '  gl_FragColor = vec4(uColor, a);',
        '  #include <colorspace_fragment>',
        '}',
      ].join('\n'),
    })
    this.points = new THREE.Points(this.geometry, this.material)
    this.points.position.set(...opts.center)
    this.points.frustumCulled = false
    this.points.renderOrder = 6
  }

  update(t: number) { this.material.uniforms.uTime.value = t }

  setQuality(low: boolean) {
    this.geometry.setDrawRange(0, Math.min(this.count, Math.max(6, Math.floor(this.count * (low ? 0.42 : 1)))))
    this.material.uniforms.uSize.value = this.baseSize * (low ? 1.12 : 1)
  }

  dispose() { this.geometry.dispose(); this.material.dispose() }
}

// ------------------------------------------------------------------ 水面
export interface WaterOptions {
  deep: number; shallow: number; foam: number; warm: number
  opacity?: number; glow?: number; warmShift?: number; circle?: boolean
}

export function createWaterMesh(width: number, height: number, opts: WaterOptions, geometry?: THREE.BufferGeometry) {
  const geo = geometry ?? new THREE.PlaneGeometry(width, height, 1, 1)
  if (!geometry) geo.rotateX(-Math.PI / 2)
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(opts.deep) }, uShallow: { value: new THREE.Color(opts.shallow) },
      uFoam: { value: new THREE.Color(opts.foam) }, uWarm: { value: new THREE.Color(opts.warm) },
      uOpacity: { value: opts.opacity ?? 0.9 }, uGlow: { value: opts.glow ?? 0.8 }, uWarmShift: { value: opts.warmShift ?? 0 },
      uCircle: { value: opts.circle ? 1 : 0 },
    },
    vertexShader: [
      'varying vec2 vUv;',
      'void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    ].join('\n'),
    fragmentShader: [
      'uniform float uTime, uOpacity, uGlow, uWarmShift, uCircle;',
      'uniform vec3 uDeep, uShallow, uFoam, uWarm; varying vec2 vUv;',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'void main() {',
      '  vec2 uv = vUv; float t = uTime;',
      '  float edge = uCircle > 0.5 ? 1.0 - length(uv - 0.5) * 2.0 : min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));',
      '  vec2 c = uv - 0.5; float rad = length(c) * 2.0;',
      '  float band = 0.5 + 0.5 * sin(rad * 20.0 - t * 1.15 + sin(uv.x * 9.0 + t * 0.45) * 1.4);',
      '  float flow = 0.5 + 0.5 * sin((uv.x * 1.8 + uv.y) * 18.0 + t * 0.72 + sin(uv.y * 14.0 - t * 0.5) * 1.2);',
      '  float caustic = pow(max(0.0, sin((uv.x + uv.y) * 21.0 + sin(uv.x * 13.0 + t * 0.4) * 1.5) * sin((uv.x - uv.y) * 17.0 - t * 0.6)), 2.0);',
      '  float depthMix = clamp(rad * 0.9 + (flow - 0.5) * 0.18, 0.0, 1.0);',
      '  vec3 col = mix(uShallow, uDeep, depthMix * 0.82 + 0.06);',
      '  col += uShallow * (caustic * 0.28 + band * 0.06);',
      '  float hi = pow(max(0.0, sin(uv.x * 54.0 + sin(uv.y * 18.0 + t) * 2.0 + t * 0.9) * sin(uv.y * 42.0 - t * 1.1)), 10.0);',
      '  col += uFoam * hi * 0.34;',
      '  float rim = 1.0 - smoothstep(0.0, 0.18, edge);',
      '  col = mix(col, uFoam, rim * 0.28);',
      '  float foam = (1.0 - smoothstep(0.0, 0.052, edge)) * (0.55 + 0.35 * sin(t * 1.6 + uv.x * 31.0 + uv.y * 27.0));',
      '  col = mix(col, uFoam, clamp(foam, 0.0, 0.62));',
      '  float wx = uv.x - 0.5 - uWarmShift;',
      '  float streak = exp(-121.0 * wx * wx) * smoothstep(0.16, 0.96, uv.y) * (0.55 + 0.45 * sin(t * 2.2 + uv.y * 23.0));',
      '  col += uWarm * streak * uGlow;',
      '  vec2 cell = uv * 44.0; float seed = hash(floor(cell));',
      '  float flicker = 0.5 + 0.5 * sin(t * 1.75 + seed * 53.0);',
      '  float sparkle = smoothstep(0.89, 1.0, seed) * flicker * flicker * (1.0 - smoothstep(0.02, 0.36, length(fract(cell) - 0.5)));',
      '  col += vec3(1.0, 0.92, 0.72) * sparkle * 0.4;',
      '  gl_FragColor = vec4(col, uOpacity * (0.86 + 0.14 * (1.0 - depthMix)));',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  })
  mat.forceSinglePass = true
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'venue-water'
  mesh.renderOrder = 2
  mesh.userData.isVenueWater = true
  return { mesh, material: mat }
}

// ------------------------------------------------------------------ 天空 / 云海
export function createSkyDome() {
  const geo = new THREE.SphereGeometry(72, 24, 12)
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x173b56) }, uHorizon: { value: new THREE.Color(0x9dc1c0) }, uBottom: { value: new THREE.Color(0x345c63) },
      uSun: { value: new THREE.Color(0xffe6b8) }, uSunDir: { value: new THREE.Vector3(-0.35, 0.52, -0.78).normalize() },
      uStars: { value: 0 },
    },
    vertexShader: [
      'varying vec3 vDir;',
      'void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uTop, uHorizon, uBottom, uSun, uSunDir; uniform float uStars; varying vec3 vDir;',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'void main() {',
      '  vec3 d = normalize(vDir); float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);',
      '  vec3 col = mix(uBottom, uHorizon, smoothstep(0.34, 0.5, h));',
      '  col = mix(col, uTop, smoothstep(0.5, 0.94, h));',
      '  float sd = max(dot(d, normalize(uSunDir)), 0.0);',
      '  col = mix(col, uSun, smoothstep(0.99925, 0.99972, sd) * 0.92);',
      '  col += uSun * pow(sd, 64.0) * 0.22;',
      '  vec2 cell = floor(vec2(atan(d.z, d.x) * 85.0, d.y * 150.0));',
      '  float star = step(0.9965, hash(cell)) * smoothstep(0.52, 0.92, h);',
      '  col += vec3(0.78, 0.88, 1.0) * star * uStars * (0.65 + 0.35 * hash(cell + 7.0));',
      '  gl_FragColor = vec4(col, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  return { mesh, material: mat }
}

export function createCloudSea(width: number, height: number) {
  const geo = new THREE.CircleGeometry(0.5, 48).scale(width, height, 1)
  const mat = new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uSkyTop: { value: new THREE.Color(0x20395a) }, uSkyLow: { value: new THREE.Color(0x9fc9c6) },
      uCloud: { value: new THREE.Color(0xe4f0e9) }, uShade: { value: new THREE.Color(0x608b99) }, uMountain: { value: new THREE.Color(0x2f5d69) },
      uMoon: { value: new THREE.Color(0xfff0c9) }, uGlow: { value: 0.75 },
    },
    vertexShader: [
      'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    ].join('\n'),
    fragmentShader: [
      'uniform float uTime, uGlow; uniform vec3 uSkyTop, uSkyLow, uCloud, uShade, uMountain, uMoon; varying vec2 vUv;',
      'float wave(vec2 p){ return sin(p.x) * 0.5 + sin(p.x * 2.3 + 1.7) * 0.28 + sin(p.x * 4.1 + 0.4) * 0.12; }',
      'void main(){',
      '  vec2 uv = vUv; float t = uTime;',
      '  vec3 col = mix(uSkyLow, uSkyTop, smoothstep(0.12, 0.95, uv.y));',
      '  float ridge = 0.47 + wave(vec2(uv.x * 7.5 + 1.4, 0.0)) * 0.055;',
      '  float mountain = smoothstep(ridge - 0.01, ridge + 0.01, uv.y);',
      '  col = mix(uMountain, col, mountain);',
      '  float clouds = sin((uv.x * 5.0 + sin(uv.y * 8.0 + t * 0.07) * 0.6) + t * 0.03) * 0.5 + 0.5;',
      '  clouds = smoothstep(0.35, 0.85, clouds) * (1.0 - smoothstep(0.28, 0.82, uv.y));',
      '  float cloud2 = smoothstep(0.25, 0.8, sin(uv.x * 11.0 - t * 0.05 + sin(uv.y * 12.0 + t * 0.04)) * 0.5 + 0.5) * (1.0 - smoothstep(0.05, 0.55, uv.y));',
      '  col = mix(col, mix(uShade, uCloud, clouds), clouds * 0.8);',
      '  col = mix(col, uCloud, cloud2 * 0.7);',
      '  float nearRidge = 0.26+0.09*sin(uv.x*11.0)+0.17*abs(uv.x-0.5)+0.024*sin(uv.x*31.0);',
      '  col = mix(uMountain*0.62, col, smoothstep(nearRidge,nearRidge+0.012,uv.y));',
      '  vec2 m = uv - vec2(0.58, 0.70); float md = length(m);',
      '  float moon = (1.0 - smoothstep(0.085, 0.105, md));',
      '  col = mix(col, uMoon, moon * 0.92);',
      '  col += uMoon * exp(-md * 8.5) * 0.22 * uGlow;',
      '  gl_FragColor = vec4(col, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  })
  const mesh = new THREE.Mesh(geo, mat)
  return { mesh, material: mat }
}

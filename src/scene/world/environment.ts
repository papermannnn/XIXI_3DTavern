import * as THREE from 'three'
import { jadeSky } from './jadeSurface'
import { silkFinish } from './silkStalls'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { Sky } from './sky'
import { CloudSea, FireflyField, LeafField, PetalField, RainField, ValleyMist, BirdFlock, SwordRiders, type CanopySpec } from './atmosphere'
import { clamp, lerp } from './noise'
import { RIVER_HALF } from './district'
import type { WorldMaterials } from './materials'
import type { WorldTextures } from './textures'

import { PRESET_LABELS, type EnvPresetName } from './presets'
export { PRESET_LABELS }
export type { EnvPresetName }

interface Preset {
  disc: number
  sunElev: number
  sunAzim: number
  sunColor: number
  sunIntensity: number
  riverBounce?: number
  hemiSky: number
  hemiGround: number
  hemiIntensity: number
  ambientColor: number
  ambientIntensity: number
  skyTop: number
  skyMid: number
  skyHorizon: number
  cloudColor: number
  cloudShade: number
  cloudAmount: number
  starAmount: number
  haze: number
  fogColor: number
  fogNear: number
  fogFar: number
  exposure: number
  lantern: number
  petal: number
  firefly: number
  rain: number
  waterDeep: number
  waterShallow: number
  gradeSat: number
  gradeContrast: number
  gradeGain: [number, number, number]
  bloom: number
}

const PRESETS: Record<EnvPresetName, Preset> = {
  afternoon: {
    sunElev: 36, sunAzim: -53, disc: 1, sunColor: 0xffe6bf, sunIntensity: 3.55,
    riverBounce: 1,
    hemiSky: 0xafd8ff, hemiGround: 0xd2b596, hemiIntensity: 1.48,
    ambientColor: 0xe3edff, ambientIntensity: 0.35,
    skyTop: 0x2268ba, skyMid: 0x6cb8eb, skyHorizon: 0xe1eeef,
    cloudColor: 0xfff9e8, cloudShade: 0x91b3d0, cloudAmount: 0.32, starAmount: 0, haze: 0.19,
    fogColor: 0xc0dce5, fogNear: 38, fogFar: 255,
    exposure: 0.9, lantern: 0.11, petal: 0.96, firefly: 0, rain: 0,
    waterDeep: 0x175563, waterShallow: 0x65afa4,
    gradeSat: 1.035, gradeContrast: 1.055, gradeGain: [1.008, 1, 1], bloom: 0.105,
  },
  dusk: {
    sunElev: 12, sunAzim: -116, disc: 0.94, sunColor: 0xffb374, sunIntensity: 3.05,
    hemiSky: 0xb5c7f4, hemiGround: 0xd19378, hemiIntensity: 1.17,
    ambientColor: 0xffe6ce, ambientIntensity: 0.32,
    skyTop: 0x3a5594, skyMid: 0xcf796e, skyHorizon: 0xffd195,
    cloudColor: 0xffc38a, cloudShade: 0x765d87, cloudAmount: 0.46, starAmount: 0.05, haze: 0.39,
    fogColor: 0xe0ad93, fogNear: 31, fogFar: 242,
    exposure: 0.94, lantern: 0.82, petal: 0.92, firefly: 0.18, rain: 0,
    waterDeep: 0x2a485e, waterShallow: 0xb68a73,
    gradeSat: 1.04, gradeContrast: 1.07, gradeGain: [1.016, 1, 0.99], bloom: 0.21,
  },
  bluehour: {
    sunElev: 20, sunAzim: -143, disc: -0.19, sunColor: 0xb9d1ff, sunIntensity: 1.45,
    hemiSky: 0x92b7ff, hemiGround: 0x876e8e, hemiIntensity: 1.17,
    ambientColor: 0xe2dbe6, ambientIntensity: 0.24,
    skyTop: 0x122b68, skyMid: 0x496aa9, skyHorizon: 0xd6a5af,
    cloudColor: 0xb9a9c5, cloudShade: 0x3b4c7c, cloudAmount: 0.37, starAmount: 0.36, haze: 0.33,
    fogColor: 0x798ab7, fogNear: 27, fogFar: 224,
    exposure: 1, lantern: 1.24, petal: 0.7, firefly: 0.57, rain: 0,
    waterDeep: 0x122f50, waterShallow: 0x526d9c,
    gradeSat: 1.04, gradeContrast: 1.065, gradeGain: [0.985, 1, 1.025], bloom: 0.245,
  },
  night: {
    sunElev: 31, sunAzim: -154, disc: -1, sunColor: 0x93beff, sunIntensity: 0.82,
    hemiSky: 0x6089c3, hemiGround: 0x715f72, hemiIntensity: 0.82,
    ambientColor: 0xb3c2df, ambientIntensity: 0.15,
    skyTop: 0x08112a, skyMid: 0x172d58, skyHorizon: 0x41587b,
    cloudColor: 0x53698f, cloudShade: 0x182949, cloudAmount: 0.24, starAmount: 1, haze: 0.22,
    fogColor: 0x324965, fogNear: 26, fogFar: 218,
    exposure: 0.94, lantern: 1.45, petal: 0.43, firefly: 0.94, rain: 0,
    waterDeep: 0x0b263d, waterShallow: 0x275077,
    gradeSat: 1.025, gradeContrast: 1.055, gradeGain: [0.986, 1, 1.03], bloom: 0.26,
  },
  rain: {
    sunElev: 57, sunAzim: -74, disc: 0, sunColor: 0xe0edf1, sunIntensity: 1.03,
    hemiSky: 0xc5dce4, hemiGround: 0x99a59a, hemiIntensity: 1.54,
    ambientColor: 0xe1e7e5, ambientIntensity: 0.35,
    skyTop: 0x5b7489, skyMid: 0x92aebb, skyHorizon: 0xc6d6d9,
    cloudColor: 0xcadade, cloudShade: 0x697f91, cloudAmount: 0.93, starAmount: 0, haze: 0.8,
    fogColor: 0xadbec3, fogNear: 14, fogFar: 158,
    exposure: 0.89, lantern: 0.58, petal: 0.22, firefly: 0, rain: 1,
    waterDeep: 0x2a5059, waterShallow: 0x708e92,
    gradeSat: 0.88, gradeContrast: 1.035, gradeGain: [0.986, 1, 1.016], bloom: 0.25,
  },
}

interface EnvState {
  disc: number
  sunElev: number
  sunAzim: number
  sunColor: THREE.Color
  sunIntensity: number
  riverBounce: number
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiIntensity: number
  ambientColor: THREE.Color
  ambientIntensity: number
  skyTop: THREE.Color
  skyMid: THREE.Color
  skyHorizon: THREE.Color
  cloudColor: THREE.Color
  cloudShade: THREE.Color
  cloudAmount: number
  starAmount: number
  haze: number
  fogColor: THREE.Color
  fogNear: number
  fogFar: number
  exposure: number
  lantern: number
  petal: number
  firefly: number
  rain: number
  waterDeep: THREE.Color
  waterShallow: THREE.Color
  gradeSat: number
  gradeContrast: number
  gradeGain: THREE.Color
  bloom: number
}

function toState(p: Preset): EnvState {
  return {
    disc: p.disc,
    sunElev: p.sunElev,
    sunAzim: p.sunAzim,
    sunColor: new THREE.Color(p.sunColor),
    sunIntensity: p.sunIntensity,
    riverBounce: p.riverBounce ?? 0,
    hemiSky: new THREE.Color(p.hemiSky),
    hemiGround: new THREE.Color(p.hemiGround),
    hemiIntensity: p.hemiIntensity,
    ambientColor: new THREE.Color(p.ambientColor),
    ambientIntensity: p.ambientIntensity,
    skyTop: new THREE.Color(p.skyTop),
    skyMid: new THREE.Color(p.skyMid),
    skyHorizon: new THREE.Color(p.skyHorizon),
    cloudColor: new THREE.Color(p.cloudColor),
    cloudShade: new THREE.Color(p.cloudShade),
    cloudAmount: p.cloudAmount,
    starAmount: p.starAmount,
    haze: p.haze,
    fogColor: new THREE.Color(p.fogColor),
    fogNear: p.fogNear,
    fogFar: p.fogFar,
    exposure: p.exposure,
    lantern: p.lantern,
    petal: p.petal,
    firefly: p.firefly,
    rain: p.rain,
    waterDeep: new THREE.Color(p.waterDeep),
    waterShallow: new THREE.Color(p.waterShallow),
    gradeSat: p.gradeSat,
    gradeContrast: p.gradeContrast,
    gradeGain: new THREE.Color(p.gradeGain[0], p.gradeGain[1], p.gradeGain[2]),
    bloom: p.bloom,
  }
}

function copyState(dst: EnvState, src: EnvState) {
  dst.disc = src.disc
  dst.sunElev = src.sunElev
  dst.sunAzim = src.sunAzim
  dst.sunColor.copy(src.sunColor)
  dst.sunIntensity = src.sunIntensity
  dst.riverBounce = src.riverBounce
  dst.hemiSky.copy(src.hemiSky)
  dst.hemiGround.copy(src.hemiGround)
  dst.hemiIntensity = src.hemiIntensity
  dst.ambientColor.copy(src.ambientColor)
  dst.ambientIntensity = src.ambientIntensity
  dst.skyTop.copy(src.skyTop)
  dst.skyMid.copy(src.skyMid)
  dst.skyHorizon.copy(src.skyHorizon)
  dst.cloudColor.copy(src.cloudColor)
  dst.cloudShade.copy(src.cloudShade)
  dst.cloudAmount = src.cloudAmount
  dst.starAmount = src.starAmount
  dst.haze = src.haze
  dst.fogColor.copy(src.fogColor)
  dst.fogNear = src.fogNear
  dst.fogFar = src.fogFar
  dst.exposure = src.exposure
  dst.lantern = src.lantern
  dst.petal = src.petal
  dst.firefly = src.firefly
  dst.rain = src.rain
  dst.waterDeep.copy(src.waterDeep)
  dst.waterShallow.copy(src.waterShallow)
  dst.gradeSat = src.gradeSat
  dst.gradeContrast = src.gradeContrast
  dst.gradeGain.copy(src.gradeGain)
  dst.bloom = src.bloom
}

function lerpState(a: EnvState, b: EnvState, t: number, out: EnvState) {
  out.disc = lerp(a.disc, b.disc, t)
  out.sunElev = lerp(a.sunElev, b.sunElev, t)
  out.sunAzim = lerp(a.sunAzim, b.sunAzim, t)
  out.sunColor.lerpColors(a.sunColor, b.sunColor, t)
  out.sunIntensity = lerp(a.sunIntensity, b.sunIntensity, t)
  out.riverBounce = lerp(a.riverBounce, b.riverBounce, t)
  out.hemiSky.lerpColors(a.hemiSky, b.hemiSky, t)
  out.hemiGround.lerpColors(a.hemiGround, b.hemiGround, t)
  out.hemiIntensity = lerp(a.hemiIntensity, b.hemiIntensity, t)
  out.ambientColor.lerpColors(a.ambientColor, b.ambientColor, t)
  out.ambientIntensity = lerp(a.ambientIntensity, b.ambientIntensity, t)
  out.skyTop.lerpColors(a.skyTop, b.skyTop, t)
  out.skyMid.lerpColors(a.skyMid, b.skyMid, t)
  out.skyHorizon.lerpColors(a.skyHorizon, b.skyHorizon, t)
  out.cloudColor.lerpColors(a.cloudColor, b.cloudColor, t)
  out.cloudShade.lerpColors(a.cloudShade, b.cloudShade, t)
  out.cloudAmount = lerp(a.cloudAmount, b.cloudAmount, t)
  out.starAmount = lerp(a.starAmount, b.starAmount, t)
  out.haze = lerp(a.haze, b.haze, t)
  out.fogColor.lerpColors(a.fogColor, b.fogColor, t)
  out.fogNear = lerp(a.fogNear, b.fogNear, t)
  out.fogFar = lerp(a.fogFar, b.fogFar, t)
  out.exposure = lerp(a.exposure, b.exposure, t)
  out.lantern = lerp(a.lantern, b.lantern, t)
  out.petal = lerp(a.petal, b.petal, t)
  out.firefly = lerp(a.firefly, b.firefly, t)
  out.rain = lerp(a.rain, b.rain, t)
  out.waterDeep.lerpColors(a.waterDeep, b.waterDeep, t)
  out.waterShallow.lerpColors(a.waterShallow, b.waterShallow, t)
  out.gradeSat = lerp(a.gradeSat, b.gradeSat, t)
  out.gradeContrast = lerp(a.gradeContrast, b.gradeContrast, t)
  out.gradeGain.lerpColors(a.gradeGain, b.gradeGain, t)
  out.bloom = lerp(a.bloom, b.bloom, t)
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.21 },
    uGrain: { value: 0.006 },
    uSat: { value: 1 },
    uContrast: { value: 1 },
    uGain: { value: new THREE.Color(1, 1, 1) },
    uLift: { value: new THREE.Color(0.006, 0.008, 0.012) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain, uSat, uContrast;
    uniform vec3 uGain, uLift;
    varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      // 外圈才做很轻的色散；人物和细字所在的画面中心只采一次。
      if (r2 > 0.185) {
        vec2 offset = c * (r2 - 0.185) * 0.0015;
        col.r = texture2D(tDiffuse, vUv + offset).r;
        col.b = texture2D(tDiffuse, vUv - offset).b;
      }
      const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
      float lum = max(0.0, dot(col, weights));
      // 对暖色中间调收窄偏色与饱和增幅；让夕照和冷调下的肤色都保留明暗。
      vec2 warm = (col.rg - col.gb) / max(lum, 0.025);
      float skin = smoothstep(0.04, 0.36, warm.x) * smoothstep(0.0, 0.23, warm.y)
                 * smoothstep(0.025, 0.12, lum) * (1.0 - smoothstep(0.8, 1.5, lum));
      col *= mix(uGain, vec3(1.0), 0.76 * skin);
      col = mix(vec3(dot(col, weights)), col, mix(uSat, 1.0, 0.8 * skin));
      // 在线性 HDR 上以 18% 灰为支点，暗部不压死，保留大于 1 的灯芯与云边给 OutputPass。
      col *= 1.0 + (uContrast - 1.0) * (lum - 0.18) / (lum + 0.18);
      col += uLift * (1.0 - smoothstep(0.0, 0.16, lum));
      col *= 1.0 - uVignette * smoothstep(0.065, 0.51, r2);
      vec2 pixel = gl_FragCoord.xy + floor(uTime * 12.0);
      float noise = fract(52.982 * fract(dot(pixel, vec2(0.06711, 0.00584))));
      col += (noise - 0.5) * uGrain * sqrt(min(lum, 1.0));
      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }
  `,
}

export interface LanternBinding {
  light: THREE.PointLight
  base: number
}

// 山腰与瀑口水汽由地形提供；把近地雾留在山脚两侧，给北面中轴留一条视线。
const FOOT_MIST = [
  [-36, 4.4, -84], [32, 5.3, -85], [-57, 6.1, -62], [54, 4.5, -54],
  [-68, 3.2, -15], [67, 6.3, -19], [-62, 6, 24], [64, 4, 18],
  [-49, 4.3, 58], [46, 5.7, 61], [-18, 2.8, 70], [16, 4, 74],
] as const

/** 对齐宗门主殿两重前檐和两翼，按四次曲线随檐角上翘。共一批不透明灯芯，无额外光源。 */
function makeEaveLamps() {
  // 檐心 x、高、前缘 z、半宽、起翘、半侧悬灯数
  const rows = [
    [8, 48.8, -101.1, 17.8, 2.85, 3], [8, 57.9, -103.5, 14.4, 2.65, 3],
    [-32, 39.16, -103.76, 7.7, 1.72, 2], [47.35, 43.32, -95.86, 5.55, 1.66, 2],
  ]
  const shape = new THREE.SphereGeometry(0.33, 7, 4).scale(1, 1.62, 1)
  const lamps = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial({ color: 0xffad57 }),
    rows.reduce((count, row) => count + 2 * row[5], 0))
  lamps.name = 'sanctuary-eave-lamps'
  const matrix = new THREE.Matrix4()
  let index = 0
  for (const [x, y, z, half, lift, count] of rows) {
    for (let i = 0; i < count; i++) {
      const t = (i + 0.8) / count
      for (const side of [-1, 1]) {
        lamps.setMatrixAt(index++, matrix.makeTranslation(x + side * half * t, y + lift * t ** 4 - 0.93, z))
      }
    }
  }
  lamps.instanceMatrix.needsUpdate = true
  return lamps
}

const SKY_FILL = new THREE.Vector3(55, 36, 54)
const RIVER_FILL = new THREE.Vector3(55, 14, 21)
const RIVER_BOUNCE_COLOR = new THREE.Color(0xf7f1e8)

export class WorldEnvironment {
  readonly sun: THREE.DirectionalLight
  readonly hemi: THREE.HemisphereLight
  readonly ambient: THREE.AmbientLight
  readonly fill: THREE.DirectionalLight
  readonly sky = new Sky()
  readonly cloudSea: CloudSea
  readonly mist: ValleyMist
  readonly petals: PetalField
  readonly leaves: LeafField
  readonly fireflies: FireflyField
  readonly birds: BirdFlock
  readonly rain: RainField
  readonly swords = new SwordRiders(3)

  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private composer: EffectComposer
  private bloom: UnrealBloomPass
 private grade: ShaderPass
  private state: EnvState
  private target: EnvState
  private from: EnvState
  private transition = 1
  private transitionSpeed = 0.34
  private lastTime = 0
  private preset: EnvPresetName = 'afternoon'
  private autoCycle = true
  private holdTimer = 0
  private holdSeconds = 68
  private order: EnvPresetName[] = ['afternoon', 'dusk', 'bluehour', 'night']
  private lanterns: LanternBinding[] = []
  private materials: WorldMaterials
  private lowQuality = false
  private sunDir = new THREE.Vector3(0.4, 0.7, -0.5)
  private readonly waterLight = new THREE.Color()
  private tmpColor = new THREE.Color()
  private waterSky = new THREE.Color()
  private waterGlow = new THREE.Color()
  private wind = new THREE.Vector2(0.4, -0.2)
  private readonly petalCenter: THREE.Vector3
  private readonly mistMaterial: THREE.MeshBasicMaterial
  private readonly eaveLamps: ReturnType<typeof makeEaveLamps> | null
  private readonly hiddenBaseLights: THREE.Light[] = []
  private readonly previousFog: THREE.Scene['fog']
  private readonly previousExposure: number
  private readonly priorReflection: THREE.Scene['environment']
  private readonly priorIntensity: number
  private readonly reflection = silkFinish ? jadeSky() : null
  private readonly water: {
    sunDir: THREE.Vector3; sunColor: THREE.Color; skyMid: THREE.Color
    deep: THREE.Color; shallow: THREE.Color; foam: THREE.Color; glow: THREE.Color
    rain: number; lantern: number
  }

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
    materials: WorldMaterials, tex: WorldTextures, canopies: CanopySpec[] = []) {
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.materials = materials
    this.previousFog = scene.fog
    this.previousExposure = renderer.toneMappingExposure
    this.priorReflection = scene.environment
    this.priorIntensity = scene.environmentIntensity
    if (this.reflection) scene.environment = this.reflection
    // 仅暂停引擎常驻的室内基础光，防止第二套方向阴影与固定色温叠到坊市。
    for (const light of scene.children) {
      if (light.visible && (light instanceof THREE.AmbientLight || light instanceof THREE.HemisphereLight || light instanceof THREE.DirectionalLight)) {
        this.hiddenBaseLights.push(light)
        light.visible = false
      }
    }
    // 有树冠时实例已经是世界坐标，不能再叠加相机平移。
    this.petalCenter = canopies.length ? new THREE.Vector3() : camera.position
    this.eaveLamps = scene.getObjectByName('qingyun-sanctuary') ? makeEaveLamps() : null
    if (this.eaveLamps) scene.add(this.eaveLamps)

    this.sun = new THREE.DirectionalLight(0xfff4dc, 3.1)
    this.sun.castShadow = true
    const shadow = this.sun.shadow
    const radius = silkFinish ? 35 : 62
    shadow.mapSize.setScalar(silkFinish ? Math.min(4096, renderer.capabilities.maxTextureSize) : 2048)
    Object.assign(shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: 360 })
    shadow.camera.updateProjectionMatrix()
    shadow.bias = silkFinish ? -0.000026 : -0.00013
    shadow.normalBias = silkFinish ? 0.012 : 0.035
    this.sun.target.position.set(0, 2, -6)
    scene.add(this.sun, this.sun.target)

    this.hemi = new THREE.HemisphereLight(0xcfe6ff, 0x7d8f63, 1.05)
    scene.add(this.hemi)

    this.ambient = new THREE.AmbientLight(0xbcd6ea, 0.5)
    scene.add(this.ambient)

    this.fill = new THREE.DirectionalLight(0xbfd6e8, 0.45)
    scene.add(this.fill)

    scene.add(this.sky.mesh)

    this.cloudSea = new CloudSea(tex.mist, 0xffffff)
    scene.add(this.cloudSea.group)
    this.mist = new ValleyMist(tex.mist, FOOT_MIST.length)
    scene.add(this.mist.group)
    // ValleyMist 的卡片共享同一材质；压扁长轴外的高度，贴住坡脚。
    this.mistMaterial = (this.mist.group.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>).material
    this.mistMaterial.forceSinglePass = true
    this.mist.group.children.forEach(card => card.scale.set(1.1, 0.49, 1))
    this.petals = new PetalField(420, 78, 21, canopies)
    scene.add(this.petals.mesh)
    this.leaves = new LeafField(64, 68, 47)
    scene.add(this.leaves.mesh)
    this.fireflies = new FireflyField(260, 96)
    scene.add(this.fireflies.points)
    // 5 只仙鹤贴着山上宝塔近圈盘旋，其余 7 只保持大圈巡游
    this.birds = new BirdFlock(12, new THREE.Vector3(0, 26, -34), 55, { center: new THREE.Vector3(-21, 0, -76), count: 5 })
    scene.add(this.birds.mesh)
    this.rain = new RainField(2400)
    scene.add(this.rain.mesh)
    scene.add(this.swords.group)

    const size = new THREE.Vector2()
    renderer.getSize(size)
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 })
   this.composer = new EffectComposer(renderer, rt)
   this.composer.addPass(new RenderPass(scene, camera))
   this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.3, 0.56, 0.9)
    this.composer.addPass(this.bloom)
    // Grade 必须在 OutputPass 之前：保留 HDR 灯芯给 Bloom，最后只让 OutputPass 做 ACES/sRGB。
    this.grade = new ShaderPass(GradeShader)
    this.composer.addPass(this.grade)
    this.composer.addPass(new OutputPass())

    this.state = toState(PRESETS.afternoon)
    this.from = toState(PRESETS.afternoon)
    this.target = toState(PRESETS.afternoon)
    const s = this.state
    this.water = {
      sunDir: this.sunDir, sunColor: this.waterLight, skyMid: this.waterSky, deep: s.waterDeep, shallow: s.waterShallow,
      foam: s.cloudColor, glow: this.waterGlow, rain: s.rain, lantern: s.lantern,
    }
    scene.fog = new THREE.Fog(s.fogColor, s.fogNear, s.fogFar)
    this.update(0, 0)
  }

  attachLanterns(bindings: LanternBinding[]) {
    this.lanterns = bindings
    // 让店灯、摊灯从檐下朝街心照，避免光心紧贴匾额、灯盖。
    for (const { light } of bindings) {
      if (light.distance > 20) continue // 远处塔灯
      const p = light.position
      const side = Math.sign(p.x)
      if (light.distance <= 5 || light.distance === 15) {
        p.x -= side * (light.distance <= 5 ? 0.85 : 1.05)
        p.y -= 0.3
      } else if (Math.abs(Math.abs(p.x) - RIVER_HALF) < 0.05) {
        p.x += side * 0.72
        p.y -= 0.35
      }
      light.distance = Math.min(7.5, light.distance)
    }
  }

  /** 当前雾色（山谷远景要靠它做大气透视） */
  get fogColor() {
    return this.state.fogColor
  }

  /** 水体、瀑布等需要跟着昼夜变的着色参数（返回稳定引用，避免每帧分配） */
  get waterState() {
    return this.water
  }

  setQuality(low: boolean) {
    this.lowQuality = low
    this.sun.castShadow = !low
    // 降档时连同多重采样一起释放；回桌面后恢复同一条后处理链。
    for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      const samples = low ? 0 : 4
      if (target.samples !== samples) {
        target.dispose()
        target.samples = samples
      }
    }
    this.composer.setPixelRatio(low ? 1 : Math.min(this.renderer.getPixelRatio(), 1.5))
    this.leaves.setLowQuality(low)
   this.bloom.enabled = !low
    this.rain.mesh.visible = !low && this.state.rain > 0.01
    this.swords.group.visible = !low && this.state.starAmount > 0.02
    this.mist.group.children.forEach((card, i) => { card.visible = !low || i < 6 })
  }

  get presetName() {
    return this.preset
  }

  get isLowQuality() {
    return this.lowQuality
  }

  get autoEnabled() {
    return this.autoCycle
  }

  setAuto(enabled: boolean) {
    this.autoCycle = enabled
    this.holdTimer = 0
  }

  /** 手动切氛围：从「当前正在显示的插值状态」平滑过渡到目标预设 */
  setPreset(name: EnvPresetName, instant = false) {
    if (name === this.preset && !instant) return
    this.holdTimer = 0
    this.preset = name
    copyState(this.from, this.state)
    copyState(this.target, toState(PRESETS[name]))
    this.transition = instant ? 1 : 0
    if (instant) {
      copyState(this.state, this.target)
      this.update(0, this.lastTime)
    }
  }

  nextPreset() {
    const idx = this.order.indexOf(this.preset)
    const next = this.order[(idx + 1) % this.order.length]
    this.setPreset(next)
    return next
  }

  resize(width: number, height: number) {
    this.composer.setSize(Math.max(1, width), Math.max(1, height))
  }

  update(dt: number, time: number) {
    this.lastTime = time
    if (this.autoCycle) {
      this.holdTimer += dt
      if (this.holdTimer > this.holdSeconds && this.transition >= 1) {
        this.holdTimer = 0
        const idx = this.order.indexOf(this.preset)
        this.setPreset(this.order[(idx + 1) % this.order.length])
      }
    }
    if (this.transition < 1) {
      this.transition = Math.min(1, this.transition + dt * this.transitionSpeed)
      const t = this.transition * this.transition * (3 - 2 * this.transition)
      lerpState(this.from, this.target, t, this.state)
    }

    const s = this.state
    const elev = THREE.MathUtils.degToRad(s.sunElev)
    const azim = THREE.MathUtils.degToRad(s.sunAzim)
    this.sunDir.set(Math.cos(elev) * Math.sin(azim), Math.sin(elev), Math.cos(elev) * Math.cos(azim)).normalize()

    this.sun.color.copy(s.sunColor)
    this.sun.intensity = s.sunIntensity * (this.lowQuality ? 0.86 : 1)
   this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 160)
    if (this.sun.castShadow) {
      const span = 70, texel = span / this.sun.shadow.mapSize.x
      const snap = (v: number) => Math.round(v / texel) * texel
      this.sun.target.position.set(snap(THREE.MathUtils.clamp(this.camera.position.x, -34, 34)), 2.2, snap(THREE.MathUtils.clamp(this.camera.position.z - 5, -41, 39)))
      this.sun.target.updateMatrixWorld()
      this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 160)
    }
    this.hemi.color.copy(s.hemiSky)
    this.hemi.groundColor.copy(s.hemiGround)
    this.hemi.intensity = s.hemiIntensity
    this.ambient.color.copy(s.ambientColor)
    this.ambient.intensity = s.ambientIntensity
    // 午后让原有无阴影补光模拟河面反照：低仰角托起背光立面，不冲淡路面投影。
    this.fill.position.lerpVectors(SKY_FILL, RIVER_FILL, s.riverBounce)
    this.fill.color.copy(s.hemiSky).lerp(s.ambientColor, 0.2).lerp(RIVER_BOUNCE_COLOR, s.riverBounce)
    this.fill.intensity = lerp(0.12 + 0.1 * s.sunIntensity, 0.68, s.riverBounce)

    const fog = this.scene.fog as THREE.Fog
    fog.color.copy(s.fogColor)
    fog.near = s.fogNear
    fog.far = s.fogFar
    this.renderer.toneMappingExposure = s.exposure
    // 倒影代理只接收色值：雨天收掉锐利日斑，夜色从低空反光取色。勿混入逐帧烛火抖动，以免打断倒影缓存。
    this.waterSky.copy(s.skyMid).lerp(s.skyHorizon, 0.16 + 0.15 * s.starAmount)
    this.waterLight.copy(s.sunColor).multiplyScalar(0.16 + 0.84 * Math.abs(s.disc))
    this.waterGlow.setRGB(1, 0.55, 0.22).multiplyScalar(s.lantern)
    this.water.rain = s.rain
    this.water.lantern = s.lantern

    this.sky.update({
      sunDir: this.sunDir,
      disc: s.disc,
      top: s.skyTop,
      mid: s.skyMid,
      horizon: s.skyHorizon,
      sun: s.sunColor,
      cloud: s.cloudColor,
      cloudShade: s.cloudShade,
      cloudAmount: s.cloudAmount,
      starAmount: s.starAmount,
      haze: s.haze,
      time,
    })

    this.cloudSea.update(time, this.tmpColor.copy(s.fogColor).lerp(s.cloudColor, 0.35), 0.09 + s.haze * 0.16)
    this.mistMaterial.color.copy(s.fogColor).lerp(s.cloudColor, 0.24)
    this.mistMaterial.opacity = 0.11 + 0.18 * s.haze + 0.08 * s.rain
    // 由绝对时间定位，同一阵风在不同帧率下保持相同的漂移幅度。
    for (let i = 0; i < FOOT_MIST.length; i++) {
      const card = this.mist.group.children[i]
      if (!card.visible) continue
      const [x, y, z] = FOOT_MIST[i]
      card.position.set(x + 3.2 * Math.sin(time * 0.05 + i * 2.6), y + 0.34 * Math.sin(time * 0.15 + i), z)
      card.quaternion.copy(this.camera.quaternion)
    }
    this.wind.set(0.4 + Math.sin(time * 0.07) * 0.3, -0.2 + Math.cos(time * 0.05) * 0.2)
    this.petals.setDensity(s.petal * (this.lowQuality ? 0.5 : 1))
    this.petals.update(time, this.petalCenter, s.petal, this.wind)
    this.leaves.update(time, this.camera.position, 0.75 - 0.43 * s.starAmount - 0.38 * s.rain, this.wind)
    this.fireflies.update(time, this.camera.position, s.firefly, this.renderer.getPixelRatio())
    this.birds.update(time)
    this.rain.update(time, this.camera.position, this.lowQuality ? 0 : s.rain)
    this.swords.update(dt, time, s.starAmount > 0.02 && !this.lowQuality)

    // 画质档内的点光数量恒定，切天色只调强度，避免材质因灯数变化重新编译。
    for (let i = 0; i < this.lanterns.length; i++) {
      const binding = this.lanterns[i]
      binding.light.visible = !this.lowQuality || i % 2 === 0
      if (!binding.light.visible) continue
      const fx = binding.light.position.x
      const fz = binding.light.position.z
      const flicker = 1 + Math.sin(time * 3.7 + fx) * 0.035 + Math.sin(time * 7.1 + fz) * 0.018
      const gain = binding.light.distance > 20 ? 0.9 : 0.43
      binding.light.intensity = binding.base * s.lantern * flicker * gain
    }
    // 灯笼纸 / 窗纸：标准材质自发光随灯火推高；color 同时喂给倒影代理的暖色染色
    const glowT = clamp((s.lantern - 0.11) / 1.34, 0, 1)
    this.eaveLamps?.material.color.setRGB(1, 0.44, 0.105).multiplyScalar(0.64 + glowT * 5.2)
    const paper = this.materials.lanternPaper as THREE.MeshStandardMaterial
    paper.emissiveIntensity = 0.29 + glowT * 2.45
    paper.color.setRGB(lerp(0.9, 1.14, glowT), 0.85, lerp(0.8, 0.6, glowT))
    const win = this.materials.window as THREE.MeshStandardMaterial
    // 大面积窗纸压在 bloom 阈值之下；灯笼保留少量高亮中心。
    win.emissiveIntensity = 0.1 + glowT * 0.68
    win.color.setRGB(0.78, lerp(0.75, 0.65, glowT), lerp(0.7, 0.48, glowT))
    const paving = this.materials.paving as THREE.MeshToonMaterial | THREE.MeshStandardMaterial
    paving.lightMapIntensity = 0.045 + glowT * 1.55
    if (this.reflection && paving instanceof THREE.MeshStandardMaterial) {
      this.scene.environmentIntensity = 0.63 - 0.47 * glowT
      paving.roughness = 0.86 - 0.49 * s.rain
      paving.color.setScalar(1 - 0.22 * s.rain)
      const roof = this.materials.roof as THREE.MeshStandardMaterial
      roof.roughness = 0.63 - 0.33 * s.rain
    }

    this.grade.uniforms.uSat.value = s.gradeSat
    this.grade.uniforms.uContrast.value = s.gradeContrast
    ;(this.grade.uniforms.uGain.value as THREE.Color).copy(s.gradeGain)
    this.grade.uniforms.uTime.value = time
    this.bloom.strength = s.bloom
    this.bloom.threshold = lerp(1.22, 0.94, glowT)
  }

  render() {
    this.composer.render()
  }

  dispose() {
    this.sky.dispose()
    this.scene.fog = this.previousFog
    this.scene.environment = this.priorReflection
    this.scene.environmentIntensity = this.priorIntensity
    this.reflection?.dispose()
    this.renderer.toneMappingExposure = this.previousExposure
    for (const light of this.hiddenBaseLights) light.visible = true
   for (const pass of this.composer.passes) pass.dispose()
    this.sun.shadow.dispose()
    if (this.eaveLamps) {
      this.scene.remove(this.eaveLamps)
      this.eaveLamps.geometry.dispose()
      this.eaveLamps.material.dispose()
      this.eaveLamps.dispose()
    }
    this.composer.dispose()
    this.scene.remove(this.sky.mesh, this.sun, this.sun.target, this.hemi, this.ambient, this.fill)
    this.scene.remove(this.cloudSea.group, this.mist.group, this.petals.mesh, this.leaves.mesh, this.fireflies.points, this.birds.mesh, this.rain.mesh, this.swords.group)
    this.petals.mesh.geometry.dispose()
    this.leaves.dispose()
    this.fireflies.points.geometry.dispose()
    this.birds.mesh.geometry.dispose()
    this.rain.mesh.geometry.dispose()
    for (const m of [this.petals.mesh, this.fireflies.points, this.birds.mesh, this.rain.mesh]) {
      const list = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of list) mat?.dispose?.()
    }
    this.swords.group.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry?.dispose?.()
      const list = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
      for (const mat of list) mat?.dispose?.()
    })
    this.cloudSea.group.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.geometry.dispose()
        ;(m.material as THREE.MeshBasicMaterial).dispose()
      }
    })
    this.mistMaterial.dispose()
    this.mist.group.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) m.geometry.dispose()
    })
  }
}

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { appearanceOf } from '../data/appearance'
import type { EvidenceRecipe } from '../data/evidence'
import { dressActor } from './actor-rig'
import { createArtifact, disposeEvidenceObject, type ArtifactModel } from './evidence-artifacts'

export type ForgePhase = 'idle' | 'forming' | 'failed' | 'complete'
export interface ForgeStage {
  draw(recipe: EvidenceRecipe, phase: ForgePhase, progress: number, time: number, rotation: number): void
  dispose(): void
}

const tau = Math.PI * 2
const { sin, cos, min, max, tan } = Math
const lerp = THREE.MathUtils.lerp
const clamp = (x: number, lo = 0, hi = 1) => min(hi, max(lo, x))
const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b)
const pulse = (x: number, a: number, b: number) => sin(Math.PI * clamp((x - a) / (b - a))) ** 2
const glowColor: Record<EvidenceRecipe['cue'], number> = { tide: 0x75d3ef, ember: 0xffaa52, mist: 0x91ddb7 }
const TABLE = .67, FACE = .914, AX = .11, AZ = .33

function place<T extends THREE.Object3D>(parent: THREE.Object3D, object: T, x = 0, y = 0, z = 0) {
  object.position.set(x, y, z); parent.add(object); return object
}
function make<M extends THREE.Material>(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: M, x = 0, y = 0, z = 0) {
  return place(parent, new THREE.Mesh(geometry, material), x, y, z)
}
function box(parent: THREE.Object3D, material: THREE.Material, size: number[], x: number, y: number, z: number, round = 0) {
  return make(parent, round ? new RoundedBoxGeometry(size[0], size[1], size[2], 1, round) : new THREE.BoxGeometry(size[0], size[1], size[2]), material, x, y, z)
}
function lathe(parent: THREE.Object3D, material: THREE.Material, profile: number[][], x = 0, y = 0, z = 0) {
  return make(parent, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 32), material, x, y, z)
}
const metal = (color: number, metalness = .52, roughness = .36) => new THREE.MeshStandardMaterial({ color, metalness, roughness })

function canvasMap(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('2D canvas is unavailable')
  paint(ctx)
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; return map
}

function paintGrain(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#a78762'; ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 260; i++) {
    ctx.strokeStyle = i % 3 ? `rgba(58,33,19,${.07 + (i % 5) * .021})` : 'rgba(250,225,174,.10)'
    ctx.lineWidth = .5 + (i % 4) * .28; ctx.beginPath()
    for (let u = 0; u <= 256; u += 8) ctx.lineTo(u, i + 2 * sin(u * .025 + i) + 6 * sin(u * .017 + i * .4))
    ctx.stroke()
  }
}

function paintMountain(ctx: CanvasRenderingContext2D) {
  const sky = ctx.createLinearGradient(0, 0, 0, 256)
  sky.addColorStop(0, '#294459'); sky.addColorStop(.56, '#86aaa8'); sky.addColorStop(1, '#7d9188')
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 256, 256)
  ctx.fillStyle = '#f1e4be'; ctx.shadowColor = '#ffe3a2'; ctx.shadowBlur = 19
  ctx.beginPath(); ctx.arc(78, 82, 24, 0, tau); ctx.fill(); ctx.shadowBlur = 0
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = ['#688d93', '#416a78', '#264b5c', '#172f41'][i]
    ctx.beginPath(); ctx.moveTo(0, 256)
    for (let x = 0; x <= 256; x += 2) ctx.lineTo(x, 156 + i * 26 + 24 * sin(x * .044 + i * 2) + 9 * sin(x * .1 + i))
    ctx.lineTo(256, 256); ctx.fill()
  }
  ctx.fillStyle = 'rgba(232,242,235,.13)'; ctx.fillRect(0, 182, 256, 12)
}

function roundWindow(scene: THREE.Scene, wood: THREE.Material, brass: THREE.Material) {
  const win = place(scene, new THREE.Group(), -1.02, 1.49, -1.36)
  const map = canvasMap(512, 512, ctx => { ctx.scale(2, 2); paintMountain(ctx) })
  make(win, new THREE.CircleGeometry(.687, 64), new THREE.MeshBasicMaterial({ map }))
  make(win, new THREE.TorusGeometry(.7, .043, 10, 72), wood)
  make(win, new THREE.TorusGeometry(.645, .007, 6, 72), brass, 0, 0, .022)
  for (const side of [-1, 1]) {
    for (const d of [.39, .455, .55]) {
      const chord = 2 * Math.sqrt(.678 ** 2 - d ** 2)
      box(win, wood, [.022, chord, .034], side * d, 0, .028)
      box(win, wood, [chord, .022, .034], 0, side * d, .03)
    }
    box(win, wood, [.16, .16, .03], side * .42, .28, .023).rotation.z = Math.PI / 4
    box(win, wood, [.16, .16, .03], side * .42, -.28, .023).rotation.z = Math.PI / 4
  }
  make(win, new THREE.TorusGeometry(.125, .012, 8, 32), brass, 0, 0, .028)
  make(win, new THREE.TorusGeometry(.092, .006, 6, 24), brass, 0, 0, .032)
}

// 炉火烟与台面光晕用同一张柔边贴图，避免点精灵出现硬方块边。
function softMap() {
  return canvasMap(96, 96, ctx => {
    const g = ctx.createRadialGradient(48, 48, 1, 48, 48, 47)
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.32, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g; ctx.fillRect(0, 0, 96, 96)
  })
}

function forgeRoom(scene: THREE.Scene, fade: THREE.Texture) {
  const grain = canvasMap(256, 256, paintGrain); grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(1.4, 1)
  const walnut = new THREE.MeshStandardMaterial({ color: 0x6d482f, map: grain, roughness: .7 })
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x3c2921, map: grain, roughness: .8 })
  const plaster = new THREE.MeshStandardMaterial({ color: 0x374145, roughness: .97 })
  const brass = metal(0xb58b56, .66, .33), iron = metal(0x53606a, .66, .38), darkIron = metal(0x252c30, .72, .45)
  box(scene, plaster, [12, 6, .1], 0, 2.3, -1.72)
  box(scene, darkWood, [4, 2.2, .1], 0, 1.28, -1.52)
  for (let i = 0; i < 9; i++) box(scene, walnut, [.035, 1.09, .04], -1.85 + i * .46, .99, -1.455)
  box(scene, darkWood, [4.1, .12, .14], 0, 1.555, -1.44)
  for (const x of [-1.91, 1.91]) box(scene, darkWood, [.13, 4.2, .18], x, 2.12, -1.42)
  box(scene, walnut, [4.12, .14, .14], 0, 1.75, -1.47)
  box(scene, darkWood, [6, .18, .34], 0, 2.47, -1.28)
  for (const x of [-1.71, .45, 1.16]) box(scene, darkWood, [.21, .23, .71], x, 2.34, -1.27)
  roundWindow(scene, darkWood, brass)

  // 右后方博古架：器皿以旋转体而非方块叠放。
  for (const y of [1.1, 1.54]) {
    box(scene, darkWood, [.93, .045, .25], 1.36, y, -1.32)
    box(scene, walnut, [.035, .34, .21], 1.01, y + .17, -1.38)
    box(scene, walnut, [.035, .34, .21], 1.70, y + .17, -1.38)
  }
  const glaze = new THREE.MeshStandardMaterial({ color: 0x597a75, roughness: .24, metalness: .12 })
  const clay = new THREE.MeshStandardMaterial({ color: 0x8e6552, roughness: .76 })
  lathe(scene, glaze, [[.055, 0], [.075, .035], [.092, .1], [.064, .145], [.031, .155], [.045, .19], [.038, .213], [0, .203]], 1.21, 1.567, -1.22)
  lathe(scene, clay, [[.048, 0], [.075, .05], [.077, .115], [.052, .14], [.052, .15], [.066, .159], [.06, .173], [0, .172]], 1.44, 1.566, -1.22)
  lathe(scene, glaze, [[.03, 0], [.046, .025], [.052, .07], [.04, .11], [.02, .125], [0, .12]], 1.61, 1.566, -1.22)
  lathe(scene, clay, [[.06, 0], [.09, .04], [.1, .09], [.07, .13], [.031, .14], [0, .13]], 1.1, 1.13, -1.22)
  lathe(scene, glaze, [[.05, 0], [.065, .03], [.06, .065], [.035, .09], [0, .087]], 1.56, 1.131, -1.22)
  for (let i = 0; i < 4; i++) {
    const book = place(scene, new THREE.Group(), 1.32 + i * .055, 1.132 + i * .025, -1.22); book.rotation.z = Math.PI / 2
    lathe(book, new THREE.MeshStandardMaterial({ color: i % 2 ? 0x696853 : 0x8a6e50, roughness: .95 }), [[.024, 0], [.024, .23]])
  }

  // 台面和厚重的案足，后缘留一条铜线作反光。
  box(scene, walnut, [4.1, .17, 1.15], 0, TABLE - .085, .36, .018).receiveShadow = true
  box(scene, darkWood, [4.14, .06, .08], 0, TABLE - .075, .93, .014)
  box(scene, darkWood, [.42, .62, .61], -1.65, .3, .4, .02)
  box(scene, darkWood, [.42, .62, .61], 1.65, .3, .4, .02)
  box(scene, brass, [3.84, .004, .005], 0, TABLE + .001, .835)
  const floor = new THREE.MeshStandardMaterial({ color: 0x20292c, roughness: .96 });
  box(scene, floor, [8, .1, 6], 0, -.05, -.3)

  const anvil = place(scene, new THREE.Group(), AX, TABLE, AZ)
  box(anvil, darkIron, [.55, .04, .31], 0, .02, 0, .014)
  const waist = lathe(anvil, iron, [[.21, .045], [.205, .057], [.17, .074], [.137, .112], [.134, .137], [.158, .159], [.225, .189]]); waist.scale.z = .62
  box(anvil, darkIron, [.6, .077, .284], 0, .19, 0, .013)
  box(anvil, metal(0x94a5ab, .72, .27), [.61, .028, .288], 0, .229, 0, .008)
  const horn = make(anvil, new THREE.ConeGeometry(.09, .21, 20), iron, .402, .185, 0); horn.rotation.z = -Math.PI / 2
  for (const x of [-.222, 0, .222]) box(anvil, brass, [.027, .027, .006], x, .19, .142, .002).rotation.z = Math.PI / 4
  for (let i = 0; i < 7; i++) box(anvil, darkIron, [.018, .001, .027 + (i % 3) * .011], -.22 + i * .067, .245, .04 + (i % 4) * .029)
  anvil.traverse(node => { if (node instanceof THREE.Mesh) { node.castShadow = true; node.receiveShadow = true } })

  // 风箱与侧炉。铜箍、耳环、炉膛与炉灰逐层建出。
  const bellows = place(scene, new THREE.Group(), 1.38, TABLE + .01, .26)
  box(bellows, darkWood, [.48, .06, .32], 0, .028, 0, .025)
  const bag = make(bellows, new THREE.SphereGeometry(.22, 20, 12), new THREE.MeshStandardMaterial({ color: 0x534234, roughness: .87 }), 0, .12, 0)
  bag.scale.set(1.06, .48, .67)
  for (const x of [-.18, .18]) box(bellows, brass, [.03, .2, .32], x, .12, 0, .008)
  const handle = make(bellows, new THREE.CylinderGeometry(.018, .018, .4, 8), darkWood, .28, .27, 0); handle.rotation.z = -.72
  make(bellows, new THREE.SphereGeometry(.045, 12, 8), darkWood, .425, .375, 0)
  const pipe = make(bellows, new THREE.CylinderGeometry(.028, .04, .36, 12), iron, -.25, .204, -.08); pipe.rotation.z = 1.47

  const stove = place(scene, new THREE.Group(), .74, TABLE, .235)
  lathe(stove, new THREE.MeshStandardMaterial({ color: 0x45443d, roughness: .86 }), [[.114, .005], [.13, .034], [.105, .062], [.155, .084], [.185, .14], [.194, .205], [.176, .262], [.144, .286], [.157, .306], [.19, .325], [.185, .347], [.162, .347], [.15, .28]])
  for (const [r, y] of [[.131, .031], [.19, .191], [.18, .258], [.18, .335]]) {
    const hoop = make(stove, new THREE.TorusGeometry(r, .008, 7, 36), brass, 0, y); hoop.rotation.x = Math.PI / 2
  }
  for (const side of [-1, 1]) make(stove, new THREE.TorusGeometry(.064, .012, 7, 20), brass, side * .19, .24).scale.x = .8
  make(stove, new THREE.CircleGeometry(.143, 32), new THREE.MeshBasicMaterial({ color: 0xd44a21, toneMapped: false }), 0, .322).rotation.x = -Math.PI / 2
  const tongues: THREE.Mesh[] = [], ember = new THREE.MeshBasicMaterial({ color: 0xff9a45, toneMapped: false }), cream = new THREE.MeshBasicMaterial({ color: 0xffdc80, toneMapped: false })
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = i < 4 ? .043 : .085
    const f = lathe(stove, i % 2 ? ember : cream, [[0, 0], [.023, .012], [.027, .043], [.013, .087], [0, i % 3 ? .13 : .17]], cos(a) * r, .329, sin(a) * r)
    f.scale.z = .89; f.rotation.y = -a; tongues.push(f)
  }
  const fireMap = canvasMap(64, 64, ctx => {
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 32); g.addColorStop(0, 'rgba(255,151,70,.5)'); g.addColorStop(.45, 'rgba(255,111,42,.13)'); g.addColorStop(1, 'rgba(255,86,16,0)')
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64)
  })
  const aura = make(stove, new THREE.PlaneGeometry(.84, .65), new THREE.MeshBasicMaterial({ map: fireMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 0, .42, .115)
  const glowLight = place(scene, new THREE.PointLight(0xff8a43, .5, 2.1, 2), .74, TABLE + .43, .355)

  for (const [x, z, h] of [[-1.15, .24, .235], [-1.045, .19, .15]]) {
    const candle = place(scene, new THREE.Group(), x, TABLE, z)
    lathe(candle, brass, [[.052, 0], [.052, .017], [.018, .029], [.015, .056 + h * .32], [.04, h * .66], [.037, h * .72], [.018, h * .76], [0, h * .76]])
    make(candle, new THREE.CylinderGeometry(.025, .029, h, 16), new THREE.MeshStandardMaterial({ color: 0xc8b892, roughness: .88 }), 0, h * 1.24)
    lathe(candle, cream, [[0, 0], [.011, .008], [.013, .024], [.005, .047], [0, .07]], 0, h * 1.73)
    make(candle, new THREE.PlaneGeometry(.3, .3), aura.material, 0, h * 1.73 + .02, .025)
  }
  const candleGlow = place(scene, new THREE.PointLight(0xffc47d, 1.2, 2.8, 1.8), -1.11, 1.08, .32)

  // 淬火盆的涟漪只在盆沿内扩散。
  const bowl = place(scene, new THREE.Group(), .81, TABLE, .59)
  lathe(bowl, darkIron, [[.052, 0], [.07, .013], [.067, .045], [.043, .064], [.031, .075], [.084, .107], [.126, .153], [.14, .181], [.129, .184], [.119, .159], [.067, .119], [0, .117]])
  const water = make(bowl, new THREE.CircleGeometry(.122, 32), new THREE.MeshStandardMaterial({ color: 0x213d4a, roughness: .11, metalness: .24, transparent: true, opacity: .85 }), 0, .179)
  water.rotation.x = -Math.PI / 2
  const ripples = Array.from({ length: 3 }, () => {
    const m = new THREE.MeshBasicMaterial({ color: 0x9ec7ce, transparent: true, depthWrite: false })
    const r = make(bowl, new THREE.TorusGeometry(.113, .002, 4, 32), m, 0, .181)
    r.rotation.x = Math.PI / 2
    return r
  })
  const waterSteam = smoke(scene, fade, .81, TABLE + .2, .59)

  const lamp = place(scene, new THREE.Group(), .9, 1.76, -.64)
  make(lamp, new THREE.CylinderGeometry(.0012, .0012, .45, 6), brass, 0, .28, 0)
  lathe(lamp, new THREE.MeshStandardMaterial({ color: 0xb57549, emissive: 0xf48236, emissiveIntensity: .64, roughness: .64 }), [[.036, .04], [.07, .065], [.094, .12], [.088, .18], [.061, .225], [.041, .235]], 0, 0, 0)
  for (const y of [.04, .235]) { const rim = make(lamp, new THREE.TorusGeometry(.043, .0055, 6, 24), brass, 0, y, 0); rim.rotation.x = Math.PI / 2 }
  make(lamp, new THREE.CylinderGeometry(.004, .01, .14, 8), new THREE.MeshStandardMaterial({ color: 0x8f4832, roughness: .85 }), 0, -.045, 0)
  place(lamp, new THREE.PointLight(0xffaf67, .43, 2.6, 1.8), 0, .13, .09)
  const windChime = place(scene, new THREE.Group(), 1.62, 1.21, -1.02)
  for (let i = 0; i < 3; i++) { 
    const x = (i - 1) * .047; make(windChime, new THREE.CylinderGeometry(.001, .001, .16 + i * .07, 5), brass, x, -.06 - i * .035, 0)
    make(windChime, new THREE.CylinderGeometry(.01, .018, .09 + i * .022, 8), brass, x, -.18 - i * .058, 0)
  }
  const incense = place(scene, new THREE.Group(), -.76, TABLE, .21)
  lathe(incense, new THREE.MeshStandardMaterial({ color: 0x697169, roughness: .68, metalness: .2 }), [[.035, 0], [.055, .014], [.049, .032], [.06, .061], [.067, .068], [.052, .074], [.043, .058], [0, .055]])
  const stick = new THREE.MeshStandardMaterial({ color: 0x534138, roughness: .85 });
  for (let i = 0; i < 3; i++) make(incense, new THREE.CylinderGeometry(.0016, .002, .16, 5), stick, (i - 1) * .012, .13, 0).rotation.z = (i - 1) * .08
  const incenseSmoke = smoke(scene, fade, -.76, TABLE + .215, .21)
  const furnaceSmoke = smoke(scene, fade, .74, TABLE + .48, .235)

  function fire(t: number, heat: number, quench: number) {
    const flick = .055 * sin(t * 5.2) + .029 * sin(t * 10.7)
    glowLight.intensity = .28 + heat * .66 + flick
    aura.material.opacity = .66 + heat * .22; candleGlow.intensity = .22 + flick * .36
    tongues.forEach((f, i) => { f.scale.y = (.56 + .12 * sin(t * 4.8 + i * 2.1) + heat * .55) * (1 + .2 * cos(i)); f.rotation.z = .13 * sin(i + t * 2.3) })
    furnaceSmoke(t, .08 + heat * .06)
    waterSteam(t * .6, .025 + quench * .13)
    incenseSmoke(t * .33 + .2, .05)
    ripples.forEach((r, i) => {
      const u = (t * .16 + i / 3 + quench) % 1
      r.scale.setScalar(.15 + u * .84)
      r.material.opacity = (1 - u) * (.3 + quench * .6)
    })
  }
  return { fire }
}

function smoke(parent: THREE.Object3D, fade: THREE.Texture, x: number, y: number, z: number) {
  const count = 18, positions = new Float32Array(count * 3)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const material = new THREE.PointsMaterial({ color: 0xc2baa5, size: .28, map: fade, transparent: true, depthWrite: false })
  const points = place(parent, new THREE.Points(geometry, material), x, y, z)
  return (time: number, opacity: number) => {
    points.visible = opacity > 0
    if (!points.visible) return
    material.opacity = opacity
    for (let i = 0; i < count; i++) {
      const u = (time * .16 + i / count) % 1, a = i * 2.399 + u * 3
      positions[i * 3] = cos(a) * (.017 + u * .1) + sin(u * 5 + time * .6) * .052
      positions[i * 3 + 1] = u * .57
      positions[i * 3 + 2] = sin(a) * u * .08
    }
    geometry.attributes.position.needsUpdate = true
  }
}

function makeOffering(recipe: EvidenceRecipe) {
  const g = new THREE.Group()
  if (recipe.cue === 'tide') {
    const bark = new THREE.MeshStandardMaterial({ color: 0x5e4832, roughness: .94 })
    const wood = make(g, new THREE.CylinderGeometry(.044, .056, .27, 9), bark, -.11, .062, 0); wood.rotation.z = Math.PI / 2 - .16
    for (const [x, r] of [[-.215, .052], [.0, .042]]) {
      const seal = make(g, new THREE.TorusGeometry(r, .0045, 6, 23), metal(0xaa8a5e), x, .038 + (x < 0 ? .032 : 0), .0); seal.rotation.y = Math.PI / 2
    }
    const blue = metal(0x83a8b6, .74, .3), dark = metal(0x466d81, .63, .37)
    for (let i = 0; i < 3; i++) box(g, i === 1 ? dark : blue, [.12 - i * .014, .032, .086], .14 + i * .012, .025 + i * .032, .024 - i * .024, .013).rotation.y = -.15 + i * .24
  } else if (recipe.cue === 'ember') {
    const copper = metal(0xc17d4e, .74, .3), warm = new THREE.MeshStandardMaterial({ color: 0xee9947, emissive: 0xe05e28, emissiveIntensity: .64, roughness: .56 })
    const coil = make(g, new THREE.TorusGeometry(.065, .024, 12, 30, tau * .86), copper, -.11, .042, 0); coil.rotation.x = Math.PI / 2; coil.rotation.z = .66
    for (const x of [-.167, -.058]) box(g, copper, [.046, .016, .069], x, .032, .017, .008).rotation.y = x * 6
    for (let i = 0; i < 6; i++) {
      const tinder = make(g, new THREE.IcosahedronGeometry(.026 + (i % 2) * .006, 1), warm, .1 + (i % 3) * .033, .029 + (i >> 1) * .024, .022 * sin(i * 2.1))
      tinder.scale.set(1, .7, 1.25); tinder.rotation.y = i * 1.31
    }
    lathe(g, copper, [[.089, 0], [.083, .022], [.046, .029], [0, .029]], .111, -.003, -.045)
  } else {
    const shell = new THREE.MeshStandardMaterial({ color: 0x907151, roughness: .86 }), jade = new THREE.MeshStandardMaterial({ color: 0x6bb49b, roughness: .25, metalness: .12, emissive: 0x2e7d6e, emissiveIntensity: .14 })
    for (let i = 0; i < 4; i++) {
      const seed = make(g, new THREE.ConeGeometry(.042, .11, 7), shell, -.12, .04 + i * .022, .027 * (i - 1.4))
      seed.rotation.z = Math.PI / 2 + .18; seed.rotation.x = i * 1.36; seed.scale.set(1, 1, .62)
    }
    const rough = metal(0x557f6e, .17, .48)
    for (let i = 0; i < 3; i++) {
      const stone = make(g, new THREE.OctahedronGeometry(.051, 0), i === 1 ? jade : rough, .105 + (i - 1) * .056, .054 + (i % 2) * .02, .016 - i * .03)
      stone.scale.set(.91, 1.2, .53); stone.rotation.y = i * .7; stone.rotation.z = (i - 1) * .2
    }
  }
  return g
}

function forgeEffects(scene: THREE.Scene, fade: THREE.Texture) {
  const g = place(scene, new THREE.Group(), AX, FACE + .002, AZ)
  const sigil = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uStrength: { value: 0 }, uColor: { value: new THREE.Color(glowColor.tide) } },
    vertexShader: ['varying vec2 vUv;', 'void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }'].join('\n'),
    fragmentShader: [
      'varying vec2 vUv; uniform float uTime,uStrength; uniform vec3 uColor;',
      'void main(){',
      ' vec2 p=(vUv-.5)*2.; float r=length(p); float a=atan(p.y,p.x);',
      ' float ring=exp(-pow(abs(r-.45)/.04,2.))*0.65;',
      ' float wave=0.5+0.5*sin(r*69.-uTime*3.8);',
      ' float rim=(1.-smoothstep(.86,.89,r))*smoothstep(.2,.22,r);',
      ' float petals=pow(max(0.,cos(a*8.+uTime*.28)),18.)*.33;',
      ' float cross=pow(max(0.,cos(a*2.-uTime*.19)),100.)*.32;',
      ' float dots=pow(max(0.,cos(a*32.)),9.)*sin(r*37.-uTime*2.)*.2;',
      ' float dash=smoothstep(-.5,.26,sin(a*12.+uTime*.22))*(1.-smoothstep(.86,.88,r))*smoothstep(.68,.70,r);',
      ' vec3 color=mix(uColor,vec3(1.,.82,.5),wave*.38);',
      ' gl_FragColor=vec4(color,(ring+petals+cross+dots+dash*.12)*rim*uStrength);',
      '}'
    ].join('\n'),
  })
  const seal = make(g, new THREE.PlaneGeometry(.93, .93), sigil, 0, .002); seal.rotation.x = -Math.PI / 2
  const motes = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: fade, size: .041, transparent: true, opacity: .82, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  const count = 32, positions = new Float32Array(count * 3); motes.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3)); g.add(motes)
  const trails = Array.from({ length: 2 }, () => {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(49 * 3), 3))
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); g.add(line); return line
  })
  const ash = smoke(g, fade, 0, .035, 0)
  // 失败灰烬是低处静止的实体，避免只是给整个舞台罩灰。
  const ashMesh = new THREE.MeshStandardMaterial({ color: 0x55514a, roughness: 1, metalness: 0 })
  const ashPile = place(g, new THREE.Group(), -.045, .018, .04)
  for (let i = 0; i < 9; i++) { const c = make(ashPile, new THREE.DodecahedronGeometry(.020 + (i % 3) * .011, 0), ashMesh, sin(i * 2.4) * .09, .014 + (i % 3) * .013, cos(i * 1.8) * .065); c.scale.y = .5; c.rotation.y = i }

  return (time: number, phase: ForgePhase, p: number, reduced: boolean, cue: EvidenceRecipe['cue']): void => {
    sigil.uniforms.uColor.value.setHex(glowColor[cue]); motes.material.color.setHex(glowColor[cue]); trails[0].material.color.setHex(glowColor[cue]); trails[1].material.color.setHex(0xf0c792)
    const forming = phase === 'forming', failed = phase === 'failed', complete = phase === 'complete'
    const strength = forming ? pulse(p, .04, .92) : complete ? .18 : 0
    sigil.uniforms.uTime.value = reduced ? p * 2.4 : time
    sigil.uniforms.uStrength.value = strength
    seal.visible = strength > .01
    motes.visible = strength > .013; motes.material.opacity = clamp(strength) * .83
    for (let i = 0; i < count; i++) {
      const seed = (i * .6180339 + p * 1.6) % 1, a = i * 2.399963 + (reduced ? 0 : time) * .28 + p * 3
      const radius = .06 + seed * (cue === 'ember' ? .18 : .32)
      positions[i * 3] = cos(a) * radius
      positions[i * 3 + 1] = .015 + seed * (cue === 'ember' ? .74 : .36)
      positions[i * 3 + 2] = sin(a) * radius * .69
    }
    motes.geometry.attributes.position.needsUpdate = true
    trails.forEach((line, j) => {
      const visible = forming && p > .018 && p < .52; line.visible = visible
      if (!visible) return
      const t = line.geometry.attributes.position, u = smooth(.02, .52, p)
      for (let i = 0; i < 49; i++) {
        const k = i / 48, a = k * tau * .81 + j * Math.PI + p * 9
        const r = lerp(.36, .045, k) * (1 - u * .55)
        t.setXYZ(i, cos(a) * r, .022 + k * .27 + .033 * sin(k * 19 + p * 4), sin(a) * r * .75)
      }
      line.geometry.attributes.position.needsUpdate = true
      line.material.opacity = pulse(p, .02, .52) * .47
    })
    ashPile.visible = failed
    const mist = forming && cue === 'mist' ? pulse(p, .14, .85) : 0
    ash(time + 2, failed ? .21 : mist * .17)
  }
}

export function createForgeStage(canvas: HTMLCanvasElement): ForgeStage | undefined {
  let renderer: THREE.WebGLRenderer
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' }) }
  catch { return undefined }
  renderer.setPixelRatio(min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x141c22)
  scene.fog = new THREE.FogExp2(0x141c22, .043)
  const camera = new THREE.PerspectiveCamera(35, 1, .08, 28)
  camera.position.set(.1, 1.75, 3.52)
  const fade = softMap()
  const room = forgeRoom(scene, fade)
  const effects = forgeEffects(scene, fade)

  // 灯油暖光、窗前冷天的光和炉火三色分开，避免材质一起泛黄。
  const sky = new THREE.SpotLight(0xffd7ac, 34, 9, .69, .86, 1.55)
  sky.position.set(1.22, 3.25, 2.75); sky.target.position.set(.0, .96, .12)
  sky.castShadow = true; sky.shadow.mapSize.set(1024, 1024); sky.shadow.bias = -.0004; sky.shadow.normalBias = .025
  sky.shadow.camera.near = .5; sky.shadow.camera.far = 8.5; scene.add(sky, sky.target)
  scene.add(new THREE.HemisphereLight(0xbfd8e7, 0x61452f, 1.12))
  const windowLight = new THREE.DirectionalLight(0x93c5e8, 1.75); windowLight.position.set(-1.8, 2.25, 1.4); windowLight.target.position.set(.05, .95, .2); scene.add(windowLight, windowLight.target)
  const rim = new THREE.DirectionalLight(0xffb675, 1.12); rim.position.set(1.8, 2.2, -1.45); scene.add(rim)
  const heroLight = new THREE.PointLight(glowColor.tide, .32, 2.4, 1.7); heroLight.position.set(.16, 1.43, 1.77); scene.add(heroLight)

  const offeringHolder = place(scene, new THREE.Group(), -1, TABLE + .018, .35)
  box(offeringHolder, new THREE.MeshStandardMaterial({ color: 0x39271d, roughness: .69 }), [.55, .035, .27], 0, 0, 0, .012)
  box(offeringHolder, metal(0xa67e4c, .55, .41), [.46, .006, .21], 0, .023, 0, .003)
  let offering: THREE.Group | undefined
  const rawPivot = place(offeringHolder, new THREE.Group(), 0, .024, 0)

  const hero = place(scene, new THREE.Group(), AX, 1.2, AZ)
  let artifact: ArtifactModel | undefined
  let artifactScale = 1, artifactHalf = .72, currentId = ''
  const setArtifact = (recipe: EvidenceRecipe) => {
    if (artifact) { artifact.group.removeFromParent(); disposeEvidenceObject(artifact.group) }
    const model = createArtifact(recipe); artifact = model
    const body = model.group.getObjectByName('artifact-body')
    if (body) {
      model.group.updateMatrixWorld(true)
      const center = new THREE.Box3().setFromObject(body).getCenter(new THREE.Vector3())
      model.group.position.copy(center).negate()
      const height = new THREE.Box3().setFromObject(body).getSize(new THREE.Vector3()).y
      artifactScale = (recipe.kind === 'sword' ? 1.2 : recipe.kind === 'lantern' ? 2.2 : 1.8)
      const finalHeight = height * artifactScale
      // 极高的剑与扁圆的玉各有自己的镜头余量，保证都不出画。
      if (finalHeight > 1.48) artifactScale = 1.48 / height
      artifactHalf = height * artifactScale / 2
    }
    hero.add(model.group); model.group.visible = false
  }

  const billet = place(scene, new THREE.Group(), AX, FACE + .115, AZ)
  const billetMaterial = new THREE.MeshStandardMaterial({ color: 0x363b3e, roughness: .5, metalness: .62, emissive: glowColor.tide, emissiveIntensity: .1 })
  const billetCore = make(billet, new THREE.DodecahedronGeometry(.115, 1), billetMaterial); billetCore.scale.set(1.25, .62, .83)
  for (const x of [-.11, .11]) box(billet, metal(0x6b5842, .55, .52), [.018, .11, .15], x, .006, 0, .006)
  const crackMaterial = new THREE.MeshBasicMaterial({ color: 0x161819 })
  const cracks = place(billet, new THREE.Group())
  for (let i = 0; i < 4; i++) { const part = box(cracks, crackMaterial, [.004, .006, .104 - i * .01], (i - 1.5) * .041, .066, .011 * sin(i)); part.rotation.y = sin(i * 2.2) * .5 }
  const billetSpark = new THREE.PointLight(glowColor.tide, 0, 1.2, 1.8); scene.add(billetSpark)

  const actorRoot = place(scene, new THREE.Group(), -.84, 0, -.18)
  let mentor: THREE.Group | undefined, mentorRig: ReturnType<typeof dressActor> | undefined, hammer: THREE.Group | undefined, mentorName = ''
  function setMentor(recipe: EvidenceRecipe) {
    const name = recipe.id === 'night-lantern' ? '衡舟' : '闻烛先生'
    if (name === mentorName && mentor) return
    if (mentor) { actorRoot.clear(); disposeEvidenceObject(mentor); hammer = undefined }
    mentorName = name; mentorRig = dressActor(new THREE.Group(), name, appearanceOf(name)); mentor = mentorRig.group
    mentor.scale.setScalar(.84); mentor.rotation.y = -1.62; actorRoot.add(mentor)
    mentor.traverse(node => { if (node instanceof THREE.Mesh) { node.castShadow = true; node.receiveShadow = true } })
    // 小铜符挂在腰侧；炼器时左手提起短锤，完成时收回。
    const chest = mentor.getObjectByName('M_torso')?.parent ?? mentor
    const tag = place(chest, new THREE.Group(), -.166, .06, .096); tag.rotation.y = -.4
    const tagRim = make(tag, new THREE.TorusGeometry(.026, .004, 5, 16), metal(0xb99760, .65, .35)); tagRim.rotation.x = Math.PI / 2
    make(tag, new THREE.OctahedronGeometry(.012, 0), metal(0x70b8ac, .24, .28))
    // 左臂为人物内转一侧，袖势可越过台沿。抬手时腕部不离开握点。
    const elbow = mentor.getObjectByName('elbow:-1'), hand = elbow?.userData.hand as number[] | undefined
    hammer = new THREE.Group()
    if (elbow && hand) { hammer.position.set(hand[0], hand[1], hand[2]); elbow.add(hammer) }
    const haft = make(hammer, new THREE.CylinderGeometry(.012, .017, .35, 9), new THREE.MeshStandardMaterial({ color: 0x74533a, roughness: .72 }), 0, -.095, 0)
    haft.rotation.z = .06
    const head = box(hammer, metal(0x4e5a60, .74, .38), [.095, .07, .16], .002, -.257, 0, .012)
    box(hammer, metal(0xac8954, .7, .34), [.099, .013, .162], .002, -.257, 0, .003)
    box(hammer, metal(0x242b2e, .68, .47), [.088, .024, .103], .002, -.21, 0, .008)
    hammer.visible = false; head.castShadow = true; haft.castShadow = true
  }

  // 随光线游曳的尘埃：只用极少点，不抢主体。
  const dustPos = new Float32Array(21 * 3)
  for (let i = 0; i < 21; i++) { dustPos[i * 3] = sin(i * 9.1) * 1.35; dustPos[i * 3 + 1] = .51 + ((i * 7) % 17) / 16 * 1.15; dustPos[i * 3 + 2] = cos(i * 4.3) * .6 }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
  const dust = place(scene, new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xe6d6b2, size: .015, map: fade, transparent: true, opacity: .26, depthWrite: false })), 0, 0, -.2)

  let width = 0, height = 0
  const view = new THREE.Vector3(.09, 1.02, .15), eye = new THREE.Vector3(.1, 1.75, 3.52), goalView = new THREE.Vector3(), goalEye = new THREE.Vector3()
  const closeDir = new THREE.Vector3(.075, .37, 2.8).normalize()
  function draw(recipe: EvidenceRecipe, phase: ForgePhase, progress: number, time: number, rotation: number) {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (w < 2 || h < 2) return
    if (w !== width || h !== height) {
      width = w; height = h; camera.aspect = w / h; camera.updateProjectionMatrix()
      renderer.setPixelRatio(min(window.devicePixelRatio || 1, w < 420 ? 1.4 : 1.75))
      renderer.setSize(w, h, false)
    }
    if (recipe.id !== currentId) {
      currentId = recipe.id
      setMentor(recipe); setArtifact(recipe)
      if (offering) { offering.removeFromParent(); disposeEvidenceObject(offering) }
      offering = makeOffering(recipe); rawPivot.add(offering); rawPivot.rotation.set(0, 0, 0)
    }
    const p = clamp(progress), forming = phase === 'forming', complete = phase === 'complete', failed = phase === 'failed'
    const cue = glowColor[recipe.cue], reduced = time === 0
    const gather = forming ? smooth(.025, .41, p) : 0
    rawPivot.visible = phase === 'idle' || (forming && p < .48)
    rawPivot.scale.setScalar(lerp(1, .16, gather)); rawPivot.position.set(1.11 * gather, .3 * gather + .17 * sin(Math.PI * gather), -.02 * gather)
    rawPivot.rotation.y = gather * 5.3 + (phase === 'idle' && !reduced ? .025 * sin(time * .7) : 0)
    rawPivot.position.y = .024 + .3 * gather + .17 * sin(Math.PI * gather)

    billet.visible = failed || (forming && p > .045 && p < .7)
    billetMaterial.color.setHex(failed ? 0x494741 : 0x363b3e)
    billetMaterial.metalness = failed ? .08 : .62; billetMaterial.roughness = failed ? .97 : .47
    billetMaterial.emissive.setHex(cue); billetMaterial.emissiveIntensity = failed ? .008 : .12 + smooth(.12, .52, p) * 1.3
    const hit = forming ? max(0, 1 - ((p * 15 + .45) % 1) / .13) * smooth(.09, .13, p) * (1 - smooth(.55, .6, p)) : 0
    billet.scale.set(lerp(.62, 1, smooth(.09, .45, p)), (failed ? lerp(.92, .56, smooth(.18, 1, p)) : lerp(.7, 1, smooth(.09, .45, p))) * (1 - hit * .055), lerp(.76, 1.03, smooth(.09, .43, p)))
    billet.position.y = FACE + .115 - (failed ? .025 : 0); billet.rotation.set(failed ? .13 : 0, (forming ? .15 + p * 1.1 : .25) + (reduced ? 0 : time * .015), failed ? -.07 : 0)
    if (forming) billet.scale.multiplyScalar(1 - smooth(.56, .7, p))
    cracks.visible = failed || forming; cracks.scale.setScalar(failed ? 1 : .76)
    billetSpark.position.set(AX, FACE + .21, AZ + .05); billetSpark.color.setHex(cue); billetSpark.intensity = forming ? .16 + hit * .55 + smooth(.3, .58, p) * .25 : failed ? .008 : 0

    if (artifact) {
      const reveal = forming ? smooth(.56, .9, p) : complete ? 1 : 0
      artifact.group.visible = phase === 'complete' || (forming && p > .56)
      hero.scale.setScalar(max(.001, artifactScale * reveal))
      hero.position.set(AX, lerp(FACE + .115, 1.22, reveal), lerp(AZ, 1.04, reveal))
      hero.rotation.set(0, rotation, complete && recipe.kind === 'sword' ? -.13 : forming ? lerp(.5, 0, reveal) : 0)
      artifact.update(reduced ? 0 : time, complete ? .23 : lerp(.05, .26, reveal))
    }

    const roomHeat = forming ? .34 + smooth(.05, .48, p) * .54 + hit * .2 : complete ? .14 : failed ? .035 : .11
    room.fire(reduced ? 0 : time, roomHeat, forming ? pulse(p, .16, .78) : 0)
    effects(reduced ? 0 : time, phase, p, reduced, recipe.cue)
    heroLight.color.setHex(cue); heroLight.intensity = complete ? .42 : forming ? .13 + smooth(.35, .8, p) * .37 : failed ? .035 : .045
    dust.rotation.y = reduced ? 0 : time * .009; dust.position.y = reduced ? 0 : sin(time * .13) * .045

    goalView.set(complete ? -.025 : .01, complete ? 1.22 : .985, complete ? 1.04 : .12)
    if (complete) {
      // 以器件实际包围盒和画面宽高比求特写，保留导师而不裁掉剑尖。
      const tangent = tan(16.5 * Math.PI / 180)
      const vertical = (artifactHalf + .145) / tangent
      const horizontal = (goalView.x + 1.11) / (tangent * camera.aspect)
      goalEye.copy(goalView).addScaledVector(closeDir, max(vertical, horizontal))
    } else goalEye.set(.09, 1.77, 3.55)
    const ease = reduced ? 1 : .065
    view.lerp(goalView, ease); eye.lerp(goalEye, ease)
    camera.position.copy(eye); camera.lookAt(view); camera.fov = complete ? 33 : 35; camera.updateProjectionMatrix(); camera.updateMatrixWorld()

    if (mentorRig) {
      mentorRig.update(reduced ? 0 : time, 0, 0, 0, complete ? .15 : .27)
      if (mentor && hammer) {
        hammer.visible = forming && p < .61 && p > .06
        if (forming && p >= .06 && p < .61) {
          const arm = mentor.getObjectByName('arm:-1'), elbow = mentor.getObjectByName('elbow:-1')
          if (arm && elbow) {
            const cycle = (p - .06) * 15, phaseInCycle = cycle - Math.floor(cycle), strike = smooth(.04, .34, phaseInCycle) * (1 - smooth(.39, .48, phaseInCycle))
            arm.rotation.x = lerp(.98, 1.47, strike); arm.rotation.z = lerp(-.13, -.03, strike)
            elbow.rotation.x = lerp(.56, .78, strike)
          }
        }
      }
    }
    renderer.render(scene, camera)
  }

  return {
    draw,
    dispose() {
      disposeEvidenceObject(scene); sky.shadow.dispose(); renderer.dispose(); renderer.forceContextLoss()
    },
  }
}

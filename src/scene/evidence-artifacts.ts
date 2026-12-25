import * as THREE from 'three'
import type { EvidenceRecipe } from '../data/evidence'
import type { Look } from '../data/appearance'

/** A party member as it appears in the travel portrait. Appearance is optional so
 *  a portrait can still be made from a name alone. This is local art, not presence. */
export type PortraitMember = {
  name: string
  look?: Look
  gear?: { id: string; kind: 'sword' | 'lantern' | 'pendant'; cue: 'tide' | 'ember' | 'mist' }
  armor?: boolean
  fallen?: boolean
}

const CUE_COLORS: Record<EvidenceRecipe['cue'], { main: number; light: number; dark: number }> = {
  tide: { main: 0x4f9de0, light: 0x9bdcff, dark: 0x183e67 },
  ember: { main: 0xe09a46, light: 0xffd28a, dark: 0x6e2f1e },
  mist: { main: 0x72bfa9, light: 0xb3eed4, dark: 0x244f4b },
}

const GOLD = 0xd9ad67
type Kind = EvidenceRecipe['kind']
type CueColors = { main: THREE.Color; light: THREE.Color; dark: THREE.Color }

function standard(color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.56, metalness: 0.18, ...options })
}

function glow(color: number, intensity = 1.5) {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.32, metalness: 0.08 })
}

function addParticles(root: THREE.Group, color: number, count: number, spread: number, lift: number) {
  const positions = new Float32Array(count * 3)
  for (let i = 0; i < count; i += 1) {
    const a = i * 2.39996
    const r = spread * (0.45 + ((i * 17) % 11) / 18)
    positions[i * 3] = Math.cos(a) * r
    positions[i * 3 + 1] = lift + ((i * 29) % 19) / 38 * spread * 2.1
    positions[i * 3 + 2] = Math.sin(a) * r * 0.72
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const material = new THREE.PointsMaterial({ color, size: 0.03, transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  const points = new THREE.Points(geometry, material)
  points.name = 'artifact-particles'
  root.add(points)
  return { points, material }
}

// 剑身的截面沿刃线起伏，前端四棱在最后一环收成真正的尖点。非索引三角形
// 使每一面各自受光；材质使用 DoubleSide，所以内外两侧都可见。
function bladeGeometry() {
  const rings: [number, number, number][] = [
    [0.022, 0.03, 0.01], [0.07, 0.037, 0.013], [0.26, 0.034, 0.012], [0.48, 0.029, 0.01],
    [0.63, 0.024, 0.008], [0.73, 0.019, 0.0065], [0.78, 0.012, 0.0045], [0.896, 0.0003, 0.0003],
  ]
  const positions: number[] = []
  const vertex = (r: [number, number, number], corner: number) => {
    const [y, w, t] = r
    if (corner === 0) return [-w, y, 0]
    if (corner === 1) return [0, y, t]
    if (corner === 2) return [w, y, 0]
    return [0, y, -t]
  }
  for (let i = 0; i < rings.length - 1; i += 1) {
    const lower = rings[i], upper = rings[i + 1]
    for (let j = 0; j < 4; j += 1) {
      const k = (j + 1) % 4
      const a = vertex(lower, j), b = vertex(lower, k), c = vertex(upper, j), d = vertex(upper, k)
      positions.push(...a, ...b, ...d, ...a, ...d, ...c)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return geometry
}

function bladeProfile(y: number) {
  const rings: [number, number, number][] = [
    [0.022, 0.03, 0.01], [0.07, 0.037, 0.013], [0.26, 0.034, 0.012], [0.48, 0.029, 0.01],
    [0.63, 0.024, 0.008], [0.73, 0.019, 0.0065], [0.78, 0.012, 0.0045], [0.896, 0.0003, 0.0003],
  ]
  for (let i = 1; i < rings.length; i += 1) {
    if (y <= rings[i][0]) {
      const a = rings[i - 1], b = rings[i]
      const u = (y - a[0]) / (b[0] - a[0])
      return { w: a[1] + (b[1] - a[1]) * u, t: a[2] + (b[2] - a[2]) * u }
    }
  }
  return { w: 0.0003, t: 0.0003 }
}

function makeSword(colors: CueColors) {
  const root = new THREE.Group()
  const blade = new THREE.Mesh(bladeGeometry(), standard(colors.light.getHex(), { metalness: 0.58, roughness: 0.26, flatShading: true, side: THREE.DoubleSide }))
  blade.name = 'sword-blade'
  root.add(blade)
  const ridgePoints = [0.03, 0.07, 0.26, 0.48, 0.63, 0.73, 0.78, 0.89].map(y => {
    const { t } = bladeProfile(y)
    return new THREE.Vector3(0, y, t + 0.0012)
  })
  const ridge = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ridgePoints), 28, 0.0026, 5, false), glow(colors.light.getHex(), 0.9))
  ridge.name = 'sword-ridge'
  root.add(ridge)
  for (const y of [0.17, 0.245, 0.32]) {
    const { t } = bladeProfile(y)
    const mark = new THREE.Mesh(new THREE.OctahedronGeometry(0.012, 0), glow(colors.main.getHex(), 1.15))
    mark.scale.set(1, 1.7, 0.18)
    mark.position.set(0, y, t + 0.002)
    root.add(mark)
  }
  const bronze = standard(colors.dark.getHex(), { metalness: 0.56, roughness: 0.34 })
  const gold = standard(GOLD, { metalness: 0.62, roughness: 0.3 })
  const leather = standard(0x4b2d25, { roughness: 0.84, metalness: 0.03 })
  const guardShape = new THREE.Shape()
  guardShape.moveTo(0, -0.024)
  guardShape.lineTo(0.036, -0.026)
  guardShape.quadraticCurveTo(0.084, -0.05, 0.126, -0.025)
  guardShape.quadraticCurveTo(0.147, -0.009, 0.125, 0.018)
  guardShape.quadraticCurveTo(0.084, 0.005, 0.035, 0.028)
  guardShape.lineTo(0, 0.032)
  guardShape.lineTo(-0.035, 0.028)
  guardShape.quadraticCurveTo(-0.084, 0.005, -0.125, 0.018)
  guardShape.quadraticCurveTo(-0.147, -0.009, -0.126, -0.025)
  guardShape.quadraticCurveTo(-0.084, -0.05, -0.036, -0.026)
  guardShape.closePath()
  const guardGeometry = new THREE.ExtrudeGeometry(guardShape, { depth: 0.034, bevelEnabled: true, bevelSegments: 2, bevelSize: 0.004, bevelThickness: 0.005, curveSegments: 10 })
  guardGeometry.translate(0, 0, -0.017)
  const guard = new THREE.Mesh(guardGeometry, bronze)
  guard.position.y = 0.008
  guard.name = 'sword-guard'
  root.add(guard)
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.004, 5, 16), gold)
  bezel.position.set(0, 0.014, 0.028)
  root.add(bezel)
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.024, 0), glow(colors.main.getHex(), 1.15))
  gem.scale.z = 0.42
  gem.position.set(0, 0.014, 0.029)
  root.add(gem)
  for (const side of [-1, 1]) {
    const stud = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), gold)
    stud.position.set(side * 0.105, 0.004, 0.026)
    root.add(stud)
  }
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.19, 10), leather)
  grip.position.y = -0.105
  grip.name = 'sword-grip'
  root.add(grip)
  for (let i = 0; i < 4; i += 1) {
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.0245, 0.0036, 5, 12), i % 2 ? bronze : gold)
    wrap.rotation.x = Math.PI / 2
    wrap.position.y = -0.035 - i * 0.043
    root.add(wrap)
  }
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.018, 10), gold)
  collar.position.y = -0.005
  root.add(collar)
  const pommel = new THREE.Mesh(new THREE.DodecahedronGeometry(0.034, 0), glow(colors.main.getHex(), 1.05))
  pommel.position.y = -0.215
  pommel.scale.y = 0.88
  root.add(pommel)
  const pommelRing = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.005, 5, 12), gold)
  pommelRing.rotation.x = Math.PI / 2
  pommelRing.position.y = -0.192
  root.add(pommelRing)
  const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.017, 0.07, 8), standard(0xa34335, { roughness: 0.86 }))
  tassel.position.set(0.026, -0.27, 0)
  tassel.rotation.z = 0.2
  root.add(tassel)
  return root
}

function hoop(material: THREE.Material, radius: number, tube: number, y: number) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 5, 20), material)
  ring.rotation.x = Math.PI / 2
  ring.position.y = y
  return ring
}

function makeLantern(colors: CueColors) {
  const root = new THREE.Group()
  const bronze = standard(colors.dark.getHex(), { metalness: 0.52, roughness: 0.36 })
  const gold = standard(GOLD, { metalness: 0.6, roughness: 0.32 })
  const paper = glow(colors.light.getHex(), 1.08)
  paper.roughness = 0.52
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.007, 6, 18, Math.PI), bronze)
  handle.position.y = 0.318
  root.add(handle)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.048, 10), gold)
  neck.position.y = 0.3
  root.add(neck)
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.104, 0.034, 16), bronze)
  top.position.y = 0.267
  root.add(top)
  const profile = [
    new THREE.Vector2(0.068, -0.018), new THREE.Vector2(0.103, 0.008), new THREE.Vector2(0.127, 0.065),
    new THREE.Vector2(0.134, 0.12), new THREE.Vector2(0.123, 0.18), new THREE.Vector2(0.099, 0.23),
    new THREE.Vector2(0.067, 0.251),
  ]
  const paperMesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 24), paper)
  paperMesh.name = 'lantern-paper'
  root.add(paperMesh)
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.096, 0.071, 0.03, 16), bronze)
  bottom.position.y = -0.03
  root.add(bottom)
  for (const [y, r] of [[0.06, 0.127], [0.125, 0.134], [0.19, 0.12]]) root.add(hoop(bronze, r, 0.004, y))
  const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.023, 0), glow(colors.main.getHex(), 1.2))
  emblem.scale.z = 0.28
  emblem.position.set(0, 0.118, 0.131)
  root.add(emblem)
  const emblemBack = emblem.clone()
  emblemBack.position.z = -0.131
  root.add(emblemBack)
  for (const z of [-1, 1]) {
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.0035, 4, 4), gold)
    bezel.rotation.z = Math.PI / 4
    bezel.position.set(0, 0.118, z * 0.132)
    root.add(bezel)
  }
  const thread = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.042, 6), gold)
  thread.position.y = -0.064
  root.add(thread)
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), glow(colors.main.getHex(), 0.95))
  bead.position.y = -0.096
  root.add(bead)
  const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.019, 0.11, 8), standard(0xa34335, { roughness: 0.86 }))
  tassel.position.y = -0.16
  root.add(tassel)
  const light = new THREE.PointLight(colors.light.getHex(), 2.1, 2.4, 2)
  light.position.y = 0.11
  light.name = 'lantern-glow'
  root.add(light)
  return root
}

function makePendant(colors: CueColors) {
  const root = new THREE.Group()
  const bronze = standard(colors.dark.getHex(), { metalness: 0.55, roughness: 0.34 })
  const gold = standard(GOLD, { metalness: 0.62, roughness: 0.3 })
  const silk = standard(0x9b3f36, { roughness: 0.82, metalness: 0.02 })
  const jade = new THREE.MeshStandardMaterial({ color: colors.main, emissive: colors.main, emissiveIntensity: 0.32, roughness: 0.22, metalness: 0.1 })
  const profile = [
    new THREE.Vector2(0.041, -0.019), new THREE.Vector2(0.051, -0.026), new THREE.Vector2(0.076, -0.024),
    new THREE.Vector2(0.098, -0.014), new THREE.Vector2(0.108, -0.002), new THREE.Vector2(0.104, 0.012),
    new THREE.Vector2(0.087, 0.023), new THREE.Vector2(0.061, 0.026), new THREE.Vector2(0.045, 0.021),
    new THREE.Vector2(0.039, 0.01), new THREE.Vector2(0.039, -0.007), new THREE.Vector2(0.041, -0.019),
  ]
  const disc = new THREE.Mesh(new THREE.LatheGeometry(profile, 32), jade)
  disc.rotation.x = Math.PI / 2
  disc.position.y = 0.015
  disc.name = 'pendant-jade'
  root.add(disc)
  for (const z of [-1, 1]) {
    const inner = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.0032, 5, 28), gold)
    inner.position.set(0, 0.015, z * 0.026)
    root.add(inner)
    for (let i = 0; i < 4; i += 1) {
      const a = Math.PI / 4 + i * Math.PI / 2
      const curl = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0024, 4, 12, Math.PI * 1.35), gold)
      curl.position.set(Math.cos(a) * 0.079, 0.015 + Math.sin(a) * 0.079, z * 0.023)
      curl.rotation.z = a + Math.PI / 2
      root.add(curl)
    }
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.045, 0.036, 8), gold)
  cap.position.y = 0.132
  root.add(cap)
  const cord = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.147, 0), new THREE.Vector3(0.025, 0.19, 0), new THREE.Vector3(0.024, 0.25, 0),
    new THREE.Vector3(0, 0.32, 0), new THREE.Vector3(-0.024, 0.25, 0), new THREE.Vector3(-0.025, 0.19, 0),
    new THREE.Vector3(0, 0.147, 0),
  ], false, 'centripetal')
  root.add(new THREE.Mesh(new THREE.TubeGeometry(cord, 36, 0.0048, 6, false), silk))
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), gold)
  knot.position.y = 0.32
  root.add(knot)
  const tailCap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.041, 0.028, 8), bronze)
  tailCap.position.y = -0.103
  root.add(tailCap)
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), gold)
  bead.position.y = -0.129
  root.add(bead)
  const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.019, 0.105, 8), silk)
  tassel.position.y = -0.193
  root.add(tassel)
  return root
}

function cueColors(recipe: Pick<EvidenceRecipe, 'id' | 'kind' | 'cue'>): CueColors {
  const c = CUE_COLORS[recipe.cue]
  return { main: new THREE.Color(c.main), light: new THREE.Color(c.light), dark: new THREE.Color(c.dark) }
}

export interface ArtifactModel {
  group: THREE.Group
  update: (time: number, energy?: number) => void
  /** 佩在身上时隐藏悬浮光粒与圆环，只留下法器本体。 */
  setCarried: (carried: boolean) => void
}

export function createArtifact(recipe: Pick<EvidenceRecipe, 'id' | 'kind' | 'cue'>): ArtifactModel {
  const colors = cueColors(recipe)
  const group = new THREE.Group()
  group.name = 'artifact:' + recipe.id
  group.userData.artifactKind = recipe.kind
  const body = recipe.kind === 'sword' ? makeSword(colors) : recipe.kind === 'lantern' ? makeLantern(colors) : makePendant(colors)
  body.name = 'artifact-body'
  group.add(body)
  const effects = new THREE.Group()
  effects.name = 'artifact-effects'
  group.add(effects)
  const particles = addParticles(effects, colors.light.getHex(), recipe.kind === 'lantern' ? 16 : 11, recipe.kind === 'pendant' ? 0.24 : 0.2, recipe.kind === 'sword' ? 0.2 : 0.04)
  const haloRadius = recipe.kind === 'sword' ? 0.34 : 0.21
  const halo = new THREE.Mesh(new THREE.RingGeometry(haloRadius, haloRadius + 0.03, 36), new THREE.MeshBasicMaterial({ color: colors.main, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  halo.rotation.x = -Math.PI / 2
  halo.position.y = recipe.kind === 'sword' ? 0.45 : recipe.kind === 'lantern' ? 0.1 : 0.08
  halo.name = 'artifact-halo'
  effects.add(halo)
  let carried = false
  const update = (time: number, energy = 1) => {
    const e = THREE.MathUtils.clamp(energy, 0, 2)
    if (carried) {
      body.rotation.y = 0.024 * Math.sin(time * 0.8)
      body.rotation.z = recipe.kind === 'pendant' ? 0.032 * Math.sin(time * 1.3) : 0
    } else {
      body.rotation.y = 0.11 * Math.sin(time * 0.7)
      body.rotation.z = recipe.kind === 'pendant' ? 0.065 * Math.sin(time * 1.2) : 0
    }
    if (effects.visible) {
      effects.rotation.y = time * 0.16
      particles.points.rotation.y = time * 0.28
      particles.points.position.y = 0.035 * Math.sin(time * 1.4)
      particles.material.opacity = 0.34 + e * 0.46 + 0.1 * Math.sin(time * 2.2)
      const haloMaterial = halo.material as THREE.MeshBasicMaterial
      haloMaterial.opacity = 0.13 + e * 0.17 + 0.035 * Math.sin(time * 1.5)
      halo.scale.setScalar(1 + 0.055 * Math.sin(time * 1.25))
    }
  }
  const setCarried = (value: boolean) => {
    carried = value
    effects.visible = !value
    if (!value) body.rotation.set(0, 0, 0)
  }
  update(0)
  return { group, update, setCarried }
}

const _hand = new THREE.Vector3()
const _gripOffset = new THREE.Vector3()
const _desiredPosition = new THREE.Vector3()
const _desiredQuaternion = new THREE.Quaternion()
const _euler = new THREE.Euler()

/** 把法器交到角色右手（或腰间）。优先使用 dressActor 的肘部握点，保持剑竖直、
 *  灯自然垂下；挂件贴在腰前。直接挂到 actor 上时也保留原来的局部坐标兜底。 */
export function attachArtifactToActor(actor: THREE.Group, artifact: ArtifactModel, role: 'sword' | 'lantern' | 'pendant') {
  const group = artifact.group
  artifact.setCarried(true)
  group.removeFromParent()
  group.visible = true
  actor.updateMatrixWorld(true)
  if (role === 'pendant') {
    const chest = actor.getObjectByName('M_torso')?.parent ?? actor
    const anchor = actor.localToWorld(new THREE.Vector3(0.105, 0.925, -0.155))
    group.scale.setScalar(0.55)
    group.position.copy(anchor)
    group.quaternion.identity()
    group.updateMatrixWorld(true)
    chest.attach(group)
    return
  }
  const elbow = actor.getObjectByName('elbow:1')
  const hand = elbow?.userData.hand as [number, number, number] | undefined
  if (elbow && hand) {
    _hand.fromArray(hand)
    elbow.localToWorld(_hand)
    if (role === 'sword') {
      group.scale.setScalar(0.58)
      _euler.set(0.035, 0, 0.135)
      _desiredQuaternion.setFromEuler(_euler)
      _gripOffset.set(0, -0.105 * 0.58, 0).applyQuaternion(_desiredQuaternion)
      _desiredPosition.copy(_hand).sub(_gripOffset)
    } else {
      group.scale.setScalar(0.46)
      _desiredQuaternion.identity()
      _desiredPosition.copy(_hand)
      _desiredPosition.y -= 0.373 * 0.46
      _desiredPosition.z += 0.018
    }
    group.position.copy(_desiredPosition)
    group.quaternion.copy(_desiredQuaternion)
    group.updateMatrixWorld(true)
    elbow.attach(group)
    return
  }
  // Fallback for an actor that was not made by dressActor: keep the old local layout.
  group.scale.setScalar(role === 'sword' ? 0.58 : role === 'lantern' ? 0.48 : 0.55)
  if (role === 'sword') { group.position.set(0.22, 0.64, -0.08); group.rotation.z = -0.08 }
  else if (role === 'lantern') group.position.set(0.28, 0.58, -0.08)
  else group.position.set(0.12, 1.06, -0.2)
  actor.add(group)
}

/** 双肩护甲：上层肩甲、两层臂甲和细金脊。挂在两侧肩枢轴上，跟随呼吸与袖势。 */
export function attachArmorToActor(actor: THREE.Group, accent = GOLD) {
  const steel = new THREE.MeshStandardMaterial({ color: 0x394b58, metalness: 0.62, roughness: 0.32, side: THREE.DoubleSide })
  const trim = new THREE.MeshStandardMaterial({ color: 0xc49a5c, metalness: 0.62, roughness: 0.3 })
  const gem = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.42, metalness: 0.18, roughness: 0.24 })
  for (const side of [-1, 1] as const) {
    const arm = actor.getObjectByName(`arm:${side}`)
    if (!arm) continue
    const armor = new THREE.Group()
    armor.name = `armor-shoulders:${side}`
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), steel)
    dome.scale.set(1.1, 0.72, 1.02)
    dome.position.set(side * 0.016, 0.045, 0)
    armor.add(dome)
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.0065, 6, 24), trim)
    rim.rotation.x = Math.PI / 2
    rim.scale.set(1.1, 1.02, 1)
    rim.position.y = 0.04
    armor.add(rim)
    const ridgePoints: THREE.Vector3[] = []
    for (let i = 0; i < 24; i += 1) {
      const t = i / 24 * Math.PI * 2
      ridgePoints.push(new THREE.Vector3(side * 0.016, 0.045 + 0.112 * 0.72 * Math.cos(t), 0.112 * 1.02 * Math.sin(t)))
    }
    const crest = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ridgePoints, true), 28, 0.0042, 5, true), trim)
    armor.add(crest)
    const upperLame = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.102, 0.055, 16, 1, true), steel)
    upperLame.position.y = -0.028
    armor.add(upperLame)
    const lowerLame = new THREE.Mesh(new THREE.CylinderGeometry(0.083, 0.092, 0.045, 16, 1, true), steel)
    lowerLame.position.y = -0.082
    armor.add(lowerLame)
    armor.add(hoop(trim, 0.102, 0.0035, -0.055))
    armor.add(hoop(trim, 0.092, 0.003, -0.104))
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0035, 5, 14), trim)
    bezel.position.set(side * 0.016, 0.065, 0.101)
    armor.add(bezel)
    const stone = new THREE.Mesh(new THREE.OctahedronGeometry(0.015, 0), gem)
    stone.scale.set(1, 1.25, 0.45)
    stone.position.set(side * 0.016, 0.065, 0.102)
    armor.add(stone)
    armor.traverse(child => { if (child instanceof THREE.Mesh) { child.castShadow = true; child.receiveShadow = true } })
    arm.add(armor)
  }
}

const TEXTURE_SLOTS = [
  'map', 'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'emissiveMap', 'envMap', 'lightMap',
  'metalnessMap', 'normalMap', 'roughnessMap', 'specularMap', 'clearcoatMap', 'clearcoatNormalMap',
  'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap', 'thicknessMap',
  'anisotropyMap', 'iridescenceMap', 'iridescenceThicknessMap',
] as const

function collectMaterialTextures(material: THREE.Material, textures: Set<THREE.Texture>) {
  const record = material as unknown as Record<string, unknown>
  for (const slot of TEXTURE_SLOTS) {
    const value = record[slot]
    if (value instanceof THREE.Texture) textures.add(value)
  }
  const uniforms = (material as THREE.ShaderMaterial).uniforms
  if (uniforms) for (const uniform of Object.values(uniforms)) {
    const value = uniform?.value
    if (value instanceof THREE.Texture) textures.add(value)
    else if (Array.isArray(value)) for (const item of value) if (item instanceof THREE.Texture) textures.add(item)
  }
}

/** 释放场景或法器自己拥有的几何、材质与贴图。带 userData.shared 的资源、
 *  以及挂在共享材质上的贴图一律跳过，避免误伤其他场景或 GLB 缓存。 */
export function disposeEvidenceObject(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  root.traverse(node => {
    if (node.userData.shared) return
    const drawable = node as THREE.Object3D & { material?: THREE.Material | THREE.Material[]; geometry?: THREE.BufferGeometry }
    const material = drawable.material
    if (!material) return
    const geometry = drawable.geometry
    if (geometry && !geometry.userData.shared) geometries.add(geometry)
    for (const item of Array.isArray(material) ? material : [material]) {
      if (!item || item.userData.shared) continue
      materials.add(item)
      collectMaterialTextures(item, textures)
    }
  })
  for (const texture of textures) if (!texture.userData.shared) texture.dispose()
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
}

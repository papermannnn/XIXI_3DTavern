import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { BuildingInstance } from '../../api/buildings'
import type { SceneLayout } from '../../data/placement'
import townLayout from '../../data/placement/town.json'
import type { Collider } from '../first-person'
import type { HallRefs } from '../hall'
import { createMaterials, disposeMaterials, type WorldMaterials } from './materials'
import { silkFinish, type SilkStalls } from './silkStalls'
import { disposeJadeBridge } from './jadeBridge'
import { createTextures, type WorldTextures } from './textures'
import { buildBuilding, resolveState, type BuildingSpec } from './architecture'
import { buildBridge, bridgeHeight, buildPaifang, buildPagoda, buildMountainGate, STREET_GATE } from './props'
import { buildCrowd, buildFortuneTable, type Crowd, type FigureSpec } from './people'
import { GeoBuilder } from './build'
import { cyl } from './shopKit'
import { buildGrove, type TreeSpot } from './flora'

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
import { buildValley, PAGODA_PAD, valleyHeight } from './terrain'
import { buildSectSanctuary } from './sect'
import {
  buildAltarNode,
  buildAnnexes,
  buildBoardNode,
  buildCampNode,
  buildClueNode,
  buildCourierNode,
  buildDealerNode,
  buildFleaNode,
  buildFlowerNode,
  buildGuardNode,
  buildGlowPools,
  buildHermitNode,
  buildKilnNode,
  buildLumberNode,
  buildMineNode,
  buildPavilionNode,
  buildPlotNotice,
  buildPigstyNode,
  buildPoolNode,
  buildPorterNode,
  buildQuarryNode,
  buildSleeperNode,
  buildShopBay,
  buildSmelterNode,
  buildStakesNode,
  buildStageNode,
  buildStatueNode,
  buildSteleNode,
  buildWaiterNode,
  buildWayfarersKit,
  buildWheelNode,
} from './quarters'
import { buildBanner,
  buildBridgeLamp,
  buildClutter,
  buildPlanter,
  buildQuay,
  buildStall,
  buildStoneLantern,
  buildTerrace,
  buildWell,
} from './bazaar'
import {
  ZONES, SCENES, PLACE_BY_CODE, WEST, BAY_RECESS, FURNACE, TERRACE, TERRACE_STAIRS, RIVER_HALF, RIVER_WALK_EDGE, WATER_Y,
  bayNodeWorld, bayAnchorWorld, sceneAnchorWorld, isDormitoryTemplate, slotCodeForTemplate, type ZoneDef, type SceneKind, type MarketPlacement,
} from './district'
import { WaterSurface } from './water'
import { buildBoatFleet } from './watercraft'
import { buildTideKoi } from './tideKoi'
import { Rng, clamp, lerp } from './noise'
import type { LanternBinding, WorldEnvironment } from './environment'
import { SmokeField, type SmokeEmitter, type CanopySpec } from './atmosphere'
import { buildTownEnds, NORTH_PROMENADE, NORTH_RAIL_Z } from './townEnds'

export interface MarketWorld extends HallRefs {
  stats: HallRefs['stats'] & {
    assets: number; slots: number; pending: number; unregistered: number
    duplicatesSkipped: number; invalidInstances: number; dormitoriesExcluded: number
  }
  colliders: Collider[]
  materials: WorldMaterials
  textures: WorldTextures
  lanternBindings: LanternBinding[]
  spawn: { x: number; z: number; yaw: number }
  bounds: SceneLayout['bounds']
  groundAt: (x: number, z: number) => number
  canopies: CanopySpec[]
  crowd: Crowd
  update: (time: number, env: WorldEnvironment, player?: { x: number; z: number }) => void
  disposeWorld: () => void
}

const TOWN_X = 46
const TOWN_Z = 44
const BRIDGE_Z = 16
const BRIDGE_SPAN = RIVER_WALK_EDGE * 2
const BRIDGE_HALF = BRIDGE_SPAN / 2
const BRIDGE_WIDTH = 6.4
const TERRACE_Y = TERRACE.height
const PAIFANG_X = RIVER_HALF + STREET_GATE.half
const PAIFANG_Z = -4.2
/** 独立摊棚沿街中心线：门面回嵌后，其檐角也不得碰门柱与楼梯；外缘给驳岸留出连续通道。 */
const STALL_EDGE = 10.66
/** 山体整体收一档：让天际线留出天空，同时保留主峰的压迫感 */
const VALLEY_SCALE = new THREE.Vector3(1.24, 0.78, 1.24)

// 53 个建筑槽位：17 个院落的 26 个开间 + 27 个独立小景。

const bx2 = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)

const GLYPH_BY_CAT: Record<string, string> = {
  equipment: 'Fg', medical: 'Hb', leisure: 'Mu', gathering: 'Ga', training: 'Tr',
  memorial: 'St', task: 'Tk', auction: 'Au', market: 'Mk', work: 'Wk', general: 'Sh',
}

function sceneNodeFor(
  materials: WorldMaterials,
  kind: SceneKind,
  name: string,
  status: string,
  seed: number,
): { group: THREE.Group; wheel?: THREE.Group } {
  switch (kind) {
    case 'smelter': return { group: buildSmelterNode(materials, name, seed) }
    case 'lumber': return { group: buildLumberNode(materials, name, seed) }
    case 'mine': return { group: buildMineNode(materials, name, seed) }
    case 'quarry': return { group: buildQuarryNode(materials, name, seed) }
    case 'kiln': return { group: buildKilnNode(materials, name, seed) }
    case 'camp': return { group: buildCampNode(materials, name, seed) }
    case 'clue': return { group: buildClueNode(materials, name, seed) }
    case 'board': return { group: buildBoardNode(materials, name, seed) }
    case 'stakes': return { group: buildStakesNode(materials, name, seed) }
    case 'altar': return { group: buildAltarNode(materials, name, seed) }
    case 'pool': return { group: buildPoolNode(materials, name, seed) }
    case 'flea': return { group: buildFleaNode(materials, name, seed) }
    case 'flower': return { group: buildFlowerNode(materials, name, seed) }
    case 'porter': return { group: buildPorterNode(materials, name, seed) }
    case 'waiter': return { group: buildWaiterNode(materials, name, seed) }
    case 'guard': return { group: buildGuardNode(materials, name, seed) }
    case 'dealer': return { group: buildDealerNode(materials, name, seed) }
    case 'courier': return { group: buildCourierNode(materials, name, seed) }
    case 'sleep': return { group: buildSleeperNode(materials, name, seed) }
    case 'pigsty': return { group: buildPigstyNode(materials, name, seed) }
    case 'steles': return { group: buildSteleNode(materials, name, seed) }
    case 'pavilion': return { group: buildPavilionNode(materials, name, seed) }
    case 'hermit': return { group: buildHermitNode(materials, name, seed) }
    case 'statue': return { group: buildStatueNode(materials, name, status, seed) }
    case 'stage': return { group: buildStageNode(materials, name, seed) }
    case 'wheel': return buildWheelNode(materials, name, seed)
  }
}

// 挑匾、草靶等伸出主体的部位单独落碰撞，坐标均为小景局部 X/Z。
// 保留前方与两侧的空地，交互站位仍取原有的主景边界。
const SIGN_POSTS: Partial<Record<SceneKind, [number, number]>> = {
  smelter: [1.9, 1.35], lumber: [-2.1, 1.5], mine: [-2.2, 1.2], quarry: [-2.3, 1.4],
  kiln: [-2.4, -1.1], camp: [-2.1, 1.6], clue: [-1.9, 1.2], stakes: [2.7, 0.9],
  // 祭坛牌柱放北侧；南侧 x=14.8 正压东侧横街 z=-29。
  altar: [2.5, 0.2], pool: [2.8, 1.6], wheel: [-1.9, 1.1], flower: [1.9, 1.3], steles: [-3.1, 1.4],
}
function addSceneDetails(colliders: Collider[], node: THREE.Group, kind: SceneKind) {
  const sin = Math.sin(node.rotation.y), cos = Math.cos(node.rotation.y)
  const block = (x: number, z: number, halfW: number, halfD: number, label: string) => {
    const cx = node.position.x + cos * x + sin * z
    const cz = node.position.z - sin * x + cos * z
    const dx = Math.abs(cos) * halfW + Math.abs(sin) * halfD
    const dz = Math.abs(sin) * halfW + Math.abs(cos) * halfD
    colliders.push({ minX: cx - dx, maxX: cx + dx, minZ: cz - dz, maxZ: cz + dz, label })
  }
  const post = SIGN_POSTS[kind]
  if (post) {
    block(post[0], post[1], 0.25, 0.25, 'plaque-post')
    block(post[0], post[1] + 0.42, 0.53, 0.18, 'plaque')
  }
  if (kind === 'stakes') {
    for (const x of [-1.65, 2.15]) block(x, -1.4, 0.5, 0.5, 'target')
    block(-2.1, 1.3, 0.65, 0.13, 'weapon-rack')
  }
  if (kind === 'flea') block(-2, 1.2, 0.53, 0.25, 'plaque')
  if (kind === 'board') block(0, 0, 1.9, 0.8, 'board-base')
  if (kind === 'steles') block(0, 0, 3.2, 1.7, 'stele-base')
  if (kind === 'kiln') block(0, 0, 2, 1.6, 'kiln-base')
  if (kind === 'lumber') block(0, 0, 2.3, 1.7, 'lumber-base')
  if (kind === 'flea') block(0, 0, 2.3, 1.7, 'flea-base')
  if (kind === 'camp') block(0, 0, 2.2, 1.8, 'camp-base')
  if (kind === 'courier') block(0, 0, 1.2, 0.9, 'courier-base')
  if (node.getObjectByName('scene-backdrop')) block(0, -1.35, 1.48, 0.065, 'backdrop')
}
function slotSeed(code: string): number {
  return code.split('').reduce((s, ch) => (Math.imul(s, 31) + ch.charCodeAt(0)) >>> 0, 7)
}

function zoneVolumeSpec(zone: ZoneDef, status = 'built'): BuildingSpec {
  return {
    seed: slotSeed(zone.id),
    width: zone.w,
    depth: zone.d,
    wallHeight: zone.h,
    stories: zone.stories,
    style: zone.style,
    palette: zone.pal,
    balcony: zone.balcony ?? zone.stories === 2,
    awning: false,
    lanterns: 0,
    roofKind: zone.roof,
    matou: zone.matou ?? 'none',
    chimneys: zone.chimneys,
    name: zone.name,
    category: zone.style === 'inn' ? 'leisure' : zone.style === 'forge' ? 'equipment' : zone.style === 'hall' ? 'task' : 'general',
    status,
    code: zone.id,
    shell: true,
  }
}

/** 每个开间（plot）各自的状态：built/open/upgrading 算营业，locked/施工/废墟不算。 */
interface BayActivity {
  active: number
  total: number
  fallbackStatus: string
}

function zoneBayActivity(zone: ZoneDef, byCode: ReadonlyMap<string, BuildingInstance>): BayActivity {
  let active = 0
  let fallbackStatus = 'locked'
  for (const bay of zone.bays) {
    const building = byCode.get(bay.code)
    if (!building) continue
    const state = resolveState(building.status)
    if (state === 'open' || state === 'upgrading') active += 1
    else fallbackStatus = building.status
  }
  return { active, total: zone.bays.length, fallbackStatus }
}

/** 烟囱烟参数：铁匠工坊浓一点、丹房淡一点；其余带烟囱的体量走缺省。 */
type SmokeProfile = Omit<SmokeEmitter, 'x' | 'y' | 'z' | 'count'> & { count: number }
const CHIMNEY_SMOKE: Record<string, SmokeProfile> = {
  forge: { count: 28, rise: 6.4, speed: 0.15, size0: 0.42, size1: 2.45, spread: 1.0, wind: 1.0, curl: 0.5, density: 0.56, color: 0xa9a39a },
  alchemy: { count: 24, rise: 5.4, speed: 0.165, size0: 0.38, size1: 2.05, spread: 0.86, wind: 0.95, curl: 0.48, density: 0.46, color: 0xe9e3d8 },
}
const CHIMNEY_SMOKE_DEFAULT: SmokeProfile = { count: 20, rise: 4.8, speed: 0.17, size0: 0.4, size1: 2.0, spread: 0.9, wind: 0.95, curl: 0.5, density: 0.38, color: 0xe6e2da }
function mergeStaticByMaterial(groups: THREE.Group[], name: string): THREE.Group {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>()
  for (const g of groups) {
    g.updateWorldMatrix(true, true)
    g.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material
      const geo = mesh.geometry.clone()
      geo.applyMatrix4(mesh.matrixWorld)
      const list = byMat.get(mat) ?? []
      list.push(geo)
      byMat.set(mat, list)
    })
  }
  const out = new THREE.Group()
  out.name = name
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos, false)
    if (merged) {
      out.add(new THREE.Mesh(merged, mat))
      for (const g of geos) g.dispose()
    } else {
      for (const g of geos) out.add(new THREE.Mesh(g, mat))
    }
  }
  for (const g of groups) g.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) mesh.geometry.dispose() })
  return out
}

export function buildMountainMarket(buildings: BuildingInstance[], stalls: SilkStalls = null, jadeBridge: THREE.Group | null = null): MarketWorld {
  const root = new THREE.Group()
  root.name = 'mountain-market'
  const textures = createTextures()
  const materials = createMaterials(textures)
  const anchors = new Map<string, THREE.Vector3>()
  const colliders: Collider[] = []
  const lanterns: LanternBinding[] = []
  const disposables: { dispose: () => void }[] = []
  let wheelSpin: THREE.Group | null = null
  const lampGroups: THREE.Group[] = []

  // —— 山谷、远山、瀑布、雾 ——
  const valley = buildValley(materials)
  disposables.push(valley)
  valley.group.scale.copy(VALLEY_SCALE)
  root.add(valley.group)
  // 云中宗门：主峰高台、重檐主殿与两翼廊桥，从街口就能看见山上的宗门主体。
  root.add(buildSectSanctuary(materials))

  // —— 两岸铺装：主街 z -44..44；北端再接一段观瀑平台 z -56.2..-44（西岸让开登山甬道）——
  const pavingMat = materials.paving as THREE.MeshToonMaterial
  const paveStrip = (x0: number, x1: number, z0: number, z1: number, segX: number, segZ: number) => {
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, segX, segZ)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position as THREE.BufferAttribute
    const colors = new Float32Array(pos.count * 3)
    const base = new THREE.Color(0xd8d4c6)
    const cx = (x0 + x1) / 2
    const cz = (z0 + z1) / 2
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i) + cx
      const z = pos.getZ(i) + cz
      pos.setX(i, x)
      pos.setZ(i, z)
      // 北端平台用山谷高度（按 VALLEY_SCALE 换算回世界坐标），不能直接拿镇内 terrainHeight，否则会把台地山坡抬进铺装
      const gy = z < -44 ? Math.max(0, valleyHeight(x / VALLEY_SCALE.x, z / VALLEY_SCALE.z) * VALLEY_SCALE.y) : 0
      pos.setY(i, gy + 0.05)
      const v = 0.93 + (Math.sin(x * 1.7) + Math.cos(z * 1.3)) * 0.03
      colors[i * 3] = base.r * v
      colors[i * 3 + 1] = base.g * v
      colors[i * 3 + 2] = base.b * v
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    return geo
  }
  const makeBank = (xFrom: number, xTo: number, north: [number, number][]) => {
    const parts = [paveStrip(xFrom, xTo, -TOWN_Z, TOWN_Z, 30, 44)]
    for (const [nx0, nx1] of north) {
      parts.push(paveStrip(nx0, nx1, NORTH_PROMENADE.z0, -TOWN_Z, Math.max(2, Math.round((nx1 - nx0) / 1.6)), 6))
    }
    const merged = mergeGeometries(parts, false)
    if (merged) for (const g of parts) g.dispose()
    const mesh = new THREE.Mesh(merged ?? parts[0], pavingMat)
    mesh.receiveShadow = true
    mesh.name = 'paving'
    return mesh
  }
  root.add(makeBank(-TOWN_X, -RIVER_HALF - 0.2, [[NORTH_PROMENADE.minX, -23.88], [-18.28, -RIVER_HALF - 0.2]]))
  root.add(makeBank(RIVER_HALF + 0.2, TOWN_X, [[RIVER_HALF + 0.2, NORTH_PROMENADE.maxX]]))

  // —— 山溪：从瀑布潭（z=-86）一路流到南口水门闸前（z=45.3）——
  const water = new WaterSurface(RIVER_HALF * 2, 131.3, { flow: 1.15, foam: 1.15 })
  water.mesh.position.set(0, WATER_Y, -20.35)
  root.add(water.mesh)
  disposables.push(water)

  for (const side of [-1, 1] as const) {
    root.add(buildQuay(materials, side, -66, TOWN_Z, BRIDGE_Z, BRIDGE_WIDTH, RIVER_HALF))
  }

  // 河面本身不可走。桥口只保留实际栏杆宽度，内缘对准桥头望柱。
  const railInside = BRIDGE_WIDTH / 2 - 0.31
  for (const sign of [-1, 1]) {
    const innerZ = BRIDGE_Z + sign * railInside
    const outerZ = BRIDGE_Z + sign * (BRIDGE_WIDTH / 2 + 0.25)
    colliders.push({ minX: -BRIDGE_HALF, maxX: BRIDGE_HALF,
      minZ: Math.min(innerZ, outerZ), maxZ: Math.max(innerZ, outerZ), label: 'bridge-rail' })
    colliders.push({ minX: -RIVER_WALK_EDGE, maxX: RIVER_WALK_EDGE, minZ: sign < 0 ? -66 : outerZ,
      maxZ: sign < 0 ? outerZ : TOWN_Z, label: 'river' })
  }
  const bridge = jadeBridge ?? buildBridge(materials, BRIDGE_SPAN, BRIDGE_WIDTH)
  bridge.position.set(0, 0.05, BRIDGE_Z)
  root.add(bridge)

  // —— 牌楼：立在东岸水街口，跨街不跨水 ——
  const paifang = buildPaifang(materials)
  paifang.position.set(PAIFANG_X, 0.05, PAIFANG_Z)
  root.add(paifang)
  for (const sign of [-1, 1]) {
    const x = PAIFANG_X + sign * STREET_GATE.half
    const r = STREET_GATE.foot
    colliders.push({ minX: x - r, maxX: x + r, minZ: PAIFANG_Z - r, maxZ: PAIFANG_Z + r, label: 'paifang' })
  }

  // —— 山上宝塔 ——
  const pagodaX = PAGODA_PAD.x * VALLEY_SCALE.x
  const pagodaZ = PAGODA_PAD.z * VALLEY_SCALE.z
  const pagodaY = PAGODA_PAD.y * VALLEY_SCALE.y
  const pagoda = buildPagoda(materials, { tiers: 6, radius: 3.5, tierHeight: 3.4 })
  pagoda.position.set(pagodaX, pagodaY + 0.51, pagodaZ)
  root.add(pagoda)
  const pagodaLight = new THREE.PointLight(0xffc07a, 24, 46, 1.7)
  pagodaLight.position.set(pagodaX, pagodaY + 13, pagodaZ)
  root.add(pagodaLight)
  lanterns.push({ light: pagodaLight, base: 24 })

  // —— 塔基平台 + 登山石阶 + 山门：把「坊市—山道—山门—塔」这条叙事线立起来 ——
  const padY = pagodaY
  const padCz = pagodaZ
  const padEdgeZ = (PAGODA_PAD.z + PAGODA_PAD.halfZ) * VALLEY_SCALE.z
  const stairX = pagodaX
  const stairHalf = 2.1
  const stairTop = padEdgeZ - 0.45
  const run = NORTH_RAIL_Z - stairTop
  // 山阶、栏杆、镜头共用一条缓入缓出的坡面，顶部与塔座铺石齐平。
  const stairHeight = (z: number) => {
    const t = clamp((NORTH_RAIL_Z - z) / (NORTH_RAIL_Z - padEdgeZ), 0, 1)
    return lerp(0.05, padY + 0.51, t * t * (3 - 2 * t))
  }
  const padHalfX = PAGODA_PAD.halfX * VALLEY_SCALE.x
  const padHalfZ = PAGODA_PAD.halfZ * VALLEY_SCALE.z
  {
    const sb = new GeoBuilder(materials, 5521)
    sb.add('ground', box(padHalfX * 2 - 1.2, 0.6, padHalfZ * 2 - 1.2), { pos: [stairX, padY + 0.1, padCz], color: 0xc9c2b1 })
    sb.add('ground', box(padHalfX * 2 - 0.9, 0.14, padHalfZ * 2 - 0.9), { pos: [stairX, padY + 0.44, padCz], color: 0xd8d2c2 })
    for (const sx of [-1, 1]) {
      sb.add('ground', box(0.5, 0.5, padHalfZ * 2 - 1.2), { pos: [stairX + sx * (padHalfX - 0.95), padY + 0.62, padCz], color: 0xb8b2a2 })
    }
    sb.add('ground', box(padHalfX * 2 - 1.5, 0.68, 0.4), { pos: [stairX, padY + 0.8, padCz - padHalfZ + 0.75], color: 0xb8b2a2 })
    const steps = 80
    for (let i = 0; i < steps; i += 1) {
      const z = stairTop + (i + 0.5) * run / steps
      const h = stairHeight(z)
      sb.add('ground', box(stairHalf * 2, 0.48, run / steps), { pos: [stairX, h - 0.24, z], color: i % 3 === 0 ? 0xbdb6a5 : 0xc9c2b1 })
    }
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 8; i += 1) {
        const z0 = stairTop + i * run / 8
        const z1 = z0 + run / 8
        const h0 = stairHeight(z0)
        const h1 = stairHeight(z1)
        const zc = (z0 + z1) / 2
        const yc = (h0 + h1) / 2
        const len = Math.hypot(z1 - z0, h1 - h0)
        const pitch = Math.atan2(h1 - h0, z1 - z0)
        sb.add('ground', box(0.26, 0.72, len * 0.96), { pos: [stairX + sx * (stairHalf + 0.2), yc + 0.36, zc], rot: [-pitch, 0, 0], color: 0xb6af9e })
        sb.add('ground', box(0.32, 0.1, len + 0.04), { pos: [stairX + sx * (stairHalf + 0.2), yc + 0.74, zc], rot: [-pitch, 0, 0], color: 0x8f8a7c })
        if (i % 2 === 0) {
          sb.add('ground', box(0.34, 1.0, 0.34), { pos: [stairX + sx * (stairHalf + 0.2), yc + 0.5, zc], color: 0xa9a291 })
          sb.add('ground', new THREE.SphereGeometry(0.15, 8, 6), { pos: [stairX + sx * (stairHalf + 0.2), yc + 1.06, zc], color: 0xbdb6a5 })
        }
      }
    }
    for (const sx of [-1, 1]) {
      const lamp = buildStoneLantern(materials, 580 + sx)
      const ly = valleyHeight((stairX + sx * 4.2) / VALLEY_SCALE.x, (padEdgeZ + 0.3) / VALLEY_SCALE.z) * VALLEY_SCALE.y
      lamp.position.set(stairX + sx * 4.2, ly, padEdgeZ + 0.3)
      lampGroups.push(lamp)
    }
    root.add(sb.build('mountain-stairs'))
  }
  const gateWidth = 8.8
  const gateZ = padEdgeZ - 1.4
  const gate = buildMountainGate(materials, gateWidth)
  gate.position.set(stairX, padY + 0.51, gateZ)
  root.add(gate)
  for (const sign of [-1, 1]) {
    // 谷壁只夹住山阶。进入塔台后，可沿着塔基绕行。
    const limit = sign < 0 ? townLayout.bounds.minX : townLayout.bounds.maxX
    const rail = stairX + sign * stairHalf
    const side = stairX + sign * (padHalfX - 1.2)
    colliders.push({ minX: Math.min(limit, rail), maxX: Math.max(limit, rail),
      minZ: stairTop, maxZ: NORTH_RAIL_Z, label: 'stair-rail' })
    colliders.push({ minX: Math.min(limit, side), maxX: Math.max(limit, side),
      minZ: townLayout.bounds.minZ, maxZ: stairTop, label: 'pad-edge' })
    for (const dx of [gateWidth / 2, gateWidth / 5]) {
      const x = stairX + sign * dx
      colliders.push({ minX: x - 0.74, maxX: x + 0.74, minZ: gateZ - 0.74, maxZ: gateZ + 0.74, label: 'gate' })
    }
    const wing = stairX + sign * (gateWidth / 2 + 1.15)
    colliders.push({ minX: wing - 1.36, maxX: wing + 1.36, minZ: gateZ - 0.18, maxZ: gateZ + 0.18, label: 'gate-wing' })
  }
  colliders.push({ minX: stairX - padHalfX, maxX: stairX + padHalfX,
    minZ: townLayout.bounds.minZ, maxZ: padCz - padHalfZ + 0.95, label: 'pad-edge' })
  colliders.push({ minX: stairX - 4.35, maxX: stairX + 4.35,
    minZ: padCz - 4.35, maxZ: padCz + 4.35, label: 'pagoda' })
  colliders.push({ minX: stairX - 1.57, maxX: stairX + 1.57,
    minZ: padCz + 4.35, maxZ: padCz + 5.65, label: 'pagoda-steps' })

  // —— 上山道 ——
  {
    const avenue = new THREE.Mesh(paveStrip(stairX - 2.8, stairX + 2.8, NORTH_PROMENADE.z0, -TOWN_Z, 4, 8), pavingMat)
    avenue.name = 'stair-avenue'
    avenue.receiveShadow = true
    root.add(avenue)
    for (const [dx, dz] of [[-3.0, -46.5], [3.0, -46.5], [-3.0, -53.0], [3.0, -53.0]]) {
      const lamp = buildStoneLantern(materials, 660 + Math.round(dx + dz))
      lamp.position.set(stairX + dx, 0, dz)
      lampGroups.push(lamp)
      colliders.push({ minX: stairX + dx - 0.36, maxX: stairX + dx + 0.36, minZ: dz - 0.36, maxZ: dz + 0.36, label: 'lamp' })
    }
    for (const [dx, dz] of [[-3.0, -46.5], [3.0, -53.0]]) {
      const light = new THREE.PointLight(0xffbe78, 5, 13, 1.9)
      light.position.set(stairX + dx, 2.15, dz)
      root.add(light)
      lanterns.push({ light, base: 5 })
    }
  }
  root.add(buildAnnexes(materials, colliders))
  for (const st of TERRACE_STAIRS) {
    root.add(buildTerrace(materials, st, -TOWN_Z, TOWN_Z))
    const { foot, top, halfWidth, rail, opening } = TERRACE
    for (const sign of [-1, 1]) {
      const edge = st.z + sign * halfWidth
      const outer = edge + sign * rail
      const wallEnd = st.z + sign * opening
      colliders.push({ minX: st.side * 30 - 0.57, maxX: st.side * 30 + 0.57,
        minZ: sign < 0 ? -TOWN_Z : wallEnd, maxZ: sign < 0 ? wallEnd : TOWN_Z, label: 'terrace-wall' })
      colliders.push({ minX: st.side < 0 ? -top : foot, maxX: st.side < 0 ? -foot : top,
        minZ: Math.min(edge, outer), maxZ: Math.max(edge, outer), label: 'stair-side' })
    }
  }

  // —— 南北两端收口：南口坊墙/门楼/水门，北口观瀑平台石栏/登山牌楼（合批一组 + 匾额图集）——
  const ends = buildTownEnds(materials, stairX, (x, z) => (z < -44 ? Math.max(0, valleyHeight(x / VALLEY_SCALE.x, z / VALLEY_SCALE.z) * VALLEY_SCALE.y) : 0))
  root.add(ends.group)
  for (const c of ends.colliders) colliders.push(c)
  for (const l of ends.lights) {
    const light = new THREE.PointLight(0xffb877, l.intensity, 13, 1.9)
    light.position.set(l.x, l.y, l.z)
    root.add(light)
    lanterns.push({ light, base: l.intensity })
  }

  // 入口先筛掉宿舍和无效实例：它们不进入分组、占位、警告或 assets。
  type IdentifiedBuilding = BuildingInstance & { id: number }
  const identified = buildings.filter((b): b is IdentifiedBuilding => typeof b.id === 'number' && Number.isFinite(b.id))
  const dormitoriesExcluded = buildings.filter((b) => isDormitoryTemplate(b.template)).length
  const invalidInstances = buildings.length - identified.length
  const placeable = identified.filter((b) => !isDormitoryTemplate(b.template))
  const grouped = new Map<string, IdentifiedBuilding[]>()
  const unregistered: IdentifiedBuilding[] = []
  for (const b of placeable) {
    const code = slotCodeForTemplate(b.template)
    if (!code) { unregistered.push(b); continue }
    const list = grouped.get(code) ?? []
    list.push(b)
    grouped.set(code, list)
  }
  // 同 code 多实例：按实例 id 最小者为准（与 /buildings 的返回顺序无关）。
  const byCode = new Map<string, IdentifiedBuilding>()
  let duplicatesSkipped = 0
  for (const [code, list] of grouped) {
    list.sort((a, b) => a.id - b.id)
    const chosen = list[0]
    if (PLACE_BY_CODE.has(code)) byCode.set(code, chosen)
    else unregistered.push(chosen)
    if (list.length > 1) {
      duplicatesSkipped += list.length - 1
      console.debug(`[market] duplicate building code "${code}": rendered instance ${chosen.id}, skipped ${list.slice(1).map((b) => b.id).join(', ')}`)
    }
  }
  unregistered.sort((a, b) => slotCodeForTemplate(a.template).localeCompare(slotCodeForTemplate(b.template)) || a.id - b.id)

  // —— 17 个主景体量：只建外壳（台基/柱网/侧后墙/屋顶/二层），正面门面由槽位各自渲染 ——
  const smokeEmitters: SmokeEmitter[] = []
  for (const zone of ZONES) {
    // 带烟囱的体量按开间（code）聚合营业状态：全部未营业才不冒烟，部分营业按比例减烟量
    const activity = zoneBayActivity(zone, byCode)
    const zoneStatus = zone.chimneys?.length ? (activity.active > 0 ? 'built' : activity.fallbackStatus) : 'built'
    const built = buildBuilding(materials, zoneVolumeSpec(zone, zoneStatus))
    built.group.position.set(zone.x, zone.y ?? 0, zone.z)
    built.group.rotation.y = zone.yaw
    built.group.name = 'zone:' + zone.id
    root.add(built.group)
    if (built.smoke?.length && activity.active > 0) {
      const profile = CHIMNEY_SMOKE[zone.id] ?? CHIMNEY_SMOKE_DEFAULT
      const strength = activity.total > 0 ? activity.active / activity.total : 1
      const cos = Math.cos(zone.yaw)
      const sin = Math.sin(zone.yaw)
      const baseY = zone.y ?? 0
      for (const [lx, ly, lz] of built.smoke) {
        smokeEmitters.push({
          ...profile,
          count: Math.max(6, Math.round(profile.count * strength)),
          x: zone.x + lx * cos + lz * sin,
          y: baseY + ly,
          z: zone.z - lx * sin + lz * cos,
        })
      }
    }
    const dirX = Math.sin(zone.yaw)
    const dirZ = Math.cos(zone.yaw)
    // 台基向后只伸出 0.48m。仅门面侧另计柜台/石阶，给两条后巷让出空间。
    const halfX = zone.d / 2 + 0.48
    const halfZ = zone.w / 2 + 0.44
    colliders.push({ minX: zone.x - halfX + Math.min(dirX, 0) * 0.61,
      maxX: zone.x + halfX + Math.max(dirX, 0) * 0.61,
      minZ: zone.z - halfZ, maxZ: zone.z + halfZ, label: 'zone:' + zone.id })
    if (zone.light) {
      const light = new THREE.PointLight(0xffa860, zone.light, 15, 1.9)
      light.position.set(zone.x + dirX * (zone.d / 2 + 0.9), (zone.y ?? 0) + zone.h - 0.4, zone.z + dirZ * (zone.d / 2 + 0.9))
      root.add(light)
      lanterns.push({ light, base: zone.light })
    }
  }

  // —— P2-2 细茶烟 / 蒸汽：云梦茶舍、灵膳堂屋顶气窗 + 丹房庭前炼丹炉 ——
  {
    const zoneById = new Map(ZONES.map((z) => [z.id, z]))
    const ratio = (id: string) => {
      const zone = zoneById.get(id)
      if (!zone) return 0
      const a = zoneBayActivity(zone, byCode)
      return a.total > 0 ? a.active / a.total : 0
    }
    const teaK = ratio('tea')
    if (teaK > 0) {
      smokeEmitters.push({
        x: 15.55, y: 8.72, z: 29.6, count: Math.max(4, Math.round(16 * teaK)),
        rise: 3.0, speed: 0.21, size0: 0.17, size1: 0.98, spread: 0.45, wind: 0.85, curl: 0.38, density: 0.36, color: 0xbdd0cd,
      })
    }
    const diningK = ratio('dining')
    if (diningK > 0) {
      smokeEmitters.push({
        x: -15.55, y: 8.72, z: 11.6, count: Math.max(4, Math.round(16 * diningK)),
        rise: 3.2, speed: 0.2, size0: 0.19, size1: 1.1, spread: 0.5, wind: 0.85, curl: 0.4, density: 0.44, color: 0xa8bcc4,
      })
    }
    const alchemyK = ratio('alchemy')
    if (alchemyK > 0) {
      smokeEmitters.push({
        x: FURNACE.x, y: FURNACE.mouthY, z: FURNACE.z, count: Math.max(5, Math.round(22 * alchemyK)),
        rise: 2.6, speed: 0.24, size0: 0.17, size1: 0.95, spread: 0.34, wind: 0.6, curl: 0.32, density: 0.4, color: 0xd2e4e8,
      })
    }
  }
  const smoke = smokeEmitters.length ? new SmokeField(smokeEmitters, 131) : null
  if (smoke) {
    root.add(smoke.mesh)
    disposables.push({ dispose: () => smoke.dispose() })
  }

  // —— 53 个建筑槽位：先查 code→槽位，再取该 code 的确定实例；id 仅用于锚点与面板 ——
  let pendingCount = 0
  const addPending = (code: string, placement: MarketPlacement) => {
    const width = placement.kind === 'bay' ? Math.max(1.25, placement.bay.w - 0.12)
      : Math.max(1.2, Math.min(2.9, placement.scene.col[0] * 2 - 0.12))
    const height = placement.kind === 'bay' ? Math.max(2.15, placement.zone.h - 0.25) : 2.2
    const signWidth = placement.kind === 'bay' ? Math.min(2.5, Math.max(1.15, width - 0.2)) : Math.max(1.05, width - 0.2)
    const notice = buildPlotNotice(materials, '待建', width, signWidth, height)
    notice.name = 'pending:' + code
    notice.userData.slotCode = code
    notice.userData.marketPlaceholder = 'pending'
    notice.userData.placeholderLabel = '待建'
    if (placement.kind === 'bay') {
      const pos = bayNodeWorld(placement.zone, placement.bay)
      notice.position.set(pos.x, placement.zone.y ?? 0, pos.z)
      notice.rotation.y = placement.zone.yaw
      for (const part of notice.children) part.position.z -= BAY_RECESS
    } else {
      const scene = placement.scene
      notice.position.set(scene.x, scene.y ?? 0, scene.z)
      notice.rotation.y = scene.yaw
      colliders.push({ minX: scene.x - scene.col[0], maxX: scene.x + scene.col[0], minZ: scene.z - scene.col[1], maxZ: scene.z + scene.col[1], label: 'pending:' + code })
    }
    root.add(notice)
    pendingCount += 1
  }

  for (const [code, placement] of PLACE_BY_CODE) {
    const building = byCode.get(code)
    if (!building) { addPending(code, placement); continue }
    const id = building.id
    const name = building.custom_name || building.template?.name || 'Market'
    const status = building.status
    const cat = building.template?.category ?? 'general'
    const seed = slotSeed(code)
    if (placement.kind === 'scene') {
      const scene = placement.scene
      const made = sceneNodeFor(materials, scene.kind, name, status, seed * 7 + 13)
      const node = made.group
      node.position.set(scene.x, scene.y ?? 0, scene.z)
      node.rotation.y = scene.yaw
      node.userData.buildingId = id
      node.userData.buildingStatus = status
      node.userData.templateCode = code
      node.userData.anchorKey = 'plot:' + id
      node.name = 'plot:' + id
      root.add(node)
      anchors.set('plot:' + id, sceneAnchorWorld(scene))
      colliders.push({ minX: scene.x - scene.col[0], maxX: scene.x + scene.col[0], minZ: scene.z - scene.col[1], maxZ: scene.z + scene.col[1], label: 'plot:' + id })
      // 背景挡屏：稀疏道具节点在门面中心也有实体可点，挡住背后的空地
      if (!['stage', 'pavilion', 'hermit', 'steles', 'board', 'statue', 'waiter', 'dealer'].includes(scene.kind)) {
        const bb = new GeoBuilder(materials, seed * 13 + 7)
        // 后巷背屏改成粉墙照壁：石脚 + 墙身 + 窗格 + 小瓦顶，替代原先一整块空白挡板。
        bb.add('ground', bx2(2.9, 0.36, 0.18), { pos: [0, 0.18, -1.35], color: 0x9a9488 })
        bb.add('plaster', bx2(2.8, 1.72, 0.06), { pos: [0, 1.2, -1.35], color: 0xc4b79e })
        bb.add('timber', bx2(2.92, 0.11, 0.12), { pos: [0, 2.08, -1.35], color: 0x6b4a30 })
        bb.add('timber', bx2(0.94, 0.76, 0.08), { pos: [0, 1.6, -1.29], color: 0x5a3f28 })
        bb.add('window', bx2(0.78, 0.6, 0.03), { pos: [0, 1.6, -1.24], color: 0x9c7850, groundAo: false })
        for (const sx of [-0.26, 0, 0.26]) bb.add('timber', bx2(0.035, 0.6, 0.04), { pos: [sx, 1.6, -1.22], color: 0x3c2c1f, groundAo: false })
        bb.add('timber', bx2(0.78, 0.035, 0.04), { pos: [0, 1.6, -1.21], color: 0x3c2c1f, groundAo: false })
        for (const sz of [-1, 1]) bb.add('roof', bx2(3.36, 0.07, 0.44), { pos: [0, 2.3, -1.35 + sz * 0.18], rot: [sz * 0.5, 0, 0], color: 0x4c5a6a })
        bb.add('solid', bx2(3.44, 0.1, 0.16), { pos: [0, 2.44, -1.35], color: 0x3a4c48 })
        for (const sx of [-1.42, 1.42]) bb.add('timber', cyl(0.055, 0.065, 2.1, 6), { pos: [sx, 1.05, -1.35], color: 0x5a3f28 })
        node.add(bb.build('scene-backdrop'))
      }
      addSceneDetails(colliders, node, scene.kind)
      if (made.wheel) wheelSpin = made.wheel
      if (scene.light) {
        const light = new THREE.PointLight(0xffb877, scene.light, 12, 1.9)
        light.position.set(scene.x + Math.sin(scene.yaw) * 0.4, (scene.y ?? 0) + 2.2, scene.z + Math.cos(scene.yaw) * 0.4)
        root.add(light)
        lanterns.push({ light, base: scene.light })
      }
      continue
    }
    const { zone, bay: bayDef } = placement
    const bay = buildShopBay(materials, {
      name, glyph: GLYPH_BY_CAT[cat] ?? 'Sh', status, seed: seed * 97 + 11,
      code,
      w: bayDef.w, h: zone.h,
      beam: zone.pal.beam ?? 0x6b4630, wall: zone.pal.wall ?? 0xf0e6ce,
      accent: zone.pal.accent ?? 0xc9782f, trim: zone.pal.trim ?? 0xc9a35a, roof: zone.pal.roof ?? 0x5d6f80,
      role: bayDef.role, cat,
    })
    const pos = bayNodeWorld(zone, bayDef)
    bay.position.set(pos.x, zone.y ?? 0, pos.z)
    bay.rotation.y = zone.yaw
    // 拾取根保留原街面位置以维持现有站位；可见门面统一回嵌 1.8m。
    // 不能按 zone 或材质桶分别后退，否则同一间铺子的门窗、檐口和柜台会分离。
    for (const part of bay.children) part.position.z -= BAY_RECESS
    bay.userData.buildingId = id
    bay.userData.buildingStatus = status
    bay.userData.templateCode = code
    bay.userData.anchorKey = 'plot:' + id
    bay.name = 'plot:' + id
    root.add(bay)
    anchors.set('plot:' + id, bayAnchorWorld(zone, bayDef))
  }

  // —— 街灯：沿两岸驳岸压顶石排开（不再占街心），让出整条水街 ——
  let lampIndex = 0
  let lampRow = 0
  for (let z = 40; z > -44; z -= 7.5) {
    lampRow += 1
    if (Math.abs(z - BRIDGE_Z) < BRIDGE_WIDTH / 2 + 1.2) continue
    for (const side of [-1, 1]) {
      const x = side * RIVER_HALF
      const lamp = buildStoneLantern(materials, 300 + lampIndex)
      lamp.position.set(x, 0.22, z)
      lampGroups.push(lamp)
      if (lampRow % 2 === 0) {
        const light = new THREE.PointLight(0xffbe78, 4.2, 11, 1.9)
        light.position.set(x, 2.3, z)
        root.add(light)
        lanterns.push({ light, base: 4.2 })
      }
      colliders.push({ minX: x - 0.36, maxX: x + 0.36, minZ: z - 0.36, maxZ: z + 0.36, label: 'lamp' })
      lampIndex += 1
    }
  }
  // 石灯全部按材质合并：灯 × 4 桶 → 4 个 mesh
  root.add(mergeStaticByMaterial(lampGroups, 'stone-lanterns'))

  // 桥灯落在桥栏外的压顶石上，避开望柱和悬灯。
  const lampOffset = BRIDGE_WIDTH / 2 + 0.62
  ;[-RIVER_HALF, RIVER_HALF].flatMap((x) => [[x, BRIDGE_Z - lampOffset], [x, BRIDGE_Z + lampOffset]]).forEach(([x, z], i) => {
    const post = buildBridgeLamp(materials, 8100 + i)
    post.position.set(x, 0.22, z)
    post.rotation.y = x > 0 ? 0 : Math.PI
    root.add(post)
    colliders.push({ minX: x - 0.26, maxX: x + 0.26, minZ: z - 0.26, maxZ: z + 0.26, label: 'bridge-lamp' })
    const light = new THREE.PointLight(0xffb877, 6, 12, 1.9)
    light.position.set(x + (x > 0 ? 0.55 : -0.55), 4.0, z)
    root.add(light)
    lanterns.push({ light, base: 6 })
  })

  // 摊主站在棚内，立柱与柜面给临河石板路留出至少 3m。
  // 茶戏楼南侧原茶摊改为结伴处，稍离开店面，避免碰到门楣和台阶。
  const wayfarers = new THREE.Group()
  wayfarers.name = 'wayfarers'
  wayfarers.userData.anchorKey = wayfarers.name
  root.add(wayfarers)
  const stallSpots: [number, number, number, 'wayfarers'?][] = [
    // 东岸原 9.1 的摊棚挡在药铺与医馆门面之间；移到南段院墙前，与院墙、树形成收口小场。
    [-STALL_EDGE, 36.6, Math.PI / 2], [STALL_EDGE, 30.5, -Math.PI / 2, 'wayfarers'],
    [-STALL_EDGE, 24.6, Math.PI / 2], [STALL_EDGE, -37.5, -Math.PI / 2],
    [-STALL_EDGE, 0.35, Math.PI / 2], [24.8, -52, 0],
    [-STALL_EDGE, -27.5, Math.PI / 2], [STALL_EDGE, -22.7, -Math.PI / 2],
    [-STALL_EDGE, -37.2, Math.PI / 2], [STALL_EDGE, -31.5, -Math.PI / 2],
  ]
  stallSpots.forEach(([x, z, yaw, role], i) => {
    const stall = stalls ? stalls.build(i) : buildStall(materials, 700 + i, role)
    stall.group.position.set(x, 0.05, z)
    stall.group.rotation.y = yaw
    if (role === 'wayfarers') {
      const [lx, ly, lz] = stall.lanterns[0]
      // GLB 卸载先摘下摊棚。名册是程序化部件，留在同一拾取根下供 disposeTree 回收。
      const register = buildWayfarersKit(materials, ly)
      register.position.copy(stall.group.position)
      register.quaternion.copy(stall.group.quaternion)
      wayfarers.add(stall.group, register)
      // 站在行人折返点（z=30）的南侧，避开驳岸和街灯。
      anchors.set(role, new THREE.Vector3(7.4, 0.05, z + 0.7))
      const light = new THREE.PointLight(0xffc380, 2.8, 5, 1.9)
      light.position.copy(stall.group.localToWorld(new THREE.Vector3(lx, ly, lz - 0.26)))
      root.add(light)
      lanterns.push({ light, base: light.intensity })
    } else root.add(stall.group)
    const sideYaw = Math.abs(Math.sin(yaw)) > 0.5
    const dx = sideYaw ? stall.halfDepth : stall.halfWidth
    const dz = sideYaw ? stall.halfWidth : stall.halfDepth
    colliders.push({ minX: x - dx, maxX: x + dx, minZ: z - dz, maxZ: z + dz, label: 'stall' })
  })
  // —— 人物：摊主 / 算卦 / 修士 / 行业小景人物（idle 呼吸）+ 沿街行人（walk 循环）——
  const figures: FigureSpec[] = []
  const crowdRng = new Rng(8080)
  stallSpots.forEach(([x, z, yaw, role], i) => {
    const robe = crowdRng.pick([0x6f7f8a, 0x4a5a72, 0x8a6248, 0x6f7a62])
    if (role === 'wayfarers') {
      // 站在柜沿后方，笔尖落在名册上，袍袖与案面保持间隙。
      figures.push({ x: x + 0.43, y: 0.05, z, yaw, robe: 0x32645d, gender: 'male', hat: 'cap', scale: 1.12, act: 'write' })
      return
    }
    const vx = x - Math.sin(yaw) * 0.58
    const vz = z - Math.cos(yaw) * 0.58
    // 十位摊主各有与行当相符的连续小动作：招徕、理货、扇风、记账。
    const vendorAct: NonNullable<FigureSpec['act']> = (['greet', 'tend', 'fan', 'write', 'tend', 'greet', 'fan', 'tend', 'write', 'greet'] as const)[i % 10]
    const vendorGender = i % 3 === 0 ? 'female' : i % 3 === 1 ? 'male' : 'androgynous'
    figures.push({ x: vx, z: vz, yaw, robe, gender: vendorGender, hat: i % 3 === 1 ? 'none' : 'cone', scale: 0.94 + (i % 3) * 0.025, phase: i * 0.63, act: vendorAct })
    colliders.push({ minX: vx - 0.3, maxX: vx + 0.3, minZ: vz - 0.3, maxZ: vz + 0.3, label: 'vendor' })
  })
  // 算卦摊 + 先生 + 两位求卦人
  // 算卦摊 + 先生 + 两位求卦人
  const fortune = buildFortuneTable(materials)
  fortune.position.set(-10.95, 0.05, 20)
  fortune.rotation.y = Math.PI / 2
  root.add(fortune)
  colliders.push({ minX: -11.95, maxX: -10.45, minZ: 19.35, maxZ: 20.65, label: 'fortune' })
  figures.push({ x: -11.7, z: 20, yaw: Math.PI / 2, seated: true, robe: 0x4a5a72, hat: 'cap', scale: 1.0, act: 'fan' })
  figures.push({ x: -10.08, z: 19.45, yaw: -Math.PI / 2, robe: 0x8a6248, hat: 'cone', scale: 0.92 })
  figures.push({ x: -10.1, z: 20.64, yaw: -Math.PI / 2, robe: 0x6f7a62, hat: 'none', scale: 0.9 })
  // 两位求卦人的占地（只补身体，不吞并前方通道）。
  colliders.push({ minX: -10.36, maxX: -9.80, minZ: 19.19, maxZ: 19.71, label: 'figure' })
  colliders.push({ minX: -10.4, maxX: -9.84, minZ: 20.38, maxZ: 20.9, label: 'figure' })
  // 丹房与山道入口的修士。
  figures.push({ x: 11.25, z: -18.2, yaw: -Math.PI / 2, robe: 0xb8c4c8, hat: 'none', sword: true, scale: 1.04 })
  figures.push({ x: stairX + 3.4, z: -52.1, yaw: 0.35, robe: 0xd8dcd0, hat: 'none', sword: true, scale: 1.02 })
  colliders.push({ minX: 10.95, maxX: 11.55, minZ: -18.5, maxZ: -17.9, label: 'cultivator' })
  colliders.push({ minX: stairX + 3.1, maxX: stairX + 3.7, minZ: -52.5, maxZ: -51.7, label: 'cultivator' })
  // 行业小景人物：服务生、搬运工、守卫、荷官、账房、信使、睡岗、清扫
  figures.push({ x: SCENES.tavern_waiter.x, z: SCENES.tavern_waiter.z + 1.42, yaw: Math.PI / 2, robe: 0xd8dcd0, hat: 'cap', scale: 0.96, act: 'tray' })
  figures.push({ x: -12.95, y: 0.105, z: 38.46, yaw: Math.PI / 2, robe: 0x8a6248, hat: 'cone', scale: 1.0, act: 'sweep' })
  figures.push({ x: 13.9, y: 0.105, z: -9.3, yaw: -Math.PI / 2, robe: 0x4a5a72, hat: 'cap', scale: 1.02, sword: true })
  figures.push({ x: SCENES.casino_dealer.x + 1.12, y: 0.1, z: SCENES.casino_dealer.z, yaw: -Math.PI / 2, robe: 0x8a3b2c, hat: 'cap', scale: 0.98, act: 'write' })
  // 账房立在案桌与线索板之间，留出抬手的间隙。
  figures.push({ x: -24.69, y: 0.02, z: 13.8, yaw: Math.PI / 2, robe: 0x5a6a7a, hat: 'cap', scale: 1.06, act: 'write' })
  // 信使退到柜台里侧（邮架与包裹之间），不再与信使摊中心重合、压在包裹堆上。
  figures.push({ x: SCENES.courier.x + 0.05, y: 0.1, z: SCENES.courier.z + 0.12, yaw: -Math.PI / 2, robe: 0x6f7a62, hat: 'cone', scale: 0.96 })
  // 睡岗人物靠长凳前沿坐下，背后留出卷被的位置。
  figures.push({ x: -23.75, y: 0.105, z: -37.17, yaw: Math.PI / 2, seated: true, robe: 0x4a5a72, hat: 'cap', scale: 1.0, act: 'sleep' })
  // 清扫工站到猪圈西北角，与猪、石槽拉开身位。
  figures.push({ x: SCENES.pigsty_cleaning.x + 0.45, y: 0.105, z: SCENES.pigsty_cleaning.z - 0.55, yaw: -Math.PI / 2, robe: 0x8a6248, hat: 'cone', scale: 0.95, act: 'sweep' })
  // 固定角色只补身体的占地；已在小景占地内的不重复套盒。
  for (const { x, z, scale = 1 } of figures) {
    const r = 0.28 * scale
    if (colliders.some(c => c.minX <= x - r && c.maxX >= x + r && c.minZ <= z - r && c.maxZ >= z + r)) continue
    if (Math.hypot(x - 7.4, z - 31.2) < 0.2) continue
    colliders.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, label: 'figure' })
  }
  const lane = RIVER_WALK_EDGE + 0.72
  const walkA: [number, number][] = [
    [-lane, 35], [-lane, 15.1], [-RIVER_HALF, 15.9], [0, 16.1], [RIVER_HALF, 15.8], [lane, 14.9],
    [lane, -37], [lane, 14.9], [RIVER_HALF, 15.8], [0, 16.1], [-RIVER_HALF, 15.9], [-lane, 15.1],
  ]
  figures.push({ x: walkA[0][0], z: walkA[0][1], yaw: 0, robe: 0xd8dcd0, hat: 'cone', scale: 0.98, act: 'walk', path: walkA, speed: 0.92, pauses: [6, 0, 0, 0, 0, 0, 5] })
  const walkB: [number, number][] = [[8.85, 30], [8.85, -18]]
  figures.push({ x: walkB[0][0], z: walkB[0][1], yaw: Math.PI, robe: 0x5a6a7a, hat: 'none', scale: 0.95, act: 'walk', path: walkB, speed: 0.82, pauses: [5, 0] })
  const walkC: [number, number][] = [[-21.0, 26], [-21.0, -32]]
  figures.push({ x: walkC[0][0], z: walkC[0][1], yaw: Math.PI, robe: 0x9a7a58, hat: 'cap', scale: 0.96, act: 'walk', path: walkC, speed: 0.8, pauses: [0, 6] })
  // 后巷行人走西半幅（x=20.35），避开东侧服务带与店前站位，仍离西墙 0.6m 以上
  const walkD: [number, number][] = [[20.35, 24], [20.35, -30]]
  figures.push({ x: walkD[0][0], z: walkD[0][1], yaw: Math.PI, robe: 0x6f7a62, hat: 'none', scale: 0.92, act: 'walk', path: walkD, speed: 0.84, pauses: [5, 0] })
  const crowd = buildCrowd(materials, figures)
  root.add(crowd.group)
  // 仍由 crowd 驱动骨架；柜台和掌册人共用一个世界坐标拾取根节点。
  const keeper = crowd.figures[stallSpots.findIndex(([, , , role]) => role === 'wayfarers')].root
  keeper.name = 'wayfarers-keeper'
  wayfarers.add(keeper)
  // 碰撞盒随行人节点一起移动：玩家主动走近时也会被挡住，而不是从身体里穿过。
  const walkers = crowd.figures.filter((rig) => rig.spec.act === 'walk').map((rig) => {
    const p = rig.root.position
    const collider = { minX: p.x - 0.26, maxX: p.x + 0.26, minZ: p.z - 0.26, maxZ: p.z + 0.26, label: 'walker' }
    colliders.push(collider)
    return { rig, collider }
  })

  // —— 杂物、花盆、幡旗、水井、船 ——
  // 只在开阔的巷口与南广场放独立货堆；盆栽各自选位，不再由货堆偏移复制。
  // 装饰物按实际旋转后的外包围盒落碰撞，避免穿入柜台、花盆和柴堆。
  const placeProp = (group: THREE.Group, x: number, z: number, yaw: number) => {
    group.position.set(x, 0.05, z)
    group.rotation.y = yaw
    root.add(group)
    const { min, max } = new THREE.Box3().setFromObject(group, true)
    colliders.push({ minX: min.x, maxX: max.x, minZ: min.z, maxZ: max.z, label: group.name })
  }
  placeProp(buildClutter(materials, 904), -15.2, -29.1, 0)
  placeProp(buildClutter(materials, 907), 15.4, 39.6, 0)
  placeProp(buildPlanter(materials, 952), -11.35, 16.35, 0)
  placeProp(buildPlanter(materials, 956), 11.3, 25.2, 0)

  // 幡旗：立在驳岸压顶石上（不再插在步道中间），给杆子加碰撞
  ;[[-RIVER_HALF, 30], [RIVER_HALF, 22.3], [-RIVER_HALF, -10.5], [RIVER_HALF, -23], [-RIVER_HALF, -40.5], [RIVER_HALF, -38]].forEach(([x, z], i) => {
    const banner = buildBanner(materials, i % 2 === 0 ? 0xc4443a : 0x2f7d7a, 5.4)
    banner.position.set(x, 0.22, z)
    banner.rotation.y = i * 0.8
    root.add(banner)
    colliders.push({ minX: x - 0.16, maxX: x + 0.16, minZ: z - 0.16, maxZ: z + 0.16, label: 'banner' })
  })

  // 井架立在铁匠铺南侧的搬运场旁，水井与碰撞边界从同一变换取值。
  placeProp(buildWell(materials), -16.65, 39.45, Math.PI / 2)

  // 三艘摇橹船沿岸线环绕：吃水线跟河面联动，船夫、橹和水纹都在这一组里更新。
  const fleet = buildBoatFleet(materials)
  root.add(fleet.group)

  const koi = silkFinish ? buildTideKoi() : null
  if (koi) {
    root.add(koi.group)
    disposables.push(koi)
  }

  // —— 花木 ——
  const treeRng = new Rng(31337)
  const spots: TreeSpot[] = []
  // 街树要按树冠而不是树干留净空。窄缝改放盆栽，树阵落在两端和横街外侧。
  const streetTrees: [number, number, number, TreeSpot['kind']][] = [
    [-11, -4.95, 0.46, 'peach'],
    // 原 10.95/17.6 的樱树盖住医馆南端与戏台左角，移到南段两摊之间为院墙添一层花影。
    [11.75, -34.5, 0.52, 'pink'], [11.4, -25.7, 0.53, 'peach'],
    [-18.6, 41, 0.77, 'white'], [14.8, 35.5, 0.9, 'pink'],
  ]
  for (const [x, z, scale, kind] of streetTrees) {
    spots.push({ x, y: 0.05, z, scale, rot: treeRng.range(0, 6.28), kind })
    colliders.push({ minX: x - 0.27, maxX: x + 0.27, minZ: z - 0.27, maxZ: z + 0.27, label: 'tree' })
  }
  // 岸边小树错开桥灯和幡旗。
  // 原先四株树根在驳岸压顶石内，叶片还会遮住桥灯；岸边改用远景树与灯笼收口，驳岸保持净线。
  // 北口栏外溪畔林地 + 南墙外树影：给两端收口做背景，不再是大片空草地
  const northGarden: [number, number, TreeSpot['kind']][] = [
    [-10.6, -63.5, 'pink'], [-16.5, -68.5, 'white'], [-27.5, -62.5, 'pine'], [-11.5, -72.5, 'bamboo'],
    [-26.6, -59.6, 'pine'], [-16.4, -60.6, 'pine'], [-15.0, -65.6, 'pink'], [-28.2, -66.2, 'white'],
    [10.6, -62.5, 'pink'], [16.5, -67, 'white'], [23.5, -63, 'pine'], [26.5, -71, 'pink'], [11.5, -73.5, 'bamboo'], [19, -74, 'pine'],
  ]
  const southGrove: [number, number, TreeSpot['kind']][] = [
    [-12, 47.6, 'pink'], [-19.5, 49.6, 'white'], [-27.5, 48, 'pine'], [-14, 52.2, 'bamboo'], [-23.5, 53.2, 'pink'],
    [12, 47.6, 'pink'], [19.5, 49.6, 'white'], [27.5, 48, 'pine'], [14, 52.2, 'bamboo'], [23.5, 53.2, 'pink'],
  ]
  for (const [x, z, kind] of northGarden) {
    // 山坡上的树往下埋 0.3m，避免树干下坡侧悬空
    const y = Math.max(0, valleyHeight(x / VALLEY_SCALE.x, z / VALLEY_SCALE.z) * VALLEY_SCALE.y - 0.3)
    spots.push({ x, y, z, scale: treeRng.range(0.85, 1.1), rot: treeRng.range(0, 6.28), kind })
  }
  for (const [x, z, kind] of southGrove) {
    spots.push({ x, y: 0, z, scale: treeRng.range(0.85, 1.1), rot: treeRng.range(0, 6.28), kind })
  }
  for (let i = 0; i < 330; i += 1) {
    const x = (treeRng.float() - 0.5) * 2 * 190
    const z = (treeRng.float() - 0.5) * 2 * 210 - 24
    if (Math.abs(x) < 46 && z > -50 && z < 50) continue
    // 山门和塔台都在缩放后的山谷内，野树不能在山阶上随机长出。
    if (Math.abs(x * VALLEY_SCALE.x - stairX) <= padHalfX + 1 && z * VALLEY_SCALE.z >= padCz - padHalfZ && z * VALLEY_SCALE.z <= NORTH_RAIL_Z) continue
    const floor = valley.forestFloor(x, z)
    if (floor === null) continue
    const y = floor * VALLEY_SCALE.y - 0.12
    if (y > 96) continue
    const far = Math.abs(x) > 62 || z < -70
    const kind: TreeSpot['kind'] = far
      ? treeRng.chance(0.8) ? 'pine' : 'bamboo'
      : treeRng.chance(0.45) ? 'pine' : treeRng.chance(0.5) ? 'bamboo' : treeRng.chance(0.5) ? 'pink' : 'white'
    spots.push({ x: x * VALLEY_SCALE.x, y, z: z * VALLEY_SCALE.z, scale: far ? treeRng.range(0.55, 0.74) : treeRng.range(0.85, 1.18), rot: treeRng.range(0, 6.28), kind })
  }
  ;[-20, -30, 18, 30].forEach((z, i) => {
    for (const side of [-1, 1]) {
      spots.push({ x: side * 35.5, y: TERRACE_Y, z, scale: treeRng.range(0.85, 1.05), rot: i + side, kind: i % 2 === 0 ? 'pink' : 'peach' })
      colliders.push({ minX: side * 35.5 - 0.35, maxX: side * 35.5 + 0.35, minZ: z - 0.35, maxZ: z + 0.35, label: 'tree' })
    }
  })
  const grove = buildGrove(materials, spots)
  root.add(grove.group)

  // 灯位已全部落位；静态辐照度由铺装持有，动态火花单独释放。
  const glow = silkFinish ? buildGlowPools(root, materials) : null
  if (glow) {
    root.add(glow.sparks)
    disposables.push(glow)
  }

  // —— 未登记实例：不绑任何既有槽位，放在专用告示架；先南侧西岸，再逐格避障 ——
  let unregisteredPlaced = 0
  {
    const lots: { x: number; z: number }[] = []
    // 后巷优先，台地为额外模板留足公告位；不占原东岸院落位置。
    for (let z = 40.4; z >= -42; z -= 3.9) {
      for (const x of [-24.8, -28.4, 24.8, 28.4, -40, 40]) lots.push({ x, z })
    }
    const width = 3.1, depth = 0.86, margin = 0.35
    for (const b of unregistered) {
      const at = lots.find(({ x, z }) => {
        const minX = x - depth / 2, maxX = x + depth / 2, minZ = z - width / 2, maxZ = z + width / 2
        if (minX < -TOWN_X + 1 || maxX > TOWN_X - 1 || minZ < -TOWN_Z + 1 || maxZ > TOWN_Z - 1) return false
        const ax = x + (x > 0 ? -1 : 1) * 1.28
        if (colliders.some((c) => ax > c.minX - 0.45 && ax < c.maxX + 0.45 && z > c.minZ - 0.45 && z < c.maxZ + 0.45)) return false
        return !colliders.some((c) => minX < c.maxX + margin && maxX > c.minX - margin && minZ < c.maxZ + margin && maxZ > c.minZ - margin)
      })
      if (!at) throw new Error('No visible annex space for unregistered building ' + b.id)
      lots.splice(lots.indexOf(at), 1)
      const notice = buildPlotNotice(materials, '未登记建筑', width, 2.5, 2.85)
      notice.name = 'plot:' + b.id
      const facing = at.x > 0 ? -1 : 1
      const floorY = Math.abs(at.x) > 30.55 ? TERRACE_Y : 0
      notice.position.set(at.x, floorY, at.z)
      notice.rotation.y = facing * WEST
      notice.userData.buildingId = b.id
      notice.userData.buildingStatus = b.status
      notice.userData.templateCode = slotCodeForTemplate(b.template)
      notice.userData.registration = 'unregistered'
      notice.userData.marketPlaceholder = 'unregistered'
      notice.userData.placeholderLabel = '未登记建筑'
      notice.userData.anchorKey = 'plot:' + b.id
      root.add(notice)
      anchors.set('plot:' + b.id, new THREE.Vector3(at.x + facing * 1.28, floorY + 0.05, at.z))
      colliders.push({ minX: at.x - depth / 2, maxX: at.x + depth / 2, minZ: at.z - width / 2, maxZ: at.z + width / 2, label: 'unregistered:' + b.id })
      unregisteredPlaced += 1
    }
  }


  // 宿舍院落删除后的东岸留白只用无招牌、无 buildingId 的装饰院墙收口，不绑定任何槽位。
  {
    const wall = new GeoBuilder(materials, 20261224)
    wall.add('plaster', bx2(0.28, 2.1, 8.6), { pos: [16, 1.05, -38], color: 0xd2c7b0 })
    wall.add('roof', bx2(0.52, 0.16, 8.9), { pos: [16, 2.16, -38], color: 0x5d6f80 })
    wall.add('ground', bx2(0.56, 0.18, 8.9), { pos: [16, 0.09, -38], color: 0x8e887b })
    root.add(wall.build('east-courtyard-wall'))
    colliders.push({ minX: 15.78, maxX: 16.22, minZ: -42.45, maxZ: -33.55, label: 'courtyard-wall' })
  }

  // 倒影代理：所有桥/塔/灯都已入 root，再一次性烘焙
  water.prepare(root)
  let lastLowQuality = false

  const groundAt = (x: number, z: number) => {
    void 0
    if (Math.abs(x) < BRIDGE_HALF && Math.abs(z - BRIDGE_Z) < BRIDGE_WIDTH / 2) {
      return 0.05 + bridgeHeight(x, BRIDGE_SPAN)
    }
    if (z <= NORTH_RAIL_Z) return stairHeight(z)
    for (const st of TERRACE_STAIRS) {
      const along = st.side * x
      if (along >= TERRACE.foot && Math.abs(z - st.z) <= TERRACE.halfWidth) {
        const t = clamp((along - TERRACE.foot) / (TERRACE.top - TERRACE.foot), 0, 1)
        return lerp(0.05, TERRACE_Y, t)
      }
    }
    if (Math.abs(x) > 30.55 && z >= -TOWN_Z && z <= TOWN_Z) return TERRACE_Y
    return 0.05
  }

  const smokeWind = new THREE.Vector2(0.45, -0.22)
  const smokeTint = new THREE.Color(1, 1, 1)
  const update: MarketWorld['update'] = (time, env, player) => {
    if (env.isLowQuality !== lastLowQuality) {
      lastLowQuality = env.isLowQuality
      water.setQuality(lastLowQuality)
      smoke?.setLowQuality(lastLowQuality)
    }
    const state = env.waterState
    stalls?.update(state.lantern)
    water.update(time, state.sunDir, state.sunColor, state.skyMid, state.deep, state.shallow, state.glow as THREE.Color | undefined)
    valley.update(time, env.fogColor, state)
    grove.update(time)
    fleet.update(time)
    koi?.update(time, state.lantern, env.isLowQuality, player)
    crowd.update(time, groundAt, player)
    for (const { rig, collider } of walkers) {
      const p = rig.root.position
      collider.minX = p.x - 0.26; collider.maxX = p.x + 0.26
      collider.minZ = p.z - 0.26; collider.maxZ = p.z + 0.26
    }
    if (wheelSpin) wheelSpin.rotation.z = time * 0.55
    glow?.update(time, state.lantern, env.isLowQuality)
    if (smoke) {
      const fog = env.fogColor
      const nightK = clamp((state.lantern - 0.35) / 1.15, 0, 1)
      smokeTint.setRGB(
        lerp(fog.r, 1, 0.52) * lerp(1.04, 0.62, nightK),
        lerp(fog.g, 0.99, 0.52) * lerp(1.02, 0.65, nightK),
        lerp(fog.b, 0.97, 0.52) * lerp(0.99, 0.76, nightK),
      )
      smokeWind.set(0.45 + Math.sin(time * 0.07) * 0.3, -0.22 + Math.cos(time * 0.05) * 0.2)
      smoke.update(time, smokeWind, smokeTint)
    }
  }

  const disposeWorld = () => {
    disposeJadeBridge(jadeBridge)
    stalls?.dispose()
    for (const d of disposables) d.dispose()
    disposeMaterials(materials, textures)
    const treeDispose = grove.group.userData.dispose as (() => void) | undefined
    treeDispose?.()
  }

  const stats: MarketWorld['stats'] = {
    meshes: 0, triangles: 0, assets: byCode.size + unregisteredPlaced, slots: PLACE_BY_CODE.size,
    pending: pendingCount, unregistered: unregisteredPlaced, duplicatesSkipped, invalidInstances, dormitoriesExcluded,
  }
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    stats.meshes += 1
    const geo = mesh.geometry as THREE.BufferGeometry
    const index = geo.getIndex()
    const posAttr = geo.getAttribute('position')
    stats.triangles += index ? index.count / 3 : posAttr ? posAttr.count / 3 : 0
  })
  stats.triangles = Math.round(stats.triangles)

  return {
    root,
    seatNodes: new Map(),
    anchorPoints: anchors,
    lanterns: [],
    hearthLight: null,
    lanternLights: [],
    stats,
    colliders,
    materials,
    textures,
    lanternBindings: lanterns,
    spawn: townLayout.spawn,
    bounds: townLayout.bounds,
    groundAt,
    crowd,
    canopies: spots.filter((s) => s.kind === 'pink' || s.kind === 'white' || s.kind === 'peach').map((s): CanopySpec => [s.x, s.y + 4.5 * s.scale, s.z, 2.4 * s.scale]),
    update,
    disposeWorld,
  }
}

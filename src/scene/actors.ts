import * as THREE from 'three'
import type { SeatSnapshot } from '../types'
import { appearanceOf, realmGlow, type Look } from '../data/appearance'
import { cloneLoaded } from '../three/loader'
import { dressActor } from './actor-rig'

export interface ActorHandle {
  group: THREE.Group
  halo: THREE.Object3D
  seatKey: string
  adventurerId: number
  /** 洞府卧床剪影为静态物件，不需要推进。 */
  update?(t: number): void
}

export type SeatedActor = ActorHandle & { update: ReturnType<typeof dressActor>['update'] }
export type StoryActor = THREE.Group & {
  update: ReturnType<typeof dressActor>['update']
  lantern?: { light: THREE.PointLight; base: number; group: THREE.Group; arm: THREE.Object3D; elbow: THREE.Object3D }
}

/** 保留 Group 接口；过场另外传入行进路程以驱动落脚。传 lantern 时右手提一盏纸灯。 */
export function buildStandingStoryActor(name: string, look: Look, options: { lantern?: boolean } = {}): StoryActor | null {
  const key = `SM_adventurer_${look.gender === 'Female' ? 'female' : 'male'}_stand_L0`
  const body = cloneLoaded(key)
  if (!body) return null
  const { group, update } = dressActor(body, name, look)
  group.name = `story-actor:${name}`
  const lantern = options.lantern ? hangLantern(group) : undefined
  return Object.assign(group, { update, lantern })
}

/** 手提纸灯：竹骨、暖黄纸罩、下垂流苏与一盏随灯移动的点光源，挂在右前臂上随步伐轻晃。 */
function hangLantern(group: THREE.Group) {
  const elbow = group.getObjectByName('elbow:1')
  const arm = group.getObjectByName('arm:1')
  const anchor = elbow?.userData.hand as [number, number, number] | undefined
  if (!elbow || !arm || !anchor) return undefined
  const lantern = new THREE.Group()
  lantern.name = 'hand-lantern'
  lantern.position.set(anchor[0], anchor[1] - 0.045, anchor[2])
  const frame = new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.7, metalness: 0.15 })
  const paper = new THREE.MeshStandardMaterial({ color: 0xffd591, emissive: 0xffa94e, emissiveIntensity: 1.45, roughness: 0.62 })
  const tassel = new THREE.MeshStandardMaterial({ color: 0xb5452f, roughness: 0.8 })
  const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.055, 5), frame)
  hook.position.y = -0.027
  const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.042, 0.016, 10), frame)
  capTop.position.y = -0.062
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.11, 12, 1, true), paper)
  body.position.y = -0.126
  const rib = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.0035, 4, 12), frame)
  rib.rotation.x = Math.PI / 2
  rib.position.y = -0.126
  const capBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.028, 0.014, 10), frame)
  capBottom.position.y = -0.188
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.003, 0.07, 5), tassel)
  tail.position.y = -0.23
  lantern.add(hook, capTop, body, rib, capBottom, tail)
  const light = new THREE.PointLight(0xffb066, 3.4, 4.6, 2)
  light.position.y = -0.125
  lantern.add(light)
  elbow.add(lantern)
  return { light, base: 3.4, group: lantern, arm, elbow }
}

export function buildActor(seat: SeatSnapshot, options: { seatY: number } = { seatY: 0.46 }): SeatedActor | null {
  const adv = seat.adventurer
  if (!adv) return null
  const look = adv.appearance ?? appearanceOf(adv.name)
  const key = `SM_adventurer_${look.gender === 'Female' ? 'female' : 'male'}_seated_L0`
  const body = cloneLoaded(key)
  if (!body) return null
  const { group, update } = dressActor(body, adv.name, look, options.seatY)
  group.name = `actor:${seat.seat_key}`

  // 境界光晕：炼气微弱、金丹最亮（只影响观感，不影响任何数值）
  const glow = realmGlow(look.realm)
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.34, 0.44, 24),
    new THREE.MeshBasicMaterial({ color: look.robeColor, transparent: true, opacity: 0.16 + glow * 0.34, side: THREE.DoubleSide }),
  )
  halo.rotation.x = -Math.PI / 2
  // 坐姿原点在坐面，光晕要落回地面
  halo.position.y = -options.seatY + 0.02
  group.add(halo)

  if (adv.is_mine) {
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 4), new THREE.MeshBasicMaterial({ color: 0x63e0c0 }))
    marker.position.y = 0.9
    marker.rotation.x = Math.PI
    group.add(marker)
  }

  group.userData = { seatKey: seat.seat_key, adventurerId: adv.id, realm: look.realm }
  return { group, halo, update, seatKey: seat.seat_key, adventurerId: adv.id }
}

// 酒杯：按酒的 key 粗略映射到杯型与液体色（道具级小件，后续可换 .glb）
export function buildDrinkProp(drinkKey: string): THREE.Group {
  const group = new THREE.Group()
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xbcd6d2, transparent: true, opacity: 0.55, roughness: 0.15, flatShading: true })
  const liquidMat = new THREE.MeshStandardMaterial({
    color: drinkColor(drinkKey),
    emissive: drinkColor(drinkKey),
    emissiveIntensity: 0.28,
    roughness: 0.3,
    flatShading: true,
  })
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.15, 7), glassMat)
  cup.position.y = 0.075
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.05, 0.1, 7), liquidMat)
  liquid.position.y = 0.06
  group.add(cup, liquid)
  return group
}

export function buildFoodProp(foodKey: string): THREE.Group {
  const group = new THREE.Group()
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.7, flatShading: true })
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.02, 9), plateMat)
  plate.position.y = 0.01
  const dish = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.085, 0),
    new THREE.MeshStandardMaterial({ color: foodColor(foodKey), roughness: 0.75, flatShading: true }),
  )
  dish.position.y = 0.06
  group.add(plate, dish)
  return group
}

function drinkColor(key: string): number {
  if (key.includes('milk')) return 0xf0e6cf
  if (key.includes('juice') || key.includes('lemon') || key.includes('cider')) return 0xe8b34a
  if (key.includes('sake') || key.includes('sakura')) return 0xe4c6d4
  if (key.includes('ice') || key.includes('frost')) return 0x9fd8e6
  if (key.includes('abyss')) return 0x2a2a4a
  if (key.includes('dragon') || key.includes('flame') || key.includes('ember')) return 0xd05a2a
  if (key.includes('gold') || key.includes('amber') || key.includes('brandy')) return 0xd99a34
  if (key.includes('ale') || key.includes('stout') || key.includes('beer')) return 0x8a5a24
  if (key.includes('wine') || key.includes('mead') || key.includes('nectar')) return 0x8e2f44
  return 0xa8763c
}

function foodColor(key: string): number {
  if (key.includes('soup') || key.includes('rice')) return 0xb98a4a
  if (key.includes('dumpling')) return 0xe6dcc6
  if (key.includes('chicken')) return 0xb4702e
  if (key.includes('pudding') || key.includes('souffle') || key.includes('crepe')) return 0xe0b464
  return 0xcfa96a
}

// 环境猫：后端默认关闭该功能，这里只做彩蛋（低模多面体，后续可换 .glb）
export function buildCat(hue: number): THREE.Group {
  const group = new THREE.Group()
  const fur = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue / 360, 0.35, 0.62), flatShading: true, roughness: 0.95 })
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), fur)
  body.scale.set(1, 0.72, 1.35)
  body.position.y = 0.12
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 0), fur)
  head.position.set(0, 0.22, 0.18)
  const earL = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.09, 4), fur)
  earL.position.set(-0.06, 0.31, 0.16)
  const earR = earL.clone()
  earR.position.x = 0.06
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.014, 0.34, 4), fur)
  tail.position.set(0, 0.2, -0.24)
  tail.rotation.x = -0.7
  group.add(body, head, earL, earR, tail)
  group.userData.isCat = true
  return group
}

import * as THREE from 'three'
import { VenueBase, createCloudSea, mergeObjectGroups, refreshHallStats, disposeVenueObject, type VenueContext, type VenueMood } from './common'
import { cloneLoaded } from '../../three/loader'
import { createRadialDecal, type Halo } from './details'
import type { SeatSnapshot } from '../../types'
import type { SeatPlacement } from '../../data/placement'
import type { ActorHandle } from '../actors'

/** 山腹洞廊：青灰岩壁、暖黄门灯、尽头月洞云海；床有人只放静卧剪影与鞋履。 */
export class DormVenue extends VenueBase {
  private readonly cloud: ReturnType<typeof createCloudSea>
  private readonly corridorLights: THREE.PointLight[] = []
  private readonly nicheLights: THREE.PointLight[] = []
  private readonly moonShaft: THREE.SpotLight
  private readonly curtains: { node: THREE.Object3D; phase: number }[] = []
  private sleeperBatch: THREE.Group | null = null
  private occupancy = ''

  constructor(ctx: VenueContext) {
    super(ctx, 'dorm')
    // GLB 月洞是实心同心圆，景片紧贴内缘；保留外侧铜圈和青岩。
    this.cloud = createCloudSea(2.55, 2.55)
    this.cloud.mesh.name = 'dorm-moon-window'
    this.cloud.mesh.position.set(0, 2.05, -6.702)
    const lanterns = ctx.layout.props.filter(p => p.asset === 'SM_dorm_lantern_L0')
    this.addHalos([
      ...lanterns.map<Halo>(({ pos: [x, y, z] }) => ({ pos: [x, y - 0.417, z], size: 1.62, color: 0xffbc70 })),
      ...ctx.layout.props.filter(p => p.asset === 'SM_dorm_niche_L0').map<Halo>(({ pos: [x, y, z] }) =>
        ({ pos: [x - Math.sign(x) * 0.14, y - 0.08, z + Math.sign(x) * 0.25], size: 0.87, color: 0xffd497 })),
      { pos: [0, 2.05, -6.66], size: 4.5, color: 0xb6e6ff, power: 0.43 },
    ])
    const reflection = createRadialDecal(0x8abfe3, 3.1, 5.6, 0.26)
    reflection.position.set(0, 0.057, -4.54); this.addDecor(reflection, true)
    this.root.add(this.cloud.mesh)
    this.animateShader(this.cloud.material)
    // 六盏吊灯但只给四处真实点光：在狭长洞廊里形成疏密相间的暖光池。
    const zs = [-2.55, 0.22, 2.98, 8.52]
    for (const z of zs) this.corridorLights.push(this.addPointLight(0xffc477, 22, 5.8, 1.85, [0, 3.0, z], 0.06))
    // 四处洞室壁龛暖灯，照亮床榻和帘帐（不是全廊均匀补光）。
    for (const [x, z] of [[6.2, -5.32], [-6.2, -2.55], [6.2, 0.22], [-6.2, 5.75]] as [number, number][]) {
      this.nicheLights.push(this.addPointLight(0xffcf8f, 12, 5.0, 1.8, [x, 1.65, z], 0.07))
    }
    this.moonShaft = new THREE.SpotLight(0xaed9e6, 24, 19, 0.48, 0.72, 1.4)
    this.moonShaft.position.set(0, 2.5, -6.35)
    this.moonShaft.target.position.set(0, 0.35, 3.0)
    this.moonShaft.castShadow = false
    this.root.add(this.moonShaft, this.moonShaft.target)
    this.addDrift({ count: 90, center: [0, 0.45, 1.5], spreadX: 3.1, height: 2.7, spreadZ: 14.6, color: 0xbcdce4, size: 0.04, speed: 0.013, drift: 0.35, opacity: 0.25 })
    this.addDrift({ count: 36, center: [0, 0.45, -4.6], spreadX: 2.7, height: 2.8, spreadZ: 4.2, color: 0xb5e1ed, size: 0.06, speed: 0.02, drift: 0.45, opacity: 0.34, additive: true })
    let phase = 0
    ctx.hall.root.traverse((obj) => {
      if (obj.name.startsWith('SM_dorm_curtain')) this.curtains.push({ node: obj, phase: phase++ * 1.37 })
    })
    this.mergeScenery((o) => o.name.startsWith('SM_dorm_curtain'))
    refreshHallStats(ctx.hall)
    this.updaters.push((t) => {
      for (const c of this.curtains) c.node.rotation.z = Math.sin(t * 0.52 + c.phase) * 0.015
    })
    this.applyMood('afternoon')
  }

  applyMood(mood: VenueMood) {
    const day = mood === 'afternoon'
    this.setMoodFog(day ? 0x0c1a21 : 0x071117, day ? 0x1b3742 : 0x0d202b, day ? 8 : 6, day ? 34 : 28, day ? 1.08 : 1.01)
    if (day) {
      this.setBaseLights({ ambientColor: 0x809da9, ambientIntensity: 0.58, hemiSky: 0xb8d5dc, hemiGround: 0x2a3e46, hemiIntensity: 0.70, moonColor: 0xcce5eb, moonIntensity: 1.05, moonPos: [-2, 8, -6], fillColor: 0x8bb8c8, fillIntensity: 0.30, fillPos: [0, 4, 6] })
      this.cloud.material.uniforms.uSkyTop.value.setHex(0x315e7b); this.cloud.material.uniforms.uSkyLow.value.setHex(0xc1dfd8)
      this.cloud.material.uniforms.uCloud.value.setHex(0xf1f6ee); this.cloud.material.uniforms.uShade.value.setHex(0x83aeb4); this.cloud.material.uniforms.uMountain.value.setHex(0x396b77)
      this.cloud.material.uniforms.uMoon.value.setHex(0xfff0c9); this.cloud.material.uniforms.uGlow.value = 0.55
    } else {
      this.setBaseLights({ ambientColor: 0x344f62, ambientIntensity: 0.40, hemiSky: 0x6a8eac, hemiGround: 0x162a32, hemiIntensity: 0.52, moonColor: 0x9ac1df, moonIntensity: 0.80, moonPos: [-2, 7, -6], fillColor: 0x263c50, fillIntensity: 0.14, fillPos: [0, 4, 6] })
      this.cloud.material.uniforms.uSkyTop.value.setHex(0x0a1f39); this.cloud.material.uniforms.uSkyLow.value.setHex(0x24445f)
      this.cloud.material.uniforms.uCloud.value.setHex(0xb9d4df); this.cloud.material.uniforms.uShade.value.setHex(0x3c607c); this.cloud.material.uniforms.uMountain.value.setHex(0x1e4258)
      this.cloud.material.uniforms.uMoon.value.setHex(0xd7e8fa); this.cloud.material.uniforms.uGlow.value = 0.40
    }
    this.corridorLights.forEach((light, i) => { const v = day ? 13 : 19; light.intensity = v; this.lights[i].base = v })
    this.nicheLights.forEach((light, i) => { const v = day ? 11 : 15; light.intensity = v; this.lights[4 + i].base = v })
    this.moonShaft.intensity = day ? 30 : 18
  }

  setQuality(low: boolean) {
    super.setQuality(low)
    this.corridorLights.forEach((light, i) => { light.visible = !low || i < 2 })
    this.nicheLights.forEach((light, i) => { light.visible = !low || i < 2 })
  }

  /** 将已占用床铺的静卧剪影按材质合批；原 group 留作拾取代理。 */
  refreshOccupants(groups: THREE.Object3D[]) {
    const signature = groups.map(g => g.uuid).join(':')
    if (this.occupancy === signature) return
    this.occupancy = signature
    if (this.sleeperBatch) {
      this.root.remove(this.sleeperBatch)
      disposeVenueObject(this.sleeperBatch)
      this.sleeperBatch = null
    }
    if (!groups.length) return
    this.sleeperBatch = mergeObjectGroups(groups)
    this.sleeperBatch.name = 'dorm-occupants-batch'
    this.root.add(this.sleeperBatch)
    for (const group of groups) group.visible = false
  }

  /** 只读床位占用：有人 → 静卧剪影 + 床前布履；空床保持原样，不生成坐姿角色。 */
  buildOccupant(seat: SeatSnapshot, _place: SeatPlacement): ActorHandle | null {
    if (!seat.adventurer) return null
    const sleeper = cloneLoaded('SM_dorm_sleeper_L0')
    if (!sleeper) throw new Error('Missing preloaded dorm silhouette')
    const group = new THREE.Group()
    group.name = `sleeper:${seat.seat_key}`
    group.userData = { floorAnchored: true, sleeper: true, seatKey: seat.seat_key, adventurerId: seat.adventurer.id }
    sleeper.position.set(0, 0.505, 0)
    sleeper.rotation.y = 0.04
    group.add(sleeper)
    const shoes = cloneLoaded('SM_dorm_shoes_L0')
    if (shoes) { shoes.position.set(0.68, 0, Math.sign((this.ctx.layout.anchors[_place.tableKey!][2] - _place.pos[2]) * Math.cos(_place.yaw) || 1) * 0.69); shoes.rotation.y = 0.08; group.add(shoes) }
    const halo = new THREE.Object3D()
    halo.visible = false
    group.add(halo)
    return { group, halo, seatKey: seat.seat_key, adventurerId: seat.adventurer.id }
  }
}

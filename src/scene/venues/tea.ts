import * as THREE from 'three'
import { VenueBase, createWaterMesh, refreshHallStats, type VenueContext, type VenueMood } from './common'
import { createSign, DetailBatch, type Halo } from './details'

/** 云梦茶寮：白昼通透、竹青纸白；临水水渠 + 窗景 + 茶烟 + 帘影。 */
export class TeaVenue extends VenueBase {
  private readonly rillMat: THREE.ShaderMaterial
  private readonly swayers: { node: THREE.Object3D; kind: 'lantern' | 'blind'; phase: number }[] = []
  private readonly counterLight: THREE.PointLight
  private readonly windowLight: THREE.PointLight
  private readonly rillLight: THREE.PointLight
  private readonly centerLight: THREE.PointLight
  private readonly frontLight: THREE.PointLight

  constructor(ctx: VenueContext) {
    super(ctx, 'tea_house')
    const water = createWaterMesh(1.62, 8.74, { deep: 0x185c63, shallow: 0x8acfba, foam: 0xe6f4e7, warm: 0xffd692, opacity: 0.88, glow: 0.62, warmShift: -0.18 })
    water.mesh.position.set(10.5, 0.221, 0)
    this.addWater(water.mesh)
    this.rillMat = water.material
    const sign = createSign('Clouddream Teahouse', 'Mistridge Green  ·  Lotus Oolong  ·  Osmanthus Pu’er', 2.94, 0.94)
    sign.position.set(-8.5, 3.09, -6.88)
    this.addDecor(sign)
    this.addHalos([
      ...ctx.layout.props.filter(p => p.asset === 'SM_tea_lantern_L0').map<Halo>(({ pos: [x, y, z] }) =>
        ({ pos: [x, y - 0.51, z], size: 2.1, color: 0xffc787 })),
      { pos: [0, 2.85, -6.92], size: 4.3, color: 0xb3eade, power: 0.24 },
    ])
    // 窗外近竹掩映远山，叶片绕枝梢缓摆，室内不占走道。
    const leaves = new DetailBatch()
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
      const x = side * (1.06 + i * 0.51), y = 3.89 + 0.31 * Math.sin(i * 2 + side)
      leaves.rod(0x405e43, 0.024, [x + side * 0.53, 4.46, 0], [x, y, 0])
      for (let k = -2; k <= 2; k++) {
        const a = k * 0.55 - 0.48 * side
        leaves.add(new THREE.OctahedronGeometry(1), k % 2 ? 0x356558 : 0x598d69,
          [x + Math.sin(a) * 0.25, y - Math.cos(a) * 0.25, k * 0.009], [0.17, 0, a], [0.061, 0.29, 0.017])
      }
    }
    const bamboo = leaves.build('tea-window-bamboo')
    bamboo.position.z = -7.17; this.addDecor(bamboo, true)
    this.updaters.push(t => { bamboo.position.x = Math.sin(t * 0.6) * 0.046 })
    this.animateShader(water.material)
    this.counterLight = this.addPointLight(0xffcb80, 34, 9.5, 1.8, [-8.5, 2.1, -5.0], 0.04)
    this.windowLight = this.addPointLight(0xc7eee1, 22, 11, 1.8, [0, 2.5, -5.4], 0.02)
    this.rillLight = this.addPointLight(0x7ce3d1, 18, 8, 1.8, [10.3, 0.85, 0], 0.04)
    this.centerLight = this.addPointLight(0xffc47b, 24, 10, 1.8, [0, 3.3, -0.2], 0.05)
    this.frontLight = this.addPointLight(0xffc47b, 16, 10, 1.8, [0, 3.3, 7.6], 0.05)
    this.addDrift({ count: 70, center: [0, 0.8, -2.4], spreadX: 19, height: 3.4, spreadZ: 6.5, color: 0xfff1cb, size: 0.04, speed: 0.015, drift: 0.45, opacity: 0.32, additive: true })
    this.addDrift({ count: 28, center: [-7.8, 1.27, -5.75], spreadX: 0.16, height: 1.05, spreadZ: 0.14, color: 0xe5f0e9, size: 0.26, speed: 0.11, drift: 0.18, opacity: 0.18 })
    const pots = ctx.layout.props.filter(p => p.asset === 'SM_tea_set_L0').map(p => p.pos)
    this.addDrift({ count: pots.length * 9, center: [0, 0.81, 0], sites: pots, spreadX: 0.10, height: 0.61, spreadZ: 0.10,
      color: 0xf4ffee, size: 0.19, speed: 0.21, drift: 0.093, opacity: 0.17 })
    this.addDrift({ count: 12, center: [0, 0.8, -6.5], spreadX: 0.35, height: 0.9, spreadZ: 0.35, color: 0xe7f1ea, size: 0.18, speed: 0.12, drift: 0.12, opacity: 0.14 })
    let phase = 0
    ctx.hall.root.traverse((obj) => {
      if (obj.name === 'SM_tea_lantern_L0') { this.swayers.push({ node: obj, kind: 'lantern', phase: phase++ * 1.7 }); return }
      if (obj.name === 'SM_tea_blind_L0') this.swayers.push({ node: obj, kind: 'blind', phase: phase++ * 1.31 })
    })
    this.mergeScenery((o) => o.name === 'SM_tea_lantern_L0' || o.name === 'SM_tea_blind_L0')
    refreshHallStats(ctx.hall)
    this.updaters.push((t) => {
      for (const s of this.swayers) {
        if (s.kind === 'lantern') s.node.rotation.z = Math.sin(t * 0.65 + s.phase) * 0.028
        else s.node.rotation.x = Math.sin(t * 0.42 + s.phase) * 0.014
      }
    })
    this.applyMood('afternoon')
  }

  applyMood(mood: VenueMood) {
    const day = mood === 'afternoon'
    this.setMoodFog(day ? 0x9dc4bd : 0x091b23, day ? 0xa7c9c0 : 0x15313b, day ? 24 : 13, day ? 62 : 38, day ? 1.10 : 1.07)
    if (day) {
      this.setBaseLights({ ambientColor: 0xb8cfc5, ambientIntensity: 0.68, hemiSky: 0xd9eee8, hemiGround: 0x5b614b, hemiIntensity: 0.9, moonColor: 0xfff1d2, moonIntensity: 2.05, moonPos: [-8, 11, 7], fillColor: 0x9cd6c8, fillIntensity: 0.5, fillPos: [8, 6, -3] })
    } else {
      this.setBaseLights({ ambientColor: 0x3b5a6b, ambientIntensity: 0.42, hemiSky: 0x658ba3, hemiGround: 0x202b2d, hemiIntensity: 0.55, moonColor: 0x8fbcdd, moonIntensity: 0.82, moonPos: [-6, 11, -1], fillColor: 0xffc36e, fillIntensity: 0.25, fillPos: [6, 4, 4] })
    }
    const set = (light: THREE.PointLight, idx: number, v: number) => { light.intensity = v; this.lights[idx].base = v }
    set(this.counterLight, 0, day ? 28 : 52)
    set(this.windowLight, 1, day ? 18 : 9)
    set(this.rillLight, 2, day ? 15 : 30)
    set(this.centerLight, 3, day ? 20 : 42)
    set(this.frontLight, 4, day ? 14 : 32)
    this.rillMat.uniforms.uGlow.value = day ? 0.58 : 0.92
  }

  setQuality(low: boolean) {
    super.setQuality(low)
    this.frontLight.visible = !low
  }
}

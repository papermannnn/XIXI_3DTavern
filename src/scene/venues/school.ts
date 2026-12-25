import * as THREE from 'three'
import { VenueBase, refreshHallStats, type VenueContext, type VenueMood } from './common'
import { createFlow, createSign, DetailBatch, type Halo } from './details'

/** 百艺工坊：温木/黄铜/靛蓝/朱砂；四盏黄铜吊灯 + 铸器/玉雕/香道的局部色温。 */
export class SchoolVenue extends VenueBase {
  private readonly lamps: { node: THREE.Object3D; phase: number }[] = []
  private readonly pendantLights: THREE.PointLight[] = []
  private readonly forgeLight: THREE.PointLight
  private readonly jadeLight: THREE.PointLight
  private readonly incenseLight: THREE.PointLight
  private readonly frontLights: THREE.PointLight[] = []
  private readonly centerFill: THREE.PointLight

  constructor(ctx: VenueContext) {
    super(ctx, 'skill_school')
    for (const x of [-6.6, -2.2, 2.2, 6.6]) this.pendantLights.push(this.addPointLight(0xffc77d, 24, 8.5, 1.8, [x, 3.35, -0.4], 0.04))
    const forgeFlame = createFlow('flame', 0.40, 0.38, 0.4)
    forgeFlame.position.set(-6.9, 1.47, -1.51)
    this.addDecor(forgeFlame, true)
    this.forgeLight = this.addPointLight(0xff743b, 16, 5.5, 1.8, [-6.9, 1.6, -1.55], 0.16)
    this.jadeLight = this.addPointLight(0x8fe6d8, 9, 4.5, 1.8, [-2.2, 1.2, 2.35], 0.03)
    this.incenseLight = this.addPointLight(0xffbd76, 10, 4.5, 1.8, [6.6, 1.55, 2.35], 0.08)
    for (const x of [-4.4, 4.4]) this.frontLights.push(this.addPointLight(0xffc77d, 18, 8, 1.8, [x, 3.35, 4.8], 0.04))
    this.centerFill = this.addPointLight(0x8ebdcb, 26, 20, 1.5, [0, 4.2, 2.6], 0.01)
    this.addDrift({ count: 82, center: [0, 0.6, 0.5], spreadX: 19, height: 3.6, spreadZ: 13, color: 0xffe0ad, size: 0.04, speed: 0.016, drift: 0.5, opacity: 0.27, additive: true })
    this.addDrift({ count: 18, center: [-6.9, 1.32, -1.55], spreadX: 0.42, height: 0.95, spreadZ: 0.42, color: 0xff8a3c, size: 0.075, speed: 0.3, drift: 0.13, opacity: 0.75, additive: true })
    this.addDrift({ count: 18, center: [6.5, 1.69, 2.42], spreadX: 0.10, height: 1.2, spreadZ: 0.10, color: 0xd6e1da, size: 0.21, speed: 0.12, drift: 0.2, opacity: 0.22 })
    this.addDrift({ count: 10, center: [-2.0, 0.96, 2.28], spreadX: 0.55, height: 0.65, spreadZ: 0.45, color: 0x9df0dd, size: 0.055, speed: 0.05, drift: 0.15, opacity: 0.42, additive: true })
    const plaque = createSign('Hundred Arts', 'Forge  ·  Talismans  ·  Painting  ·  Music', 3.35, 0.92)
    plaque.position.set(0, 3.89, -6.54); this.addDecor(plaque)
    this.addHalos([
      ...ctx.layout.props.filter(p => p.asset === 'SM_artisan_lamp_L0').map<Halo>(({ pos: [x, y, z] }) =>
        ({ pos: [x, y - 0.62, z], size: 1.88, color: 0xffb85f })),
      { pos: [-6.9, 1.32, -1.5], size: 1.29, color: 0xff602e },
      { pos: [-2, 0.99, 2.29], size: 0.88, color: 0x78f4d6 },
    ])
    // 原柜背板在局部 +Z；绕原地旋转，让卷轴、陶罐等朝向工位。
    const cloth = new DetailBatch()
    for (const node of ctx.hall.root.children) {
      if (node.name !== 'SM_artisan_rack_L0') continue
      node.rotation.y = Math.PI
      const { x, z } = node.position
      for (const side of [-1, 1]) {
        const cx = x + side * 1.82
        // 固定在上方木枋上，织样垂至柜顶，给中央题匾留空。
        for (const dx of [-0.29, 0.29]) {
          cloth.rod(0x885232, 0.026, [cx + dx, 4.26, z], [cx + dx, 4.26, z - 0.5])
        }
        cloth.rod(0xba965e, 0.04, [cx - 0.39, 4.26, z], [cx + 0.39, 4.26, z])
        for (let i = 0; i < 3; i++) {
          const px = cx + (i - 1) * 0.22, h = 0.89 + 0.2 * Math.sin(i + x)
          cloth.box([0xb75840, 0x297673, 0x385481][i], [0.21, h, 0.036], [px, 4.25 - h / 2, z])
          cloth.box(0xe0b463, [0.21, 0.045, 0.043], [px, 4.33 - h, z])
        }
      }
    }
    this.addDecor(cloth.build('artisan-woven-samples'), true)
    let phase = 0
    ctx.hall.root.traverse((obj) => {
      if (obj.name === 'SM_artisan_lamp_L0') this.lamps.push({ node: obj, phase: phase++ * 1.6 })
    })
    this.mergeScenery((o) => o.name === 'SM_artisan_lamp_L0')
    refreshHallStats(ctx.hall)
    this.updaters.push((t) => {
      for (const l of this.lamps) l.node.rotation.z = Math.sin(t * 0.6 + l.phase) * 0.022
    })
    this.applyMood('afternoon')
  }

  applyMood(mood: VenueMood) {
    const day = mood === 'afternoon'
    this.setMoodFog(day ? 0x3b2d22 : 0x0c131c, day ? 0x66513d : 0x17212c, day ? 16 : 11, day ? 48 : 36, day ? 1.14 : 1.08)
    if (day) {
      this.setBaseLights({ ambientColor: 0x9daba6, ambientIntensity: 0.72, hemiSky: 0xe5e4ce, hemiGround: 0x554232, hemiIntensity: 0.86, moonColor: 0xfff1d8, moonIntensity: 1.85, moonPos: [-8, 11, 7], fillColor: 0x90c5d3, fillIntensity: 0.52, fillPos: [8, 5, -3] })
    } else {
      this.setBaseLights({ ambientColor: 0x465069, ambientIntensity: 0.40, hemiSky: 0x6e84a8, hemiGround: 0x1c1715, hemiIntensity: 0.46, moonColor: 0x91aad0, moonIntensity: 0.68, moonPos: [-7, 11, 2], fillColor: 0xffb86a, fillIntensity: 0.20, fillPos: [5, 4, 4] })
    }
    this.pendantLights.forEach((light, i) => { const v = day ? 18 : 38; light.intensity = v; this.lights[i].base = v })
    this.forgeLight.intensity = day ? 12 : 30; this.lights[4].base = day ? 12 : 30
    this.jadeLight.intensity = day ? 7 : 16; this.lights[5].base = day ? 7 : 16
    this.incenseLight.intensity = day ? 8 : 20; this.lights[6].base = day ? 8 : 20
    this.frontLights.forEach((light, i) => { const v = day ? 14 : 32; light.intensity = v; this.lights[7 + i].base = v })
    this.centerFill.intensity = day ? 30 : 16; this.lights[9].base = day ? 30 : 16
  }

  setQuality(low: boolean) {
    super.setQuality(low)
    this.frontLights.forEach((light) => { light.visible = !low })
    this.jadeLight.visible = !low
  }
}

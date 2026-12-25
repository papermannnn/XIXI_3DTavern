import * as THREE from 'three'
import { VenueBase, refreshHallStats, type VenueContext, type VenueMood } from './common'
import { createFlow, createRadialDecal, createSign, DetailBatch, type Halo } from './details'

/** 大堂：深青夜色 + 暖金炉火，入口柱列/长毯引导视线到吧台与炉火。 */
export class HallVenue extends VenueBase {
  private readonly hearthLight: THREE.PointLight
  private readonly barLight: THREE.PointLight
  private readonly sideLights: THREE.PointLight[]
  private readonly centerFill: THREE.PointLight

  constructor(ctx: VenueContext) {
    super(ctx, 'tavern_hall')
    this.hearthLight = this.addPointLight(0xff8a45, 100, 18, 1.65, [-10.0, 1.65, -5.1], 0.14)
    this.barLight = this.addPointLight(0xffc179, 50, 11, 1.8, [0, 3.55, -3.8], 0.05)
    this.sideLights = [
      this.addPointLight(0xffb469, 34, 12, 1.8, [-7.1, 4.3, 1.6], 0.05),
      this.addPointLight(0xffb469, 34, 12, 1.8, [7.1, 4.3, 1.6], 0.05),
      this.addPointLight(0xffa45d, 28, 10, 1.8, [-8.4, 3.2, -4.2], 0.06),
    ]
    this.centerFill = this.addPointLight(0x7faab5, 28, 20, 1.5, [0, 4.4, 2.4], 0.01)
    this.mergeScenery()
    this.addHalos([
      ...ctx.layout.lanterns.map<Halo>(([x, , z]) => ({ pos: [x, 4.52, z], size: 1.9, color: 0xff9652 })),
      ...[-2.6, 0, 2.6].map<Halo>((x) => ({ pos: [x, 4.56, -3.7], size: 2.25, color: 0xffbf68 })),
      { pos: [-10.56, 0.65, -6.04], size: 2.45, color: 0xff792c },
    ])
    const fire = createFlow('flame', 1.13, 1.41, 0.7)
    fire.position.set(-10.56, 0.84, -6.18)
    this.addDecor(fire)
    const spill = createRadialDecal(0xff8a42, 4.4, 3.8, 0.23)
    spill.position.set(-10.5, 0.014, -4.45)
    this.addDecor(spill, true)
    const sign = createSign('Today’s Menu', 'Fallen Sakura Road  ·  Old Friend’s Empty Seat  ·  Honeyed Goat’s Milk', 2.54, 0.62)
    sign.position.set(-7.0, 2.76, -7.075)
    this.addDecor(sign)
    // 两列悬签避开吧台前沿的六席与杯盘，接在雨棚的内侧横枋。
    const tags = new DetailBatch()
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
      const x = side * (0.64 + i * 0.294), y = 4.57 - Math.sin(i * 0.68) * 0.14
      tags.rod(0xa87d47, 0.012, [x, 5.2, -3.32], [x, y, -3.32])
      tags.box(i % 3 ? 0x74382a : 0x285954, [0.221, 0.62, 0.05], [x, y, -3.32])
      for (const dy of [-0.255, 0.255]) tags.box(0xe4b866, [0.219, 0.026, 0.058], [x, y + dy, -3.32])
      tags.box(0xefca77, [0.099, 0.099, 0.018], [x, y, -3.29], [0, 0, Math.PI / 4])
      tags.rod(0xc0472f, 0.019, [x, y - 0.31, -3.32], [x, y - 0.5, -3.32])
    }
    this.addDecor(tags.build('bar-wine-tallies'))
    this.addDrift({ count: 30, center: [-10.56, 0.32, -6.12], spreadX: 0.75, height: 1.0, spreadZ: 0.35, color: 0xff7a35, size: 0.11, speed: 0.32, drift: 0.14, opacity: 0.85, additive: true })
    this.addDrift({ count: 30, center: [-10.56, 0.87, -6.03], spreadX: 0.5, height: 1.32, spreadZ: 0.8, color: 0x8c8e86, size: 0.42, speed: 0.09, drift: 0.42, opacity: 0.13 })
    this.addDrift({ count: 18, center: [-7.85, 0.86, -5.35], spreadX: 0.12, height: 1.3, spreadZ: 0.12, color: 0xe7efe8, size: 0.26, speed: 0.12, drift: 0.20, opacity: 0.19 })
    this.addDrift({ count: 92, center: [0, 1.2, 0.8], spreadX: 19, height: 4.4, spreadZ: 12, color: 0xffe2af, size: 0.045, speed: 0.012, drift: 0.55, opacity: 0.35, additive: true })
    refreshHallStats(ctx.hall)
    this.applyMood('afternoon')
  }

  applyMood(mood: VenueMood) {
    const day = mood === 'afternoon'
    this.setMoodFog(day ? 0x15262b : 0x07131b, day ? 0x2d4548 : 0x0b1a22, day ? 16 : 13, day ? 46 : 38, day ? 1.10 : 1.05)
    if (day) {
      this.setBaseLights({ ambientColor: 0xa0b5af, ambientIntensity: 0.70, hemiSky: 0xc2dad6, hemiGround: 0x493a2d, hemiIntensity: 0.86, moonColor: 0xf0f5e8, moonIntensity: 1.68, moonPos: [-8, 11, 8], fillColor: 0xffc681, fillIntensity: 0.52, fillPos: [5, 5, 3] })
    } else {
      this.setBaseLights({ ambientColor: 0x3a5765, ambientIntensity: 0.38, hemiSky: 0x4d7690, hemiGround: 0x1e242a, hemiIntensity: 0.42, moonColor: 0x86afd2, moonIntensity: 0.70, moonPos: [-8, 12, -1], fillColor: 0xffb45c, fillIntensity: 0.25, fillPos: [4, 4, 2] })
    }
    const hearthBase = day ? 56 : 104
    this.hearthLight.intensity = hearthBase; this.lights[0].base = hearthBase
    this.barLight.intensity = day ? 30 : 58; this.lights[1].base = day ? 30 : 58
    this.sideLights[0].intensity = day ? 16 : 36; this.lights[2].base = day ? 16 : 36
    this.sideLights[1].intensity = day ? 16 : 36; this.lights[3].base = day ? 16 : 36
    this.sideLights[2].intensity = day ? 14 : 34; this.lights[4].base = day ? 14 : 34
    this.centerFill.intensity = day ? 32 : 18; this.lights[5].base = day ? 32 : 18
    // 灯笼/火焰在夜间更暖、更亮；亮度变化交给基类 flicker
  }

  setQuality(low: boolean) {
    super.setQuality(low)
    this.sideLights.forEach((light, i) => { light.visible = !low || i < 2 })
  }

  update(t: number, dt: number) {
    super.update(t, dt)
    // 炉火比普通灯更躁动一点
    const f = 0.86 + Math.sin(t * 7.1) * 0.08 + Math.sin(t * 13.7) * 0.05 + Math.sin(t * 23.0) * 0.02
    this.hearthLight.intensity = this.lights[0].base * f
  }
}

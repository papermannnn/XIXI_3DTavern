import * as THREE from 'three'
import { VenueBase, createWaterMesh, createSkyDome, refreshHallStats, type VenueContext, type VenueMood } from './common'
import { createFlow, DetailBatch, type Halo } from './details'

/** 雾中灵泉：三座泉池是唯一主角；崖壁拱门收住远景，石灯与月白水汽围着水面。 */
export class SpringVenue extends VenueBase {
  private readonly sky: ReturnType<typeof createSkyDome>
  private readonly waterMats: THREE.ShaderMaterial[] = []
  private readonly lanternLights: THREE.PointLight[] = []
  private readonly poolGlow: THREE.PointLight

  constructor(ctx: VenueContext) {
    super(ctx, 'hot_spring')
    this.sky = createSkyDome()
    this.root.add(this.sky.mesh)
    const big = createWaterMesh(7.36, 5.36, { deep: 0x064b60, shallow: 0x4fcbb0, foam: 0xe0f7e8, warm: 0xffd58a, opacity: 0.93, glow: 0.95, warmShift: 0.0 })
    big.mesh.position.set(0, 0.386, 5.0); big.mesh.userData.anchorKey = 'pool'; this.addWater(big.mesh)
    this.waterMats.push(big.material); this.animateShader(big.material)
    const smallGeoA = new THREE.CircleGeometry(1.27, 8); smallGeoA.rotateX(-Math.PI / 2)
    const a = createWaterMesh(2.54, 2.54, { deep: 0x237f78, shallow: 0xc4e8d2, foam: 0xf0f6e8, warm: 0xffd699, opacity: 0.9, glow: 0.55, circle: true }, smallGeoA)
    a.mesh.position.set(-7, 0.386, -3); a.mesh.userData.anchorKey = 'pool'; this.addWater(a.mesh)
    this.waterMats.push(a.material); this.animateShader(a.material)
    const smallGeoB = new THREE.CircleGeometry(1.27, 8); smallGeoB.rotateX(-Math.PI / 2)
    const b = createWaterMesh(2.54, 2.54, { deep: 0x176e80, shallow: 0x8fd9d0, foam: 0xeaf6eb, warm: 0xffdc9f, opacity: 0.9, glow: 0.6, circle: true, warmShift: 0.12 }, smallGeoB)
    b.mesh.position.set(7, 0.386, -3); b.mesh.userData.anchorKey = 'pool'; this.addWater(b.mesh)
    this.waterMats.push(b.material); this.animateShader(b.material)
    // 水汽：大池宽而薄，小池白而密，密度有主次
    this.addDrift({ count: 112, center: [0, 0.45, 5.0], spreadX: 6.8, height: 2.9, spreadZ: 4.7, color: 0xcbe8e1, size: 0.5, speed: 0.055, drift: 0.5, opacity: 0.16 })
    this.addDrift({ count: 52, center: [-7, 0.5, -3.0], spreadX: 2.5, height: 2.6, spreadZ: 2.5, color: 0xe8f4ec, size: 0.42, speed: 0.07, drift: 0.28, opacity: 0.2 })
    this.addDrift({ count: 52, center: [7, 0.5, -3.0], spreadX: 2.5, height: 2.6, spreadZ: 2.5, color: 0xe3f1ea, size: 0.42, speed: 0.068, drift: 0.28, opacity: 0.19 })
    this.addDrift({ count: 44, center: [0, 0.8, 1.0], spreadX: 15, height: 3.4, spreadZ: 9.5, color: 0xb9f4e4, size: 0.075, speed: 0.035, drift: 0.7, opacity: 0.45, additive: true })
    const lanternPos = ctx.layout.props.filter(p => p.asset === 'SM_spring_stone_lantern_L0')
      .map<[number, number, number]>(({ pos: [x, y, z] }) => [x, y + 1.37, z])
    this.addHalos([
      ...lanternPos.map<Halo>(pos => ({ pos, color: 0xffc674, size: 1.95 })),
      { pos: [-0.48, 3.86, -10.25], size: 4.5, color: 0xffebc2, power: 0.57 },
    ])
    // 拱门最窄处 x∈[-1.5,1.75]；瀑面和月轮都位于可行走边界以外。
    const moon = new THREE.Mesh(new THREE.CircleGeometry(0.49, 36), new THREE.MeshBasicMaterial({ color: 0xffedce }))
    moon.name = 'spring-moon'; moon.position.set(-0.48, 3.86, -10.25)
    this.addDecor(moon)
    for (const [x, width, phase] of [[1.39, 0.9, 0.1], [0.86, 0.25, 2.3]]) {
      const fall = createFlow('fall', width, 5.3, phase)
      fall.position.set(x, 2.6, -7.48); this.addDecor(fall, width < 0.5)
    }
    this.addDrift({ count: 32, center: [1.27, 0.12, -7.23], spreadX: 1.22, height: 0.94, spreadZ: 0.57,
      color: 0xe2ffff, size: 0.86, speed: 0.29, drift: 0.31, opacity: 0.35 })
    // 两池各一组随波起伏的莲叶，靠内沿，留出正中水面与整圈蒲团。
    for (const side of [-1, 1]) {
      const pads = new DetailBatch()
      for (let i = 0; i < 4; i++) {
        const a = (i - 1.5) * 0.54, x = side * Math.cos(a) * 0.85, z = Math.sin(a) * 0.85
        pads.add(new THREE.CircleGeometry(0.245 - i * 0.012, 13, 0.19, 5.94), i % 2 ? 0x448a66 : 0x236555,
          [x, i * 0.006, z], [-Math.PI / 2, 0, a * 3])
        if (i !== (side < 0 ? 2 : 1)) continue
        for (let k = 0; k < 12; k++) {
          const angle = k * 2.4, radius = k < 6 ? 0.093 : 0.052
          pads.add(new THREE.OctahedronGeometry(1), k < 6 ? 0xe9a4a0 : 0xffecda,
            [x + Math.sin(angle) * radius, k < 6 ? 0.089 : 0.134, z + Math.cos(angle) * radius],
            [0, angle, 0], [0.061, k < 6 ? 0.067 : 0.10, 0.107])
        }
        pads.add(new THREE.IcosahedronGeometry(0.043), 0xffc65e, [x, 0.183, z])
      }
      const lotus = pads.build('spring-lotus')
      lotus.position.set(side * 7, 0.398, -3); this.addDecor(lotus)
      this.updaters.push(t => {
        lotus.position.y = 0.398 + Math.sin(t * 1.13 + side) * 0.008
        lotus.rotation.y = Math.sin(t * 0.27 + side) * 0.076
      })
    }
    for (const pos of lanternPos) {
      this.lanternLights.push(this.addPointLight(0xffc47a, 26, 6.4, 1.85, pos, 0.08))
    }
    this.poolGlow = this.addPointLight(0x67d9ce, 16, 10, 1.7, [0, 1.1, 5.0], 0.03)
    this.mergeScenery()
    refreshHallStats(ctx.hall)
    this.applyMood('afternoon')
  }

  applyMood(mood: VenueMood) {
    const day = mood === 'afternoon'
    this.setMoodFog(day ? 0x6aa9a8 : 0x071622, day ? 0x86beb3 : 0x123744, day ? 15 : 11, day ? 52 : 40, day ? 1.06 : 1.05)
    if (day) {
      this.setBaseLights({ ambientColor: 0x82afa7, ambientIntensity: 0.62, hemiSky: 0xc2e9dd, hemiGround: 0x2e5c59, hemiIntensity: 0.90, moonColor: 0xfff0d2, moonIntensity: 2.05, moonPos: [-8, 12, 6], fillColor: 0x55c7b3, fillIntensity: 0.55, fillPos: [7, 5, -2] })
      this.sky.material.uniforms.uTop.value.setHex(0x1f7396); this.sky.material.uniforms.uHorizon.value.setHex(0xa9dace); this.sky.material.uniforms.uBottom.value.setHex(0x4f8d8d)
      this.sky.material.uniforms.uSun.value.setHex(0xffe8bd); this.sky.material.uniforms.uStars.value = 0
      this.sky.material.uniforms.uSunDir.value.set(-0.35, 0.55, -0.75).normalize()
    } else {
      this.setBaseLights({ ambientColor: 0x344f62, ambientIntensity: 0.42, hemiSky: 0x6b94b5, hemiGround: 0x162e3a, hemiIntensity: 0.56, moonColor: 0xa6c7e7, moonIntensity: 1.35, moonPos: [-4, 12, -2], fillColor: 0x4fb8b2, fillIntensity: 0.25, fillPos: [5, 5, 4] })
      this.sky.material.uniforms.uTop.value.setHex(0x061329); this.sky.material.uniforms.uHorizon.value.setHex(0x234a66); this.sky.material.uniforms.uBottom.value.setHex(0x0e2f41)
      this.sky.material.uniforms.uSun.value.setHex(0xd8e9ff); this.sky.material.uniforms.uStars.value = 1
      this.sky.material.uniforms.uSunDir.value.set(0.28, 0.58, -0.76).normalize()
    }
    this.lanternLights.forEach((light, i) => { const v = day ? 18 : 42; light.intensity = v; this.lights[i].base = v })
    this.poolGlow.intensity = day ? 11 : 24; this.lights[this.lights.length - 1].base = day ? 11 : 24
    this.waterMats[0].uniforms.uGlow.value = day ? 0.72 : 1.0
    this.waterMats[1].uniforms.uGlow.value = day ? 0.45 : 0.68
    this.waterMats[2].uniforms.uGlow.value = day ? 0.48 : 0.72
  }

  setQuality(low: boolean) {
    super.setQuality(low)
    this.lanternLights.forEach((light, i) => { light.visible = !low || i < 4 })
  }
}

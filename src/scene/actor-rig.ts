import * as THREE from 'three'
import { hashName, type Look } from '../data/appearance'
import { Tailor, type Point, type Ring } from './actor-mesh'
import { portrait } from './actor-portrait'
import { backDrape, beltCharm, crossCollar, robePanel, sashBand, seatedMound, seatedSkirt, sideSkirt, sleeveCurtain, type Palette } from './actor-wear'

function colors(look: Look, seed: number): Palette {
  const robe = new THREE.Color(look.robeColor).multiplyScalar(0.86)
  return {
    robe, shade: robe.clone().multiplyScalar(0.4), light: robe.clone().lerp(new THREE.Color(0xffffff), 0.22),
    trim: robe.clone().lerp(new THREE.Color(0xf6d7a2), 0.46),
    skin: [0xefbea1, 0xd9a285, 0xe5ae93, 0xf0c1a4][(seed >>> 9) % 4],
    hair: [0x261b23, 0x202334, 0x332222, 0x212529][(seed >>> 11) % 4],
    boot: 0x382a2a, gold: new THREE.Color(0xe6b969), jade: new THREE.Color(0x73bfae),
  }
}

interface Figure {
  ankle: number; knee: number; hip: number; waist: number; shoulder: number; shoulderX: number
  neck: number; chin: number; hipX: number; upperArm: number; forearm: number; headScale: number
  torso: Ring[]; skirt: Ring[]; sashY: number; sashH: number
}

const MALE: Figure = {
  ankle: 0.085, knee: 0.475, hip: 0.92, waist: 1.045, shoulder: 1.392, shoulderX: 0.166,
  neck: 1.432, chin: 1.432, hipX: 0.088, upperArm: 0.285, forearm: 0.245, headScale: 1,
  torso: [
    [0.98, 0.15, 0.112, 0], [1.045, 0.146, 0.108, 0], [1.13, 0.158, 0.117, -0.004], [1.23, 0.176, 0.125, -0.009],
    [1.31, 0.19, 0.129, -0.013], [1.37, 0.193, 0.12, -0.008], [1.405, 0.176, 0.104, 0], [1.432, 0.105, 0.082, 0.004], [1.452, 0.05, 0.05, 0.004],
  ],
  skirt: [
    [0.6, 0.212, 0.158, 0], [0.72, 0.204, 0.151, 0], [0.84, 0.192, 0.143, 0], [0.94, 0.176, 0.129, 0],
    [1.02, 0.154, 0.113, 0], [1.07, 0.144, 0.104, 0],
  ],
  sashY: 1.045, sashH: 0.078,
}

const FEMALE: Figure = {
  ankle: 0.08, knee: 0.452, hip: 0.875, waist: 0.995, shoulder: 1.328, shoulderX: 0.148,
  neck: 1.362, chin: 1.362, hipX: 0.082, upperArm: 0.27, forearm: 0.232, headScale: 0.96,
  torso: [
    [0.935, 0.152, 0.112, 0], [0.995, 0.132, 0.1, 0], [1.08, 0.142, 0.11, -0.004], [1.18, 0.16, 0.12, -0.011],
    [1.26, 0.173, 0.122, -0.014], [1.315, 0.174, 0.112, -0.008], [1.345, 0.156, 0.096, 0], [1.372, 0.095, 0.076, 0.004], [1.392, 0.048, 0.048, 0.004],
  ],
  skirt: [
    [0.56, 0.208, 0.154, 0], [0.7, 0.198, 0.147, 0], [0.82, 0.182, 0.135, 0], [0.91, 0.164, 0.12, 0],
    [0.975, 0.142, 0.104, 0], [1.015, 0.132, 0.098, 0],
  ],
  sashY: 0.995, sashH: 0.07,
}

const TORSO_SEATED: Record<'male' | 'female', { rings: Ring[]; waist: number; shoulder: number; neck: number; chin: number; shoulderX: number }> = {
  male: {
    rings: [
      [0.17, 0.146, 0.106, 0], [0.2, 0.144, 0.104, 0], [0.25, 0.15, 0.11, -0.004], [0.31, 0.17, 0.119, -0.01],
      [0.36, 0.184, 0.122, -0.013], [0.395, 0.186, 0.112, -0.006], [0.42, 0.16, 0.094, 0], [0.438, 0.098, 0.076, 0.004], [0.452, 0.05, 0.05, 0.004],
    ],
    waist: 0.2, shoulder: 0.384, neck: 0.44, chin: 0.452, shoulderX: 0.164,
  },
  female: {
    rings: [
      [0.165, 0.136, 0.102, 0], [0.195, 0.126, 0.096, 0], [0.245, 0.132, 0.102, -0.004], [0.3, 0.15, 0.112, -0.01],
      [0.345, 0.164, 0.116, -0.014], [0.376, 0.166, 0.106, -0.008], [0.4, 0.142, 0.09, 0], [0.418, 0.088, 0.072, 0.004], [0.432, 0.046, 0.046, 0.004],
    ],
    waist: 0.195, shoulder: 0.364, neck: 0.42, chin: 0.436, shoulderX: 0.146,
  },
}

const ease = (u: number) => u * u * (3 - 2 * u)
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** 站姿：圆润的肩胸放样 + 交领广袖 + 分腿袍片。行走由行进路程驱动：
 * 支撑脚锁在地面、摆动脚抬起迈到下一步落点，骨盆随之起伏、手臂与对侧腿反向摆动。 */
function standingRig(c: Palette, look: Look, seed: number, material: THREE.MeshStandardMaterial, female: boolean) {
  const f = female ? FEMALE : MALE
  const { ankle, knee, hip, waist, shoulder, shoulderX, neck, chin, hipX, upperArm, forearm } = f
  const upper = hip - knee, lower = knee - ankle
  const pelvis = new THREE.Group()

  const skirt = new Tailor()
  skirt.loft(c.robe, f.skirt, 22, 0.013)
  sashBand(skirt, c, f.torso, f.sashY, f.sashH)
  beltCharm(skirt, c, [female ? -0.092 : 0.098, f.sashY, -0.132], [female ? -0.1 : 0.106, f.sashY - 0.15, -0.176], false)
  pelvis.add(skirt.mesh('M_skirt', [0, 0, 0], material))

  const torso = new Tailor()
  torso.loft(c.robe, f.torso, 22)
  crossCollar(torso, c, f.torso, { neckY: f.torso[f.torso.length - 1][0], waistY: waist, female })
  torso.cord(c.skin, [[0, neck - 0.05, 0.004], [0, chin + 0.03, 0]], [0.048, 0.043], 0.95, 10)
  const chest = torso.mesh('M_torso', [0, waist, 0], material)
  pelvis.add(chest)

  const head = new THREE.Group()
  head.position.set(0, neck - waist, -0.004)
  chest.add(head)
  const { face, eyes, brows, mouth, mouthGap } = portrait(new Tailor(), c.skin, c.hair, c.gold.getHex(), c.jade.getHex(), female, look.hairBun, seed)
  face.position.set(0, chin - neck, -0.006)
  face.scale.setScalar(f.headScale)
  head.add(face)

  const arms = [-1, 1].map((s) => {
    const pivot = new THREE.Group()
    pivot.name = `arm:${s}`
    pivot.position.set(s * shoulderX, shoulder - waist, -0.004)
    chest.add(pivot)
    const sx = s * 0.01
    const upperArmMesh = new Tailor()
    upperArmMesh.bead(c.robe, [0, -0.012, 0], 0.05, 0.055, 0.052, 12)
    upperArmMesh.cord(c.robe, [[0, 0.012, 0], [sx, -upperArm * 0.45, 0.004], [sx * 1.3, -upperArm, 0]], [0.054, 0.062, 0.072], 0.95, 12)
    pivot.add(upperArmMesh.mesh(`M_arm:${s}`, [0, 0, 0], material))
    const elbow = new THREE.Group()
    elbow.name = `elbow:${s}`
    elbow.position.set(sx * 1.3, -upperArm, 0)
    elbow.userData.hand = [s * 0.006, -forearm - 0.045, -0.006]
    pivot.add(elbow)
    const fore = new Tailor()
    const ex = s * 0.006
    fore.cord(c.robe, [[0, 0.02, 0], [ex, -forearm * 0.5, 0], [ex, -forearm, 0]], [0.074, 0.082, 0.09], 0.95, 12)
    fore.cord(c.trim, [[ex, -forearm + 0.018, 0], [ex, -forearm, 0]], [0.094, 0.094], 0.97, 12)
    fore.cord(c.shade, [[ex, -forearm - 0.003, 0], [ex, -forearm - 0.012, 0]], [0.082, 0.078], 0.97, 12)
    const hy = -forearm - 0.045
    fore.bead(c.skin, [ex, hy, -0.006], 0.02, 0.044, 0.03, 8)
    for (let k = 0; k < 4; k += 1) {
      const fz = -0.022 + k * 0.015
      fore.cord(c.skin, [[ex, hy - 0.028, fz - 0.004], [ex, hy - 0.06 - (k === 1 || k === 2 ? 0.008 : 0), fz - 0.008]], [0.0085, 0.006], 1.05, 5)
    }
    fore.cord(c.skin, [[ex - s * 0.004, hy + 0.008, -0.026], [ex - s * 0.012, hy - 0.018, -0.036]], [0.009, 0.007], 1, 5)
    elbow.add(fore.mesh(`M_fore:${s}`, [0, 0, 0], material))
    return { s, pivot, elbow }
  })

  const legs = [-1, 1].map((s) => {
    const x = s * hipX
    const femur = new THREE.Group()
    femur.position.set(x, hip, 0)
    pelvis.add(femur)
    const thigh = new Tailor()
    thigh.cord(c.shade, [[0, 0.02, 0], [0, -upper * 0.5, 0.004], [0, -upper, 0]], [0.08, 0.07, 0.056], 1.05, 10)
    femur.add(thigh.mesh(`M_thigh:${s}`, [0, 0, 0], material))
    const shin = new THREE.Group()
    shin.position.set(0, -upper, 0)
    femur.add(shin)
    const calf = new Tailor()
    calf.cord(c.shade, [[0, 0.02, 0], [0, -lower * 0.32, 0.008], [0, -lower + 0.06, 0], [0, -lower, 0]], [0.056, 0.064, 0.046, 0.038], 1.05, 10)
    calf.cord(c.trim, [[0, -lower + 0.1, 0], [0, -lower + 0.122, 0]], [0.049, 0.049], 1.06, 10)
    shin.add(calf.mesh(`M_calf:${s}`, [0, 0, 0], material))
    const boot = new THREE.Group()
    boot.position.set(0, -lower, 0)
    shin.add(boot)
    const shoe = new Tailor()
    shoe.cord(c.boot, [[0, 0.1, 0.002], [0, 0, 0], [0, -0.04, -0.004]], [0.05, 0.052, 0.05], 1, 10)
    shoe.cord(c.boot, [[0, -0.038, 0.045], [0, -0.046, -0.03], [0, -0.052, -0.1], [0, -0.054, -0.15]], [0.046, 0.05, 0.046, 0.024], 0.62, 10)
    shoe.cord(c.trim, [[-0.03, -0.02, -0.12], [0, -0.016, -0.138], [0.03, -0.02, -0.12]], 0.006, 0.7, 4)
    boot.add(shoe.mesh(`M_boot:${s}`, [0, 0, 0], material))
    const panel = new Tailor()
    robePanel(panel, s, waist + 0.012, 0.1, c)
    const hem = panel.mesh(`M_hem:${s}`, [x, hip, 0], material)
    pelvis.add(hem)
    return { s, femur, shin, boot, hem }
  })

  const back = new Tailor()
  backDrape(back, waist + 0.02, 0.155, c)
  const train = back.mesh('M_robeBack', [0, waist + 0.02, 0.1], material)
  pelvis.add(train)

  const legLength = hip - ankle
  const stride = female ? 0.5 : 0.56
  const liftH = female ? 0.075 : 0.085
  const swingAmp = female ? 0.36 : 0.43
  const reach = legLength - 0.016

  function pose(t: number, breath: number, voice: number, distance: number, total: number, gaze: number) {
    if (total > 0.05) {
      const count = Math.max(3, Math.round(total / stride) + 1)
      const stepLen = total / (count - 1)
      const S = 0.5 * stepLen
      const last = count - 1
      const p = THREE.MathUtils.clamp(distance / stepLen, 0, last)
      const wave = Math.sin(p * Math.PI)
      const sway = Math.sin((p - 0.5) * Math.PI)
      const foot = (i: 0 | 1) => {
        if (p < 0.5) {
          const u = p / 0.5
          if (i === 0) return { z: -S * ease(u), lift: liftH * Math.sin(Math.PI * u) ** 2, u, swinging: true }
          return { z: S * u, lift: 0, u, swinging: false }
        }
        if (p > last - 0.5) {
          const u = (p - (last - 0.5)) / 0.5
          const swingLeg = (last - 1) % 2 === 0 ? 1 : 0
          if (i === swingLeg) return { z: S * (1 - ease(u)), lift: liftH * Math.sin(Math.PI * u) ** 2, u, swinging: true }
          return { z: -S * (1 - u), lift: 0, u, swinging: false }
        }
        const k = Math.floor(p - 0.5), u = p - 0.5 - k
        const swingLeg = k % 2 === 0 ? 1 : 0
        if (i === swingLeg) return { z: S * (1 - 2 * ease(u)), lift: liftH * Math.sin(Math.PI * u) ** 2, u, swinging: true }
        return { z: -S + 2 * S * u, lift: 0, u, swinging: false }
      }
      const fs = [foot(0), foot(1)]
      const stanceZ = Math.abs(fs[0].swinging ? fs[1].z : fs[0].z)
      // 支撑腿触地所需的下沉量：双支撑时骨盆最低，单支撑中段最高。
      const drop = legLength - Math.sqrt(Math.max(0.04, reach * reach - stanceZ * stanceZ))
      for (let i = 0; i < 2; i += 1) {
        const leg = legs[i], ft = fs[i]
        const h = hip - drop - (ankle + ft.lift)
        const z = ft.z
        const d = Math.min(upper + lower - 0.004, Math.hypot(h, z))
        const a = Math.atan2(-z, h)
        const bend = Math.acos(THREE.MathUtils.clamp((upper * upper + d * d - lower * lower) / (2 * upper * d), -1, 1))
        const thighAngle = a + bend
        const shinAngle = Math.atan2(-z - upper * Math.sin(thighAngle), h - upper * Math.cos(thighAngle))
        leg.femur.rotation.x = thighAngle
        leg.shin.rotation.x = shinAngle - thighAngle
        let pitch = 0
        if (ft.swinging) {
          if (ft.u < 0.22) pitch = -0.34 * (1 - ft.u / 0.22)
          else if (ft.u > 0.78) pitch = 0.2 * ((ft.u - 0.78) / 0.22)
        }
        leg.boot.rotation.x = -shinAngle + pitch
        leg.hem.rotation.x = 0.38 * thighAngle + 0.22 * shinAngle + 0.03 * Math.sin(p * Math.PI + i * 1.6)
        const arm = arms[i]
        const fwd = -ft.z / S
        const swing = -swingAmp * fwd
        arm.pivot.rotation.x = swing + 0.02
        arm.pivot.rotation.z = arm.s * (0.105 + 0.008 * breath)
        arm.elbow.rotation.x = 0.15 + 0.3 * clamp01(fwd) - 0.04 * clamp01(-fwd)
      }
      pelvis.position.y = -drop
      pelvis.position.x = -0.012 * sway
      pelvis.rotation.y = -0.055 * wave
      pelvis.rotation.z = 0.018 * sway
      chest.rotation.y = 0.09 * wave
      chest.rotation.z = -0.03 * sway
      chest.rotation.x = 0.05 + 0.012 * Math.cos(2 * Math.PI * p) + 0.01 * breath
      chest.scale.y = 1 + 0.008 * breath
      head.rotation.y = -0.55 * (pelvis.rotation.y + chest.rotation.y) + 0.04 * Math.sin(t * 0.6 + seed * 0.07) + gaze
      head.rotation.x = 0.03 + 0.016 * Math.sin(2 * Math.PI * p + 0.6) + 0.01 * breath
      head.rotation.z = -0.02 * sway
      train.rotation.x = -0.07 - 0.09 * Math.abs(wave)
      return
    }
    const shift = Math.sin(t * 0.45 + seed * 0.05)
    pelvis.position.y = 0
    pelvis.position.x = 0.006 * shift
    pelvis.rotation.y = 0
    pelvis.rotation.z = 0.012 * shift
    chest.rotation.y = 0.03 * Math.sin(t * 0.36 + seed * 0.09)
    chest.rotation.z = -0.02 * shift
    chest.rotation.x = 0.02 + 0.012 * breath
    chest.scale.y = 1 + 0.008 * breath
    head.rotation.y = 0.09 * Math.sin(t * 0.42 + seed * 0.06) + 0.04 * Math.sin(t * 0.9 + seed * 0.1) + gaze
    head.rotation.x = 0.025 + 0.02 * Math.sin(t * 0.33 + seed * 0.05) - voice * 0.03
    head.rotation.z = 0.02 * Math.sin(t * 0.37 + seed * 0.08)
    for (let i = 0; i < 2; i += 1) {
      const leg = legs[i], arm = arms[i]
      leg.femur.rotation.x = 0
      leg.shin.rotation.x = 0
      leg.boot.rotation.x = 0
      leg.hem.rotation.x = 0.012 * breath
      arm.pivot.rotation.x = 0.02 + 0.018 * breath + 0.01 * Math.sin(t * 0.5 + i)
      arm.pivot.rotation.z = arm.s * (0.125 + 0.012 * breath)
      arm.elbow.rotation.x = 0.12 + 0.02 * breath
    }
    train.rotation.x = -0.03 - 0.015 * breath
  }

  return { root: pelvis, face, eyes, brows, mouth, mouthGap, pose }
}

/** 坐姿：椅面中心为原点，前方 -Z。大腿平放、小腿垂下、双手搭膝；
 * 袍摆从腰前翻过膝顶垂下，侧摆贴着椅面边缘翻下去，不穿椅板。蒲团则盘坐成堆叠袍摆。 */
function seatedRig(c: Palette, look: Look, seed: number, material: THREE.MeshStandardMaterial, seatY: number, female: boolean, folded: boolean, bar: boolean) {
  const m = TORSO_SEATED[female ? 'female' : 'male']
  const footLift = 0.46 - seatY + (bar ? 0.248 : 0)
  const floorY = -0.46 + footLift
  const ankleY = floorY + 0.085
  const pelvis = new THREE.Group()

  const lower = new Tailor()
  if (folded) {
    seatedMound(lower, c, 0)
  } else {
    lower.loft(c.robe, [
      [0.004, 0.178, 0.142, 0.022], [0.05, 0.188, 0.148, 0.018], [0.11, 0.18, 0.14, 0.01],
      [0.17, 0.16, 0.12, 0.004], [0.215, 0.146, 0.104, 0],
    ], 22, 0.01)
    // 吧台凳高（0.70）且紧贴吧台前板：膝盖收近、小腿后收踩脚踏，靴尖不顶进吧台。
    const kneeZ = bar ? -0.235 : -0.395
    const shinZ = bar ? -0.25 : -0.405
    const ankleZ = bar ? -0.165 : -0.4
    const toeZ = bar ? ankleZ - 0.13 : -0.56
    for (const s of [-1, 1]) {
      lower.cord(c.robe, [[s * 0.086, 0.098, 0.03], [s * 0.094, 0.1, kneeZ * 0.36], [s * 0.094, 0.098, kneeZ * 0.76], [s * 0.092, 0.094, kneeZ + 0.005]], [0.084, 0.09, 0.088, 0.07], 1, 14)
      lower.bead(c.robe, [s * 0.092, 0.094, kneeZ - 0.012], 0.074, 0.08, 0.072, 14)
      lower.cord(c.robe, [[s * 0.092, 0.06, shinZ], [s * 0.09, -0.12, (shinZ + ankleZ) / 2], [s * 0.088, ankleY + 0.07, ankleZ]], [0.07, 0.06, 0.048], 1, 12)
      lower.cord(c.boot, [[s * 0.09, ankleY + 0.11, ankleZ], [s * 0.09, ankleY - 0.02, ankleZ]], [0.048, 0.05], 1, 10)
      lower.cord(c.boot, [[s * 0.09, floorY + 0.036, ankleZ + 0.05], [s * 0.09, floorY + 0.032, (ankleZ + 0.05 + toeZ) / 2], [s * 0.09, floorY + 0.03, toeZ + 0.05], [s * 0.09, floorY + 0.028, toeZ]], [0.046, 0.05, 0.046, 0.024], 0.62, 10)
      lower.cord(c.trim, [[s * 0.06, floorY + 0.052, toeZ + 0.06], [s * 0.09, floorY + 0.056, toeZ + 0.045], [s * 0.12, floorY + 0.052, toeZ + 0.06]], 0.006, 0.7, 4)
      sideSkirt(lower, c, s, -0.25)
    }
    seatedSkirt(lower, c, { lapY: 0.168, kneeZ, hemY: -0.245, width: female ? 0.172 : 0.178 })
  }
  sashBand(lower, c, m.rings, m.waist, female ? 0.068 : 0.078)
  if (folded) beltCharm(lower, c, [0.055, m.waist + 0.004, -0.104], [0.066, m.waist - 0.008, -0.19], true)
  else beltCharm(lower, c, [0.062, m.waist + 0.004, -0.116], [0.072, m.waist - 0.006, -0.21], true)
  pelvis.add(lower.mesh('M_seated', [0, 0, 0], material))

  const torso = new Tailor()
  torso.loft(c.robe, m.rings, 22)
  crossCollar(torso, c, m.rings, { neckY: m.rings[m.rings.length - 1][0], waistY: m.waist, female })
  torso.cord(c.skin, [[0, m.neck - 0.04, 0.004], [0, m.chin + 0.03, 0]], [0.047, 0.042], 0.95, 10)
  const chest = torso.mesh('M_torso', [0, m.waist, 0], material)
  pelvis.add(chest)

  const head = new THREE.Group()
  head.position.set(0, m.neck - m.waist, -0.004)
  chest.add(head)
  const { face, eyes, brows, mouth, mouthGap } = portrait(new Tailor(), c.skin, c.hair, c.gold.getHex(), c.jade.getHex(), female, look.hairBun, seed)
  face.position.set(0, m.chin - m.neck, -0.006)
  face.scale.setScalar(0.94)
  head.add(face)

  const arms = [-1, 1].map((s) => {
    const pivot = new THREE.Group()
    pivot.position.set(s * m.shoulderX, m.shoulder - m.waist, -0.004)
    chest.add(pivot)
    const elbow: Point = folded ? [s * 0.03, -0.115, -0.075] : [s * 0.014, -0.115, -0.08]
    const wrist: Point = folded ? [s * -0.062, -0.225, -0.19] : bar ? [s * -0.038, -0.186, -0.205] : [s * -0.038, -0.186, -0.226]
    const mid = (u: number): Point => [elbow[0] + (wrist[0] - elbow[0]) * u, elbow[1] + (wrist[1] - elbow[1]) * u, elbow[2] + (wrist[2] - elbow[2]) * u]
    const upper = new Tailor()
    upper.bead(c.robe, [0, -0.006, 0], 0.05, 0.055, 0.052, 12)
    upper.cord(c.robe, [[0, 0.012, 0], [elbow[0] * 0.55, elbow[1] * 0.55, elbow[2] * 0.55], elbow], [0.052, 0.06, 0.07], 0.95, 12)
    pivot.add(upper.mesh(`M_arm:${s}`, [0, 0, 0], material))

    const fore = new Tailor()
    fore.cord(c.robe, [elbow, mid(0.5), wrist], [0.072, 0.078, 0.084], 0.95, 12)
    const dir = new THREE.Vector3(wrist[0] - elbow[0], wrist[1] - elbow[1], wrist[2] - elbow[2]).normalize()
    const cuffIn: Point = [wrist[0] - dir.x * 0.022, wrist[1] - dir.y * 0.022, wrist[2] - dir.z * 0.022]
    const cuffOut: Point = [wrist[0] + dir.x * 0.004, wrist[1] + dir.y * 0.004, wrist[2] + dir.z * 0.004]
    fore.cord(c.trim, [cuffIn, cuffOut], [0.088, 0.088], 0.97, 12)
    const inner: Point = [wrist[0] + dir.x * 0.006, wrist[1] + dir.y * 0.006, wrist[2] + dir.z * 0.006]
    fore.bead(c.shade, inner, 0.078, 0.078, 0.078, 10)
    const palm: Point = [wrist[0] + dir.x * 0.042, wrist[1] + dir.y * 0.042, wrist[2] + dir.z * 0.042]
    fore.bead(c.skin, palm, 0.032, 0.022, 0.04, 10)
    const tips: Point = [palm[0] + dir.x * 0.038, palm[1] + dir.y * 0.038 - 0.004, palm[2] + dir.z * 0.038]
    fore.bead(c.skin, tips, 0.028, 0.016, 0.034, 8)
    fore.bead(c.skin, [palm[0] - s * 0.026, palm[1] - 0.004, palm[2] - 0.006], 0.012, 0.01, 0.018, 6)
    sleeveCurtain(fore, c, elbow, wrist, s, folded ? 0.13 : 0.035)
    pivot.add(fore.mesh(`M_fore:${s}`, [0, 0, 0], material))
    return { s, pivot }
  })

  function pose(t: number, breath: number, voice: number, _distance: number, _total: number, gaze: number) {
    const idle = Math.sin(t * 0.42 + seed * 0.05)
    pelvis.rotation.z = 0.012 * idle
    pelvis.position.x = 0.004 * Math.sin(t * 0.12 + seed * 0.3) // 极慢的重心挪动，坐着的人不是一尊像
    chest.rotation.x = (bar ? -0.06 : folded ? -0.02 : -0.03) + breath * 0.012 + voice * 0.012
    chest.rotation.y = 0.03 * Math.sin(t * 0.34 + seed * 0.08)
    chest.rotation.z = -0.01 * idle
    chest.scale.y = 1 + 0.008 * breath
    head.rotation.y = gaze + 0.12 * Math.sin(t * 0.5 + seed * 0.06) + 0.05 * Math.sin(t * 1.1 + seed * 0.1) * (voice > 0.05 ? 1 : 0.35)
    head.rotation.x = 0.02 + 0.03 * Math.sin(t * 0.8 + seed * 0.05) - voice * 0.045 + (bar ? -0.05 : 0)
    head.rotation.z = 0.02 * Math.sin(t * 0.62 + seed * 0.07)
    for (const arm of arms) {
      const lift = voice * (arm.s > 0 ? 0.11 : 0.04) + 0.012 * breath
      arm.pivot.rotation.x = lift
      arm.pivot.rotation.z = arm.s * 0.018 * breath
    }
  }

  return { root: pelvis, face, eyes, brows, mouth, mouthGap, pose }
}

/** 全程序化角色：不再拼接方块 GLB，身形、衣装、发式都由 Tailor 放样生成，
 * 坐姿与站姿共用同一张脸与同一套呼吸/眨眼/口型表现。 */
export function dressActor(source: THREE.Object3D, name: string, look: Look, seatY?: number) {
  const seed = hashName(name), c = colors(look, seed)
  const female = look.gender === 'Female', seated = seatY !== undefined
  const folded = seated && seatY < 0.3, bar = seated && seatY > 0.58
  const material = new THREE.MeshStandardMaterial({ name: 'M_actor', vertexColors: true, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide })
  const group = new THREE.Group()
  group.name = source.name
  const rig = seated
    ? seatedRig(c, look, seed, material, seatY, female, folded, bar)
    : standingRig(c, look, seed, material, female)
  group.add(rig.root)
  const { eyes, brows, mouth, mouthGap } = rig
  const phase = (seed % 127) * 0.051

  let emphasis = 0
  // 口型：voice 是 60fps 的原始 RMS，直接喂给缩放会抖成「电流嘴」。张得快、闭得慢的非对称阻尼
  // 才接近说话的样子（辅音瞬间张开，元音收尾拖长），也顺手滤掉单帧尖峰。
  let mouthOpen = 0
  let lastTime = 0
  function update(t: number, distance = 0, total = 0, voice = 0, gaze = 0) {
    const breath = Math.sin(t * 1.63 + phase)
    const blinkCycle = 3.1 + (seed % 17) / 10
    const blinkTime = (t + phase) % blinkCycle
    const blink = blinkTime < 0.17 ? Math.sin(Math.PI * blinkTime / 0.17) ** 2 : 0
    // 首帧（lastTime 还是 0）以及掉帧时 dt 会异常大，直接兜底成 0 / 封顶，避免口型瞬间弹开。
    const dt = lastTime > 0 && t > lastTime ? Math.min(t - lastTime, 0.1) : 0
    const target = clamp01(voice)
    mouthOpen = THREE.MathUtils.damp(mouthOpen, target, target > mouthOpen ? 46 : 13, dt)

    eyes.scale.y = 1 - blink * 0.94
    // 极小的眼动：完全静止的眼球是最像「纸人」的细节。
    eyes.rotation.y = 0.026 * Math.sin(t * 0.83 + phase) + 0.011 * Math.sin(t * 0.31 + phase * 2)
    // 唇面：开口位移全在 morph 里，不再叠加旧的纵向拉伸（拉伸会把下唇拽到下巴上、把唇线拉粗）。
    // 只留一点点横向展开，让元音口型有宽窄变化。
    mouth.scale.set(1 + mouthOpen * 0.05, 1, 1)
    if (mouth.morphTargetInfluences) mouth.morphTargetInfluences[0] = mouthOpen
    // 暗腔只随张嘴露出来：闭合时压成一条藏在唇缝后面的窄缝。
    mouthGap.scale.set(1 + mouthOpen * 0.08, 0.1 + mouthOpen * 1.34, 1)
    brows.position.y = 0.14 + breath * 0.0012 + mouthOpen * 0.0042
    brows.rotation.z = Math.sin(t * 0.53 + phase) * 0.025
    brows.rotation.x = -mouthOpen * 0.05
    // Let the jaw articulate syllables, but keep shoulder and hand movements slower.
    emphasis = THREE.MathUtils.damp(emphasis, voice, 4, Math.max(0, t - lastTime))
    lastTime = t
    rig.pose(t, breath, emphasis, distance, total, gaze)
  }
  update(0)
  return { group, update }
}

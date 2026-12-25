import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'
import { clamp, lerp } from './noise'
import { UPPER_ARM, FOREARM } from './figureModel'
import { buildFigure, type FigureRig } from './people'
import { WATER_Y } from './district'
import { box, cyl } from './shopKit'

/** 两条直航道以半圆相接。南端的回转区留在末级水埠与水闸之间，给长橹让出扫掠空间。 */
const RADIUS = 2.25, NORTH = -48.4, SOUTH = 36.8
const STRAIGHT = SOUTH - NORTH, BEND = Math.PI * RADIUS
const LOOP = 2 * (STRAIGHT + BEND), SPEED = 0.68
export const BOAT_PERIOD = LOOP / SPEED
const BOATS = [
  { length: 4.85, offset: 0.06,  robe: 0x3f6668, rate: 1.62, phase: 0.2 },
  { length: 4.45, offset: 0.40,  robe: 0x87553c, rate: 1.49, phase: 1.9 },
  { length: 4.62, offset: 0.735, robe: 0x4e5c76, rate: 1.70, phase: 3.3 },
]
const DECK = 0.14, LOCK_Y = 0.62
const HANDLE = 0.78, GRIP = 0.105, BLADE = -1.18
const TRAIL_LENGTH = 7, TRAIL_ROWS = 32

// 按弧长取样，正 Z 是船头。相同平均航速保持间隔；首尾两端的侧倾平滑归零。
const track = { x: 0, z: 0, yaw: 0, bank: 0 }
function sampleRoute(distance: number) {
  const s = THREE.MathUtils.euclideanModulo(distance, LOOP)
  const east = s < STRAIGHT + BEND
  const local = east ? s : s - STRAIGHT - BEND
  const side = east ? 1 : -1
  const angle = Math.max(0, local - STRAIGHT) / RADIUS
  track.x = side * RADIUS * Math.cos(angle)
  track.z = (east ? SOUTH : NORTH) - side * (Math.min(local, STRAIGHT) + RADIUS * Math.sin(angle))
  track.yaw = (east ? Math.PI : 0) + angle
  track.bank = Math.sin(angle)
  return track
}

// 扫掠船壳、甲板及竹篷。每条横断面的采样顺序决定法线朝向。
function strip(rows: number, cols: number, point: (t: number, u: number) => number[], reverse = false) {
  const pos: number[] = [], uv: number[] = [], indices: number[] = []
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= cols; j++) {
      pos.push(...point(i / rows, j / cols))
      uv.push(j / cols, i / rows * 2)
      if (i === rows || j === cols) continue
      const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1
      if (reverse) indices.push(a, c, b, b, c, d)
      else indices.push(a, b, c, b, d, c)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function tube(points: number[][], radius: number, radial = 4) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)))
  return new THREE.TubeGeometry(curve, Math.max(8, points.length - 1), radius, radial, false)
}

/** 零点就是水线：舱底吃水 20cm，木甲板高出水面，船尾保留站位，船头收尖上翘。 */
function buildHull(materials: WorldMaterials, L: number, lockZ: number) {
  const b = new GeoBuilder(materials, Math.round(L * 1000))
  b.aoFloor = 0.84
  function profile(t: number) {
    const s = 2 * t - 1
    const taper = s < 0 ? 1 - 0.62 * (-s) ** 3 : Math.max(0.04, 1 - s ** 3.2) ** 0.68
    const keel = -0.20 + 0.23 * Math.abs(s) ** 2.8 + 0.07 * Math.max(0, s) ** 3
    const rim = 0.32 + 0.05 * s * s + (s > 0 ? 0.16 : 0.04) * s ** 3
    return { w: 0.15 * L * taper, keel, rim, z: (t - 0.5) * L }
  }
  function section(t: number, u: number, inner = false) {
    const { w, keel, rim, z } = profile(t)
    return [w * u * (inner ? 0.95 : 1), lerp(keel + (inner ? 0.03 : 0), rim, Math.abs(u) ** 2.35), z]
  }
  b.add('timber', strip(30, 10, (t, u) => section(t, 2 * u - 1)), { color: 0xce956b, jitter: 0.011 })
  b.add('timber', strip(30, 10, (t, u) => section(t, 2 * u - 1, true), true), { color: 0x976e54, jitter: 0.009 })
  for (const end of [0, 1]) {
    const { rim, z } = profile(end)
    const face = new THREE.Shape()
    for (let j = 0; j <= 10; j++) {
      const [x, y] = section(end, j / 5 - 1)
      if (j === 0) face.moveTo(x, y)
      else face.lineTo(x, y)
    }
    const cap = new THREE.ShapeGeometry(face)
    if (!end) cap.rotateY(Math.PI)
    b.add('timber', cap, { pos: [0, 0, z], color: 0x68452a })
    b.add('timber', box(profile(end).w * 2, 0.06, 0.08), { pos: [0, rim, z], color: 0x60412a })
  }
  const deckPoint = (t: number, u: number) => {
    const { w, keel, rim, z } = profile(t)
    const width = w * ((DECK - keel) / (rim - keel)) ** (1 / 2.35)
    return [width * u, DECK, z]
  }
  b.add('timber', strip(24, 3, (t, u) => deckPoint(t, 1 - 2 * u)), { color: 0xfbd49a, jitter: 0.012 })
  for (const side of [-1, 1]) {
    const rail = Array.from({ length: 17 }, (_, i) => section(i / 16, side))
    b.add('timber', tube(rail, 0.048, 8), { color: 0xbf8756, jitter: 0.01 })
    b.add('solid', tube(Array.from({ length: 17 }, (_, i) => section(i / 16, side * 0.94)), 0.017), { color: 0xb88d58 })
    // 水线之上的两道搭接舷板，黑漆嵌缝与窄铜边沿艏艉收尖。
    for (const level of [0.81, 0.9]) {
      const edge = Array.from({ length: 17 }, (_, i) => {
        const [x,y,z] = section(i/16,side*level)
        return [x + side*0.008,y,z]
      })
      b.add('solid',tube(edge,0.012),{ color: level === 0.81 ? 0x34251e : 0xa76b36, jitter: 0.01 })
    }
    for (const f of [0.26, 0.64]) {
      const seam = Array.from({ length: 15 }, (_, i) => deckPoint(0.025 + i * 0.068, f * side))
      b.add('solid', tube(seam, 0.007), { color: 0x593b28 })
    }
  }
  // 油篾防雨篷：篷布在竹骨间微垂，篷口与中箍加粗，端部配卷帘。
  const ink = L > 4.8 ? 0x364743 : L < 4.6 ? 0x50453b : 0x34434e
  const trim = L > 4.8 ? 0xab5030 : L < 4.6 ? 0x31706a : 0x914238
  function hood(t: number, u: number, lift = 0) {
    const a = u * Math.PI, drape = 0.013 * Math.cos(t * Math.PI * 16)
    return [Math.cos(a) * (L * 0.126 + lift + drape), 0.295 + Math.sin(a) * (L * 0.174 + lift + drape), L * lerp(-0.205, 0.225, t)]
  }
  b.add('leaf', strip(24, 20, hood), { color: ink, groundAo: false, jitter: 0.018 })
  for (let k = 0; k <= 8; k++) {
    const heavy = k % 4 === 0
    const rib = Array.from({ length: 19 }, (_, i) => hood(k / 8, i / 18, 0.006))
    b.add('solid', tube(rib, heavy ? 0.028 : 0.012), { color: heavy ? 0x9b6d44 : 0x685035, jitter: 0.01 })
    for (const side of [-1, 1]) {
      const [x, y, z] = hood(k / 8, side < 0 ? 1 : 0)
      b.add('solid', cyl(0.034, 0.034, 0.1, 7), { pos: [x, y + 0.059, z], color: trim })
    }
  }
  for (const u of [0.06, 0.5, 0.94]) {
    const rail = Array.from({ length: 9 }, (_, i) => hood(i / 8, u, 0.015))
    b.add('timber', tube(rail, 0.018), { color: 0xe6bb8d })
  }
  for (const end of [0, 1]) {
    const z = hood(end, 0)[2]
    for (const s of [-1, 1]) {
      b.add('timber', cyl(0.028, 0.037, 0.21, 8), { pos: [s * L * 0.118, 0.245, z], color: 0xc18a57 })
    }
    // 舱口卷帘束在前后篷梁下，帘头留短褶。
    const y = 0.29 + L * 0.124
    b.add('solid', cyl(0.061, 0.061, L * 0.16, 14), { pos: [0, y, z], rot: [0, 0, Math.PI / 2], color: 0xb7986b })
    for (const s of [-1, 1]) {
      b.add('solid', cyl(0.065, 0.065, 0.031, 12), { pos: [s * L * 0.05, y, z], rot: [0, 0, Math.PI / 2], color: trim })
    }
    b.add('leaf', strip(3, 20, (t, u) => [(u - 0.5) * L * 0.159, y - 0.115 * t + t * 0.025 * Math.cos(10*Math.PI*u), z + (2*end-1) * (0.017 + 0.014*Math.sin(20*Math.PI*u))]), { color: trim, jitter: 0.01 })
  }
  // 竹篙挑一盏小纱灯；船灯不加入静态代理，水中光斑由实时船位驱动。
  const postZ = L * 0.35, tipZ = L * 0.409
  b.add('timber', tube([[0, DECK, postZ], [0, 0.82, postZ], [0, 1.14, postZ + 0.04], [0, 1.17, tipZ + 0.055]], 0.023), { color: 0xefcc91 })
  b.add('solid', cyl(0.009, 0.009, 0.157, 6), { pos: [0, 1.091, tipZ], color: 0x533224 })
  b.add('lanternPaper', new THREE.SphereGeometry(1, 10, 7), { pos: [0, 0.864, tipZ], scale: [0.125, 0.182, 0.125], color: L > 4.6 ? 0xffb453 : 0xff7132, groundAo: false, jitter: 0 })
  for (const sy of [-1, 1]) {
    b.add('solid', cyl(0.084, 0.084, 0.031, 12), { pos: [0, 0.864 + sy * 0.146, tipZ], color: 0x513428 })
    b.add('solid', cyl(0.121, 0.121, 0.009, 14), { pos: [0, 0.864 + sy * 0.056, tipZ], color: 0x9d4924 })
  }
  b.add('solid', cyl(0.012, 0.028, 0.146, 9), { pos: [0, 0.633, tipZ], color: 0xad3c24 })
  // 青釉酒瓮有肩颈、翻口、红布泥封；沿舷堆盘缆与竹编鱼篓。
  const jar = [[0,0],[0.092,0],[0.103,0.029],[0.134,0.179],[0.13,0.222],[0.076,0.269],[0.074,0.306],[0.086,0.31],[0.086,0.33]]
  b.add('solid', new THREE.LatheGeometry(jar.map(([x,y]) => new THREE.Vector2(x,y)), 10), { pos: [0.16, DECK, L * 0.29], color: 0x507a74, jitter: 0.012 })
  b.add('leaf', strip(3, 20, (t,u) => {
    const a = 2 * Math.PI * u, r = t * (0.102 + 0.014*Math.cos(8*a))
    return [0.16 + Math.cos(a)*r, DECK + 0.354 - 0.071*t**3, L*0.29 + Math.sin(a)*r]
  }), { color: 0xb6321d })
  const rope = Array.from({ length: 36 }, (_, i) => {
    const a = i * 0.74, r = 0.058 + i * 0.0032
    return [-0.187 + r*Math.cos(a), DECK + 0.022 + 0.004*Math.cos(a*3), L*0.3 + r*Math.sin(a)]
  })
  b.add('solid', tube(rope, 0.0155, 5), { color: 0xd5af74 })
  for (const z of [-0.215, 0.216]) {
    b.add('timber', box(0.96,0.06,0.174), { pos: [0, DECK + 0.113, L*z], color: 0xe7b873 })
  }
  for (const side of [-1, 1]) {
    const x = 0.38 * side, z = -L * 0.235
    b.add('solid', cyl(0.124,0.087,0.205,9), { pos: [x, DECK+0.213, z], color: 0xa87948 })
    for (let k = 0; k < 5; k++) {
      b.add('solid', cyl(0.097+0.008*k,0.097+0.008*k,0.015,9), { pos: [x, DECK+0.137+k*0.044, z], color: k % 2 ? 0xb88d51 : 0xd4aa66 })
    }
    b.add('solid', cyl(0.107,0.107,0.012,14), { pos: [x, DECK+0.316, z], color: 0x433124 })
  }
  b.add('timber', cyl(0.05, 0.065, LOCK_Y - DECK, 8), { pos: [0, (LOCK_Y + DECK) / 2, lockZ], color: 0x60422d })
  b.add('solid', new THREE.SphereGeometry(0.085, 8, 6), { pos: [0, LOCK_Y, lockZ], color: 0xb58d4c })
  const hull = b.build('scull-boat')
  for (const mesh of hull.children) mesh.userData.skipReflection = true
  return hull
}

function buildOar(materials: WorldMaterials) {
  const b = new GeoBuilder(materials, 9251)
  b.add('timber', cyl(0.033, 0.048, HANDLE - BLADE, 8), { pos: [0, 0, (HANDLE + BLADE) / 2], rot: [Math.PI / 2, 0, 0], color: 0xb38150 })
  b.add('solid', new THREE.SphereGeometry(1, 12, 6), { pos: [0, 0, BLADE], scale: [0.15, 0.033, 0.4], color: 0xa77448 })
  b.add('timber', cyl(0.031, 0.031, 0.38), { pos: [0, 0, HANDLE], rot: [0, 0, Math.PI / 2], color: 0x674027 })
  return b.build('sculling-oar')
}

const down = new THREE.Vector3(0, -1, 0)
const target = new THREE.Vector3(), elbow = new THREE.Vector3(), pole = new THREE.Vector3()
const inverse = new THREE.Quaternion()

/** 先把真实握点变换到肩膀所在的躯干坐标系，再用两段臂长定位肘部。 */
function reachOar(rower: FigureRig, oar: THREE.Group, side: number) {
  const arm = side < 0 ? rower.armL : rower.armR
  const sleeve = side < 0 ? rower.sleeveL : rower.sleeveR
  // 船夫朝向船尾，左右手与船体的 X 方向相反。
  oar.localToWorld(target.set(-side * GRIP, 0, HANDLE))
  rower.torso.worldToLocal(target).sub(arm.position)
  const distance = clamp(target.length(), Math.abs(UPPER_ARM - FOREARM) + 0.001, UPPER_ARM + FOREARM - 0.001)
  target.normalize()
  const along = (UPPER_ARM ** 2 - FOREARM ** 2 + distance ** 2) / (2 * distance)
  pole.set(side * 0.64, -1, -0.2)
  pole.addScaledVector(target, -pole.dot(target)).normalize()
  elbow.copy(target).multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, UPPER_ARM ** 2 - along ** 2)))
  target.multiplyScalar(distance).sub(elbow).normalize()
  arm.quaternion.setFromUnitVectors(down, elbow.normalize())
  sleeve.quaternion.setFromUnitVectors(down, target.applyQuaternion(inverse.copy(arm.quaternion).invert()))
}

function scull(rower: FigureRig, oar: THREE.Group, phase: number) {
  const swing = Math.sin(phase), drive = Math.sin(phase * 2 + 0.3)
  oar.rotation.set(-0.71 + 0.026 * drive, 0.38 * swing, 0.55 * Math.cos(phase), 'YXZ')
  rower.body.position.set(-0.043 * swing, -0.012 * (1 + drive), 0)
  rower.upper.rotation.set(0.13 + 0.06 * drive, -0.22 * swing, 0.115 * swing)
  rower.head.rotation.set(0.05 - 0.04 * drive, 0.22 * Math.sin(phase * 0.5), -0.06 * swing)
  rower.skirt.rotation.z = 0.04 * swing
  reachOar(rower, oar, -1)
  reachOar(rower, oar, 1)
}

const WAKE_FRAGMENT = [
  'uniform float uTime, uOpacity;',
  'varying vec2 vWakeUv;',
  'float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 34.32); return fract(p.x * p.y); }',
  'float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }',
  'void main() {',
  '  float age = vWakeUv.y;',
  '  float side = abs(vWakeUv.x);',
  '  float n = vnoise(vec2(vWakeUv.x * 4.2 + 7.3, age * 17.0 - uTime * 0.92));',
  '  float n2 = vnoise(vec2(vWakeUv.x * 10.0 + 1.8, age * 37.0 - uTime * 1.45));',
  '  float drift = 0.18*(n-0.5) + 0.081*(n2-0.5);',
  '  float outerD = abs(side - (0.61 + age*0.19 + drift));',
  '  float outer = 1.0 - smoothstep(0.009,0.078 + 0.08*age,outerD);',
  '  float swirl = 0.5 + 0.5*cos(31.0*side - 53.0*age + n*6.0 - uTime*2.0);',
  '  float churn = (1.0-smoothstep(0.0,0.51,side)) * (1.0-age);',
  '  float broken = smoothstep(0.40,0.82,n * 0.62 + n2 * 0.52 + 0.09*swirl);',
  '  float fade = smoothstep(0.0,0.09,age) * (1.0-smoothstep(0.24,0.96,age));',
  '  float alpha = (0.42*outer + churn*(0.23+0.39*swirl)) * broken * fade * uOpacity;',
  '  gl_FragColor = vec4(vec3(0.42,0.63,0.60),alpha);',
  '}',
].join('\n')

function buildWake() {
  const geometry = strip(TRAIL_ROWS, 1, () => [0, WATER_Y + 0.012, 0])
  const pos = geometry.attributes.position as THREE.BufferAttribute
  pos.setUsage(THREE.DynamicDrawUsage)
  for (let i = 0; i < pos.count; i++) geometry.attributes.uv.setXY(i, i % 2 ? 1 : -1, Math.floor(i / 2) / TRAIL_ROWS)
  const material = new THREE.ShaderMaterial({
    name: 'scull-wake-foam', transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.8 } },
    vertexShader: 'varying vec2 vWakeUv; void main() { vWakeUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: WAKE_FRAGMENT,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  function update(time: number, distance: number, length: number, phase: number) {
    material.uniforms.uTime.value = time
    material.uniforms.uOpacity.value = 0.74 + 0.15 * Math.cos(2 * phase)
    // 取之前经过的船尾位置，转弯后浪痕仍留在水面，不跟船一起转。
    for (let i = 0; i <= TRAIL_ROWS; i++) {
      const age = i / TRAIL_ROWS
      const p = sampleRoute(distance - age * TRAIL_LENGTH)
      const s = Math.sin(p.yaw), c = Math.cos(p.yaw)
      const x = p.x - s * length * 0.42, z = p.z - c * length * 0.42
      const w = 0.54 + age * 0.98
      pos.setXYZ(i * 2, x - c * w, WATER_Y + 0.012, z + s * w)
      pos.setXYZ(i * 2 + 1, x + c * w, WATER_Y + 0.012, z - s * w)
    }
    pos.needsUpdate = true
  }
  return { mesh, update }
}

export function buildBoatFleet(materials: WorldMaterials) {
  const group = new THREE.Group()
  group.name = 'scull-fleet'
  const boats = BOATS.map(({ length, robe, offset, rate, phase }, i) => {
    const root = new THREE.Group()
    root.name = 'scull-boat-' + i
    const waterFootprint = new THREE.Vector4()
    root.userData.waterFootprint = waterFootprint
    const lockZ = -length / 2 + 0.035
    const oar = buildOar(materials)
    oar.position.set(0, LOCK_Y, lockZ)
    const rower = buildFigure(materials, {
      x: 0, y: DECK, z: lockZ + 0.93, yaw: Math.PI, hat: 'cone', gender: 'male', robe, act: 'scull', scale: 0.97,
    })
    rower.root.name = 'boatman'
    rower.legL.position.set(-0.14, 0, 0.045)
    rower.legR.position.set(0.14, 0, -0.045)
    const wake = buildWake()
    wake.mesh.name = 'scull-wake-' + i
    root.add(buildHull(materials, length, lockZ), oar, rower.root)
    group.add(root, wake.mesh)
    return { root, oar, rower, wake, length, offset, rate, phase, waterFootprint }
  })
  function update(time: number) {
    for (const boat of boats) {
      const { root, oar, rower, wake, length, offset, rate, phase } = boat
      const stroke = time * rate + phase
      const distance = offset * LOOP + time * SPEED + 0.019 * Math.sin(2 * stroke)
      const p = sampleRoute(distance)
      const heave = 0.018 * Math.sin(time * 1.78 + phase) + 0.008 * Math.sin(stroke * 2)
      const roll = 0.032 * p.bank + 0.018 * Math.sin(stroke - 0.35)
      root.position.set(p.x, WATER_Y + heave, p.z)
      root.rotation.set(0.009 * Math.sin(2 * stroke), p.yaw, roll, 'YXZ')
      boat.waterFootprint.set(p.x, p.z, Math.sin(p.yaw), Math.cos(p.yaw))
      scull(rower, oar, stroke)
      wake.update(time, distance, length, stroke)
    }
  }
  update(0)
  return { group, update }
}

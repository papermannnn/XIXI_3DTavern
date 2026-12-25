import * as THREE from 'three'
import { pineAtlas } from './world/mountainPines'
import { Rng, clamp, fbm2, lerp, smoothstep } from './world/noise'

export const landmarks = ['bridge', 'shrine', 'mist'] as const
export type Landmark = typeof landmarks[number]
type XYZ = [number, number, number]
const { PI, sin, cos, abs } = Math
const shrine: XYZ = [4.15, 1, -1.6]
const crossing: XYZ = [-2.1, 0, 3.6]
const river = (z: number) => -0.55 - 1.42 * sin((z - 1.15) * 0.57) + 0.24 * sin(z * 1.15)
const width = (z: number) => 1.25 + 0.85 * smoothstep(0, 4, z) + 0.24 * sin(z * 0.82)
const trail = (z: number) => -4.7 + 0.8 * sin((z + 0.25) * 1.4)

// 同一高度场供岩岸、松木、石级取样。两岸在水面以下相接，桥头和祠前留出台地。
const ridges = [
  [-9, -4, 4.7, 3.7, 5], [-7, -6.1, 3.7, 1.6, 3.1], [-4.6, -8.2, 3.2, 3.5, 3.6],
  [5.8, -7, 3.6, 4.1, 3.9], [9.4, -5.8, 5.6, 2.6, 4.3], [10.4, -2, 3.1, 3.9, 5.4],
  [-10, 1.8, 2.5, 3.5, 3.7], [8.3, 4.2, 1.7, 3.2, 4.6],
]
function height(x: number, z: number) {
  const edge = abs(x - river(z)) - width(z)
  const n = fbm2(x * 0.56, z * 0.47, 3) - 0.5
  const cut = fbm2(x * 1.8, z * 0.92, 3) - 0.5
  let rock = 0
  for (const [cx, cz, h, rx, rz] of ridges) {
    const dz = (z - cz + n * 1.1) / rz
    const dx = (x - cx + n + cut * 0.74 - 0.6 * dz) / rx
    const d = Math.hypot(dx, dz)
    if (d < 1) rock = Math.max(rock, h * (1 - smoothstep(0.1, 0.92, d)) * (1 + cut * 0.33))
  }
  const bank = smoothstep(-0.62, 0.85, edge + cut * 0.42)
  const floor = 0.76 + n * 0.48 + cut * 0.16 + 0.62 * smoothstep(2, -5, z)
  const ground = -0.28 + bank * (floor + rock)
  const terrace = Math.max(abs(x - shrine[0]) / 1.95, abs(z - shrine[2]) / 1.65)
  return lerp(shrine[1], ground, smoothstep(0.86, 1.46, terrace))
}

// 静态木构、碎石和栏杆按几何体批绘，动画只移动各自的分组。
class Details extends THREE.Group {
  private batches = new Map<THREE.BufferGeometry, { matrix: THREE.Matrix4; color: number }[]>()
  private block = new THREE.BoxGeometry()
  private pebble = new THREE.IcosahedronGeometry(0.5, 0)

  part(color: number, at: XYZ, size: XYZ, rotation: XYZ = [0, 0, 0], shape: THREE.BufferGeometry = this.block) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation))
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...at), q, new THREE.Vector3(...size))
    if (!this.batches.has(shape)) this.batches.set(shape, [])
    this.batches.get(shape)!.push({ matrix, color })
  }

  stone(color: number, at: XYZ, size: XYZ, yaw: number) {
    this.part(color, at, size, [0.14, yaw, -0.12], this.pebble)
  }

  finish() {
    for (const [geometry, pieces] of this.batches) {
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial(), pieces.length)
      pieces.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, new THREE.Color(color))
      })
      mesh.castShadow = mesh.receiveShadow = true
      this.add(mesh)
    }
    this.batches.clear()
  }
}

function valley(scene: THREE.Scene, rng: Rng) {
  const land = new THREE.PlaneGeometry(36, 27, 224, 172).rotateX(-PI / 2).translate(0, 0, -1.5)
  const vertices = land.getAttribute('position')
  const hues: number[] = []
  const color = new THREE.Color()
  const moss = new THREE.Color(0x849459), sand = new THREE.Color(0xb5a073), shale = new THREE.Color(0x35545a)
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i), y = height(x, z)
    vertices.setY(i, y)
    const wash = fbm2(x * 0.77, z * 0.64, 3)
    color.set(0x194c43).lerp(moss, smoothstep(0.2, 0.88, wash))
    color.lerp(shale, smoothstep(1, 2, y) * 0.83)
    color.lerp(sand, 1 - smoothstep(0.04, 0.43, y)).multiplyScalar(rng.range(0.81, 1.14))
    hues.push(color.r, color.g, color.b)
  }
  land.setAttribute('color', new THREE.Float32BufferAttribute(hues, 3))
  land.computeVertexNormals()
  const ground = new THREE.Mesh(land, new THREE.MeshLambertMaterial({ vertexColors: true }))
  ground.receiveShadow = true
  scene.add(ground)

  // 河槽跟随两岸，远处接天光，近水留深青与细碎的横向反光。
  const stream = new THREE.PlaneGeometry(2, 27, 32, 240).rotateX(-PI / 2).translate(0, 0, -1.5)
  const water = stream.getAttribute('position')
  const inks: number[] = []
  const sky = new THREE.Color(0xa6c5b5), shallows = new THREE.Color(0x6fbb9f)
  for (let i = 0; i < water.count; i++) {
    const t = water.getX(i), z = water.getZ(i)
    const x = river(z) + t * (width(z) + 0.54)
    water.setX(i, x)
    color.set(0x15505a).lerp(shallows, smoothstep(0.35, 0.88, abs(t)) * 0.81)
    color.lerp(sky, 0.7 * smoothstep(4, -7, z)).multiplyScalar(0.65 + 0.68 * fbm2(x * 1.4, z * 14, 2))
    inks.push(color.r, color.g, color.b)
  }
  stream.setAttribute('color', new THREE.Float32BufferAttribute(inks, 3))
  const surface = new THREE.Mesh(stream, new THREE.MeshLambertMaterial({ vertexColors: true }))
  surface.receiveShadow = true
  scene.add(surface)
  const glints = new THREE.InstancedMesh(new THREE.PlaneGeometry().rotateX(-PI / 2),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.62, depthWrite: false }), 520)
  for (let i = 0; i < glints.count; i++) {
    const z = rng.range(-9, 10), u = rng.range(-1, 1), x = river(z) + u * width(z)
    const gold = abs(x + 0.8 + sin(z) * 0.25) < rng.range(0.04, 0.73)
    glints.setMatrixAt(i, new THREE.Matrix4().makeScale(rng.range(0.03, 0.36), 1, rng.range(0.009, 0.035)).setPosition(x, 0.018, z))
    glints.setColorAt(i, color.set(gold ? 0xffdf96 : rng.pick([0x94d5c1, 0x2b6c6b, 0xcbe4cd])))
  }
  scene.add(glints)
  return glints
}


function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 96
  const g = c.getContext('2d')!; const halo = g.createRadialGradient(48, 48, 1, 48, 48, 47)
  halo.addColorStop(0, 'rgba(255,244,208,1)'); halo.addColorStop(0.16, 'rgba(255,200,117,.9)')
  halo.addColorStop(0.43, 'rgba(255,162,78,.25)'); halo.addColorStop(1, 'rgba(255,145,65,0)')
  g.fillStyle = halo; g.fillRect(0, 0, 96, 96)
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex
}
function cloudTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128
  const g = c.getContext('2d')!
  const rng = new Rng(711); g.globalCompositeOperation = 'source-over'
  for (let i = 0; i < 34; i++) {
    const x = rng.range(18, 238), y = rng.range(43, 86), rx = rng.range(20, 49), ry = rng.range(8, 24)
    g.save(); g.translate(x, y); g.scale(1, ry / rx)
    const gradient = g.createRadialGradient(0, 0, 0, 0, 0, rx)
    gradient.addColorStop(0, 'rgba(246,250,233,.37)'); gradient.addColorStop(.46, 'rgba(230,244,225,.17)')
    gradient.addColorStop(1, 'rgba(216,238,219,0)')
    g.fillStyle = gradient; g.beginPath(); g.arc(0, 0, rx, 0, PI * 2); g.fill(); g.restore()
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex
}
function tileTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d')!
  g.fillStyle = '#486b65'; g.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 8; i++) {
    const x = i * 16, tile = g.createLinearGradient(x, 0, x + 16, 0)
    tile.addColorStop(0, '#1c373a'); tile.addColorStop(.28, '#76948a'); tile.addColorStop(.5, '#3f6662'); tile.addColorStop(1, '#1b3235')
    g.fillStyle = tile; g.fillRect(x + 1, 0, 14, 128)
    g.fillStyle = 'rgba(201,187,130,.25)'; g.fillRect(x + 1, 0, 1, 128)
  }
  for (let j = 0; j < 8; j++) {
    g.strokeStyle = 'rgba(9,29,33,.5)'; g.lineWidth = 2; g.beginPath()
    g.moveTo(0, j * 16 + 13); g.quadraticCurveTo(64, j * 16 + 8, 128, j * 16 + 13); g.stroke()
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex
}

// 后山用多层脊线叠出高远感，近峰受金辉、背坡压入青黛，而不是排成一列锥体。
function backdrop(scene: THREE.Scene) {
  const peaks = [
    [-14.7, -10.4, 5.9, 4.9, 4.4], [-10.3, -9.2, 4.5, 2.3, 3.3], [-6.2, -10.7, 6.7, 2.7, 4.4],
    [-2.7, -11.3, 4.3, 1.9, 3.3], [1.4, -10.7, 6.4, 3.0, 4.0], [5.9, -9.9, 5.5, 2.5, 3.6],
    [9.5, -11.1, 6.8, 3.1, 4.2], [13.7, -10.4, 5.1, 3.8, 4.0], [-18.9, -11.3, 5.7, 3.8, 3.9],
    [-4.4, -9.3, 4.1, 2.0, 2.6], [7.8, -9.4, 3.5, 2.3, 2.3], [12.4, -9.7, 4.4, 1.9, 2.4],
  ]
  const make = (far: boolean) => {
    const geometry = new THREE.PlaneGeometry(far ? 64 : 44, far ? 17 : 14, 152, 54).rotateX(-PI / 2)
    geometry.translate(0, 0, far ? -20.2 : -10.3)
    const pos = geometry.getAttribute('position'), colors: number[] = [], col = new THREE.Color()
    const base = new THREE.Color(far ? 0x648486 : 0x224c50), mid = new THREE.Color(far ? 0x91a49b : 0x476f69)
    const high = new THREE.Color(far ? 0xb4b8a1 : 0x90a18b), gild = new THREE.Color(far ? 0xd2c8a4 : 0xcfbd8c)
    const range = far ? [[-21, -21, 7, 10, 6], [-9, -22, 7, 6, 6], [-2, -20, 5, 5, 6], [6, -22, 6, 8, 6], [17, -21, 7, 9, 6]] : peaks
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i)
      const fold = fbm2(x * .55 + z * .16, z * .35 - x * .1, 3) - .5
      const fault = fbm2(x * .22, z * .12, 2) - .5
      let h = 0
      for (const [px, pz, ph, pw, pd] of range) {
        const dx = (x - px + 1.65 * fold) / pw, dz = (z - pz + 1.75 * fault) / pd
        const d = Math.hypot(dx + .25 * dz, dz)
        if (d < 1) h = Math.max(h, ph * (1 - .78 * smoothstep(.06, .64, d) - .22 * smoothstep(.4, 1, d)) * (1 + .28 * fold))
      }
      const n = fbm2(x * .34 + 9, z * .29, 3)
      if (h < 0.16 && !far) h = -0.38
      pos.setY(i, h - 0.12 + (h > 0 ? (n - .5) * .28 : 0))
      const level = clamp(h / (far ? 10 : 6.5), 0, 1)
      col.copy(base).lerp(mid, smoothstep(.08, .48, level)).lerp(high, smoothstep(.44, .93, level))
      const sunlight = smoothstep(.25, .85, fbm2(x * .23, z * .19 + 4, 3)) * smoothstep(.3, .82, level)
      col.lerp(gild, sunlight * (far ? .28 : .39)).multiplyScalar(far ? .84 : .78 + .25 * n)
      colors.push(col.r, col.g, col.b)
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, far ? new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }) : new THREE.MeshLambertMaterial({ vertexColors: true }))
    scene.add(mesh)
  }
  make(true); make(false)
  const clouds = cloudTexture()
  for (let i = 0; i < 6; i++) {
    const mat = new THREE.SpriteMaterial({ map: clouds, color: i % 2 ? 0xb1cbb9 : 0xd1d9bd, transparent: true, opacity: .21, depthWrite: false })
    const bank = new THREE.Sprite(mat)
    bank.position.set(-10.5 + i * 4.5, 2.05 + (i % 3) * .78, -8.5 - (i % 2) * 1.25)
    bank.scale.set(10.5 + (i % 3), 2.1 + (i % 2) * .7, 1); scene.add(bank)
  }
  const halo = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe2a1, transparent: true, opacity: .74, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
  const sun = new THREE.Sprite(halo); sun.position.set(6.8, 7.5, -15); sun.scale.set(5.2, 5.2, 1); scene.add(sun)
}

// 植被与石岸沿河道留白。松冠沿用项目的虬枝图集，近景用交错树冠而非锥体。
function banks(scene: THREE.Scene, rng: Rng) {
  const trees: XYZ[] = [], details = new Details()
  for (let i = 0; i < 360; i++) {
    const z = rng.range(-8, 8), x = river(z) + rng.sign() * (width(z) + rng.range(-.28, .62))
    if (abs(z - crossing[2]) < .78) continue
    const r = rng.range(.06, .45)
    details.stone(rng.pick([0x53695e, 0x718379, 0x9a9477, 0x304e49]), [x, height(x, z), z], [r * 1.4, r, r], z)
  }
  for (let i = 0; i < 470; i++) {
    const z = rng.range(-8, 7.6), x = rng.range(-12, 12)
    if (abs(x - river(z)) < width(z) + .45 || (abs(x - trail(z)) < .87 && z < 3)) continue
    if (z > -3 && z < 4.9 && x > -6.3 && x < 6.5 && (x > -3 || z > 2.25)) continue
    const size = rng.range(.78, 2.45) * (z < -4 ? .65 : 1)
    trees.push([x, size, z])
  }
  for (let i = 0; i < 30; i++) {
    const z = rng.range(-4, 1.6), x = trail(z) + rng.sign() * rng.range(1.05, 1.82)
    trees.push([x, rng.range(1.45, 2.58), z])
  }
  const pine = new THREE.MeshBasicMaterial({ map: pineAtlas(), alphaTest: .38, side: THREE.DoubleSide })
  for (let k = 0; k < 4; k++) {
    const crown = new THREE.PlaneGeometry().translate(0, .46, 0)
    const uv = crown.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (k % 2) * .5 + .006 + uv.getX(i) * .488, (1 - (k >> 1)) * .5 + .006 + uv.getY(i) * .488)
    }
    const grove = new THREE.InstancedMesh(crown, pine, trees.length)
    let count = 0
    trees.forEach(([x, size, z], i) => {
      if (k !== i % 4 && k !== (i + 1) % 4) return
      const angle = (k === i % 4 ? -.7 : .85) + .22 * sin(i)
      const transform = new THREE.Matrix4().makeRotationY(angle).scale(new THREE.Vector3(size * .88, size, 1))
      grove.setMatrixAt(count, transform.setPosition(x, height(x, z), z))
      grove.setColorAt(count++, new THREE.Color(.85, 1, 1).multiplyScalar(rng.range(.52, 1.12)))
    })
    grove.count = count; grove.castShadow = true; scene.add(grove)
  }
  for (const [cx, cz] of [[6.66, -.8], [5.7, 2.8], [2.4, 5.4], [-6.8, 3.6], [-3.5, -4.6]]) {
    for (let i = 0; i < 17; i++) {
      const x = cx + rng.range(-.54, .54), z = cz + rng.range(-.37, .37), y = height(x, z)
      const h = rng.range(1.1, 2.52), lean = rng.range(-.22, .22)
      details.part(0x648451, [x, y + h * .48, z], [.032, h, .032], [0, 0, lean])
      for (let j = 0; j < 11; j++) {
        const dy = h * rng.range(.56, .98), side = rng.sign()
        details.stone(rng.pick([0x91a964, 0x376849]), [x - lean * dy + side * .13, y + dy, z], [.5, .075, .055], side * rng.range(.1, 1.5))
      }
    }
  }
  // 祠前石阶接上东岸桥头。
  for (let i = 0; i <= 23; i++) {
    const t = i / 23, x = .56 + 3.65 * sin(t * PI / 2), z = 3.55 - 3.6 * (1 - cos(t * PI / 2))
    details.part(rng.pick([0xa19a7b, 0xb4a17e, 0x8f8b70]), [x, height(x, z), z], [.23, .09, .68], [0, t * PI / 2, 0])
  }
  details.finish(); scene.add(details)
}

// 翘角歇山顶：脊下内凹，四角随檐抬高。
function roof(root: Details, y: number, span: number, tiles: THREE.Texture) {
  const geo = new THREE.PlaneGeometry(span, span * .72, 24, 16).rotateX(-PI / 2)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const u = abs(pos.getX(i)) / (span * .5), v = abs(pos.getZ(i)) / (span * .36)
    const d = Math.max(v, (u - .38) / .62)
    pos.setY(i, span * (.24 * Math.max(0, 1 - d) ** 1.55 + .102 * (u * v) ** 4))
  }
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tiles, side: THREE.DoubleSide }))
  mesh.castShadow = mesh.receiveShadow = true; mesh.position.y = y; root.add(mesh)
  root.part(0x9e7741, [0, y + .24 * span, 0], [span * .51, .07, .09])
  for (const side of [-1, 1]) {
    root.part(0xd6a755, [.25 * side * span, y + .26 * span, 0], [.055, .17, .07], [0, 0, -side * .62])
    root.part(0x5d3829, [0, y - .04, side * span * .26], [.76 * span, .12, .09])
  }
}

function pagoda(scene: THREE.Scene, tiles: THREE.Texture) {
  const tower = new Details()
  tower.position.set(6.5, height(6.5, -5.6) - .26, -5.6); tower.rotation.y = -.27
  for (let i = 0; i < 3; i++) {
    const w = 1.13 - i * .17, y = i * .77
    tower.part(0x704831, [0, y + .33, 0], [w, .67, w * .85])
    for (let j = -1; j <= 1; j++) tower.part(0xeec784, [w * j * .29, y + .39, w * .43], [.12, .27, .03])
    roof(tower, y + .66, w * 2.1, tiles)
  }
  tower.part(0x906f40, [0, 2.76, 0], [.08, .63, .08])
  tower.finish(); scene.add(tower)
}

function lantern(root: THREE.Group, map: THREE.Texture, at: XYZ, size: number) {
  const lamp = new Details()
  lamp.position.set(...at); lamp.scale.setScalar(size); root.add(lamp)
  const paper = new THREE.MeshLambertMaterial({ color: 0x6b3c29, emissive: 0xff9527 })
  const body = new THREE.Mesh(new THREE.SphereGeometry(.17, 12, 8), paper)
  body.scale.y = 1.24; lamp.add(body)
  for (const side of [-1, 1]) lamp.part(0x653a1c, [0, side * .18, 0], [.2, .045, .2])
  lamp.part(0x8e672f, [0, .34, 0], [.022, .3, .022])
  lamp.part(0xac3523, [0, -.31, 0], [.038, .22, .038])
  lamp.finish()
  const bloom = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false }))
  bloom.position.z = .2; bloom.scale.set(1.82, 1.82, 1); lamp.add(bloom)
  const flame = new THREE.PointLight(0xff953c, 0, 3.6)
  flame.position.set(0, -.12, .28); lamp.add(flame)
  return (value: number, time: number) => {
    const lit = value * (.94 + .06 * sin(time * 3.4 + at[0]))
    paper.emissiveIntensity = lit * 2.7; bloom.material.opacity = lit; flame.intensity = lit * 5.6
    lamp.position.y = at[1] - .24 * (1 - value); lamp.rotation.z = value * .06 * sin(time * 1.4)
  }
}

function shrineCourt(scene: THREE.Scene, tiles: THREE.Texture, glow: THREE.Texture) {
  const hall = new Details()
  hall.position.set(...shrine); hall.rotation.y = -.21; scene.add(hall)
  hall.part(0x615d4b, [0, .1, 0], [2.75, .22, 1.98])
  hall.part(0x9a906c, [0, .25, 0], [2.57, .13, 1.87])
  for (let i = 0; i < 3; i++) hall.part(0x948865, [0, .21 - i * .09, 1 + i * .2], [1.26, .12, .22])
  hall.part(0x352a25, [0, .96, -.22], [2.25, 1.36, 1.04])
  const windows = new THREE.MeshLambertMaterial({ color: 0x675740, emissive: 0xff8a23 })
  const screen = new THREE.Mesh(new THREE.BoxGeometry(2.23, 1.03, .04), windows)
  screen.position.set(0, .98, .33); hall.add(screen)
  for (let i = -7; i <= 7; i++) hall.part(0x492d22, [i * .15, .99, .36], [.036, 1.18, .06])
  for (const y of [.62, 1.34, 1.55]) hall.part(0x733720, [0, y, .4], [2.4, .072, .09])
  for (const x of [-1.09, -.47, .47, 1.09]) {
    hall.part(0x823e2a, [x, .99, .74], [.11, 1.43, .12])
    hall.part(0xc29254, [x, 1.58, .74], [.22, .075, .23])
  }
  roof(hall, 1.81, 3.58, tiles)
  // 冷井留在石阶东侧，灯亮后井口也会被照见。
  for (let i = 0; i < 12; i++) {
    const a = PI * i / 6
    hall.part(0x847f6b, [1.25 + .32 * sin(a), .19, 1.29 + .32 * cos(a)], [.18, .42, .15], [0, a, 0])
  }
  hall.finish()
  const left = lantern(hall, glow, [-.84, 1.4, 1.06], 1.04)
  const right = lantern(hall, glow, [.84, 1.4, 1.06], 1.04)
  return (value: number, time: number) => {
    left(value, time); right(value, time); windows.emissiveIntensity = value * 1.3
  }
}

function bridge(scene: THREE.Scene, glow: THREE.Texture) {
  const root = new Details(), vines = new THREE.Group()
  root.position.set(...crossing); scene.add(root); root.add(vines)
  const planks: Details[] = []
  for (let i = -9; i <= 9; i++) {
    const x = i * .29, y = .92 + .4 * (1 - (i / 9) ** 2), slope = -.034 * i
    const bay = abs(i) <= 3 ? new Details() : root
    bay.part(i % 2 ? 0xb8874e : 0x99653f, [x, y, 0], [.282, .1, 1.1], [0, 0, slope])
    for (const side of [-1, 1]) {
      const z = side * .51
      bay.part(0x643622, [x, y - .112, z], [.33, .16, .11], [0, 0, slope])
      bay.part(0xba773d, [x, y + .49, z], [.311, .066, .074], [0, 0, slope])
      if (i % 2 === 0 || abs(i) === 9) {
        bay.part(0x713e28, [x, y + .25, z], [.078, .58, .078])
        bay.part(0xecbe68, [x, y + .55, z], [.097, .09, .097])
      }
      if (abs(i) === 5 || abs(i) === 8) bay.part(0x462e25, [x, y / 2 - .11, z], [.16, y, .16])
    }
    if (bay !== root) { bay.finish(); root.add(bay); planks.push(bay) }
  }
  for (const side of [-1, 1]) {
    root.part(0x716c55, [side * 2.62, .23, 0], [.61, .59, 1.32])
    for (let j = 0; j < 3; j++) {
      const points = Array.from({ length: 26 }, (_, i) => new THREE.Vector3(
        side * (1.69 - i * .043), .93 + .4 * cos(i * .56 + j) - (i / 25) ** 6, .54 * sin(i * .57 + j),
      ))
      const vine = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 34, .048, 5)
      vines.add(new THREE.Mesh(vine, new THREE.MeshLambertMaterial({ color: 0x18271e })))
    }
  }
  root.part(0x743e2a, [2.35, 1.41, .57], [.09, 1.6, .09])
  root.part(0x95673c, [2.13, 2.18, .57], [.71, .08, .09])
  root.finish()
  const light = lantern(root, glow, [1.9, 1.81, .57], .88)
  return (value: number, time: number) => {
    planks.forEach((plank, i) => {
      const lift = smoothstep(.077 * i, .5 + .077 * i, value)
      plank.position.y = (lift - 1) * 2.2; plank.rotation.x = (1 - lift) * .45 * sin(4 * i)
      plank.visible = lift > 0
    })
    vines.position.y = -1.62 * smoothstep(0, .49, value); vines.visible = value < .49
    light(smoothstep(.62, 1, value), time)
  }
}

function mistRoad(scene: THREE.Scene, rng: Rng) {
  const road = new Details()
  for (let i = 0; i < 40; i++) {
    const z = 3.44 - i * .22, x = trail(z), angle = Math.atan(1.12 * cos((z + .25) * 1.4))
    road.part(i % 2 ? 0xddbf84 : 0xb9aa7c, [x, height(x, z), z], [.82, .13, .25], [0, angle, 0])
    if (i % 6 === 2) {
      const sx = x + .59, y = height(sx, z)
      road.part(0x675f4c, [sx, y + .18, z], [.12, .45, .13])
      road.part(0xf5ce70, [sx, y + .43, z], [.18, .08, .17])
    }
  }
  road.finish(); scene.add(road)
  const cloud = cloudTexture()
  const wisps = Array.from({ length: 21 }, (_, i) => {
    const z = 3.22 - i * .31, x = trail(z) + rng.range(-.96, .96)
    const material = new THREE.SpriteMaterial({ map: cloud, color: 0xc4dfd4, depthWrite: false })
    const fog = new THREE.Sprite(material)
    fog.position.set(x, height(x, z) + rng.range(.3, 1.66), z)
    fog.scale.set(rng.range(4.2, 6.4), rng.range(2.4, 4.2), 1); scene.add(fog)
    return { fog, x }
  })
  return (value: number, time: number) => {
    road.visible = value > .24
    wisps.forEach(({ fog, x }, i) => {
      fog.material.opacity = .94 * (1 - value)
      fog.position.x = x + .26 * sin(time * .32 + i) + (i % 2 ? 1 : -1) * value * 2.56
      fog.visible = value < 1
    })
  }
}

export interface QingwuMap {
  setState(revealed: readonly string[], selected: string, snap?: boolean): void
  resize(width: number, height: number): void
  frame(time: number, delta: number): void
  project(id: Landmark): { x: number; y: number; visible: boolean }
  pick(x: number, y: number): Landmark | null
  dispose(): void
}

/** 只拥有自己创建的画布上下文、场景材质与监听；revealed / selected 由父级传入。 */
export function createQingwuMap(canvas: HTMLCanvasElement, onLost?: () => void): QingwuMap {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: false })
  if (!context) throw new Error('WebGL2 is not available')
  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  renderer.setClearColor(0x000000, 0); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const scene = new THREE.Scene()
  scene.fog = new THREE.FogExp2(0x88a79a, .0085)
  const hemi = new THREE.HemisphereLight(0xc7e1db, 0x29382e, 1.62); scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xffe1a6, 2.6); sun.position.set(8, 14, 11); sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -11; sun.shadow.camera.right = 11
  sun.shadow.camera.top = 11; sun.shadow.camera.bottom = -11; sun.shadow.camera.near = 1; sun.shadow.camera.far = 40
  sun.shadow.bias = -.00045; sun.shadow.normalBias = .035; scene.add(sun)
  const rim = new THREE.DirectionalLight(0x8bc6bd, .76); rim.position.set(-8, 5, -8); scene.add(rim)
  const rng = new Rng(6249)
  const glow = glowTexture(), tiles = tileTexture()
  const glints = valley(scene, rng)
  backdrop(scene)
  banks(scene, rng)
  pagoda(scene, tiles)
  const bridgeFx = bridge(scene, glow)
  const shrineFx = shrineCourt(scene, tiles, glow)
  const mistFx = mistRoad(scene, rng)

  const haloGeometry = new THREE.TorusGeometry(1, .021, 4, 72)
  const groveZ = -.38, groveX = trail(groveZ), groveY = height(groveX, groveZ)
  const halos = new Map<Landmark, THREE.Mesh>()
  for (const [id, x, y, z, rx, rz] of [
    ['bridge', crossing[0], .31, crossing[2], 2.78, .93],
    ['shrine', shrine[0], 1.16, shrine[2], 1.76, 1.44],
    ['mist', groveX, groveY + .18, groveZ, 1.6, 2.45],
  ] as const) {
    const halo = new THREE.Mesh(haloGeometry, new THREE.MeshBasicMaterial({ color: 0xffd78a, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending })); halo.rotation.x = PI / 2
    halo.position.set(x, y, z); halo.renderOrder = 8; scene.add(halo); halos.set(id, halo)
    halo.userData.rx = rx; halo.userData.rz = rz
  }
  const anchorPoints = new Map<Landmark, THREE.Vector3>([
    ['bridge', new THREE.Vector3(crossing[0], 2.52, crossing[2])],
    ['shrine', new THREE.Vector3(shrine[0], 3.96, shrine[2])],
    ['mist', new THREE.Vector3(groveX, groveY + 2.4, groveZ)],
  ])
  const focusPoints = new Map<Landmark, THREE.Vector3>([
    ['bridge', new THREE.Vector3(crossing[0], 1.3, crossing[2])],
    ['shrine', new THREE.Vector3(shrine[0], 2.25, shrine[2])],
    ['mist', new THREE.Vector3(groveX, 1.66, groveZ)],
  ])

  const sparks = (spots: XYZ[], color: number, size: number) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(spots.flat(), 3))
    const mat = new THREE.PointsMaterial({ map: glow, color, size, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    const points = new THREE.Points(geo, mat); scene.add(points); return points
  }
  const bridgeSparks = sparks(Array.from({ length: 34 }, () => [-4.25 + rng.float() * 4.25, .64 + rng.float() * 1.26, 3.15 + rng.float() * .92]), 0xffd58c, .15)
  const shrineSparks = sparks(Array.from({ length: 28 }, () => [shrine[0] + rng.range(-1.35, 1.35), 1.28 + rng.float() * 1.95, shrine[2] + rng.range(-.46, 1.15)]), 0xffc778, .135)
  const roadSparks = sparks(Array.from({ length: 38 }, () => { const z = rng.range(-3.45, 3.1); return [trail(z) + rng.range(-.5, .5), height(trail(z), z) + rng.range(.45, 1.5), z] }), 0x9bedc1, .14)
  const motes = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: glow, color: 0xffdca0, size: .095, transparent: true, opacity: .28, depthWrite: false, blending: THREE.AdditiveBlending }))
  const motePositions: number[] = []
  for (let i = 0; i < 44; i++) { const z = rng.range(-5, 8); motePositions.push(river(z) + rng.range(-.81, .81), rng.range(.38, 1.2), z) }
  motes.geometry.setAttribute('position', new THREE.Float32BufferAttribute(motePositions, 3)); scene.add(motes)

  const pickMeshes: THREE.Mesh[] = []
  for (const [id, x, y, z, w, h, d] of [
    ['bridge', crossing[0], 1.36, crossing[2], 5.2, 1.9, 1.55],
    ['shrine', shrine[0], 2.25, shrine[2], 3.5, 2.85, 2.8],
    ['mist', groveX, groveY + 1.24, groveZ, 3.7, 2.8, 4.4],
  ] as const) {
    const hitMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }))
    hitMesh.position.set(x, y, z); hitMesh.userData.landmark = id; scene.add(hitMesh); pickMeshes.push(hitMesh)
  }
  const camera = new THREE.PerspectiveCamera(37, 1, .1, 65)
  const baseTarget = new THREE.Vector3(0, 1.8, -1.0), baseOffset = new THREE.Vector3(0, 9.4, 19.4)
  const look = baseTarget.clone(), desiredLook = baseTarget.clone()
  const mix: Record<Landmark, number> = { bridge: 0, shrine: 0, mist: 0 }
  const targets: Record<Landmark, number> = { bridge: 0, shrine: 0, mist: 0 }
  let selected: Landmark | null = null, distance = 1
  let viewWidth = 1, viewHeight = 1, live = true
  const projected = new THREE.Vector3()
  const valid = (id: string): id is Landmark => landmarks.includes(id as Landmark)

  const resize = (w: number, h: number) => {
    viewWidth = Math.max(1, w); viewHeight = Math.max(1, h); distance = Math.max(1, 1.43 / (viewWidth / viewHeight))
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65))
    renderer.setSize(viewWidth, viewHeight, false); camera.aspect = viewWidth / viewHeight; camera.updateProjectionMatrix()
    canvas.style.width = '100%'; canvas.style.height = '100%'
  }
  const setState = (revealed: readonly string[], nextSelected: string, snap = false) => {
    for (const id of landmarks) targets[id] = revealed.includes(id) ? 1 : 0
    selected = valid(nextSelected) ? nextSelected : null
    desiredLook.copy(baseTarget); if (selected) desiredLook.lerp(focusPoints.get(selected)!, .31)
    if (snap) { for (const id of landmarks) mix[id] = targets[id]; look.copy(desiredLook) }
  }
  const frame = (time: number, delta: number) => {
    if (!live) return
    const alpha = 1 - Math.exp(-Math.max(0, delta) * 2.7)
    look.lerp(desiredLook, 1 - Math.exp(-Math.max(0, delta) * 2.35))
    for (const id of landmarks) {
      mix[id] = clamp(mix[id] + (targets[id] - mix[id]) * alpha, 0, 1)
      if (delta <= 0) mix[id] = targets[id]
    }
    bridgeFx(mix.bridge, time); shrineFx(mix.shrine, time); mistFx(mix.mist, time)
    bridgeSparks.material.opacity = mix.bridge * (.72 + .17 * sin(time * 1.6))
    shrineSparks.material.opacity = mix.shrine * (.65 + .19 * sin(time * 1.1))
    roadSparks.material.opacity = mix.mist * (.8 + .14 * sin(time * 1.5))
    bridgeSparks.visible = mix.bridge > .05; shrineSparks.visible = mix.shrine > .05; roadSparks.visible = mix.mist > .05
    motes.position.y = .13 * sin(time * .38);
    (glints.material as THREE.MeshBasicMaterial).opacity = .5 + .13 * sin(time * .58)
    halos.forEach((halo, id) => {
      const chosen = selected === id ? 1 : 0
      ;(halo.material as THREE.MeshBasicMaterial).opacity = chosen * (.48 + .14 * sin(time * 2.2))
      halo.scale.set(halo.userData.rx * (1 + .027 * sin(time * 1.8)), halo.userData.rz * (1 + .027 * sin(time * 1.8)), 1)
      halo.visible = chosen > 0
    })
    camera.position.copy(look).addScaledVector(baseOffset, distance)
    camera.lookAt(look); camera.updateMatrixWorld()
    renderer.render(scene, camera)
  }
  const project = (id: Landmark) => {
    projected.copy(anchorPoints.get(id)!).project(camera)
    return { x: (projected.x * .5 + .5) * viewWidth, y: (-projected.y * .5 + .5) * viewHeight, visible: projected.z > -1 && projected.z < 1 }
  }
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2()
  const pick = (x: number, y: number): Landmark | null => {
    pointer.set((x / viewWidth) * 2 - 1, -(y / viewHeight) * 2 + 1)
    raycaster.setFromCamera(pointer, camera)
    const id = raycaster.intersectObjects(pickMeshes, false)[0]?.object.userData.landmark
    return typeof id === 'string' && valid(id) ? id : null
  }
  const lost = (event: Event) => { event.preventDefault(); onLost?.() }
  canvas.addEventListener('webglcontextlost', lost)
  const dispose = () => {
    if (!live) return; live = false; canvas.removeEventListener('webglcontextlost', lost)
    scene.traverse(child => {
      const mesh = child as THREE.Mesh
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose()
      if (mesh.geometry) mesh.geometry.dispose()
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
      for (const material of materials) {
        const maps = material as THREE.Material & { map?: THREE.Texture | null; alphaMap?: THREE.Texture | null; emissiveMap?: THREE.Texture | null }
        for (const tex of [maps.map, maps.alphaMap, maps.emissiveMap]) if (tex) tex.dispose()
        material.dispose()
      }
    })
    sun.shadow.dispose(); scene.clear(); renderer.dispose(); renderer.forceContextLoss()
  }
  resize(viewWidth, viewHeight)
  return { setState, resize, frame, project, pick, dispose }
}

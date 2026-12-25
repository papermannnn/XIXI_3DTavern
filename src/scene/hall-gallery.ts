import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Box2, Vec3 } from '../data/placement'
import { buildMaterials, type MaterialKey } from './palette'

/**
 * 东楼是程序化构件：旧六级 GLB 止于半空，不能接成真正的二楼。
 * 用布局中的梯脚、步高、步深推导楼面和落口，静态构件按材质合批。
 */
export interface HallGalleryLayout {
  foot: Vec3
  width: number
  steps: number
  rise: number
  run: number
  northZ: number
  southZ: number
  eastX: number
  roomsX: number
  bays: number
}

type Bucket = { material: THREE.Material; geometries: THREE.BufferGeometry[] }
type Axis = Vec3

function addGeometry(buckets: Map<string, Bucket>, key: string, material: THREE.Material, geometry: THREE.BufferGeometry, matrix?: THREE.Matrix4) {
  const out = geometry.index ? geometry.toNonIndexed() : geometry
  if (out !== geometry) geometry.dispose()
  if (matrix) out.applyMatrix4(matrix)
  const bucket = buckets.get(key) ?? { material, geometries: [] }
  bucket.geometries.push(out)
  buckets.set(key, bucket)
}

function addBox(buckets: Map<string, Bucket>, key: string, material: THREE.Material, size: Axis, pos: Axis, rot: Axis = [0, 0, 0]) {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(1, 1, 1),
  )
  addGeometry(buckets, key, material, new THREE.BoxGeometry(...size), matrix)
}

function addCylinder(buckets: Map<string, Bucket>, key: string, material: THREE.Material, radius: number, height: number, pos: Axis, rot: Axis = [0, 0, 0]) {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(1, 1, 1),
  )
  addGeometry(buckets, key, material, new THREE.CylinderGeometry(radius, radius, height, 8), matrix)
}

function addBeam(buckets: Map<string, Bucket>, key: string, material: THREE.Material, from: Axis, to: Axis, thickness: number) {
  const a = new THREE.Vector3(...from)
  const b = new THREE.Vector3(...to)
  const delta = b.clone().sub(a)
  const length = delta.length()
  if (length < 0.001) return
  const midpoint = a.clone().add(b).multiplyScalar(0.5)
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), delta.normalize())
  const matrix = new THREE.Matrix4().compose(midpoint, quaternion, new THREE.Vector3(1, 1, 1))
  addGeometry(buckets, key, material, new THREE.BoxGeometry(thickness, thickness, length), matrix)
}

function makeNoticeMaterial() {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 192
  const context = canvas.getContext('2d')!
  context.fillStyle = '#2b201d'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.strokeStyle = '#d8ab5a'
  context.lineWidth = 8
  context.strokeRect(8, 8, canvas.width - 16, canvas.height - 16)
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const label = 'Upper Gallery · Opening Soon'
  let fs = 62
  context.font = `700 ${fs}px KaiTi, STKaiti, SimSun, serif`
  let fitX = Math.min(1, (canvas.width - 96) / context.measureText(label).width)
  if (fs * fitX < 40) {
    fs = 40
    context.font = `700 ${fs}px KaiTi, STKaiti, SimSun, serif`
    fitX = Math.min(1, (canvas.width - 96) / context.measureText(label).width)
  }
  context.save()
  context.translate(canvas.width / 2, canvas.height / 2)
  context.scale(fitX, 1)
  context.fillStyle = '#f0d79a'
  context.fillText(label, 0, 0)
  context.restore()
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 2
  return new THREE.MeshBasicMaterial({ name: 'gallery:notice', map: texture, toneMapped: false })
}

function finishMerged(root: THREE.Group, buckets: Map<string, Bucket>) {
  for (const [key, bucket] of buckets) {
    const geometry = bucket.geometries.length === 1 ? bucket.geometries[0] : mergeGeometries(bucket.geometries, false)
    if (!geometry) {
      bucket.geometries.forEach((part) => part.dispose())
      continue
    }
    if (bucket.geometries.length > 1) bucket.geometries.forEach((part) => part.dispose())
    geometry.computeBoundingSphere()
    const mesh = new THREE.Mesh(geometry, bucket.material)
    mesh.name = `gallery:${key}`
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)
  }
}

export function buildHallGallery(layout: HallGalleryLayout, colliders: Box2[] = []): THREE.Group {
  const root = new THREE.Group()
  root.name = 'hall-gallery'
  root.userData.anchorKey = 'stairs'

  const [fx, fy, fz] = layout.foot
  const { width, steps, rise, run, northZ, southZ, eastX, roomsX, bays } = layout
  const top = fy + steps * rise
  const zBase = fz
  const zTop = zBase - steps * run
  const xLeft = fx - width / 2
  const xRight = fx + width / 2
  const landingZ = (northZ + zTop) / 2
  const landingDepth = zTop - northZ
  const facadeTop = top + 2.12
  const galleryEdge = xRight + 0.02
  const galleryWidth = eastX - galleryEdge
  const galleryCenter = (eastX + galleryEdge) / 2
  const palette = buildMaterials()
  palette.cloth.color.setHex(0xc63525)
  palette.cloth.emissive.setHex(0x400b06)
  const glow = new THREE.MeshStandardMaterial({
    name: 'gallery:window-glow',
    color: 0xffc688,
    emissive: 0xff983e,
    emissiveIntensity: 0.72,
    roughness: 0.58,
    metalness: 0.02,
  })
  const buckets = new Map<string, Bucket>()
  const put = (key: MaterialKey, size: Axis, pos: Axis, rot?: Axis) => addBox(buckets, key, palette[key], size, pos, rot)

  // 1) 梯段：每级都是落地的实心体，踏面另铺木板和铜口；相邻级无叠面。
  for (let i = 0; i < steps; i += 1) {
    const treadTop = fy + rise * (i + 1)
    const z = zBase - run * (i + 0.5)
    put('timberDark', [width, treadTop - fy - 0.055, run], [fx, (treadTop + fy - 0.055) / 2, z])
    put('wood', [width, 0.055, run], [fx, treadTop - 0.0275, z])
    put('bronze', [width - 0.22, 0.014, 0.015], [fx, treadTop - 0.019, z + run / 2 + 0.006])
  }
  const stairRailX = [xLeft + 0.09, xRight - 0.09]
  for (const x of stairRailX) {
    // 侧封板盖住梯级侧缝，斜扶手、望柱共用同一条坡线。
    const outside = x < fx ? xLeft - 0.03 : xRight + 0.03
    const angle = Math.atan2(rise, run)
    put('timberDark', [0.1, 0.22, Math.hypot(steps * run, top - fy)], [outside, (fy + top) / 2 + 0.12, (zBase + zTop) / 2], [angle, 0, 0])
    // 梯下封板以三步为一扇，底枋压脚，枋柱上端收在斜梁下。
    put('wood', [0.1, 0.14, steps * run], [outside, fy + 0.07, (zBase + zTop) / 2])
    for (let i = 3; i <= steps; i += 3) {
      const h = i * rise - 0.14
      const z = zBase - i * run + 0.06
      put('wood', [0.085, h, 0.095], [outside, fy + 0.14 + h / 2, z])
      put('bronze', [0.095, 0.043, 0.105], [outside, fy + 0.24, z])
    }
    for (const height of [0.35, 0.98]) {
      addBeam(buckets, 'wood', palette.wood, [x, fy + height + 0.08, zBase], [x, top + height + 0.08, zTop], height === 0.98 ? 0.1 : 0.065)
    }
    for (let i = 1; i < steps; i++) {
      const y = fy + rise * i
      const z = zBase - i * run
      const thick = i % 6 === 0 ? 0.105 : 0.045
      put('wood', [thick, 1.06, thick], [x, y + 0.53, z])
      if (i % 6 === 0) put('bronze', [0.13, 0.06, 0.13], [x, y + 0.88, z])
    }
    put('wood', [0.16, 1.2, 0.16], [x, top + 0.6, zTop])
    put('bronze', [0.2, 0.06, 0.2], [x, top + 1.2, zTop])
  }

  // 2) 转身平台与通长回廊共用标高；廊下仍能走向告示板。
  const deckTop = top
  put('timberDark', [eastX - xLeft, 0.22, landingDepth], [(xLeft + eastX) / 2, deckTop - 0.16, landingZ])
  put('wood', [eastX - xLeft, 0.05, landingDepth], [(xLeft + eastX) / 2, deckTop - 0.025, landingZ])
  const corridorDepth = southZ - zTop
  const corridorCenter = (zTop + southZ) / 2
  put('timberDark', [galleryWidth, 0.22, corridorDepth], [galleryCenter, deckTop - 0.16, corridorCenter])
  put('wood', [galleryWidth, 0.05, corridorDepth], [galleryCenter, deckTop - 0.025, corridorCenter])
  put('wood', [0.17, 0.24, corridorDepth], [galleryEdge + 0.09, deckTop - 0.35, corridorCenter])
  put('bronze', [0.03, 0.025, corridorDepth], [galleryEdge, deckTop - 0.27, corridorCenter])
  for (const z of [northZ + 0.5, landingZ, zTop - 0.15]) {
    put('timberDark', [eastX - xLeft - 0.1, 0.24, 0.15], [(xLeft + eastX) / 2, deckTop - 0.35, z])
  }
  for (let z = zTop + 0.6; z < southZ; z += 1.15) {
    put('timberDark', [galleryWidth, 0.19, 0.13], [galleryCenter, deckTop - 0.34, z])
  }
  // 柱心取实际碰撞盒中心，避开告示板及其前方视线。
  for (const { minX, maxX, minZ, maxZ, label } of colliders) {
    if (!label.startsWith('gallery:')) continue
    const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2
    put('timberDark', [0.21, deckTop - 0.38, 0.21], [x, (deckTop - 0.38) / 2, z])
    put('stone', [0.33, 0.17, 0.33], [x, 0.085, z])
    put('bronze', [0.245, 0.06, 0.245], [x, 0.25, z])
    put('wood', [0.34, 0.18, 0.44], [x, deckTop - 0.48, z])
    put('timberDark', [0.28, 0.12, 0.82], [x, deckTop - 0.34, z])
  }

  // 3) 梯口两侧顺接回廊栏杆，留出整段顶阶和转身通道。
  function guard(x: number, start: number, end: number) {
    const span = end - start
    const panels = Math.ceil(span / 1.5)
    for (const h of [0.17, 0.81, 1.06]) {
      put('wood', [0.1, 0.08, span], [x, deckTop + h, (start + end) / 2])
    }
    for (let i = 0; i <= panels; i++) {
      const z = start + span * i / panels
      put('timberDark', [0.14, 1.15, 0.14], [x, deckTop + 0.575, z])
      put('bronze', [0.17, 0.055, 0.17], [x, deckTop + 1.16, z])
      if (i === panels) break
      const middle = z + span / panels / 2
      for (const offset of [-0.38, -0.24, 0.24, 0.38]) {
        put('wood', [0.05, 0.64, 0.05], [x, deckTop + 0.49, middle + offset])
      }
      for (const side of [-1, 1]) {
        put('wood', [0.05, 0.05, 0.48], [x, deckTop + 0.49 + side * 0.16, middle])
      }
      put('bronze', [0.06, 0.21, 0.21], [x, deckTop + 0.49, middle], [Math.PI / 4, 0, 0])
    }
  }
  guard(xLeft + 0.09, northZ + 0.1, zTop - 0.18)
  guard(galleryEdge + 0.1, zTop, southZ - 0.1)
  for (const z of [northZ + 0.1, southZ - 0.1]) {
    const start = z < zTop ? xLeft + 0.09 : galleryEdge + 0.1
    put('wood', [eastX - start, 0.1, 0.1], [(eastX + start) / 2, deckTop + 1.06, z])
    for (let x = start + 0.25; x < eastX; x += 0.28) put('wood', [0.065, 1.06, 0.065], [x, deckTop + 0.53, z])
  }

  // 4) 门窗面向大堂（-X），廊道在门扇和栏杆之间；墙体向东收进窗框之前。
  const bayStart = zTop
  const bayLength = (southZ - bayStart) / bays
  const wallX = roomsX
  put('timberDark', [0.12, facadeTop - deckTop, corridorDepth], [wallX + 0.07, (facadeTop + deckTop) / 2, corridorCenter])
  for (const z of [zTop + 0.05, southZ - 0.05]) {
    put('timberDark', [eastX - wallX, facadeTop - deckTop, 0.1], [(wallX + eastX) / 2, (facadeTop + deckTop) / 2, z])
  }
  for (let i = 0; i <= bays; i += 1) {
    const z = bayStart + bayLength * i
    put('wood', [0.16, facadeTop - deckTop, 0.16], [wallX - 0.025, (facadeTop + deckTop) / 2, Math.max(bayStart + 0.08, Math.min(southZ - 0.08, z))])
  }
  put('wood', [0.22, 0.13, corridorDepth + 0.1], [wallX - 0.02, facadeTop - 0.035, corridorCenter])
  put('bronze', [0.13, 0.045, corridorDepth - 0.12], [wallX - 0.025, deckTop + 0.23, corridorCenter])
  for (let i = 0; i < bays; i += 1) {
    const zc = bayStart + bayLength * (i + 0.5)
    const doorH = 1.78
    const doorW = 0.86
    const doorY = deckTop + doorH / 2 + 0.035
    // 门扇深嵌在外框里，上部留亮子，左右格子窗用暖玻璃。
    put('lacquer', [0.065, doorH, doorW], [wallX - 0.025, doorY, zc])
    put('wood', [0.12, 0.08, doorW + 0.08], [wallX - 0.045, deckTop + doorH + 0.05, zc])
    put('wood', [0.12, doorH + 0.1, 0.08], [wallX - 0.045, doorY, zc - doorW / 2 - 0.045])
    put('wood', [0.12, doorH + 0.1, 0.08], [wallX - 0.045, doorY, zc + doorW / 2 + 0.045])
    put('bronze', [0.09, doorH - 0.18, 0.055], [wallX - 0.065, doorY, zc - doorW / 2 + 0.12])
    put('bronze', [0.09, doorH - 0.18, 0.055], [wallX - 0.065, doorY, zc + doorW / 2 - 0.12])
    put('bronze', [0.11, 0.055, doorW - 0.2], [wallX - 0.065, doorY + doorH / 2 - 0.13, zc])
    put('bronze', [0.11, 0.055, doorW - 0.2], [wallX - 0.065, doorY - doorH / 2 + 0.13, zc])
    addCylinder(buckets, 'bronze', palette.bronze, 0.052, 0.045, [wallX - 0.105, deckTop + 0.91, zc + 0.27], [0, 0, Math.PI / 2])
    put('wood', [0.23, 0.045, doorW + 0.22], [wallX - 0.03, deckTop + 0.022, zc])
    // 亮子/窗格：暖色纸面，深色棂条在亮面前方。
    const transomBottom = deckTop + doorH + 0.11
    const transomTop = facadeTop - 0.1
    const transomH = transomTop - transomBottom
    addBox(buckets, 'glow', glow, [0.03, transomH, doorW - 0.02], [wallX - 0.035, (transomBottom + transomTop) / 2, zc])
    for (const dz of [-0.2, 0.2]) put('timberDark', [0.06, transomH, 0.045], [wallX - 0.07, (transomBottom + transomTop) / 2, zc + dz])
    put('timberDark', [0.065, 0.05, doorW], [wallX - 0.07, (transomBottom + transomTop) / 2, zc])
    for (const side of [-1, 1]) {
      const z = zc + side * (doorW / 2 + 0.32)
      const winBottom = deckTop + 0.55
      const winTop = deckTop + 1.72
      const winH = winTop - winBottom
      addBox(buckets, 'glow', glow, [0.03, winH, 0.42], [wallX - 0.025, (winBottom + winTop) / 2, z])
      put('wood', [0.1, winH + 0.12, 0.06], [wallX - 0.05, (winBottom + winTop) / 2, z - 0.24])
      put('wood', [0.1, winH + 0.12, 0.06], [wallX - 0.05, (winBottom + winTop) / 2, z + 0.24])
      put('wood', [0.1, 0.06, 0.54], [wallX - 0.05, winBottom - 0.03, z])
      put('wood', [0.1, 0.06, 0.54], [wallX - 0.05, winTop + 0.03, z])
      put('timberDark', [0.055, winH, 0.035], [wallX - 0.063, (winBottom + winTop) / 2, z])
      put('timberDark', [0.055, 0.035, 0.42], [wallX - 0.063, (winBottom + winTop) / 2, z])
    }
  }
  // 屋顶最低横梁下沿为 5.30 m，檐口贴在其下；灯笼紧贴门柱，不占通道。
  put('timberDark', [galleryWidth, 0.03, corridorDepth], [galleryCenter, facadeTop + 0.015, corridorCenter])
  put('wood', [0.13, 0.1, corridorDepth], [galleryEdge + 0.075, facadeTop - 0.04, corridorCenter])
  for (let i = 0; i <= bays; i++) {
    const z = bayStart + 0.14 + (corridorDepth - 0.28) * i / bays
    const x = wallX - 0.26
    put('wood', [galleryWidth, 0.08, 0.11], [galleryCenter, facadeTop - 0.04, z])
    addCylinder(buckets, 'glow', glow, 0.124, 0.31, [x, facadeTop - 0.31, z])
    for (const h of [0.14, 0.48]) {
      addCylinder(buckets, 'bronze', palette.bronze, 0.14, 0.04, [x, facadeTop - h, z])
    }
    put('timberDark', [0.025, 0.12, 0.025], [x, facadeTop - 0.06, z])
    put('cloth', [0.035, 0.16, 0.035], [x, facadeTop - 0.58, z])
  }

  // 5) 两根望柱同担封绳和牌匾，牌面朝 +Z 的一楼站位。
  const postX = width / 2 - 0.1
  const postZ = zBase + 0.08
  for (const x of [fx - postX, fx + postX]) {
    put('timberDark', [0.16, 1.79, 0.22], [x, 0.895, postZ])
    put('bronze', [0.21, 0.065, 0.25], [x, 1.81, postZ])
    put('bronze', [0.18, 0.075, 0.24], [x, 1.01, postZ])
  }
  const rope = new THREE.CatmullRomCurve3([
    new THREE.Vector3(fx - postX, 1.01, postZ + 0.02),
    new THREE.Vector3(fx, 0.86, postZ + 0.04),
    new THREE.Vector3(fx + postX, 1.01, postZ + 0.02),
  ])
  addGeometry(buckets, 'cloth', palette.cloth, new THREE.TubeGeometry(rope, 16, 0.032, 6, false))
  put('timberDark', [1.48, 0.43, 0.065], [fx, 1.47, zBase + 0.235])
  put('bronze', [1.55, 0.04, 0.08], [fx, 1.702, zBase + 0.235])
  put('bronze', [1.55, 0.04, 0.08], [fx, 1.238, zBase + 0.235])
  put('wood', [width - 0.08, 0.155, 0.11], [fx, 1.47, zBase + 0.17])
  const notice = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.34), makeNoticeMaterial())
  notice.name = 'gallery:closed-notice'
  notice.position.set(fx, 1.47, zBase + 0.271)
  root.add(notice)
  finishMerged(root, buckets)

  // 不新增实时点光源：纸窗、灯笼合用自发光材质，昼夜由场馆统一照明。
  return root
}

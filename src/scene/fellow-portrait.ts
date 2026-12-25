import * as THREE from 'three'
import { appearanceOf, hashName, type Look } from '../data/appearance'
import { instantiate } from '../three/loader'
import { dressActor } from './actor-rig'

const WIDTH = 116, HEIGHT = 144, SCALE = 2
const FRAME = { top: 5, head: 90, centerX: 53, shoulders: 32, gaze: 19, elevation: 4 }
const CACHE_LIMIT = 6
const prints = new Map<number, string>()

/** 用发髻顶到下巴的实际高度取景，披发、发簪和不同身高都不会挤偏面部。 */
function compose({ group, update }: ReturnType<typeof dressActor>) {
  const face = group.getObjectByName('M_portrait')
  const eyes = group.getObjectByName('M_eyes')
  if (!face || !eyes) throw new Error('Missing portrait meshes')

  // 大堂人物正面朝 -Z。肩身侧转，抵消闲姿的随机转头，保留眉眼、嘴角和侧倾。
  const rad = THREE.MathUtils.degToRad
  group.rotation.set(rad(FRAME.elevation), Math.PI + rad(FRAME.shoulders), 0)
  const front = face.getWorldDirection(new THREE.Vector3()).negate()
  update(0, 0, 0, 0, rad(FRAME.gaze) - Math.atan2(front.x, front.z))
  eyes.scale.y = 1 // 不能定格在眨眼中途。

  const chin = face.getWorldPosition(new THREE.Vector3())
  const crown = new THREE.Box3().setFromObject(face, true).max.y
  const unit = (crown - chin.y) / FRAME.head
  const w = WIDTH * unit / 2, h = HEIGHT * unit / 2
  const camera = new THREE.OrthographicCamera(-w, w, h, -h, 0.1, 2)
  camera.position.set(chin.x + w - FRAME.centerX * unit, crown + FRAME.top * unit - h, chin.z + 1)
  return camera
}

function lightPortrait(scene: THREE.Scene) {
  const light = (color: number, strength: number, x: number, y: number, z: number) => {
    const lamp = new THREE.DirectionalLight(color, strength)
    lamp.position.set(x, y, z)
    scene.add(lamp)
  }
  scene.add(new THREE.HemisphereLight(0xd6edff, 0xffc09d, 1.3))
  light(0xffe5ce, 3.4, 0.85, 0.85, 1.2) // 右前方照亮面颊和交领
  light(0xb1dbff, 0.95, -1, 0.1, 0.7)
  light(0x80dcff, 6.6, -1, 0.65, -0.9) // 左侧月光勾出发髻与肩线
  light(0xffbc6b, 5, 1, 0.55, -1.2)
}

function meshResources(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return
    geometries.add(node.geometry)
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) materials.add(m)
  })
  return { geometries, materials }
}

function snapshot(source: THREE.Object3D, name: string, look: Look) {
  // instantiate 的 GLB 克隆与大堂共享资源；只有 dressActor 新裁出的网格归肖像所有。
  const borrowed = meshResources(source)
  const actor = dressActor(source, name, look)
  let renderer: THREE.WebGLRenderer | undefined
  try {
    const scene = new THREE.Scene()
    scene.add(actor.group)
    const camera = compose(actor)
    lightPortrait(scene)
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
    renderer.setSize(WIDTH * SCALE, HEIGHT * SCALE, false)
    renderer.setClearColor(0, 0)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.1
    renderer.render(scene, camera)
    return renderer.domElement.toDataURL()
  } finally {
    const { geometries, materials } = meshResources(actor.group)
    for (const g of geometries) if (!borrowed.geometries.has(g) && !g.userData.shared) g.dispose()
    for (const m of materials) if (!borrowed.materials.has(m) && !m.userData.shared) m.dispose()
    renderer?.dispose()
    renderer?.forceContextLoss()
  }
}

/** 只保留最近几张透明 PNG，不缓存姓名、模型、画布或 WebGL 上下文。 */
export async function fellowPortrait(name: string, signal: AbortSignal) {
  const seed = hashName(name)
  let png = prints.get(seed)
  if (!png) {
    const look = appearanceOf(name)
    const source = await instantiate(`SM_adventurer_${look.gender === 'Female' ? 'female' : 'male'}_stand_L0`)
    if (signal.aborted) return
    // 等待模型期间，另一张同名名帖可能已经完成。
    png = prints.get(seed) ?? snapshot(source, name, look)
  }
  prints.delete(seed)
  prints.set(seed, png)
  if (prints.size > CACHE_LIMIT) prints.delete(prints.keys().next().value!)
  return png
}

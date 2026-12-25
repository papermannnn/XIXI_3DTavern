import * as THREE from 'three'
import { GeoBuilder } from './build'
import type { WorldMaterials } from './materials'

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const cyl = (rt: number, rb: number, h: number, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg)

function tube(from: THREE.Vector3, to: THREE.Vector3, radius: number, sides = 5) {
  const axis = new THREE.Vector3().subVectors(to, from)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize())
  const e = new THREE.Euler().setFromQuaternion(q)
  return { geo: cyl(radius, radius, axis.length(), sides), pos: from.clone().add(to).multiplyScalar(0.5), rot: e }
}

function addTube(b: GeoBuilder, key: string, from: THREE.Vector3, to: THREE.Vector3, radius: number, color: number) {
  const part = tube(from, to, radius)
  b.add(key, part.geo, { pos: [part.pos.x, part.pos.y, part.pos.z], rot: [part.rot.x, part.rot.y, part.rot.z], color })
}

function nearBridge(z: number, bridgeZ: number, bridgeWidth: number) {
  return Math.abs(z - bridgeZ) < bridgeWidth / 2 + 0.58
}

/** Raised, irregular coursing on both faces of the quay makes the bank read as hand-laid stone at close range. */
export function addQuayMasonry(b: GeoBuilder, side: 1 | -1, from: number, to: number, bridgeZ: number, bridgeWidth: number, waterHalf: number) {
  const faces = [side * (waterHalf - 0.607), side * (waterHalf + 0.607)]
  const stones = [0xaaa99b, 0x9e9e91, 0xb5b1a1, 0x969a90]
  for (let course = 0; course < 2; course += 1) {
    const y = course === 0 ? -0.25 : -0.66
    const offset = course === 0 ? 0.7 : 1.5
    for (let z = from + offset; z < to - 0.65; z += 1.58) {
      if (nearBridge(z, bridgeZ, bridgeWidth)) continue
      const span = 1.34 + 0.10 * Math.sin(z * 1.71 + course * 2.4)
      const tint = stones[(Math.floor((z - from) * 0.63) + course + (side > 0 ? 1 : 0)) & 3]
      for (const face of faces) b.add('quay', box(0.026, 0.40, span), { pos: [face, y, z], color: tint, jitter: 0.028 })
    }
  }
  // A broken, green-grey tide mark sits just above the moving water instead of a repeated decal strip.
  for (let z = from + 0.9; z < to - 0.8; z += 3.55) {
    if (nearBridge(z, bridgeZ, bridgeWidth)) continue
    const y = -0.77 + 0.055 * Math.sin(z * 1.31)
    const patch = new THREE.IcosahedronGeometry(0.12 + 0.035 * Math.sin(z * 2.7), 0)
    b.add('solid', patch, { pos: [side * (waterHalf - 0.624), y, z], scale: [0.34, 0.16, 1.45], color: 0x617a69, jitter: 0.06 })
  }
}

/** A tied timber bollard with a brass wear ring and a loose coil of hemp rope. */
export function addMooringDetail(b: GeoBuilder, side: 1 | -1, z: number, waterHalf: number, seed: number) {
  const x = side * (waterHalf + 0.48)
  const wood = seed % 2 ? 0x64442f : 0x735039
  b.add('ground', cyl(0.18, 0.23, 0.11, 10), { pos: [x, 0.055, z], color: 0x8f9288, jitter: 0.025 })
  b.add('timber', cyl(0.105, 0.145, 0.64, 10), { pos: [x, 0.39, z], color: wood, jitter: 0.018 })
  b.add('metal', new THREE.TorusGeometry(0.133, 0.018, 4, 12), { pos: [x, 0.56, z], rot: [Math.PI / 2, 0, 0], color: 0xb28a4d, groundAo: false })
  b.add('metal', new THREE.TorusGeometry(0.12, 0.012, 4, 12), { pos: [x, 0.68, z], rot: [Math.PI / 2, 0, 0], color: 0x6c5335, groundAo: false })
  b.add('timber', cyl(0.145, 0.145, 0.045, 10), { pos: [x, 0.724, z], color: 0x4d3728, jitter: 0.012 })
  b.add('metal', new THREE.SphereGeometry(0.045, 7, 5), { pos: [x, 0.764, z], color: 0xc29a56, groundAo: false })

  const cx = side * (waterHalf + 0.14), cz = z + 0.14
  const coil = Array.from({ length: 26 }, (_, i) => {
    const t = i / 25, a = t * Math.PI * 3.5, r = 0.19 * (1 - 0.62 * t)
    return new THREE.Vector3(cx + Math.cos(a) * r, 0.245 + 0.012 * Math.sin(a * 3), cz + Math.sin(a) * r)
  })
  b.add('solid', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 18, 0.021, 5, false), { color: 0xc39a60, jitter: 0.025, groundAo: false })
  const tied = new THREE.CatmullRomCurve3([new THREE.Vector3(x, 0.58, z), new THREE.Vector3(side * (waterHalf + 0.34), 0.38, z + 0.05), new THREE.Vector3(cx, 0.25, cz)])
  b.add('solid', new THREE.TubeGeometry(tied, 8, 0.013, 4, false), { color: 0xb48751, jitter: 0.025, groundAo: false })
}

function addTeaTray(b: GeoBuilder, side: 1 | -1, z: number, waterHalf: number) {
  const x = side * (waterHalf + 0.06)
  b.add('timber', box(0.54, 0.07, 0.66), { pos: [x, 0.245, z], color: 0x6a462f, jitter: 0.018 })
  b.add('solid', box(0.42, 0.012, 0.52), { pos: [x, 0.286, z], color: 0x244e4b, jitter: 0, groundAo: false })
  for (const dx of [-1, 1]) b.add('timber', box(0.035, 0.055, 0.66), { pos: [x + side * dx * 0.245, 0.305, z], color: 0x9c6c43 })
  for (const dz of [-0.18, 0.18]) {
    b.add('solid', cyl(0.058, 0.073, 0.085, 8), { pos: [x - side * 0.045, 0.35, z + dz], color: 0xc6a173, groundAo: false })
    b.add('metal', new THREE.TorusGeometry(0.06, 0.008, 3, 9), { pos: [x - side * 0.045, 0.396, z + dz], rot: [Math.PI / 2, 0, 0], color: 0xe1c488, groundAo: false })
  }
  b.add('solid', new THREE.SphereGeometry(0.105, 8, 5), { pos: [x + side * 0.15, 0.36, z], scale: [1, 0.64, 1], color: 0x527d78, jitter: 0.01, groundAo: false })
  b.add('metal', cyl(0.061, 0.061, 0.022, 8), { pos: [x + side * 0.15, 0.426, z], color: 0xc0a05e, groundAo: false })
  const handle = new THREE.CatmullRomCurve3([new THREE.Vector3(x + side * 0.06, 0.355, z), new THREE.Vector3(x + side * 0.15, 0.53, z), new THREE.Vector3(x + side * 0.24, 0.355, z)])
  b.add('metal', new THREE.TubeGeometry(handle, 8, 0.012, 4, false), { color: 0xb9955a, groundAo: false })
  addTube(b, 'solid', new THREE.Vector3(x + side * 0.225, 0.37, z), new THREE.Vector3(x + side * 0.34, 0.43, z + 0.02), 0.018, 0x527d78)
}

function addFishBasket(b: GeoBuilder, side: 1 | -1, z: number, waterHalf: number) {
  const x = side * (waterHalf + 0.08)
  b.add('timber', cyl(0.18, 0.23, 0.24, 10), { pos: [x, 0.33, z], color: 0x9b7046, jitter: 0.026 })
  b.add('solid', new THREE.TorusGeometry(0.185, 0.019, 4, 12), { pos: [x, 0.455, z], rot: [Math.PI / 2, 0, 0], color: 0xc39457, groundAo: false })
  for (let i = 0; i < 6; i += 1) {
    const a = i * Math.PI / 3, sx = Math.cos(a) * 0.17, sz = Math.sin(a) * 0.17
    b.add('timber', cyl(0.012, 0.014, 0.22, 4), { pos: [x + sx, 0.33, z + sz], color: 0x6e4c32, groundAo: false })
  }
  const handle = new THREE.CatmullRomCurve3([new THREE.Vector3(x - side * 0.16, 0.40, z), new THREE.Vector3(x, 0.73, z), new THREE.Vector3(x + side * 0.16, 0.40, z)])
  b.add('timber', new THREE.TubeGeometry(handle, 8, 0.016, 4, false), { color: 0x704d31, groundAo: false })
  b.add('solid', cyl(0.03, 0.03, 0.045, 6), { pos: [x, 0.475, z], color: 0x4d3929, groundAo: false })
}

/** One readable bit of riverside work every few posts: tea on one bank, fish baskets on the other. */
export function addWatersideLife(b: GeoBuilder, side: 1 | -1, z: number, waterHalf: number, variant: number) {
  if ((variant & 1) === 0) addTeaTray(b, side, z, waterHalf)
  else addFishBasket(b, side, z, waterHalf)
}

export function watersidePropsMaterials(_materials: WorldMaterials) {
  // Kept as a tiny typed seam for future authored materials without changing the market API.
  return true
}
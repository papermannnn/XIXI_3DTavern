// Run from project root: node tools/probe/boats-check.mjs
// Uses the real market/boat geometry in Node; only canvas texture painting is stubbed.
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
const result = await build({ stdin: { contents: [
  "export { buildMountainMarket } from './src/scene/world/market'",
  "export { BOAT_PERIOD } from './src/scene/world/watercraft'",
  "export { WATER_Y } from './src/scene/world/district'",
  "export { FOREARM } from './src/scene/world/figureModel'",
  "export { Box3, Color, Vector3, Raycaster } from 'three'",
].join('\n'), resolveDir: process.cwd() }, platform: 'node', format: 'esm', bundle: true, write: false })
const api = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'))
const { buildMountainMarket, BOAT_PERIOD, WATER_Y, FOREARM, Box3, Color, Vector3, Raycaster } = api
const noop = () => {}
const paint = new Proxy({ measureText: s => ({ width: s.length * 50 }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), createLinearGradient: () => ({ addColorStop: noop }), createRadialGradient: () => ({ addColorStop: noop }) }, { get: (target, key) => target[key] ?? noop })
globalThis.window = new EventTarget()
globalThis.document = Object.assign(new EventTarget(), { createElement: () => ({ getContext: () => paint }) })
const plots = JSON.parse(readFileSync('src/data/fixtures/api/buildings.json', 'utf8')).data.buildings
const market = buildMountainMarket(plots)
const fleet = market.root.getObjectByName('scull-fleet')
const bridge = market.root.getObjectByName('bridge')
const water = market.root.getObjectByName('mountain-stream-water')
const color = new Color(0xffffff)
const env = { isLowQuality: false, fogColor: color, waterState: {
  sunDir: new Vector3(0, 1, 0), sunColor: color, deep: color, shallow: color, skyMid: color, lantern: 0,
} }
const boats = fleet.children.filter(o => o.name.startsWith('scull-boat-')).map((root, i) => ({
  root, hull: root.getObjectByName('scull-boat'), oar: root.getObjectByName('sculling-oar'),
  hands: root.getObjectsByProperty('name', 'figure-sleeve'), wake: fleet.getObjectByName('scull-wake-' + i),
  prev: root.position.clone(), box: new Box3(), crossings: 0, sweep: new Box3(),
}))
assert.equal(boats.length, 3)
assert.ok(water.geometry.parameters.width >= 12)
market.root.updateMatrixWorld(true)

// Sample actual masonry from the water up, including the lower lip on both arch faces.
const ceiling = []
const ray = new Raycaster(new Vector3(), new Vector3(0, 1, 0))
for (let i = 0; i <= 165; i++) {
  const heights = [0, -3.05, 3.05, -3.3, 3.3].map(dz => {
    ray.ray.origin.set(i / 50, WATER_Y, bridge.position.z + dz)
    return ray.intersectObject(bridge)[0]?.point.y ?? Infinity
  })
  ceiling.push(Math.min(...heights))
}
// The lowest water steps extend farther into the river than the quay walls.
const quay = market.root.children.find(o => o.name === 'quay' && new Box3().setFromObject(o).min.x > 0)
const edge = new Float32Array(1200).fill(Infinity)
quay.traverse(o => {
  if (!o.isMesh) return
  const p = o.geometry.attributes.position
  for (let i = 0; i < p.count; i += 3) {
    const a = [i, i + 1, i + 2].map(k => new Vector3().fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld))
    const { min, max } = new Box3().setFromPoints(a)
    for (let j = Math.floor(min.z * 10); j <= Math.floor(max.z * 10); j++) {
      edge[j + 700] = Math.min(edge[j + 700], min.x)
    }
  }
})

let bank = Infinity, roof = Infinity, pass = Infinity, grip = 0, blade = -Infinity
const v = new Vector3(), point = new Vector3(), hullBox = new Box3()
const dt = 0.125
for (let time = 0; time <= BOAT_PERIOD + dt; time += dt) {
  market.update(time, env)
  fleet.updateMatrixWorld(true)
  for (const b of boats) {
    const { root, hull, hands, oar, wake, prev, box } = b
    const dist = Math.hypot(root.position.x - prev.x, root.position.z - prev.z)
    if (time > 0) assert.ok(dist > 0.55 * dt && dist < 0.8 * dt, `Position jump at ${time}`)
    if ((prev.z - bridge.position.z) * (root.position.z - bridge.position.z) < 0) b.crossings++
    prev.copy(root.position)
    hullBox.setFromObject(hull, true)
    assert.ok(hullBox.min.y < WATER_Y - 0.12 && hullBox.min.y > WATER_Y - 0.29)
    box.makeEmpty()
    root.traverse(mesh => {
      if (!mesh.isMesh) return
      const pos = mesh.geometry.attributes.position
      for (let k = 0; k < pos.count; k++) {
        v.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld)
        box.expandByPoint(v)
        bank = Math.min(bank, edge[Math.floor(v.z * 10) + 700] - Math.abs(v.x))
        if (Math.abs(v.z - bridge.position.z) < 3.5) {
          roof = Math.min(roof, ceiling[Math.ceil(Math.abs(v.x) * 50)] - v.y)
        }
      }
    })
    assert.ok(box.min.z > -55 && box.max.z < 42)
    const foam = wake.geometry.attributes.position
    assert.ok(Math.abs(foam.getX(0)) < 5.5 && Math.abs(foam.getZ(0) - root.position.z) < 2.5)
    assert.equal(hands.length, 2)
    hands.forEach((hand, i) => {
      hand.localToWorld(point.set(0, -FOREARM, 0))
      oar.localToWorld(v.set(i === 0 ? 0.105 : -0.105, 0, 0.78))
      grip = Math.max(grip, point.distanceTo(v))
    })
    oar.localToWorld(v.set(0, 0, -1.18))
    blade = Math.max(blade, v.y)
    b.sweep.expandByPoint(root.worldToLocal(v))
  }
  // Boats passing in opposite directions need beam clearance, not two boat lengths.
  for (const [i, { box }] of boats.entries()) {
    const other = boats[(i + 1) % boats.length].box
    pass = Math.min(pass, Math.max(other.min.x - box.max.x, box.min.x - other.max.x,
      other.min.z - box.max.z, box.min.z - other.max.z))
  }
}
console.log({ period: BOAT_PERIOD, bank, roof, pass, grip, blade, crossings: boats.map(b => b.crossings) })
assert.ok(bank > 0.2 && Number.isFinite(bank), 'quay / water steps')
assert.ok(roof > 0.15 && Number.isFinite(roof), 'bridge vault')
assert.ok(pass > 1, 'passing boats')
assert.ok(grip < 0.02, 'hands on the handle')
assert.ok(blade < WATER_Y, 'blade immersion')
for (const b of boats) {
  assert.equal(b.crossings, 2)
  assert.ok(b.sweep.max.x - b.sweep.min.x > 0.55)
}
market.disposeWorld()

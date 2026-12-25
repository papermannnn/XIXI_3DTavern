// Run from the project root: node tools/probe/market-paths.mjs
// Slot / fallback / placeholder checks plus the real first-person route solver.
// Only 2D texture painting is stubbed; the real scene generator and controller run.
import { build } from 'esbuild'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

const result = await build({
  stdin: {
    contents: [
      "export { buildMountainMarket } from './src/scene/world/market'",
      "export { PLACE_BY_CODE, ZONES, SCENES, slotCodeForTemplate, isDormitoryTemplate } from './src/scene/world/district'",
      "export { FirstPersonController } from './src/scene/first-person'",
      "export { PerspectiveCamera, Vector3, Raycaster, Box3 } from 'three'",
    ].join('\n'),
    resolveDir: process.cwd(),
  },
  platform: 'node', format: 'esm', bundle: true, write: false,
})
const bundle = Buffer.from(result.outputFiles[0].contents).toString('base64')
// 打包模块在 import 时即求值；初始化失败时只打印可读摘要，不输出整段 data URL。
const bundleUrl = 'data:text/javascript;base64,' + bundle
let bundled
 try {
  bundled = await import(bundleUrl)
} catch (error) {
  console.error('MARKET_PROBE_BOOTSTRAP', error?.name, error?.message, String(error?.stack ?? '').split('\n').slice(0, 18).filter(line => !line.includes('data:text/javascript')).join('\n').slice(0, 1400))
  throw error
}
const { buildMountainMarket, FirstPersonController, PerspectiveCamera, Vector3, Raycaster, Box3,
  PLACE_BY_CODE, ZONES, SCENES, slotCodeForTemplate, isDormitoryTemplate } = bundled

const noop = () => {}
const signText = []
const paint = new Proxy({
  measureText: s => ({ width: String(s).length * 50 }),
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  createLinearGradient: () => ({ addColorStop: noop }),
  createRadialGradient: () => ({ addColorStop: noop }),
  fillText: s => { signText.push(String(s)) },
  strokeText: s => { signText.push(String(s)) },
}, { get: (target, key) => target[key] ?? noop })
globalThis.window = new EventTarget()
globalThis.document = Object.assign(new EventTarget(), { documentElement: { lang: 'zh-CN' }, createElement: () => ({ getContext: () => paint }) })
const debugLines = [], warnLines = []
console.debug = (...args) => { debugLines.push(args.map(String).join(' ')) }
console.warn = (...args) => { warnLines.push(args.map(String).join(' ')) }

const plots = JSON.parse(readFileSync('src/data/fixtures/api/buildings.json', 'utf8')).data.buildings
const nonDorm = plots.filter(b => !isDormitoryTemplate(b.template))
const dorm = plots.filter(b => isDormitoryTemplate(b.template))
const clone = value => structuredClone(value)
const DORM_IDS = [108, 110, 112]
const DORM_RE = /宿舍|Inn Yard|Dormitory/i
const messagesSince = (list, from) => list.slice(from).join('\n')

// 1. The slot table is exactly the 53 non-dorm fixture templates; each maps once.
assert.equal(ZONES.length, 17, '17 zones after removing inn')
assert.equal(ZONES.reduce((n, z) => n + z.bays.length, 0), 26, '26 facade bays')
assert.equal(Object.keys(SCENES).length, 27, '27 scene slots')
assert.equal(PLACE_BY_CODE.size, 53, '26 bays in 17 zones plus 27 scenes = 53 slots')
assert.deepEqual(ZONES.filter(z => z.id === 'inn' || z.name === 'Inn Yard'), [], 'inn zone removed')
assert.equal(new Set(nonDorm.map(b => b.template.code)).size, 53, 'fixture non-dorm codes are unique')
assert.equal(new Set(nonDorm.map(b => b.template.code)).size, PLACE_BY_CODE.size)
for (const row of nonDorm) assert.ok(PLACE_BY_CODE.has(row.template.code), 'unmapped fixture code ' + row.template.code)
for (const row of dorm) assert.ok(!PLACE_BY_CODE.has(row.template.code) && !PLACE_BY_CODE.has(row.id), 'dormitory in slot table')
assert.equal([...PLACE_BY_CODE.values()].filter(p => p.kind === 'bay').length, 26)
assert.equal([...PLACE_BY_CODE.values()].filter(p => p.kind === 'scene').length, 27)
assert.deepEqual([...PLACE_BY_CODE.keys()].filter(c => c.startsWith('dormitory_') || c === 'inn'), [])

const mark = () => ({ text: signText.length, debug: debugLines.length, warn: warnLines.length })
const plotNodes = market => market.root.children.filter(o => o.name.startsWith('plot:'))
const pendingNodes = market => market.root.children.filter(o => o.userData.marketPlaceholder === 'pending')
const unregisteredNodes = market => market.root.children.filter(o => o.userData.marketPlaceholder === 'unregistered')
const coveredSlots = market => new Set(market.root.children.flatMap(o => {
  if (o.name.startsWith('plot:') && o.userData.templateCode) return [o.userData.templateCode]
  if (o.userData.marketPlaceholder === 'pending') return [o.userData.slotCode]
  return []
}))
function assertNoDormitory(market, since, label) {
  for (const id of DORM_IDS) assert.ok(!market.anchorPoints.has('plot:' + id), label + ': dorm anchor ' + id)
  assert.equal(market.anchorPoints.has('plot:null'), false, label + ': null anchor')
  assert.equal(market.root.getObjectByName('zone:inn'), undefined, label + ': inn shell')
  assert.ok(!market.colliders.some(c => c.label === 'zone:inn' || c.label === 'plot:108' || c.label === 'plot:110' || c.label === 'plot:112'), label + ': dorm collider')
  assert.ok(!plotNodes(market).some(n => DORM_IDS.includes(n.userData.buildingId)), label + ': dorm node')
  assert.ok(!DORM_RE.test(signText.slice(since.text).join('')), label + ': dorm sign text')
  assert.ok(!DORM_RE.test(messagesSince(debugLines, since.debug)), label + ': dorm debug')
  assert.ok(!/dorm|宿舍|missing|未归位/i.test(messagesSince(warnLines, since.warn)), label + ': dorm/missing warning')
  assert.ok(!/dormitory/i.test(plotNodes(market).map(n => n.userData.templateCode).join(',')), label + ': dorm template node')
}
function assertNoticeVisible(node, label) {
  assert.ok(node.visible, label + ': hidden')
  const meshes = []
  node.traverse(o => { if (o.isMesh) meshes.push(o) })
  assert.ok(meshes.length > 0 && meshes.every(m => m.visible), label + ': no visible mesh')
  const box = new Box3().setFromObject(node)
  assert.ok([box.min.x, box.max.x, box.min.y, box.max.y, box.min.z, box.max.z].every(Number.isFinite), label + ': bounds')
  assert.ok(box.max.y - box.min.y > 2, label + ': notice height ' + (box.max.y - box.min.y).toFixed(2))
  const size = box.getSize(new Vector3())
  assert.ok(Math.max(size.x, size.z) > 1 && Math.min(size.x, size.z) > 0.5, label + ': notice footprint')
}
function reachableIn(market) {
  const { bounds } = market
  const radius = 0.34, step = 0.1
  const colliders = market.colliders.filter(c => c.label !== 'walker')
  const cols = Math.ceil((bounds.maxX - bounds.minX) / step), rows = Math.ceil((bounds.maxZ - bounds.minZ) / step)
  const indexOf = (x, z) => Math.round((z - bounds.minZ) / step) * cols + Math.round((x - bounds.minX) / step)
  const cells = new Uint8Array(cols * rows)
  const distance = (x, z, c) => Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ))
  for (const c of colliders) {
    const x0 = Math.max(0, Math.floor((c.minX - radius - bounds.minX) / step))
    const z0 = Math.max(0, Math.floor((c.minZ - radius - bounds.minZ) / step))
    const x1 = Math.min(cols - 1, Math.ceil((c.maxX + radius - bounds.minX) / step))
    const z1 = Math.min(rows - 1, Math.ceil((c.maxZ + radius - bounds.minZ) / step))
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      if (distance(bounds.minX + i * step, bounds.minZ + j * step, c) < radius) cells[j * cols + i] = 1
    }
  }
  const queue = new Int32Array(cells.length), margin = Math.ceil(radius / step)
  let tail = 0
  function visit(id) {
    if (cells[id]) return
    const i = id % cols, j = Math.floor(id / cols)
    if (i < margin || i > cols - margin || j < margin || j > rows - margin) return
    cells[id] = 2; queue[tail++] = id
  }
  visit(indexOf(market.spawn.x, market.spawn.z))
  for (let head = 0; head < tail; head++) { const id = queue[head]; visit(id + 1); visit(id - 1); visit(id + cols); visit(id - cols) }
  return { reachable: (x, z) => cells[indexOf(x, z)] === 2, colliders, distance, radius }
}
function hitsAnchor(market, key) {
  market.root.updateMatrixWorld(true)
  const p = market.anchorPoints.get(key), node = market.root.getObjectByName(key)
  if (!p || !node) return false
  const box = new Box3().setFromObject(node), target = box.getCenter(new Vector3())
  target.y = Math.min(p.y + 1.7, target.y)
  const eye = new Vector3(p.x, market.groundAt(p.x, p.z) + 1.62, p.z)
  const ray = new Raycaster(eye, target.sub(eye).normalize(), 0, 6)
  let object = ray.intersectObjects(market.root.children.filter(o => o.userData.anchorKey), true)[0]?.object
  while (object && !object.userData.anchorKey) object = object.parent
  return object === node
}
function geometryByCode(market, rows) {
  market.root.updateMatrixWorld(true)
  const byCode = new Map()
  for (const row of rows) {
    const code = row.template?.code
    if (!code || !PLACE_BY_CODE.has(code)) continue
    const node = market.root.getObjectByName('plot:' + row.id)
    if (!node) continue
    const box = new Box3().setFromObject(node), center = box.getCenter(new Vector3()), anchor = market.anchorPoints.get('plot:' + row.id)
    byCode.set(code, { anchor: [anchor.x, anchor.y, anchor.z], center: center.toArray(), size: box.getSize(new Vector3()).toArray() })
  }
  return byCode
}
const closeArr = (a, b, eps = 1e-6) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps)

// 2. Full 56-row fixture: 3 dorm entries vanish before placement; 53 real facades.
const fullMark = mark()
const fullMarket = buildMountainMarket(plots)
const fullText = signText.slice(fullMark.text).join('')
assertNoDormitory(fullMarket, fullMark, 'full fixture')
assert.equal(fullMarket.stats.assets, 53)
assert.equal(fullMarket.stats.slots, 53)
assert.equal(fullMarket.stats.pending, 0)
assert.equal(fullMarket.stats.unregistered, 0)
assert.equal(fullMarket.stats.duplicatesSkipped, 0)
assert.equal(fullMarket.stats.invalidInstances, 0)
assert.equal(fullMarket.stats.dormitoriesExcluded, 3)
assert.equal(plotNodes(fullMarket).length, 53)
assert.equal(pendingNodes(fullMarket).length, 0)
assert.equal(unregisteredNodes(fullMarket).length, 0)
assert.equal(coveredSlots(fullMarket).size, 53)
assert.deepEqual([...coveredSlots(fullMarket)].sort(), [...PLACE_BY_CODE.keys()].sort())
assert.deepEqual(new Set([...fullMarket.anchorPoints.keys()].filter(k => k.startsWith('plot:'))), new Set(nonDorm.map(b => 'plot:' + b.id)))
for (const node of plotNodes(fullMarket)) assert.ok(PLACE_BY_CODE.get(node.userData.templateCode), 'facade at unregistered code')
assert.ok(!fullMarket.anchorPoints.has('plot:108') && !fullMarket.anchorPoints.has('plot:110') && !fullMarket.anchorPoints.has('plot:112'))
assert.ok([...'铁匠铺'].every(ch => fullText.includes(ch)), 'real sign text was painted')
const fullSnapshot = geometryByCode(fullMarket, nonDorm)
assert.equal(fullSnapshot.size, 53)
console.log('FULL_FIXTURE ' + JSON.stringify({ stats: fullMarket.stats, plots: plotNodes(fullMarket).length, pending: pendingNodes(fullMarket).length, unregistered: unregisteredNodes(fullMarket).length, signTextCaptured: signText.length }))

// 3. Existing real route and anchor checks (unchanged expectations; 53 plot anchors now).
const { root, bounds, groundAt, spawn, anchorPoints } = fullMarket
const fullReach = reachableIn(fullMarket)
const colliders = fullReach.colliders, reachable = fullReach.reachable, distance = fullReach.distance
const dynamicWalkers = fullMarket.colliders.length - colliders.length
const radius = fullReach.radius
const camera = new PerspectiveCamera()
const fps = new FirstPersonController({}, camera, { bounds, colliders, radius })
fps.setGroundHeight(groundAt)
fps.setEnabled(true)
const issues = []
function check(ok, message) { if (!ok) issues.push(message) }
function unobstructed(key, x, z) { for (const c of colliders) if (distance(x, z, c) < radius - 1e-6) issues.push(key + ' inside ' + c.label + ' at ' + x + ',' + z) }
for (const { minX, maxX, minZ, maxZ, label } of colliders) assert.ok([minX, maxX, minZ, maxZ].every(Number.isFinite) && minX <= maxX && minZ <= maxZ, 'Invalid collider: ' + label)
unobstructed('spawn', spawn.x, spawn.z)
const plotAnchorKeys = [...anchorPoints.keys()].filter(k => k.startsWith('plot:'))
assert.equal(plotAnchorKeys.length, 53)
assert.ok(anchorPoints.has('wayfarers'))
root.updateMatrixWorld(true)
check(reachable(-21.1, -72), 'Pagoda landing inaccessible')
check(!reachable(0, 0) && !reachable(8, -58), 'River or cliff reachable')
const widths = {}
for (const side of [-1, 1]) {
  const at = side * 8.35
  const limits = colliders.filter(c => c.minZ <= 42 && c.maxZ >= -54)
  const left = Math.max(...limits.filter(c => c.maxX < at).map(c => c.maxX))
  const right = Math.min(...limits.filter(c => c.minX > at).map(c => c.minX))
  const clear = right - left - 2 * radius
  widths[side < 0 ? 'west' : 'east'] = Number(clear.toFixed(2))
  check(clear >= 2.3, 'Narrow street on side ' + side + ': ' + clear.toFixed(2) + 'm')
  console.log(side < 0 ? 'west' : 'east', 'continuous width (player centers):', clear.toFixed(2), 'm')
}
for (const [key, p] of anchorPoints) {
  unobstructed(key, p.x, p.z)
  check(reachable(p.x, p.z), key + ' is disconnected at ' + p.x + ',' + p.z)
  if (!hitsAnchor(fullMarket, key)) issues.push(key + ' missed at eye level')
}
const routes = [
  ['spawn', spawn.x, spawn.z, spawn.x, -54],
  ['bridge', -9, 16, 9, 16],
  ['west stairs', -21, -17.4, -33.5, -17.4],
  ['east stairs', 21, -18.5, 33.5, -18.5],
  ['pagoda', -21.08, -46, -21.08, -72],
  ['west cross street', -8.35, -15.5, -21, -15.5],
  ['east cross street', 8.35, -29, 21, -29],
  ['approach', -8.35, -49, -21.08, -49],
]
for (const sign of [-1, 1]) {
  for (const x of [7.25, 8.35, 9.35]) routes.push(['street ' + sign * x, sign * x, 42, sign * x, -54])
  routes.push(['alley ' + sign, sign * 21, 33, sign * 21, -48])
}
for (const [name, ax, az, bx, bz] of routes) {
  const len = Math.hypot(bx - ax, bz - az)
  for (const reverse of [false, true]) {
    const [x, z, tx, tz] = reverse ? [bx, bz, ax, az] : [ax, az, bx, bz]
    const dt = reverse ? 0.06 : 1 / 60
    fps.teleport(x, z, Math.atan2(x - tx, z - tz))
    fps.moveInput(0, 1)
    if (reverse) fps.keys.add('ShiftLeft')
    let maxJump = 0
    for (let frame = 0; frame * dt < len / (reverse ? 5.4 : 3.1) + 0.08; frame++) {
      const last = camera.position.y
      fps.update(dt)
      maxJump = Math.max(maxJump, Math.abs(camera.position.y - last))
    }
    fps.keys.clear()
    const p = fps.positionNow()
    check(Math.hypot(tx - p.x, tz - p.z) < 0.48, name + ' stopped at ' + p.x.toFixed(2) + ',' + p.z.toFixed(2))
    check(maxJump < (reverse ? 0.40 : 0.08), name + ' vertical jump ' + maxJump.toFixed(3) + 'm')
  }
}
console.log('ROUTES ' + JSON.stringify({ ...fullMarket.stats, plotAnchors: plotAnchorKeys.length, anchors: anchorPoints.size, colliders: colliders.length, dynamicWalkers, traversals: routes.length * 2, widths }))
fps.dispose()
fullMarket.disposeWorld()

// 4. Shift every id by +1000 and reverse the payload: code determines placement, not id/order.
const shiftedRows = clone(plots).map(b => ({ ...b, id: b.id + 1000 })).reverse()
const driftMark = mark()
const driftMarket = buildMountainMarket(shiftedRows)
assertNoDormitory(driftMarket, driftMark, 'shifted fixture')
assert.equal(driftMarket.stats.assets, 53)
const driftSnapshot = geometryByCode(driftMarket, shiftedRows)
assert.equal(driftSnapshot.size, 53)
for (const [code, before] of fullSnapshot) {
  const after = driftSnapshot.get(code)
  assert.ok(after, 'shifted missing code ' + code)
  assert.ok(closeArr(before.anchor, after.anchor, 1e-7), 'anchor moved for ' + code + ': ' + JSON.stringify([before.anchor, after.anchor]))
  assert.ok(closeArr(before.center, after.center, 1e-5), 'geometry moved for ' + code + ': ' + JSON.stringify([before.center, after.center]))
  assert.ok(closeArr(before.size, after.size, 1e-5), 'geometry resized for ' + code)
}
for (const row of nonDorm) assert.ok(driftMarket.anchorPoints.has('plot:' + (row.id + 1000)))
for (const id of nonDorm.map(b => b.id)) assert.ok(!driftMarket.anchorPoints.has('plot:' + id), 'old id leaked ' + id)
console.log('ID_SHIFT_PLUS_1000_AND_REVERSE ' + JSON.stringify({ comparedCodes: driftSnapshot.size, allAnchorsIdentical: true, allGeometryCentersIdentical: true, example: { code: 'blacksmith', oldId: 1, newId: 1001, oldAnchor: fullSnapshot.get('blacksmith').anchor, newAnchor: driftSnapshot.get('blacksmith').anchor } }))
driftMarket.disposeWorld()

// 5. Read-only new-library shape: 45 rows, 8 absent templates, explicit pending placeholders.
const seededAbsent = new Set(['iron_mine', 'smeltery', 'clinic', 'charcoal_kiln', 'scavenge', 'clue_bureau', 'alchemy_workshop', 'hot_spring'])
// Reconstructed projection of the read-only seed rules, not a captured live response.
// The historical runtime report retained the count/status summary, not all 45 rows.
const newLibrary = clone(nonDorm).filter(b => !seededAbsent.has(b.template.code)).map(b => {
  const status = ['transcendent_assessment_court', 'campaign_hall'].includes(b.template.code) ? 'built'
    : ['lumber_mill', 'quarry', 'task_board'].includes(b.template.code) ? 'building' : 'locked'
  const { code, name, category, icon, description, build_hours } = b.template
  return { id: b.id, template_id: b.template_id, status, disabled: false,
    progress_percent: status === 'built' ? 100 : 0, custom_name: null,
    template: { code, name, category, icon, description, build_hours } }
})
assert.equal(newLibrary.length, 45)
assert.equal(newLibrary.filter(b => b.status === 'built').length, 2)
assert.equal(newLibrary.filter(b => b.status === 'building').length, 3)
assert.equal(newLibrary.filter(b => b.status === 'locked').length, 40)
const m45Mark = mark()
const m45 = buildMountainMarket(newLibrary)
assertNoDormitory(m45, m45Mark, 'new-library 45')
assert.equal(m45.stats.assets, 45)
assert.equal(m45.stats.slots, 53)
assert.equal(m45.stats.pending, 8)
assert.equal(m45.stats.unregistered, 0)
assert.equal(m45.stats.duplicatesSkipped, 0)
assert.equal(m45.stats.dormitoriesExcluded, 0)
assert.equal(plotNodes(m45).length, 45)
assert.equal(pendingNodes(m45).length, 8)
assert.equal(unregisteredNodes(m45).length, 0)
assert.equal(coveredSlots(m45).size, 53)
assert.deepEqual([...coveredSlots(m45)].sort(), [...PLACE_BY_CODE.keys()].sort())
assert.equal(new Set([...m45.anchorPoints.keys()].filter(k => k.startsWith('plot:'))).size, 45)
const pending45 = new Set(pendingNodes(m45).map(n => n.userData.slotCode))
assert.deepEqual([...pending45].sort(), [...seededAbsent].sort())
for (const node of pendingNodes(m45)) {
  assertNoticeVisible(node, 'pending ' + node.userData.slotCode)
  assert.equal(node.name, 'pending:' + node.userData.slotCode)
  assert.equal(node.userData.anchorKey, undefined, 'pending slot must not be pickable')
  assert.equal(node.userData.buildingId, undefined, 'pending slot must not bind building id')
  assert.equal(node.userData.placeholderLabel, '待建')
  assert.ok(node.children.some(o => o.name === 'sign'), 'pending has a sign mesh')
  assert.ok(!m45.root.children.some(o => o.userData.anchorKey && o.userData.slotCode === node.userData.slotCode))
}
const m45Sign = signText.slice(m45Mark.text).join('')
assert.ok([...'待建'].every(ch => m45Sign.includes(ch)), '待建 painted')
assert.ok(pendingNodes(m45).every(n => !rootIsPickable(m45, n)))
function rootIsPickable(market, node) { return market.root.children.some(o => o.userData.anchorKey && (o === node || o.name === node.name)) }
const m45Reach = reachableIn(m45)
for (const [key, p] of m45.anchorPoints) if (key.startsWith('plot:')) {
  assert.ok(m45Reach.reachable(p.x, p.z), 'm45 anchor unreachable ' + key)
  assert.ok(!m45Reach.colliders.some(c => m45Reach.distance(p.x, p.z, c) < m45Reach.radius - 1e-6), 'm45 anchor covered ' + key)
}
console.log('NEW_LIBRARY_45 ' + JSON.stringify({ rows: newLibrary.length, statuses: { built: 2, building: 3, locked: 40 }, stats: m45.stats, realFacades: plotNodes(m45).length, pendingCodes: [...pending45].sort(), totalSlotsCovered: coveredSlots(m45).size, pendingHasCTA: false }))
m45.disposeWorld()

// 6. Unknown code becomes a clickable unregistered notice; missing slots stay separate.
const unknownMark = mark()
const withUnknown = [...clone(newLibrary), { ...clone(newLibrary.find(b => b.template.code === 'blacksmith')), id: 90001, custom_name: null, status: 'built', template: { ...clone(newLibrary.find(b => b.template.code === 'blacksmith').template), code: 'new_moon_teahouse', name: '新月茶室', category: 'leisure' } }]
const mu = buildMountainMarket(withUnknown)
assert.equal(mu.stats.assets, 46)
assert.equal(mu.stats.pending, 8)
assert.equal(mu.stats.unregistered, 1)
assert.equal(mu.stats.slots, 53)
assert.equal(unregisteredNodes(mu).length, 1)
assert.equal(pendingNodes(mu).length, 8)
assert.equal(plotNodes(mu).length, 46)
const uNode = mu.root.getObjectByName('plot:90001')
assert.ok(uNode && uNode.userData.marketPlaceholder === 'unregistered')
assert.equal(uNode.userData.templateCode, 'new_moon_teahouse')
assert.equal(uNode.userData.registration, 'unregistered')
assert.equal(uNode.userData.anchorKey, 'plot:90001')
assert.equal(uNode.userData.buildingId, 90001)
assert.equal(uNode.userData.placeholderLabel, '未登记建筑')
assert.ok(mu.anchorPoints.has('plot:90001'))
assertNoticeVisible(uNode, 'unregistered 90001')
assert.equal(hitsAnchor(mu, 'plot:90001'), true, 'unregistered notice must be clickable at eye level')
const muReach = reachableIn(mu)
const uAnchor = mu.anchorPoints.get('plot:90001')
assert.ok(muReach.reachable(uAnchor.x, uAnchor.z), 'unregistered anchor unreachable')
assert.ok(muReach.distance(uAnchor.x, uAnchor.z, mu.colliders.find(c => c.label === 'unregistered:90001')) >= 0.34, 'unregistered anchor covered')
const muSign = signText.slice(unknownMark.text).join('')
assert.ok([...'未登记建筑'].every(ch => muSign.includes(ch)), '未登记建筑 painted')
assert.ok(!DORM_RE.test(muSign))
assert.equal(coveredSlots(mu).size, 54, '53 known slot positions plus the separate unregistered annex')
console.log('UNKNOWN_CODE_PLUS_PENDING ' + JSON.stringify({ stats: mu.stats, unknown: { id: 90001, code: uNode.userData.templateCode, anchor: [uAnchor.x, uAnchor.y, uAnchor.z], rayPick: true, reachable: true }, pendingCodes: [...pendingNodes(mu).map(n => n.userData.slotCode)].sort() }))
mu.disposeWorld()

// 6b. Many unknown codes must all remain visible/clickable, not silently dropped or exhausting the annex.
const stressRows = [...clone(newLibrary)]
for (let i = 0; i < 24; i += 1) {
  stressRows.push({ ...clone(newLibrary[0]), id: 91000 + i, template: { ...clone(newLibrary[0].template), code: 'unregistered_stress_' + String(i).padStart(2, '0'), name: '未登记占位 ' + i, category: 'leisure' }, status: 'built' })
}
const ms = buildMountainMarket(stressRows)
assert.equal(ms.stats.assets, 69)
assert.equal(ms.stats.unregistered, 24)
assert.equal(ms.stats.pending, 8)
assert.equal(unregisteredNodes(ms).length, 24)
assert.equal(new Set(unregisteredNodes(ms).map(n => n.userData.templateCode)).size, 24)
assert.equal(new Set(unregisteredNodes(ms).map(n => n.name)).size, 24)
const stressReach = reachableIn(ms)
for (const node of unregisteredNodes(ms)) {
  const key = node.userData.anchorKey, p = ms.anchorPoints.get(key)
  assert.ok(p && stressReach.reachable(p.x, p.z) && !stressReach.colliders.some(c => stressReach.distance(p.x, p.z, c) < stressReach.radius - 1e-6), 'stress notice blocked ' + key)
  assert.ok(hitsAnchor(ms, key), 'stress notice not clickable ' + key)
}
assert.equal(coveredSlots(ms).size, 77)
console.log('UNKNOWN_BATCH_24 ' + JSON.stringify({ stats: ms.stats, uniqueCodes: 24, allAnchorsReachable: true, allAnchorsPickable: true }))
ms.disposeWorld()

// 7. Deterministic duplicate choice (min id) and exactly one debug line.
const dupMark = mark()
const extraBlacksmith = clone(nonDorm.find(b => b.template.code === 'blacksmith'))
extraBlacksmith.id = 0
const dupRows = [extraBlacksmith, ...clone(plots).reverse()]
const dupMarket = buildMountainMarket(dupRows)
assertNoDormitory(dupMarket, dupMark, 'duplicate fixture')
assert.equal(dupMarket.stats.assets, 53)
assert.equal(dupMarket.stats.duplicatesSkipped, 1)
assert.equal(plotNodes(dupMarket).length, 53)
assert.equal(coveredSlots(dupMarket).size, 53)
assert.ok(dupMarket.anchorPoints.has('plot:0'), 'min-id duplicate should be rendered')
assert.ok(!dupMarket.anchorPoints.has('plot:1'), 'larger-id duplicate should not render')
assert.equal(dupMarket.root.getObjectByName('plot:1'), undefined)
const dupDebug = debugLines.slice(dupMark.debug).filter(l => l.includes('duplicate building code') && l.includes('blacksmith'))
assert.equal(dupDebug.length, 1, 'one debug line for the duplicated code')
assert.ok(dupDebug[0].includes('rendered instance 0') && dupDebug[0].includes('skipped 1'))
assert.ok(closeArr(fullSnapshot.get('blacksmith').anchor, dupMarket.anchorPoints.get('plot:0').toArray(), 1e-6), 'min-id duplicate stays at code slot')
console.log('DUPLICATE_CODE ' + JSON.stringify({ stats: dupMarket.stats, keptId: 0, skippedId: 1, anchor: dupMarket.anchorPoints.get('plot:0').toArray(), debugLines: dupDebug }))
dupMarket.disposeWorld()

// 8. code → handler_key → name fallback; empty identity → unregistered; null id → filtered, pending slot.
const fbMark = mark()
const fallbackRows = clone(nonDorm)
const byCode = code => fallbackRows.find(b => b.template.code === code)
Object.assign(byCode('blacksmith').template, { code: '', handler_key: '', name: 'blacksmith' })
Object.assign(byCode('tailor_workshop').template, { code: '', name: 'Tailor display only' })
Object.assign(byCode('wish_pool').template, { code: '', handler_key: '', name: '' })
byCode('flower_shop').id = null
const fb = buildMountainMarket(fallbackRows)
assertNoDormitory(fb, fbMark, 'fallback fixture')
assert.equal(fb.stats.assets, 52)
assert.equal(fb.stats.pending, 2)
assert.equal(fb.stats.unregistered, 1)
assert.equal(fb.stats.invalidInstances, 1)
assert.equal(pendingNodes(fb).length, 2)
assert.equal(unregisteredNodes(fb).length, 1)
assert.ok(fb.anchorPoints.has('plot:1'), 'handler_key/name fallback for blacksmith')
assert.ok(fb.anchorPoints.has('plot:2'), 'handler_key fallback for tailor_workshop')
assert.ok(closeArr(fullSnapshot.get('blacksmith').anchor, fb.anchorPoints.get('plot:1').toArray(), 1e-6))
assert.ok(closeArr(fullSnapshot.get('tailor_workshop').anchor, fb.anchorPoints.get('plot:2').toArray(), 1e-6))
assert.deepEqual([...pendingNodes(fb).map(n => n.userData.slotCode)].sort(), ['flower_shop', 'wish_pool'])
assert.equal(fb.anchorPoints.has('plot:null'), false)
assert.equal(fb.root.getObjectByName('plot:null'), undefined)
const fallbackUnknown = unregisteredNodes(fb)[0]
assert.equal(fallbackUnknown.userData.buildingId, 23)
assert.equal(fallbackUnknown.userData.templateCode, '')
assert.notDeepEqual(fb.anchorPoints.get('plot:23').toArray(), fullSnapshot.get('wish_pool').anchor, 'empty identity is not placed in the wish_pool slot')
assert.ok(fbReachCheck(fb), 'fallback anchors reachable')
function fbReachCheck(market) { const r = reachableIn(market); return [...market.anchorPoints].every(([k, p]) => !k.startsWith('plot:') || (r.reachable(p.x, p.z) && !r.colliders.some(c => r.distance(p.x, p.z, c) < r.radius - 1e-6))) }
console.log('CODE_FALLBACKS ' + JSON.stringify({ stats: fb.stats, pendingCodes: [...pendingNodes(fb).map(n => n.userData.slotCode)].sort(), mappedByHandlerOrName: { blacksmith: 'name', tailor_workshop: 'handler_key' }, emptyIdentity: { templateCode: fallbackUnknown.userData.templateCode, commandId: fallbackUnknown.userData.buildingId }, nullIdPendingCodes: ['flower_shop'] }))
fb.disposeWorld()

const report = {
  generatedAt: new Date().toISOString(),
  fixture: { rows: plots.length, dormitories: dorm.length, nonDormTemplates: nonDorm.length },
  slots: { zones: ZONES.length, bays: 26, scenes: 27, total: PLACE_BY_CODE.size },
  full: { stats: fullMarket.stats, plots: 53, pending: 0, unregistered: 0 },
  routes: { checks: issues.length, traversals: routes.length * 2, widths },
  idShiftPlus1000AndReverse: { comparedCodes: 53, anchorsIdentical: true, geometryCentersIdentical: true, example: { code: 'blacksmith', oldId: 1, newId: 1001, anchor: fullSnapshot.get('blacksmith').anchor } },
  newLibrary45: { rows: newLibrary.length, statuses: { built: 2, building: 3, locked: 40 }, stats: m45.stats, pendingCodes: [...pending45].sort(), realFacades: 45, coveredSlots: 53 },
  unknownPlusPending: { stats: mu.stats, unknown: { code: 'new_moon_teahouse', id: 90001, clickable: true, reachable: true }, pendingCodes: [...seededAbsent].sort() },
  unknownBatch24: { count: 24, assets: ms.stats.assets, pending: ms.stats.pending, reachable: true, clickable: true },
  duplicate: { stats: dupMarket.stats, keptId: 0, skippedId: 1, debug: dupDebug, anchor: dupMarket.anchorPoints.get('plot:0').toArray() },
  fallback: { stats: fb.stats, pendingCodes: ['flower_shop', 'wish_pool'], emptyIdentity: 'unregistered', nullId: 'filtered, pending flower_shop' },
}
mkdirSync('.tmp/market-slots-acceptance', { recursive: true })
writeFileSync('.tmp/market-slots-acceptance/report.json', JSON.stringify(report, null, 2) + '\n')
writeFileSync('.tmp/market-slots-acceptance/new-library-45.json', JSON.stringify({ code: 200, data: { buildings: newLibrary } }, null, 2) + '\n')
console.log('SUMMARY ' + JSON.stringify(report))
if (issues.length) {
  console.error(issues.join('\n'))
  process.exitCode = 1
}

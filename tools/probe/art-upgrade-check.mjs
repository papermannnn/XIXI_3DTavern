// Run from the project root with the local Vite server on 5310. All API requests stay offline.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launchBrowser, evaluate, shot, enterGuest, switchTo, setHudVisible, consoleErrors } from './art-r2-visual.mjs'
import { analysePng } from './art-r2-stats.mjs'

const outDir = 'shots/art-upgrade'
mkdirSync(outDir, { recursive: true })
const client = await launchBrowser(9612, 1600, 900)
const report = { checks: [], screenshots: {} }
function check(name, ok, detail) {
  report.checks.push({ name, ok: Boolean(ok), detail })
  console.log(ok ? 'PASS' : 'FAIL', name, JSON.stringify(detail))
  if (!ok) process.exitCode = 1
}
// Pass self-contained functions to the existing local debug page, not nested JS strings.
function game(fn, ...args) {
  return evaluate(client, '(' + fn.toString() + ')(window.__tavern, ...' + JSON.stringify(args) + ')')
}
async function save(name, pos, target) {
  if (pos) await game((t, p, q) => t.setFreeCamera(p, q), pos, target)
  await sleep(480)
  const path = join(outDir, name + '.png')
  await shot(client, path)
  report.screenshots[name] = analysePng(path)
}

try {
  await enterGuest(client)
  await switchTo(client, 'town')
  await setHudVisible(client, false)
  await game(t => { t.setAtmosphereAuto(false); t.resetView() })
  await save('town-00-spawn')
  const town = await game(t => {
    const m = t.market
    const stalls = m.colliders.filter(c => c.label === 'stall')
    const walkers = m.crowd.figures.filter(f => f.route)
    const keepers = stalls.map(c => m.crowd.figures.filter(({ spec: p }) => !p.path &&
      p.x > c.minX && p.x < c.maxX && p.z > c.minZ && p.z < c.maxZ))
    const vendors = keepers.flat()
    // Compare each keeper's poses across the whole gesture, including its rests.
    const start = vendors.map(f => [f.armR, f.armL, f.head].map(j => j.quaternion.clone()))
    const angles = vendors.map(() => 0)
    for (let sample = 0; sample <= 40; sample++) {
      m.crowd.update(sample * 0.25, m.groundAt)
      vendors.forEach((f, i) => {
        const motion = [f.armR, f.armL, f.head].map((j, k) => j.quaternion.angleTo(start[i][k]))
        angles[i] = Math.max(angles[i], ...motion)
      })
    }
    m.update(t.clock.elapsedTime, t.world)
    const peaks = m.root.getObjectByName('qingyun-sanctuary')
    const { Box3, Vector3 } = window.__market.THREE
    const box = new Box3().setFromObject(peaks)
    const focus = new Vector3(8, 49, -110).project(t.camera)
    return { scene: t.currentScene(), stats: t.stats(), fov: t.camera.fov, canopies: m.canopies.length,
      peakVisible: peaks.visible && Math.abs(focus.x) < 1 && Math.abs(focus.y) < 1 && focus.z < 1,
      summitZ: box.max.z, limit: m.bounds.minZ, stalls: stalls.length, walkers: walkers.length,
      assigned: keepers.every(group => group.length === 1), angles: angles.map(v => +v.toFixed(3)),
      actions: vendors.map(f => f.spec.act) }
  })
  report.town = town
  check('主街出生点可望宗门，内山处于可行走边界外', town.peakVisible && town.summitZ < town.limit, [town.summitZ, town.limit])
  check('十个摊位各有一位动作可测的摊主', town.stalls === 10 && town.assigned && town.angles.every(v => v > 0.035), [town.actions, town.angles])
  check('街树花冠与行人接入场景', town.walkers === 4 && town.canopies > 0, [town.canopies, town.walkers])
  await save('town-01-street', [8.1, 1.72, 32], [6.2, 3.2, -34])
  await save('town-02-bridge', [-7.2, 2.2, 24], [0, 2.0, 14.5])
  await save('town-03-sect', [4, 1.9, 19], [8, 31, -107])
  await save('town-04-stall-close', [-8.7, 1.55, 36.6], [-12.13, 1.38, 36.6])
  for (const preset of ['dusk', 'bluehour', 'night', 'rain']) {
    await game((t, key) => t.world.setPreset(key, true), preset)
    await save('town-' + preset, [0.7, 3.1, 16.4], [0, 14, -63])
  }
  check('各时段画面可读', Object.values(report.screenshots).every(s => s.lumaStd > 10 && s.blownPct < 20), Object.values(report.screenshots).map(s => s.meanLuma))
  // Step the actual controller and world in render order. No wall-clock assumption about NPC position or frame rate.
  for (const dt of [1 / 60, 0.06]) {
    const encounter = await game((t, dt) => {
      const m = t.market, fps = t.fps
      t.resetView()
      const rig = m.crowd.figures.find(f => f.route && f.spec.x === 8)
      const p = rig.root.position
      const separation = () => Math.hypot(p.x - t.camera.position.x, p.z - t.camera.position.z)
      let time = 15
      m.update(time, t.world)
      fps.teleport(p.x, p.z - 1.5, Math.PI)
      let min = Infinity, tracked = true
      function step(seconds) {
        for (let i = 0; i < Math.ceil(seconds / dt); i++) {
          fps.update(dt)
          m.update(time += dt, t.world, t.camera.position)
          min = Math.min(min, separation())
          tracked &&= m.colliders.some(c => c.label === 'walker' &&
            Math.abs((c.minX + c.maxX) / 2 - p.x) < 0.001 && Math.abs((c.minZ + c.maxZ) / 2 - p.z) < 0.001)
        }
      }
      step(3.8)
      const stop = separation(), speed = rig.move
      fps.moveInput(0, 1)
      step(0.65)
      fps.moveInput(0, 0)
      const z = p.z
      t.resetView()
      step(1.1)
      const resumed = Math.abs(z - p.z)
      m.update(t.clock.elapsedTime, t.world)
      return { min, stop, speed, tracked, resumed }
    }, dt)
    check('迎面停步、主动相撞、让路续行 dt=' + dt.toFixed(3), encounter.tracked && encounter.stop >= 0.84 && encounter.stop < 0.9 && encounter.speed < 0.03 && encounter.min >= 0.59 && encounter.resumed > 0.5, encounter)
  }
  await switchTo(client, 'tavern_hall')
  await setHudVisible(client, false)
  await save('hall-01-closed-gallery', [5.65, 1.73, 6.1], [9.45, 2.2, 0])
  const stair = await game(t => {
    t.walkToAnchor('stairs')
    const screen = t.screenOfAnchor('stairs')
    const hit = t.pickAt(screen.x, screen.y)
    const gallery = t.scene.getObjectByName('hall-gallery')
    t.fps.teleport(9, 5.4, 0)
    t.fps.moveInput(0, 1)
    for (let i = 0; i < 120; i++) t.fps.update(1 / 60)
    t.fps.moveInput(0, 0)
    return { player: t.playerNow(), visible: !!gallery?.getObjectByName('gallery:closed-notice')?.visible, hit }
  })
  check('入口告示可见，向前行走被封绳拦住', stair.visible && Math.abs(stair.player[2] - 2.9) < 0.03, stair)
  await game(t => t.resetView())
  report.consoleErrors = consoleErrors(client)
  check('浏览器无运行时错误', !report.consoleErrors.length, report.consoleErrors)
} finally {
  client.close()
  writeFileSync(join(outDir, 'qa-summary.json'), JSON.stringify(report, null, 2))
}

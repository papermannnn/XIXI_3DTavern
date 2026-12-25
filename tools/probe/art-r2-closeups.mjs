/** Real Vite views; offline snapshots only. No fixture files or server state are changed. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { launchBrowser, enterGuest, switchTo, evaluate, setHudVisible, shot, consoleErrors, parseArgs } from './art-r2-visual.mjs'
import { analysePng } from './art-r2-stats.mjs'
const opts = parseArgs()
const dir = opts.out ?? 'shots/art-r2-after'
mkdirSync(dir, { recursive: true })
const c = await launchBrowser(Number(opts.port ?? 9634), 1600, 900)
const report = { views: {} }
async function frame(name, pos, target, fov = 54) {
  await evaluate(c, `(() => { const t=window.__tavern; t.setFreeCamera(${JSON.stringify(pos)},${JSON.stringify(target)}); t.camera.fov=${fov}; t.camera.updateProjectionMatrix(); t.renderNow() })()`)
  await sleep(680)
  const path = dir + '/' + name + '.png'
  await shot(c, path)
  const pixels = analysePng(path)
  report.views[name] = { path, pos, target, fov, pixels }
  if (pixels.darkPct > 55 || pixels.lumaStd < 9) throw Error('Check exposure: ' + name + ' ' + JSON.stringify(pixels))
}
async function mixedBeds() {
  const t = window.__tavern
  const keys = [0,1,2,3].map(i => 'bed:56:' + i)
  if (t.currentScene() !== 'dorm' || !keys.every(k => t.hall.seatNodes.has(k))) throw Error('Wrong scene or room')
  // Use the already loaded URL, including Vite’s HMR timestamp. A bare import can create a second store.
  const urls = performance.getEntriesByType('resource').map(e => e.name).filter(url => new URL(url).pathname === '/src/data/tavern-store.ts')
  let rows
  for (const url of new Set(urls.reverse())) {
    const mod = await import(url)
    if (mod.activeScene.value === 'dorm' && mod.seats.length === 32) { rows = mod.seats; break }
  }
  rows ??= document.querySelector('#app').__vue_app__?._instance?.setupState?.seats
  const beds = keys.map(k => rows?.find(s => s.seat_key === k))
  if (!beds.every(s => s?.adventurer && t.actors.get(s.seat_key)?.group.userData.sleeper)) throw Error('Could not verify all occupied beds on the rendered snapshot: ' + JSON.stringify({ urls, count: rows?.length, actors: t.actors.size }))
  for (const bed of beds.slice(2)) bed.adventurer = null
  await new Promise(resolve => requestAnimationFrame(resolve))
  t.syncSeats()
  const state = beds.map(s => ({ key: s.seat_key, occupied: Boolean(s.adventurer), silhouette: Boolean(t.actors.get(s.seat_key)?.group.userData.sleeper) }))
  if (!state.every((b,i) => b.occupied === (i < 2) && b.occupied === b.silhouette) || t.actors.size !== 30) throw Error('Mixed snapshot was not applied: ' + JSON.stringify(state))
  return state
}
try {
  await enterGuest(c)
  await setHudVisible(c, false)
  await evaluate(c, "document.querySelector('.prompt-dismiss')?.click()")
  await frame('tavern_hall-entry', [0,1.62,8.55], [-3.6,1.72,-3.5], 58)
  await switchTo(c, 'tea_house')
  await frame('tea_house-window', [1.86,1.62,-0.25], [-0.3,1.44,-4.95], 59)
  await frame('tea_house-rill', [8.38,1.62,4.7], [10.52,0.45,-0.3], 53)
  await switchTo(c, 'hot_spring')
  await frame('hot_spring-water', [4.71,1.62,7.72], [-1.4,0.7,3.42], 55)
  await switchTo(c, 'dorm')
  await sleep(720)
  report.dormMutation = await evaluate(c, '(' + mixedBeds.toString() + ')()')
  await frame('dorm-room-beds-closeup', [1.96,1.62,-5.32], [4.45,0.74,-5.32], 66)
  await switchTo(c, 'skill_school')
  await frame('skill_school-eight', [0,2.85,9.16], [0,1.0,0], 65)
  await frame('skill_school-forge-closeup', [-4.98,1.62,-0.05], [-6.63,1.16,-1.6], 52)
  report.consoleErrors = consoleErrors(c)
  writeFileSync(dir + '/closeups.json', JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
  if (report.consoleErrors.length) throw Error('Console errors')
} finally { c.close() }

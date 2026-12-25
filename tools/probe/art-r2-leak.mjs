/** 切场释放回归：五景循环三趟，记录 GPU 几何/纹理/程序数与 JS 堆，确认不随切场持续上涨。纯离线。 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launchBrowser, enterGuest, switchTo, evaluate, consoleErrors, parseArgs } from './art-r2-visual.mjs'
const opts = parseArgs()
const outPath = opts.out ?? 'shots/art-r2-after/leak.json'
const client = await launchBrowser(Number(opts.port ?? 9632), 1600, 900)
const report = { cycles: [] }
try {
  await enterGuest(client)
  for (let cycle = 1; cycle <= 3; cycle += 1) {
    const rows = {}
    for (const id of ['tavern_hall', 'tea_house', 'hot_spring', 'dorm', 'skill_school']) {
      await switchTo(client, id)
      const expectedActors = { tavern_hall: 9, tea_house: 2, hot_spring: 0, dorm: 32, skill_school: 0 }[id]
      const settleStart = Date.now()
      while (Date.now() - settleStart < 5000) {
        const settled = await evaluate(client, "(() => { const t=window.__tavern; return t.actorsNow().length === " + expectedActors + " })()")
        if (settled) break
        await sleep(120)
      }
      await sleep(420)
      rows[id] = await evaluate(client, "(() => { const t=window.__tavern; const m=t.renderer.info.memory; return { geometries:m.geometries, textures:m.textures, programs:t.renderer.info.programs?.length ?? 0, calls:t.renderer.info.render.calls, sceneChildren:t.scene.children.length, hallChildren:t.hall?.root.children.length ?? 0, venueVisible: !!t.venue?.root.visible } })()")
    }
    report.cycles.push({ cycle, rows })
    console.log('cycle', cycle, JSON.stringify(rows))
  }
  report.consoleErrors = consoleErrors(client)
  console.log('consoleErrors=' + JSON.stringify(report.consoleErrors))
} finally { client.close() }
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify(report, null, 2))

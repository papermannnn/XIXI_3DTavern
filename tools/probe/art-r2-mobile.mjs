/**
 * 430×932 移动视口取证：真实触屏模拟 + 离线快照；检查画质档、移动输入和可用 FPS。
 * 用法：node tools/probe/art-r2-mobile.mjs --out=shots/art-r2-after/mobile
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launchBrowser, enterGuest, switchTo, evaluate, consoleErrors, parseArgs } from './art-r2-visual.mjs'

const opts = parseArgs()
const outDir = opts.out ?? 'shots/art-r2-after/mobile'
const client = await launchBrowser(Number(opts.port ?? 9624), 430, 932, { mobile: true })
const summary = {}
try {
  await enterGuest(client)
  for (const id of (opts.only ? opts.only.split(',') : ['tavern_hall', 'tea_house', 'hot_spring', 'dorm', 'skill_school'])) {
    const state = await switchTo(client, id)
    await evaluate(client, 'window.__tavern.resetView(); true')
    await sleep(500)
    const before = await evaluate(client, '({ player: window.__tavern.playerNow(), tier: window.__tavern.applyQualityTier(), fps: window.__tavern.measureFps(120), scene: window.__tavern.currentScene(), stats: window.__tavern.stats() })')
    await sleep(700)
    const quality = await evaluate(client, 'window.__tavern.applyQualityTier()')
    await sleep(120)
    mkdirSync(outDir, { recursive: true })
    const shotPath = outDir + '/' + id + '-mobile-spawn.png'
    const shot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
    writeFileSync(shotPath, Buffer.from(shot.data, 'base64'))
    // 真实摇杆路径：向前 1.2s，再向左 0.6s，确认移动输入和碰撞/边界起效。
    await evaluate(client, "window.__tavern.moveInput(0, 1); true")
    await sleep(1200)
    await evaluate(client, "window.__tavern.moveInput(-0.7, 0.35); true")
    await sleep(600)
    await evaluate(client, "window.__tavern.moveInput(0, 0); true")
    const afterMove = await evaluate(client, '({ player: window.__tavern.playerNow(), scene: window.__tavern.currentScene(), visible: document.body.innerText.length > 0, errors: document.querySelectorAll(".loading-card.error").length })')
    const fps = await evaluate(client, 'window.__tavern.measureFps(180)')
    summary[id] = { scene: state?.stats?.sceneId, initial: before, quality, afterMove, fps, shot: shotPath }
    console.log(id, JSON.stringify({ stats: state?.stats, quality, moved: before.player + '=>' + afterMove.player, fps: fps.avg + '/' + fps.low1 }))
  }
  summary.consoleErrors = consoleErrors(client)
  console.log('consoleErrors=' + JSON.stringify(summary.consoleErrors))
} finally { client.close() }
mkdirSync(dirname(outDir), { recursive: true })
writeFileSync(outDir + '/summary.json', JSON.stringify(summary, null, 2))

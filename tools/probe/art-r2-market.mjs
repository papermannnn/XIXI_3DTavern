/**
 * 坊市纯测试数据回归：CDP Fetch 拦截 /api/*，仅 /buildings 返回本地 fixture，其余 503 触发离线。
 * 检查 53 个非宿舍槽位、floating/sunken/onRiver/tiny、__market 探针、五档+Auto 控件和切换。
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launchBrowser, enterGuest, switchTo, evaluate, consoleErrors, parseArgs } from './art-r2-visual.mjs'

const opts = parseArgs()
const outPath = opts.out ?? 'shots/art-r2-after/market-offline.json'
const shotPath = opts.shot ?? 'shots/art-r2-after/market-offline.png'
const fixture = JSON.parse(readFileSync('src/data/fixtures/api/buildings.json', 'utf8'))
const client = await launchBrowser(Number(opts.port ?? 9630), 1600, 900)
// 其余 /api/* 由 URL 黑名单拦掉（离线）；仅在页面内把 buildings 的 fetch 回放成本地 fixture。
// 这样不会产生网络错误日志，也不触达后端/契约模拟器。
const fixtureBody = JSON.stringify(fixture)
await client.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const orig = window.fetch; window.fetch = function(input, init) { const url = typeof input === 'string' ? input : input?.url || ''; if (url.includes('/api/xianxia/buildings')) return Promise.resolve(new Response(${JSON.stringify(fixtureBody)}, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } })); return orig.call(this, input, init); }; })();` })
const report = {}
try {
  await enterGuest(client)
  await switchTo(client, 'town')
  const started = Date.now()
  while (Date.now() - started < 90000) {
    const ready = await evaluate(client, "!!(window.__tavern && window.__tavern.currentScene()==='town' && window.__market)")
    if (ready) break
    await sleep(350)
  }
  await sleep(1200)
  report.market = await evaluate(client, `(() => {
    const { THREE, market } = window.__market
    const plots = []
    market.root.traverse((o) => { if (o.name && o.name.startsWith('plot:')) plots.push(o) })
    const out = { count: plots.length, floating: [], sunken: [], onRiver: [], tiny: [] }
    for (const p of plots) {
      p.updateWorldMatrix(true, true)
      const b = new THREE.Box3().setFromObject(p)
      const c = b.getCenter(new THREE.Vector3())
      const g = market.groundAt(c.x, c.z)
      const id = p.userData.buildingId
      if (b.min.y - g > 0.45) out.floating.push([id, +(b.min.y - g).toFixed(2)])
      if (b.min.y - g < -0.6) out.sunken.push([id, +(b.min.y - g).toFixed(2)])
      if (Math.abs(c.x) < 6.4) out.onRiver.push([id, +c.x.toFixed(1)])
      const s = b.getSize(new THREE.Vector3())
      if (Math.max(s.x, s.z) < 1.2) out.tiny.push(id)
    }
    out.stats = window.__tavern.stats()
    out.atmoBefore = window.__tavern.atmosphereNow()
    out.debugMarket = Boolean(window.__market && window.__market.THREE && window.__market.env)
    out.options = [...document.querySelectorAll('select.top-select option')].map(o => o.value + ':' + o.textContent.trim())
    return out
  })()`)
  // 五档 + Auto 控件：真实下拉切换 night 后应生效。
  report.atmo = await evaluate(client, `(() => { const sel=document.querySelector('select.top-select'); if(!sel) return {missing:true}; sel.value='night'; sel.dispatchEvent(new Event('change',{bubbles:true})); return { selected: sel.value, now: window.__tavern.atmosphereNow() } })()`)
  await sleep(2400)
  report.atmoAfterNight = await evaluate(client, "({ now: window.__tavern.atmosphereNow(), preset: window.__market.env.presetName ?? null, fog: window.__market.scene.fog?.color?.getHexString?.() ?? null })")
  await evaluate(client, `(() => { const sel=document.querySelector('select.top-select'); sel.value='afternoon'; sel.dispatchEvent(new Event('change',{bubbles:true})); })()`)
  await sleep(1400)
  report.fps = await evaluate(client, 'window.__tavern.measureFps(120)')
  report.render = await evaluate(client, '({ calls: window.__tavern.renderer.info.render.calls, triangles: window.__tavern.renderer.info.render.triangles, geometries: window.__tavern.renderer.info.memory.geometries, textures: window.__tavern.renderer.info.memory.textures })')
  report.consoleErrors = consoleErrors(client)
  const shot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  mkdirSync(dirname(shotPath), { recursive: true })
  writeFileSync(shotPath, Buffer.from(shot.data, 'base64'))
  report.screenshot = shotPath
  console.log(JSON.stringify(report, null, 2))
} finally {
  client.close()
}
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify(report, null, 2))

// 仅用本地开发服游客快照。覆盖同帧阴影差分、LOD 滞回、失效降级与往返资源计数。
import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHROME, HERO } from './art-r2-visual.mjs'

const entry = new URL(process.argv[2] ?? 'http://127.0.0.1:5644/')
if (entry.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(entry.hostname) || entry.username || entry.password || entry.pathname !== '/') throw Error('只支持本机开发服根地址')
entry.search = '?debug=1&finish=current'
const out = process.argv[3] ?? 'shots/silk-lifecycle-' + Date.now()
mkdirSync(out, { recursive: true })
const report = { checks: [], shadows: {}, trips: [], errors: [], injected: [] }
const fixture = JSON.parse(readFileSync(new URL('../../src/data/fixtures/api/buildings.json', import.meta.url), 'utf8'))
const check = (name, ok, detail) => report.checks.push({ name, ok: Boolean(ok), detail })
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, pipe: true, protocolTimeout: 180000,
  args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--disable-background-networking', '--no-proxy-server'] })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(90000)
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 })
  await page.setCacheEnabled(false)
  const missing = new Set()
  page.on('pageerror', e => report.errors.push(String(e.stack ?? e)))
  page.on('console', m => {
    if (!['error', 'assert'].includes(m.type())) return
    const url = m.location().url
    if (m.text().includes('404') && report.injected.includes(url)) return
    report.errors.push([url, m.text()])
  })
  await page.setRequestInterception(true)
  page.on('request', async req => {
    try {
      const url = new URL(req.url())
      if (['data:', 'blob:'].includes(url.protocol)) return await req.continue()
      if (url.origin !== entry.origin || url.pathname.startsWith('/api') || !['GET', 'HEAD'].includes(req.method())) return await req.abort('blockedbyclient')
      const level = url.pathname.match(/SM_silk_stalls_(L[01])[.]glb$/)?.[1]
      if (missing.has(level)) {
        report.injected.push(req.url())
        return await req.respond({ status: 404, contentType: 'text/plain', body: 'intentional local test' })
      }
      await req.continue()
    } catch (e) {
      report.errors.push(String(e))
      if (!req.isInterceptResolutionHandled()) await req.abort().catch(() => {})
    }
  })
  async function press(selector) {
    await page.waitForSelector(selector, { visible: true })
    await page.click(selector)
  }
  async function ready(id) {
    await page.waitForFunction(id => {
      const t = window.__tavern, fail = document.querySelector('.loading-card.error')
      if (fail) throw Error(fail.textContent)
      return t?.currentScene() === id && t.stats()?.triangles > 100 && !t.storyActive &&
        (id !== 'town' || window.__market?.market === t.market) && document.querySelector('[data-action=toggle-hall-menu]') &&
        !document.querySelector('.hall-menu,.scene-fade.on,.loading-card')
    }, {}, id)
    await page.evaluate(async () => { for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame) })
  }
  async function go(id) {
    if (await page.evaluate(() => window.__tavern.currentScene()) !== id) {
      await press('[data-action=toggle-hall-menu]')
      await press('.hall-menu [data-scene=' + id + ']')
    }
    await ready(id)
  }
  await page.goto(entry.href, { waitUntil: 'domcontentloaded' })
  await press('[data-action=step-inside]')
  await press('[data-action=skip-first-night]')
  await ready('tavern_hall')
  for (const [id, hero] of Object.entries(HERO)) {
    await go(id)
    // 走廊看不到床脚；床边与池边只用于差分，保留六景基准机位。
    const view = id === 'dorm' ? { pos: [-3.82, 1.38, -4.35], target: [-3.61, 0.12, -6.07] }
      : id === 'hot_spring' ? { pos: [0, 2.35, 9.5], target: [0, 1.35, -2.5] } : hero
    const s = report.shadows[id] = await page.evaluate(({ pos, target }) => {
      const t = window.__tavern, r = t.renderer, gl = r.getContext()
      const batch = t.venue?.root.getObjectByName('venue-contact-shadows')
      if (!batch) return { patches: 0, changed: 0 }
      const pixels = () => {
        r.render(t.scene, t.camera)
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, bytes = new Uint8Array(w * h * 4)
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
        return bytes
      }
      t.setFreeCamera(pos, target)
      const before = batch.visible
      let changed = 0, maxDelta = 0
      try {
        batch.visible = false
        const off = pixels()
        batch.visible = true
        const on = pixels()
        for (let i = 0; i < off.length; i += 4) {
          const d = off[i] + off[i + 1] + off[i + 2] - on[i] - on[i + 1] - on[i + 2]
          if (d >= 6) changed++
          maxDelta = Math.max(maxDelta, d)
        }
      } finally { batch.visible = before }
      return { patches: batch.geometry.index.count / 6, changed, maxDelta, visible: before, depthWrite: batch.material.depthWrite }
    }, view)
    check(id + ': 可见接触阴影', s.patches > 0 && s.visible && !s.depthWrite && s.changed > 10, s)
    if (id === 'hot_spring' || id === 'dorm') {
      const style = await page.addStyleTag({ content: '.topbar,.hud,.footnote,.cue-bar,.hover-tip,.data-banner,.vignette,.touch-layer,.hall-prompt,[data-action=journey-lamp]{display:none!important}' })
      const file = id === 'dorm' ? 'dorm-bed.png' : 'spring-pool.png'
      try { await page.screenshot({ path: join(out, file) }) } finally { await style.evaluate(s => s.remove()) }
    }
    await page.evaluate(() => window.__tavern.resetView())
  }
  await go('tavern_hall')
  for (const faults of [[], [], [], ['L0'], ['L1'], ['L0', 'L1']]) {
    missing.clear()
    for (const name of faults) missing.add(name)
    const n = report.injected.length
    await go('town')
    const trip = await page.evaluate(async () => {
      const { market: m, THREE, engine: t } = window.__market
      const spray = m.root.getObjectByName('falls-spray')
      if (!spray?.isPoints) throw Error('没有找到瀑布水雾')
      const released = window.__sprayReleased = { geometry: 0, material: 0 }
      spray.geometry.addEventListener('dispose', () => released.geometry++)
      spray.material.addEventListener('dispose', () => released.material++)
      const lods = []
      m.root.traverse(node => { if (node.isLOD && node.levels.some(l => l.object.name.startsWith('silk:'))) lods.push(node) })
      const levels = lods.map(l => l.levels.map(x => x.object.name).join(','))
      const sequence = []
      const first = lods.find(l => l.parent.userData.trade === 'fruit')
      if (first) {
        const p = first.getWorldPosition(new THREE.Vector3())
        for (const d of [3, 11, 13, 11, 9]) {
          t.setFreeCamera([p.x + Math.sqrt(d * d - 2.25), p.y + 1.5, p.z], [p.x, p.y + 1.25, p.z])
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
          sequence.push(first.levels.filter(l => l.object.visible).map(l => l.object.name).join(','))
        }
      }
      return { levels, sequence, stalls: m.colliders.filter(c => c.label === 'stall').length, keeper: m.anchorPoints.has('wayfarers'),
        plots: [...m.anchorPoints.keys()].filter(k => k.startsWith('plot:')).length }
    })
    trip.missing = [...faults]
    const expected = ['L0', 'L1'].filter(k => !missing.has(k)).map(k => 'silk:' + k)
    const seq = expected.length === 2 ? ['silk:L0', 'silk:L0', 'silk:L1', 'silk:L1', 'silk:L0'] : expected.length ? Array(5).fill(expected[0]) : []
    check('档位与回退 ' + (faults.join('+') || '正常') + ' #' + (report.trips.length + 1), report.injected.length - n === faults.length &&
      trip.levels.length === (expected.length ? 10 : 0) && trip.levels.every(l => l === expected.join(',')) && trip.stalls === 10 && trip.keeper && trip.plots === 53 &&
      JSON.stringify(seq) === JSON.stringify(trip.sequence), trip.sequence)
    await go('tavern_hall')
    trip.hall = await page.evaluate(async () => {
      const t = window.__tavern, info = t.renderer.info
      t.resetView()
      for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame)
      const released = window.__sprayReleased
      delete window.__sprayReleased
      return { released, ...info.memory, programs: info.programs.length, detached: !window.__market && !t.market && !t.world }
    })
    report.trips.push(trip)
  }
  missing.clear()
  check('卸载后无坊市引用', report.trips.every(t => t.hall.detached))
  const counts = report.trips.map(t => t.hall)
  check('每次离开坊市都恰好释放一次水雾几何和材质', counts.every(h => h.released.geometry === 1 && h.released.material === 1), counts.map(h => h.released))
  check('预热后大堂三项计数稳定', ['textures', 'geometries', 'programs'].every(k => counts.slice(1).every(h => h[k] === counts[1][k])), counts)
  const race = await page.evaluate(async buildings => {
    const t = window.__tavern
    const [old, current] = await Promise.allSettled([t.loadTown(buildings), t.loadScene('tavern_hall')])
    return { old: old.reason?.name, current: current.status, scene: t.currentScene(), staleMarket: !!window.__market }
  }, fixture.data.buildings)
  check('过期的坊市加载未覆盖大堂', race.old === 'AbortError' && race.current === 'fulfilled' && race.scene === 'tavern_hall' && !race.staleMarket, race)
} catch (error) {
  report.errors.push(String(error.stack ?? error))
} finally {
  await browser.close()
  check('无预期外错误', !report.errors.length, report.errors)
  report.ok = report.checks.every(c => c.ok)
  writeFileSync(join(out, 'summary.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ ok: report.ok, checks: report.checks.length, failed: report.checks.filter(c => !c.ok), shadows: report.shadows, hall: report.trips.map(t => t.hall) }))
  if (!report.ok) process.exitCode = 1
}

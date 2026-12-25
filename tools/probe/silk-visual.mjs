/**
 * 已启动本地 Vite 后，从游戏游客入口取证。用同一 --base 分两次运行：
 * node tools/probe/silk-visual.mjs --finish=legacy --out=shots/silk-legacy
 * node tools/probe/silk-visual.mjs --finish=current --out=shots/silk-current
 * 预览加 --only=town --frames=12 --warmup=4；触屏模拟加 --mobile。
 * 默认桌面 1920×1080，模拟 430×932（均 DPR 1），可用 --width / --height 覆盖。
 * 输出 PNG 和 summary.json，失败返回非零。CHROME_PATH 可指定浏览器。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import puppeteer from 'puppeteer-core'
import { CHROME, HERO } from './art-r2-visual.mjs'
import { analysePng } from './art-r2-stats.mjs'

const string = { type: 'string' }
const { values: opts } = parseArgs({
  options: { base: string, out: string, finish: string, frames: string, warmup: string, only: string,
    width: string, height: string, mobile: { type: 'boolean' }, quick: { type: 'boolean' } },
  args: process.argv.slice(2).flatMap(a => /^--mobile=(1|true)$/.test(a) ? ['--mobile'] : /^--mobile=(0|false)$/.test(a) ? [] : [a]),
  strict: false,
})
const finish = opts.finish ?? 'current'
if (!['legacy', 'current'].includes(finish)) throw Error('--finish=legacy|current')
const entry = new URL(opts.base ?? 'http://127.0.0.1:5310')
if (!['http:', 'https:'].includes(entry.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(entry.hostname) ||
    entry.username || entry.password || entry.pathname !== '/' || entry.search || entry.hash) {
  throw Error('--base 必须是本机 Vite 根地址，例如 http://127.0.0.1:5310')
}
entry.searchParams.set('debug', '1')
entry.searchParams.set('finish', finish)
const mobile = Boolean(opts.mobile)
function count(key, fallback, min = 1) {
  const n = Number(opts[key] ?? fallback)
  if (!Number.isSafeInteger(n) || n < min || n > 10000) throw Error('Invalid --' + key)
  return n
}
const frames = count('frames', opts.quick ? 12 : 300)
const warmup = count('warmup', opts.quick ? 4 : 30, 0)
const viewport = { width: count('width', mobile ? 430 : 1920), height: count('height', mobile ? 932 : 1080),
  deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile }
const scenes = ['town', ...Object.keys(HERO)]
const plan = opts.only?.split(',').map(s => s.trim()) ?? scenes
if (plan.some(id => !scenes.includes(id)) || new Set(plan).size !== plan.length) throw Error('--only: ' + scenes.join(','))
const out = opts.out ?? 'shots/silk-' + finish + (mobile ? '-mobile' : '')
const fixture = JSON.parse(readFileSync(new URL('../../src/data/fixtures/api/buildings.json', import.meta.url), 'utf8'))
const plotKeys = fixture.data.buildings.filter(b => b.template?.category !== 'dormitory' && !String(b.template?.code ?? '').startsWith('dormitory_')).map(b => 'plot:' + b.id)
if (new Set(plotKeys).size !== 53 || plotKeys.length !== 53) throw Error('Expected 53 non-dorm plot anchors in buildings fixture')

// market.ts stallSpots[0] → seed 700，西街正面朝 +X。两种材质共用取景坐标。
const skyline = { pos: [0.7, 3.1, 16.4], target: [0, 14, -63] }
const townViews = [
  { name: 'town-01-fruit-front', pos: [-8.7, 1.55, 36.6], target: [-12.13, 1.38, 36.6] },
  { name: 'town-02-fruit-oblique', pos: [-8.5, 1.8, 39.4], target: [-11.3, 1.25, 36.4] },
  { name: 'town-03-street', pos: [8.1, 1.72, 32], target: [6.2, 3.2, -34] },
  { name: 'town-04-bridge-lamps', pos: [-7.2, 2.2, 24], target: [-4.7, 2.4, 18.4], preset: 'bluehour' },
  { name: 'town-05-dusk', ...skyline, preset: 'dusk' },
  { name: 'town-06-night', ...skyline, preset: 'night' },
]

const report = {
  meta: { entry: entry.href, finish, mobile, viewport, frames, warmup, plan, preview: frames < 300, startedAt: new Date().toISOString() },
  offline: { allowedRequests: 0, blocked: [], failed: [] }, consoleErrors: [], warnings: [],
  checks: [], screenshots: {}, scenes: {},
}
function check(name, ok, detail) {
  report.checks.push({ name, ok: Boolean(ok), detail })
  if (!ok) console.error('FAIL', name, detail)
}

// 游客直接使用 town-store / tavern-store 导入的快照。导航前就拒绝外源和 API，
// 包括本地 Vite 可能转发的 /api；保留 /src/data/fixtures/api/ 静态模块。
async function offlinePage(browser) {
  const page = await browser.newPage()
  page.setDefaultTimeout(120000)
  await page.setViewport(viewport)
  await page.evaluateOnNewDocument(() => performance.setResourceTimingBufferSize(10000))
  page.on('pageerror', err => report.consoleErrors.push(String(err.stack ?? err)))
  page.on('console', msg => {
    if (['error', 'assert'].includes(msg.type())) report.consoleErrors.push(msg.text())
    if (msg.type() === 'warn') report.warnings.push(msg.text())
  })
  // 我们主动拦截产生的 net::ERR_BLOCKED_BY_CLIENT 与 favicon 是预期离线行为，不算失败；
  // 可选资源清单 404 也是 loader 的既定路径。
  page.on('requestfailed', req => {
    const reason = req.failure()?.errorText
    if (reason === 'net::ERR_BLOCKED_BY_CLIENT' || req.url().endsWith('/favicon.ico')) return
    report.offline.failed.push([req.url().slice(0, 300), reason])
  })
  page.on('response', res => {
    if (res.status() < 400 || res.url().endsWith('/favicon.ico')) return
    if (res.status() === 404 && /\/manifest[^/]*[.]json$/.test(res.url())) return
    report.offline.failed.push([res.url().slice(0, 300), res.status()])
  })
  await page.setRequestInterception(true)
  page.on('request', async req => {
    try {
      const url = new URL(req.url())
      const local = url.origin === entry.origin && url.protocol === entry.protocol && !url.pathname.startsWith('/api')
      if (['data:', 'blob:'].includes(url.protocol) || (local && ['GET', 'HEAD'].includes(req.method()))) {
        report.offline.allowedRequests++
        await req.continue()
      } else {
        report.offline.blocked.push([req.method(), url.origin + url.pathname])
        await req.abort('blockedbyclient')
      }
    } catch (err) {
      report.consoleErrors.push(String(err))
      if (!req.isInterceptResolutionHandled()) await req.abort().catch(() => {})
    }
  })
  return page
}

// 所有按钮按 data-* 定位，不依赖中文或英文文案。
async function press(page, selector) {
  await page.waitForSelector(selector, { visible: true })
  if (mobile) await page.tap(selector)
  else await page.click(selector)
}
async function ready(page, id) {
  await page.waitForFunction(scene => {
    const t = window.__tavern
    const error = document.querySelector('.loading-card.error')
    if (error) throw Error(error.textContent)
    const fade = document.querySelector('.scene-fade')
    return t?.currentScene() === scene && t.stats()?.triangles > 100 && !t.storyActive &&
      (scene !== 'town' || window.__market?.market === t.market) &&
      document.querySelector('[data-action=toggle-hall-menu]') && !document.querySelector('.loading-card,.hall-menu,.scene-fade.on') &&
      (!fade || Number(getComputedStyle(fade).opacity) === 0)
  }, {}, id)
  return page.evaluate(() => performance.now())
}

// 每景仅记该次加载新增的资源，不把并行请求的时长求和当作等待时间。
function resources(since) {
  const totals = { count: 0, transferBytes: 0, encodedBytes: 0, decodedBytes: 0, groups: {} }
  for (const e of performance.getEntriesByType('resource')) {
    if (e.startTime < since) continue
    const path = new URL(e.name).pathname.toLowerCase()
    const kind = path.endsWith('.glb') ? 'glb' : /[.](png|jpe?g|webp|ktx2|avif)$/.test(path) ? 'textures' : e.initiatorType
    const group = totals.groups[kind] ??= { count: 0, transferBytes: 0, encodedBytes: 0, decodedBytes: 0 }
    for (const dst of [totals, group]) {
      dst.count++
      dst.transferBytes += e.transferSize
      dst.encodedBytes += e.encodedBodySize
      dst.decodedBytes += e.decodedBodySize
    }
  }
  return totals
}

async function capture(page, scene, view) {
  const { name, pos, target, preset = 'afternoon' } = view
  const camera = await page.evaluate(async (pos, target, preset) => {
    const t = window.__tavern
    if (t.world) t.world.setPreset(preset, true)
    t.setFreeCamera(pos, target)
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
    const aim = t.camera.position.clone().fromArray(target).project(t.camera)
    return { ...t.cameraNow(), target, fov: t.camera.fov, preset: t.atmosphereNow(), scene: t.currentScene(),
      centered: Math.hypot(aim.x, aim.y) < 0.001 && Math.abs(aim.z) < 1 }
  }, pos, target, preset)
  const path = join(out, name + '.png')
  await page.screenshot({ path })
  const pixels = analysePng(path)
  report.screenshots[name] = { path, camera, pixels }
  check(name + ' 机位', camera.scene === scene && camera.centered && camera.preset === preset &&
    pos.every((v, i) => Math.abs(v - camera.pos[i]) < 0.01), camera)
  check(name + ' 非空', pixels.width === viewport.width && pixels.height === viewport.height &&
    pixels.lumaStd >= 5 && pixels.edgeDensity > 0.05 && pixels.darkPct < 99 && pixels.blownPct < 90, pixels)
}

// 和 market-paths 一样，在实际建筑锚点处从眼高向门面投射，验证最近命中对象。
function inspectMarket(expected) {
  const { THREE, market: m } = window.__market
  const keys = [...m.anchorPoints.keys()].filter(k => k.startsWith('plot:'))
  const targets = m.root.children.filter(o => o.userData.anchorKey)
  const plots = targets.filter(o => o.userData.anchorKey.startsWith('plot:'))
  const missed = []
  for (const key of expected) {
    const p = m.anchorPoints.get(key)
    const node = plots.find(o => o.name === key && o.userData.anchorKey === key)
    if (!p || !node) { missed.push([key, 'missing']); continue }
    const target = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3())
    target.y = Math.min(p.y + 1.7, target.y)
    const eye = new THREE.Vector3(p.x, m.groundAt(p.x, p.z) + 1.62, p.z)
    const ray = new THREE.Raycaster(eye, target.sub(eye).normalize(), 0, 6)
    let hit = ray.intersectObjects(targets, true)[0]?.object
    while (hit && !hit.userData.anchorKey) hit = hit.parent
    if (hit !== node) missed.push([key, hit?.name ?? null])
  }
  const stalls = m.colliders.filter(c => c.label === 'stall').map(c => ({
    x: (c.minX + c.maxX) / 2, z: (c.minZ + c.maxZ) / 2,
    keepers: m.crowd.figures.filter(({ spec: p }) => !p.path && p.x > c.minX && p.x < c.maxX &&
      p.z > c.minZ && p.z < c.maxZ).map(({ spec: p }) => ({ x: p.x, z: p.z, act: p.act })),
  }))
  const fruit = stalls.find(s => Math.hypot(s.x + 11.12, s.z - 36.6) < 0.01)
  return { plotAnchors: keys.length, plotNodes: plots.length, missed, wayfarers: m.anchorPoints.has('wayfarers'),
    stalls, fruitStall: fruit ? { seed: 700, ...fruit } : null }
}

// 必须从三维拾取得到对话；不能用菜单捷径掩盖点选失败。
async function interact(page) {
  const point = await page.evaluate(async () => {
    const t = window.__tavern
    t.walkToAnchor('wayfarers')
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const center = t.screenOfAnchor('wayfarers')
    if (!center) return null
    for (const dx of [0, 12, -12, 30, -30, 50, -50]) for (const dy of [0, 20, -20, 44, -44, 80, -80]) {
      const x = center.x + dx, y = center.y + dy
      if (x < 0 || x >= innerWidth || y < 0 || y >= innerHeight) continue
      const hit = t.pickAt(x, y)
      if (hit?.result?.anchorKey === 'wayfarers') return { x, y, hit }
    }
    return null
  })
  const dialog = '[data-wayfarer-dialogue][open]'
  if (!point || await page.$(dialog)) return { point, opened: false }
  if (mobile) await page.touchscreen.tap(point.x, point.y)
  else await page.mouse.click(point.x, point.y)
  const opened = await page.waitForSelector(dialog, { visible: true, timeout: 8000 }).catch(() => null)
  if (!opened) return { point, opened: false }
  const title = await page.$eval(dialog + ' h2', e => e.textContent.trim())
  await press(page, '[data-action=keeper-close]')
  await page.waitForSelector(dialog, { hidden: true, timeout: 8000 })
  return { point, opened: true, title, closed: true }
}

// App.vue 的调试 HUD 已经占用引擎的单槽帧采样器。仅观察自然 rAF，
// 不调用引擎计时器、更新时钟、手动渲染或改动 renderer.info 的重置策略。
async function sample(frames, warmup) {
  const t = window.__tavern, r = t.renderer, info = r.info
  const next = () => new Promise(requestAnimationFrame)
  for (let i = 0; i < warmup; i++) await next()
  const deltas = []
  let previous = await next()
  for (let i = 0; i < frames; i++) {
    const now = await next()
    deltas.push(now - previous)
    previous = now
  }

  // 另采自然绘制帧。r171 的两种 BufferRenderer 都调用 info.update；读取每次
  // 调用的实际增量，包括实例数、阴影、后处理和会自行还原 info 的反射 pass。
  const draws = [], update = info.update
  let calls = 0, triangles = 0
  try {
    info.update = function (count, mode, instances) {
      const before = info.render.triangles
      update.call(this, count, mode, instances)
      calls++
      triangles += info.render.triangles - before
    }
    for (let i = 0; i < Math.min(12, frames); i++) {
      await next()
      draws.push({ calls, triangles: Math.round(triangles) })
      calls = triangles = 0
    }
  } finally { info.update = update }
  const round = n => +n.toFixed(2)
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length
  const sorted = [...deltas].sort((a, b) => a - b)
  const percentile = p => sorted[Math.ceil(p * frames) - 1]
  const slowest = sorted.slice(-Math.ceil(frames / 100))
  return {
    fps: { frames, avg: round(1000 / mean(deltas)), low1: round(1000 / mean(slowest)),
      frameMs: { avg: round(mean(deltas)), p50: round(percentile(0.5)), p95: round(percentile(0.95)),
        p99: round(percentile(0.99)), worst: round(sorted.at(-1)) }, samplesMs: deltas.map(round) },
    crossPass: { calls: round(mean(draws.map(d => d.calls))), triangles: round(mean(draws.map(d => d.triangles))), samples: draws },
    memory: { ...info.memory, programs: info.programs?.length, jsHeapBytes: performance.memory?.usedJSHeapSize },
    pixelRatio: r.getPixelRatio(), shadows: r.shadowMap.enabled, drawingBuffer: [r.domElement.width, r.domElement.height],
    scene: t.currentScene(), camera: t.cameraNow(), stats: t.stats(), seats: t.layout.seats.length, actors: t.actors.size,
  }
}

async function runScene(page, id) {
  const result = report.scenes[id] = {}
  const views = id === 'town' ? townViews : [{ name: id + '-hero', ...HERO[id] }]
  let since = null
  if (await page.evaluate(() => window.__tavern.currentScene()) !== id) {
    await press(page, '[data-action=toggle-hall-menu]')
    const button = '.hall-menu [data-scene=' + id + ']'
    await page.waitForSelector(button, { visible: true })
    since = await page.evaluate(() => performance.now())
    await press(page, button)
  }
  const end = await ready(page, id)
  result.loadSource = since === null ? 'navigation-to-guest-ready' : 'menu-to-scene-ready'
  result.loadMs = since === null ? report.meta.guestReadyMs : Math.round(end - since)
  result.resources = await page.evaluate(resources, since ?? 0)
  const atmosphere = await page.evaluate(() => {
    const t = window.__tavern
    const saved = { preset: t.atmosphereNow(), auto: t.atmosphereAuto() }
    t.setAtmosphereAuto(false)
    t.resetView()
    return saved
  })
  if (id === 'town') {
    const m = result.market = await page.evaluate(inspectMarket, plotKeys)
    check('53 非宿舍槽位锚点与对应门面命中', m.plotAnchors === 53 && m.plotNodes === 53 && !m.missed.length,
      { plotAnchors: m.plotAnchors, plotNodes: m.plotNodes, missed: m.missed })
    check('十摊各有一位摊主', m.stalls.length === 10 && m.stalls.every(s => s.keepers.length === 1),
      m.stalls.map(s => s.keepers.length))
    check('西街 seed 700 果摊', m.fruitStall?.keepers.length === 1, m.fruitStall)
  }
  // 仅取景时隐藏界面，点击验收和性能采样都保留原游戏 HUD 和移动输入层。
  const hud = await page.addStyleTag({ content: '.topbar,.hud,.footnote,.cue-bar,.hover-tip,.data-banner,.vignette,' +
    '.touch-layer,.hall-prompt,[data-action=journey-lamp]{display:none!important}' })
  try {
    for (const view of views) await capture(page, id, view)
  } finally { await hud.evaluate(style => style.remove()) }
  await page.evaluate(() => {
    const t = window.__tavern
    t.world?.setPreset('afternoon', true)
    t.resetView()
  })
  const perf = result.perf = await page.evaluate(sample, frames, warmup)
  const { fps, crossPass } = perf
  check(id + ' 自然帧', perf.scene === id && fps.samplesMs.length === frames && fps.avg > 0 && fps.low1 > 0, fps.frameMs)
  check(id + ' 跨 pass 绘制', crossPass.samples.every(d => d.calls > 1 && d.triangles > 100), crossPass.samples)
  console.log(id, { loadMs: result.loadMs, avgFps: fps.avg, low1Fps: fps.low1, p95Ms: fps.frameMs.p95,
    calls: crossPass.calls, triangles: crossPass.triangles })
  if (id === 'town') {
    const keeper = result.keeper = await interact(page)
    check('掌册人命中、点开和关闭对话', result.market.wayfarers && keeper.title && keeper.closed, keeper)
  }
  await page.evaluate(({ preset, auto }) => {
    const t = window.__tavern
    t.world?.setPreset(preset, true)
    t.setAtmosphereAuto(auto)
    t.resetView()
  }, atmosphere)
}

mkdirSync(out, { recursive: true })
let browser
const startedAt = Date.now()
try {
  browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, pipe: true, protocolTimeout: 300000,
    args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--disable-background-networking',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE [::1]'],
  })
  report.meta.browser = await browser.version()
  const page = await offlinePage(browser)
  await page.goto(entry.href, { waitUntil: 'domcontentloaded' })
  await press(page, '[data-action=step-inside]')
  await press(page, '[data-action=skip-first-night]')
  report.meta.guestReadyMs = Math.round(await ready(page, 'tavern_hall'))
  report.meta.document = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0]
    return { lang: document.documentElement.lang, url: location.href, domContentLoadedMs: n.domContentLoadedEventEnd,
      loadEventMs: n.loadEventEnd, fcpMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime }
  })
  check('游戏入口', report.meta.document.url === entry.href, report.meta.document)
  for (const id of plan) await runScene(page, id)
  report.resources = await page.evaluate(resources, 0)
  check('资源计时', report.resources.count > 0)
} catch (err) {
  report.error = String(err.stack ?? err)
  console.error(report.error)
} finally {
  if (browser) await browser.close().catch(err => report.consoleErrors.push(String(err)))
  const externalBlocked = report.offline.blocked.filter(b => !String(b[1]).startsWith(entry.origin))
  check('仅同源静态资源（外源零请求；本地 /api 拦截不触达）', !externalBlocked.length && !report.offline.failed.length,
    { externalBlocked, blocked: report.offline.blocked, failed: report.offline.failed })
  check('控制台无错误', !report.consoleErrors.length, report.consoleErrors)
  report.ok = !report.error && report.checks.every(c => c.ok)
  report.meta.durationMs = Date.now() - startedAt
  const path = join(out, 'summary.json')
  writeFileSync(path, JSON.stringify(report, null, 2))
  console.log(report.ok ? 'PASS' : 'FAIL', path)
  if (!report.ok) process.exitCode = 1
}

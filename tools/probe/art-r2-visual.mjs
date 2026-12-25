/**
 * 五景美术精修取证：真实页面 → 游客进入 → 逐景默认出生点 + 固定代表机位 + 氛围切换，
 * 同时记录渲染统计、FPS、锚点/座位/床位信息。由 tools/probe/art-r2-run.mjs 复用同一 CDP 会话。
 *
 * 用法：node tools/probe/art-r2-visual.mjs --tag=before --out=shots/art-r2-before
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { analysePng } from './art-r2-stats.mjs'

export const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
export const URL = 'http://127.0.0.1:5310/?debug=1'
export const SCENE_NAMES = { tavern_hall: 'Hall', tea_house: 'Tea House', hot_spring: 'Spring', dorm: 'Dormitory', skill_school: 'Artisans', town: 'Market' }
export const HERO = {
  tavern_hall: { pos: [-10.4, 1.9, 8.3], target: [0.5, 2.15, -3.5] },
  tea_house: { pos: [-9.6, 1.95, 8.2], target: [0.8, 1.35, -1.2] },
  hot_spring: { pos: [-10.3, 2.15, 8.5], target: [0.4, 0.95, 0.4] },
  dorm: { pos: [0.35, 1.74, 7.9], target: [-0.25, 1.45, -5.2] },
  skill_school: { pos: [-10.2, 2.05, 9.1], target: [0.6, 1.25, -0.6] },
}

export function parseArgs(argv = process.argv.slice(2)) {
  const opts = {}
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const eq = a.indexOf('=')
    opts[a.slice(2, eq > 0 ? eq : a.length)] = eq > 0 ? a.slice(eq + 1) : 'true'
  }
  return opts
}

export async function launchBrowser(port = 9610, width = 1600, height = 900, device = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'art-r2-'))
  const chrome = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=' + port, '--window-size=' + width + ',' + height,
    '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--use-angle=d3d11',
    '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' })
  let version = null
  for (let i = 0; i < 150; i += 1) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/version')
      if (res.ok) { version = await res.json(); break }
    } catch { /* wait */ }
    await sleep(120)
  }
  if (!version) { chrome.kill(); throw new Error('Chrome debugging port not ready: ' + port) }
  const created = await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent('about:blank'), { method: 'PUT' })
  const target = await created.json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject) })
  let seq = 0
  const pending = new Map()
  const events = []
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id)
      if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result)
    } else if (m.method) events.push(m)
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    seq += 1; const id = seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }))
  })
  const close = () => { try { ws.close() } catch {} chrome.kill() }
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable'); await send('Network.enable')
  // 仅使用离线测试快照：拦掉 /api，不触达后端或契约模拟器。
  await send('Network.setBlockedURLs', { urls: ['http://127.0.0.1:5310/api/*'] })
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: Boolean(device.mobile) })
  if (device.mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  return { send, events, close, width, height }
}

export async function evaluate(client, expression) {
  const r = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 180000 })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails))
  return r.result?.value
}

export async function shot(client, path) {
  const d = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  writeFileSync(path, Buffer.from(d.data, 'base64'))
  return path
}

export async function waitReady(client, scene, timeout = 120000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const state = await evaluate(client, "(() => { const t = window.__tavern; if (!t) return null; const s = t.stats(); const cards = [...document.querySelectorAll('.loading-card')]; return s && t.currentScene() === " + JSON.stringify(scene) + " ? { scene: t.currentScene(), stats: s, loadingCard: cards.length } : null })()")
    if (state && state.loadingCard === 0 && state.stats && state.stats.triangles > 100) return state
    await sleep(400)
  }
  throw new Error('scene not ready: ' + scene)
}

export async function clickButton(client, text, exact = false) {
  const match = exact
    ? 'norm(b.textContent) === norm(' + JSON.stringify(text) + ')'
    : 'norm(b.textContent).includes(norm(' + JSON.stringify(text) + '))'
  return evaluate(client, "(() => { const norm = (s) => (s || '').trim().toLowerCase(); const els = [...document.querySelectorAll('button')]; const el = els.find((b) => " + match + "); if (!el) return { ok: false, buttons: els.map(b => (b.textContent || '').trim()).filter(Boolean).slice(0, 80) }; el.click(); return { ok: true, text: (el.textContent || '').trim() } })()")
}

export async function enterGuest(client) {
  await client.send('Page.navigate', { url: URL })
  let click = { ok: false }
  for (let i = 0; i < 80; i += 1) {
    await sleep(250)
    click = await clickButton(client, 'Step inside')
    if (!click.ok) click = await clickButton(client, 'guest')
    if (click.ok) break
  }
  if (!click.ok) throw new Error('entry button missing: ' + JSON.stringify(click))
  const start = Date.now()
  let skipped = false
  while (Date.now() - start < 45000) {
    const state = await evaluate(client, "(() => { const skip = document.querySelector('[data-action=skip-first-night]'); if (skip) { skip.click(); return 'skip' } return (window.__tavern && window.__tavern.stats() && !document.querySelector('.loading-card')) ? 'ready' : 'wait' })()")
    if (state === 'skip') { skipped = true; await sleep(300); continue }
    if (state === 'ready') return
    await sleep(250)
  }
  throw new Error('entry did not finish (skipped=' + skipped + ')')
}

export async function setHudVisible(client, visible) {
  await evaluate(client, "(() => { let s = document.getElementById('art-r2-hud-hide'); if (!s) { s = document.createElement('style'); s.id = 'art-r2-hud-hide'; s.textContent = '.topbar,.hud,.footnote,.cue-bar,.hover-tip,.data-banner,.vignette,.touch-layer{display:none !important}'; document.head.appendChild(s) } s.disabled = " + (visible ? 'true' : 'false') + "; return true })()")
}

export async function switchTo(client, id) {
  const current = await evaluate(client, 'window.__tavern.currentScene()')
  if (current !== id) {
    await evaluate(client, "(() => { if (!document.querySelector('.hall-menu')) { const b = document.querySelector('[data-action=toggle-hall-menu]'); if (b) b.click() } return !!document.querySelector('.hall-menu') })()")
    await sleep(160)
    const r = await clickButton(client, SCENE_NAMES[id], true)
    if (!r.ok) throw new Error('scene button missing: ' + id + ' ' + JSON.stringify(r))
  }
  const ready = await waitReady(client, id)
  await evaluate(client, "(() => { if (document.querySelector('.hall-menu')) { const b = document.querySelector('[data-action=toggle-hall-menu]'); if (b) b.click() } return !document.querySelector('.hall-menu') })()")
  return ready
}

export async function collectState(client) {
  return evaluate(client, "(() => { const t = window.__tavern; const h = t.hall; const layout = t.layout; const cats = []; const anchors = []; t.scene.traverse(o => { if (o.userData && o.userData.catKey) cats.push(o.userData.catKey) }); h.root.children.forEach(c => { if (c.userData && c.userData.anchorKey) anchors.push(c.userData.anchorKey) }); return { scene: t.currentScene(), stats: t.stats(), camera: t.cameraNow(), player: t.playerNow(), atmosphere: t.atmosphereNow(), actors: t.actorsNow(), seats: layout.seats.length, seatKeys: layout.seats.map(s => s.seatKey), tables: layout.tables.map(t => t.key), anchorsDeclared: Object.keys(layout.anchors), anchorKeysInRoot: [...new Set(anchors)].sort(), cats, render: { calls: t.renderer.info.render.calls, triangles: t.renderer.info.render.triangles, geometries: t.renderer.info.memory.geometries, textures: t.renderer.info.memory.textures } } })()")
}

export async function captureOne(client, id, outDir, tag, opts = {}) {
  mkdirSync(outDir, { recursive: true })
  await switchTo(client, id)
  await setHudVisible(client, true)
  await evaluate(client, 'window.__tavern.resetView()')
  await sleep(900)
  const spawnState = await collectState(client)
  const spawnPath = join(outDir, id + '-spawn.png')
  await shot(client, spawnPath)

  await setHudVisible(client, false)
  const hero = opts.hero ?? HERO[id]
  await evaluate(client, 'window.__tavern.setFreeCamera(' + JSON.stringify(hero.pos) + ',' + JSON.stringify(hero.target) + ')')
  await sleep(900)
  const heroPath = join(outDir, id + '-hero.png')
  await shot(client, heroPath)

  // 氛围切换：夜间（真实按钮；若实现隐藏按钮则直接验证引擎 API 也应与 UI 同源）
  const nightResult = await evaluate(client, "(() => { const t = window.__tavern; t.setAtmosphere('night'); return { apiNow: t.atmosphereNow() } })()")
  await sleep(700)
  const nightPath = join(outDir, id + '-night.png')
  await shot(client, nightPath)
  const nightAtmo = await evaluate(client, 'window.__tavern.atmosphereNow()')
  await evaluate(client, "window.__tavern.setAtmosphere('afternoon')")
  await sleep(350)

  const fps = await evaluate(client, 'window.__tavern.measureFps(' + (opts.fpsFrames ?? 180) + ')')
  const state = await collectState(client)
  const metrics = {
    spawn: analysePng(spawnPath), hero: analysePng(heroPath), night: analysePng(nightPath),
    fps, nightResult, nightAtmo, render: state.render,
  }
  writeFileSync(join(outDir, id + '-metrics.json'), JSON.stringify({ tag, id, state: spawnState, metrics }, null, 2))
  return { id, spawn: spawnPath, hero: heroPath, night: nightPath, state: spawnState, metrics }
}

export function consoleErrors(client) {
  const errors = []
  for (const ev of client.events) {
    if (ev.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (ev.params.exceptionDetails?.exception?.description ?? JSON.stringify(ev.params)).slice(0, 400))
    if (ev.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(ev.params.type)) errors.push('console.error: ' + (ev.params.args ?? []).map((a) => a.value ?? a.description).join(' ').slice(0, 400))
    if (ev.method === 'Log.entryAdded' && ev.params.entry?.level === 'error') errors.push('log: ' + ev.params.entry.text.slice(0, 400))
  }
  return [...new Set(errors)]
}

if (process.argv[1] && import.meta.url === 'file:///' + process.argv[1].replace(/\\/g, '/')) {
  const opts = parseArgs()
  const tag = opts.tag ?? 'after'
  const outDir = opts.out ?? ('shots/art-r2-' + tag)
  mkdirSync(outDir, { recursive: true })
  const client = await launchBrowser(Number(opts.port ?? 9610), 1600, 900)
  try {
    await enterGuest(client)
    const summary = {}
    const ids = opts.only ? opts.only.split(',') : ['tavern_hall', 'tea_house', 'hot_spring', 'dorm', 'skill_school']
    for (const id of ids) {
      const result = await captureOne(client, id, outDir, tag)
      summary[id] = { triangles: result.state.stats.triangles, meshes: result.state.stats.meshes, fps: result.metrics.fps, render: result.metrics.render, spawn: result.metrics.spawn, hero: result.metrics.hero, night: result.metrics.night, nightAtmo: result.metrics.nightAtmo, actors: result.state.actors.length, seatKeys: result.state.seats, declaredAnchors: result.state.anchorsDeclared, rootAnchors: result.state.anchorKeysInRoot }
      console.log('[' + tag + '] ' + id + ' tris=' + result.state.stats.triangles + ' meshes=' + result.state.stats.meshes + ' fps=' + result.metrics.fps.avg + ' mean=' + result.metrics.spawn.meanLuma + ' dark=' + result.metrics.spawn.darkPct + '% edge=' + result.metrics.spawn.edgeDensity + ' atmo=' + result.metrics.nightAtmo)
    }
    const errors = consoleErrors(client)
    summary.consoleErrors = errors
    writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2))
    console.log('console errors=' + JSON.stringify(errors))
  } finally { client.close() }
}

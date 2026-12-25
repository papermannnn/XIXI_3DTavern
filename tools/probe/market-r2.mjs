/**
 * 坊市 P2 实机探针：无头 Chrome（D3D11）→ 新入口流程 → 坊市 → 执行页面内 JS / 取景截图 / 记录控制台。
 *
 * 用法：
 *   node tools/probe/market-r2.mjs --jsfile=.tmp/r2-stats.js
 *   node tools/probe/market-r2.mjs --atmo=night --pos=[3.4,2,30] --target=[-2,14,-8] --shot=shots/art-r2-night/vista.png --wait=2600
 *
 * 只用于本工程验收，不进构建产物。
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const argv = process.argv.slice(2)
const opts = {}
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i]
  if (!a.startsWith('--')) continue
  const eq = a.indexOf('=')
  opts[a.slice(2, eq > 0 ? eq : a.length)] = eq > 0 ? a.slice(eq + 1) : 'true'
}
const port = Number(opts.port ?? 9711)
const width = Number(opts.width ?? 1600)
const height = Number(opts.height ?? 900)
const url = opts.url ?? 'http://127.0.0.1:5310/?debug=1'
const profile = mkdtempSync(join(tmpdir(), 'market-r2-'))

const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=' + port, '--window-size=' + width + ',' + height,
  '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--use-angle=d3d11',
  '--enable-unsafe-swiftshader', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore' })

async function waitForBrowser() {
  for (let i = 0; i < 150; i += 1) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/json/version')
      if (r.ok) return r.json()
    } catch { /* 还没起来 */ }
    await sleep(120)
  }
  throw new Error('Chrome 调试端口未就绪')
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let seq = 0
  const pending = new Map()
  const events = []
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', (e) => reject(new Error(String(e))))
  })
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id)
      if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result)
      return
    }
    if (m.method) events.push(m)
  })
  const send = async (method, params = {}) => {
    await ready
    seq += 1
    const id = seq
    const promise = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
    ws.send(JSON.stringify({ id, method, params }))
    return promise
  }
  return { send, events, close: () => ws.close() }
}

const log = []
let client = null
try {
  await waitForBrowser()
  const created = await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent('about:blank'), { method: 'PUT' })
  const target = await created.json()
  client = connect(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Log.enable')
  await client.send('Page.enable')
  await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await client.send('Page.navigate', { url })
  const evalValue = async (expression) => {
    const r = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 180000 })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails))
    return r.result?.value
  }

  // 新入口流程：Step inside → Skip prologue → Hall menu → Market
  let entered = false
  for (let i = 0; i < 160; i += 1) {
    const state = await evalValue("(() => { if (document.querySelector('[data-action=step-inside]')) { document.querySelector('[data-action=step-inside]').click(); return 'step-inside' } if (document.querySelector('[data-action=skip-first-night]')) { document.querySelector('[data-action=skip-first-night]').click(); return 'skip' } if (document.querySelector('[data-action=toggle-hall-menu]')) return 'hall'; return 'wait' })()")
    if (state === 'step-inside' || state === 'skip') { log.push('entry=' + state); await sleep(350); continue }
    if (state === 'hall') { entered = true; break }
    await sleep(200)
  }
  if (!entered) throw new Error('入口流程未到达大堂')
  await sleep(400)
  const menuOpened = await evalValue("(() => { const b = document.querySelector('[data-action=toggle-hall-menu]'); if (!b) return false; b.click(); return true })()")
  if (!menuOpened) throw new Error('Hall menu 按钮缺失')
  await sleep(250)
  const marketClick = await evalValue("(() => { const els = [...document.querySelectorAll('.menu-item')]; const b = els.find((e) => (e.textContent || '').trim() === 'Market'); if (!b) return { ok: false, items: els.map((e) => e.textContent.trim()) }; b.click(); return { ok: true } })()")
  if (!marketClick?.ok) throw new Error('Market 菜单项缺失: ' + JSON.stringify(marketClick))
  await sleep(500)
  await evalValue("(() => { if (document.querySelector('.hall-menu')) { document.querySelector('[data-action=toggle-hall-menu]')?.click() } document.querySelector('.prompt-dismiss')?.click(); return true })()")
  let town = null
  for (let i = 0; i < 180; i += 1) {
    town = await evalValue("(() => { const t = window.__tavern, m = window.__market, loading = document.querySelector('.loading-card'), fade = document.querySelector('.scene-fade'); const op = fade ? Number(getComputedStyle(fade).opacity) : 0; return { ok: Boolean(t && m && t.currentScene() === 'town' && t.stats()?.sceneId === 'town' && !loading && !fade?.classList.contains('on') && op < 0.02), scene: t?.currentScene?.() ?? null, loading: loading?.textContent?.trim() || null, stats: t?.stats?.() ?? null } })()")
    if (town.ok) break
    if (town.loading && /failed/i.test(town.loading)) throw new Error('坊市加载失败: ' + town.loading)
    await sleep(250)
  }
  if (!town?.ok) throw new Error('坊市未就绪: ' + JSON.stringify(town))
  log.push('town=' + JSON.stringify(town.stats))
  await sleep(600)

  if (opts.atmo) {
    await evalValue("window.__tavern.setAtmosphere('" + opts.atmo + "'); window.__tavern.setAtmosphereAuto(false); true")
    // 等过渡完成
    for (let i = 0; i < 120; i += 1) {
      const tr = await evalValue('window.__market.env.transition')
      if (tr >= 1) break
      await sleep(120)
    }
    log.push('atmo=' + opts.atmo)
  }
  if (opts.hidehud === 'true') {
    await evalValue("(() => { let s = document.getElementById('r2-hud-hide'); if (!s) { s = document.createElement('style'); s.id = 'r2-hud-hide'; s.textContent = '.topbar,.footnote,.cue-bar,.hover-tip,.data-banner,.vignette{display:none !important}'; document.head.appendChild(s) } s.disabled = false; return true })()")
  }
  if (opts.pos) {
    await evalValue('window.__tavern.setFreeCamera(' + opts.pos + ', ' + (opts.target ?? opts.pos) + '); if (window.__tavern.renderNow) window.__tavern.renderNow(); true')
  }
  const jsCode = opts.jsfile ? readFileSync(opts.jsfile, 'utf8') : opts.js
  if (jsCode) {
    const r = await evalValue(jsCode)
    console.log('result=' + JSON.stringify(r, null, 2))
  }
  if (opts.wait) await sleep(Number(opts.wait))
  if (opts.shot) {
    mkdirSync(dirname(opts.shot), { recursive: true })
    const data = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
    writeFileSync(opts.shot, Buffer.from(data.data, 'base64'))
    log.push('shot=' + opts.shot)
  }
  if (opts.outjson) {
    mkdirSync(dirname(opts.outjson), { recursive: true })
    writeFileSync(opts.outjson, JSON.stringify({ log, result: opts.jsfile || opts.js ? 'see stdout' : null }, null, 2))
  }

  // 控制台错误汇总
  const errors = []
  const warnings = []
  for (const ev of client.events) {
    if (ev.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (ev.params.exceptionDetails?.exception?.description ?? JSON.stringify(ev.params)).slice(0, 400))
    if (ev.method === 'Runtime.consoleAPICalled') {
      const text = (ev.params.args ?? []).map((a) => a.value ?? a.description ?? a.type).join(' ').slice(0, 300)
      if (['error', 'assert'].includes(ev.params.type)) errors.push('console.' + ev.params.type + ': ' + text)
      else if (['warning', 'warn'].includes(ev.params.type)) warnings.push('console.warn: ' + text)
    }
    if (ev.method === 'Log.entryAdded') {
      const e = ev.params.entry || {}
      if (e.level === 'error') errors.push('log: ' + (e.text || '').slice(0, 300) + ' ' + (e.url || ''))
      else if (e.level === 'warning') warnings.push('log.warn: ' + (e.text || '').slice(0, 300))
    }
  }
  const known = (t) => /\/api\/xianxia(\/|\?|$)/.test(t) && /404/.test(t)
  console.log('console.errors=' + JSON.stringify(errors.filter((e) => !known(e))))
  console.log('console.warnings=' + JSON.stringify(warnings.slice(0, 10)))
  console.log('log=' + JSON.stringify(log))
} finally {
  try { client?.close() } catch { /* ignore */ }
  chrome.kill()
}

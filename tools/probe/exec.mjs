/** 通用页面执行器：--js="表达式" --shot=out.png --wait=800 --atmo=afternoon --pos=[..] --target=[..] */
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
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
const url = 'http://127.0.0.1:5310/?debug=1'
const port = Number(opts.port ?? 9447)
const W = Number(opts.width ?? 1600), H = Number(opts.height ?? 900)
const profile = mkdtempSync(join(tmpdir(), 'exec-profile-'))
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + port, '--window-size=' + W + ',' + H,
  '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--use-angle=d3d11',
  '--enable-unsafe-swiftshader', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' })
async function waitForBrowser() {
  for (let i = 0; i < 150; i += 1) {
    try { const r = await fetch('http://127.0.0.1:' + port + '/json/version'); if (r.ok) return } catch {}
    await sleep(120)
  }
  throw new Error('chrome not ready')
}
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let seq = 0
  const pending = new Map()
  const ready = new Promise((res, rej) => { ws.addEventListener('open', () => res()); ws.addEventListener('error', (e) => rej(new Error(String(e)))) })
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result) }
  })
  const send = async (method, params = {}) => { await ready; seq += 1; const id = seq; const pr = new Promise((res, rej) => pending.set(id, { resolve: res, reject: rej })); ws.send(JSON.stringify({ id, method, params })); return pr }
  return { send, close: () => ws.close() }
}
try {
  await waitForBrowser()
  const created = await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent(url), { method: 'PUT' })
  const t = await created.json()
  const c = connect(t.webSocketDebuggerUrl)
  await c.send('Runtime.enable')
  await c.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
  await c.send('Page.navigate', { url })
  await sleep(2500)
  const click = async (txt) => { await c.send('Runtime.evaluate', { expression: "(() => { const e = [...document.querySelectorAll('button')].find((b) => (b.textContent||'').trim().toLowerCase().includes('" + txt + "')); if (e) e.click(); })()" }); }
  await click('guest'); await sleep(3000); await click('market')
  for (let i = 0; i < 120; i += 1) {
    const p = await c.send('Runtime.evaluate', { expression: "!!(window.__tavern && window.__tavern.currentScene() === 'town')", returnByValue: true })
    if (p.result?.value) break
    await sleep(1000)
  }
  if (opts.atmo) { await c.send('Runtime.evaluate', { expression: "window.__tavern.setAtmosphere('" + opts.atmo + "')" }); await sleep(2500) }
  if (opts.pos) {
    const expr = 'window.__tavern.setFreeCamera(' + opts.pos + ', ' + (opts.target ?? opts.pos) + '); if (window.__tavern.renderNow) window.__tavern.renderNow();'
    await c.send('Runtime.evaluate', { expression: expr })
    await sleep(1200)
  }
  const jsCode = opts.jsfile ? (await import('node:fs')).readFileSync(opts.jsfile, 'utf8') : opts.js
  if (jsCode) {
    const r = await c.send('Runtime.evaluate', { expression: jsCode, returnByValue: true, awaitPromise: true })
    console.log('result=' + JSON.stringify(r.result?.value ?? r.exceptionDetails?.exception?.description ?? null))
  }
  await sleep(Number(opts.wait ?? 900))
  if (opts.shot) {
    mkdirSync(dirname(opts.shot), { recursive: true })
    const data = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
    writeFileSync(opts.shot, Buffer.from(data.data, 'base64'))
    console.log('shot=' + opts.shot)
  }
  c.close()
} finally { chrome.kill() }
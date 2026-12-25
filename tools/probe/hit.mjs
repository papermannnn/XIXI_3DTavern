/** 射线取证：把 hero 机位的画面网格逐点打射线，报告命中物体名与距离。 */
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
const url = opts.url ?? 'http://127.0.0.1:5310/?debug=1'
const port = Number(opts.port ?? 9446)
const width = 1600, height = 900
const pos = JSON.parse(opts.pos ?? '[3.4,2.0,30]')
const target = JSON.parse(opts.target ?? '[-2,7,-8]')
const cols = Number(opts.cols ?? 9), rows = Number(opts.rows ?? 7)

const profile = mkdtempSync(join(tmpdir(), 'hit-profile-'))
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + port, '--window-size=' + width + ',' + height,
  '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--use-angle=d3d11',
  '--enable-unsafe-swiftshader', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' })

async function waitForBrowser() {
  for (let i = 0; i < 120; i += 1) {
    try { const res = await fetch('http://127.0.0.1:' + port + '/json/version'); if (res.ok) return } catch {}
    await sleep(120)
  }
  throw new Error('Chrome 调试端口未就绪')
}
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let seq = 0
  const pending = new Map()
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', (e) => reject(new Error(String(e))))
  })
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id)
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result)
    }
  })
  const send = async (method, params = {}) => {
    await ready; seq += 1; const id = seq
    const promise = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
    ws.send(JSON.stringify({ id, method, params }))
    return promise
  }
  return { send, close: () => ws.close() }
}

try {
  await waitForBrowser()
  const created = await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent(url), { method: 'PUT' })
  const t = await created.json()
  const client = connect(t.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await client.send('Page.navigate', { url })
  await sleep(2500)
  const clickText = async (text) => {
    const res = await client.send('Runtime.evaluate', { expression: "(() => { const els = [...document.querySelectorAll('button')]; const el = els.find((e) => (e.textContent || '').trim().toLowerCase().includes('" + text.toLowerCase() + "')); if (!el) return 'missing'; el.click(); return 'ok'; })()", returnByValue: true })
    return res.result?.value
  }
  console.log('guest=' + (await clickText('guest')))
  await sleep(3000)
  console.log('market=' + (await clickText('market')))
  for (let i = 0; i < 120; i += 1) {
    const p = await client.send('Runtime.evaluate', { expression: "!!(window.__tavern && window.__tavern.currentScene() === 'town')", returnByValue: true })
    if (p.result?.value) break
    await sleep(1000)
  }
  console.log('scene=' + (await client.send('Runtime.evaluate', { expression: "window.__tavern.currentScene()", returnByValue: true })).result?.value)
  const expr = `(() => {
    const d = globalThis.__market; if (!d) return { error: 'no hook', hook: typeof globalThis.__market, tavern: typeof window.__tavern, href: location.href, title: document.title, canvas: !!document.querySelector('canvas'), stats: window.__tavern ? window.__tavern.stats() : null, keys: Object.keys(globalThis).filter((k) => k.slice(0, 2) === '__') }
    const { THREE, scene, camera } = d
    window.__tavern.setFreeCamera(${JSON.stringify(pos)}, ${JSON.stringify(target)})
    window.__tavern.renderNow()
    camera.updateMatrixWorld(true)
    const rc = new THREE.Raycaster(); rc.far = 5000
    const out = []
    const cols = ${cols}, rows = ${rows}
    for (let r = 0; r < rows; r += 1) {
      const row = []
      for (let c = 0; c < cols; c += 1) {
        const nx = (c + 0.5) / cols * 2 - 1
        const ny = 1 - (r + 0.5) / rows * 2
        rc.setFromCamera(new THREE.Vector2(nx, ny), camera)
        const hits = rc.intersectObjects(scene.children, true).filter((h) => h.object.visible && h.object.type !== 'Points')
        const h = hits[0]
        if (!h) { row.push('---'); continue }
        let o = h.object, chain = []
        while (o && chain.length < 4) { chain.push(o.name || o.type); o = o.parent }
        const mat = Array.isArray(h.object.material) ? h.object.material[0] : h.object.material
        row.push((h.object.name || h.object.type) + '@' + Math.round(h.distance) + (mat && mat.name ? '|' + mat.name : ''))
      }
      out.push(row.join('  '))
    }
    return { grid: out, camFar: camera.far, fov: camera.fov }
  })()`
  const res = await client.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: false })
  const val = res.result?.value
  writeFileSync('tools/probe/hit.json', JSON.stringify(val, null, 2))
  if (val && val.grid) { console.log('camFar=' + val.camFar + ' fov=' + val.fov); console.log(val.grid.join('\n')) } else console.log(JSON.stringify(val))
  client.close()
} finally { chrome.kill() }
/**
 * 实机取景：无头 Chrome + CDP，进访客模式 → 切到坊市 → 摆固定机位截图。
 * 用法：node tools/probe/shoot.mjs --out=shots --only=hero,dusk --wait=2600
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { decodePng } from './imgstat.mjs'

const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const argv = process.argv.slice(2)
const opts = {}
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i]
  if (!a.startsWith('--')) continue
  const eq = a.indexOf('=')
  opts[a.slice(2, eq > 0 ? eq : a.length)] = eq > 0 ? a.slice(eq + 1) : 'true'
}
const url = opts.url ?? 'http://127.0.0.1:5310/'
const outDir = opts.out ?? 'shots'
const port = Number(opts.port ?? 9444)
const width = Number(opts.width ?? 1600)
const height = Number(opts.height ?? 900)
const only = opts.only ? opts.only.split(',') : null
mkdirSync(outDir, { recursive: true })

/**
 * 黑瓦片检测：无头 D3D11 偶发整块纯黑矩形（合成器假象，与画面无关）。
 * 返回整帧纯黑占比 black 与最大「纯黑连通块」占比 block（8px 网格，格内 >=97% 像素纯黑记黑格）。
 * 判据：black < 5% 直接通过；否则 block < 12% 且 black < 20% 也通过。
 * 依据（P2 基线实测）：正常镜头 block 最大 8.1%（码头店铺黑漆内景）、black 最大 16.1%；
 * 坏帧 pagoda/alchemy 的 block 为 48%~53%、black 为 51%~57%。
 */
function blackStats(img) {
  const { width: W, height: H, rgb } = img
  const isBlack = (i) => rgb[i] < 3 && rgb[i + 1] < 3 && rgb[i + 2] < 3
  let black = 0
  for (let i = 0; i < W * H; i += 1) if (isBlack(i * 3)) black += 1
  const CELL = 8
  const cw = Math.floor(W / CELL)
  const ch = Math.floor(H / CELL)
  const cells = new Uint8Array(cw * ch)
  for (let cy = 0; cy < ch; cy += 1) {
    for (let cx = 0; cx < cw; cx += 1) {
      let b = 0
      for (let y = 0; y < CELL; y += 1) {
        for (let x = 0; x < CELL; x += 1) {
          if (isBlack(((cy * CELL + y) * W + cx * CELL + x) * 3)) b += 1
        }
      }
      if (b >= CELL * CELL * 0.97) cells[cy * cw + cx] = 1
    }
  }
  const seen = new Uint8Array(cw * ch)
  let best = 0
  for (let s = 0; s < cw * ch; s += 1) {
    if (!cells[s] || seen[s]) continue
    let n = 0
    const stack = [s]
    seen[s] = 1
    while (stack.length) {
      const c = stack.pop()
      n += 1
      const x = c % cw
      const y = (c / cw) | 0
      if (x > 0 && cells[c - 1] && !seen[c - 1]) { seen[c - 1] = 1; stack.push(c - 1) }
      if (x < cw - 1 && cells[c + 1] && !seen[c + 1]) { seen[c + 1] = 1; stack.push(c + 1) }
      if (y > 0 && cells[c - cw] && !seen[c - cw]) { seen[c - cw] = 1; stack.push(c - cw) }
      if (y < ch - 1 && cells[c + cw] && !seen[c + cw]) { seen[c + cw] = 1; stack.push(c + cw) }
    }
    if (n > best) best = n
  }
  return { black: black / (W * H), block: (best * CELL * CELL) / (W * H) }
}
const blackOk = (s) => s.black < 0.05 || (s.block < 0.12 && s.black < 0.2)

const SHOTS = [
  // 站在可行走区域，按玩家眼高检查近景和街道两端。
  { name: 'market-entry', pos: [8.35, 1.67, 34], target: [8.35, 1.35, 18] },
  { name: 'water-street', pos: [8.35, 1.67, 6], target: [9.1, 2.5, -5] },
  { name: 'stall', pos: [-7.5, 1.67, 27.6], target: [-11.1, 1.75, 24.2] },
  { name: 'south-gate', pos: [-8.35, 1.67, 32.5], target: [-5.3, 3.1, 44.4] },
  { name: 'north-rail', pos: [8.35, 1.67, -47.5], target: [1, 5.1, -64] },
  { name: 'north-stairs', pos: [-21.08, 1.67, -45.2], target: [-21.08, 6.1, -59] },
  { name: 'hero', pos: [2.2, 2.0, 31], target: [-0.4, 2.6, 13] },
  { name: 'street', pos: [6.7, 1.72, 27.5], target: [7.0, 3.2, 6] },
  { name: 'quay', pos: [-11.4, 1.75, 20], target: [-13.2, 3.6, -16] },
  { name: 'bridge', pos: [1.2, 3.4, 24], target: [0, 2.4, 6] },
  { name: 'pagoda', pos: [8, 2.2, -6], target: [-21, 14, -78] },
  { name: 'overview', pos: [24, 16, 44], target: [-2, 7, -14] },
  { name: 'sky', pos: [3.4, 2, 30], target: [4, 34, -10] },
  { name: 'vista', pos: [3.4, 2, 30], target: [-2, 14, -8] },
  { name: 'falls', pos: [7.5, 2.6, -41], target: [-0.5, 11, -64] },
  { name: 'gate', pos: [-12.5, 3.4, -49], target: [-21, 11.5, -71] },
  { name: 'lanterns', pos: [0.6, 2.7, 34.5], target: [-0.4, 5.2, 26] },
  // P2 氛围特写：烟囱烟 / 茶烟 / 丹炉蒸汽
  { name: 'forge', pos: [6.5, 2.2, 35.5], target: [-15, 6.5, 31.5] },
  { name: 'alchemy', pos: [-7.5, 2.2, -12.5], target: [16, 6.0, -17] },
  { name: 'furnace', pos: [3.0, 2.2, -21.0], target: [12.3, 1.8, -16.4] },
  { name: 'tea', pos: [2.5, 2.3, 20.5], target: [15.5, 5.2, 28.5] },
  { name: 'dining', pos: [-3.5, 2.3, 1.5], target: [-15.8, 5.0, 9.6] },
]

const profile = mkdtempSync(join(tmpdir(), 'shoot-profile-'))
const chrome = spawn(CHROME, [
  '--headless=new',
  '--remote-debugging-port=' + port,
  '--window-size=' + width + ',' + height,
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--use-angle=d3d11',
  '--enable-unsafe-swiftshader',
  '--user-data-dir=' + profile,
  'about:blank',
], { stdio: 'ignore' })

async function waitForBrowser() {
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/version')
      if (res.ok) return await res.json()
    } catch {
      // 还没起来
    }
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
    ws.addEventListener('error', (e) => reject(new Error('WebSocket 错误: ' + String(e))))
  })
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
      return
    }
    if (msg.method) events.push(msg)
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
try {
  await waitForBrowser()
  const created = await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent(url), { method: 'PUT' })
  const target = await created.json()
  const client = connect(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Log.enable')
  await client.send('Page.enable')
  await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await client.send('Page.navigate', { url })
  await sleep(2500)

  // 入口流程（新）：Step inside → Skip prologue → Hall menu → Market
  const clickSel = async (sel) => {
    const res = await client.send('Runtime.evaluate', {
      expression: "(() => { const el = document.querySelector(" + JSON.stringify(sel) + "); if (!el) return 'missing'; el.click(); return 'clicked:' + (el.textContent || '').trim(); })()",
      returnByValue: true,
    })
    return res.result?.value ?? 'unknown'
  }
  let hallReached = false
  for (let i = 0; i < 160; i += 1) {
    const probe = await client.send('Runtime.evaluate', {
      expression: "(() => { if (document.querySelector('[data-action=step-inside]')) return 'step-inside'; if (document.querySelector('[data-action=skip-first-night]')) return 'skip'; if (document.querySelector('[data-action=toggle-hall-menu]')) return 'hall'; return 'wait'; })()",
      returnByValue: true,
    })
    const step = probe.result?.value
    if (step === 'step-inside') { log.push('step=' + (await clickSel('[data-action=step-inside]'))); await sleep(450) }
    else if (step === 'skip') { log.push('step=' + (await clickSel('[data-action=skip-first-night]'))); await sleep(450) }
    else if (step === 'hall') { hallReached = true; break }
    else await sleep(250)
  }
  if (!hallReached) log.push('WARN: 未到达大堂')
  await sleep(400)
  log.push('menu=' + (await clickSel('[data-action=toggle-hall-menu]')))
  await sleep(300)
  const marketRes = await client.send('Runtime.evaluate', {
    expression: "(() => { const els = [...document.querySelectorAll('.menu-item')]; const el = els.find((e) => (e.textContent || '').trim() === 'Market'); if (!el) return 'missing'; el.click(); return 'clicked:' + el.textContent.trim(); })()",
    returnByValue: true,
  })
  log.push('market=' + (marketRes.result?.value ?? 'unknown'))
  // 切到坊市后菜单不会自动收起，截图前点掉，避免面板挡住右半屏
  await sleep(500)
  const menuStillOpen = await client.send('Runtime.evaluate', { expression: "!!document.querySelector('.hall-menu')", returnByValue: true })
  if (menuStillOpen.result?.value) log.push('menu-close=' + (await clickSel('[data-action=toggle-hall-menu]')))
  const noticeDismiss = await client.send('Runtime.evaluate', { expression: "(() => { const b = document.querySelector('.prompt-dismiss'); if (!b) return 'none'; b.click(); return 'dismissed'; })()", returnByValue: true })
  log.push('notice=' + (noticeDismiss.result?.value ?? 'unknown'))

  let ready = false
  for (let i = 0; i < 120; i += 1) {
    const probe = await client.send('Runtime.evaluate', {
      expression: "(() => { const t = window.__tavern; if (!t) return null; const s = t.stats(); const loading = document.querySelector('.loading-card'); const fade = document.querySelector('.scene-fade'); const op = fade ? Number(getComputedStyle(fade).opacity) : 0; return s && t.currentScene() === 'town' && s.triangles > 5000 && !loading && !fade?.classList.contains('on') && op < 0.02 ? { triangles: s.triangles, meshes: s.meshes, scene: t.currentScene() } : null })()",
      returnByValue: true,
    })
    if (probe.result?.value) {
      log.push('ready=' + JSON.stringify(probe.result.value))
      ready = true
      break
    }
    await sleep(1000)
  }
  if (!ready) log.push('WARN: 场景未在 120s 内建好')
  if (opts.atmosphere) {
    await client.send('Runtime.evaluate', { expression: "window.__tavern.setAtmosphere('" + opts.atmosphere + "');", returnByValue: true })
    await sleep(4000)
    log.push('atmosphere=' + opts.atmosphere)
  }

  for (const shot of SHOTS) {
    if (only && !only.includes(shot.name)) continue
    await client.send('Runtime.evaluate', {
      expression: 'window.__tavern.setFreeCamera(' + JSON.stringify(shot.pos) + ', ' + JSON.stringify(shot.target) + '); window.__tavern.renderNow();',
      returnByValue: true,
    })
    await sleep(Number(opts.wait ?? 2600))
    // 黑瓦片重拍：最多 8 次，逐张按 blackStats 判据验收
    let buf = null
    let stat = { black: 1, block: 1 }
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      const data = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
      buf = Buffer.from(data.data, 'base64')
      const tmp = join(outDir, '.' + shot.name + '.probe.png')
      writeFileSync(tmp, buf)
      stat = blackStats(decodePng(tmp))
      rmSync(tmp, { force: true })
      if (blackOk(stat)) break
      log.push('retry=' + shot.name + ' attempt=' + attempt + ' black=' + (stat.black * 100).toFixed(1) + '% block=' + (stat.block * 100).toFixed(1) + '%')
      if (attempt === 8) break
      await client.send('Runtime.evaluate', { expression: 'window.__tavern.renderNow && window.__tavern.renderNow(); true', returnByValue: true })
      await sleep(600 + attempt * 120)
    }
    writeFileSync(join(outDir, shot.name + '.png'), buf)
    log.push('shot=' + shot.name + ' black=' + (stat.black * 100).toFixed(1) + '% block=' + (stat.block * 100).toFixed(1) + '%' + (blackOk(stat) ? '' : ' WARN_BLACK'))
  }

  for (const event of client.events) {
    if (event.method === 'Runtime.consoleAPICalled') {
      const text = (event.params.args ?? []).map((a) => a.value ?? a.description ?? a.type).join(' ')
      if (/error|warn|WebGL|shader|exception/i.test(text)) log.push('[' + event.params.type + '] ' + text.slice(0, 300))
    }
    if (event.method === 'Runtime.exceptionThrown') {
      log.push('[exception] ' + JSON.stringify(event.params.exceptionDetails?.exception?.description ?? event.params).slice(0, 400))
    }
  }
  writeFileSync(join(outDir, 'log.txt'), log.join('\n'))
  console.log(log.join('\n'))
  client.close()
} finally {
  chrome.kill()
}

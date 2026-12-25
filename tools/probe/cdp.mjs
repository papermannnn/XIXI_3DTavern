/**
 * 无头 Chrome 取证工具（CDP）：截图 + 控制台日志 + 页面内 JS 求值。
 *
 * 用法：
 *   node tools/probe/cdp.mjs --url=http://127.0.0.1:5310/ --out=doc/evidence/a6-first-screen.png --wait=4000
 *   node tools/probe/cdp.mjs --url=... --eval="window.__probe.fps()" --wait=6000
 *
 * 只用于本工程验收，不进构建产物。
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const eq = token.indexOf('=')
    if (eq > 0) out[token.slice(2, eq)] = token.slice(eq + 1)
    else out[token.slice(2)] = argv[++i]
  }
  return out
}

const opts = parseArgs(process.argv.slice(2))
const url = opts.url ?? 'http://127.0.0.1:5310/'
const port = Number(opts.port ?? 9333)
const width = Number(opts.width ?? 1920)
const height = Number(opts.height ?? 1080)
const waitMs = Number(opts.wait ?? 5000)
const out = opts.out
const outJson = opts.outjson
const evalExpr = opts.eval
const clickAfter = opts.clickafter
const profile = mkdtempSync(join(tmpdir(), 'cdp-profile-'))

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--window-size=${width},${height}`,
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--use-angle=d3d11',
    '--enable-unsafe-swiftshader',
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)

async function waitForBrowser() {
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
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
    ws.addEventListener('error', (event) => reject(new Error('WebSocket 错误: ' + String(event))))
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

const consoleLines = []

try {
  await waitForBrowser()
  const created = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  const target = await created.json()
  const client = connect(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Log.enable')
  await client.send('Page.enable')
  if (opts.mobile) {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true })
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  }
  await client.send('Page.navigate', { url })

  await sleep(waitMs)

  for (const event of client.events) {
    if (event.method === 'Runtime.consoleAPICalled') {
      const text = (event.params.args ?? []).map((a) => a.value ?? a.description ?? a.type).join(' ')
      consoleLines.push(`[${event.params.type}] ${text}`)
    }
    if (event.method === 'Log.entryAdded') {
      consoleLines.push(`[log:${event.params.entry.level}] ${event.params.entry.text}`)
    }
  }

  let clickPoint = null
  if (clickAfter) {
    const located = await client.send('Runtime.evaluate', { expression: clickAfter, returnByValue: true, awaitPromise: true })
    clickPoint = located.result?.value ?? null
    if (clickPoint && typeof clickPoint.x === 'number') {
      const base = { x: clickPoint.x, y: clickPoint.y, button: 'left', clickCount: 1 }
      await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base })
      await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base })
      await sleep(500)
    }
  }

  let evalResult = null
  if (evalExpr) {
    const evaluated = await client.send('Runtime.evaluate', {
      expression: evalExpr,
      awaitPromise: true,
      returnByValue: true,
      timeout: 120000,
    })
    evalResult = evaluated.result?.value ?? evaluated.exceptionDetails ?? null
  }

  if (out) {
    const shot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, Buffer.from(shot.data, 'base64'))
  }

  if (outJson) {
    mkdirSync(dirname(outJson), { recursive: true })
    writeFileSync(outJson, JSON.stringify(evalResult, null, 2), 'utf8')
  }

  console.log(
    JSON.stringify(
      { ok: true, url, out: out ?? null, outJson: outJson ?? null, clickPoint, console: consoleLines, evalResult: outJson ? '<written to outjson>' : evalResult },
      null,
      2,
    ),
  )
  client.close()
} finally {
  chrome.kill()
}

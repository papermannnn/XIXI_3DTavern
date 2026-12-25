/** Slow main-character switch: the desk may unmount before the POST returns. Loopback mock only. */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.ROSTER_URL ?? 'http://127.0.0.1:5410/'
const base = new URL(url)
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname) && !base.username && !base.password, 'Only local isolated servers')
for (const [path, status] of [['/api/auth/registration-config', 200], ['/api/xianxia/main-adventurer', 401]]) {
  const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(response.headers.get('x-xianxia-mock'), 'contract', 'Refusing a non-mock proxy: ' + path)
  assert.equal(response.status, status)
  await response.body?.cancel()
}
const dir = 'shots/roster-audit'
mkdirSync(dir, { recursive: true })
const report = { ok: false, steps: [], pageErrors: [], consoleErrors: [] }
const action = name => '[data-action="' + name + '"]'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const suffix = randomBytes(3).toString('hex')
// The contract allows 7 letters and letters only, so both names stay inside it.
const nameA = 'Ra' + [...suffix.slice(0, 5)].map(c => String.fromCharCode(97 + parseInt(c, 16) % 26)).join('')
const nameB = 'Rb' + [...suffix.slice(0, 5)].map(c => String.fromCharCode(97 + parseInt(c, 16) % 26)).join('')
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage()
page.setDefaultTimeout(60000)
await page.setViewport({ width: 1440, height: 960 })
page.on('pageerror', e => report.pageErrors.push(e.message))
page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()) })
let delayMain = false
await page.setRequestInterception(true)
page.on('request', async request => {
  const path = new URL(request.url()).pathname
  if (delayMain && request.method() === 'POST' && /\/api\/xianxia\/\d+\/main-adventurer$/.test(path)) {
    await sleep(1200)
  }
  await request.continue().catch(() => {})
})
const api = path => page.evaluate(async p => {
  const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
  const response = await fetch('/api/xianxia' + p, { headers: { Authorization: 'Bearer ' + (session?.token ?? '') } })
  return { status: response.status, body: await response.json() }
}, path)
const fillStarter = async (name, within) => {
  await page.waitForSelector(within + ' ' + action('character-name'), { visible: true })
  await page.type(within + ' ' + action('character-name'), name)
  for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
    const selector = within + ' ' + action('character-' + field)
    const value = await page.$eval(selector, el => [...el.options].find(o => o.value && !o.disabled)?.value)
    assert.ok(value, 'choice for ' + field)
    await page.select(selector, value)
  }
  await page.waitForSelector(within + ' ' + action('character-create') + ':not([disabled])')
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.click(action('open-signup'))
  await page.type('form input[autocomplete=username]', 'roster_' + suffix)
  await page.type('form input[autocomplete=new-password]', randomBytes(10).toString('hex'))
  await page.click('form button[type=submit]')
  const onboarding = '[data-onboarding]'
  await fillStarter(nameA, onboarding)
  await page.click(onboarding + ' ' + action('character-create'))
  await page.waitForSelector('[data-first-night-stage]', { timeout: 120000 }).catch(() => {})
  if (await page.$(action('skip-first-night'))) await page.click(action('skip-first-night'))
  await page.waitForSelector(action('open-status'), { visible: true, timeout: 120000 })
  let roster = (await api('/main-adventurer')).body.data
  const a = roster.candidates.find(c => c.name === nameA)
  assert.ok(a, 'first character is on the roster')
  report.steps.push({ step: 'first-character', id: a.id })
  await page.click(action('open-status'))
  await page.waitForSelector('[data-adventure-desk]')
  await page.click(action('desk-tab-characters'))
  await page.waitForSelector('[data-desk-pane=characters] [data-character-panel]')
  await fillStarter(nameB, '[data-desk-pane=characters]')
  await page.click('[data-desk-pane=characters] ' + action('character-create'))
  await page.waitForFunction(n => [...document.querySelectorAll('.candidate-row strong')].some(el => el.textContent.trim() === n), {}, nameB)
  roster = (await api('/main-adventurer')).body.data
  const b = roster.candidates.find(c => c.name === nameB)
  assert.ok(b && b.id !== a.id, 'second character exists')
  report.steps.push({ step: 'second-character', id: b.id })
  // Switch to B while the POST is held, then unmount the desk before it returns.
  delayMain = true
  const pending = page.waitForResponse(r => /\/api\/xianxia\/\d+\/main-adventurer$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST')
  await page.click(action('character-main') + '[data-adv-id="' + b.id + '"]')
  await sleep(150)
  await page.click(action('close-adventure-desk'))
  const response = await pending
  assert.ok(response.ok(), 'the server accepted the new main')
  delayMain = false
  await page.waitForSelector('[data-adventure-desk]', { hidden: true })
  await page.waitForSelector(action('open-status'), { visible: true })
  await page.click(action('open-status'))
  const statusRoot = '[data-adventure-desk][data-desk-tab=status] [data-player-status][data-player-id="' + b.id + '"]'
  await page.waitForSelector(statusRoot, { timeout: 30000 })
  await page.click(action('desk-tab-inventory'))
  const invRoot = '[data-adventure-desk][data-desk-tab=inventory] [data-inventory][data-player-id="' + b.id + '"]'
  await page.waitForSelector(invRoot, { timeout: 30000 })
  const main = (await api('/main-adventurer')).body.data
  assert.equal(main.main_adventurer_id, b.id, 'server main is the second character')
  await page.screenshot({ path: dir + '/switch-to-second.png' })
  report.steps.push({ step: 'slow-switch-keeps-new-main', mainId: b.id, unmountedDesk: true })
  assert.deepEqual(report.pageErrors, [])
  assert.deepEqual(report.consoleErrors, [])
  report.ok = true
  console.log(JSON.stringify(report, null, 2))
} finally {
  await browser.close()
  writeFileSync(dir + '/report.json', JSON.stringify(report, null, 2) + '\n')
}
/** A fallen character keeps its journal entry point. Loopback mock only. */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.HISTORY_URL ?? 'http://127.0.0.1:5410/'
const base = new URL(url)
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname), 'Only local isolated servers')
for (const [path, status] of [['/api/auth/registration-config', 200], ['/api/xianxia/main-adventurer', 401]]) {
  const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(response.headers.get('x-xianxia-mock'), 'contract', 'Refusing a non-mock proxy: ' + path)
  assert.equal(response.status, status)
  await response.body?.cancel()
}
const dir = 'shots/history-audit'
mkdirSync(dir, { recursive: true })
const report = { ok: false, steps: [], pageErrors: [], consoleErrors: [] }
const action = name => '[data-action="' + name + '"]'
const suffix = randomBytes(4).toString('hex')
const hero = 'H' + [...suffix.slice(0, 5)].map(c => String.fromCharCode(97 + parseInt(c, 16) % 26)).join('')
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage()
page.setDefaultTimeout(60000)
await page.setViewport({ width: 1440, height: 960 })
page.on('pageerror', e => report.pageErrors.push(e.message))
page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()) })
const call = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
  const response = await fetch('/api/xianxia' + path, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.token ?? '') }, body: body ? JSON.stringify(body) : undefined })
  return { status: response.status, body: await response.json() }
}, { method, path, body })
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.click(action('open-signup'))
  await page.type('form input[autocomplete=username]', 'fallen_' + suffix)
  await page.type('form input[autocomplete=new-password]', randomBytes(10).toString('hex'))
  await page.click('form button[type=submit]')
  await page.waitForSelector('[data-onboarding] ' + action('character-name'), { visible: true })
  await page.type(action('character-name'), hero)
  for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
    const selector = action('character-' + field)
    const value = await page.$eval(selector, el => [...el.options].find(o => o.value && !o.disabled)?.value)
    await page.select(selector, value)
  }
  await page.waitForSelector(action('character-create') + ':not([disabled])')
  await page.click(action('character-create'))
  await page.waitForSelector('[data-first-night-stage=arrival]', { timeout: 120000 })
  await page.click(action('skip-first-night'))
  await page.waitForSelector(action('open-status'), { visible: true })
  const roster = (await call('GET', '/main-adventurer')).body.data
  const me = roster.candidates.find(c => c.name === hero)
  assert.ok(me, 'the new character is on the roster')
  const kill = await call('POST', '/__hero-status', { adv_id: me.id, status: 'dead' })
  assert.equal(kill.status, 200)
  report.steps.push({ step: 'character-marked-dead', id: me.id })
  // A fresh main roster no longer contains the fallen character.
  const after = (await call('GET', '/main-adventurer')).body.data
  assert.deepEqual(after.candidates.filter(c => c.id === me.id), [], 'dead characters leave the main roster')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector(action('open-status'), { visible: true, timeout: 120000 })
  assert.equal(await page.$('[data-onboarding] ' + action('character-name')), null, 'a fallen character must not force re-creation')
  report.steps.push({ step: 'hall-reached-without-recreating', id: me.id })
  await page.click(action('open-journal'))
  await page.waitForSelector('[data-adventure-desk][data-desk-tab=journal]')
  const picker = '[data-character-id="' + me.id + '"][data-character-status=dead]'
  await page.waitForSelector(picker, { visible: true, timeout: 30000 })
  await page.click(picker)
  await page.waitForSelector('[data-action=journal-list], [data-action=journal-detail], .journal .state', { visible: true })
  await page.screenshot({ path: dir + '/fallen-journal.png' })
  report.steps.push({ step: 'fallen-character-journal-opens', id: me.id })
  assert.deepEqual(report.pageErrors, [])
  assert.deepEqual(report.consoleErrors, [])
  report.ok = true
  console.log(JSON.stringify(report, null, 2))
} finally {
  await browser.close()
  writeFileSync(dir + '/report.json', JSON.stringify(report, null, 2) + '\n')
}

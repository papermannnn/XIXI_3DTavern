/**
 * Supplementary evidence: one real server journal entry, Chinese default vs English.
 * Run after starting the isolated dev server: node tools/i18n/capture-journal.mjs
 * Writes 32/33 screenshots plus journal.json into shots/lang-switch/.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.I18N_URL ?? 'http://127.0.0.1:5399/'
const base = new URL(url)
if (!(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname))) throw new Error('Loopback only')
const OUT = 'shots/lang-switch'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const stamp = Date.now().toString(36).slice(-6)
const user = 'jrnl_' + stamp
const hero = 'Jr' + stamp.slice(0, 5).replace(/[0-9]/g, ch => String.fromCharCode(97 + Number(ch)))
const report = { startedAt: new Date().toISOString(), url, account: user, hero, steps: [], screenshots: [], consoleErrors: [], pageErrors: [] }

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 })
page.setDefaultTimeout(60000)
page.on('pageerror', error => report.pageErrors.push(error.message))
page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()) })
const shot = async name => { const path = OUT + '/' + name + '.png'; await page.screenshot({ path }); report.screenshots.push(path); return path }
const tap = async selector => {
  await page.waitForSelector(selector, { visible: true })
  await page.click(selector)
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-action=open-signup]', { visible: true })
  await tap('[data-action=open-signup]')
  await page.waitForSelector('form input[autocomplete=username]')
  await page.type('form input[autocomplete=username]', user)
  await page.type('form input[type=password]', 'Walkthrough-Only-2026')
  await page.type('form [data-action=signup-display-name]', 'Journal Audit')
  await page.waitForSelector('form button[type=submit]:not([disabled])')
  await page.click('form button[type=submit]')
  const form = '[data-onboarding] [data-character-panel]'
  await page.waitForSelector(form + ' [data-action=character-name]', { visible: true, timeout: 120000 })
  await page.type('[data-action=character-name]', hero)
  for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
    const selector = form + ' [data-action=character-' + field + ']'
    await page.waitForFunction(sel => { const el = document.querySelector(sel); return el && [...el.options].some(option => option.value && !option.disabled) }, { timeout: 60000 }, selector)
    const value = await page.$eval(selector, el => [...el.options].find(option => option.value && !option.disabled).value)
    await page.select(selector, value)
  }
  await page.waitForSelector(form + ' [data-action=character-create]:not([disabled])')
  const [created] = await Promise.all([page.waitForResponse(r => r.url().includes('/adventurers/create')), page.click('[data-action=character-create]')])
  const createdBody = await created.json()
  report.heroId = createdBody.data?.id ?? null
  await page.waitForSelector('[data-action=skip-first-night]', { visible: true, timeout: 120000 })
  await page.click('[data-action=skip-first-night]')
  await page.waitForSelector('[data-action=open-status]', { visible: true, timeout: 60000 })
  await sleep(1500)

  await tap('[data-action=toggle-hall-menu]')
  await page.waitForSelector('.hall-menu')
  await tap('.hall-menu [data-action=open-adventure-desk]')
  await page.waitForSelector('[data-adventure-desk][data-desk-tab=adventure]:not(.slide-enter-active) [data-action=explore-start]:enabled', { visible: true, timeout: 60000 })
  report.steps.push('expedition desk ready')

  await page.click('[data-action=explore-start]')
  let dispatched = false
  for (let i = 0; i < 400; i += 1) {
    const state = await page.evaluate(() => ({
      ticket: document.querySelector('[data-action=explore-ticket]')?.getAttribute('data-status') ?? null,
      journal: Boolean(document.querySelector('[data-action=explore-journal]')),
    }))
    if (state.journal) { dispatched = true; break }
    await sleep(50)
  }
  if (!dispatched) throw new Error('ticket did not dispatch to the journal')
  report.steps.push('solo ticket dispatched')
  await page.click('[data-action=explore-journal]')
  await page.waitForSelector('[data-action=journal-list]')
  for (let i = 0; i < 80; i += 1) {
    if (await page.$('[data-action=journal-open-log]')) break
    await page.evaluate(() => { const refresh = document.querySelector('[data-action=journal-refresh]'); if (refresh && !refresh.disabled) refresh.click() })
    await sleep(500)
  }
  await page.waitForSelector('[data-action=journal-open-log]', { timeout: 20000 })
  const logId = Number(await page.$eval('[data-action=journal-open-log]', el => el.getAttribute('data-log-id')))
  report.logId = logId
  await page.click('[data-action=journal-open-log]')
  await page.waitForSelector('[data-action=journal-detail]')
  let status = ''
  for (let i = 0; i < 120; i += 1) {
    status = await page.$eval('[data-action=journal-detail] .status', el => el.getAttribute('data-status'))
    if (status === 'completed') break
    await sleep(250)
    await page.evaluate(() => { const refresh = document.querySelector('[data-action=journal-refresh]'); if (refresh && !refresh.disabled) refresh.click() })
  }
  if (status !== 'completed') throw new Error('journal never completed: ' + status)
  await sleep(800)
  report.steps.push('journal completed')
  report.zh = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    tabs: [...document.querySelectorAll('[data-adventure-desk] [data-action^=desk-tab]')].map(el => el.innerText.trim()),
    detail: document.querySelector('[data-action=journal-detail]')?.innerText.slice(0, 2000) ?? '',
    list: document.querySelector('[data-action=journal-list]')?.innerText.slice(0, 800) ?? '',
  }))
  await shot('32-desktop-zh-journal-entry')

  await page.click('[data-action=lang-en]')
  await page.waitForFunction(() => document.documentElement.lang === 'en', { timeout: 4000 })
  await sleep(600)
  report.en = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    tabs: [...document.querySelectorAll('[data-adventure-desk] [data-action^=desk-tab]')].map(el => el.innerText.trim()),
    detail: document.querySelector('[data-action=journal-detail]')?.innerText.slice(0, 2000) ?? '',
    list: document.querySelector('[data-action=journal-list]')?.innerText.slice(0, 800) ?? '',
  }))
  await shot('33-desktop-en-journal-entry')
  report.ok = true
} catch (error) {
  report.error = error instanceof Error ? (error.stack || error.message) : String(error)
} finally {
  report.finishedAt = new Date().toISOString()
  writeFileSync(OUT + '/journal.json', JSON.stringify(report, null, 2) + '\n')
  await browser.close()
}
console.log(JSON.stringify({ ok: report.ok, error: report.error, status: report.steps, zh: report.zh?.detail?.slice(0, 200), en: report.en?.detail?.slice(0, 200), screenshots: report.screenshots, console: report.consoleErrors, page: report.pageErrors }, null, 1))
if (!report.ok) process.exitCode = 1

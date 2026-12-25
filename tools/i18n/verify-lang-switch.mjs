/**
 * Isolated language-switch acceptance for the 3D tavern.
 * Run from the project root: node tools/i18n/verify-lang-switch.mjs
 * Requires: dev server (I18N_URL, default http://127.0.0.1:5399/) and its loopback API mock.
 * Writes screenshots and report.json to shots/lang-switch/.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.I18N_URL ?? 'http://127.0.0.1:5399/'
const base = new URL(url)
const localHosts = ['127.0.0.1', 'localhost']
if (!(base.protocol === 'http:' && localHosts.includes(base.hostname) && !base.username && !base.password)) {
  throw new Error('Use an isolated loopback HTTP server')
}
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const OUT = 'shots/lang-switch'
const stamp = Date.now().toString(36).slice(-6)
let sharedSession = null
mkdirSync(OUT, { recursive: true })

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const report = {
  startedAt: new Date().toISOString(),
  url,
  browser: { executable: CHROME, headless: true },
  checks: [],
  screenshots: [],
  consoleErrors: [],
  pageErrors: [],
  blockedRequests: [],
  serverContentFallback: [],
  finished: false,
}

function check(name, ok, detail) {
  report.checks.push({ name, ok: Boolean(ok), detail: detail ?? null })
  if (!ok) console.error('FAIL', name, detail ?? '')
  else console.log('ok  ', name, detail ?? '')
}

// Walk the live DOM for CJK text and CJK-bearing attributes. The language switch's own
// autonyms (中文 / English) are exempt: every picker keeps language names in themselves.
const scanCjk = page => page.evaluate(() => {
  const re = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
  const cssPath = el => {
    const bits = []
    for (let node = el; node && node.nodeType === 1 && bits.length < 5; node = node.parentElement) {
      let part = node.tagName.toLowerCase()
      if (node.className && typeof node.className === 'string') part += '.' + node.className.trim().split(/\s+/).slice(0, 2).join('.')
      if (node.dataset && node.dataset.action) part += '[data-action=' + node.dataset.action + ']'
      bits.unshift(part)
    }
    return bits.join(' > ')
  }
  const exempt = el => Boolean(el.closest('.language-switch') || el.closest('canvas') || el.closest('[data-server-content]'))
  const out = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue || ''
    if (!re.test(text)) continue
    const el = node.parentElement
    if (!el || exempt(el) || ['SCRIPT', 'STYLE', 'OPTION'].includes(el.tagName)) continue
    out.push({ kind: 'text', path: cssPath(el), text: text.trim().slice(0, 160) })
  }
  for (const el of document.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
    if (exempt(el)) continue
    for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
      const value = el.getAttribute(attr)
      if (value && re.test(value)) out.push({ kind: 'attr:' + attr, path: cssPath(el), text: value.slice(0, 160) })
    }
  }
  // Option labels are collected separately: server-owned names legitimately fall back to the
  // language the server sent (journeyText / creation options), so they are not DOM leakage.
  const options = []
  for (const el of document.querySelectorAll('option, [data-character-panel] small')) {
    const text = el.textContent || ''
    if (re.test(text) && !exempt(el)) options.push({ kind: 'server', path: cssPath(el), text: text.trim().slice(0, 160) })
  }
  return { offenders: out, serverOptions: options }
})

const rectOf = (page, selector) => page.evaluate(sel => {
  const el = document.querySelector(sel)
  if (!el) return null
  const box = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  if (!box.width || !box.height || style.visibility === 'hidden' || style.display === 'none') return null
  return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height }
}, selector)
const area = (a, b) => a && b ? Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) : 0

async function expectLocale(page, locale, label) {
  await page.waitForFunction(want => document.documentElement.lang === want, { timeout: 4000 }, locale === 'zh' ? 'zh-CN' : 'en')
  const state = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    zhOn: document.querySelector('[data-action=lang-zh]')?.classList.contains('on') ?? null,
    enOn: document.querySelector('[data-action=lang-en]')?.classList.contains('on') ?? null,
    stored: localStorage.getItem('xianxia.locale'),
    entry: document.querySelector('[data-action=step-inside]')?.innerText.trim() ?? null,
  }))
  check(label + ': html lang', state.lang === (locale === 'zh' ? 'zh-CN' : 'en'), state.lang)
  check(label + ': switch pressed state', locale === 'zh' ? state.zhOn === true && state.enOn === false : state.enOn === true && state.zhOn === false, JSON.stringify({ zh: state.zhOn, en: state.enOn }))
  if (state.stored !== null) check(label + ': localStorage locale', state.stored === locale, state.stored)
  return state
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
})

async function openPage(viewport, mobile) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ ...viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 })
  page.setDefaultTimeout(60000)
  const errors = { console: [], page: [], blocked: [] }
  page.on('pageerror', error => { errors.page.push(error.message); report.pageErrors.push(error.message) })
  page.on('console', message => { if (message.type() === 'error') { errors.console.push(message.text()); report.consoleErrors.push(message.text()) } })
  await page.setRequestInterception(true)
  page.on('request', request => {
    const target = new URL(request.url())
    if (target.origin === base.origin || ['data:', 'about:'].includes(target.protocol)) { void request.continue().catch(() => {}) }
    else { errors.blocked.push(request.url()); report.blockedRequests.push(request.url()); void request.abort().catch(() => {}) }
  })
  return { context, page, errors }
}

const tap = async (page, selector, mobile) => {
  await page.waitForSelector(selector, { visible: true })
  if (!mobile) { await page.click(selector); return }
  const box = await page.$eval(selector, el => { const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })
  await page.touchscreen.tap(box.x, box.y)
}
const shot = async (page, name) => {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
  const path = OUT + '/' + name + '.png'
  await page.screenshot({ path })
  report.screenshots.push(path)
  return path
}

async function measureSwitch(page, label, parts) {
  const rects = {}
  for (const [name, selector] of Object.entries(parts)) rects[name] = await rectOf(page, selector)
  const overlaps = []
  const entries = Object.entries(rects)
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const shared = area(entries[i][1], entries[j][1])
      if (shared > 1) overlaps.push({ a: entries[i][0], b: entries[j][0], px2: Math.round(shared) })
    }
  }
  check('layout ' + label + ': no overlapping controls', overlaps.length === 0, JSON.stringify({ rects, overlaps }))
  return { label, rects, overlaps }
}

// ---------- Context A: language core, gate, first night, second night, hall (desktop) ----------
async function desktopLanguageCore() {
  const { context, page, errors } = await openPage({ width: 1440, height: 960 }, false)
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-action=step-inside]', { visible: true })
    await sleep(700)

    const zh = await expectLocale(page, 'zh', 'desktop default')
    check('default zh: entry button copy', zh.entry === '推门而入 · 开启第一夜', zh.entry)
    const zhScan = await scanCjk(page)
    check('default zh: Chinese chrome present', zhScan.offenders.some(o => o.kind === 'text'), JSON.stringify(zhScan.offenders.slice(0, 4)))
    await shot(page, '01-desktop-zh-gate')

    await tap(page, '[data-action=lang-en]', false)
    const en = await expectLocale(page, 'en', 'desktop after English')
    check('English gate: entry button copy', en.entry === 'Step inside — begin your first night', en.entry)
    let scan = await scanCjk(page)
    check('English gate: no UI chrome CJK', scan.offenders.length === 0, JSON.stringify(scan.offenders))
    await shot(page, '02-desktop-en-gate')

    await tap(page, '[data-action=sound-settings]', false)
    await page.waitForSelector('dialog[open]', { visible: true })
    await sleep(250)
    scan = await scanCjk(page)
    check('English sound dialog: no CJK (incl. aria-label)', scan.offenders.length === 0, JSON.stringify(scan.offenders))
    await shot(page, '03-desktop-en-sound')
    await tap(page, '[data-action=close-sound]', false)

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-action=step-inside]', { visible: true })
    await sleep(500)
    await expectLocale(page, 'en', 'desktop after reload')
    scan = await scanCjk(page)
    check('English after reload: still English, no CJK', scan.offenders.length === 0, JSON.stringify(scan.offenders))
    await shot(page, '04-desktop-en-reloaded')

    await page.evaluate(() => { window.__localeMarker = 1 })
    await tap(page, '[data-action=lang-zh]', false)
    const back = await expectLocale(page, 'zh', 'desktop back to Chinese')
    check('back to Chinese: entry copy restored', back.entry === '推门而入 · 开启第一夜', back.entry)
    check('back to Chinese: no page reload', await page.evaluate(() => window.__localeMarker === 1), 'marker survives')
    await shot(page, '05-desktop-zh-return')

    // First night, in Chinese, completed so the second night entry exists.
    await tap(page, '[data-action=step-inside]', false)
    await page.waitForSelector('[data-first-night-stage=arrival]', { visible: true })
    await sleep(900)
    await measureSwitch(page, 'desktop first night header', { switch: '.language-switch', sound: '.chapter-sound', skip: '[data-action=skip-first-night]' })
    await shot(page, '06-desktop-zh-firstnight-arrival')
    await tap(page, '[data-action=sit-with-mara]', false)
    await page.waitForSelector('[data-first-night-stage=hearing]', { visible: true })
    await sleep(600)
    for (let i = 0; i < 3; i += 1) { await page.click('[data-action=hear-mara]'); await sleep(420) }
    await page.waitForSelector('[data-first-night-stage=choice]', { visible: true })
    await sleep(500)
    await shot(page, '07-desktop-zh-firstnight-choice')
    await tap(page, '[data-action=choose-lin]', false)
    await page.waitForSelector('[data-first-night-stage=away]', { visible: true })
    await sleep(400)
    await tap(page, '[data-action=wait-for-return]', false)
    await page.waitForSelector('[data-first-night-stage=report]', { visible: true })
    await sleep(900)
    await shot(page, '08-desktop-zh-firstnight-report')
    await tap(page, '[data-action=finish-first-night]', false)
    await page.waitForSelector('[data-first-night-stage]', { hidden: true })
    await page.waitForSelector('[data-action=open-status]', { visible: true })
    await sleep(1500)
    await shot(page, '09-desktop-zh-hall')

    const second = await page.$('[data-action=continue-second-night]')
    if (second) {
      await tap(page, '[data-action=continue-second-night]', false)
      await page.waitForSelector('dialog[open]', { visible: true })
      await sleep(800)
      await measureSwitch(page, 'desktop second night header', { switch: 'dialog .language-switch', sound: 'dialog .sound', skip: '[data-action=second-night-skip]' })
      await shot(page, '10-desktop-zh-secondnight')
      await tap(page, '[data-action=lang-en]', false)
      await expectLocale(page, 'en', 'second night English')
      scan = await scanCjk(page)
      check('English second night: no CJK', scan.offenders.length === 0, JSON.stringify(scan.offenders))
      await shot(page, '11-desktop-en-secondnight')
      await tap(page, '[data-action=second-night-skip]', false)
      await page.waitForSelector('dialog[open]', { hidden: true })
      await sleep(600)
    } else {
      check('second night entry available', false, 'no continue-second-night control after the first night')
    }

    await tap(page, '[data-action=toggle-hall-menu]', false)
    await page.waitForSelector('.hall-menu')
    await sleep(400)
    await measureSwitch(page, 'desktop hall menu open', { switch: '.language-switch', menu: '.hall-menu', fieldbook: '.fieldbook' })
    scan = await scanCjk(page)
    check('English hall menu: no CJK', scan.offenders.length === 0, JSON.stringify(scan.offenders))
    await shot(page, '12-desktop-en-hallmenu')

    await tap(page, '[data-action=lang-zh]', false)
    await expectLocale(page, 'zh', 'hall menu Chinese')
    scan = await scanCjk(page)
    check('Chinese hall menu: CJK chrome present', scan.offenders.some(o => o.kind === 'text'), 'translated menu')
    await shot(page, '13-desktop-zh-hallmenu')
  } finally {
    check('desktop A: console clean', errors.console.length === 0, JSON.stringify(errors.console))
    check('desktop A: no page errors', errors.page.length === 0, JSON.stringify(errors.page))
    await context.close()
  }
}

// ---------- Context B: signed-in expedition desk and journal (desktop, Chinese default) ----------
async function desktopDesk() {
  const { context, page, errors } = await openPage({ width: 1440, height: 960 }, false)
  const username = 'i18n_' + stamp
  // The mock enforces a unique 2–7 character adventurer name per server.
  // Name rule: 2–7 characters, letters/Han only. Base36 stamps contain digits, so map them to letters.
  const heroName = 'La' + stamp.slice(0, 5).replace(/[0-9]/g, ch => String.fromCharCode(97 + Number(ch)))
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-action=open-signup]', { visible: true })
    await tap(page, '[data-action=open-signup]', false)
    await page.waitForSelector('form input[autocomplete=username]')
    await page.type('form input[autocomplete=username]', username)
    await page.type('form input[type=password]', 'Walkthrough-Only-2026')
    await page.type('form [data-action=signup-display-name]', 'Lang Audit')
    await page.click('form button[type=submit]')
    const form = '[data-onboarding] [data-character-panel]'
    await page.waitForSelector(form + ' [data-action=character-name]', { visible: true, timeout: 120000 })
    await page.type('[data-action=character-name]', heroName)
    for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
      const selector = form + ' [data-action=character-' + field + ']'
      await page.waitForFunction(sel => { const el = document.querySelector(sel); return el && [...el.options].some(o => o.value && !o.disabled) }, { timeout: 60000 }, selector)
      const value = await page.$eval(selector, el => [...el.options].find(o => o.value && !o.disabled).value)
      await page.select(selector, value)
    }
    await page.waitForSelector(form + ' [data-action=character-create]:not([disabled])')
    await tap(page, '[data-action=character-create]', false)
    await page.waitForSelector('[data-action=skip-first-night]', { visible: true, timeout: 120000 })
    await tap(page, '[data-action=skip-first-night]', false)
    await page.waitForSelector('[data-action=open-status]', { visible: true, timeout: 60000 })
    await sleep(1800)
    check('signed-in hall: reached with Chinese chrome', (await page.evaluate(() => document.documentElement.lang)) === 'zh-CN')
    await shot(page, '14-desktop-zh-hall-signedin')
    await measureSwitch(page, 'desktop signed-in hall (before mail)', { switch: '.language-switch', menu: '[data-action=toggle-hall-menu]', fieldbook: '.fieldbook' })

    await tap(page, '[data-action=toggle-hall-menu]', false)
    await page.waitForSelector('.hall-menu')
    await tap(page, '.hall-menu [data-action=open-adventure-desk]', false)
    await page.waitForSelector('[data-adventure-desk][data-desk-tab=adventure]:not(.slide-enter-active)', { visible: true, timeout: 60000 })
    await sleep(1200)
    const deskZh = await page.evaluate(() => ({
      tabs: [...document.querySelectorAll('[data-adventure-desk] [data-action^=desk-tab]')].map(el => el.innerText.trim()),
      text: document.querySelector('[data-desk-tab=adventure]')?.innerText.slice(0, 1200) ?? '',
    }))
    check('expedition desk: Chinese tabs', deskZh.tabs.join('|') === '我的状态|物品|行记|探险|队伍|委托|修士', deskZh.tabs.join('|'))
    check('expedition desk: Chinese panel copy', /路线|目的地|寻找同伴/.test(deskZh.text), deskZh.text.slice(0, 120))
    await shot(page, '15-desktop-zh-desk-expedition')

    await tap(page, '[data-action=desk-tab-journal]', false)
    await sleep(1200)
    const journalZh = await page.evaluate(() => document.querySelector('[data-desk-tab=journal]')?.innerText.slice(0, 800) ?? '')
    check('journal desk: Chinese panel copy', /行记|个人记录|尚无记录|刷新|没有记录/.test(journalZh), journalZh.slice(0, 120))
    await shot(page, '16-desktop-zh-desk-journal')

    // Switch to English while the desk is open: UI chrome must flip, server names may fall back.
    await tap(page, '[data-action=lang-en]', false)
    await expectLocale(page, 'en', 'desk English')
    const deskEn = await page.evaluate(() => ({
      tabs: [...document.querySelectorAll('[data-adventure-desk] [data-action^=desk-tab]')].map(el => el.innerText.trim()),
      text: document.querySelector('[data-desk-tab=journal]')?.innerText.slice(0, 600) ?? '',
    }))
    check('English desk: English tabs', deskEn.tabs.join('|') === 'My status|Items|Journal|Expedition|Parties|Commissions|Adventurer', deskEn.tabs.join('|'))
    let scan = await scanCjk(page)
    check('English desk: no UI chrome CJK', scan.offenders.length === 0, JSON.stringify(scan.offenders))
    if (scan.serverOptions.length) {
      report.serverContentFallback.push(...scan.serverOptions.map(row => ({ ...row, stage: 'journal desk' })))
    }
    await shot(page, '17-desktop-en-desk-journal')

    await tap(page, '[data-action=desk-tab-adventure]', false)
    await sleep(900)
    scan = await scanCjk(page)
    check('English expedition: no UI chrome CJK', scan.offenders.length === 0, JSON.stringify(scan.offenders))
    if (scan.serverOptions.length) {
      report.serverContentFallback.push(...scan.serverOptions.map(row => ({ ...row, stage: 'expedition desk' })))
    }
    await shot(page, '18-desktop-en-desk-expedition')

    await tap(page, '[data-action=lang-zh]', false)
    await expectLocale(page, 'zh', 'desk back to Chinese')
    const backTabs = await page.evaluate(() => [...document.querySelectorAll('[data-adventure-desk] [data-action^=desk-tab]')].map(el => el.innerText.trim()))
    check('desk back to Chinese: tabs immediate', backTabs.join('|') === '我的状态|物品|行记|探险|队伍|委托|修士', backTabs.join('|'))
    await shot(page, '19-desktop-zh-desk-return')

    // CranePost only renders once the account has unread mail. A second account writes one
    // letter through the same-origin contract mock, so the switch is measured against a real crane.
    const seeded = await page.evaluate(async () => {
      const token = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')?.token
      const roster = await (await fetch('/api/xianxia/main-adventurer', { headers: { Authorization: 'Bearer ' + token } })).json()
      const me = roster.data?.main_adventurer_id ?? roster.data?.candidates?.[0]?.id
      const suffix = Date.now().toString(36).slice(-6)
      const name = 'Pe' + suffix.slice(0, 5).replace(/[0-9]/g, ch => String.fromCharCode(97 + Number(ch)))
      const reg = await (await fetch('/api/auth/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'pen_' + suffix, password: 'Walkthrough-Only-2026', display_name: 'Pen Pal' }),
      })).json()
      const senderToken = reg.data?.token
      const made = await (await fetch('/api/xianxia/adventurers/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + senderToken },
        body: JSON.stringify({ name, gender: '男', personality: '勇毅', skill_template_id: 1, item_ids: [1, 2] }),
      })).json()
      const sent = await (await fetch('/api/xianxia/social/' + made.data?.id + '/direct/' + me, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + senderToken },
        body: JSON.stringify({ body: 'The lamp is still lit.', client_id: 'crane-' + suffix }),
      })).json()
      return { me, sender: made.data?.id ?? null, code: sent.code, session: sessionStorage.getItem('xianxia.session') }
    })
    sharedSession = seeded.session
    check('crane seed: a letter reached the account', seeded.code === 200 && Boolean(seeded.sender), JSON.stringify({ me: seeded.me, sender: seeded.sender, code: seeded.code, sessionKeptInMemory: Boolean(seeded.session) }))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-action=open-status]', { visible: true, timeout: 60000 })
    await page.waitForSelector('.crane', { visible: true, timeout: 30000 })
    await sleep(600)
    await measureSwitch(page, 'desktop crane (unread letter)', { switch: '.language-switch', crane: '.crane', menu: '[data-action=toggle-hall-menu]' })
    await shot(page, '20-desktop-zh-hall-crane')
  } catch (error) {
    check('signed-in desk walkthrough completed', false, error instanceof Error ? (error.stack || error.message) : String(error))
  } finally {
    check('desktop B: console clean', errors.console.length === 0, JSON.stringify(errors.console))
    check('desktop B: no page errors', errors.page.length === 0, JSON.stringify(errors.page))
    await context.close()
  }
}

// ---------- Context C: mobile 390x844 layout ----------
async function mobileLayout() {
  const { context, page, errors } = await openPage({ width: 390, height: 844 }, true)
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-action=step-inside]', { visible: true })
    await sleep(700)
    await expectLocale(page, 'zh', 'mobile default')
    await measureSwitch(page, 'mobile gate', { switch: '.language-switch', sound: '[data-action=sound-settings]' })
    await shot(page, '21-mobile-zh-gate')

    await tap(page, '[data-action=lang-en]', true)
    await expectLocale(page, 'en', 'mobile English')
    const scan = await scanCjk(page)
    check('mobile English gate: no UI chrome CJK', scan.offenders.length === 0, JSON.stringify(scan.offenders))
    await shot(page, '22-mobile-en-gate')

    await tap(page, '[data-action=step-inside]', true)
    await page.waitForSelector('[data-first-night-stage=arrival]', { visible: true })
    await sleep(900)
    await measureSwitch(page, 'mobile first night header', { switch: '.language-switch', sound: '.chapter-sound', skip: '[data-action=skip-first-night]' })
    await shot(page, '23-mobile-en-firstnight')

    // This tap also proves the switch no longer intercepts Skip prologue on a phone.
    await tap(page, '[data-action=skip-first-night]', true)
    await page.waitForSelector('[data-action=open-status]', { visible: true })
    await sleep(1600)
    check('mobile first night: Skip prologue tap reaches the hall', await page.$('[data-first-night-stage]') === null)
    await measureSwitch(page, 'mobile hall', { switch: '.language-switch', menu: '[data-action=toggle-hall-menu]', fieldbook: '.fieldbook', prompt: '.hall-prompt', select: '.top-select' })
    await shot(page, '24-mobile-en-hall')

    await tap(page, '[data-action=toggle-hall-menu]', true)
    await page.waitForSelector('.hall-menu')
    await sleep(400)
    await measureSwitch(page, 'mobile hall menu open', { switch: '.language-switch', menu: '.hall-menu', fieldbook: '.fieldbook' })
    await shot(page, '25-mobile-en-hallmenu')

    await tap(page, '[data-action=lang-zh]', true)
    await expectLocale(page, 'zh', 'mobile back to Chinese')
    await shot(page, '26-mobile-zh-hall')
    const width = await page.evaluate(() => document.documentElement.scrollWidth + '/' + innerWidth)
    check('mobile: no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width)

    // Reuse the signed-in account + its unread letter to measure CranePost on a phone.
    check('mobile crane: a shared session is available', Boolean(sharedSession), sharedSession ? 'yes' : 'desktop desk phase did not produce one')
    if (sharedSession) {
      await page.evaluate(raw => {
        sessionStorage.setItem('xianxia.session', raw)
        localStorage.setItem('xianxia.locale', 'zh')
      }, sharedSession)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-action=open-status]', { visible: true, timeout: 60000 })
      await page.waitForSelector('.crane', { visible: true, timeout: 30000 })
      await sleep(600)
      await measureSwitch(page, 'mobile crane (unread letter)', { switch: '.language-switch', crane: '.crane', fieldbook: '.fieldbook' })
      await shot(page, '27-mobile-zh-hall-crane')
    }
  } finally {
    check('mobile: console clean', errors.console.length === 0, JSON.stringify(errors.console))
    check('mobile: no page errors', errors.page.length === 0, JSON.stringify(errors.page))
    await context.close()
  }
}

// ---------- Context D: enrollment header (switch inside the card) ----------
async function enrollmentAudit() {
  for (const vp of [{ name: 'desktop', width: 1440, height: 960, mobile: false }, { name: 'mobile', width: 390, height: 844, mobile: true }]) {
    const { context, page, errors } = await openPage({ width: vp.width, height: vp.height }, vp.mobile)
    try {
      const user = 'enr_' + vp.name.slice(0, 2) + '_' + stamp
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-action=open-signup]', { visible: true })
      await tap(page, '[data-action=open-signup]', vp.mobile)
      await page.waitForSelector('form input[autocomplete=username]')
      await page.type('form input[autocomplete=username]', user)
      await page.type('form input[type=password]', 'Walkthrough-Only-2026')
      await page.type('form [data-action=signup-display-name]', 'Enroll Audit')
      await page.waitForSelector('form button[type=submit]:not([disabled])')
      await tap(page, 'form button[type=submit]', vp.mobile)
      await page.waitForSelector('[data-onboarding] [data-character-panel]', { visible: true, timeout: 120000 })
      check(vp.name + ' enrollment: switch inside the card', Boolean(await page.$('.enroll-card .language-switch')))
      check(vp.name + ' enrollment: fixed overlay switch hidden while enrolling', (await page.$$('.language-switch.fixed')).length === 0)
      await page.waitForFunction(() => { const el = document.querySelector('[data-action=character-gender]'); return el && el.options.length > 1 }, { timeout: 60000 })
      if (!vp.mobile) await shot(page, '29-desktop-zh-enrollment')

      await tap(page, '[data-action=lang-en]', vp.mobile)
      await expectLocale(page, 'en', vp.name + ' enrollment English')
      const labels = await page.evaluate(() => ({
        gender: [...document.querySelectorAll('[data-action=character-gender] option')].filter(o => o.value).map(o => o.textContent.trim()),
        personality: [...document.querySelectorAll('[data-action=character-personality] option')].filter(o => o.value).map(o => o.textContent.trim()),
      }))
      check(vp.name + ' enrollment: gender labels English', labels.gender.length > 0 && labels.gender.every(x => x === 'Male' || x === 'Female'), JSON.stringify(labels.gender))
      check(vp.name + ' enrollment: personality labels English', labels.personality.includes('Brave') && labels.personality.every(x => !/[\u3400-\u9fff]/.test(x)), JSON.stringify(labels.personality.slice(0, 4)))
      const scan = await scanCjk(page)
      check(vp.name + ' enrollment English: no UI chrome CJK', scan.offenders.length === 0, JSON.stringify(scan.offenders))
      if (scan.serverOptions.length) report.serverContentFallback.push(...scan.serverOptions.map(row => ({ ...row, stage: vp.name + ' creation options' })))
      await measureSwitch(page, vp.name + ' enrollment header', { switch: '.enroll-card .language-switch', signout: '[data-action=onboarding-signout]' })
      await shot(page, vp.mobile ? '31-mobile-en-enrollment' : '30-desktop-en-enrollment')
      const width = await page.evaluate(() => document.documentElement.scrollWidth + '/' + innerWidth)
      check(vp.name + ' enrollment: no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width)
    } finally {
      check(vp.name + ' enrollment: console clean', errors.console.length === 0, JSON.stringify(errors.console))
      check(vp.name + ' enrollment: no page errors', errors.page.length === 0, JSON.stringify(errors.page))
      await context.close()
    }
  }
}

// ---------- Context E: ?lang= override ----------
async function queryOverride() {
  const { context, page, errors } = await openPage({ width: 1024, height: 768 }, false)
  try {
    await page.goto(url + '?lang=en', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-action=step-inside]', { visible: true })
    await expectLocale(page, 'en', '?lang=en')
    const enText = await page.evaluate(() => document.querySelector('[data-action=step-inside]').innerText.trim())
    check('?lang=en: English entry copy', enText === 'Step inside — begin your first night', enText)
    await page.goto(url + '?lang=zh', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-action=step-inside]', { visible: true })
    const zh = await expectLocale(page, 'zh', '?lang=zh')
    check('?lang=zh: Chinese entry copy', zh.entry === '推门而入 · 开启第一夜', zh.entry)
    await shot(page, '28-desktop-zh-query-override')
  } finally {
    check('query override: console clean', errors.console.length === 0, JSON.stringify(errors.console))
    await context.close()
  }
}

const phases = [desktopLanguageCore, desktopDesk, mobileLayout, enrollmentAudit, queryOverride]
for (const phase of phases) {
  try { await phase() } catch (error) { check(phase.name + ' completed', false, error instanceof Error ? (error.stack || error.message) : String(error)) }
}
report.finishedAt = new Date().toISOString()
report.finished = true
report.failed = report.checks.filter(row => !row.ok)
writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2) + '\n')
await browser.close()
console.log('\nchecks:', report.checks.length, 'failed:', report.failed.length, 'screenshots:', report.screenshots.length)
if (report.failed.length) process.exitCode = 1

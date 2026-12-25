/**
 * P3 dual-account walkthrough through the real 3D UI: hidden auction bids, slot expansion,
 * want_note editing and the completed-barter history badge.
 * Local contract mock only. Desktop by default; set P3_TOUCH=1 for a touch device profile.
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.P3_URL ?? 'http://127.0.0.1:5410/'
const base = new URL(url)
const localHosts = ['127.0.0.1', 'localhost']
assert.ok(base.protocol === 'http:' && localHosts.includes(base.hostname) && !base.username && !base.password, 'Only local isolated servers')
for (const [path, status] of [['/api/auth/registration-config', 200], ['/api/xianxia/main-adventurer', 401]]) {
  const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(response.headers.get('x-xianxia-mock'), 'contract', `Refusing non-mock proxy: ${path}`)
  assert.equal(response.status, status, `Check the isolated mock and disable any proxy token: ${path}`)
  await response.body?.cancel()
}

const chromePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const devices = {
  iphone13: {
    width: 390, height: 844, dpr: 3,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  },
  pixel7: {
    width: 412, height: 915, dpr: 2.625,
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
}
const deviceName = (process.env.P3_DEVICE ?? '').toLowerCase()
const device = devices[deviceName]
const touch = process.env.P3_TOUCH === '1' || Boolean(device)
const width = Number(process.env.P3_WIDTH ?? device?.width ?? (touch ? 390 : 1440))
const height = Number(process.env.P3_HEIGHT ?? device?.height ?? (touch ? 844 : 1000))
const dir = process.env.P3_OUT ?? (deviceName ? `shots/p3-device-${deviceName}` : touch ? `shots/p3-touch-${width}x${height}` : 'shots/market-p3-audit')
mkdirSync(dir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const suffix = Date.now().toString(36).slice(-6)
const password = 'Market-P3-Only-2026'
const report = {
  startedAt: new Date().toISOString(), url,
  touch: { enabled: touch, device: deviceName || null, viewport: { width, height }, dpr: device?.dpr ?? null, userAgent: device?.ua ?? null, clicks: touch ? 'touchscreen.tap' : 'mouse', selects: 'CDP select' },
  steps: [], screenshots: [], pageErrors: [], consoleErrors: [], blockedRequests: [],
  auction: {}, slots: {}, note: {}, completion: {}, insufficient: {},
}
const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars'] })
const action = name => `[data-action="${name}"]`
const idle = '[data-market-panel][aria-busy=false]'
const auctionIdle = '[data-auction-panel][aria-busy=false]'
const form = '[data-onboarding] [data-character-panel]'

async function makePage(label, username) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width, height, isMobile: touch, hasTouch: touch, deviceScaleFactor: device?.dpr ?? (touch ? 3 : 1) })
  if (device?.ua) await page.setUserAgent(device.ua)
  page.setDefaultTimeout(30000)
  if (touch) {
    page.click = async selector => {
      const element = await page.$(selector)
      assert.ok(element, 'touch target: ' + selector)
      await element.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'center' }))
      const box = await element.boundingBox()
      await element.dispose()
      assert.ok(box && box.width > 0 && box.height > 0, 'touch box: ' + selector)
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    }
  }
  page.on('pageerror', error => report.pageErrors.push(`${label}: ${error.message}`))
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(`${label}: ${message.text()}`) })
  await page.setRequestInterception(true)
  page.on('request', request => {
    const target = new URL(request.url())
    if (target.hostname && !localHosts.includes(target.hostname)) {
      report.blockedRequests.push(request.url())
      void request.abort().catch(() => {})
    } else void request.continue().catch(() => {})
  })
  const api = (path, init = {}) => page.evaluate(async ({ path, init }) => {
    const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
    const response = await fetch('/api/xianxia' + path, { ...init, headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.token ?? ''), ...(init.headers ?? {}) } })
    return { status: response.status, body: await response.json() }
  }, { path, init })
  const get = async path => {
    const result = await api(path)
    assert.equal(result.status, 200, path + ': ' + result.body.message)
    return result.body.data
  }
  const post = async path => {
    const result = await api(path, { method: 'POST', body: JSON.stringify({}) })
    assert.equal(result.status, 200, path + ': ' + result.body.message)
    return result.body.data
  }
  const press = async name => {
    const selector = action(name) + ':not([disabled])'
    await page.waitForSelector(selector, { visible: true })
    await page.click(selector)
  }
  const send = async (button, method, path) => {
    const [response] = await Promise.all([
      page.waitForResponse(result => new URL(result.url()).pathname === '/api/xianxia' + path && result.request().method() === method),
      press(button),
    ])
    return { status: response.status(), body: await response.json() }
  }
  const setText = async (selector, value) => page.$eval(selector, (el, next) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(next))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  const settle = async () => {
    await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('aria-busy') === 'false', {}, idle)
    await sleep(120)
  }
  const settleAuction = async () => {
    await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('aria-busy') === 'false', {}, auctionIdle)
    await sleep(120)
  }
  const shot = async name => { const file = dir + '/' + name + '.png'; await page.screenshot({ path: file }); report.screenshots.push(file) }
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.poster-actions .quiet', { timeout: 30000 })
  await page.click('[data-action=open-signup]')
  await page.type('form input[autocomplete=username]', username)
  await page.type('form input[type=password]', password)
  await page.type('form input[placeholder="how others see you"]', label)
  await page.click('form button[type=submit]')
  await page.waitForSelector(form + ' ' + action('character-name'), { visible: true, timeout: 120000 })
  const heroName = label.slice(0, 2) + [...randomBytes(3)].map(n => String.fromCharCode(97 + n % 26)).join('')
  const picks = {}
  await page.type(action('character-name'), heroName)
  await page.waitForFunction(() => ['gender', 'personality', 'skill', 'item-1', 'item-2'].every(field => {
    const select = document.querySelector(`[data-action="character-${field}"]`)
    return select && [...select.options].some(option => option.value && !option.disabled)
  }))
  for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
    const selector = form + ' ' + action('character-' + field)
    await page.waitForSelector(selector)
    const used = field === 'item-2' ? picks['item-1'] : undefined
    const value = await page.$eval(selector, (element, used) => {
      const options = [...element.options].filter(option => option.value && !option.disabled)
      return (options.find(option => option.value !== used) ?? options[0])?.value
    }, used)
    assert.ok(value, 'choice for ' + field)
    await page.select(selector, value)
    picks[field] = value
  }
  assert.notEqual(picks['item-1'], picks['item-2'], 'starter items must differ')
  try {
    await page.waitForSelector(form + ' ' + action('character-create') + ':not([disabled])')
  } catch (error) {
    report.formDump = await page.evaluate(() => ({
      name: document.querySelector('[data-action="character-name"]')?.value,
      selects: Object.fromEntries(['gender', 'personality', 'skill', 'item-1', 'item-2'].map(field => [field, document.querySelector(`[data-action="character-${field}"]`)?.value])),
      disabled: document.querySelector('[data-action="character-create"]')?.disabled,
      text: document.querySelector('[data-character-panel]')?.innerText.slice(0, 1200),
    }))
    await page.screenshot({ path: dir + '/failure-create.png' })
    throw error
  }
  const draft = {
    name: heroName, gender: picks.gender, personality: picks.personality,
    skill_template_id: Number(picks.skill), item_ids: [Number(picks['item-1']), Number(picks['item-2'])],
  }
  const created = await send('character-create', 'POST', '/adventurers/create')
  assert.equal(created.status, 201, JSON.stringify(created.body))
  await page.waitForSelector(action('skip-first-night'), { visible: true, timeout: 120000 })
  await page.click(action('skip-first-night'))
  await page.waitForSelector(action('open-status'), { visible: true, timeout: 60000 })
  await page.waitForSelector('[data-first-night-stage]', { hidden: true })
  const roster = await get('/main-adventurer')
  const hero = roster.candidates.find(candidate => candidate.name === heroName)
  assert.ok(hero)
  const grant = async item => {
    const result = await page.evaluate(async item => {
      const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
      const response = await fetch('/api/xianxia/__warehouse-item', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.token ?? '') },
        body: JSON.stringify(item),
      })
      return response.json()
    }, item)
    assert.ok(result?.item?.id, 'seed warehouse item')
    return result.item
  }
  return { context, page, api, get, post, press, send, setText, settle, settleAuction, shot, grant, hero, heroName }
}

async function openTown(page) {
  await page.waitForSelector(action('toggle-hall-menu'), { visible: true })
  if (!(await page.$('.hall-menu'))) await page.click(action('toggle-hall-menu'))
  await page.waitForSelector('.hall-menu [data-scene=town]')
  await page.click('.hall-menu [data-scene=town]')
  await page.waitForFunction(() => window.__tavern.currentScene() === 'town' && !document.querySelector('.scene-fade.on'))
}

async function openAuction(account) {
  await account.page.waitForSelector(action('toggle-hall-menu'), { visible: true })
  if (!(await account.page.$('.hall-menu'))) await account.page.click(action('toggle-hall-menu'))
  await account.press('open-auction-menu')
  await account.page.waitForSelector(auctionIdle)
  await account.page.waitForSelector('[data-auction-lot]', { visible: true })
}

async function openMarket(account) {
  await account.page.waitForSelector(action('open-market') + ':not([disabled])')
  await account.page.click(action('open-market'))
  await account.page.waitForSelector(idle)
}

async function buySlots(account, expectStatus) {
  await account.press('market-tab-my')
  await account.settle()
  await account.page.waitForSelector(action('market-slots') + ':not([disabled])')
  const beforeText = await account.page.$eval('[data-market-slot-bar]', element => element.innerText)
  await account.press('market-slots')
  await account.page.waitForSelector('[data-market-confirm][data-confirm-kind="slots"]')
  const summary = await account.page.$eval('[data-market-confirm][data-confirm-kind="slots"]', element => element.innerText)
  const result = await account.send('market-slots-confirm', 'POST', '/market/purchase-slots')
  assert.equal(result.status, expectStatus, JSON.stringify(result.body))
  if (expectStatus === 200) {
    await account.settle()
    const afterText = await account.page.$eval('[data-market-slot-bar]', element => element.innerText)
    return { summary, beforeText, afterText, receipt: result.body.data }
  }
  await account.page.waitForSelector('[data-market-error]', { visible: true })
  return { summary, beforeText, error: await account.page.$eval('[data-market-error]', element => element.innerText), payload: result.body }
}

let alice
let bob
try {
  alice = await makePage('Aseller', 'p3_sell_' + suffix)
  bob = await makePage('Bbuyer', 'p3_buy_' + suffix)
  report.accounts = { alice: alice.heroName, bob: bob.heroName }
  await alice.page.evaluate(async () => {
    const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
    await fetch('/api/xianxia/__gold', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token }, body: JSON.stringify({ value: 200 }) })
  })
  await bob.page.evaluate(async () => {
    const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
    await fetch('/api/xianxia/__gold', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token }, body: JSON.stringify({ value: 200 }) })
  })
  const jade = await alice.grant({ name: '青玉', type: 'material', rarity: 'common', desc: '温润的青玉。', quantity: 4 })
  const stone = await bob.grant({ name: '赤石', type: 'material', rarity: 'common', desc: '赤色的矿石。', quantity: 1 })
  await openTown(alice.page)
  await openTown(bob.page)

  // ── auction: place, change, cancel; the other account never sees the amount ──
  await openAuction(alice)
  const firstLot = await alice.page.$eval('[data-auction-lot]', element => ({ id: Number(element.dataset.auctionId), text: element.innerText }))
  assert.ok(firstLot.id)
  assert.match(firstLot.text, /Reserve 20/)
  await alice.page.waitForSelector(`[data-auction-id="${firstLot.id}"] ${action('auction-bid')}:not([disabled])`, { visible: true })
  await alice.page.click(`[data-auction-id="${firstLot.id}"] ${action('auction-bid')}`)
  await alice.page.waitForSelector(action('auction-bid-amount'))
  await alice.setText(action('auction-bid-amount'), 60)
  const bid = await alice.send('auction-bid-confirm', 'POST', `/secret-auction/lots/${firstLot.id}/bid`)
  assert.equal(bid.status, 200, JSON.stringify(bid.body))
  assert.deepEqual([bid.body.data.my_bid_amount, bid.body.data.bid_count], [60, 1])
  await alice.settleAuction()
  await alice.page.waitForSelector(`[data-auction-id="${firstLot.id}"] [data-auction-my-bid]`)
  await alice.shot('01-auction-bid')
  report.auction.placed = bid.body.data
  await alice.page.click(`[data-auction-id="${firstLot.id}"] ${action('auction-bid')}`)
  await alice.page.waitForSelector(action('auction-bid-amount'))
  await alice.setText(action('auction-bid-amount'), 40)
  const changed = await alice.send('auction-bid-confirm', 'POST', `/secret-auction/lots/${firstLot.id}/bid`)
  assert.equal(changed.status, 200, JSON.stringify(changed.body))
  assert.equal(changed.body.data.my_bid_amount, 40)
  await alice.settleAuction()
  const bidText = await alice.page.$eval(`[data-auction-id="${firstLot.id}"] [data-auction-my-bid]`, element => element.innerText)
  assert.match(bidText, /40/)
  await alice.shot('02-auction-changed')
  report.auction.changed = changed.body.data
  await alice.page.click(`[data-auction-id="${firstLot.id}"] ${action('auction-cancel-bid')}`)
  await alice.page.waitForSelector(action('auction-cancel-bid-confirm'))
  const cancelled = await alice.send('auction-cancel-bid-confirm', 'DELETE', `/secret-auction/lots/${firstLot.id}/bid`)
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body))
  assert.equal(cancelled.body.data.bid_count, 0)
  await alice.settleAuction()
  assert.equal(await alice.page.$(`[data-auction-id="${firstLot.id}"] [data-auction-my-bid]`), null)
  report.auction.cancelled = cancelled.body.data
  report.auction.goldAfterCancel = (await alice.get(`/${alice.hero.id}/currencies`)).gold
  assert.equal(report.auction.goldAfterCancel, 200)
  await alice.shot('03-auction-cancelled')
  await alice.press('close-auction')
  await alice.page.waitForSelector('[data-auction-panel]', { hidden: true })

  await openAuction(bob)
  const seenByBob = await bob.page.$eval(`[data-auction-id="${firstLot.id}"]`, element => ({ text: element.innerText, mine: !!element.querySelector('[data-auction-my-bid]') }))
  assert.equal(seenByBob.mine, false)
  assert.doesNotMatch(seenByBob.text, /Your sealed bid/)
  report.auction.otherAccount = seenByBob
  await bob.press('close-auction')
  await bob.page.waitForSelector('[data-auction-panel]', { hidden: true })
  report.steps.push({ step: 'auction_bid_change_cancel', ok: true, lot: firstLot.id })

  // ── marketplace: 3 slots -> blocked -> purchase -> 4th listing ──
  await openMarket(alice)
  await alice.press('market-tab-sell')
  await alice.settle()
  const listings = []
  for (let index = 0; index < 3; index += 1) {
    await alice.page.waitForSelector(`[data-market-panel] option[data-market-warehouse-item="${jade.id}"]`)
    await alice.page.select(action('market-barter-item'), String(jade.id))
    await alice.setText(action('market-barter-quantity'), 1)
    await alice.press('market-barter')
    if (index === 0) {
      await alice.page.waitForSelector(action('market-barter-note'))
      await alice.setText(action('market-barter-note'), '想换赤石')
    }
    const result = await alice.send('market-barter-confirm', 'POST', '/market/listings')
    assert.equal(result.status, 201, JSON.stringify(result.body))
    listings.push(result.body.data)
    await alice.settle()
  }
  await alice.page.waitForSelector(`[data-market-panel] option[data-market-warehouse-item="${jade.id}"]`)
  await alice.page.select(action('market-barter-item'), String(jade.id))
  await alice.setText(action('market-barter-quantity'), 1)
  await alice.press('market-barter')
  const blocked = await alice.send('market-barter-confirm', 'POST', '/market/listings')
  assert.equal(blocked.status, 400)
  assert.match(blocked.body.message, /上限 3 件/)
  await alice.page.waitForSelector('[data-market-error]', { visible: true })
  report.slots.blocked = blocked.body.message
  await alice.shot('04-slot-limit')

  const purchase = await buySlots(alice, 200)
  assert.deepEqual([purchase.receipt.extra_slots, purchase.receipt.cost], [2, 50])
  assert.match(purchase.beforeText, /3 \/ 3/)
  assert.match(purchase.afterText, /3 \/ 5/)
  assert.match(purchase.summary, /Current use 3 \/ 3/)
  report.slots.purchase = purchase
  await alice.shot('05-slots-expanded')

  await alice.press('market-tab-sell')
  await alice.settle()
  await alice.page.waitForSelector(`[data-market-panel] option[data-market-warehouse-item="${jade.id}"]`)
  await alice.page.select(action('market-barter-item'), String(jade.id))
  await alice.setText(action('market-barter-quantity'), 1)
  await alice.press('market-barter')
  const fourth = await alice.send('market-barter-confirm', 'POST', '/market/listings')
  assert.equal(fourth.status, 201, JSON.stringify(fourth.body))
  await alice.settle()
  listings.push(fourth.body.data)
  report.slots.fourth = fourth.body.data.id
  report.steps.push({ step: 'slot_expansion_allows_fourth', ok: true, slots: purchase.receipt })

  // ── edit want_note on an active barter listing ──
  await alice.press('market-tab-my')
  const firstRow = `[data-market-my-listing][data-listing-id="${listings[0].id}"]`
  await alice.page.waitForSelector(firstRow)
  await alice.page.click(firstRow + ' ' + action('market-edit-note'))
  await alice.page.waitForSelector(action('market-edit-note-input'), { visible: true })
  await alice.setText(action('market-edit-note-input'), '换一块赤石')
  const note = await alice.send('market-edit-note-confirm', 'PATCH', `/market/listings/${listings[0].id}`)
  assert.equal(note.status, 200, JSON.stringify(note.body))
  assert.equal(note.body.data.want_note, '换一块赤石')
  await alice.settle()
  const rowText = await alice.page.$eval(firstRow, element => element.innerText)
  assert.match(rowText, /换一块赤石/)
  report.note = note.body.data
  await alice.shot('06-note-updated')
  report.steps.push({ step: 'want_note_edit', ok: true, listing: listings[0].id })

  // ── completed barter: server keeps quantity=1 projection, UI shows 已成交 without ×1 ──
  await openMarket(bob)
  const buyerRow = `[data-market-listing][data-listing-id="${listings[0].id}"]`
  await bob.page.waitForSelector(buyerRow)
  await bob.page.click(buyerRow + ' ' + action('market-offer'))
  await bob.page.waitForSelector(action('market-offer-item'))
  await bob.page.select(action('market-offer-item'), String(stone.id))
  await bob.setText(action('market-offer-quantity'), 1)
  const offer = await bob.send('market-offer-confirm', 'POST', `/market/listings/${listings[0].id}/offers`)
  assert.equal(offer.status, 201, JSON.stringify(offer.body))
  await bob.settle()
  await alice.press('market-tab-my')
  await alice.settle()
  await alice.page.click(firstRow + ' ' + action('market-listing-offers'))
  await alice.page.waitForSelector(`[data-market-offer-row][data-offer-id="${offer.body.data.id}"]`)
  await alice.page.click(action('market-offer-accept'))
  await alice.page.waitForSelector(action('market-offer-decision-confirm'))
  const accepted = await alice.send('market-offer-decision-confirm', 'POST', `/market/listings/${listings[0].id}/offers/${offer.body.data.id}/accept`)
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body))
  await alice.settle()
  const historyRow = `[data-market-my-history][data-listing-id="${listings[0].id}"]`
  await alice.page.waitForSelector(historyRow)
  const historyText = await alice.page.$eval(historyRow, element => element.innerText)
  assert.match(historyText, /已成交/)
  assert.doesNotMatch(historyText, /×1/)
  assert.equal(await alice.page.$eval(historyRow, element => element.dataset.marketHistoryStatus), 'completed')
  const serverHistory = (await alice.get('/market/my')).history.find(row => row.id === listings[0].id)
  assert.deepEqual([serverHistory.status, serverHistory.quantity], ['completed', 1])
  report.completion = { text: historyText, server: { status: serverHistory.status, quantity: serverHistory.quantity } }
  await alice.shot('07-completed-badge')
  assert.equal(await alice.page.$(`[data-market-my-history][data-listing-id="${listings[0].id}"] ${action('market-edit-note')}`), null)
  report.steps.push({ step: 'completed_history_badge', ok: true, listing: listings[0].id })

  // ── insufficient balance surfaces the server message, no local optimism ──
  await bob.page.evaluate(async () => {
    const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
    await fetch('/api/xianxia/__gold', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token }, body: JSON.stringify({ value: 10 }) })
  })
  const beforeGold = (await bob.get(`/${bob.hero.id}/currencies`)).gold
  const insufficient = await buySlots(bob, 400)
  assert.match(insufficient.error, /铜钱不足/)
  assert.equal((await bob.get(`/${bob.hero.id}/currencies`)).gold, beforeGold)
  report.insufficient = { message: insufficient.error, gold: beforeGold }
  await bob.shot('08-slot-insufficient')
  report.steps.push({ step: 'slot_insufficient_server_message', ok: true, gold: beforeGold })

  // ── viewport fit and hit-testing for the new controls ──
  const auctionLayout = await alice.page.evaluate(() => {
    const panel = document.querySelector('[data-auction-panel]')
    if (!panel) return null
    const rect = panel.getBoundingClientRect()
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, overflow: panel.scrollWidth - panel.clientWidth }
  })
  const marketLayout = await alice.page.evaluate(() => {
    const panel = document.querySelector('[data-market-panel]')
    const bar = document.querySelector('[data-market-slot-bar]')
    const rect = panel?.getBoundingClientRect()
    const barRect = bar?.getBoundingClientRect()
    const controls = [...document.querySelectorAll('[data-market-panel] [data-action], [data-auction-panel] [data-action]')].map(element => {
      const r = element.getBoundingClientRect()
      const action = element.getAttribute('data-action')
      if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= innerHeight) return null
      const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, (r.left + r.right) / 2)), Math.min(innerHeight - 1, Math.max(0, (r.top + r.bottom) / 2)))?.closest('[data-action]')?.getAttribute('data-action') ?? null
      return { action, left: r.left, right: r.right, hit }
    }).filter(Boolean)
    return { panel: rect && { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }, bar: barRect && { left: barRect.left, right: barRect.right }, controls }
  })
  if (auctionLayout) assert.ok(auctionLayout.left >= -1 && auctionLayout.right <= width + 1 && auctionLayout.overflow <= 1, JSON.stringify(auctionLayout))
  assert.ok(marketLayout.panel && marketLayout.panel.left >= -1 && marketLayout.panel.right <= width + 1, JSON.stringify(marketLayout))
  const outside = marketLayout.controls.filter(row => row.left < -1 || row.right > width + 1)
  assert.deepEqual(outside, [], 'new controls must stay inside the viewport')
  report.layout = { auction: auctionLayout, market: marketLayout.panel, bar: marketLayout.bar, controls: marketLayout.controls.length, outside: outside.length }
  report.steps.push({ step: 'new_controls_layout', ok: true, controls: marketLayout.controls.length })

  assert.deepEqual(report.blockedRequests, [], 'The walkthrough must stay on localhost')
  assert.deepEqual(report.pageErrors, [], 'The walkthrough must not raise page errors')
  report.ok = true
} catch (error) {
  report.ok = false
  report.failure = error instanceof Error ? error.stack : String(error)
  try {
    report.failurePanel = await alice?.page.evaluate(() => ({
      market: document.querySelector('[data-market-panel]')?.innerText.slice(0, 1600),
      auction: document.querySelector('[data-auction-panel]')?.innerText.slice(0, 1600),
      errors: [...document.querySelectorAll('[data-market-error], [data-auction-error]')].map(element => element.innerText),
    }))
    await alice?.page.screenshot({ path: dir + '/failure-alice.png' })
  } catch {}
  process.exitCode = 1
} finally {
  report.finishedAt = new Date().toISOString()
  writeFileSync(dir + '/report.json', JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
}

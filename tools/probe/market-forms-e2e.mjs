/**
 * Barter offers, wanted orders and my-offer management through the real MarketPanel UI.
 * Two isolated browser contexts talk to one local contract mock.
 * Run: node tools/probe/market-forms-e2e.mjs (MARKET_FORMS_URL defaults to http://127.0.0.1:5410/)
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.MARKET_FORMS_URL ?? 'http://127.0.0.1:5410/'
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
const dir = process.env.MF_OUT ?? 'shots/market-forms-audit'
const touch = process.env.MF_TOUCH === '1'
const viewportWidth = Number(process.env.MF_WIDTH ?? 1440)
const viewportHeight = Number(process.env.MF_HEIGHT ?? 1000)
const mobileWidth = Number(process.env.MF_MOBILE_WIDTH ?? 390)
const mobileHeight = Number(process.env.MF_MOBILE_HEIGHT ?? 844)
mkdirSync(dir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const suffix = Date.now().toString(36).slice(-6)
const password = 'Market-Forms-Only-2026'
const names = [...randomBytes(4)].map(n => String.fromCharCode(97 + n % 26)).join('')
const report = { startedAt: new Date().toISOString(), url,
  touch: { enabled: touch, viewport: { width: viewportWidth, height: viewportHeight },
    mobile: { width: mobileWidth, height: mobileHeight }, clicks: touch ? 'touchscreen.tap' : 'mouse',
    selects: 'CDP select (native picker not simulated)' },
  steps: [], screenshots: [], pageErrors: [], consoleErrors: [], blockedRequests: [] }
const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars'] })

const action = name => `[data-action="${name}"]`
const idle = '[data-market-panel][aria-busy=false]'
const form = '[data-onboarding] [data-character-panel]'

async function makePage(label, username) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width: viewportWidth, height: viewportHeight, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 3 : 1 })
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
  const press = async name => {
    const selector = action(name) + ':not([disabled])'
    await page.waitForSelector(selector, { visible: true })
    await page.click(selector)
  }
  const submit = async (button, path, draft) => {
    const [response] = await Promise.all([
      page.waitForResponse(result => new URL(result.url()).pathname === '/api/xianxia' + path && result.request().method() === 'POST'),
      press(button),
    ])
    const payload = await response.json()
    assert.ok(response.ok(), path + ': ' + payload.message)
    if (draft) assert.deepEqual(JSON.parse(response.request().postData()), draft, path)
    return payload.data
  }
  const setNumber = async (selector, value) => page.$eval(selector, (el, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(el, String(next))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  const settle = async () => {
    await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('aria-busy') === 'false', {}, idle)
    await sleep(100)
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
  const heroName = label.slice(0, 1) + 'a' + names
  const picks = {}
  await page.type(action('character-name'), heroName)
  for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
    const selector = form + ' ' + action('character-' + field)
    await page.waitForSelector(selector)
    const value = await page.$eval(selector, element => [...element.options].find(option => option.value && !option.disabled)?.value)
    assert.ok(value, 'choice for ' + field)
    await page.select(selector, value)
    picks[field] = value
  }
  await page.waitForSelector(form + ' ' + action('character-create') + ':not([disabled])')
  const draft = {
    name: heroName, gender: picks.gender, personality: picks.personality,
    skill_template_id: Number(picks.skill), item_ids: [Number(picks['item-1']), Number(picks['item-2'])],
  }
  await submit('character-create', '/adventurers/create', draft)
  await page.waitForSelector(action('skip-first-night'), { visible: true, timeout: 120000 })
  await page.click(action('skip-first-night'))
  await page.waitForSelector(action('open-status'), { visible: true, timeout: 60000 })
  await page.waitForSelector('[data-first-night-stage]', { hidden: true })
  const roster = await get('/main-adventurer')
  const hero = roster.candidates.find(candidate => candidate.name === heroName)
  assert.ok(hero)
  return { context, page, api, get, press, submit, setNumber, settle, shot, hero, heroName }
}

async function openMarket(page) {
  await page.waitForSelector(action('toggle-hall-menu'), { visible: true })
  if (!(await page.$('.hall-menu'))) await page.click(action('toggle-hall-menu'))
  await page.waitForSelector('.hall-menu [data-scene=town]')
  await page.click('.hall-menu [data-scene=town]')
  await page.waitForFunction(() => window.__tavern.currentScene() === 'town' && !document.querySelector('.scene-fade.on'))
  await page.waitForSelector(action('open-market') + ':not([disabled])')
  await page.click(action('open-market'))
  await page.waitForSelector(idle)
}

async function grant(page, item) {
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
const warehouseRow = async (page, id, name) => {
  const detail = await page.evaluate(async id => {
    const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
    const response = await fetch('/api/xianxia/' + id + '?fresh=1', { headers: { Authorization: 'Bearer ' + (session?.token ?? '') } })
    return response.json()
  }, id)
  return detail.data.warehouse.find(row => row.name === name)
}

try {
  const alice = await makePage('Aseller', 'mkt_sell_' + suffix)
  const bob = await makePage('Bbuyer', 'mkt_buy_' + suffix)
  report.accounts = { alice: alice.heroName, bob: bob.heroName }
  const jade = await grant(alice.page, { name: '青玉', type: 'material', rarity: 'common', desc: '温润的青玉。', quantity: 2 })
  const stone = await grant(bob.page, { name: '赤石', type: 'material', rarity: 'common', desc: '赤色的矿石。', quantity: 2 })
  const tea = await grant(alice.page, { name: '灵茶', type: 'material', rarity: 'common', desc: '一盏灵茶。', quantity: 1 })

  // A lists 2 jade for barter through the Sell tab.
  await openMarket(alice.page)
  await alice.press('market-tab-sell')
  await alice.page.waitForSelector(idle + ' ' + action('market-barter-item'))
  await alice.page.select(action('market-barter-item'), String(jade.id))
  await alice.setNumber(action('market-barter-quantity'), 2)
  await alice.press('market-barter')
  await alice.page.waitForSelector(action('market-barter-note'))
  await alice.page.type(action('market-barter-note'), '想换赤石')
  const listing = await alice.submit('market-barter-confirm', '/market/listings', {
    adventurer_id: alice.hero.id, warehouse_item_id: jade.id, listing_type: 'barter', quantity: 2, want_note: '想换赤石',
  })
  await alice.settle()
  assert.equal(listing.listing_type, 'barter')
  assert.equal(listing.seller_fee_paid, 2)
  await alice.shot('01-barter-listed')
  report.steps.push({ step: 'barter_listing_ui', ok: true, listing: listing.id })

  // B finds the barter listing on Browse and submits an equal-rarity offer.
  await openMarket(bob.page)
  const listingRow = `[data-market-listing][data-listing-id="${listing.id}"]`
  await bob.page.waitForSelector(listingRow)
  await bob.page.click(listingRow + ' ' + action('market-offer'))
  await bob.page.waitForSelector(action('market-offer-item'))
  await bob.page.select(action('market-offer-item'), String(stone.id))
  await bob.setNumber(action('market-offer-quantity'), 2)
  const offer = await bob.submit('market-offer-confirm', `/market/listings/${listing.id}/offers`, {
    adventurer_id: bob.hero.id, offered_warehouse_item_id: stone.id, quantity: 2,
  })
  await bob.settle()
  assert.equal(offer.status, 'pending')
  assert.equal(offer.offered_item_name, '赤石')
  await bob.shot('02-barter-offer-sent')
  report.steps.push({ step: 'barter_offer_ui', ok: true, offer: offer.id })

  // A opens My market -> View offers -> accept the trade.
  await alice.press('market-tab-my')
  const myListing = `[data-market-my-listing][data-listing-id="${listing.id}"]`
  await alice.page.waitForSelector(myListing)
  await alice.page.click(myListing + ' ' + action('market-listing-offers'))
  await alice.page.waitForSelector(`[data-market-offer-row][data-offer-id="${offer.id}"]`)
  await alice.page.click(action('market-offer-accept'))
  await alice.page.waitForSelector(action('market-offer-decision-confirm'))
  await alice.submit('market-offer-decision-confirm', `/market/listings/${listing.id}/offers/${offer.id}/accept`)
  await alice.settle()
  const aAfter = await alice.get(`/${alice.hero.id}?fresh=1`)
  const bAfter = await bob.get(`/${bob.hero.id}?fresh=1`)
  assert.equal(aAfter.warehouse.find(row => row.name === '赤石').quantity, 2)
  assert.equal(bAfter.warehouse.find(row => row.name === '青玉').quantity, 2)
  assert.equal(aAfter.gold, 118)
  assert.equal(bAfter.gold, 118)
  await alice.shot('03-barter-accepted')
  report.steps.push({ step: 'barter_accept_ui', ok: true, listing: listing.id, offer: offer.id })

  // B posts a wanted order for common items at 20 Copper.
  await bob.press('market-tab-wanted')
  await bob.page.waitForSelector(action('market-order-create'))
  await bob.page.click(action('market-order-create'))
  await bob.page.waitForSelector(action('market-order-price-common'), { visible: true })
  await bob.setNumber(action('market-order-price-common'), 20)
  await bob.page.type(action('market-order-note'), '求一盏灵茶')
  const order = await bob.submit('market-order-create-confirm', '/market/buy-orders', {
    adventurer_id: bob.hero.id, prices: { common: 20 }, note: '求一盏灵茶', keep_open: false,
  })
  await bob.settle()
  assert.equal(order.status, 'active')
  assert.equal(order.prices.common, 20)
  await bob.shot('04-wanted-created')
  report.steps.push({ step: 'wanted_create_ui', ok: true, order: order.id })

  // A finds the wanted order and shows the tea.
  await alice.press('market-tab-wanted')
  const orderRow = `[data-market-buy-order][data-order-id="${order.id}"]`
  await alice.page.waitForSelector(orderRow)
  await alice.page.click(orderRow + ' ' + action('market-order-offer'))
  await alice.page.waitForSelector(action('market-order-item'))
  await alice.page.select(action('market-order-item'), String(tea.id))
  await alice.setNumber(action('market-order-quantity'), 1)
  const showcase = await alice.submit('market-order-offer-confirm', `/market/buy-orders/${order.id}/offers`, {
    adventurer_id: alice.hero.id, warehouse_item_id: tea.id, quantity: 1,
  })
  await alice.settle()
  assert.equal(showcase.status, 'pending')
  await alice.shot('05-wanted-showcase')
  report.steps.push({ step: 'wanted_showcase_ui', ok: true, offer: showcase.id })

  // B accepts the showcase from My market -> wanted order -> View showcases.
  await bob.press('market-tab-my')
  const myOrder = `[data-market-my-order][data-order-id="${order.id}"]`
  await bob.page.waitForSelector(myOrder)
  await bob.page.click(myOrder + ' ' + action('market-order-offers'))
  await bob.page.waitForSelector(`[data-market-offer-row][data-offer-id="${showcase.id}"]`)
  await bob.page.click(action('market-offer-accept'))
  await bob.page.waitForSelector(action('market-offer-decision-confirm'))
  const receipt = await bob.submit('market-offer-decision-confirm', `/market/buy-orders/${order.id}/offers/${showcase.id}/accept`)
  await bob.settle()
  assert.equal(receipt.price_paid, 20)
  assert.equal(receipt.seller_income, 16)
  assert.equal(receipt.buy_order_status, 'completed')
  const aPaid = await alice.get(`/${alice.hero.id}?fresh=1`)
  const bPaid = await bob.get(`/${bob.hero.id}?fresh=1`)
  assert.equal(aPaid.gold, 134)
  assert.equal(bPaid.gold, 98) // 120 − 2 barter fee − 20 wanted price
  assert.equal(bPaid.warehouse.find(row => row.name === '灵茶').quantity, 1)
  await bob.shot('06-wanted-accepted')
  report.steps.push({ step: 'wanted_accept_ui', ok: true, order: order.id, offer: showcase.id })

  // B cancels a pending barter offer from My market. Seed a fresh tea because the first one was sold.
  const tea2 = await grant(alice.page, { name: '灵茶', type: 'material', rarity: 'common', desc: '又一份灵茶。', quantity: 1 })
  await alice.press('market-tab-sell')
  await alice.press('market-refresh')
  await alice.settle()
  await alice.page.waitForSelector(`${idle} option[data-market-warehouse-item="${tea2.id}"]`)
  await alice.page.select(action('market-barter-item'), String(tea2.id))
  await alice.setNumber(action('market-barter-quantity'), 1)
  await alice.press('market-barter')
  const second = await alice.submit('market-barter-confirm', '/market/listings', {
    adventurer_id: alice.hero.id, warehouse_item_id: tea2.id, listing_type: 'barter', quantity: 1,
  })
  await alice.settle()
  const stone2 = await grant(bob.page, { name: '赤石', type: 'material', rarity: 'common', desc: '又一块赤石。', quantity: 1 })
  await bob.press('market-tab-browse')
  await bob.press('market-refresh')
  await bob.settle()
  const secondRow = `[data-market-listing][data-listing-id="${second.id}"]`
  await bob.page.waitForSelector(secondRow)
  await bob.page.click(secondRow + ' ' + action('market-offer'))
  await bob.page.waitForSelector(action('market-offer-item'))
  await bob.page.select(action('market-offer-item'), String(stone2.id))
  await bob.setNumber(action('market-offer-quantity'), 1)
  const cancelOffer = await bob.submit('market-offer-confirm', `/market/listings/${second.id}/offers`, {
    adventurer_id: bob.hero.id, offered_warehouse_item_id: stone2.id, quantity: 1,
  })
  await bob.settle()
  await bob.press('market-tab-my')
  const myOffer = `[data-market-my-offer][data-offer-id="${cancelOffer.id}"]`
  await bob.page.waitForSelector(myOffer)
  await bob.page.click(myOffer + ' ' + action('market-cancel-offer'))
  await bob.submit('market-cancel-offer-confirm', `/market/offers/${cancelOffer.id}/cancel`)
  await bob.settle()
  assert.equal((await bob.get('/market/my-offers')).offers.find(row => row.id === cancelOffer.id).status, 'cancelled')
  await bob.shot('07-my-offer-cancelled')
  report.steps.push({ step: 'my_offer_cancel_ui', ok: true, offer: cancelOffer.id })

  // B posts a second wanted order; A shows an item; B cancels the order and the showcase is rejected.
  await bob.press('market-tab-wanted')
  await bob.page.click(action('market-order-create'))
  await bob.page.waitForSelector(action('market-order-price-common'), { visible: true })
  await bob.setNumber(action('market-order-price-common'), 15)
  const lastOrder = await bob.submit('market-order-create-confirm', '/market/buy-orders', {
    adventurer_id: bob.hero.id, prices: { common: 15 }, keep_open: false,
  })
  await bob.settle()
  await alice.press('market-tab-wanted')
  const lastRow = `[data-market-buy-order][data-order-id="${lastOrder.id}"]`
  await alice.page.waitForSelector(lastRow)
  await alice.page.click(lastRow + ' ' + action('market-order-offer'))
  await alice.page.waitForSelector(action('market-order-item'))
  const stoneA = await warehouseRow(alice.page, alice.hero.id, '赤石')
  await alice.page.select(action('market-order-item'), String(stoneA.id))
  const rejected = await alice.submit('market-order-offer-confirm', `/market/buy-orders/${lastOrder.id}/offers`, {
    adventurer_id: alice.hero.id, warehouse_item_id: stoneA.id, quantity: 1,
  })
  await alice.settle()
  await bob.press('market-tab-my')
  const lastOrderRow = `[data-market-my-order][data-order-id="${lastOrder.id}"]`
  await bob.page.waitForSelector(lastOrderRow)
  await bob.page.click(lastOrderRow + ' ' + action('market-order-cancel'))
  await bob.submit('market-order-cancel-confirm', `/market/buy-orders/${lastOrder.id}/cancel`)
  await bob.settle()
  assert.equal((await alice.get('/market/my-buy-offers')).offers.find(row => row.id === rejected.id).status, 'rejected')
  assert.equal((await bob.get('/market/my-buy-orders')).active.length, 0)
  await bob.shot('08-order-cancelled')
  report.steps.push({ step: 'my_order_cancel_ui', ok: true, order: lastOrder.id, offer: rejected.id })

  // Narrow phone audit: 390×844, real touch input, panel fit and hit-testing.
  await bob.shot('09-before-mobile')
  assert.ok(await bob.page.$('[data-market-panel]'), 'market panel is still open before the phone viewport')
  const mobile = bob.page
  await mobile.setViewport({ width: mobileWidth, height: mobileHeight, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 3 : 1 })
  await sleep(400)
  const layout = await mobile.evaluate(() => {
    const w = innerWidth, h = innerHeight
    const panel = document.querySelector('[data-market-panel]')
    const rect = panel?.getBoundingClientRect()
    const controls = [...document.querySelectorAll('[data-market-panel] [data-action]')]
      .map(element => {
        const r = element.getBoundingClientRect()
        const action = element.getAttribute('data-action')
        if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= h) return null
        const cx = Math.min(w - 1, Math.max(0, (r.left + r.right) / 2))
        const cy = Math.min(h - 1, Math.max(0, (r.top + r.bottom) / 2))
        const hit = document.elementFromPoint(cx, cy)?.closest('[data-action]')?.getAttribute('data-action') ?? null
        return { action, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, hit }
      })
      .filter(Boolean)
    return {
      width: w, height: h,
      panel: rect && { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, overflow: panel.scrollWidth - panel.clientWidth },
      documentOverflow: document.documentElement.scrollWidth - w,
      controls,
    }
  })
  assert.equal(layout.width, mobileWidth)
  assert.equal(layout.height, mobileHeight)
  assert.ok(layout.panel && layout.panel.left >= -1 && layout.panel.right <= mobileWidth + 1 && layout.panel.top >= -1 && layout.panel.bottom <= mobileHeight + 1, JSON.stringify(layout))
  assert.ok(layout.panel.overflow <= 1 && layout.documentOverflow <= 1, JSON.stringify(layout))
  const outside = layout.controls.filter(c => c.left < -1 || c.right > mobileWidth + 1)
  const covered = layout.controls.filter(c => c.hit !== c.action && !(c.action === 'close-market' && c.hit === null))
  assert.deepEqual(outside, [], 'market controls must stay inside ' + mobileWidth + 'px')
  assert.deepEqual(covered, [], 'visible market controls must be hit-testable, not covered')
  assert.ok(layout.controls.length >= 4)
  await mobile.screenshot({ path: dir + '/09-mobile-market-my.png' })
  report.mobileLayout = { panel: layout.panel, controls: layout.controls.length, outside: outside.length, covered: covered.length }

  // Touch through Browse -> barter offer and refresh, then close to Fieldbook.
  await mobile.click(action('market-tab-browse'))
  await mobile.click(action('market-refresh'))
  await mobile.waitForSelector(idle)
  const touchOffer = '[data-market-listing][data-listing-type="barter"] [data-action="market-offer"]'
  await mobile.waitForSelector(touchOffer)
  await mobile.$eval(touchOffer, element => element.scrollIntoView({ block: 'center' }))
  await mobile.click(touchOffer)
  await mobile.waitForSelector(action('market-offer-confirm'), { visible: true })
  const confirmRect = await mobile.$eval(action('market-offer-confirm'), element => element.getBoundingClientRect().toJSON())
  assert.ok(confirmRect.right <= mobileWidth + 1 && confirmRect.left >= -1 && confirmRect.width > 100)
  await mobile.screenshot({ path: dir + '/10-mobile-market-offer.png' })
  await mobile.click(action('market-back'))
  await mobile.click(action('close-market'))
  await mobile.waitForSelector('[data-market-panel]', { hidden: true })
  const fieldbook = await mobile.evaluate(() => {
    const buttons = [...document.querySelectorAll('.fieldbook button')].map(element => {
      const r = element.getBoundingClientRect()
      return { action: element.getAttribute('data-action'), left: r.left, right: r.right, width: r.width, height: r.height }
    })
    return { overflow: document.documentElement.scrollWidth - innerWidth, buttons }
  })
  const fieldbookActions = fieldbook.buttons.map(b => b.action)
  assert.ok(fieldbook.overflow <= 1 && fieldbook.buttons.length >= 3, JSON.stringify(fieldbook))
  for (const required of ['open-status', 'open-inventory', 'open-journal']) assert.ok(fieldbookActions.includes(required), required)
  assert.ok(fieldbook.buttons.every(b => b.left >= -1 && b.right <= mobileWidth + 1 && b.width > 60 && b.height >= 38), JSON.stringify(fieldbook))
  await mobile.click(action('open-status'))
  await mobile.waitForSelector('[data-player-status][aria-busy=false]', { visible: true })
  await mobile.screenshot({ path: dir + '/11-mobile-fieldbook-status.png' })
  await mobile.click('[data-action=close-adventure-desk]')
  report.steps.push({ step: 'mobile_market_and_fieldbook', ok: true, controls: layout.controls.length })
  report.mobileFieldbook = fieldbook

  assert.deepEqual(report.blockedRequests, [], 'The walkthrough must stay on localhost')
  assert.deepEqual(report.pageErrors, [], 'The walkthrough must not raise page errors')
  report.ok = true
} catch (error) {
  report.ok = false
  report.failure = error instanceof Error ? error.stack : String(error)
  try {
    report.failurePanel = await bob.page.evaluate(() => ({
      tab: document.querySelector('[data-market-panel]')?.getAttribute('data-market-tab'),
      busy: document.querySelector('[data-market-panel]')?.getAttribute('aria-busy'),
      disabled: [...document.querySelectorAll('[data-action^="market-tab-"]')].map(el => [el.getAttribute('data-action'), el.disabled]),
      text: document.querySelector('[data-market-panel]')?.innerText.slice(0, 1200),
    }))
    await bob.page.screenshot({ path: dir + '/failure-bob.png' })
  } catch {}
  process.exitCode = 1
} finally {
  report.finishedAt = new Date().toISOString()
  writeFileSync(dir + '/report.json', JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
}

/**
 * New-player, journal, market and isolation walkthrough against the local contract mock.
 * No browser extension, production account, or non-loopback server is allowed.
 * Run: node tools/probe/new-player-e2e.mjs (NEW_PLAYER_URL defaults to http://127.0.0.1:5410/)
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.NEW_PLAYER_URL ?? 'http://127.0.0.1:5410/'
const base = new URL(url)
const localHosts = ['127.0.0.1', 'localhost']
assert.ok(base.protocol === 'http:' && localHosts.includes(base.hostname) && !base.username && !base.password, 'Only local isolated servers')
// Both Vite proxy routes must identify the contract mock before any credentials are entered.
for (const [path, status] of [['/api/auth/registration-config', 200], ['/api/xianxia/main-adventurer', 401]]) {
  const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(response.headers.get('x-xianxia-mock'), 'contract', `Refusing non-mock proxy: ${path}`)
  assert.equal(response.status, status, `Check the isolated mock and disable any proxy token: ${path}`)
  await response.body?.cancel()
}

const chromePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const dir = process.env.NP_OUT ?? 'shots/new-player-audit'
const touch = process.env.NP_TOUCH === '1'
const viewportWidth = Number(process.env.NP_WIDTH ?? 1440)
const viewportHeight = Number(process.env.NP_HEIGHT ?? 1000)
const mobileWidth = Number(process.env.NP_MOBILE_WIDTH ?? 390)
const mobileHeight = Number(process.env.NP_MOBILE_HEIGHT ?? 844)
mkdirSync(dir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const suffix = Date.now().toString(36).slice(-6)
const username = 'audit_' + suffix
const username2 = 'empty_' + suffix
const password = 'Walkthrough-Only-2026'
const makeName = prefix => prefix + [...randomBytes(5)].map(n => String.fromCharCode(97 + n % 26)).join('')
const heroName = makeName('Qa')
const heroName2 = makeName('Qm')
const report = { startedAt: new Date().toISOString(), url, username, username2, heroName, heroName2,
  touch: { enabled: touch, viewport: { width: viewportWidth, height: viewportHeight },
    mobile: { width: mobileWidth, height: mobileHeight }, clicks: touch ? 'touchscreen.tap' : 'mouse',
    selects: 'CDP select (native picker not simulated)' },
  steps: [], screenshots: [], pageErrors: [], consoleErrors: [], blockedRequests: [] }
const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars'] })
const page = await browser.newPage()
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
page.on('pageerror', error => report.pageErrors.push(error.message))
page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()) })
await page.setRequestInterception(true)
page.on('request', request => {
  const target = new URL(request.url())
  if (target.hostname && !localHosts.includes(target.hostname)) {
    report.blockedRequests.push(request.url())
    void request.abort().catch(() => {})
  } else void request.continue().catch(() => {})
})
const shot = async name => { const file = dir + '/' + name + '.png'; await page.screenshot({ path: file }); report.screenshots.push(file) }
const text = () => page.evaluate(() => document.body.innerText)
const action = name => `[data-action="${name}"]`
const clickText = async (needle, selector = 'button') => {
  const ok = await page.evaluate(({ needle, selector }) => {
    const el = [...document.querySelectorAll(selector)].find(node => node.innerText.trim().includes(needle) && !node.disabled)
    if (!el) return false
    el.click()
    return true
  }, { needle, selector })
  assert.ok(ok, 'enabled control: ' + needle)
}
const token = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')?.token ?? null)
const api = (path, init = {}) => page.evaluate(async ({ path, init }) => {
  const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
  const response = await fetch('/api/xianxia' + path, { ...init, headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.token ?? ''), ...(init.headers ?? {}) } })
  return { status: response.status, body: await response.json() }
}, { path, init })
const press = async name => {
  const selector = action(name) + ':not([disabled])'
  await page.waitForSelector(selector, { visible: true })
  await page.click(selector)
}
const get = async path => {
  const result = await api(path)
  assert.equal(result.status, 200, path + ': ' + result.body.message)
  return result.body.data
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
const form = '[data-onboarding] [data-character-panel]'
async function chooseStarter(name) {
  await page.waitForSelector(form + ' ' + action('character-name'), { visible: true })
  await page.waitForFunction(() => ['gender', 'personality', 'skill', 'item-1', 'item-2'].every(field => {
    const select = document.querySelector(`[data-action="character-${field}"]`)
    return select && [...select.options].some(option => option.value && !option.disabled)
  }))
  assert.equal(await page.$eval(action('character-create'), element => element.disabled), true, 'direct creation waits for every required choice')
  await page.type(action('character-name'), name)
  const picks = {}
  for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
    const selector = form + ' ' + action('character-' + field)
    assert.equal(await page.$eval(selector, element => element.value), '', `${field} must be explicit`)
    const value = await page.$eval(selector, element => [...element.options].find(option => option.value && !option.disabled)?.value)
    assert.ok(value, `Missing choice for ${field}`)
    await page.select(selector, value)
    picks[field] = value
  }
  const itemIds = [Number(picks['item-1']), Number(picks['item-2'])]
  assert.notEqual(itemIds[0], itemIds[1], 'Starter items must be different')
  await page.waitForFunction(() => {
    const preview = document.querySelector('[data-character-preview]')
    return preview && ['ready', 'unavailable'].includes(preview.getAttribute('data-preview-state'))
  }, { timeout: 20000 })
  const previewState = await page.$eval('[data-character-preview]', element => element.getAttribute('data-preview-state'))
  report.previewState = previewState
  assert.ok(['ready', 'unavailable'].includes(previewState), 'The preview must leave its empty state after name and gender')
  if (previewState === 'ready') assert.ok(await page.$('[data-character-preview] canvas'))
  await page.waitForSelector(form + ' ' + action('character-create') + ':not([disabled])')
  return { name, gender: picks.gender, personality: picks.personality, skill_template_id: Number(picks.skill), item_ids: itemIds }
}
const expectEmptyAccount = async () => {
  await page.waitForSelector(form + ' ' + action('character-name'), { visible: true, timeout: 120000 })
  assert.equal(await page.$('[data-first-night-stage], [data-adventure-desk]'), null)
  assert.deepEqual((await get('/main-adventurer')).candidates, [])
  assert.equal(await page.$eval(action('character-create'), element => element.disabled), true)
}
const closeDesk = async () => {
  if (await page.$('[data-adventure-desk]')) {
    await press('close-adventure-desk')
    await page.waitForSelector('[data-adventure-desk]', { hidden: true })
  }
}
const openDesk = async tab => {
  await press('open-' + tab)
  await page.waitForSelector(`[data-adventure-desk][data-desk-tab="${tab}"]`, { visible: true })
  await page.waitForSelector('[data-adventure-desk]:not(.slide-enter-active)')
}
const openLogFromHall = async () => {
  await openDesk('journal')
  await page.waitForSelector('[data-action=journal-list]')
}
const player = id => get(`/${id}?fresh=1`)
const quantityOf = (rows, name) => (rows ?? []).filter(row => row.name === name).reduce((total, row) => total + (row.quantity ?? 1), 0)
async function checkInventory(id, gold, spiritSand) {
  const root = `[data-desk-tab=inventory] [data-inventory][data-player-id="${id}"][aria-busy=false]`
  await page.waitForSelector(root)
  const state = await player(id)
  assert.equal(state.id, id)
  assert.equal(state.gold, gold)
  assert.equal(await page.$eval(root + ' [data-player-gold]', element => element.dataset.playerGold), String(gold))
  const groups = [['carried', state.equipment ?? []], ['warehouse', state.warehouse ?? []]]
  for (const [section, rows] of groups) {
    const expected = rows.map(row => [row.id, row.name, row.quantity ?? 1]).sort((a, b) => a[0] - b[0])
    const actual = (await page.$$eval(`${root} [data-inventory-section=${section}] [data-inventory-item]`, elements => elements.map(element => [Number(element.dataset.itemId), element.dataset.itemName, Number(element.dataset.quantity)]))).sort((a, b) => a[0] - b[0])
    assert.deepEqual(actual, expected, section)
  }
  assert.equal((state.equipment ?? []).length, 2, 'The two selected starter items stay carried')
  assert.equal(quantityOf(state.warehouse, '灵砂'), spiritSand, 'Warehouse must contain the server-settled spirit sand')
  return state
}
async function testMarket(id, gold, spiritSand) {
  await press('toggle-hall-menu')
  await page.waitForSelector('.hall-menu [data-scene=town]')
  await page.click('.hall-menu [data-scene=town]')
  await page.waitForFunction(() => window.__tavern.currentScene() === 'town' && !document.querySelector('.scene-fade.on'))
  await press('open-market')
  const idle = '[data-market-panel][aria-busy=false]'
  const balance = amount => page.waitForSelector(`${idle} [data-market-balance="${amount}"]`)
  await balance(gold)
  const board = await get('/market/listings')
  const seed = board.items.find(row => row.seller_adventurer_id === 1001 && row.item_name === '灵砂' && row.listing_type === 'sell')
  assert.ok(seed && seed.quantity > 2, 'Run against a fresh isolated mock with the seeded spirit-sand listing')
  const listing = `[data-market-listing][data-listing-id="${seed.id}"]`
  await page.click(listing + ' ' + action('market-buy'))
  await page.waitForSelector(action('market-buy-quantity'))
  await setNumber(action('market-buy-quantity'), 2)
  const expectedPaid = seed.price * 2 / seed.quantity
  const buy = await submit('market-buy-confirm', `/market/listings/${seed.id}/buy`, { adventurer_id: id, quantity: 2 })
  assert.equal(buy.quantity_bought, 2)
  assert.equal(buy.price_paid, expectedPaid)
  assert.equal(buy.listing_remaining_quantity, seed.quantity - 2)
  const paid = gold - expectedPaid
  await balance(paid)
  await page.waitForFunction((selector, remaining) => document.querySelector(selector)?.innerText.includes('×' + remaining), {}, listing, seed.quantity - 2)
  const afterBuy = await player(id)
  assert.equal(quantityOf(afterBuy.warehouse, '灵砂'), spiritSand + 2)
  const stack = (afterBuy.warehouse ?? []).find(row => row.name === '灵砂' && (row.quantity ?? 0) >= 2)
  assert.ok(stack, 'The purchased stack must be available for the sell selector')
  await shot('market-partial-purchase')
  await press('market-tab-sell')
  const stock = quantity => page.waitForSelector(`${idle} option[data-market-warehouse-item="${stack.id}"][data-quantity="${quantity}"]`)
  await stock(stack.quantity)
  await page.select(action('market-sell-item'), String(stack.id))
  await page.waitForSelector(action('market-sell-quantity'))
  await setNumber(action('market-sell-quantity'), 2)
  const range = board.sell_price_range?.[seed.rarity] ?? { min: 10, max: 50 }
  const sellPrice = range.min * 2
  await setNumber(action('market-sell-price'), sellPrice)
  await press('market-sell')
  const sell = await submit('market-sell-confirm', '/market/listings', { adventurer_id: id, warehouse_item_id: stack.id, listing_type: 'sell', quantity: 2, price: sellPrice })
  assert.equal(sell.quantity, 2)
  await stock(stack.quantity - 2)
  await balance(paid)
  assert.equal(quantityOf((await player(id)).warehouse, '灵砂'), spiritSand)
  await press('market-tab-my')
  const own = `[data-market-my-listing][data-listing-id="${sell.id}"]`
  await page.waitForSelector(own)
  assert.match(await page.$eval(own, element => element.innerText), /灵砂/)
  await shot('market-own-listing')
  await page.click(own + ' ' + action('market-cancel'))
  const receipt = await submit('market-cancel-confirm', `/market/listings/${sell.id}/cancel`)
  assert.equal(receipt.listing_id, sell.id)
  await page.waitForSelector(`${idle} [data-market-my-history][data-listing-id="${sell.id}"]`)
  assert.equal(await page.$(own), null)
  const mine = await get('/market/my')
  assert.ok(!mine.active.some(row => row.id === sell.id))
  assert.ok(mine.history.some(row => row.id === sell.id && row.status === 'cancelled'))
  await balance(paid)
  await press('market-inventory')
  await checkInventory(id, paid, spiritSand + 2)
  await shot('market-withdrawn-inventory')
  report.steps.push({ step: 'market_partial_buy_list_withdraw', ok: true, bought: buy.quantity_bought, paid: buy.price_paid, listing: sell.id })
  return { gold: paid, spiritSand: spiritSand + 2 }
}
async function departSolo() {
  const states = []
  let dispatched = false
  for (let i = 0; i < 600; i += 1) {
    const snapshot = await page.evaluate(() => ({ status: document.querySelector('[data-action=explore-ticket]')?.getAttribute('data-status') ?? null, dispatched: !document.querySelector('[data-action=explore-ticket]') && !!document.querySelector('[data-action=explore-journal]') }))
    if (snapshot.status && states.at(-1) !== snapshot.status) states.push(snapshot.status)
    if (states.length && snapshot.dispatched) { dispatched = true; break }
    await sleep(25)
  }
  assert.ok(states.length > 0, 'The queued ticket was shown')
  assert.ok(dispatched, 'The ticket disappeared after server dispatch and the UI asked for the journal')
  return states
}
async function completeJournal() {
  await page.click(action('explore-journal'))
  await page.waitForSelector('[data-action=journal-list]')
  await page.waitForSelector('[data-action=journal-open-log]', { timeout: 15000 })
  const logId = Number(await page.$eval('[data-action=journal-open-log]', element => element.getAttribute('data-log-id')))
  assert.ok(Number.isSafeInteger(logId) && logId > 0)
  await page.click('[data-action=journal-open-log]')
  await page.waitForSelector('[data-action=journal-detail]')
  for (let i = 0; i < 60; i += 1) {
    const status = await page.$eval('[data-action=journal-detail] .status', element => element.getAttribute('data-status'))
    if (status === 'completed') return logId
    await sleep(250)
    await page.evaluate(() => { const refresh = document.querySelector('[data-action=journal-refresh]'); if (refresh && !refresh.disabled) refresh.click() })
  }
  throw new Error('journal never reached completed')
}
const signOut = async () => {
  await page.waitForSelector(action('toggle-hall-menu'), { visible: true })
  if (!(await page.$('.hall-menu'))) await page.click(action('toggle-hall-menu'))
  await page.waitForSelector('.hall-menu')
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }), clickText('Sign out', '.menu-link')])
  await page.waitForSelector('.poster-actions .quiet')
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.poster-actions .quiet', { timeout: 30000 })
  assert.match(await text(), /I already keep a tavern/)
  await shot('01-entry')
  await page.click('[data-action=open-signup]')
  await page.type('form input[autocomplete=username]', username)
  await page.type('form input[type=password]', password)
  await page.type('form input[placeholder="how others see you"]', 'Audit Player')
  await page.click('form button[type=submit]')
  await page.waitForSelector(form, { visible: true, timeout: 120000 })
  assert.ok(await token(), 'registration should persist a session token in this tab')
  assert.equal(await page.$('[data-action=skip-first-night], [data-action=desk-create-first], [data-first-night-stage]'), null, 'A fresh account is enrolled before any story or desk shortcut')
  report.steps.push({ step: 'signup_auto_opens_character_panel', ok: true, account: username })
  await shot('02-onboarding-character-panel')
  const draft = await chooseStarter(heroName)
  await shot('03-character-ready')
  await submit('character-create', '/adventurers/create', draft)
  await page.waitForSelector(action('skip-first-night'), { visible: true, timeout: 120000 })
  assert.equal(await page.$('[data-onboarding]'), null, 'Enrollment closes after server-confirmed direct creation')
  report.steps.push({ step: 'explicit_choices_direct_create', ok: true, name: heroName })
  await shot('04-first-night')
  await page.click(action('skip-first-night'))
  await page.waitForSelector(action('open-status'), { visible: true, timeout: 60000 })
  await page.waitForSelector('[data-first-night-stage]', { hidden: true })
  report.steps.push({ step: 'skip_first_night_to_hall', ok: true })
  await shot('05-hall')
  const roster = await get('/main-adventurer')
  const hero = roster.candidates.find(candidate => candidate.name === heroName)
  assert.ok(hero, 'new character appears in the account roster')
  report.heroId = hero.id
  const accountId = await page.evaluate(() => JSON.parse(sessionStorage.getItem('xianxia.session')).user.id)
  const initial = await player(hero.id)
  assert.equal(initial.owner_id, accountId)
  assert.equal(initial.name, heroName)
  assert.equal(initial.gold, 120)
  assert.equal((initial.equipment ?? []).length, 2)
  const sandBefore = quantityOf(initial.warehouse, '灵砂')
  assert.equal(sandBefore, 0)
  await openDesk('status')
  const statusRoot = `[data-desk-tab=status] [data-player-status][data-player-id="${hero.id}"][aria-busy=false]`
  await page.waitForSelector(statusRoot)
  assert.equal(await page.$eval(statusRoot + ' [data-player-name]', element => element.textContent.trim()), heroName)
  assert.equal(Number(await page.$eval(statusRoot + ' [data-player-gold]', element => element.dataset.playerGold)), initial.gold)
  assert.equal(Number(await page.$eval(statusRoot + ' [data-player-hp]', element => element.dataset.playerHp)), initial.hp)
  assert.equal(Number(await page.$eval(statusRoot + ' [data-player-skill]', element => element.dataset.playerSkill)), initial.skills[0].id)
  await shot('06-status')
  report.steps.push({ step: 'persistent_open_status', ok: true })
  await closeDesk()
  await openDesk('inventory')
  await checkInventory(hero.id, initial.gold, sandBefore)
  await shot('07-inventory')
  report.steps.push({ step: 'persistent_open_inventory', ok: true })
  await closeDesk()
  await openLogFromHall()
  assert.match(await page.$eval('[data-action=journal-list]', element => element.innerText), /No entries yet/i)
  await shot('08-journal-empty')
  report.steps.push({ step: 'persistent_open_journal', ok: true })
  await closeDesk()
  await press('toggle-hall-menu')
  await page.waitForSelector('.hall-menu')
  await page.click('.hall-menu ' + action('open-adventure-desk'))
  await page.waitForSelector('[data-adventure-desk][data-desk-tab=adventure]:not(.slide-enter-active) [data-action=explore-start]:enabled')
  assert.ok(await page.$eval(action('explore-dungeon'), select => select.options.length > 0 && !!select.value))
  await page.click(action('desk-tab-commissions'))
  const boardResponse = await api('/commissions')
  assert.equal(boardResponse.status, 200)
  assert.equal(boardResponse.body.data.contribution, 0)
  const openItems = Object.values(boardResponse.body.data.open).flat()
  assert.ok(openItems.length > 0)
  assert.ok(openItems.every(item => item.can_accept === false), 'A fresh account cannot afford a commission yet')
  await page.waitForFunction(() => document.querySelector('[data-desk-pane=commissions]')?.innerText.includes('Contribution 0'), { timeout: 20000, polling: 100 })
  assert.match(await page.$eval('[data-desk-pane=commissions]', element => element.innerText), /Locked/)
  report.steps.push({ step: 'zero_contribution_commission_board', ok: true, locked: openItems.length })
  await page.click(action('desk-tab-adventure'))
  await page.waitForSelector(action('explore-start') + ':not([disabled])')
  await press('explore-start')
  const states = await departSolo()
  report.steps.push({ step: 'solo_expedition', ok: true, states })
  await shot('09-after-departure')
  const logId = await completeJournal()
  report.logId = logId
  await page.click('[data-action=journal-settlement] > summary')
  const detailText = await page.$eval('[data-action=journal-detail]', element => element.innerText)
  assert.match(detailText, new RegExp(heroName))
  assert.match(detailText, /YOUR SETTLEMENT/i)
  assert.match(detailText, /Returned/i)
  assert.match(detailText, /灵砂/)
  const log = await get('/logs/' + logId)
  const settlement = (log.full_log?.member_updates ?? []).find(member => (member.id ?? member.adventurer_id) === hero.id)
  assert.ok(settlement, 'The completed journal includes a settlement for this character')
  const sandReward = settlement.new_equipments?.['灵砂']
  assert.ok(sandReward, 'The settlement explicitly awards spirit sand')
  const sandRewardQty = sandReward.quantity ?? 1
  assert.ok(sandRewardQty > 0)
  const afterAdventure = await player(hero.id)
  if (typeof settlement.gold_change === 'number') assert.equal(afterAdventure.gold, initial.gold + settlement.gold_change)
  assert.equal(quantityOf(afterAdventure.warehouse, '灵砂'), sandBefore + sandRewardQty)
  await shot('10-journal-detail')
  await closeDesk()
  await openDesk('inventory')
  await checkInventory(hero.id, afterAdventure.gold, sandBefore + sandRewardQty)
  await shot('11-settlement-inventory')
  report.steps.push({ step: 'settlement_spirit_sand_in_warehouse', ok: true, quantity: sandRewardQty })
  await closeDesk()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector(action('open-status'), { visible: true, timeout: 120000 })
  await openLogFromHall()
  await page.waitForSelector(`[data-action=journal-open-log][data-log-id="${logId}"]`)
  await page.click(`[data-action=journal-open-log][data-log-id="${logId}"]`)
  await page.waitForSelector(`[data-action=journal-detail][data-log-id="${logId}"]`)
  report.steps.push({ step: 'reload_keeps_session_and_journal', ok: true, logId })
  await shot('12-journal-after-reload')
  await closeDesk()
  await testMarket(hero.id, afterAdventure.gold, sandBefore + sandRewardQty)
  await closeDesk()
  await signOut()
  await page.click('.poster-actions .quiet')
  await page.type('form input[autocomplete=username]', username)
  await page.type('form input[type=password]', password)
  await page.click('form button[type=submit]')
  await page.waitForSelector(action('open-status'), { visible: true, timeout: 120000 })
  await openLogFromHall()
  await page.waitForSelector(`[data-action=journal-open-log][data-log-id="${logId}"]`)
  report.steps.push({ step: 'sign_in_again_sees_same_journal', ok: true, logId })
  await closeDesk()
  await signOut()
  await page.click('[data-action=open-signup]')
  await page.type('form input[autocomplete=username]', username2)
  await page.type('form input[type=password]', password)
  await page.click('form button[type=submit]')
  await expectEmptyAccount()
  assert.equal(await page.$(action('skip-first-night')), null)
  report.steps.push({ step: 'second_empty_account_auto_opens_character_panel', ok: true, account: username2 })
  await shot('13-second-account-onboarding')
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }), page.click(action('onboarding-signout'))])
  await page.waitForSelector('.poster-actions .quiet')
  assert.equal(await token(), null)
  report.steps.push({ step: 'onboarding_signout', ok: true })
  await page.click('.poster-actions .quiet')
  await page.type('form input[autocomplete=username]', username2)
  await page.type('form input[type=password]', password)
  await page.click('form button[type=submit]')
  await expectEmptyAccount()
  const otherLogs = await api('/logs?adventurer_id=' + hero.id + '&page=1&per_page=10')
  assert.equal(otherLogs.status, 200)
  assert.equal(otherLogs.body.data.items.length, 0, 'The new account cannot see the first account journal')
  report.steps.push({ step: 'second_account_is_isolated', ok: true })
  await page.setViewport({ width: mobileWidth, height: mobileHeight, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 3 : 1 })
  await sleep(150)
  const mobileEnroll = await page.evaluate(() => {
    const root = document.querySelector('[data-onboarding]')
    const panel = document.querySelector('[data-character-panel]')?.getBoundingClientRect()
    const controls = [...document.querySelectorAll('[data-onboarding] input, [data-onboarding] select, [data-onboarding] button')].map(element => element.getBoundingClientRect())
    return { width: innerWidth, panel: panel && { left: panel.left, right: panel.right }, documentOverflow: document.documentElement.scrollWidth - innerWidth, rootOverflow: root ? root.scrollWidth - root.clientWidth : 0, controlsFit: controls.every(rect => rect.left >= -1 && rect.right <= innerWidth + 1) }
  })
  assert.ok(mobileEnroll.panel && mobileEnroll.panel.left >= -1 && mobileEnroll.panel.right <= mobileEnroll.width + 1, JSON.stringify(mobileEnroll))
  assert.ok(mobileEnroll.documentOverflow <= 1 && mobileEnroll.rootOverflow <= 1 && mobileEnroll.controlsFit, JSON.stringify(mobileEnroll))
  report.mobileEnrollment = mobileEnroll
  await shot('14-mobile-onboarding')
  const draft2 = await chooseStarter(heroName2)
  await shot('15-mobile-character-ready')
  const reservation = await submit('character-reserve', '/reserve', draft2)
  assert.ok(reservation?.id)
  await page.waitForSelector(form + ' [data-character-waiting]', { visible: true })
  assert.ok(await page.$(form + ' [data-section=character-reservation]'))
  assert.equal(await page.$(action('character-create')), null)
  const pending = await get('/reservation-status')
  assert.equal(pending.id, reservation.id)
  assert.equal(pending.name, heroName2)
  report.steps.push({ step: 'reservation_waiting', ok: true, reservation: reservation.id })
  await shot('16-mobile-reservation-waiting')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector(form + ' [data-character-waiting]', { visible: true, timeout: 120000 })
  const reloadedReservation = await get('/reservation-status')
  assert.equal(reloadedReservation.id, reservation.id)
  assert.equal(await page.$eval(action('character-name'), element => element.value), heroName2)
  assert.equal(await page.$eval(action('character-gender'), element => element.value), draft2.gender)
  assert.equal(await page.$eval(action('character-personality'), element => element.value), draft2.personality)
  assert.equal(await page.$eval(action('character-skill'), element => Number(element.value)), draft2.skill_template_id)
  assert.equal(await page.$eval(action('character-item-1'), element => Number(element.value)), draft2.item_ids[0])
  assert.equal(await page.$eval(action('character-item-2'), element => Number(element.value)), draft2.item_ids[1])
  assert.equal(await page.$(action('character-create')), null)
  report.steps.push({ step: 'reservation_wait_survives_reload', ok: true, reservation: reservation.id })
  await shot('17-mobile-reservation-after-reload')
  await page.click(action('character-cancel'))
  await page.waitForSelector(action('character-cancel-confirm'))
  await page.click(action('character-cancel-confirm'))
  await page.waitForSelector(form + ' [data-character-waiting]', { hidden: true })
  await page.waitForSelector(form + ' ' + action('character-create') + ':not([disabled])')
  assert.equal(await get('/reservation-status'), null)
  assert.equal(await page.$eval(action('character-name'), element => element.value), heroName2, 'Cancellation keeps the draft for direct creation')
  await submit('character-create', '/adventurers/create', draft2)
  await page.waitForSelector(action('open-status'), { visible: true, timeout: 120000 })
  assert.equal(await page.$('[data-onboarding], [data-first-night-stage]'), null, 'A seen first night returns the second account to the hall')
  report.steps.push({ step: 'reservation_cancel_then_direct_create', ok: true, account: username2 })
  await shot('18-mobile-hall-after-create')
  const roster2 = await get('/main-adventurer')
  const hero2 = roster2.candidates.find(candidate => candidate.name === heroName2)
  assert.ok(hero2)
  report.heroId2 = hero2.id
  const initial2 = await player(hero2.id)
  assert.equal(initial2.gold, 120)
  assert.equal(quantityOf(initial2.warehouse, '灵砂'), 0)
  const mobileDesk = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.fieldbook button')].map(element => element.getBoundingClientRect())
    return { overflowX: document.documentElement.scrollWidth - innerWidth, buttonsFit: buttons.length === 3 && buttons.every(rect => rect.left >= -1 && rect.right <= innerWidth + 1) }
  })
  assert.ok(mobileDesk.overflowX <= 1 && mobileDesk.buttonsFit, JSON.stringify(mobileDesk))
  report.mobileFieldbook = mobileDesk
  await openDesk('status')
  const mobileStatus = `[data-desk-tab=status] [data-player-status][data-player-id="${hero2.id}"][aria-busy=false]`
  await page.waitForSelector(mobileStatus)
  const mobilePanel = await page.evaluate(() => {
    const panel = document.querySelector('[data-adventure-desk]').getBoundingClientRect()
    const tabs = [...document.querySelectorAll('.desk-tab')].map(element => element.getBoundingClientRect())
    return { left: panel.left, right: panel.right, top: panel.top, bottom: panel.bottom, tabsFit: tabs.every(rect => rect.left >= panel.left - 1 && rect.right <= panel.right + 1), overflowX: document.documentElement.scrollWidth - innerWidth }
  })
  assert.ok(mobilePanel.left >= -1 && mobilePanel.right <= mobileWidth + 1 && mobilePanel.top >= -1 && mobilePanel.bottom <= mobileHeight + 1 && mobilePanel.tabsFit && mobilePanel.overflowX <= 1, JSON.stringify(mobilePanel))
  await shot('19-mobile-status')
  report.steps.push({ step: 'mobile_status_tabs_fit', ok: true })
  await closeDesk()
  await openDesk('inventory')
  await checkInventory(hero2.id, initial2.gold, 0)
  await shot('20-mobile-inventory')
  await closeDesk()
  await openLogFromHall()
  assert.match(await page.$eval('[data-action=journal-list]', element => element.innerText), /No entries yet/i)
  await closeDesk()
  await openDesk('status')
  await page.click(action('desk-tab-adventure'))
  await page.waitForSelector(action('explore-start') + ':not([disabled])')
  const mobileAdventure = await page.$eval('[data-adventure-desk]', desk => ({
    buttonRight: desk.querySelector('[data-action=explore-start]').getBoundingClientRect().right,
    overflow: desk.scrollWidth - desk.clientWidth,
  }))
  assert.ok(mobileAdventure.buttonRight <= mobileWidth + 1 && mobileAdventure.overflow <= 1, JSON.stringify(mobileAdventure))
  await press('explore-start')
  const mobileStates = await departSolo()
  report.steps.push({ step: 'mobile_solo_expedition', ok: true, states: mobileStates })
  await page.waitForSelector(action('explore-journal'))
  const mobileLogId = await completeJournal()
  await page.click('[data-action=journal-settlement] > summary')
  const mobileDetail = await page.$eval('[data-action=journal-detail]', element => element.innerText)
  assert.match(mobileDetail, new RegExp(heroName2))
  assert.match(mobileDetail, /YOUR SETTLEMENT/i)
  assert.match(mobileDetail, /Returned/i)
  assert.match(mobileDetail, /灵砂/)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1))
  await shot('mobile-journal-detail')
  const mobileLog = await get('/logs/' + mobileLogId)
  const mobileSettlement = (mobileLog.full_log?.member_updates ?? []).find(member => (member.id ?? member.adventurer_id) === hero2.id)
  assert.ok(mobileSettlement?.new_equipments?.['灵砂'])
  const mobileReward = mobileSettlement.new_equipments['灵砂'].quantity ?? 1
  const afterMobile = await player(hero2.id)
  assert.equal(quantityOf(afterMobile.warehouse, '灵砂'), mobileReward)
  await closeDesk()
  await openDesk('inventory')
  await checkInventory(hero2.id, afterMobile.gold, mobileReward)
  await shot('21-mobile-journal-and-settlement')
  report.steps.push({ step: 'mobile_settlement_spirit_sand_in_warehouse', ok: true, logId: mobileLogId, quantity: mobileReward })
  assert.deepEqual(report.blockedRequests, [], 'The walkthrough must stay on localhost')
  assert.deepEqual(report.pageErrors, [], 'The walkthrough must not raise page errors')
  report.ok = true
} catch (error) {
  report.ok = false
  report.failure = error instanceof Error ? error.stack : String(error)
  report.failurePageText = await page.evaluate(() => document.body.innerText).catch(() => '')
  await shot('failure').catch(() => {})
  process.exitCode = 1
} finally {
  report.finishedAt = new Date().toISOString()
  writeFileSync(dir + '/report.json', JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
}

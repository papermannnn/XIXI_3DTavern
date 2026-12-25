/** Loopback-only entry audit. Run from the project root with node tools/probe/entry-regression.mjs. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const base = new URL(process.env.ENTRY_REGRESSION_URL ?? 'http://127.0.0.1:5410/')
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname) && !base.username && !base.password, 'Use an isolated HTTP loopback server')
const output = 'shots/entry-audit'
mkdirSync(output, { recursive: true })
const report = { ok: false, startedAt: new Date().toISOString(), url: base.href, preflight: [], runs: [], browserClosed: false }
const action = name => `[data-action="${name}"]`
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
const firstSaved = { seen: true, completed: true, choice: 'lin' }
const secondSaved = { seen: true, completed: true, sourceChoice: 'lin', ending: 'knock' }
let browser

async function preflight() {
  // Both proxy families must identify the contract simulator before credentials are entered.
  for (const [path, status] of [['/api/auth/registration-config', 200], ['/api/xianxia/main-adventurer', 401]]) {
    const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(10000) })
    try {
      assert.equal(response.headers.get('x-xianxia-mock'), 'contract', `Refusing a non-mock proxy: ${path}`)
      assert.equal(response.status, status, `Check mock isolation and proxy tokens: ${path}`)
      report.preflight.push({ path, status, mock: 'contract' })
    } finally { await response.body?.cancel() }
  }
}

async function withPage(label, mobile, play) {
  const context = await browser.createBrowserContext()
  const run = { label, mobile, ok: false, steps: [], screenshots: [], pageErrors: [], blockedRequests: [] }
  report.runs.push(run)
  let page
  try {
    page = await context.newPage()
    page.setDefaultTimeout(60000)
    await page.setViewport({ width: mobile ? 390 : 1440, height: mobile ? 844 : 960, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 })
    page.on('pageerror', error => run.pageErrors.push(error.message))
    const apiCalls = []
    await page.setRequestInterception(true)
    page.on('request', request => {
      const target = new URL(request.url())
      // Accept same-origin app traffic plus in-memory image/model resources only.
      const allowed = target.origin === base.origin || ['data:', 'about:'].includes(target.protocol)
      if (!allowed) {
        run.blockedRequests.push({ origin: target.origin, type: request.resourceType() })
        void request.abort().catch(() => {})
        return
      }
      if (target.pathname.startsWith('/api/')) apiCalls.push(request.method() + ' ' + target.pathname)
      void request.continue().catch(() => {})
    })
    const press = async selector => {
      // Vue may replace the button while the first-night line advances; retry once on a detached node.
      for (let attempt = 0; ; attempt += 1) {
        try {
          await page.waitForSelector(selector, { visible: true })
          // Wait for finite Vue/CSS entry animations before physical input.
          await page.$eval(selector, element => {
            const animations = []
            for (let node = element; node; node = node.parentElement) animations.push(...node.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity))
            return Promise.allSettled(animations.map(animation => animation.finished))
          })
          if (mobile) await page.tap(selector)
          else await page.click(selector)
          return
        } catch (error) {
          if (attempt >= 1 || !/detached/i.test(error instanceof Error ? error.message : String(error))) throw error
          await new Promise(resolve => setTimeout(resolve, 80))
        }
      }
    }
    const act = name => press(action(name))
    const shot = async name => {
      await frames(page)
      const path = `${output}/${label}-${name}.png`
      await page.screenshot({ path })
      run.screenshots.push(path)
    }
    await play({ page, run, apiCalls, act, press, shot })
    assert.deepEqual(run.pageErrors, [], 'No uncaught page errors')
    assert.deepEqual(run.blockedRequests, [], 'Every application request must stay on the isolated origin')
    run.ok = true
    console.log(`[entry] ${label} passed`)
  } catch (error) {
    if (page && !page.isClosed()) {
      const path = `${output}/${label}-failure.png`
      await page.screenshot({ path }).then(() => run.screenshots.push(path)).catch(() => {})
    }
    run.failure = error instanceof Error ? error.message : String(error)
    throw error
  } finally {
    await context.close()
    run.contextClosed = true
  }
}

const saved = page => page.evaluate(() => ['first', 'second'].map(night => JSON.parse(localStorage.getItem(`xianxia.${night}-night.v1`) ?? 'null')))
const desk = '[data-adventure-desk][data-desk-tab=status]'
async function expectGuestRecord(page, second) {
  await page.waitForSelector(desk + ' [data-guest-record]', { visible: true })
  await page.waitForSelector('[data-adventure-desk]:not(.slide-enter-active)')
  await page.waitForSelector('[data-first-night-stage], [data-second-night][open], [data-wayfarer-dialogue][open]', { hidden: true })
  const text = await page.$eval(desk + ' [data-guest-record]', element => element.innerText)
  assert.match(text, /Local prologue.*On this device/i)
  assert.match(text, /A bell-clapper, still warm/)
  assert.match(text, /No items or rewards were added to an account/)
  if (second) assert.match(text, /Second night.*The low bridge/)
  else assert.doesNotMatch(text, /Second night.*The low bridge/)
}

async function guestStory() {
  return withPage('guest', false, async ({ page, run, apiCalls, act, shot }) => {
    await page.goto(base.href, { waitUntil: 'domcontentloaded' })
    await act('step-inside')
    await page.waitForSelector('[data-first-night-stage=arrival]')
    await act('sit-with-mara')
    for (let n = 0; n < 3; n += 1) await act('hear-mara')
    await page.waitForSelector('[data-first-night-stage=choice]')
    await act('choose-lin')
    await act('wait-for-return')
    await page.waitForSelector('[data-first-night-stage=report]')
    await shot('first-night-report')
    await act('first-night-status')
    await expectGuestRecord(page, false)
    assert.deepEqual(await saved(page), [firstSaved, null])
    run.steps.push('first-night-status closes the story and opens the local keepsake record')
    await shot('first-night-status')
    await act('status-second-night')
    await page.waitForSelector('[data-second-night][open][data-stage=arrival]')
    assert.equal(await page.evaluate(() => window.__tavern.currentScene()), 'tea_house')
    await act('second-night-advance')
    await page.waitForSelector('[data-second-night][open][data-stage=clue]')
    await act('second-night-advance')
    await page.waitForSelector('[data-second-night][open][data-stage=choice]')
    await act('second-night-knock')
    await page.waitForSelector('[data-second-night][open][data-stage=answering]')
    await act('second-night-finish')
    await page.waitForSelector('[data-second-night][open][data-stage=report]')
    await shot('second-night-report')
    await act('second-night-status')
    await expectGuestRecord(page, true)
    assert.deepEqual(await saved(page), [firstSaved, secondSaved])
    run.steps.push('second-night-status closes the dialog and shows the saved second-night ending')
    await shot('second-night-status')
    // Reload proves the guest record is persistent, without seeding localStorage.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await act('step-inside')
    await act('open-status')
    await expectGuestRecord(page, true)
    assert.deepEqual(await saved(page), [firstSaved, secondSaved])
    run.steps.push('both local chapters survive reload')
    await shot('saved-story-after-reload')
    await act('close-adventure-desk')
    await page.waitForSelector('[data-adventure-desk]', { hidden: true })
    await act('toggle-hall-menu')
    await act('visit-wayfarers')
    await page.waitForFunction(() => window.__tavern?.currentScene() === 'town' && !document.querySelector('.scene-fade.on'))
    await page.waitForSelector('[data-wayfarer-dialogue][open]', { visible: true })
    await shot('keeper-dialog')
    await act('keeper-status')
    await expectGuestRecord(page, true)
    assert.deepEqual(await saved(page), [firstSaved, secondSaved])
    run.steps.push('keeper-status closes the keeper and opens the same guest record')
    await shot('keeper-status')
    assert.deepEqual(apiCalls, [], 'Guest stories and keeper status must remain local')
    run.apiCalls = 0
    run.saved = { first: firstSaved, second: secondSaved }
  })
}

async function marketEntry(mobile) {
  return withPage(mobile ? 'market-touch' : 'market-desktop', mobile, async ({ page, run, apiCalls, act, press, shot }) => {
    await page.goto(base.href, { waitUntil: 'domcontentloaded' })
    await press('.poster-actions .quiet:not([data-action])')
    await page.type('input[autocomplete=username]', 'xixi_tavern')
    await page.type('input[autocomplete=current-password]', 'entry-probe-local-only')
    await press('.gate button[type=submit]')
    await page.waitForSelector('[data-first-night-stage=arrival]')
    await act('skip-first-night')
    await page.waitForSelector(action('open-status'), { visible: true })
    assert.equal(await page.$('[data-onboarding]'), null, 'The demo account already has an adventurer')
    await act('toggle-hall-menu')
    await press('.hall-menu [data-scene=town]')
    await page.waitForFunction(() => window.__tavern?.currentScene() === 'town' && !document.querySelector('.scene-fade.on'))
    const building = await page.evaluate(async () => {
      const token = JSON.parse(sessionStorage.getItem('xianxia.session')).token
      const response = await fetch('/api/xianxia/buildings', { headers: { Authorization: 'Bearer ' + token } })
      const body = await response.json()
      return { status: response.status, mock: response.headers.get('x-xianxia-mock'), building: body.data?.buildings?.find(row => row.status === 'built' && row.template?.category === 'market') }
    })
    assert.equal(building.status, 200)
    assert.equal(building.mock, 'contract')
    assert.ok(Number.isSafeInteger(building.building?.id), 'GET buildings must return a built category=market plot')
    const key = 'plot:' + building.building.id
    run.market = { id: building.building.id, category: 'market', status: 'built' }
    await page.evaluate(anchor => window.__tavern.walkToAnchor(anchor), key)
    await frames(page)
    await page.waitForFunction(() => !window.__tavern.storyShot)
    await frames(page)
    const point = await page.evaluate(anchor => {
      const engine = window.__tavern, center = engine.screenOfAnchor(anchor)
      if (!center) return null
      for (const dx of [0, 12, -12, 30, -30, 50, -50]) for (const dy of [0, 20, -20, 44, -44, 80, -80]) {
        const x = center.x + dx, y = center.y + dy
        if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && engine.pickAt(x, y)?.result?.anchorKey === anchor) return { x, y }
      }
      return null
    }, key)
    assert.ok(point, 'The dynamically selected market facade must be visible and pickable')
    run.point = point
    await shot('plot-before-input')
    await page.evaluate(() => {
      window.__entryInput = []
      window.addEventListener('pointerdown', event => window.__entryInput.push({ type: event.pointerType, trusted: event.isTrusted }), { capture: true })
    })
    const listingsResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/xianxia/market/listings' && response.request().method() === 'GET')
    const [response] = await Promise.all([listingsResponse, mobile ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y)])
    assert.equal(response.status(), 200)
    assert.equal(response.headers()['x-xianxia-mock'], 'contract', 'MarketPanel listings must come from the isolated server')
    const body = await response.json()
    assert.ok(body.data.items.length > 0, 'The server must have at least one active listing')
    await page.waitForSelector('[data-market-panel][aria-busy=false]:not(.slide-enter-active) [data-market-listing]', { visible: true })
    const rows = await page.$$eval('[data-market-listing]', elements => elements.map(element => ({ id: Number(element.dataset.listingId), type: element.dataset.listingType, text: element.innerText })))
    assert.deepEqual(rows.map(row => row.id), body.data.items.map(row => row.id), 'DOM listing ids must match the MarketPanel API response')
    for (const [index, listing] of body.data.items.entries()) {
      assert.equal(rows[index].type, listing.listing_type)
      assert.ok(rows[index].text.includes(listing.item_name), 'The server item name must appear')
      assert.ok(rows[index].text.includes('×' + listing.quantity), 'The server stack quantity must appear')
    }
    assert.equal(await page.$('[data-market-error], [data-market-unavailable]'), null)
    const input = await page.evaluate(() => window.__entryInput)
    assert.ok(input.some(event => event.trusted && event.type === (mobile ? 'touch' : 'mouse')), 'Use a trusted physical pointer event at the picked plot pixel')
    run.pointer = mobile ? 'touch' : 'mouse'
    run.listings = { status: response.status(), mock: 'contract', count: rows.length, ids: rows.map(row => row.id) }
    run.steps.push('demo sign-in and prologue skip', 'GET buildings selects a built market dynamically', 'walkToAnchor and screenOfAnchor/pickAt locate the facade', 'trusted pointer input opens MarketPanel with server-matching listings')
    run.marketApi = apiCalls.filter(path => path.includes('/market/'))
    assert.ok(run.marketApi.includes('GET /api/xianxia/market/listings'))
    assert.ok(!apiCalls.some(path => /^(POST|PUT|DELETE) \/api\/xianxia\//.test(path)), 'The entry audit must leave game state unchanged')
    await shot('listings')
  })
}

try {
  await preflight()
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
    args: ['--no-sandbox', '--disable-background-networking', '--disable-component-update', '--no-first-run', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
  })
  await guestStory()
  await marketEntry(false)
  await marketEntry(true)
  report.ok = true
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error)
  process.exitCode = 1
} finally {
  // Cleanup precedes report serialization so report I/O cannot leave Chrome alive.
  try {
    if (browser) {
      await browser.close()
      report.browserClosed = !browser.connected && browser.process()?.exitCode !== null
      assert.ok(report.browserClosed, 'The probe Chrome process must exit')
    }
  } catch (error) {
    report.ok = false
    report.cleanupFailure = error instanceof Error ? error.message : String(error)
    process.exitCode = 1
  }
  report.finishedAt = new Date().toISOString()
  writeFileSync(`${output}/report.json`, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
}

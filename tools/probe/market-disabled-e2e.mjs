/** P0: server building state must hide both market and auction entry points when disabled. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const base = new URL(process.env.DISABLED_URL ?? 'http://127.0.0.1:5410/')
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname), 'Only local isolated servers')
for (const [path, status] of [['/api/auth/registration-config', 200], ['/api/xianxia/main-adventurer', 401]]) {
  const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(response.headers.get('x-xianxia-mock'), 'contract', `Refusing non-mock proxy: ${path}`)
  assert.equal(response.status, status, `Check the isolated mock: ${path}`)
  await response.body?.cancel()
}
const dir = process.env.DISABLED_OUT ?? 'shots/market-disabled-audit'
mkdirSync(dir, { recursive: true })
const action = name => `[data-action="${name}"]`
const report = { startedAt: new Date().toISOString(), url: base.href, steps: [], screenshots: [], pageErrors: [], blockedRequests: [], ok: false }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars'] })
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
let page
try {
  const context = await browser.createBrowserContext()
  page = await context.newPage()
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 })
  page.setDefaultTimeout(30000)
  page.on('pageerror', error => report.pageErrors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', request => {
    const target = new URL(request.url())
    if (target.origin !== base.origin && !['data:', 'about:'].includes(target.protocol)) {
      report.blockedRequests.push(request.url())
      void request.abort().catch(() => {})
    } else void request.continue().catch(() => {})
  })
  const act = async name => {
    const selector = action(name)
    await page.waitForSelector(selector, { visible: true })
    await page.click(selector)
  }
  const go = async scene => {
    await act('toggle-hall-menu')
    await page.waitForSelector(`.hall-menu [data-scene="${scene}"]`)
    await page.click(`.hall-menu [data-scene="${scene}"]`)
    await page.waitForFunction(id => window.__tavern?.currentScene() === id && !document.querySelector('.scene-fade.on'), {}, scene)
  }
  const toggleBuildings = async payload => page.evaluate(async payload => {
    const session = JSON.parse(sessionStorage.getItem('xianxia.session') || 'null')
    const response = await fetch('/api/xianxia/__building', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token },
      body: JSON.stringify(payload),
    })
    return { status: response.status, body: await response.json() }
  }, payload)
  const clickPlot = async id => {
    if (await page.$('[data-action="close-building"]')) {
      await page.click('[data-action="close-building"]')
      await page.waitForSelector('[data-action="close-building"]', { hidden: true })
    }
    const anchor = 'plot:' + id
    await page.evaluate(anchor => window.__tavern.walkToAnchor(anchor), anchor)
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
    }, anchor)
    assert.ok(point, `plot ${id} must be pickable`)
    await page.mouse.click(point.x, point.y)
  }
  await page.goto(base.href, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.poster-actions .quiet')
  await page.click('.poster-actions .quiet:not([data-action])')
  await page.type('input[autocomplete=username]', 'xixi_tavern')
  await page.type('input[autocomplete=current-password]', 'entry-probe-local-only')
  await page.click('.gate button[type=submit]')
  await page.waitForSelector('[data-first-night-stage=arrival]')
  await act('skip-first-night')
  await page.waitForSelector(action('open-status'), { visible: true })
  await go('town')
  const baselineReset = await toggleBuildings({ reset: true })
  assert.equal(baselineReset.status, 200)
  await go('tavern_hall')
  await go('town')
  assert.ok(await page.$(action('open-market')), 'built market exposes the global Trade button')
  await act('toggle-hall-menu')
  assert.ok(await page.$(action('open-market-menu')), 'built market exposes the menu entry')
  assert.ok(await page.$(action('open-auction-menu')), 'built auction exposes the menu entry')
  await page.keyboard.press('Escape')
  report.steps.push({ step: 'baseline_entries_visible', ok: true })

  const disable = await Promise.all([toggleBuildings({ id: 40, disabled: true }), toggleBuildings({ id: 42, disabled: true })])
  assert.ok(disable.every(row => row.status === 200 && row.body.disabled === true), JSON.stringify(disable))
  await go('tavern_hall')
  await go('town')
  assert.equal(await page.$(action('open-market')), null, 'disabled market must hide global Trade')
  await act('toggle-hall-menu')
  assert.equal(await page.$(action('open-market-menu')), null, 'disabled market must hide the menu entry')
  assert.equal(await page.$(action('open-auction-menu')), null, 'disabled auction must hide the menu entry')
  await page.keyboard.press('Escape')
  await clickPlot(40)
  await page.waitForSelector('[data-action="close-building"]', { visible: true })
  await page.waitForFunction(() => document.querySelector('.plot-panel')?.innerText.includes('Plot #40'))
  assert.equal(await page.$(action('open-market-from-plot')), null, 'disabled market plot must not expose the CTA')
  const marketText = await page.$eval('.plot-panel', element => element.innerText)
  assert.match(marketText, /Trading opens once the market is built and enabled|个人坊市建成并启用后方可交易/)
  report.marketPanel = marketText
  await page.screenshot({ path: dir + '/01-market-disabled.png' })
  report.screenshots.push(dir + '/01-market-disabled.png')
  await act('close-building')
  await clickPlot(42)
  await page.waitForSelector('[data-action="close-building"]', { visible: true })
  await page.waitForFunction(() => document.querySelector('.plot-panel')?.innerText.includes('Plot #42'))
  assert.equal(await page.$(action('open-auction-from-plot')), null, 'disabled auction plot must not expose the CTA')
  const auctionText = await page.$eval('.plot-panel', element => element.innerText)
  assert.match(auctionText, /Bidding opens once the auction house is built and enabled|拍卖行建成并启用后方可竞拍/)
  report.auctionPanel = auctionText
  await page.screenshot({ path: dir + '/02-auction-disabled.png' })
  report.screenshots.push(dir + '/02-auction-disabled.png')
  await act('close-building')
  report.steps.push({ step: 'disabled_market_and_auction_hidden', ok: true })

  const reset = await toggleBuildings({ reset: true })
  assert.equal(reset.status, 200)
  await go('tavern_hall')
  await go('town')
  assert.ok(await page.$(action('open-market')), 'reset restores global Trade')
  await act('toggle-hall-menu')
  assert.ok(await page.$(action('open-auction-menu')), 'reset restores auction entry')
  await page.keyboard.press('Escape')
  await clickPlot(42)
  await page.waitForSelector('[data-auction-panel][aria-busy=false]', { visible: true })
  await page.waitForSelector('[data-auction-lot]', { visible: true })
  assert.ok((await page.$$('[data-auction-lot]')).length > 0)
  await page.screenshot({ path: dir + '/03-auction-entry.png' })
  report.screenshots.push(dir + '/03-auction-entry.png')
  await act('close-auction')
  await page.waitForSelector('[data-auction-panel]', { hidden: true })
  report.steps.push({ step: 'reset_restores_entries', ok: true })
  report.steps.push({ step: 'built_auction_plot_opens_panel', ok: true })
  assert.deepEqual(report.blockedRequests, [])
  assert.deepEqual(report.pageErrors, [])
  report.ok = true
} catch (error) {
  report.failure = error instanceof Error ? error.stack : String(error)
  try { await page.screenshot({ path: dir + '/failure.png' }) } catch {}
  process.exitCode = 1
} finally {
  report.finishedAt = new Date().toISOString()
  writeFileSync(dir + '/report.json', JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
}

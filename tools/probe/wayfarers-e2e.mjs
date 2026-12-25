/** Exercise the real scene, guest handoff and personal letter with the local mock only. */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.WAYFARERS_URL ?? 'http://127.0.0.1:5410/'
const base = new URL(url)
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname) && !base.username && !base.password, 'Only local isolated servers')
// Check both Vite proxies before opening the browser or submitting any account data.
for (const [path, status] of [['/api/auth/registration-config', 200], ['/api/xianxia/main-adventurer', 401]]) {
  const res = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(res.headers.get('x-xianxia-mock'), 'contract', `Refusing non-mock proxy: ${path}`)
  assert.equal(res.status, status, `Check the isolated mock and disable any proxy token: ${path}`)
  await res.body?.cancel()
}
const output = 'shots/wayfarers-audit'
mkdirSync(output, { recursive: true })
const results = []
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
})

async function play(mobile) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  const report = { mobile, steps: [], errors: [], blockedRequests: [] }
  results.push(report)
  const calls = []
  page.on('pageerror', e => report.errors.push(e.message))
  await page.setRequestInterception(true)
  page.on('request', req => {
    const parsed = new URL(req.url())
    if (parsed.hostname && !['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
      report.blockedRequests.push(req.url())
      void req.abort().catch(() => {})
      return
    }
    if (parsed.pathname.startsWith('/api/')) calls.push(req.method() + ' ' + parsed.pathname)
    void req.continue().catch(() => {})
  })
  page.setDefaultTimeout(30000)
  await page.setViewport({ width: mobile ? 390 : 1440, height: mobile ? 844 : 960, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 })
  const select = name => `[data-action="${name}"]`
  async function press(selector) {
    await page.waitForSelector(selector, { visible: true })
    if (mobile) await page.tap(selector)
    else await page.click(selector)
  }
  const act = name => press(select(name))
  const check = async (step, selector) => {
    await page.waitForSelector(selector, { visible: true })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
    await page.$eval(selector, el => Promise.allSettled(el.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)))
    const bounds = await page.$eval(selector, el => {
      const r = el.getBoundingClientRect()
      return [r.left, innerWidth-r.right, r.top, innerHeight-r.bottom, el.clientWidth-el.scrollWidth]
    })
    assert.ok(bounds.every(n => n >= -1), `${step}: ${bounds}`)
    report.steps.push(step)
    await page.screenshot({ path: `${output}/${mobile ? 'phone' : 'desktop'}-${step}.png` })
  }
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await act('step-inside')
    if (mobile) {
      await act('skip-first-night')
      await act('find-companions')
    } else {
      await act('sit-with-mara')
      for (let n = 0; n < 3; n++) await act('hear-mara')
      await act('choose-lin')
      await act('wait-for-return')
      await act('continue-to-tea')
      await act('second-night-advance')
      await act('second-night-advance')
      await act('second-night-knock')
      await act('second-night-finish')
      await check('handoff', '[data-second-night][data-stage=report]')
      await act('second-night-market')
    }
    const keeper = '[data-wayfarer-dialogue][open]'
    await check('keeper', keeper)
    assert.equal(await page.evaluate(() => window.__tavern.currentScene()), 'town')
    if (!mobile) assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('xianxia.second-night.v1')).ending), 'knock')
    await act('keeper-solo')
    assert.match(await page.$eval(keeper, e => e.innerText), /No commission/i)
    await act('keeper-wait')
    assert.match(await page.$eval(keeper, e => e.innerText), /journal/i)
    await act('keeper-close')
    await check('register', select('journey-lamp'))
    // Click the projected 3D object, including the right-hand touch look zone on phones.
    const point = await page.evaluate(() => {
      const e = window.__tavern
      const center = e.screenOfAnchor('wayfarers')
      if (!center) return null
      for (const dx of [0, 12, -12, 30, -30, 50, -50]) {
        for (const dy of [0, 20, -20, 44, -44, 80, -80]) {
          const x = center.x + dx, y = center.y + dy
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
          if (e.pickAt(x, y)?.result?.anchorKey === 'wayfarers') return { x, y }
        }
      }
      return null
    })
    assert.ok(point, 'The keeper stall must be visible and pickable')
    report.hit = point
    if (mobile) await page.touchscreen.tap(point.x, point.y)
    else await page.mouse.click(point.x, point.y)
    await page.waitForSelector(keeper)
    await act('keeper-register')
    await press('.gate .back')
    await page.waitForSelector(keeper)
    assert.deepEqual(calls, [], 'A guest should see only local data')
    await act('keeper-register')
    await press('.gate .sheet-foot button:first-child')
    await page.waitForSelector('form input[autocomplete=new-password]')
    const suffix = randomBytes(4).toString('hex')
    const hero = 'Q' + [...suffix.slice(0, 5)].map(x => String.fromCharCode(97 + parseInt(x, 16))).join('')
    await page.type('form input[autocomplete=username]', 'path_' + suffix)
    await page.type('form input[autocomplete=new-password]', randomBytes(12).toString('hex'))
    await press('.gate button[type=submit]')
    const form = '[data-onboarding] [data-character-panel]'
    await page.waitForSelector(form + ' ' + select('character-name'), { visible: true })
    assert.equal(await page.$('[data-adventure-desk], [data-first-night-stage]'), null)
    assert.equal(await page.$eval(select('character-create'), el => el.disabled), true)
    await page.type(select('character-name'), hero)
    const picks = {}
    for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
      const selector = form + ' ' + select('character-' + field)
      const value = await page.$eval(selector, el => [...el.options].find(o => o.value && !o.disabled)?.value)
      assert.ok(value, `Missing choice for ${field}`)
      await page.select(selector, value)
      picks[field] = value
    }
    assert.notEqual(picks['item-1'], picks['item-2'])
    await press(select('character-create') + ':not([disabled])')
    await page.waitForSelector('[data-adventure-desk][data-desk-tab=adventure] [data-action=explore-start]:enabled')
    await page.waitForSelector('.scene-fade.on', { hidden: true })
    assert.equal(await page.evaluate(() => window.__tavern.currentScene()), 'town')
    assert.equal(await page.$('[data-onboarding], [data-first-night-stage]'), null)
    assert.ok((await page.$eval('[data-desk-pane=adventure]', el => el.innerText)).includes(hero))
    assert.equal(calls.filter(c => c === 'POST /api/xianxia/adventurers/create').length, 1)
    report.steps.push('keeper-enrollment-to-set-out')
    await check('ready', '[data-adventure-desk]')
    assert.ok(!calls.some(c => c.includes('/commissions')))
    await act('explore-start')
    await act('explore-wait-away')
    await page.waitForSelector(select('journey-lamp') + ':not([data-phase=idle])')
    await act('toggle-hall-menu')
    await press('[data-scene=tea_house]')
    await page.waitForFunction(() => window.__tavern.currentScene() === 'tea_house' && !document.querySelector('.scene-fade.on'))
    const letter = select('journey-lamp') + '[data-phase=completed]'
    await check('letter', letter)
    const id = await page.$eval(letter, e => Number(e.dataset.logId))
    assert.ok(Number.isSafeInteger(id) && id > 0)
    report.logId = id
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector(letter + `[data-log-id="${id}"]`)
    await act('journey-lamp')
    await page.waitForSelector(`[data-action=journal-detail][data-log-id="${id}"]`)
    const story = await page.$eval('[data-action=journal-story]', el => el.innerText)
    assert.ok(story.includes(hero), 'The letter should open this adventurer’s own story')
    await check('journal', '[data-adventure-desk]')
    await press('[data-action=journal-settlement] > summary')
    assert.match(await page.$eval('[data-action=journal-settlement]', e => e.innerText), /Returned/i)
    await act('journal-set-out-again')
    await page.waitForSelector(select('explore-start') + ':not([disabled])')
    await act('close-adventure-desk')
    await page.waitForSelector(select('journey-lamp') + '[data-phase=idle]')
    const checked = page.waitForResponse(r => new URL(r.url()).pathname === '/api/xianxia/logs' && r.ok())
    await page.reload({ waitUntil: 'domcontentloaded' })
    await checked
    await page.waitForSelector(select('find-companions'))
    assert.equal(await page.$(letter), null, 'A read letter must stay read after reload')
    report.readAfterReload = true
    assert.equal(calls.filter(c => c.endsWith('/matchmaking/solo')).length, 1)
    assert.deepEqual(report.errors, [])
    assert.deepEqual(report.blockedRequests, [], 'The walkthrough must stay on localhost')
    report.steps.push('read-and-return')
  } catch (error) {
    report.error = String(error)
    report.visible = await page.evaluate(() => document.body.innerText.slice(-600)).catch(() => '')
    throw error
  } finally {
    await context.close()
  }
}

try {
  await play(false)
  await play(true)
} finally {
  await browser.close()
  writeFileSync(output + '/report.json', JSON.stringify(results, null, 2))
  console.log(JSON.stringify(results))
}

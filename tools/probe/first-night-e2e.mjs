import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.env.FIRST_NIGHT_URL ?? 'http://127.0.0.1:5310/'
const OUT = 'doc/evidence'
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const result = { ok: true, desktop: {}, mobile: {}, skip: {}, errors: [] }

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
})

function attachErrors(page, label) {
  page.on('pageerror', (error) => {
    result.ok = false
    result.errors.push(`${label}: pageerror ${error.message}`)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') {
      result.ok = false
      result.errors.push(`${label}: console ${message.text()}`)
      const arg = message.args()[1]
      if (arg) {
        arg.evaluate((value) => value instanceof Error ? (value.stack || value.message) : String(value))
          .then((detail) => result.errors.push(`${label}: detail ${detail}`))
          .catch(() => {})
      }
    }
  })
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.png` })
}

async function stage(page) {
  return page.evaluate(() => document.querySelector('[data-first-night-stage]')?.getAttribute('data-first-night-stage') ?? 'closed')
}

async function waitStage(page, name) {
  await page.waitForSelector(`[data-first-night-stage="${name}"]`, { timeout: 8000 })
  await sleep(250)
}

async function runStory(choice, prefix, viewport, mobile = false) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  attachErrors(page, prefix)
  await page.setViewport({ ...viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 })
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('[data-action="step-inside"]', { timeout: 30000 })
  await sleep(700)
  await shot(page, `${prefix}-01-gate`)
  await page.click('[data-action="step-inside"]')
  await waitStage(page, 'arrival')
  await sleep(1300)
  await shot(page, `${prefix}-02-arrival`)
  const arrival = await page.evaluate(() => ({
    stage: document.querySelector('[data-first-night-stage]')?.getAttribute('data-first-night-stage'),
    title: document.querySelector('.arrival h1')?.innerText,
    hasCanvas: Boolean(document.querySelector('canvas')),
    camera: window.__tavern?.cameraNow?.() ?? null,
    bodyScrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  const actorPick = await page.evaluate(() => {
    const engine = window.__tavern
    const actor = engine?.firstNight?.mara?.group
    const camera = engine?.camera
    if (!actor || !camera) return null
    camera.updateMatrixWorld(true)
    const view = camera.matrixWorldInverse.elements
    const projection = camera.projectionMatrix.elements
    const multiply = (m, v) => [
      m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * v[3],
      m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * v[3],
      m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
      m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
    ]
    // 坐姿模型原点在椅面；+0.70 是头顶，0.45–0.62 才是胸口/头部可点区域。
    for (const y of [0.35, 0.5, 0.62]) {
      const v = [actor.position.x, actor.position.y + y, actor.position.z, 1]
      const clip = multiply(projection, multiply(view, v))
      if (clip[3] <= 0) continue
      const x = Math.round((clip[0] / clip[3] * 0.5 + 0.5) * innerWidth)
      const py = Math.round((-clip[1] / clip[3] * 0.5 + 0.5) * innerHeight)
      const hit = engine.pickAt(x, py)
      if (hit?.result?.kind === 'story') return { x, y: py, hit }
    }
    return null
  })
  const actorDebug = await page.evaluate(() => {
    const engine = window.__tavern
    const story = engine?.firstNight
    const actor = story?.mara?.group
    return {
      storyActive: engine?.storyActive ?? null,
      stage: story?.stage ?? null,
      targets: story?.targets?.length ?? null,
      action: actor?.userData?.storyAction ?? null,
      actorPosition: actor?.position?.toArray?.() ?? null,
      centerPick: engine?.pickAt?.(innerWidth / 2, innerHeight / 2) ?? null,
    }
  })
  if (choice === 'lin' && actorPick?.hit?.result?.kind === 'story') {
    await page.mouse.click(actorPick.x, actorPick.y)
    await sleep(600)
  }
  if ((await stage(page)) === 'arrival') await page.click('[data-action="sit-with-mara"]')
  await waitStage(page, 'hearing')
  await sleep(1200)
  await shot(page, `${prefix}-03-hearing`)
  const lines = []
  for (let i = 0; i < 3; i += 1) {
    lines.push(await page.evaluate(() => document.querySelector('.line')?.innerText ?? null))
    await page.click('[data-action="hear-mara"]')
    await sleep(450)
  }
  await waitStage(page, 'choice')
  await sleep(900)
  await shot(page, `${prefix}-04-choice`)
  const options = await page.evaluate(() => [...document.querySelectorAll('.option')].map((el) => el.innerText))
  const choiceLayout = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.option')].map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })
    return { boxes, viewport: { width: innerWidth, height: innerHeight } }
  })
  await page.click(`[data-action="choose-${choice}"]`)
  await waitStage(page, 'departing')
  await sleep(900)
  await shot(page, `${prefix}-05-departing`)
  await waitStage(page, 'away')
  await sleep(500)
  await shot(page, `${prefix}-06-away`)
  await page.click('[data-action="wait-for-return"]')
  await waitStage(page, 'returning')
  await sleep(1200)
  const returning = await page.evaluate(() => {
    const engine = window.__tavern
    const story = engine?.firstNight
    return {
      stage: story?.stage ?? null,
      storyKeys: story ? Object.keys(story) : null,
      doorLightVisible: story?.doorLight?.visible ?? null,
      doorLightIntensity: story?.doorLight?.intensity ?? null,
      doorRimVisible: story?.doorRim?.visible ?? null,
      camera: engine?.cameraNow?.() ?? null,
      cameraPos: engine?.camera?.position?.toArray?.() ?? null,
      shotActive: Boolean(engine?.storyShot),
    }
  })
  await shot(page, `${prefix}-07-returning`)
  await waitStage(page, 'report')
  await sleep(1300)
  await shot(page, `${prefix}-08-report`)
  const report = await page.evaluate(() => ({
    stage: document.querySelector('[data-first-night-stage]')?.getAttribute('data-first-night-stage'),
    title: document.querySelector('.report h2')?.innerText,
    keepsake: document.querySelector('.keepsake strong')?.innerText,
    text: document.querySelector('.report')?.innerText,
    fits: (() => { const r = document.querySelector('.report')?.getBoundingClientRect(); return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null })(),
    viewport: { width: innerWidth, height: innerHeight },
  }))
  await page.click('[data-action="finish-first-night"]')
  await page.waitForFunction(() => !document.querySelector('[data-first-night-stage]'), { timeout: 5000 })
  await sleep(1200)
  await shot(page, `${prefix}-09-hall-after`)
  const after = await page.evaluate(() => ({
    stage: document.querySelector('[data-first-night-stage]')?.getAttribute('data-first-night-stage') ?? 'closed',
    stored: localStorage.getItem('xianxia.first-night.v1'),
    prompt: document.querySelector('.hall-prompt')?.innerText ?? null,
    topbar: document.querySelector('.quiet-topbar')?.innerText ?? null,
    camera: window.__tavern?.cameraNow?.() ?? null,
    menuButton: document.querySelector('[data-action="toggle-hall-menu"]')?.innerText ?? null,
    keepsake3d: Boolean(window.__tavern?.hall?.root?.getObjectByName('first-night:keepsake:' + (localStorage.getItem('xianxia.first-night.v1')?.includes('lin') ? 'lin' : 'shen'))),
  }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.gate [data-action="step-inside"], .quiet-topbar', { timeout: 30000 })
  const gateAfterReload = Boolean(await page.$('.gate [data-action="step-inside"]'))
  if (gateAfterReload) {
    await page.click('.gate [data-action="step-inside"]')
  }
  await page.waitForSelector('.quiet-topbar', { timeout: 30000 })
  await sleep(1500)
  await shot(page, `${prefix}-10-reloaded-hall`)
  const reload = await page.evaluate(() => ({
    stage: document.querySelector('[data-first-night-stage]')?.getAttribute('data-first-night-stage') ?? 'closed',
    gate: Boolean(document.querySelector('.gate')),
    prompt: document.querySelector('.hall-prompt')?.innerText ?? null,
    stored: localStorage.getItem('xianxia.first-night.v1'),
    keepsake3d: Boolean(window.__tavern?.hall?.root?.getObjectByName('first-night:keepsake:' + (localStorage.getItem('xianxia.first-night.v1')?.includes('lin') ? 'lin' : 'shen'))),
  }))
  reload.gateAfterReload = gateAfterReload
  let noticeBoard = null
  let guestFollow = null
  if (choice === 'lin') {
    await page.click('[data-action="read-hall-notice"]')
    await sleep(900)
    noticeBoard = await page.evaluate(() => ({ open: Boolean(document.querySelector('.adv-panel')), text: document.querySelector('.adv-panel')?.innerText?.slice(0, 240) ?? null }))
    await shot(page, `${prefix}-11-notice-board`)

    // 游客：看完 Mara 的分支留言，去茶舍听后续，再回大堂重玩并跳过。
    await page.click('[data-action="visit-tea"]')
    await page.waitForFunction(() => window.__tavern?.currentScene?.() === 'tea_house', { timeout: 12000 })
    await page.waitForSelector('[data-tea-note]', { timeout: 5000 })
    await sleep(700)
    await shot(page, `${prefix}-12-tea-note`)
    const teaNote = await page.evaluate(() => ({
      scene: window.__tavern?.currentScene?.() ?? null,
      text: document.querySelector('[data-tea-note]')?.innerText ?? null,
      menu: Boolean(document.querySelector('.adv-panel')),
    }))
    await page.click('[data-action="toggle-hall-menu"]')
    await sleep(300)
    await page.evaluate(() => [...document.querySelectorAll('.menu-item')].find((el) => el.textContent?.trim() === 'Hall')?.click())
    await page.waitForFunction(() => window.__tavern?.currentScene?.() === 'tavern_hall', { timeout: 12000 })
    await sleep(500)
    // switchScene 已自动收起菜单；这里只打开一次。
    await page.click('[data-action="toggle-hall-menu"]')
    await sleep(300)
    await page.click('[data-action="replay-night"]')
    await waitStage(page, 'arrival')
    await sleep(700)
    await shot(page, `${prefix}-13-replay-arrival`)
    await page.click('[data-action="skip-first-night"]')
    await sleep(700)
    const replayAfterSkip = await page.evaluate(() => ({
      stage: document.querySelector('[data-first-night-stage]')?.getAttribute('data-first-night-stage') ?? 'closed',
      stored: localStorage.getItem('xianxia.first-night.v1'),
      prompt: document.querySelector('.hall-prompt')?.innerText ?? null,
      keepsake3d: Boolean(window.__tavern?.hall?.root?.getObjectByName('first-night:keepsake:lin')),
    }))

    // 从游客菜单登录，正式看板与座位读取应恢复；之前读过的本地留言不应冒充实时委托。
    await page.click('[data-action="toggle-hall-menu"]')
    await sleep(250)
    await page.click('.menu-account .menu-link')
    await page.waitForSelector('.gate .sheet input[autocomplete="username"]', { timeout: 5000 })
    await page.type('.gate .sheet input[autocomplete="username"]', 'xixi_tavern')
    await page.type('.gate .sheet input[type="password"]', 'demo-password')
    await page.click('.gate .sheet button[type="submit"]')
    await page.waitForFunction(() => !document.querySelector('.gate') && Boolean(document.querySelector('.quiet-topbar')), { timeout: 12000 })
    await sleep(1200)
    await shot(page, `${prefix}-14-signed-in-hall`)
    const signedIn = await page.evaluate(() => ({
      topbar: document.querySelector('.quiet-topbar')?.innerText ?? null,
      guestFlag: Boolean(document.querySelector('.guest-flag')),
      prompt: document.querySelector('.hall-prompt')?.innerText ?? null,
    }))
    await page.click('[data-action="toggle-hall-menu"]')
    await sleep(300)
    const signedInMenu = await page.evaluate(() => document.querySelector('.hall-menu')?.innerText ?? null)
    await page.evaluate(() => [...document.querySelectorAll('.menu-chip')].find((el) => el.textContent?.trim() === 'Notice board')?.click())
    await sleep(1200)
    const liveBoard = await page.evaluate(() => ({ open: Boolean(document.querySelector('.adv-panel')), text: document.querySelector('.adv-panel')?.innerText?.slice(0, 320) ?? null }))
    await shot(page, `${prefix}-15-live-board`)
    guestFollow = { teaNote, replayAfterSkip, signedIn, signedInMenu, liveBoard }
  }
  await context.close()
  return { arrival, actorPick, actorDebug, lines, options, choiceLayout, returning, report, after, reload, noticeBoard, guestFollow }
}

try {
  const only = process.env.FIRST_NIGHT_ONLY ?? 'all'
  if (only === 'all' || only === 'desktop') {
    console.log('[e2e] desktop lin…')
    result.desktop = await runStory('lin', 'r1-desktop', { width: 1600, height: 900 })
  }
  if (only === 'all' || only === 'mobile') {
    console.log('[e2e] mobile shen…')
    result.mobile = await runStory('shen', 'r1-mobile', { width: 390, height: 844 }, true)
  }
  if (only === 'all' || only === 'skip') {
  console.log('[e2e] skip…')

  const skipContext = await browser.createBrowserContext()
  const skipPage = await skipContext.newPage()
  attachErrors(skipPage, 'skip')
  await skipPage.setViewport({ width: 1366, height: 768 })
  await skipPage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await skipPage.waitForSelector('[data-action="step-inside"]', { timeout: 30000 })
  await sleep(800)
  await skipPage.click('[data-action="step-inside"]')
  await waitStage(skipPage, 'arrival')
  await sleep(500)
  await skipPage.click('[data-action="skip-first-night"]')
  await sleep(800)
  await shot(skipPage, 'r1-desktop-11-skipped')
  result.skip = await skipPage.evaluate(() => ({
    stage: document.querySelector('[data-first-night-stage]')?.getAttribute('data-first-night-stage') ?? 'closed',
    stored: localStorage.getItem('xianxia.first-night.v1'),
    prompt: document.querySelector('.hall-prompt')?.innerText ?? null,
    topbar: Boolean(document.querySelector('.quiet-topbar')),
  }))
  await skipContext.close()
  }
} catch (error) {
  result.ok = false
  result.errors.push(String(error?.stack ?? error))
} finally {
  await browser.close()
}

writeFileSync(`${OUT}/r1-first-night-e2e.json`, JSON.stringify(result, null, 2))
console.log(JSON.stringify({ ok: result.ok, errors: result.errors, desktop: result.desktop?.report?.title, mobile: result.mobile?.report?.title, stored: result.desktop?.after?.stored }, null, 2))
process.exit(result.ok ? 0 : 1)

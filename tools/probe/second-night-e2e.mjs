/** Run against an isolated local Vite dev server. No account or API required. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = process.env.STORY_URL ?? 'http://127.0.0.1:5363/'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
const dir = 'doc/evidence'
mkdirSync(dir, { recursive: true })
const paths = { lin: 'SM_story_bell_clapper_L0', shen: 'SM_story_pine_cone_L0' }
const candle = 'SM_story_candlestick_L0'
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
})
const summary = { passed: false, runs: [], errors: [] }
async function verify(source, ending, width, height) {
  const mobile = width < 600
  const context = await browser.createBrowserContext()
  const p = await context.newPage()
  const report = { source, ending, width, height, requests: [] }
  summary.runs.push(report)
  p.setDefaultTimeout(12000)
  p.on('pageerror', e => summary.errors.push(e.message))
  p.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api/')) report.requests.push(r.method()+' '+new URL(r.url()).pathname) })
  await p.setViewport({ width, height, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 })
  const action = async name => {
    const selector = `[data-action="${name}"]`
    await p.waitForSelector(selector, { visible: true })
    if (mobile) await p.tap(selector)
    else await p.click(selector)
  }
  const story = stage => p.waitForSelector(`[data-second-night][open][data-stage="${stage}"]`, { visible: true })
  const saved = () => p.evaluate(() => ['first','second'].map(key => JSON.parse(localStorage.getItem(`xianxia.${key}-night.v1`))))
  const shot = async label => {
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
    await p.screenshot({ path: `${dir}/r2-${source}-${label}.png` })
  }
  const props = () => p.evaluate(() => {
    const e = window.__tavern, cam = e.camera, out = []
    cam.updateMatrixWorld(true)
    e.scene.updateMatrixWorld(true)
    const dialogTop = document.querySelector('dialog[open]')?.getBoundingClientRect().top ?? innerHeight
    const reportTop = document.querySelector('.report')?.getBoundingClientRect().top ?? innerHeight
    e.scene.traverseVisible(obj => {
      if (!/^SM_story_.*_L0$/.test(obj.name)) return
      for (let parent = obj.parent; parent && parent !== e.scene; parent = parent.parent) {
        if (parent.name === obj.name) return
      }
      let meshes = 0, triangles = 0
      obj.traverseVisible(m => { if (m.isMesh) { meshes++; triangles += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 } })
      const pos = obj.getWorldPosition(cam.position.clone())
      const ndc = pos.clone().project(cam)
      out.push({ asset: obj.name, meshes, triangles, y: pos.y, screen: [Math.round((1+ndc.x)*innerWidth/2),Math.round((1-ndc.y)*innerHeight/2)], dialogTop, reportTop })
    })
    return out
  })
  const check = (models, keys, top) => {
    assert.deepEqual(models.map(m => m.asset).sort(), [...keys].sort())
    for (const m of models) assert.ok(m.meshes && m.triangles > 0 && Math.abs(m.y-top) < 0.002, JSON.stringify(m))
  }
  try {
    await p.goto(url, { waitUntil: 'domcontentloaded' })
    await action('step-inside')
    await p.waitForSelector('[data-first-night-stage=arrival]')
    report.arrival = await props()
    check(report.arrival, [candle], 0.755)
    await action('sit-with-mara')
    for (let n=0; n<3; n++) await action('hear-mara')
    await action('choose-'+source)
    await action('wait-for-return')
    await p.waitForSelector('[data-first-night-stage=report]')
    await p.waitForFunction(() => !window.__tavern.storyShot)
    report.hall = await props()
    check(report.hall, [candle, paths[source]], 0.755)
    if (mobile) {
      for (const model of report.hall) {
        assert.ok(model.screen[0] >= 0 && model.screen[0] <= width && model.screen[1] < model.reportTop, JSON.stringify(model))
      }
    }
    await shot('first-report')
    await action('continue-to-tea')
    await story('arrival')
    await p.waitForFunction(() => !window.__tavern.storyShot)
    const [first, blank] = await saved()
    assert.ok(first.completed && first.choice===source && blank === null)
    assert.equal(await p.evaluate(() => window.__tavern.currentScene()), 'tea_house')
    assert.equal(await p.$eval('dialog[open]', d => d.dataset.sourceChoice), source)
    await action('second-night-advance')
    await story('clue')
    report.clue = await p.$eval('dialog h2', el => el.textContent)
    assert.equal(report.clue, source === 'lin' ? 'The thread in the wick' : 'Two green needles')
    await p.waitForFunction(() => !window.__tavern.storyShot)
    report.tea = await props()
    check(report.tea, [candle, paths[source]], 1.04)
    await shot('clue')
    await action('second-night-advance')
    await story('choice')
    report.layout = await p.evaluate(() => {
      const d = document.querySelector('dialog[open]')
      return { width: innerWidth, height: innerHeight, fits: d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().bottom <= innerHeight + 1 && d.getBoundingClientRect().left >= 0 }
    })
    assert.ok(report.layout.fits)
    await shot('choice')
    await action('second-night-'+ending)
    await story('answering')
    assert.equal((await saved())[1], null)
    await action('second-night-finish')
    await story('report')
    report.title = await p.$eval('dialog h2', el => el.textContent)
    assert.equal(report.title, ending === 'knock' ? 'The low bridge' : 'The last verse')
    await shot('ending')
    await action('second-night-close')
    await p.waitForSelector('.quiet-topbar')
    const final = await saved()
    assert.deepEqual(final, [first, {seen:true, completed:true, sourceChoice:source, ending}])
    assert.deepEqual(await props(), [])
    await action('toggle-hall-menu')
    await action('open-second-night-hall')
    await story('arrival')
    await action('second-night-advance')
    await action('second-night-advance')
    await action('second-night-'+(ending==='knock'?'listen':'knock'))
    await story('answering')
    await action('second-night-skip')
    await p.waitForSelector('.quiet-topbar')
    assert.deepEqual(await saved(), final)
    await p.reload({waitUntil:'domcontentloaded'})
    await action('step-inside')
    await p.waitForSelector('.quiet-topbar')
    assert.deepEqual(await saved(), final)
    check(await props(), [paths[source]], 0.755)
    report.restored = final[1]
    assert.deepEqual(report.requests, [])
    console.log(source, report.clue, report.title, JSON.stringify(report.tea))
  } catch (error) {
    await shot('failure').catch(() => {})
    console.error(await p.evaluate(() => document.body.innerText.slice(-380)).catch(() => ''))
    throw error
  } finally { await context.close() }
}
try {
  await verify('lin','knock',1440,900)
  await verify('shen','listen',390,844)
  assert.deepEqual(summary.errors, [])
  summary.passed = true
} catch (error) {
  summary.errors.push(String(error))
  throw error
} finally {
  await browser.close()
  writeFileSync(`${dir}/r2-second-night.json`, JSON.stringify(summary,null,2)+'\n')
}

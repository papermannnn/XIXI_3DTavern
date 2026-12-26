import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHROME } from './art-r2-visual.mjs'

// 仅走生产构建中玩家实际可见的按钮；不注入调试钩子，不依赖 window.__tavern。
const base = process.argv[2] ?? 'http://127.0.0.1:5645/'
const out = process.argv[3] ?? 'shots/silk-production'
mkdirSync(out, { recursive: true })
const report = { base, errors: [], info: [], requests: [], checks: [], timings: {} }
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, pipe: true, protocolTimeout: 120000,
  args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--disable-background-networking', '--no-proxy-server'] })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 })
  page.on('pageerror', e => report.errors.push(String(e.stack ?? e)))
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); if (m.type() === 'info' && (m.text().startsWith('[silk]') || m.text().startsWith('[town]'))) report.info.push(m.text()) })
  page.on('response', r => {
    if (/manifest-silk\.json|manifest-silk-spring\.json|SM_silk_(?:stalls|spring)_L[01]\.glb|manifest[^/]*\.json/.test(r.url())) report.requests.push({ url: new URL(r.url()).pathname, status: r.status() })
  })
  const t0 = Date.now()
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-action=step-inside]', { visible: true })
  await page.click('[data-action=step-inside]')
  await page.waitForSelector('[data-action=skip-first-night]', { visible: true })
  await page.click('[data-action=skip-first-night]')
  await page.waitForFunction(() => !!document.querySelector('[data-action=toggle-hall-menu]') && !document.querySelector('.loading-card'), { timeout: 90000 })
  report.timings.hallMs = Date.now() - t0
  const enter = await page.evaluate(() => ({ debugHook: typeof window.__tavern, canvas: !!document.querySelector('canvas'), loading: !!document.querySelector('.loading-card') }))
  report.checks.push({ name: '生产版无调试接口泄露', ok: enter.debugHook === 'undefined' && enter.canvas, detail: enter })
  const legacy = new URL(base).searchParams.get('finish') === 'legacy'
  const manifestWait = legacy ? Promise.resolve() : page.waitForResponse(r => r.url().endsWith('/manifest-silk.json') && r.status() === 200, { timeout: 30000 })
  const l0 = legacy ? Promise.resolve() : page.waitForResponse(r => r.url().endsWith('/SM_silk_stalls_L0.glb') && r.status() === 200, { timeout: 30000 })
  const l1 = legacy ? Promise.resolve() : page.waitForResponse(r => r.url().endsWith('/SM_silk_stalls_L1.glb') && r.status() === 200, { timeout: 30000 })
  const t1 = Date.now()
  const mark = (name) => { report.timings[name] = Date.now() - t1 }
  await page.click('[data-action=toggle-hall-menu]'); mark('afterMenuOpen')
  await page.waitForSelector('[data-scene=town]', { visible: true }); mark('afterTownButton')
  await page.click('[data-scene=town]'); mark('afterTownClick')
  await manifestWait; mark('afterManifest'); await l0; mark('afterL0'); await l1; mark('afterL1')
  await page.waitForFunction(() => !document.querySelector('.scene-fade.on') && !document.querySelector('.hall-menu') && !document.querySelector('.loading-card'), { timeout: 90000 }); mark('afterReady')
  report.timings.townEntryMs = Date.now() - t1
  await new Promise(r => setTimeout(r, 800))
  const town = await page.evaluate(() => ({ marketHook: typeof window.__market, sceneFade: document.querySelector('.scene-fade')?.className, canvas: document.querySelector('canvas')?.toDataURL('image/png').length, error: document.querySelector('.loading-card.error')?.textContent ?? null }))
  report.checks.push({ name: '生产版坊市未暴露调试引用', ok: town.marketHook === 'undefined', detail: town.marketHook })
  report.checks.push({ name: legacy ? '旧版坊市可进入（对照）' : '生产版进入坊市并加载两档精模', ok: (legacy || (report.requests.some(r => r.url.endsWith('/manifest-silk.json') && r.status === 200) && report.requests.some(r => r.url.endsWith('_L0.glb') && r.status === 200) && report.requests.some(r => r.url.endsWith('_L1.glb') && r.status === 200))) && !town.error, detail: town })
  await page.screenshot({ path: join(out, 'town-production.png') })
  await page.click('[data-action=toggle-hall-menu]')
  await page.waitForSelector('[data-scene=tavern_hall]', { visible: true })
  await page.click('[data-scene=tavern_hall]')
  await page.waitForFunction(() => !document.querySelector('.scene-fade.on') && !document.querySelector('.hall-menu') && !document.querySelector('.loading-card'), { timeout: 90000 })
  await page.screenshot({ path: join(out, 'hall-production.png') })
  const back = await page.evaluate(() => ({ canvas: !!document.querySelector('canvas'), error: document.querySelector('.loading-card.error')?.textContent ?? null }))
  report.checks.push({ name: '生产版从坊市返回大堂', ok: back.canvas && !back.error, detail: back })
  // 精模单独按需加载：从大堂菜单进入灵泉，不注入或读取开发调试接口。
  const springManifest = legacy ? Promise.resolve() : page.waitForResponse(r => r.url().endsWith('/manifest-silk-spring.json') && r.status() === 200, { timeout: 30000 })
  const springL0 = legacy ? Promise.resolve() : page.waitForResponse(r => r.url().endsWith('/SM_silk_spring_L0.glb') && r.status() === 200, { timeout: 30000 })
  await page.click('[data-action=toggle-hall-menu]')
  await page.waitForSelector('[data-scene=hot_spring]', { visible: true })
  await page.click('[data-scene=hot_spring]')
  await springManifest; await springL0
  await page.waitForFunction(() => !document.querySelector('.scene-fade.on') && !document.querySelector('.hall-menu') && !document.querySelector('.loading-card'), { timeout: 90000 })
  await new Promise(r => setTimeout(r, 400))
  await page.screenshot({ path: join(out, 'spring-production.png') })
  const spring = await page.evaluate(() => ({ debugHook: typeof window.__tavern, marketHook: typeof window.__market, canvas: !!document.querySelector('canvas'), error: document.querySelector('.loading-card.error')?.textContent ?? null }))
  const springRequests = legacy || (report.requests.some(r => r.url.endsWith('/manifest-silk-spring.json') && r.status === 200) && report.requests.some(r => r.url.endsWith('/gltf/SM_silk_spring_L0.glb') && r.status === 200))
  report.checks.push({ name: legacy ? '旧版灵泉可进入（对照）' : '生产版进入灵泉并加载 L0 精模', ok: springRequests && spring.canvas && !spring.error && spring.debugHook === 'undefined' && spring.marketHook === 'undefined', detail: spring })
  report.checks.push({ name: '生产版控制台无错误', ok: report.errors.length === 0, detail: report.errors })
  report.bytes = await page.evaluate(() => performance.getEntriesByType('resource').filter(r => /manifest-silk|SM_silk_(stalls|spring)/.test(r.name)).map(r => ({ file: new URL(r.name).pathname, transfer: r.transferSize, encoded: r.encodedBodySize, decoded: r.decodedBodySize, duration: Math.round(r.duration) })))
  report.ok = report.checks.every(c => c.ok)
  console.log(JSON.stringify(report, null, 2))
} finally { await browser.close() }
writeFileSync(join(out, 'summary.json'), JSON.stringify(report, null, 2))
if (!report.ok) process.exitCode = 1

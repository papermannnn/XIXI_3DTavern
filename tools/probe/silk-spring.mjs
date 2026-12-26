// Local guest only. The default matrix returns a non-zero exit code on ANY failed case.
import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHROME } from './art-r2-visual.mjs'

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:5652/')
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
    base.username || base.password || !base.pathname.endsWith('/') || base.search || base.hash) throw Error('只接受本机开发/预览服务地址（路径以 / 结尾）')
const out = process.argv[3] ?? 'shots/silk-spring-' + Date.now()
const selected = process.argv[4] ?? 'matrix'
if (!['matrix', 'none', 'L0', 'L1', 'both', 'manifest', 'legacy'].includes(selected)) throw Error('未知的灵泉场景测试项')
const manifest = JSON.parse(readFileSync(new URL('../../assets/manifest-silk-spring.json', import.meta.url), 'utf8'))
const originals = JSON.parse(readFileSync(new URL('../../assets/manifest-refine.json', import.meta.url), 'utf8')).assets
const oldKeys = ['SM_spring_cliff_shell_L0', 'SM_spring_far_peaks_L0', 'SM_spring_stone_lantern_L0', 'SM_spring_entry_rock_L0']
const oldCounts = [1, 1, 7, 2]
const oldFaces = oldKeys.reduce((sum, key, i) => sum + originals.find(a => a.asset_key === key).triangles * oldCounts[i], 0)
const names = ['manifest-silk-spring.json', 'gltf/SM_silk_spring_L0.glb', 'gltf/SM_silk_spring_L1.glb']
const allCases = [['desktop', 'none'], ['mobile', 'none', true], ['l0-missing', 'L0'], ['both-missing', 'both'],
  ['manifest-missing', 'manifest'], ['mobile-missing', 'L1', true], ['legacy', 'legacy']]
const cases = selected === 'matrix' ? allCases : [['single', selected, process.argv.includes('--mobile')]]
const record = { base: base.href, checks: [], cases: [], errors: [] }
const check = (name, ok, detail) => record.checks.push({ name, ok: Boolean(ok), detail })
const save = (dir, data) => writeFileSync(join(dir, 'summary.json'), JSON.stringify(data, null, 2) + '\n')
mkdirSync(out, { recursive: true })

// This function runs inside Chrome, where t.hall is a HallRefs and t.hall.root is the scene group.
function observe() {
  const t = window.__tavern, root = t.hall.root
  const kits = root.children.filter(child => /^silk-spring:L[01]$/.test(child.name))
  const kit = kits[0], batches = kit?.children.filter(m => m.isInstancedMesh) ?? []
  const places = t.layout.props.filter(p => p.asset === 'SM_spring_stone_lantern_L0')
  const rocks = t.layout.props.filter(p => p.asset === 'SM_spring_entry_rock_L0')
  const matrix = t.camera.matrixWorld.clone()
  const lampBatches = batches.filter(mesh => mesh.name.startsWith('spring-lamps:'))
  const rockBatches = batches.filter(mesh => mesh.name.startsWith('spring-entry-rocks:'))
  const aligned = batches.length === 6 && lampBatches.length === 4 && rockBatches.length === 2 && places.length === 7 && rocks.length === 2 && lampBatches.every(mesh => mesh.count === places.length && places.every(({ pos }, i) => {
    mesh.getMatrixAt(i, matrix)
    const p = t.camera.position.clone().setFromMatrixPosition(matrix)
    const light = t.venue.lanternLights[i]?.position
    return Math.hypot(p.x - pos[0], p.y - pos[1], p.z - pos[2]) < .001 && light &&
      Math.hypot(p.x - light.x, p.y + 1.37 - light.y, p.z - light.z) < .002
  })) && rockBatches.every(mesh => mesh.count === rocks.length && rocks.every(({ pos }, i) => {
    mesh.getMatrixAt(i, matrix)
    const p = t.camera.position.clone().setFromMatrixPosition(matrix)
    return Math.hypot(p.x - pos[0], p.y - pos[1], p.z - pos[2]) < .001
  }))
  const resources = new Set(), images = new Set()
  let faces = 0, meshes = 0, complete = true
  kit?.traverse(node => {
    if (!node.isMesh) return
    meshes++
    const g = node.geometry, m = node.material
    faces += (g.index?.count ?? g.getAttribute('position').count) * (node.isInstancedMesh ? node.count : 1) / 3
    resources.add(g); resources.add(m)
    if (node.isInstancedMesh) resources.add(node)
    for (const tex of [m.map, m.normalMap]) if (tex) {
      resources.add(tex)
      if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap) images.add(tex.image)
    }
    if (!node.isInstancedMesh) complete &&= Boolean(m.map && m.normalMap && g.getAttribute('color'))
  })
  const disposal = []
  for (const r of resources) {
    const c = { count: 0, type: r.type }
    disposal.push(c)
    r.addEventListener('dispose', () => c.count++)
  }
  window.__springResult = () => ({ released: disposal.filter(c => c.count === 1).length, total: disposal.length,
    bad: disposal.filter(c => c.count !== 1), closed: [...images].every(img => !img.width && !img.height), detached: !kit?.parent })
  return { scene: t.currentScene(), kit: kit?.name ?? null, kits: kits.length, faces: Math.round(faces), meshes, aligned, complete,
    seats: t.hall.seatNodes.size, pool: t.hall.anchorPoints.has('pool'), stats: t.stats(),
    shadows: t.venue.root.getObjectByName('venue-contact-shadows')?.geometry.index.count / 6,
    merged: root.getObjectByName('venue-merged-static')?.children.length ?? 0 }
}

async function exercise(browser, [label, fault, mobile = false]) {
  const dir = selected === 'matrix' ? join(out, label) : out
  mkdirSync(dir, { recursive: true })
  const item = { label, fault, mobile, requests: [], errors: [], injected: [] }
  record.cases.push(item)
  const expect = (name, ok, detail) => check(label + ': ' + name, ok, detail)
  // A fresh guest per case: the previous skip-first-night action persists in localStorage.
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  const legacy = fault === 'legacy'
  const fail = i => (i === 0 && fault === 'manifest') || (i > 0 && (fault === 'both' || fault === 'L' + (i - 1)))
  const first = mobile ? 2 : 1
  const order = legacy ? [] : fault === 'manifest' ? [0] : !mobile && fail(1) ? [0, 1, 2] : [0, first]
  const expected = order.map(i => ({ file: names[i], status: fail(i) ? 404 : 200 }))
  const lod = order.filter(i => i && !fail(i)).map(i => i - 1)[0]
  const kit = lod == null ? null : 'silk-spring:L' + lod
  try {
    page.setDefaultTimeout(45000)
    await page.setCacheEnabled(false)
    await page.setViewport({ width: mobile ? 430 : 1280, height: mobile ? 932 : 720, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile })
    page.on('pageerror', e => item.errors.push(String(e.stack ?? e)))
    page.on('console', m => {
      if (!['error', 'assert'].includes(m.type())) return
      if (item.injected.includes(m.location().url) && /Failed to load resource:.*404/.test(m.text())) return
      item.errors.push(m.text())
    })
    page.on('response', r => {
      const file = new URL(r.url()).pathname
      const matched = names.find(n => file.endsWith('/' + n))
      if (matched) item.requests.push({ file: matched, status: r.status() })
    })
    await page.setRequestInterception(true)
    page.on('request', async req => {
      try {
        const url = new URL(req.url())
        if (['data:', 'blob:'].includes(url.protocol)) return await req.continue()
        if (url.origin !== base.origin || url.pathname.startsWith('/api') || !['GET', 'HEAD'].includes(req.method())) return await req.abort('blockedbyclient')
        if (fail(names.findIndex(n => url.pathname.endsWith('/' + n)))) {
          item.injected.push(req.url())
          return await req.respond({ status: 404, contentType: 'text/plain', body: 'intentional test' })
        }
        await req.continue()
      } catch (e) {
        item.errors.push(String(e))
        if (!req.isInterceptResolutionHandled()) await req.abort().catch(() => {})
      }
    })
    const press = async selector => {
      await page.waitForSelector(selector, { visible: true })
      if (mobile) await page.tap(selector); else await page.click(selector)
    }
    const ready = async id => {
      await page.waitForFunction(scene => {
        const t = window.__tavern, error = document.querySelector('.loading-card.error')
        if (error) throw Error(error.textContent)
        const fade = document.querySelector('.scene-fade')
        return t?.currentScene() === scene && t.stats()?.triangles > 100 && !t.storyActive &&
          document.querySelector('[data-action=toggle-hall-menu]') && !document.querySelector('.loading-card,.hall-menu,.scene-fade.on') &&
          (!fade || +getComputedStyle(fade).opacity === 0)
      }, {}, id)
    }
    const go = async id => {
      await press('[data-action=toggle-hall-menu]')
      await press('.hall-menu [data-scene=' + id + ']')
      await ready(id)
    }
    await page.goto(new URL('?debug=1&finish=' + (legacy ? 'legacy' : 'current'), base).href, { waitUntil: 'domcontentloaded' })
    await press('[data-action=step-inside]')
    await press('[data-action=skip-first-night]')
    await ready('tavern_hall')
    await go('hot_spring')
    const s = item.result = await page.evaluate(observe)
    expect('加载顺序及响应', JSON.stringify(item.requests) === JSON.stringify(expected), item.requests)
    expect('泉池交互与座位', s.scene === 'hot_spring' && s.pool && s.seats === 32 && (legacy || s.shadows === 39), s)
    const faces = kit ? manifest.assets.find(x => x.lod === lod).placed_triangles : 0
    expect('精模档位、七盏灯与入口苔石位置', s.kit === kit && (kit ? s.kits === 1 && s.faces === faces && s.meshes === 8 && s.aligned && s.complete : s.kits === 0 && s.merged > 0), s)
    const hud = await page.addStyleTag({ content: '.topbar,.hud,.footnote,.cue-bar,.hover-tip,.data-banner,.vignette,.touch-layer,.hall-prompt,[data-action=journey-lamp]{display:none!important}' })
    try {
      for (const [name, mood, pos, target] of [['spring', 'afternoon', [0, 2.35, 9.5], [0, 1.35, -2.5]],
          ['night', 'night', [0, 2.35, 9.5], [0, 1.35, -2.5]], ['lamp', 'afternoon', [-1.9, 1.55, 1.5], [-3.55, 1.21, -.4]],
          ['entry', 'afternoon', [-3.17, 1.62, 9.38], [-5.9, 1.37, 6.8]]]) {
        if (!['spring', 'entry'].includes(name) && fault !== 'none') continue
        await page.evaluate(async (mood, pos, target) => {
          const t = window.__tavern
          t.setAtmosphere(mood); t.setFreeCamera(pos, target)
          for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame)
        }, mood, pos, target)
        await page.screenshot({ path: join(dir, name + '.png') })
      }
    } finally { await hud.evaluate(el => el.remove()) }
    await page.evaluate(() => window.__tavern.resetView())
    await go('tavern_hall')
    const drop = item.dispose = await page.evaluate(() => {
      const r = window.__springResult(); delete window.__springResult; return r
    })
    expect('离场资源释放', drop.detached && drop.closed && !drop.bad.length && (kit ? drop.total === 23 : !drop.total), drop)
  } catch (err) { item.errors.push(String(err.stack ?? err)) } finally {
    await context.close()
    expect('无非预期错误', !item.errors.length, item.errors)
    item.ok = record.checks.filter(c => c.name.startsWith(label + ': ')).every(c => c.ok)
    if (selected === 'matrix') save(dir, item)
    console.log(label, item.ok, item.result?.kit, item.result?.stats?.triangles, item.errors[0]?.slice(0, 180))
  }
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, pipe: true, protocolTimeout: 120000,
  args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--disable-background-networking', '--no-proxy-server'] })
try {
  for (const c of cases) await exercise(browser, c)
  if (selected === 'matrix') {
    // Fallback props have already been merged. Prove they are present by comparing complete scene counts.
    const full = record.cases[0].result
    const baseline = full && full.stats.triangles - full.faces + oldFaces
    check('旧资产回退与新资产的面数守恒', baseline > oldFaces && record.cases.every(({ result: s }) =>
      s && s.stats.triangles === baseline - (s.kit ? oldFaces - s.faces : 0)), { baseline, oldFaces })
  }
} catch (err) { record.errors.push(String(err.stack ?? err)) } finally {
  await browser.close()
  record.ok = !record.errors.length && record.cases.length === cases.length && record.checks.every(c => c.ok)
  save(out, record)
  console.log(JSON.stringify({ ok: record.ok, total: record.checks.length, failed: record.checks.filter(c => !c.ok).map(c => c.name), errors: record.errors }))
  if (!record.ok) process.exitCode = 1
}

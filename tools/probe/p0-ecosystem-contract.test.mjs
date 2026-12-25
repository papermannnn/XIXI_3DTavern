import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdirSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const root = process.cwd()
const outDir = `${root}/shots/p0-backend-features`
mkdirSync(outDir, { recursive: true })

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/api/ecosystem'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const COPY = {
  title: '宗门世代档案', subtitle: '此处只记已经落定的事：世代、山河、首领行迹与归来者。',
  rotation_label: '下次轮换', disabled_hint: '宗门档案暂未开启，改日再来翻看。',
  unavailable_hint: '传讯灵简一时失灵，档案暂不可读，稍后再来。',
}
const EMPTY = {
  generation: '', regions: '', bosses: '', traces: '', featured: '',
}
const ROTATION = { period: 'day', next_rotation_at: '2026-12-24T00:00:00Z' }

function normalPage() {
  return {
    enabled: true, degraded: false, rotation: ROTATION, copy: COPY, empty: EMPTY,
    generation: {
      label: '黑风岭·镇山印', theme: '阴脉裂缝一夜裂开三尺，山门外风声渐紧。', stage: '裂缝初开',
      stage_progress: { completed: 1, total: 2, percent: 50 }, started_at: '2026-12-20T02:00:00Z',
      status_summary: '议事厅已开放，阶段要务可查可接。本阶段 1/2 项已有结果。',
      impacts: [{ key: 'impact:abc123', label: '异变', description: '北岭阴脉外溢，山路结霜。', tone: 'warning', tone_label: '警示' }],
    },
    regions: [{ key: 'blackwind_ridge', name: '黑风岭地界', identity_line: '散修线起点之一。', activity_count: 7, featured: true, risk_tone: 'stirred', risk_label: '风声渐紧' }],
    bosses: [{ key: 'boss:abc123', name: '棺山老魈', state_label: '行踪不定 · 带伤', last_interaction: '2026-12-23T04:00:00Z', visible_note: '现身于乱葬盆地·哭棺坡；已知特性：畏火、夜行' }],
    traces: [{ adventurer_name: '归舟客', target_dungeon: '青牛镇·野狼沟', outcome_label: '历练归来', created_at: '2026-12-23T06:00:00Z' }],
    featured: [{ key: 'region:blackwind_ridge', label: '黑风岭地界', reason: '阴脉异变前沿', category: 'region', category_label: '山河' }],
  }
}

const state = {
  page: normalPage(),
  featured: [],
  pageStatus: 200,
  pageMessage: '传讯灵简失灵，请稍后再试',
  pageGetCount: 0,
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('x-xianxia-mock', 'contract')
  if (req.headers.authorization !== 'Bearer eco-test') {
    res.statusCode = 401; res.end(JSON.stringify({ code: 401, message: '未登录', data: null })); return
  }
  if (req.method === 'GET' && url.pathname === '/api/xianxia/ecosystem/page') {
    state.pageGetCount++
    if (state.pageStatus !== 200) {
      res.statusCode = state.pageStatus
      res.end(JSON.stringify({ code: state.pageStatus, message: state.pageMessage, data: null }))
    } else res.end(JSON.stringify({ code: 200, message: 'success', data: state.page }))
    return
  }
  if (req.method === 'GET' && url.pathname === '/api/xianxia/ecosystem/featured') {
    res.end(JSON.stringify({ code: 200, message: 'success', data: { featured: state.featured } }))
    return
  }
  res.statusCode = 404; res.end(JSON.stringify({ code: 404, message: 'not found', data: null }))
})

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('eco-test')
})
after(() => server.close())

const results = {}

test('normal ecosystem page: generation theme, impacts, regions, bosses, traces, featured and server copy preserved verbatim', async () => {
  const page = await mod.fetchEcosystemPage()
  assert.equal(page.copy.title, COPY.title)
  assert.equal(page.copy.subtitle, COPY.subtitle)
  assert.equal(page.generation.theme, '阴脉裂缝一夜裂开三尺，山门外风声渐紧。')
  assert.equal(page.generation.impacts[0].tone_label, '警示')
  assert.equal(page.regions[0].risk_label, '风声渐紧')
  assert.equal(page.bosses[0].state_label, '行踪不定 · 带伤')
  assert.equal(page.traces[0].outcome_label, '历练归来')
  assert.equal(page.featured[0].category_label, '山河')
  results.normal = { title: page.copy.title, impacts: page.generation.impacts.length, regions: page.regions.length, bosses: page.bosses.length }
})

test('partial empty state: server empty.* copy per section preserved (no local invention)', async () => {
  const p = normalPage()
  p.generation = null; p.regions = []; p.bosses = []; p.traces = []; p.featured = []
  p.empty = {
    generation: '本代档案尚未开卷，山门外的风声也还稀疏。', regions: '山河册页尚未展开。',
    bosses: '暂无可以确认的首领行迹。', traces: '江湖上还没有新的归来足迹。', featured: '本周精选尚未定档。',
  }
  state.page = p
  const got = await mod.fetchEcosystemPage()
  assert.equal(got.generation, null)
  assert.equal(got.empty.regions, '山河册页尚未展开。')
  assert.equal(got.empty.traces, '江湖上还没有新的归来足迹。')
  results.partialEmpty = got.empty
})

test('enabled=false and degraded=true are distinct and both show exact server hints', async () => {
  const disabled = normalPage()
  disabled.enabled = false
  disabled.generation = null; disabled.regions = []; disabled.bosses = []; disabled.traces = []; disabled.featured = []
  Object.keys(disabled.empty).forEach(k => { disabled.empty[k] = disabled.copy.disabled_hint })
  state.page = disabled
  const gotDisabled = await mod.fetchEcosystemPage()
  assert.equal(gotDisabled.enabled, false)
  assert.equal(gotDisabled.degraded, false)
  assert.equal(gotDisabled.copy.disabled_hint, '宗门档案暂未开启，改日再来翻看。')

  const degraded = normalPage()
  degraded.enabled = true
  degraded.degraded = true
  degraded.generation = null; degraded.regions = []; degraded.bosses = []; degraded.traces = []; degraded.featured = []
  Object.keys(degraded.empty).forEach(k => { degraded.empty[k] = degraded.copy.unavailable_hint })
  state.page = degraded
  const gotDegraded = await mod.fetchEcosystemPage()
  assert.equal(gotDegraded.enabled, true, 'degraded page is still enabled — must check degraded explicitly')
  assert.equal(gotDegraded.degraded, true)
  assert.equal(gotDegraded.copy.unavailable_hint, '传讯灵简一时失灵，档案暂不可读，稍后再来。')
  results.enabledAndDegraded = { disabledHint: gotDisabled.copy.disabled_hint, degradedHint: gotDegraded.copy.unavailable_hint }
})

test('featured endpoint returns { featured: [] } and populated rows; malformed payloads rejected', async () => {
  state.featured = []
  assert.deepEqual(await mod.fetchEcosystemFeatured(), [])
  state.featured = [{ key: 'trace:123', label: '归舟客', reason: '自野狼沟归来 · 历练归来', category: 'trace', category_label: '行迹' }]
  const rows = await mod.fetchEcosystemFeatured()
  assert.equal(rows[0].category_label, '行迹')

  const broken = normalPage()
  broken.copy = { title: '宗门世代档案' }
  assert.equal(mod.isEcosystemPage(broken), false)
  assert.equal(mod.isEcosystemPage({ ...normalPage(), degraded: 'yes' }), false)
  assert.equal(mod.isEcosystemPage({ ...normalPage(), empty: null }), false)
  state.page = { ...normalPage(), generation: { ...normalPage().generation, impacts: [{ key: 'x' }] } }
  await assert.rejects(mod.fetchEcosystemPage(), /Unable to read the ecosystem archive/)
  results.featuredAndValidation = { rows: rows.length, malformedRejected: true }
})

test('error message pass-through and authoritative refresh (GET count increases, latest server copy returned)', async () => {
  state.pageStatus = 200
  state.page = normalPage()
  await mod.fetchEcosystemPage()
  const before = state.pageGetCount
  state.page = { ...normalPage(), copy: { ...COPY, subtitle: '轮换后的新说明。' } }
  const refreshed = await mod.fetchEcosystemPage()
  assert.equal(state.pageGetCount, before + 1)
  assert.equal(refreshed.copy.subtitle, '轮换后的新说明。')

  state.pageStatus = 503
  state.pageMessage = '灵简传讯受阻，世代档案暂不可读'
  await assert.rejects(mod.fetchEcosystemPage(), err => err instanceof mod.ApiError && err.message === '灵简传讯受阻，世代档案暂不可读' && err.status === 503)
  results.refreshAndError = { getDelta: state.pageGetCount - before, refreshedSubtitle: refreshed.copy.subtitle, error: state.pageMessage }

  writeFileSync(`${outDir}/p0-3-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

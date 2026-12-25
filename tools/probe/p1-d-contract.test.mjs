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
      export * from './src/api/rebirth-subsidy'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const ENTRY = {
  tombstone_id: 42, adventurer_id: 8, name: '旧我', level: 30, realm_key: 'foundation', realm_label: '筑基',
  realm_stage_index: 2, beast_pet_max_tier: 1, claimed: false, is_latest: true, claimable: true, locked_reason: null,
  spirit_stone: 49, contribution: 987, flavor: null, claimed_at: null, died_at: '2026-12-20T08:00:00Z',
  level_target: 5, level_granted: null, level_claimable: true, level_locked_reason: null,
}
function subs(overrides = {}) {
  return { enabled: true, entries: [ENTRY], claimable_count: 1, level_claimable_count: 1, latest_tombstone_id: 42, ...overrides }
}
const FLAVOR = {
  tombstone_id: 42, adventurer_id: 1001, name: '旧我',
  flavor: '前世旧我于筑基一途殒落，宗门赠灵石 49 枚、宗门贡献 987 点。',
  generated_by: 'ai', spirit_stone: 49, contribution: 987,
}
const CLAIM = { tombstone_id: 42, adventurer_id: 1001, name: '旧我', flavor: FLAVOR.flavor, spirit_stone: 49, contribution: 987 }
const LEVEL = { tombstone_id: 42, adventurer_id: 1001, name: '旧我', from_level: 1, to_level: 5, levels_granted: 4, flavor: '修为补至第 5 级。' }

const state = { subs: subs(), note: null, reject: null, malformed: null, log: [] }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (req.headers.authorization !== 'Bearer p1d') { res.statusCode = 401; res.end(JSON.stringify({ code: 401, message: '未登录', data: null })); return }
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  state.log.push({ method: req.method, path: url.pathname + url.search, body })
  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = (data, message = 'success') => send(200, { code: 200, message, data })
  const err = msg => send(400, { code: 400, message: msg, data: null })
  const sub = url.pathname.replace('/api/xianxia', '')

  if (req.method === 'GET' && sub === '/sect/1001') {
    return ok({ sect_name: '青山宗', rebirth_subsidy: state.malformed === 'subs' ? { enabled: 'yes', entries: null } : state.subs, ...(state.note ? { note: state.note } : {}) })
  }
  if (req.method === 'POST' && sub === '/sect/1001/rebirth-subsidy/flavor') {
    if (state.reject) return err(state.reject)
    if (body.tombstone_id !== 42) return err('墓碑编号不合法')
    return ok(FLAVOR, '前世余荫已凝成文案')
  }
  if (req.method === 'POST' && sub === '/sect/1001/rebirth-subsidy/claim') {
    if (state.reject) return err(state.reject)
    state.subs = subs({ entries: [{ ...ENTRY, claimed: true, claimable: false, locked_reason: '这一世的余荫已经领取过了' }], claimable_count: 0 })
    return ok(CLAIM, '已领取前世余荫：灵石 +49、宗门贡献 +987')
  }
  if (req.method === 'POST' && sub === '/sect/1001/rebirth-subsidy/claim-level') {
    if (state.reject) return err(state.reject)
    state.subs = { ...state.subs, entries: [{ ...ENTRY, level_granted: 5, level_claimable: false, level_locked_reason: '这一世的修为已经领取过了' }], level_claimable_count: 0 }
    return ok(LEVEL, '已领取前世余荫：修为补至 5 级（+4）')
  }
  send(404, { code: 404, message: 'not found', data: null })
})

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('p1d')
})
after(() => server.close())
const results = {}

test('rebirth subsidy: nested projection, enabled=false, flavor -> claim -> level with authoritative refetch, errors', async () => {
  const s = await mod.fetchSectRebirthSubsidy(1001)
  assert.equal(s.enabled, true)
  assert.equal(s.entries[0].tombstone_id, 42)
  assert.equal(s.claimable_count, 1)

  const dis = subs({ enabled: false, entries: [], claimable_count: 0, level_claimable_count: 0, latest_tombstone_id: null, note: '重生补贴暂未开放' })
  state.subs = dis
  const got = await mod.fetchSectRebirthSubsidy(1001)
  assert.equal(got.enabled, false)
  assert.equal(got.note, '重生补贴暂未开放')
  state.malformed = 'subs'
  await assert.rejects(mod.fetchSectRebirthSubsidy(1001), /Unable to read the rebirth subsidy state/)
  state.malformed = null
  state.subs = subs()

  state.reject = '重生补贴只能领取最近一世的余荫'
  await assert.rejects(mod.generateRebirthFlavor(1001, 42), err => err.message === '重生补贴只能领取最近一世的余荫')
  await assert.rejects(mod.claimRebirthSubsidy(1001, 42), err => err.message === '重生补贴只能领取最近一世的余荫')
  await assert.rejects(mod.claimRebirthLevel(1001, 42), err => err.message === '重生补贴只能领取最近一世的余荫')
  state.reject = null

  const before = state.log.length
  const flavor = await mod.generateRebirthFlavor(1001, 42)
  assert.equal(flavor.serverMessage, '前世余荫已凝成文案')
  assert.equal(flavor.result.spirit_stone, 49)
  const claim = await mod.claimRebirthSubsidy(1001, 42, flavor.result.flavor)
  assert.equal(claim.serverMessage, '已领取前世余荫：灵石 +49、宗门贡献 +987')
  const level = await mod.claimRebirthLevel(1001, 42)
  assert.equal(level.result.to_level, 5)
  const after = await mod.fetchSectRebirthSubsidy(1001)
  assert.equal(after.claimable_count, 0)
  assert.equal(after.level_claimable_count, 0)
  const seq = state.log.slice(before).map(e => `${e.method} ${e.path}`)
  assert.equal(seq[0], 'POST /api/xianxia/sect/1001/rebirth-subsidy/flavor')
  assert.equal(seq[1], 'POST /api/xianxia/sect/1001/rebirth-subsidy/claim')
  assert.equal(seq[2], 'POST /api/xianxia/sect/1001/rebirth-subsidy/claim-level')
  assert.equal(seq[3], 'GET /api/xianxia/sect/1001')
  results.rebirth = { disabledNote: got.note, claimMessage: claim.serverMessage, levelMessage: level.serverMessage, afterClaimable: after.claimable_count, afterLevelClaimable: after.level_claimable_count }

  writeFileSync(`${outDir}/p1-d-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

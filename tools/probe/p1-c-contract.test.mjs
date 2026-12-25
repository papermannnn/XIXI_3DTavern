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
      export * from './src/api/campaign'
      export * from './src/api/special-dungeons'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const CAMPAIGN = {
  id: 12, revision: 1, title: '黑风岭·镇山印', summary: '阴脉裂缝一夜裂开三尺。', objective: '查明阴脉裂缝并合上镇山铁印。',
  target_dungeons: ['黑风岭·乱葬盆地', '黑风岭·雾涧栈道'], status: 'open', ended_at: null,
  max_active_teams: 1, active_team_count: 0, busy_dungeons: [],
  stage: { title: '裂缝初开', status: 'active', nodes: [{ dungeon: '黑风岭·乱葬盆地', title: '勘验裂缝', objective: '查明范围', result: 'pending', required_for_success: true, evidence_log_id: null, challenge: { recommended_level: 3, brief: '勘验阴脉' } }] },
}
const REPORTS = {
  items: [{ party_name: '探索小队', revision: 1, expedition_log_id: 12345, title: '裂缝初探', summary: '发现了镇山印残片。', outcome: 'succeeded' }],
  page: 1, per_page: 12, total: 1, has_next: false,
}
const SPECIALS = [
  { name: '本命秘境', ticket_item: '本命引路符', level_label: '特殊·只认变异灵根', flavor: '只认先天异色。', target_size: 4, min_size: 3, entry_enabled: true, gate: null, holds_ticket: true, ticket_in_warehouse: false, eligibility_reason: null },
  { name: '驯兽秘境', ticket_item: '驯兽契', level_label: '特殊副本', flavor: '灵兽园共建后开放。', target_size: 4, min_size: 4, entry_enabled: true, gate: { building_key: 'spirit_beast_garden', building_name: '宗门·灵兽园', required_level: 2, current_level: 1, met: false }, eligibility_reason: null },
  { name: '超越之门', ticket_item: '超越试炼凭证', level_label: '特殊副本', flavor: '暂未开放。', target_size: 4, min_size: 3, entry_enabled: false, gate: null },
]

const state = { board: { items: [CAMPAIGN], page: 1, per_page: 12, total: 1, has_next: false, hall_built: true }, reports: REPORTS, specials: SPECIALS, reject: null, malformed: null, log: [] }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (req.headers.authorization !== 'Bearer p1c') { res.statusCode = 401; res.end(JSON.stringify({ code: 401, message: '未登录', data: null })); return }
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  state.log.push({ method: req.method, path: url.pathname + url.search, body })
  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = (data, message = 'success') => send(200, { code: 200, message, data })
  const err = (msg, status = 400) => send(status, { code: status, message: msg, data: null })
  const sub = url.pathname.replace('/api/xianxia', '')

  if (req.method === 'GET' && sub === '/campaign-hall') return ok(state.malformed === 'board' ? { ...state.board, items: [{ id: 12 }] } : state.board)
  let m = sub.match(/^\/campaign-hall\/(\d+)\/reports$/)
  if (req.method === 'GET' && m) {
    if (Number(m[1]) !== 12) return err('事件尚未公开', 404)
    return ok(state.reports)
  }
  if (req.method === 'GET' && sub === '/special-dungeons') return ok(state.malformed === 'specials' ? [{ name: 'x' }] : state.specials)
  m = sub.match(/^\/(\d+)\/create-special-party$/)
  if (req.method === 'POST' && m) {
    if (state.reject) return err(state.reject)
    if (!body.dungeon) return err('请选择要前往的特殊副本')
    return ok({ adventurer_id: 1001, party_id: 77, target_dungeon: body.dungeon, status: 'forming', member_count: 1, target_size: 4, departure_time: null }, `${body.dungeon} 集结小队已建`)
  }
  send(404, { code: 404, message: 'not found', data: null })
})

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('p1c')
})
after(() => server.close())
const results = {}

test('campaign hall: board, stage nodes, reports, hall_built=false, 404 事件尚未公开 verbatim, malformed rejection', async () => {
  const b = await mod.fetchCampaignHall(1, 12)
  assert.equal(b.items[0].title, '黑风岭·镇山印')
  assert.equal(b.items[0].stage.nodes[0].challenge.recommended_level, 3)
  const reports = await mod.fetchCampaignReports(12, 1, 12)
  assert.equal(reports.items[0].outcome, 'succeeded')
  assert.equal(reports.items[0].expedition_log_id, 12345)
  const empty = { ...state.board, items: [], total: 0, hall_built: false }
  state.board = empty
  const got = await mod.fetchCampaignHall()
  assert.equal(got.hall_built, false)
  assert.deepEqual(got.items, [])
  state.board = { items: [CAMPAIGN], page: 1, per_page: 12, total: 1, has_next: false, hall_built: true }
  await assert.rejects(mod.fetchCampaignReports(999), err => err instanceof mod.ApiError && err.status === 404 && err.message === '事件尚未公开')
  state.malformed = 'board'
  await assert.rejects(mod.fetchCampaignHall(), /Unable to read the campaign hall board/)
  state.malformed = null
  results.campaign = { hallBuiltFalse: got.hall_built, reports404: '事件尚未公开', malformedRejected: true }
})

test('special dungeons: array payload, gate, entry_enabled=false, write + authoritative refetch, error verbatim', async () => {
  const list = await mod.fetchSpecialDungeons(1001)
  assert.equal(Array.isArray(list), true)
  assert.equal(list.length, 3)
  assert.equal(list[1].gate.met, false)
  assert.equal(list[2].entry_enabled, false)
  assert.equal(list[0].holds_ticket, true)

  state.malformed = 'specials'
  await assert.rejects(mod.fetchSpecialDungeons(1001), /Unable to read the special dungeon list/)
  state.malformed = null

  state.reject = '【本命秘境】当前暂停开放'
  await assert.rejects(mod.createSpecialParty(1001, '本命秘境'), err => err instanceof mod.ApiError && err.message === '【本命秘境】当前暂停开放')
  state.reject = null

  const before = state.log.length
  const receipt = await mod.createSpecialParty(1001, '本命秘境')
  assert.equal(receipt.serverMessage, '本命秘境 集结小队已建')
  assert.equal(receipt.party.party_id, 77)
  const after = await mod.fetchSpecialDungeons(1001)
  const seq = state.log.slice(before).map(e => `${e.method} ${e.path}`)
  assert.equal(seq[0], 'POST /api/xianxia/1001/create-special-party')
  assert.equal(seq[1], 'GET /api/xianxia/special-dungeons?adventurer_id=1001')
  assert.equal(after.length, 3)
  results.special = { count: list.length, gateMet: list[1].gate.met, entryEnabled: list[2].entry_enabled, createMessage: receipt.serverMessage, writeThenRefetch: true }

  writeFileSync(`${outDir}/p1-c-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

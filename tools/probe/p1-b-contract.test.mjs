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
      export * from './src/api/mentor'
      export * from './src/api/legacy'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

function mentorState(overrides = {}) {
  return {
    enabled: true,
    adventurer: { adventurer_id: 1001, name: '云中鹤', level: 20, realm_key: 'foundation', realm_label: '筑基' },
    rules: { master_min_level: 16, max_apprentices: 2, daily_virtue: 1, weekly_virtue: 3, suppression_enabled: true },
    as_master: { mentorship_count: 0, apprentices: [] },
    as_apprentice: null,
    candidates: {
      masters: [{ adventurer_id: 500, name: '玄诚子', level: 35, realm_label: '金丹', virtue: 6, apprentice_count: 1, can_accept: true, blocked_reason: null }],
      apprentices: [{ adventurer_id: 600, name: '小石', level: 8, realm_label: '炼气', can_accept: true, blocked_reason: null }],
    },
    permissions: { can_recruit: true, recruit_blocked_reason: null, can_seek_master: true, can_graduate: false, graduate_blocked_reason: '当前没有在册师徒关系' },
    courses: {
      daily: { task_key: 'daily', label: '日课', ready: false, claimed: false, virtue_award: 1, description: '同赴秘境。', ready_count: 0, claimed_count: 0 },
      weekly: { task_key: 'weekly', label: '周课', ready: false, claimed: false, virtue_award: 3, description: '同赴秘境。', ready_count: 0, claimed_count: 0 },
    },
    virtue: { total: 0, milestones: [{ key: 'first_lesson', label: '初授衣钵', threshold: 1, reached: false }] },
    leaderboard: { rows: [{ position: 1, adventurer_id: 500, name: '玄诚子', virtue: 6, apprentice_count: 1 }], limit: 20 },
    ...overrides,
  }
}
function legacyState(overrides = {}) {
  return {
    enabled: true,
    legacy: {
      owner_id: 8, legacy_points: 5, spent_points: 2, available_points: 3, tier: 2, tier_label: '薪火初传',
      lifetime_count: 2, applied: false, selected_choice: null,
      unlocked_choices: [
        { key: 'past_chronicle', name: '前尘录', description: '翻开前世见闻。', cost: 2, tier_required: 1, effect_kind: 'qol_display', unlocked: true, available: true, blocked_reason: null, selected: false },
        { key: 'memory_lamp', name: '长明灯', description: '下一世长明。', cost: 20, tier_required: 2, effect_kind: 'qol_display', unlocked: true, available: false, blocked_reason: '道统点数不足：还需 17 点', selected: false },
      ],
    },
    pending_settlement: null, applied: null,
    history: [{ adventurer_id: 7, name: '旧我', realm_key: 'foundation', realm_label: '筑基', quality_score: 240, points_awarded: 6, settled_at: '2026-12-23T12:00:00Z' }],
    summary: { per_life_cap: 6, account_cap: 60, step_per_point: 50, tier_thresholds: [0, 10, 25, 45], max_tier: 4, next_tier_at: 25, points_to_next_tier: 20, no_power_notice: '道统只换开局选项与纪念陈列，不给战力。', quality_source_notice: '道统点数只按生涯质量结算。' },
    ...overrides,
  }
}
const state = { mentor: mentorState(), legacy: legacyState(), reject: null, malformed: null, log: [] }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (req.headers.authorization !== 'Bearer p1b') { res.statusCode = 401; res.end(JSON.stringify({ code: 401, message: '未登录', data: null })); return }
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  state.log.push({ method: req.method, path: url.pathname + url.search, body })
  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = (data, message = 'success') => send(200, { code: 200, message, data })
  const err = msg => send(400, { code: 400, message: msg, data: null })
  const sub = url.pathname.replace('/api/xianxia', '')

  if (req.method === 'GET' && sub === '/mentor/state') return ok(state.malformed === 'mentor' ? { ...state.mentor, enabled: 'yes' } : state.mentor)
  if (req.method === 'POST' && sub === '/mentor/accept') {
    if (state.reject) return err(state.reject)
    state.mentor = mentorState({ as_apprentice: { mentorship_id: 9, master: { adventurer_id: 500, name: '玄诚子', level: 35, realm_key: 'golden_core', realm_label: '金丹' }, joined_at: '2026-12-24T10:00:00Z', daily_ready: false, weekly_ready: false } })
    return ok({ mentorship_id: 9, status: 'active', ok: true, already_bound: false }, '拜师礼成')
  }
  if (req.method === 'POST' && sub === '/mentor/graduate') {
    if (state.reject) return err(state.reject)
    state.mentor = mentorState({ permissions: { ...state.mentor.permissions, can_graduate: false, graduate_blocked_reason: '当前没有在册师徒关系' } })
    return ok({ mentorship_id: 9, status: 'graduated', ok: true, already_graduated: false, role: 'apprentice' }, '已出师')
  }
  if (req.method === 'POST' && sub === '/mentor/course/claim') {
    if (body.task_key !== 'daily' && body.task_key !== 'weekly') return err('请指定日课或周课')
    if (state.reject) return err(state.reject)
    return ok({ ok: true, already_claimed: false, task_key: body.task_key, virtue_award: 1, virtue_after: 1 }, '师门课业已记')
  }
  if (req.method === 'GET' && sub === '/legacy/state') return ok(state.malformed === 'legacy' ? { ...state.legacy, summary: null } : state.legacy)
  if (req.method === 'GET' && sub.startsWith('/legacy/history')) return ok({ ...state.legacy, total: state.legacy.history.length, limit: 10 })
  if (req.method === 'POST' && sub === '/legacy/choose') {
    if (!body.choice_key) return err('请选择一项余荫')
    if (state.reject) return err(state.reject)
    state.legacy = legacyState({ legacy: { ...state.legacy.legacy, selected_choice: body.choice_key, available_points: 3 - 2, unlocked_choices: state.legacy.legacy.unlocked_choices.map(c => ({ ...c, selected: c.key === body.choice_key })) } })
    return ok(state.legacy, '余荫已择定，待下一世开局生效')
  }
  send(404, { code: 404, message: 'not found', data: null })
})

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('p1b')
})
after(() => server.close())
const results = {}

test('mentor: normal, disabled, malformed rejection, accept/graduate/course claim write-then-refetch and errors', async () => {
  const s = await mod.fetchMentorState(1001)
  assert.equal(s.enabled, true)
  assert.equal(s.candidates.masters[0].name, '玄诚子')
  assert.equal(s.courses.daily.virtue_award, 1)
  const dis = mentorState({ enabled: false, disabled_reason: '师门暂未开启，静候宗门颁令。' })
  state.mentor = dis
  const got = await mod.fetchMentorState(1001)
  assert.equal(got.enabled, false)
  assert.equal(got.disabled_reason, '师门暂未开启，静候宗门颁令。')
  state.malformed = 'mentor'
  await assert.rejects(mod.fetchMentorState(1001), /Unable to read the mentorship state/)
  state.malformed = null
  state.mentor = mentorState()

  const seqStart = state.log.length
  const acc = await mod.acceptMentor(1001, 500)
  assert.equal(acc.serverMessage, '拜师礼成')
  const afterAcc = await mod.fetchMentorState(1001)
  assert.equal(afterAcc.as_apprentice.master.adventurer_id, 500)
  const grad = await mod.graduateMentor(1001)
  assert.equal(grad.serverMessage, '已出师')
  const claim = await mod.claimMentorCourse(1001, 'daily')
  assert.equal(claim.serverMessage, '师门课业已记')
  assert.deepEqual(claim.result, { ok: true, already_claimed: false, task_key: 'daily', virtue_award: 1, virtue_after: 1 })
  const seq = state.log.slice(seqStart).map(e => `${e.method} ${e.path}`)
  assert.ok(seq.includes('POST /api/xianxia/mentor/accept') && seq.includes('GET /api/xianxia/mentor/state?adventurer_id=1001'))

  await assert.rejects(mod.claimMentorCourse(1001, 'bogus'), err => err instanceof mod.ApiError && err.message === '请指定日课或周课')
  state.reject = '师门暂未开启，静候宗门颁令'
  await assert.rejects(mod.acceptMentor(1001, 500), err => err.message === '师门暂未开启，静候宗门颁令')
  state.reject = null
  results.mentor = { disabledReason: got.disabled_reason, acceptMessage: acc.serverMessage, graduateMessage: grad.serverMessage, claimMessage: claim.serverMessage }
})

test('legacy: state, history, enabled=false, choose returns full state snapshot, errors', async () => {
  const s = await mod.fetchLegacyState()
  assert.equal(s.enabled, true)
  assert.equal(s.legacy.available_points, 3)
  assert.equal(s.history[0].points_awarded, 6)
  const hist = await mod.fetchLegacyHistory(10)
  assert.equal(hist.total, 1)
  assert.equal(hist.summary.no_power_notice, '道统只换开局选项与纪念陈列，不给战力。')

  const dis = legacyState({ enabled: false, legacy: null, pending_settlement: null, applied: null, history: [] })
  state.legacy = dis
  const got = await mod.fetchLegacyState()
  assert.equal(got.enabled, false)
  assert.equal(got.legacy, null)
  state.malformed = 'legacy'
  await assert.rejects(mod.fetchLegacyState(), /Unable to read the legacy state/)
  state.malformed = null
  state.legacy = legacyState()

  const before = state.log.length
  const chosen = await mod.chooseLegacy('past_chronicle')
  assert.equal(chosen.serverMessage, '余荫已择定，待下一世开局生效')
  assert.equal(chosen.state.legacy.selected_choice, 'past_chronicle')
  assert.equal(chosen.state.legacy.unlocked_choices[0].selected, true)
  assert.ok(state.log.slice(before).some(e => e.method === 'POST' && e.path === '/api/xianxia/legacy/choose'))

  state.reject = '道统点数不足：还需 17 点'
  await assert.rejects(mod.chooseLegacy('memory_lamp'), err => err.message === '道统点数不足：还需 17 点')
  state.reject = null
  await assert.rejects(mod.chooseLegacy(''), /Select a legacy choice first/)
  results.legacy = { disabled: got.enabled, chosen: chosen.state.legacy.selected_choice, chooseMessage: chosen.serverMessage }

  writeFileSync(`${outDir}/p1-b-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

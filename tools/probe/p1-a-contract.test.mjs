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
      export * from './src/api/tianji'
      export * from './src/api/dying'
      export * from './src/api/heart-demon'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const SEGMENTS = [{ key: 'qi_refining:1', label: '炼气·初段' }, { key: 'foundation:2', label: '筑基·中段' }]
const LEADERBOARD = {
  week_key: '2026-W52', segments: SEGMENTS, current_segment: 'qi_refining:1', current_segment_label: '炼气·初段',
  rows: [{ position: 1, adventurer_id: 1001, adventurer_name: '云中鹤', realm_label: '炼气', segment: 'qi_refining:1', score: 7 }],
  my_position: 1,
}
const AFFIXES = [{ key: 'a1', label: '灵气潮汐', text: '灵气涨落加剧。' }]
function tianjiState(overrides = {}) {
  return {
    week_key: '2026-W52', enabled: true, dungeon_name: '天机秘境',
    map: { key: 'tianji', name: '天机秘境·静室', level_label: 'Lv.15-25', min_level: 15, max_level: 25, sync_level: 20, flavor: '镜中映命。', realm_label: '炼气', rule_affixes: AFFIXES, narrative_affixes: [] },
    entry: { ticket_item: '天机令', ticket_required: 1, stamina_required: 80, stamina_cost: 80, target_size: 4, min_size: 3, reward_runs_limit: 2, weekly_token_cap: 10, max_party_size: 4 },
    adventurer: { id: 1001, name: '云中鹤', level: 20, realm_label: '炼气', ticket_count: 1, ticket_holdings: 1, holds_ticket: true, stamina: 90, rewarded_used: 0, rewarded_remaining: 2, can_enter: true, blocked_reason: null },
    leaderboard: LEADERBOARD, weekly_rank_rewards: [{ label: '第 1 名', text: '天机令×1、灵石×60' }], last_week_rank_reward: null,
    ...overrides,
  }
}
const RESCUE = {
  id: 42, adventurer_id: 1001, expedition_log_id: 99, status: 'pending', death_reason: '被阴脉寒气所侵，命悬一线。',
  special_event_type: 'extreme_crisis', special_event_risk_tier: 'extreme_crisis', rescue_ordinal: 1,
  cost_spirit_stones: 500, balance: 600, can_rescue: true, blocked_reason: null,
  window_expires_at: '2026-12-25T04:00:00Z', remaining_seconds: 86400, resolved_at: null, resolved_choice: null,
  severe_trait_id: 7, max_hp_penalty: 0, max_hp_penalty_pct: 30, severe_trait_name: '重伤', recovery_cycles: 3, recovery_cycle_hours: 6,
}
function dyingState(overrides = {}) {
  return {
    adventurer_id: 1001, adventurer_name: '云中鹤', status: 'dying', dying: true, hp: 0, max_hp: 180, spirit_stone: 600,
    rescue: RESCUE,
    consequences: { hp_after_rescue: 1, trait_name: '重伤', max_hp_penalty_pct: 30, recovery_cycles: 3, recovery_cycle_hours: 6, no_expedition_ban_hours: 0 },
    ...overrides,
  }
}
const MIRROR_QUESTIONS = [{ id: 'mirror_q1', prompt: '镜中第一问', options: [{ id: 'q1_a', text: '执念' }, { id: 'q1_b', text: '放下' }] }]
function mirrorState(overrides = {}) {
  return {
    enabled: true, realm_key: 'qi_refining', journey_id: 5, journey_status: 'pursuing',
    key_event_count: 2, threshold: 2, unlocked: true, available: true, unavailable_reason: null,
    questions: MIRROR_QUESTIONS, answered: false, answers: [], answered_at: null,
    demon_form: null, outcome: null, final_trait: null,
    ...overrides,
  }
}
const ARCHIVE = {
  adventurer_id: 1001, adventurer_name: '云中鹤', realm_key: 'qi_refining', journey_id: 5, journey_status: 'pursuing',
  visible: true,
  archive: {
    answered: true, answered_at: '2026-12-24T05:00:00Z', answers: [{ question_id: 'mirror_q1', question_prompt: '镜中第一问', option_id: 'q1_a', option_text: '执念' }],
    demon_form: { key: 'obsession', label: '执念心魔·噬心', title: '噬心之影', description: '执念凝形。', temptation: '再进一步', weakness: '回头是岸', omen: '镜面起雾' },
    outcome: { key: 'break', label: '破', title: '破劫', description: '照见本心，破去执念。', grade: 'break', settled_at: '2026-12-24T05:00:00Z' },
    final_trait: { name: '照心', description: '心魔已破' },
  },
}

const state = { tianji: tianjiState(), dyingPending: [dyingState()], dying: dyingState(), mirror: mirrorState(), archive: null, malformed: null, reject: null, log: [] }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (req.headers.authorization !== 'Bearer p1a') { res.statusCode = 401; res.end(JSON.stringify({ code: 401, message: '未登录', data: null })); return }
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  state.log.push({ method: req.method, path: url.pathname + url.search, body })
  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = (data, message = 'success') => send(200, { code: 200, message, data })
  const err = msg => send(400, { code: 400, message: msg, data: null })
  const sub = url.pathname.replace('/api/xianxia', '')

  if (req.method === 'GET' && sub === '/tianji/state') {
    if (state.reject) return err(state.reject)
    if (state.malformed === 'tianji') return ok({ ...state.tianji, adventurer: null })
    return ok(state.tianji)
  }
  if (req.method === 'GET' && sub === '/tianji/leaderboard') {
    const seg = url.searchParams.get('segment')
    return ok(seg ? { ...LEADERBOARD, current_segment: seg, rows: [] } : LEADERBOARD)
  }
  if (req.method === 'GET' && sub === '/dying/pending') return ok({ items: state.dyingPending })
  if (req.method === 'GET' && sub === '/dying/1001') return ok(state.dying)
  if (req.method === 'POST' && sub === '/dying/1001/rescue') {
    if (state.reject) return err(state.reject)
    state.dyingPending = []
    state.dying = dyingState({ status: 'resting', dying: false, hp: 1, spirit_stone: state.dying.spirit_stone - RESCUE.cost_spirit_stones, rescue: { ...RESCUE, status: 'rescued', can_rescue: false, blocked_reason: '已向宗门求援并救回', resolved_choice: 'rescue' } })
    return ok({ ok: true, status: 'resting', hp: 1, cost_spirit_stones: RESCUE.cost_spirit_stones, spirit_stone: 100 }, '已向宗门求援，修士暂时脱离性命之危')
  }
  if (req.method === 'POST' && sub === '/dying/1001/abandon') {
    if (state.reject) return err(state.reject)
    state.dyingPending = []
    state.dying = dyingState({ status: 'dead', dying: false, hp: 0, rescue: { ...RESCUE, status: 'abandoned', can_rescue: false, resolved_choice: 'abandon' } })
    return ok({ ok: true, status: 'dead', rescue_id: RESCUE.id }, '已放弃救援，修士坐化')
  }
  if (req.method === 'GET' && sub === '/fate/1001/mirror') return ok(state.mirror)
  if (req.method === 'POST' && sub === '/fate/1001/mirror') {
    if (state.reject) return err(state.reject)
    if (!body.answers?.length) return err('请照心镜的每一问各选一个答案')
    state.mirror = mirrorState({ answered: true, answers: body.answers, demon_form: ARCHIVE.archive.demon_form, outcome: ARCHIVE.archive.outcome, final_trait: ARCHIVE.archive.final_trait })
    state.archive = ARCHIVE
    return ok(state.mirror, '照心镜已照见你的答案')
  }
  if (req.method === 'GET' && sub === '/fate/1001/heart-demon') {
    if (!state.archive) return err('这位修士尚未在照心镜前留下痕迹')
    return ok(state.archive)
  }
  send(404, { code: 404, message: 'not found', data: null })
})

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('p1a')
})
after(() => server.close())
const results = {}

test('tianji: state, enabled=false, segment leaderboard, malformed rejection, error pass-through', async () => {
  const s = await mod.fetchTianjiState(1001)
  assert.equal(s.enabled, true)
  assert.equal(s.week_key, '2026-W52')
  assert.equal(s.map.rule_affixes[0].label, '灵气潮汐')
  assert.equal(s.adventurer.holds_ticket, true)
  const lb = await mod.fetchTianjiLeaderboard({ adventurerId: 1001, segment: 'foundation:2' })
  assert.equal(lb.current_segment, 'foundation:2')
  assert.deepEqual(lb.rows, [])

  const dis = tianjiState({ enabled: false, adventurer: { ...tianjiState().adventurer, can_enter: false, blocked_reason: '本周天机尚未启封' } })
  state.tianji = dis
  const got = await mod.fetchTianjiState(1001)
  assert.equal(got.enabled, false)
  assert.equal(got.adventurer.blocked_reason, '本周天机尚未启封')

  state.malformed = 'tianji'
  await assert.rejects(mod.fetchTianjiState(1001), /Unable to read the Tianji Pavilion state/)
  state.malformed = null
  state.reject = '绘图灵简暂时失灵'
  await assert.rejects(mod.fetchTianjiState(1001), err => err instanceof mod.ApiError && err.message === '绘图灵简暂时失灵')
  state.reject = null
  state.tianji = tianjiState()
  results.tianji = { enabledFalse: got.adventurer.blocked_reason, malformedRejected: true }
})

test('dying: cost only from server (never hardcoded), rescue/abandon message pass-through, write-then-refetch', async () => {
  const pending = await mod.fetchDyingPending()
  assert.equal(pending.items.length, 1)
  assert.equal(pending.items[0].rescue.cost_spirit_stones, RESCUE.cost_spirit_stones)
  const detail = await mod.fetchDyingState(1001)
  assert.equal(detail.dying, true)
  assert.equal(detail.rescue.remaining_seconds, 86400)

  state.reject = '灵石不足（需要 777，当前 600）'
  await assert.rejects(mod.rescueDying(1001, RESCUE.id), err => err instanceof mod.ApiError && err.message === '灵石不足（需要 777，当前 600）')
  state.reject = null

  const before = state.log.length
  const receipt = await mod.rescueDying(1001, RESCUE.id)
  assert.equal(receipt.serverMessage, '已向宗门求援，修士暂时脱离性命之危')
  assert.equal(receipt.result.cost_spirit_stones, RESCUE.cost_spirit_stones)
  const seq = state.log.slice(before).map(e => `${e.method} ${e.path}`)
  assert.ok(seq.includes('POST /api/xianxia/dying/1001/rescue'))
  const afterPending = await mod.fetchDyingPending()
  const afterState = await mod.fetchDyingState(1001)
  assert.deepEqual(afterPending.items, [])
  assert.equal(afterState.status, 'resting')
  assert.equal(afterState.dying, false)

  // Abandon branch
  state.dyingPending = [dyingState()]
  state.dying = dyingState()
  const ab = await mod.abandonDying(1001, RESCUE.id)
  assert.equal(ab.serverMessage, '已放弃救援，修士坐化')
  const dead = await mod.fetchDyingState(1001)
  assert.equal(dead.status, 'dead')
  results.dying = { serverCost: RESCUE.cost_spirit_stones, rescueMessage: receipt.serverMessage, abandonMessage: ab.serverMessage, afterRescueStatus: afterState.status, afterAbandonStatus: dead.status }
})

test('heart-demon mirror: disabled/unavailable, questions submission, archive refetch, error pass-through', async () => {
  const dis = mirrorState({ enabled: false, unlocked: false, available: false, unavailable_reason: 'disabled', questions: [] })
  state.mirror = dis
  const got = await mod.fetchMirrorState(1001)
  assert.equal(got.enabled, false)
  assert.equal(got.unavailable_reason, 'disabled')

  state.mirror = mirrorState()
  await assert.rejects(mod.fetchHeartDemonArchive(1001), err => err.message === '这位修士尚未在照心镜前留下痕迹')
  state.reject = '照心镜的问题已经失效，请刷新后再选'
  await assert.rejects(mod.submitMirrorAnswers(1001, [{ question_id: 'mirror_q1', option_id: 'q1_a' }]), err => err.message === '照心镜的问题已经失效，请刷新后再选')
  state.reject = null

  const before = state.log.length
  const receipt = await mod.submitMirrorAnswers(1001, [{ question_id: 'mirror_q1', option_id: 'q1_a' }])
  assert.equal(receipt.serverMessage, '照心镜已照见你的答案')
  assert.equal(receipt.state.answered, true)
  assert.equal(receipt.state.demon_form.key, 'obsession')
  const archive = await mod.fetchHeartDemonArchive(1001)
  assert.equal(archive.archive.outcome.key, 'break')
  const seq = state.log.slice(before).map(e => `${e.method} ${e.path}`)
  assert.ok(seq.indexOf('POST /api/xianxia/fate/1001/mirror') >= 0 && seq.indexOf('GET /api/xianxia/fate/1001/heart-demon') > seq.indexOf('POST /api/xianxia/fate/1001/mirror'))
  results.mirror = { disabledReason: got.unavailable_reason, outcome: archive.archive.outcome.key, writeThenRefetch: true }

  writeFileSync(`${outDir}/p1-a-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

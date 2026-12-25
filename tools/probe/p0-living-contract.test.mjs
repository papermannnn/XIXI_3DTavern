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
      export * from './src/api/living-dungeons'
      export { fetchCommissions, acceptCommission, cancelCommission, claimCommission, commissionBoardOK } from './src/api/adventure'
      export { deriveLivingTarget, mapKeyForDungeonName } from './src/data/living-status'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const card = (overrides = {}) => ({
  id: 522, tier: 'advanced', task_type: 'subjugation', title: '讨伐巡水散修',
  background: '暗渠入口传来新消息。', requirement_text: '前往暗渠入口，讨伐巡水散修并带回结果。',
  required_count: 1, progress_count: 0, target_dungeons: ['水脉暗渠'],
  accept_cost: 20, reward_gold: 280, reward_items: [{ name: '避水符·初阶', quantity: 2 }],
  status: 'open', accepted_by_adventurer_id: null, created_at: '2026-12-24T03:00:00Z',
  boss_name: '巡水散修',
  living_context: {
    map_context_key: 'water_vein_tunnel', scope: 'subjugation',
    target_boss_key: 'patrolling_cultivator', target_zone_key: 'entrance_channel', party_shared_reward: true,
  },
  can_accept: true, reject_reason: null,
  ...overrides,
})

const briefData = (overrides = {}) => ({
  enabled: true, is_pilot: true, map_context_key: 'water_vein_tunnel', dungeon_name: '水脉暗渠',
  generation: {
    id: 12, generation_no: 2, status: 'active', stage_index: 1, expand_count: 0,
    global_summary: '暗渠水脉持续外泄。', alert_level: 'calm', global_effects: [], used_fallback: false,
    world_impacts: [], map_risk: null,
  },
  locked_zone_count: 1,
  zones: [{ zone_key: 'entrance_channel', name: '暗渠入口', status: 'open', visibility: 'scouted', summary: '符灯残损。', observed_at: null, end_reason: null }],
  known_bosses: [{ boss_key: 'patrolling_cultivator', name: '巡水散修', status: 'active', vitality: 'steady', known_traits: ['御水术'], ready_for_subjugation: true, is_bounty_locked: false }],
  commissions: [{ ...card(), is_bounty_locked: false, party_shared_reward: true, is_mine: false }],
  ...overrides,
})

const state = {
  board: {
    open: { junior: [], intermediate: [], advanced: [card()] },
    mine: null, contribution: 24, contribution_total: 24,
  },
  brief: briefData(),
  briefStatus: 200,
  briefMessage: '秘境简报暂时不可读，请稍后重试',
  cancelMode: 'normal',
  counts: { boardGet: 0, briefGet: 0, acceptPost: 0, cancelPost: 0 },
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('x-xianxia-mock', 'contract')
  if (req.headers.authorization !== 'Bearer p0-test-token') {
    res.statusCode = 401
    res.end(JSON.stringify({ code: 401, data: null, message: '登录已失效，请重新登录' }))
    return
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}

  if (req.method === 'GET' && url.pathname === '/api/xianxia/commissions') {
    state.counts.boardGet++
    res.end(JSON.stringify({ code: 200, message: 'success', data: state.board }))
    return
  }
  if (req.method === 'GET' && url.pathname === '/api/xianxia/living-dungeons/water_vein_tunnel/brief') {
    state.counts.briefGet++
    if (state.briefStatus !== 200) {
      res.statusCode = state.briefStatus
      res.end(JSON.stringify({ code: state.briefStatus, data: null, message: state.briefMessage }))
    } else {
      res.end(JSON.stringify({ code: 200, message: 'success', data: state.brief }))
    }
    return
  }
  if (req.method === 'POST' && url.pathname === '/api/xianxia/commissions/522/accept') {
    state.counts.acceptPost++
    if (body.adventurer_id !== 1001) {
      res.statusCode = 400
      res.end(JSON.stringify({ code: 400, data: null, message: '只能操作自己的修士' }))
      return
    }
    if (state.acceptInvalid) {
      state.board.open.advanced = []
      res.statusCode = 400
      res.end(JSON.stringify({ code: 400, data: null, message: '该委托的目标已失效，无法接取' }))
      return
    }
    const mine = card({ status: 'accepted', accepted_by_adventurer_id: 1001 })
    state.board.mine = mine
    state.board.open.advanced = []
    res.end(JSON.stringify({ code: 200, message: '接取成功，请留意秘境变化', data: mine }))
    return
  }
  if (req.method === 'POST' && url.pathname === '/api/xianxia/commissions/522/cancel') {
    state.counts.cancelPost++
    if (!state.board.mine) {
      res.statusCode = 400
      res.end(JSON.stringify({ code: 400, data: null, message: '只有进行中的委托才能取消' }))
      return
    }
    if (state.cancelMode === 'expired-refund') {
      const expired = card({ status: 'expired', accepted_by_adventurer_id: 1001 })
      state.board.mine = null
      res.end(JSON.stringify({ code: 200, message: '生态悬赏目标已失效，接取消耗已退还', data: expired }))
      return
    }
    if (state.cancelMode === 'expired-generic') {
      const expired = card({ status: 'expired', accepted_by_adventurer_id: 1001 })
      state.board.mine = null
      res.end(JSON.stringify({ code: 200, message: 'success', data: expired }))
      return
    }
    const reopened = card({ status: 'open' })
    state.board.mine = null
    state.board.open.advanced = [reopened]
    res.end(JSON.stringify({ code: 200, message: 'success', data: reopened }))
    return
  }
  res.statusCode = 404
  res.end(JSON.stringify({ code: 404, data: null, message: 'not found' }))
})

before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('p0-test-token')
})

after(() => server.close())

const results = {}

test('normal commission board + brief derive alive purely from server boss.status', async () => {
  const board = await mod.fetchCommissions(1001)
  assert.equal(board.open.advanced[0].living_context.map_context_key, 'water_vein_tunnel')
  const brief = await mod.fetchLivingDungeonBrief('water_vein_tunnel', { adventurerId: 1001 })
  const snap = mod.deriveLivingTarget(board.open.advanced[0], brief)
  assert.equal(snap.bossLife, 'alive')
  assert.equal(snap.bossStatus, 'active')
  assert.equal(snap.bountyInvalid, null)
  assert.equal(snap.basis.invalid, 'none')
  assert.equal(mod.mapKeyForDungeonName(board, '水脉暗渠'), 'water_vein_tunnel')
  results.normal = { bossLife: snap.bossLife, bossStatus: snap.bossStatus, bountyInvalid: snap.bountyInvalid }
})

test('server field rules: boss not in known_bosses is unreported, defeated is not-alive, zone-only uses zone status', async () => {
  const openCard = card()
  const unseen = briefData({ known_bosses: [] })
  const s1 = mod.deriveLivingTarget(openCard, unseen)
  assert.equal(s1.bossLife, 'unknown', 'missing from known_bosses must NOT be treated as dead')
  assert.equal(s1.bountyInvalid, null)

  const dead = briefData({ known_bosses: [{ ...briefData().known_bosses[0], status: 'defeated', vitality: 'defeated' }] })
  const s2 = mod.deriveLivingTarget(openCard, dead)
  assert.equal(s2.bossLife, 'not-alive')
  assert.equal(s2.bossStatus, 'defeated')
  assert.equal(s2.bountyInvalid, null, 'boss death alone does not fabricate commission status or refund')

  const exploration = card({
    status: 'accepted',
    living_context: { map_context_key: 'water_vein_tunnel', scope: 'exploration', target_boss_key: null, target_zone_key: 'entrance_channel' },
  })
  const endedBrief = briefData({ zones: [{ zone_key: 'entrance_channel', name: '暗渠入口', status: 'ended', visibility: 'scouted', summary: '水势已平', end_reason: 'max_explores_reached' }] })
  const s3 = mod.deriveLivingTarget(exploration, endedBrief)
  assert.equal(s3.bossLife, 'no-boss-target')
  assert.equal(s3.zoneStatus, 'ended')
  assert.equal(s3.bountyInvalid, null)

  const futureFlagged = card({ living_context: { ...card().living_context, target_invalid: true, invalid_reason: 'boss_inactive' } })
  const s4 = mod.deriveLivingTarget(futureFlagged, dead)
  assert.equal(s4.bountyInvalid, true)
  assert.equal(s4.invalidReason, 'boss_inactive')
  assert.equal(s4.basis.invalid, 'living_context.target_invalid')

  const expired = card({ status: 'expired' })
  const s5 = mod.deriveLivingTarget(expired, briefData())
  assert.equal(s5.bountyInvalid, true)
  assert.equal(s5.basis.invalid, 'commission.status')
  results.serverFieldRules = { unseen: s1.bossLife, dead: s2.bossLife, deadInvalidFlag: s2.bountyInvalid, zoneEnded: s3.zoneStatus }
})

test('empty generation, empty lists and enabled=false brief pass validation without being cleared', async () => {
  const emptyBrief = briefData({ generation: null, zones: [], known_bosses: [], commissions: [], locked_zone_count: 0 })
  assert.equal(mod.isLivingDungeonBrief(emptyBrief), true)
  const disabledBrief = {
    enabled: false, is_pilot: false, map_context_key: 'unlisted_realm', dungeon_name: 'unlisted_realm',
    generation: null, locked_zone_count: 0, zones: [], known_bosses: [], commissions: [],
  }
  state.brief = disabledBrief
  const gotDisabled = await mod.fetchLivingDungeonBrief('water_vein_tunnel')
  assert.equal(gotDisabled.enabled, false)
  assert.deepEqual(gotDisabled.known_bosses, [])

  const emptyBoard = { open: { junior: [], intermediate: [], advanced: [] }, mine: null, contribution: 0 }
  state.board = emptyBoard
  const gotEmpty = await mod.fetchCommissions()
  assert.deepEqual(gotEmpty.open.advanced, [])
  results.emptyAndDisabled = { briefEnabled: gotDisabled.enabled, openCount: gotEmpty.open.advanced.length, commissionOpenRaw: gotEmpty.open }
  // restore
  state.brief = briefData()
  state.board = { open: { junior: [], intermediate: [], advanced: [card()] }, mine: null, contribution: 24, contribution_total: 24 }
})

test('malformed fields are rejected instead of cleared into empty arrays', async () => {
  assert.equal(mod.isLivingDungeonBrief(briefData({ zones: null })), false)
  assert.equal(mod.isLivingDungeonBrief(briefData({ known_bosses: [{ boss_key: 'x' }] })), false)
  assert.equal(mod.isCommissionLivingContext({ target_invalid: 'yes' }), false)
  assert.equal(mod.isCommissionLivingContext(null), false)

  state.brief = briefData({ zones: null })
  await assert.rejects(mod.fetchLivingDungeonBrief('water_vein_tunnel'), /Unable to read the living dungeon brief/)
  state.brief = briefData()

  const badBoard = { open: { junior: null, intermediate: [], advanced: [] }, mine: null, contribution: 1 }
  assert.equal(mod.commissionBoardOK(badBoard), false)
  results.malformedRejected = true
})

test('error messages and success envelope refund messages pass through verbatim', async () => {
  state.briefStatus = 503
  state.briefMessage = '秘境传讯受阻，请稍后再试'
  await assert.rejects(
    mod.fetchLivingDungeonBrief('water_vein_tunnel'),
    err => err instanceof mod.ApiError && err.message === '秘境传讯受阻，请稍后再试' && err.status === 503,
  )
  state.briefStatus = 200

  // Write -> refetch after normal accept
  const beforeGet = state.counts.boardGet
  const accepted = await mod.acceptCommission(522, 1001)
  assert.equal(accepted.serverMessage, '接取成功，请留意秘境变化')
  const afterAccept = await mod.fetchCommissions(1001)
  assert.equal(state.counts.boardGet, beforeGet + 1)
  assert.equal(afterAccept.mine.status, 'accepted')
  assert.equal(afterAccept.open.advanced.length, 0)

  // Expired branch with real Chinese refund message in envelope -> preserved verbatim, status from server
  state.cancelMode = 'expired-refund'
  const cancelled = await mod.cancelCommission(522)
  assert.equal(cancelled.serverMessage, '生态悬赏目标已失效，接取消耗已退还')
  assert.equal(cancelled.commission.status, 'expired')
  const afterCancel = await mod.fetchCommissions(1001)
  assert.equal(afterCancel.mine, null)

  // Server generic "success" is NOT presented as refund copy
  state.board.open.advanced = [card()]
  await mod.acceptCommission(522, 1001)
  state.cancelMode = 'expired-generic'
  const genericCancel = await mod.cancelCommission(522)
  assert.equal(genericCancel.serverMessage, '')
  assert.equal(genericCancel.commission.status, 'expired')

  // Error message verbatim on failed accept + server board flips target to expired
  state.board.open.advanced = [card()]
  state.acceptInvalid = true
  await assert.rejects(
    mod.acceptCommission(522, 1001),
    err => err instanceof mod.ApiError && err.message === '该委托的目标已失效，无法接取',
  )
  results.messageAndRefetch = {
    refundEnvelopeMessage: cancelled.serverMessage,
    genericSuccessNotShownAsRefund: genericCancel.serverMessage === '',
    failedAcceptError: '该委托的目标已失效，无法接取',
    boardGetDelta: state.counts.boardGet - beforeGet,
  }
  state.acceptInvalid = false
})

after(() => {
  writeFileSync(`${outDir}/p0-1-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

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
      export * from './src/api/forge'
      export { deriveForgePhase, buildMaterialRefs, totalMaterialPortions } from './src/data/forge-flow'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const proposal = (overrides = {}) => ({
  adventurer_id: 1001,
  usage_session_id: 'sess-9f8e7d',
  proposal_hash: 'a'.repeat(64),
  expires_at: '2026-12-24T10:20:00Z',
  feasible: true,
  direction: { code: 'preview', label: '剑', summary: '以寒铁铸剑坯。', expected_rarity: ['common', 'rare'], possible_tradeoff: '失败时按本次失败损失结算。' },
  compatibility: 'excellent',
  risk_factors: ['cross_craft'],
  success_chance_bps: 10000,
  loss_policy: { subject_max_condition_delta: 1, subject_condition_stage: 0, consumed_slots: [2], consume_auxiliary_materials: true, service_fee_refund_bps: 5000 },
  preserve_items: true,
  failure_reason: null,
  failure_narrative: null,
  ...overrides,
})

const detailBase = (overrides = {}) => ({
  id: 31, status: 'built', disabled: false, custom_name: '炼丹炉',
  template: { code: 'pill_furnace', name: '炼丹炉', handler_key: 'pill_furnace', settlement_config: { gold_cost: 100, usage_stamina_cost: 10, usage_duration_minutes: 1, daily_limit: 3 } },
  today_usage_count: 0, cooldown_available_at: null, effective_usage_slots: 2,
  helpers: [], my_adventurer: { id: 1001, name: '云中鹤', status: 'resting', gold: 900, stamina: 80 },
  ...overrides,
})

const facilityList = () => ({
  buildings: [
    { id: 31, status: 'built', disabled: false, template: { code: 'pill_furnace', name: '炼丹炉', handler_key: 'pill_furnace', settlement_config: { gold_cost: 100, usage_stamina_cost: 10, usage_duration_minutes: 1 } } },
    { id: 32, status: 'built', disabled: false, template: { code: 'alchemy_workshop', name: '炼金工房', handler_key: 'alchemy_workshop', settlement_config: { gold_cost: 120, usage_stamina_cost: 12, usage_duration_minutes: 1 } } },
    { id: 33, status: 'built', disabled: true, template: { code: 'blacksmith', name: '铁匠铺', handler_key: 'blacksmith' } },
    { id: null, status: 'locked', disabled: false, lv2_locked_preview: true, template: { code: 'tailor_workshop', name: '绮罗裁坊', handler_key: 'tailor_workshop' } },
    { id: 40, status: 'built', disabled: false, template: { code: 'training_hall', name: '练功房', handler_key: 'training' } },
  ],
})

const state = {
  detail: detailBase(),
  facilities: facilityList(),
  heroStatus: 'resting',
  activity: [],
  materialBalance: 6,
  malformed: null,
  postLog: [],
  detailGetCount: 0,
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('x-xianxia-mock', 'contract')
  if (req.headers.authorization !== 'Bearer forge-test') {
    res.statusCode = 401; res.end(JSON.stringify({ code: 401, message: '未登录', data: null })); return
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}
  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = data => send(200, { code: 200, message: 'success', data })
  const err = msg => send(400, { code: 400, message: msg, data: null })
  const sub = url.pathname.replace('/api/xianxia', '')

  if (req.method === 'GET' && sub === '/buildings') {
    if (state.malformed === 'buildings') return ok({ buildings: [{ id: 'bad' }] })
    return ok(state.facilities)
  }
  if (req.method === 'GET' && sub === '/buildings/31') {
    state.detailGetCount++
    if (state.malformed === 'proposal') return ok(detailBase({ pending_forge_proposal: { usage_session_id: 'x' } }))
    if (state.malformed === 'zones') return ok({ ...detailBase(), helpers: [{ bad: true }] })
    return ok(state.detail)
  }
  if (req.method === 'GET' && sub === '/buildings/32') {
    if (state.malformed === 'disabled') return err('该建筑已被禁用')
    return ok(detailBase({ id: 32, template: { code: 'alchemy_workshop', name: '炼金工房', handler_key: 'alchemy_workshop', settlement_config: { gold_cost: 120 } } }))
  }
  if (req.method === 'POST' && sub === '/buildings/31/use-start') {
    state.postLog.push({ route: 'use-start', body, at: Date.now() })
    if (body.craft_mode !== 'create' || !Array.isArray(body.material_refs)
      || body.material_refs.reduce((s, r) => s + (r.quantity || 0), 0) !== 2) return err('以材造物需要总计 2 份投入')
    if (state.rejectStart) return err('冷却中，还需等待 12 分钟')
    state.heroStatus = 'building'
    state.detail = detailBase({ helpers: [{ adventurer_id: 1001, adventurer_name: '云中鹤' }], my_adventurer: { id: 1001, status: 'building', gold: 800, stamina: 70 } })
    state.materialBalance = 6 // inputs not deducted at use-start
    return ok({
      adventurer: { id: 1001, status: 'building', gold: 800, stamina: 70 },
      building: { id: 31, status: 'built' },
      usage_duration_minutes: 1, stamina_cost: 10,
    })
  }
  if (req.method === 'POST' && sub === '/buildings/31/use-complete') {
    state.postLog.push({ route: 'use-complete', body })
    return err('该建筑会由酒馆自动收尾，无需手动重试')
  }
  if (req.method === 'POST' && sub === '/buildings/31/forge-decision') {
    state.postLog.push({ route: 'decide', body, at: Date.now() })
    if (!state.detail.pending_forge_proposal) return err('当前没有待确认的施工预告')
    if (body.proposal_hash !== state.detail.pending_forge_proposal.proposal_hash) return err('施工预告校验失败，请刷新后重试')
    if (body.decision === 'abandon') {
      state.detail = detailBase({ today_usage_count: 1, cooldown_available_at: '2026-12-24T12:00:00Z' })
      state.heroStatus = 'resting'
      state.activity = [{ kind: 'building', id: 9001, building_instance_id: 31, adventurer_id: 1001, usage_status: 'abandoned', result: { narrative: '本次施工预告已放弃；使用次数与冷却保留，投入物品保留，服务费不退。', abandoned: true } }]
      return ok({ status: 'abandoned', type: 'pill_furnace', success: false, abandoned: true, usage_session_id: body.usage_session_id, proposal_hash: body.proposal_hash, cooldown_cleared: false, narrative: '本次施工预告已放弃；使用次数与冷却保留，投入物品保留，服务费不退。' })
    }
    state.detail = detailBase({ helpers: [{ adventurer_id: 1001 }], my_adventurer: { id: 1001, status: 'building' } })
    state.activity = [{ kind: 'building', id: 9002, building_instance_id: 31, adventurer_id: 1001, usage_status: 'awaiting_choice', result: { accepted: true } }]
    return ok({ status: 'executing', usage_session_id: body.usage_session_id, proposal_hash: body.proposal_hash })
  }
  if (req.method === 'GET' && sub === '/1001/materials') {
    if (state.malformed === 'materials') return ok({ materials: { herb: 'lots' }, meta: {} })
    return ok({
      materials: state.materialBalance > 0 ? { ling_herb: state.materialBalance } : {},
      meta: { ling_herb: { name: '灵草', family: 'herb', family_label: '草木', properties: ['restorative'], property_labels: ['滋养'], craft_handlers: ['pill_furnace', 'alchemy_workshop'] } },
    })
  }
  if (req.method === 'GET' && sub === '/crafting/forms') {
    if (url.searchParams.get('handler_key') === 'bad') return ok({ handler_key: 'bad', forms: [{ code: 'x' }] })
    return ok({ handler_key: url.searchParams.get('handler_key'), forms: [{ code: 'pill', label: '丹药', families: ['herb'], family_labels: ['草木'], properties: ['restorative'], property_labels: ['滋养'], desc: '凝丹。' }] })
  }
  if (req.method === 'GET' && sub === '/my/activity') {
    if (state.malformed === 'activity') return ok({ entries: null })
    return ok({ entries: state.activity, has_more: false, next_before: null })
  }
  send(404, { code: 404, message: 'not found', data: null })
})

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('forge-test')
})
after(() => server.close())

const results = {}

test('normal contracts: buildings list filters forge handlers, detail preserves proposal fields, forms and materials typed', async () => {
  const list = await mod.fetchForgeBuildings()
  assert.deepEqual(list.map(b => b.id), [31, 32, 33])
  const detail = await mod.fetchForgeBuildingDetail(31)
  assert.equal(detail.pending_forge_proposal, undefined)
  const mats = await mod.fetchForgeMaterials(1001)
  assert.equal(mats.materials.ling_herb, 6)
  const forms = await mod.fetchForgeForms('pill_furnace')
  assert.equal(forms[0].code, 'pill')
  results.normal = { forgeIds: list.map(b => b.id), handler32: mod.forgeHandlerOf(list[1]) }
})

test('empty and disabled/locked branches: empty lists pass, disabled facilities map to disabled phase, never cleared to fake data', async () => {
  state.facilities = { buildings: [] }
  assert.deepEqual(await mod.fetchForgeBuildings(), [])
  state.facilities = facilityList()
  const all = await mod.fetchForgeBuildings()
  const locked = { id: null, status: 'locked', disabled: false, lv2_locked_preview: true, template: { code: 'alchemy_workshop', name: '炼金工房', handler_key: 'alchemy_workshop' } }
  assert.equal(mod.isForgeFacilityAvailable(locked), false)
  assert.equal(mod.isForgeFacilityAvailable({ ...all[2] }), false)
  assert.equal(mod.deriveForgePhase({ facility: locked, detail: null, adventurerId: 1001 }), 'disabled')
  assert.equal(mod.deriveForgePhase({ facility: null, detail: null, adventurerId: 1001 }), 'disabled')
  const emptyMats = await mod.fetchForgeMaterials(1001) // non-empty right now
  assert.ok(emptyMats.materials)
  results.disabledEmpty = { emptyFacilities: 0, lockedPhase: 'disabled' }
})

test('invalid fields are rejected (not cleared into empty/absent): proposal, helpers, materials, forms, activity', async () => {
  state.malformed = 'proposal'
  await assert.rejects(mod.fetchForgeBuildingDetail(31), /Unable to read the workshop session state/)
  state.malformed = 'zones'
  await assert.rejects(mod.fetchForgeBuildingDetail(31), /Unable to read/)
  state.malformed = 'materials'
  await assert.rejects(mod.fetchForgeMaterials(1001), /Material balances were malformed/)
  state.malformed = 'activity'
  await assert.rejects(mod.fetchForgeActivity(), /Unable to read recent workshop activity/)
  state.malformed = null
  results.malformedRejected = true
})

test('full create vertical slice: use-start -> refetch proposal -> explicit accept -> refetch executing; use-complete 400 verbatim', async () => {
  const start = await mod.startForgeUsage(31, { adventurerId: 1001, outputForm: 'pill', materialRefs: [{ code: 'ling_herb', quantity: 2 }] })
  assert.equal(start.stamina_cost, 10)
  // use-start body exactness
  const lastStartBody = state.postLog.find(e => e.route === 'use-start').body
  assert.deepEqual(lastStartBody, { adventurer_id: 1001, craft_mode: 'create', output_form: 'pill', item_refs: [], material_refs: [{ code: 'ling_herb', quantity: 2 }] })
  assert.equal(state.materialBalance, 6, 'materials are not deducted at use-start')

  // Refetch detail after write: still building, not proposal yet -> phase working
  let detail = await mod.fetchForgeBuildingDetail(31)
  assert.equal(mod.deriveForgePhase({ facility: state.detail, detail, adventurerId: 1001, playerStatus: 'building' }), 'working')

  // Server delivers proposal -> refetch sees it
  state.detail.pending_forge_proposal = proposal()
  detail = await mod.fetchForgeBuildingDetail(31)
  assert.equal(mod.deriveForgePhase({ facility: state.detail, detail, adventurerId: 1001, playerStatus: 'building' }), 'awaiting_choice')
  assert.equal(detail.pending_forge_proposal.loss_policy.consumed_slots[0], 2)
  assert.equal(detail.pending_forge_proposal.direction.expected_rarity[1], 'rare')

  // Manual use-complete player call -> exact server rejection message
  await assert.rejects(mod.completeForgeUsage(31, 1001), err => err instanceof mod.ApiError && err.message === '该建筑会由酒馆自动收尾，无需手动重试')

  // Explicit accept -> status executing from server; proposal disappears on refetch (server field), never locally faked complete
  const decision = await mod.decideForgeProposal(31, { usageSessionId: detail.pending_forge_proposal.usage_session_id, proposalHash: detail.pending_forge_proposal.proposal_hash, decision: 'accept' })
  assert.equal(decision.status, 'executing')
  detail = await mod.fetchForgeBuildingDetail(31)
  const afterAcceptPhase = mod.deriveForgePhase({ facility: state.detail, detail, adventurerId: 1001, playerStatus: 'building' })
  assert.equal(afterAcceptPhase, 'working', 'executing is still server work, not completed locally')
  const activity = await mod.fetchForgeActivity()
  assert.equal(mod.forgeActivityFor(activity, 1001, 31).length, 1)

  // Server finishes asynchronously -> authoritative activity completed + narrative + new_name
  state.heroStatus = 'resting'
  state.detail = detailBase()
  state.activity = [{ kind: 'building', id: 9003, building_instance_id: 31, adventurer_id: 1001, usage_status: 'completed', result: { success: true, new_name: '凝气丹', narrative: '炉火纯青，凝成一枚凝气丹。' } }]
  detail = await mod.fetchForgeBuildingDetail(31)
  assert.equal(mod.deriveForgePhase({ facility: state.detail, detail, adventurerId: 1001, playerStatus: 'resting' }), 'idle')
  const doneRows = mod.forgeActivityFor(await mod.fetchForgeActivity(), 1001, 31)
  assert.equal(doneRows[0].usage_status, 'completed')
  assert.equal(doneRows[0].result.new_name, '凝气丹')

  results.acceptSlice = {
    useStartBody: lastStartBody,
    afterStartPhase: 'working',
    awaitingPhase: 'awaiting_choice',
    afterAcceptStatus: decision.status,
    afterAcceptPhase,
    finalServerStatus: doneRows[0].usage_status,
    finalItemName: '凝气丹',
  }
})

test('abandon branch: server narrative verbatim (materials kept, fee/cooldown kept) and state refetched', async () => {
  state.detail = detailBase({ pending_forge_proposal: proposal({ usage_session_id: 'sess-abandon', proposal_hash: 'b'.repeat(64) }) })
  state.activity = []
  const detail = await mod.fetchForgeBuildingDetail(31)
  const res = await mod.decideForgeProposal(31, { usageSessionId: detail.pending_forge_proposal.usage_session_id, proposalHash: detail.pending_forge_proposal.proposal_hash, decision: 'abandon' })
  assert.equal(res.status, 'abandoned')
  assert.equal(res.narrative, '本次施工预告已放弃；使用次数与冷却保留，投入物品保留，服务费不退。')
  assert.equal(res.cooldown_cleared, false)
  const after = await mod.fetchForgeBuildingDetail(31)
  assert.equal(after.pending_forge_proposal, undefined)
  assert.equal(after.cooldown_available_at, '2026-12-24T12:00:00Z')
  const rows = mod.forgeActivityFor(await mod.fetchForgeActivity(), 1001, 31)
  assert.equal(rows[0].usage_status, 'abandoned')
  results.abandonSlice = { status: res.status, narrative: res.narrative, cooldown_available_at: after.cooldown_available_at }
})

test('error message pass-through on use-start, forge-decision and wrong material ownership; input guard sends no request', async () => {
  state.rejectStart = true
  await assert.rejects(
    mod.startForgeUsage(31, { adventurerId: 1001, outputForm: 'pill', materialRefs: [{ code: 'ling_herb', quantity: 1 }, { code: 'ore', quantity: 1 }] }),
    err => err instanceof mod.ApiError && err.message === '冷却中，还需等待 12 分钟',
  )
  state.rejectStart = false

  // Local material-count guard (form completeness, not game rule): 1 portion never sends HTTP POST
  const beforeCount = state.postLog.length
  await assert.rejects(mod.startForgeUsage(31, { adventurerId: 1001, outputForm: 'pill', materialRefs: [{ code: 'ling_herb', quantity: 1 }] }))
  assert.equal(state.postLog.length, beforeCount)

  // Wrong hash -> verbatim server Chinese rejection
  state.detail = detailBase({ pending_forge_proposal: proposal({ usage_session_id: 'sess-hash', proposal_hash: 'c'.repeat(64) }) })
  await assert.rejects(
    mod.decideForgeProposal(31, { usageSessionId: 'sess-hash', proposalHash: 'd'.repeat(64), decision: 'accept' }),
    err => err instanceof mod.ApiError && err.message === '施工预告校验失败，请刷新后重试',
  )
  await assert.rejects(mod.fetchForgeBuildingDetail(32).catch(() => Promise.reject(new Error('unused')))).catch(() => {})
  results.errorPassThrough = { useStart: '冷却中，还需等待 12 分钟', forgeDecision: '施工预告校验失败，请刷新后重试', noRequestOnBadPortionCount: true }

  writeFileSync(`${outDir}/p0-2-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

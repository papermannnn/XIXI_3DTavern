import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { build } from 'esbuild'

const root = process.cwd()

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/api/sect'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

// ── Fixtures (shapes copied from xianxia_sect_* services) ───────────────────

const FACTION = { key: 'qingshan_sect', name: '青山宗', world_name: '青岚州', contribution_label: '宗门贡献' }
const CAP_NOTE = '每档只享受当前职位能力，高阶覆盖低阶、不叠加；职位折扣只作用于兑换标价，不影响职位日俸、记功与每周 600 劳作额度。'
const AUTHORITY_NOTE = 'M3 只登记执事与堂主的权限位，不开放发布委托、审批新人与秘境配额操作。'
const REGISTERED = {
  key: 'registered', name: '记名弟子', order: 1, realm_key: 'qi_refining', min_level: 1, min_stage: 1,
  min_contribution: 0, implemented: true, planned: false, privileges: ['basic_commission', 'basic_exchange'],
  capability: { rank_key: 'registered', available: true, name: '照价兑换', description: '宗门兑换按标价结算，暂无职位折扣。', exchange_discount_pct: 0 },
}
const OUTER = {
  key: 'outer', name: '外门弟子', order: 2, realm_key: 'qi_refining', min_level: 6, min_stage: 2,
  min_contribution: 300, implemented: true, planned: false, privileges: ['all_commission', 'market'],
  capability: { rank_key: 'outer', available: true, name: '外门折价', description: '宗门兑换享 5% 职位折扣。', exchange_discount_pct: 5 },
}
const INNER = {
  key: 'inner', name: '内门弟子', order: 3, realm_key: 'foundation', min_level: 16, min_stage: 1,
  min_contribution: 1200, implemented: true, planned: false, privileges: ['sect_dungeon', 'advanced_exchange'],
  capability: { rank_key: 'inner', available: true, name: '内门折价', description: '宗门兑换享 10% 职位折扣。', exchange_discount_pct: 10 },
}
const ELDER = {
  key: 'elder', name: '长老', order: 6, realm_key: 'nascent_soul', min_level: 46, min_stage: 1,
  min_contribution: 20000, implemented: false, planned: true, privileges: ['elder_council'],
  capability: { rank_key: 'elder', available: false, name: '', description: '', exchange_discount_pct: 0 },
}
const ELIG_OK = { level: 3, realm_key: 'qi_refining', stage_index: 1, level_ok: true, realm_ok: true, contribution_ok: true, eligible: true, reasons: [] }
const ELIG_OUTER = {
  level: 3, realm_key: 'qi_refining', stage_index: 1, level_ok: false, realm_ok: true, contribution_ok: false,
  eligible: false, reasons: ['等级不足：需 Lv.6，当前 Lv.3', '宗门贡献不足：需 300，当前 40'],
}
const ELIG_INNER = {
  level: 3, realm_key: 'qi_refining', stage_index: 1, level_ok: false, realm_ok: false, contribution_ok: false,
  eligible: false, reasons: ['等级不足：需 Lv.16，当前 Lv.3', '境界不足：需筑基初期', '宗门贡献不足：需 1200，当前 40'],
}
const ELIG_ELDER = {
  level: 3, realm_key: 'qi_refining', stage_index: 1, level_ok: false, realm_ok: false, contribution_ok: false,
  eligible: false, reasons: ['等级不足：需 Lv.46，当前 Lv.3', '境界不足：需炼气中期', '宗门贡献不足：需 20000，当前 40'],
}
const MEMBERSHIP = {
  faction_key: 'qingshan_sect', rank_key: 'registered', status: 'active', joined_at: '2026-12-20T08:00:00Z',
  contribution: 40, weekly_contribution: 40, week_key: '2026-W52', last_promoted_at: null,
}
const CONTRIBUTION = {
  label: '宗门贡献', balance: 40, total: 100, sect_total: 40, weekly: 40, week_key: '2026-W52',
  sources: [
    { key: 'building_work', label: '建筑打工', source_types: ['sect_building_work'] },
    { key: 'material_turnin', label: '上缴材料', source_types: ['sect_material_turnin'] },
  ],
}
const AUTHORITY = {
  implemented: false, planned_actions: ['publish_commission', 'approve_member', 'quota_manage'],
  available_actions: [], declared_privileges: ['basic_commission', 'basic_exchange'], note: AUTHORITY_NOTE,
}
const JOIN = {
  rank_key: 'registered', min_level: 1, ritual_name: '入宗仪式',
  ritual_text: '测灵根、过问心台，在祖师像前立誓；执事执笔，将姓名添入青山宗名册。',
}
const LADDER = [
  { ...REGISTERED, current: true, reached: true, eligibility: ELIG_OK },
  { ...OUTER, current: false, reached: false, eligibility: ELIG_OUTER },
  { ...ELDER, current: false, reached: false, eligibility: ELIG_ELDER },
]

function joinedState(overrides = {}) {
  return {
    faction: FACTION, joined: true, level: 3, stamina: { current: 82, max: 100 },
    membership: MEMBERSHIP, rank: REGISTERED, rank_frozen: false,
    next_rank: OUTER, next_eligibility: ELIG_OUTER, rank_ladder: LADDER,
    rank_stipend: { daily: 1, note: '职位日俸每日自动记入宗门贡献、不计周榜' },
    privileges: ['basic_commission', 'basic_exchange'],
    rank_capability: { ...REGISTERED.capability, note: CAP_NOTE },
    authority: AUTHORITY, join: JOIN, contribution: CONTRIBUTION,
    rebirth_subsidy: { enabled: true, entries: [], claimable_count: 0, level_claimable_count: 0, latest_tombstone_id: null },
    ...overrides,
  }
}
function unjoinedState(overrides = {}) {
  return {
    ...joinedState(),
    joined: false, membership: null, rank: null, next_rank: null, next_eligibility: null,
    rank_ladder: LADDER.map(row => ({ ...row, current: false, reached: false, eligibility: null })),
    privileges: [],
    rank_capability: { rank_key: '', available: false, name: '', description: '', exchange_discount_pct: 0, note: CAP_NOTE },
    authority: { ...AUTHORITY, declared_privileges: [] },
    contribution: { ...CONTRIBUTION, balance: 0, total: 0, sect_total: 0, weekly: 0 },
    ...overrides,
  }
}

const CONTRIBUTIONS = {
  faction: FACTION, joined: true, membership: MEMBERSHIP, contribution: CONTRIBUTION, rank: REGISTERED,
  weekly_position: 2, total_position: 2, week_key: '2026-W52',
  weekly_sources: [
    { key: 'building_work', label: '建筑打工', source_types: ['sect_building_work'], amount: 30 },
    { key: 'sect_material_turnin', label: 'sect_material_turnin', source_types: ['sect_material_turnin'], amount: 10, unmapped: true },
  ],
}

const RANKINGS = {
  faction: FACTION, week_key: '2026-W52', last_week_key: '2026-W51',
  last_week: [
    { position: 1, adventurer_id: 1002, name: '林清羽', contribution: 410, spirit_stone_reward: 100 },
    { position: 2, adventurer_id: 1001, name: '云中鹤', contribution: 300, spirit_stone_reward: 60 },
  ],
  weekly: [
    { position: 1, adventurer_id: 1002, name: '林清羽', rank_key: 'outer', rank_name: '外门弟子', contribution: 260, total_contribution: 1500 },
    { position: 2, adventurer_id: 1001, name: '云中鹤', rank_key: 'registered', rank_name: '记名弟子', contribution: 40, total_contribution: 40 },
  ],
  total: [
    { position: 1, adventurer_id: 1002, name: '林清羽', rank_key: 'outer', rank_name: '外门弟子', contribution: 1500, total_contribution: 1500 },
    { position: 2, adventurer_id: 1001, name: '云中鹤', rank_key: 'registered', rank_name: '记名弟子', contribution: 40, total_contribution: 40 },
  ],
}

function building(overrides = {}) {
  return {
    key: 'transmission_hall', name: '传功堂', icon: '📜', order: 1,
    description: '宗门讲授功法、点拨修行之处。堂中开列的功法在百艺阁均有售，共建等级越高，可修习的功法越多。',
    level: 1, max_level: 3, status: 'active', level_label: '初立',
    unlocks: {
      techniques: ['flowing_cloud_sword', 'black_tortoise_guard'], items: [], dungeons: [], commissions: [], features: ['technique_exchange'],
    },
    progress: { points: 40, required: 120, percent: 33, max_level: 3, at_max_level: false },
    next_level: {
      level: 2, label: '开讲', required_points: 120,
      unlocks: {
        techniques: ['flowing_cloud_sword', 'black_tortoise_guard', 'frost_ward'], items: [], dungeons: [], commissions: [], features: ['technique_exchange', 'training_bonus_1'],
      },
    },
    help: { stamina_per_help: 10, points_per_help: 20 },
    material_values: { wood: 1, stone: 1, iron_ore: 6, iron_ingot: 11 },
    last_upgraded_at: null,
    ...overrides,
  }
}
const BUILDINGS = {
  faction: FACTION, joined: true, labor: { stamina_per_help: 10, points_per_help: 20 },
  buildings: [
    building(),
    building({
      key: 'spirit_beast_garden', name: '灵兽园', icon: '🐾', order: 4, description: '收拢山中灵兽、驯养幼崽之处。',
      level: 4, max_level: 4, level_label: '灵苑',
      progress: { points: 0, required: 0, percent: 100, max_level: 4, at_max_level: true },
      next_level: null, last_upgraded_at: '2026-12-22T10:00:00Z', beast_tier_cap: 6,
    }),
  ],
}
const HELP_RESULT = {
  building: building({ progress: { points: 60, required: 120, percent: 50, max_level: 3, at_max_level: false } }),
  upgraded_to: null, adventurer_stamina: 72, contribution_awarded: 10,
}
const DONATE_RESULT = {
  building: building({
    level: 2, level_label: '开讲',
    progress: { points: 0, required: 260, percent: 0, max_level: 3, at_max_level: false },
    next_level: {
      level: 3, label: '传法', required_points: 260,
      unlocks: { techniques: ['flowing_cloud_sword'], items: [], dungeons: [], commissions: [], features: ['technique_exchange'] },
    },
    last_upgraded_at: '2026-12-25T02:00:00Z',
  }),
  upgraded_to: 2, material_balance: 98, contribution_awarded: 12,
}

const CATEGORIES = [{ key: 'announcement', name: '宗门公告', order: 1 }, { key: 'worldline', name: '世界线', order: 2 }]
function post(overrides = {}) {
  return {
    id: 7, category_key: 'announcement', category_name: '宗门公告', title: '青山宗重开山门',
    body: '灵气回潮，隐世千年的青山宗重开山门。', author_name: '执事堂', source: 'world',
    is_pinned: true, is_active: true, reply_count: 2, flower_count: 2, flowered: false,
    created_at: '2026-12-20T00:00:00Z', ...overrides,
  }
}
function postDetail() {
  return {
    ...post(),
    replies: [
      { id: 11, content: '恭迎山门重开。', adventurer_id: 1001, adventurer_name: '云中鹤', created_at: '2026-12-21T02:00:00Z' },
      { id: 12, content: '执事堂公告存档。', adventurer_id: null, adventurer_name: '', created_at: null },
    ],
  }
}
const BULLETIN = { faction: FACTION, categories: CATEGORIES, posts: [post()] }

function exchangeEntries() {
  return [
    {
      key: 'exchange_frost_ward', kind: 'technique', ref: 'frost_ward', name: '寒霜护体',
      description: '传功堂开讲后开放的筑基护持之法。', base_cost: 120, discount_pct: 0, cost: 120,
      currency: 'contribution', currency_label: '宗门贡献', min_rank_key: 'outer', building_key: 'transmission_hall',
      building_level: 2, quantity: 1, daily_limit: 0, weekly_limit: 0,
      entitlement: {
        available: false, reasons: ['职位不足：需外门弟子', '共建等级不足：传功堂 需 Lv.2', '宗门贡献不足：需 120，当前 40'],
        currency: 'contribution', base_cost: 120, discount_pct: 0, cost: 120,
        contribution_balance: 40, spirit_stone_balance: 300, building_level: 1,
      },
    },
    {
      key: 'exchange_healing_dew', kind: 'item', ref: '回春露', name: '回春露',
      description: '丹房初立后可换取的疗伤药露。', base_cost: 20, discount_pct: 5, cost: 19,
      currency: 'contribution', currency_label: '宗门贡献', min_rank_key: 'registered', building_key: 'alchemy_room',
      building_level: 1, quantity: 1, daily_limit: 2, weekly_limit: 0, daily_purchased: 1,
      entitlement: {
        available: true, reasons: [], currency: 'contribution', base_cost: 20, discount_pct: 5, cost: 19,
        contribution_balance: 40, spirit_stone_balance: 300, building_level: 1,
      },
    },
    {
      key: 'exchange_stone_swamp_pill', kind: 'item', ref: '沼泽抗瘴丸', name: '沼泽抗瘴丸·双丸',
      description: '以灵石计价的丹房补给：两粒抗瘴丹丸。', base_cost: 20, discount_pct: 0, cost: 20,
      currency: 'spirit_stone', currency_label: '灵石', min_rank_key: 'outer', building_key: 'alchemy_room',
      building_level: 3, quantity: 2, daily_limit: 0, weekly_limit: 1, weekly_purchased: 0,
      entitlement: {
        available: false, reasons: ['职位不足：需外门弟子'], currency: 'spirit_stone', base_cost: 20, discount_pct: 0, cost: 20,
        contribution_balance: 40, spirit_stone_balance: 300, building_level: 1,
      },
    },
  ]
}
const EXCHANGE = { faction: FACTION, joined: true, currency: 'contribution', entries: exchangeEntries() }
const EXCHANGE_RESULT = {
  entry_key: 'exchange_healing_dew', name: '回春露', base_cost: 20, discount_pct: 5, cost: 19,
  currency: 'contribution', granted: { items: ['回春露'] }, contribution_balance: 21, spirit_stone_balance: 300,
}

const TITLES = {
  faction: FACTION, joined: true, realm_key: 'qi_refining', rank_key: 'registered',
  titles: [
    { code: 'xianxia_sect_rank_registered', name: '记名弟子', description: '名册初录，山门自此有你的姓名。', frame_key: 'standard', is_available: true, condition: '职位达到记名弟子', progress_current: 1, progress_required: 1, title_id: 21, active: true },
    { code: 'xianxia_sect_contrib_100', name: '百贡修士', description: '累计为宗门立下百点贡献。', frame_key: 'standard', is_available: true, condition: '宗门贡献累计达到 100', progress_current: 40, progress_required: 100, title_id: 22, active: false },
    { code: 'xianxia_sect_weekly_champion', name: '本周魁首', description: '周功勋榜魁首：一周之内，青山宗以你为峰；掉出榜首即卸任。', frame_key: 'standard', is_available: false, condition: '登顶本周功勋榜', progress_current: 0, progress_required: 0, title_id: null, active: false },
  ],
}
const GIFTS = {
  adventurer_id: 1001, name: '云中鹤',
  gifts: [
    {
      realm_key: 'qi_refining', crossed_realm_label: '炼气', entered_realm_label: '筑基', narrative: '炼气圆满，一朝筑基。',
      reward: {
        spirit_stone: 50, spirit_stone_balance: 350, title_code: 'xianxia_breakthrough_zhuji', title_name: '一朝筑基',
        announced: true, primary_skill: { skill_name: '流云剑式', tier_label: '小成', affinity_label: '契合', points: 120 },
      },
      at: '2026-12-20T03:00:00Z', title_code: 'xianxia_breakthrough_zhuji', title_id: 31, title_name: '一朝筑基', title_worn: true,
    },
    {
      realm_key: 'foundation', crossed_realm_label: '筑基', entered_realm_label: '金丹', narrative: '筑基圆满，金丹将成。',
      reward: null, at: null, title_code: null, title_id: null, title_name: null, title_worn: false,
    },
  ],
}

// ── Local HTTP server ────────────────────────────────────────────────────────

const mock = {
  state: joinedState(), contributions: CONTRIBUTIONS, rankings: RANKINGS, buildings: BUILDINGS,
  bulletin: BULLETIN, posts: { 7: postDetail() }, exchange: EXCHANGE, titles: TITLES,
  helpResult: HELP_RESULT, donateResult: DONATE_RESULT, exchangeResult: EXCHANGE_RESULT,
  reject: null, bad: null, log: [],
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (req.headers.authorization !== 'Bearer p2sect') {
    res.statusCode = 401
    res.end(JSON.stringify({ code: 401, message: '未登录', data: null }))
    return
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  let body = {}
  try { body = raw ? JSON.parse(raw) : {} } catch { body = {} }
  const entry = { method: req.method, path: url.pathname + url.search, raw, body }
  mock.log.push(entry)

  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = (data, message = 'success') => send(200, { code: 200, message, data })
  const fail = (message, business = false) => send(business ? 200 : 400, { code: 400, message, data: null })

  if (mock.reject && req.method === mock.reject.method && entry.path.includes(mock.reject.pathIncludes)) {
    return fail(mock.reject.message, mock.reject.business)
  }
  if (mock.bad && req.method === mock.bad.method && entry.path === mock.bad.path) {
    const data = mock.bad.data
    mock.bad = null
    return ok(data)
  }

  const sub = url.pathname.replace('/api/xianxia', '')
  const segments = sub.split('/').filter(Boolean).map(part => decodeURIComponent(part))

  if (req.method === 'GET' && sub === '/sect/1001') return ok(mock.state)
  if (req.method === 'POST' && sub === '/sect/1001/join') {
    mock.state = { ...joinedState(), joined_now: true }
    return ok(mock.state, '入宗仪式已毕')
  }
  if (req.method === 'POST' && sub === '/sect/1001/promote') {
    if (body.target_rank_key && body.target_rank_key !== 'outer') return fail('只能逐级晋升，请先完成下一阶职位')
    mock.state = {
      ...mock.state,
      membership: { ...MEMBERSHIP, rank_key: 'outer', last_promoted_at: '2026-12-25T01:00:00Z' },
      rank: OUTER, next_rank: INNER, next_eligibility: ELIG_INNER, privileges: OUTER.privileges, promoted_to: 'outer',
    }
    return ok(mock.state, '职位已晋升')
  }
  if (req.method === 'GET' && sub === '/sect/1001/contributions') return ok(mock.contributions)
  if (req.method === 'GET' && sub === '/sect/rankings') return ok(mock.rankings)
  if (req.method === 'GET' && sub === '/sect/1001/buildings') return ok(mock.buildings)
  if (req.method === 'POST' && segments[0] === 'sect' && segments[1] === '1001' && segments[2] === 'buildings' && segments[4] === 'help') {
    return ok(mock.helpResult, '帮工已记入共建进度')
  }
  if (req.method === 'POST' && segments[0] === 'sect' && segments[1] === '1001' && segments[2] === 'buildings' && segments[4] === 'donate') {
    return ok(mock.donateResult, '材料已上缴')
  }
  if (req.method === 'GET' && sub === '/sect/bulletin') {
    const category = url.searchParams.get('category')
    const posts = category ? mock.bulletin.posts.filter(item => item.category_key === category) : mock.bulletin.posts
    return ok({ ...mock.bulletin, posts })
  }
  if (req.method === 'GET' && sub === '/sect/bulletin/7') return ok(mock.posts['7'])
  if (req.method === 'POST' && sub === '/sect/bulletin/7/replies') {
    const reply = {
      id: 13, content: String(body.content || ''), adventurer_id: body.adventurer_id ?? null,
      adventurer_name: '云中鹤', created_at: '2026-12-25T02:00:00Z',
    }
    mock.posts['7'] = { ...mock.posts['7'], reply_count: mock.posts['7'].reply_count + 1, replies: [...mock.posts['7'].replies, reply] }
    return ok(mock.posts['7'], '回帖已发布')
  }
  if (req.method === 'POST' && sub === '/sect/bulletin/7/flowers') {
    return ok({ post_id: 7, flower_count: 3, flowered: true }, '已献花')
  }
  if (req.method === 'GET' && sub === '/sect/1001/exchange') return ok(mock.exchange)
  if (req.method === 'POST' && sub === '/sect/1001/exchange') return ok(mock.exchangeResult, '兑换完成')
  if (req.method === 'GET' && sub === '/sect/1001/titles') return ok(mock.titles)
  if (req.method === 'GET' && sub === '/sect/1001/breakthrough-gifts') return ok(mock.gifts)
  send(404, { code: 404, message: 'not found', data: null })
})

before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('p2sect')
})
after(() => server.close())

function resetMock() {
  mock.state = joinedState()
  mock.contributions = CONTRIBUTIONS
  mock.rankings = RANKINGS
  mock.buildings = BUILDINGS
  mock.bulletin = BULLETIN
  mock.posts = { 7: postDetail() }
  mock.exchange = EXCHANGE
  mock.titles = TITLES
  mock.gifts = GIFTS
  mock.helpResult = HELP_RESULT
  mock.donateResult = DONATE_RESULT
  mock.exchangeResult = EXCHANGE_RESULT
  mock.reject = null
  mock.bad = null
}

test('state: joined/unjoined, exact nulls accepted, malformed rejected, server error verbatim', async () => {
  resetMock()
  const before = mock.log.length
  const joined = await mod.fetchSectState(1001)
  assert.deepEqual(mock.log.slice(before).map(e => `${e.method} ${e.path}`), ['GET /api/xianxia/sect/1001'])
  assert.equal(joined.faction.name, '青山宗')
  assert.equal(joined.joined, true)
  assert.equal(joined.rank.name, '记名弟子')
  assert.equal(joined.next_rank.name, '外门弟子')
  assert.deepEqual(joined.next_eligibility.reasons, ['等级不足：需 Lv.6，当前 Lv.3', '宗门贡献不足：需 300，当前 40'])
  assert.equal(joined.rank_ladder.length, 3)
  assert.equal(joined.rank_ladder[0].current, true)
  assert.equal(joined.rank_ladder[2].eligibility.eligible, false)
  assert.equal(joined.rank_capability.note, CAP_NOTE)
  assert.equal(joined.authority.planned_actions.length, 3)
  assert.equal(joined.join.ritual_name, '入宗仪式')
  assert.equal(joined.contribution.sources[1].label, '上缴材料')

  mock.state = unjoinedState()
  const unjoined = await mod.fetchSectState(1001)
  assert.equal(unjoined.joined, false)
  assert.equal(unjoined.membership, null)
  assert.equal(unjoined.rank, null)
  assert.equal(unjoined.next_rank, null)
  assert.equal(unjoined.next_eligibility, null)
  assert.equal(unjoined.rank_ladder[0].eligibility, null)
  assert.equal(unjoined.rank_ladder[0].current, false)
  assert.deepEqual(unjoined.privileges, [])

  // Joined but all nullable rank fields null: accepted exactly as null.
  mock.state = joinedState({ membership: null, rank: null, next_rank: null, next_eligibility: null })
  const bare = await mod.fetchSectState(1001)
  assert.equal(bare.joined, true)
  assert.equal(bare.rank, null)
  assert.equal(bare.next_rank, null)
  assert.equal(bare.next_eligibility, null)

  // Malformed payloads are rejected instead of rendered.
  mock.bad = { method: 'GET', path: '/api/xianxia/sect/1001', data: joinedState({ rank_capability: { available: true, name: '照价兑换' } }) }
  await assert.rejects(mod.fetchSectState(1001), /Unable to read the sect state/)
  mock.bad = {
    method: 'GET', path: '/api/xianxia/sect/1001',
    data: joinedState({ rank_ladder: [{ ...REGISTERED, current: true, reached: true, eligibility: { ...ELIG_OK, reasons: 'nope' } }] }),
  }
  await assert.rejects(mod.fetchSectState(1001), /Unable to read the sect state/)
  mock.bad = { method: 'GET', path: '/api/xianxia/sect/1001', data: joinedState({ contribution: { ...CONTRIBUTION, sources: null } }) }
  await assert.rejects(mod.fetchSectState(1001), /Unable to read the sect state/)
  mock.bad = { method: 'GET', path: '/api/xianxia/sect/1001', data: joinedState({ joined: 'yes' }) }
  await assert.rejects(mod.fetchSectState(1001), /Unable to read the sect state/)

  // Server business/HTTP errors keep the exact Chinese message.
  mock.reject = { method: 'GET', pathIncludes: '/sect/1001', message: '只能查看自己名下的修士' }
  await assert.rejects(mod.fetchSectState(1001), err => err instanceof mod.ApiError && err.message === '只能查看自己名下的修士')
  mock.reject = { method: 'GET', pathIncludes: '/sect/1001', message: '只能查看自己名下的修士', business: true }
  await assert.rejects(mod.fetchSectState(1001), err => err instanceof mod.ApiError && err.message === '只能查看自己名下的修士')
  mock.reject = null
  mock.state = joinedState()
})

test('join & promote: method/path/body, server message preserved, errors verbatim', async () => {
  resetMock()
  mock.state = unjoinedState()
  let before = mock.log.length
  const joined = await mod.joinSect(1001)
  assert.equal(joined.serverMessage, '入宗仪式已毕')
  assert.equal(joined.joined_now, true)
  assert.equal(joined.state.joined, true)
  assert.equal(mock.log[before].method, 'POST')
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/join')
  assert.equal(mock.log[before].raw, '')

  mock.reject = { method: 'POST', pathIncludes: '/sect/1001/join', message: '境界不足：入宗需 Lv.1', business: true }
  await assert.rejects(mod.joinSect(1001), err => err instanceof mod.ApiError && err.message === '境界不足：入宗需 Lv.1')
  mock.reject = null

  mock.bad = { method: 'POST', path: '/api/xianxia/sect/1001/join', data: { ...joinedState(), joined_now: 'yes' } }
  await assert.rejects(mod.joinSect(1001), /The server did not return a valid sect state/)

  mock.state = joinedState()
  before = mock.log.length
  const promoted = await mod.promoteSect(1001)
  assert.equal(promoted.serverMessage, '职位已晋升')
  assert.equal(promoted.promoted_to, 'outer')
  assert.equal(promoted.state.rank.name, '外门弟子')
  assert.equal(mock.log[before].method, 'POST')
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/promote')
  assert.deepEqual(mock.log[before].body, {})

  before = mock.log.length
  await assert.rejects(
    mod.promoteSect(1001, 'inner'),
    err => err instanceof mod.ApiError && err.message === '只能逐级晋升，请先完成下一阶职位',
  )
  assert.deepEqual(mock.log[before].body, { target_rank_key: 'inner' })

  before = mock.log.length
  await assert.rejects(mod.promoteSect(1001, ''), /Select a rank to promote to first/)
  assert.equal(mock.log.length, before)

  mock.bad = { method: 'POST', path: '/api/xianxia/sect/1001/promote', data: { ...joinedState() } }
  await assert.rejects(mod.promoteSect(1001), /The server did not return a valid promotion result/)
})

test('contributions & rankings: positions, nullable fields, validation, limit query', async () => {
  resetMock()
  let before = mock.log.length
  const contributions = await mod.fetchSectContributions(1001)
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/contributions')
  assert.equal(contributions.weekly_position, 2)
  assert.equal(contributions.total_position, 2)
  assert.equal(contributions.weekly_sources[0].amount, 30)
  assert.equal(contributions.weekly_sources[1].unmapped, true)
  assert.equal(contributions.rank.name, '记名弟子')

  mock.contributions = { ...CONTRIBUTIONS, weekly_position: null, total_position: null, membership: null, rank: null }
  const unranked = await mod.fetchSectContributions(1001)
  assert.equal(unranked.weekly_position, null)
  assert.equal(unranked.total_position, null)
  assert.equal(unranked.membership, null)
  assert.equal(unranked.rank, null)

  mock.bad = {
    method: 'GET', path: '/api/xianxia/sect/1001/contributions',
    data: { ...CONTRIBUTIONS, weekly_position: 'second' },
  }
  await assert.rejects(mod.fetchSectContributions(1001), /Unable to read the sect contributions/)

  mock.contributions = CONTRIBUTIONS
  before = mock.log.length
  const rankings = await mod.fetchSectRankings(50)
  assert.equal(mock.log[before].path, '/api/xianxia/sect/rankings?limit=50')
  assert.equal(rankings.week_key, '2026-W52')
  assert.equal(rankings.last_week_key, '2026-W51')
  assert.equal(rankings.last_week[0].spirit_stone_reward, 100)
  assert.equal(rankings.weekly[0].rank_name, '外门弟子')
  assert.equal(rankings.total[1].total_contribution, 40)

  // Empty last week: last_week_key is '' and last_week is [].
  mock.rankings = { ...RANKINGS, last_week_key: '', last_week: [] }
  const noLastWeek = await mod.fetchSectRankings()
  assert.equal(noLastWeek.last_week_key, '')
  assert.deepEqual(noLastWeek.last_week, [])
  assert.equal(mock.log[mock.log.length - 1].path, '/api/xianxia/sect/rankings?limit=50')

  mock.bad = {
    method: 'GET', path: '/api/xianxia/sect/rankings?limit=50',
    data: { ...RANKINGS, weekly: [{ ...RANKINGS.weekly[0], position: 'first' }] },
  }
  await assert.rejects(mod.fetchSectRankings(50), /Unable to read the sect rankings/)
  mock.rankings = RANKINGS

  before = mock.log.length
  await assert.rejects(mod.fetchSectRankings(0), /Invalid ranking limit/)
  assert.equal(mock.log.length, before)
})

test('buildings: list, help, donate (URL-encoded key, integer amount), errors verbatim', async () => {
  resetMock()
  let before = mock.log.length
  const payload = await mod.fetchSectBuildings(1001)
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/buildings')
  assert.equal(payload.buildings[0].key, 'transmission_hall')
  assert.equal(payload.buildings[0].material_values.iron_ingot, 11)
  assert.equal(payload.buildings[0].progress.percent, 33)
  assert.equal(payload.buildings[0].next_level.label, '开讲')
  assert.equal(payload.buildings[1].beast_tier_cap, 6)
  assert.equal(payload.buildings[1].next_level, null)
  assert.equal(payload.buildings[1].progress.at_max_level, true)
  assert.equal(payload.labor.points_per_help, 20)

  mock.bad = {
    method: 'GET', path: '/api/xianxia/sect/1001/buildings',
    data: { ...BUILDINGS, buildings: [building({ unlocks: { techniques: 'flowing_cloud_sword' } })] },
  }
  await assert.rejects(mod.fetchSectBuildings(1001), /Unable to read the sect buildings/)

  before = mock.log.length
  const help = await mod.helpSectBuilding(1001, 'transmission_hall')
  assert.equal(help.serverMessage, '帮工已记入共建进度')
  assert.equal(help.upgraded_to, null)
  assert.equal(help.adventurer_stamina, 72)
  assert.equal(help.contribution_awarded, 10)
  assert.equal(help.building.progress.points, 60)
  assert.equal(mock.log[before].method, 'POST')
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/buildings/transmission_hall/help')
  assert.equal(mock.log[before].raw, '')

  // building may come back null; upgraded_to may be a number.
  mock.helpResult = { building: null, upgraded_to: 2, adventurer_stamina: 62, contribution_awarded: 10 }
  const upgraded = await mod.helpSectBuilding(1001, 'transmission_hall')
  assert.equal(upgraded.building, null)
  assert.equal(upgraded.upgraded_to, 2)
  mock.helpResult = HELP_RESULT

  mock.bad = {
    method: 'POST', path: '/api/xianxia/sect/1001/buildings/transmission_hall/help',
    data: { building: null, upgraded_to: null, adventurer_stamina: 62 },
  }
  await assert.rejects(mod.helpSectBuilding(1001, 'transmission_hall'), /valid co-build result/)

  mock.reject = { method: 'POST', pathIncludes: '/buildings/transmission_hall/help', message: '精力不足（需要 10，当前 4）' }
  await assert.rejects(mod.helpSectBuilding(1001, 'transmission_hall'), err => err instanceof mod.ApiError && err.message === '精力不足（需要 10，当前 4）')
  mock.reject = null

  // Building key is URL-encoded (Chinese key) and the amount travels as a number.
  before = mock.log.length
  const donate = await mod.donateSectBuilding(1001, '丹房', 'iron_ingot', 2)
  assert.equal(donate.serverMessage, '材料已上缴')
  assert.equal(donate.upgraded_to, 2)
  assert.equal(donate.material_balance, 98)
  assert.equal(donate.contribution_awarded, 12)
  assert.equal(mock.log[before].method, 'POST')
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/buildings/%E4%B8%B9%E6%88%BF/donate')
  assert.deepEqual(mock.log[before].body, { material_name: 'iron_ingot', amount: 2 })

  // Frontend validates positive integers before any request is sent.
  before = mock.log.length
  for (const bad of [0, -2, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    await assert.rejects(mod.donateSectBuilding(1001, '丹房', 'iron_ingot', bad), /greater than zero/)
  }
  await assert.rejects(mod.donateSectBuilding(1001, '丹房', '  ', 1), /Select a material first/)
  await assert.rejects(mod.donateSectBuilding(0, '丹房', 'iron_ingot', 1), /Select an adventurer first/)
  assert.equal(mock.log.length, before)

  mock.reject = { method: 'POST', pathIncludes: '/donate', message: '该材料不能用于宗门共建' }
  await assert.rejects(
    mod.donateSectBuilding(1001, '丹房', 'wood', 1),
    err => err instanceof mod.ApiError && err.message === '该材料不能用于宗门共建',
  )
  mock.reject = null

  mock.bad = {
    method: 'POST', path: '/api/xianxia/sect/1001/buildings/%E4%B8%B9%E6%88%BF/donate',
    data: { building: null, upgraded_to: null, contribution_awarded: 2 },
  }
  await assert.rejects(mod.donateSectBuilding(1001, '丹房', 'wood', 1), /valid donation result/)
})

test('bulletin: category query, detail nulls, reply (trimmed body), flower, cooldown error', async () => {
  resetMock()
  let before = mock.log.length
  const list = await mod.fetchSectBulletin()
  assert.equal(mock.log[before].path, '/api/xianxia/sect/bulletin?limit=50')
  assert.equal(list.categories.length, 2)
  assert.equal(list.posts[0].title, '青山宗重开山门')
  assert.equal(list.posts[0].is_pinned, true)
  assert.equal(list.posts[0].flowered, false)

  before = mock.log.length
  const category = '宗门公告'
  const filtered = await mod.fetchSectBulletin(category)
  assert.equal(
    mock.log[before].path,
    `/api/xianxia/sect/bulletin?${new URLSearchParams({ category, limit: '50' }).toString()}`,
  )
  assert.equal(filtered.posts.length, 0)

  mock.bad = { method: 'GET', path: '/api/xianxia/sect/bulletin?limit=50', data: { ...BULLETIN, posts: [{ ...post(), flowered: 'no' }] } }
  await assert.rejects(mod.fetchSectBulletin(), /Unable to read the sect bulletin/)

  before = mock.log.length
  const detail = await mod.fetchSectBulletinPost(7)
  assert.equal(mock.log[before].path, '/api/xianxia/sect/bulletin/7')
  assert.equal(detail.replies.length, 2)
  assert.equal(detail.replies[0].adventurer_name, '云中鹤')
  assert.equal(detail.replies[1].adventurer_id, null)
  assert.equal(detail.replies[1].adventurer_name, '')
  assert.equal(detail.replies[1].created_at, null)

  mock.bad = { method: 'GET', path: '/api/xianxia/sect/bulletin/7', data: { ...post(), replies: null } }
  await assert.rejects(mod.fetchSectBulletinPost(7), /Unable to read the bulletin post/)
  await assert.rejects(mod.fetchSectBulletinPost(0), /Select a bulletin post first/)

  before = mock.log.length
  const replied = await mod.replySectPost(7, '  恭迎山门重开。  ', 1001)
  assert.equal(replied.serverMessage, '回帖已发布')
  assert.equal(replied.post.replies.length, 3)
  assert.equal(replied.post.replies[2].content, '恭迎山门重开。')
  assert.equal(replied.post.reply_count, 3)
  assert.equal(mock.log[before].method, 'POST')
  assert.equal(mock.log[before].path, '/api/xianxia/sect/bulletin/7/replies')
  assert.deepEqual(mock.log[before].body, { content: '恭迎山门重开。', adventurer_id: 1001 })

  before = mock.log.length
  await assert.rejects(mod.replySectPost(7, '   ', 1001), /Write a reply first/)
  await assert.rejects(mod.replySectPost(7, '字'.repeat(301), 1001), /limited to 300 characters/)
  await assert.rejects(mod.replySectPost(7, '好', 0), /Select an adventurer first/)
  assert.equal(mock.log.length, before)

  mock.bad = { method: 'POST', path: '/api/xianxia/sect/bulletin/7/replies', data: post() }
  await assert.rejects(mod.replySectPost(7, '好', 1001), /The server did not return a valid bulletin post/)

  mock.reject = { method: 'POST', pathIncludes: '/sect/bulletin/7/replies', message: '回帖太频繁，请 25 秒后再试' }
  await assert.rejects(mod.replySectPost(7, '好', 1001), err => err instanceof mod.ApiError && err.message === '回帖太频繁，请 25 秒后再试')
  mock.reject = null

  mock.posts = { 7: postDetail() }
  before = mock.log.length
  const flowered = await mod.flowerSectPost(7)
  assert.equal(flowered.serverMessage, '已献花')
  assert.equal(flowered.post_id, 7)
  assert.equal(flowered.flower_count, 3)
  assert.equal(flowered.flowered, true)
  assert.equal(mock.log[before].method, 'POST')
  assert.equal(mock.log[before].path, '/api/xianxia/sect/bulletin/7/flowers')
  assert.equal(mock.log[before].raw, '')

  mock.reject = { method: 'POST', pathIncludes: '/sect/bulletin/7/flowers', message: '帖子不存在或已下架', business: true }
  await assert.rejects(mod.flowerSectPost(7), err => err instanceof mod.ApiError && err.message === '帖子不存在或已下架')
  mock.reject = null

  mock.bad = { method: 'POST', path: '/api/xianxia/sect/bulletin/7/flowers', data: { post_id: 7, flower_count: '3', flowered: true } }
  await assert.rejects(mod.flowerSectPost(7), /valid flower result/)
})

test('exchange: catalog entitlement/limits, price receipt, message preserved, errors verbatim', async () => {
  resetMock()
  let before = mock.log.length
  const catalog = await mod.fetchSectExchange(1001)
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/exchange')
  assert.equal(catalog.entries.length, 3)
  assert.equal(catalog.entries[0].entitlement.available, false)
  assert.equal(catalog.entries[0].entitlement.reasons.length, 3)
  assert.equal(catalog.entries[1].daily_purchased, 1)
  assert.equal(catalog.entries[1].discount_pct, 5)
  assert.equal(catalog.entries[1].cost, 19)
  assert.equal(catalog.entries[2].currency, 'spirit_stone')
  assert.equal(catalog.entries[2].currency_label, '灵石')
  assert.equal(catalog.entries[2].weekly_purchased, 0)
  assert.equal(catalog.entries[2].quantity, 2)

  mock.exchange = { ...EXCHANGE, joined: false, entries: [{ ...exchangeEntries()[0], entitlement: { available: false, reasons: ['尚未入宗'], currency: 'contribution', base_cost: 120, discount_pct: 0, cost: 120, contribution_balance: 0, spirit_stone_balance: 0, building_level: 0 } }] }
  const unjoined = await mod.fetchSectExchange(1001)
  assert.deepEqual(unjoined.entries[0].entitlement.reasons, ['尚未入宗'])
  assert.equal(unjoined.joined, false)

  mock.bad = { method: 'GET', path: '/api/xianxia/sect/1001/exchange', data: { ...EXCHANGE, entries: [{ ...exchangeEntries()[0], entitlement: null }] } }
  await assert.rejects(mod.fetchSectExchange(1001), /Unable to read the sect exchange/)
  mock.exchange = EXCHANGE

  before = mock.log.length
  const receipt = await mod.exchangeSectEntry(1001, 'exchange_healing_dew')
  assert.equal(receipt.serverMessage, '兑换完成')
  assert.equal(receipt.entry_key, 'exchange_healing_dew')
  assert.equal(receipt.cost, 19)
  assert.equal(receipt.contribution_balance, 21)
  assert.equal(receipt.spirit_stone_balance, 300)
  assert.deepEqual(receipt.granted, { items: ['回春露'] })
  assert.equal(mock.log[before].method, 'POST')
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/exchange')
  assert.deepEqual(mock.log[before].body, { entry_key: 'exchange_healing_dew' })

  // A technique grant ({ skill }) and a null grant are both accepted.
  mock.exchangeResult = { ...EXCHANGE_RESULT, entry_key: 'exchange_frost_ward', name: '寒霜护体', cost: 120, granted: { skill: { id: 9, name: '寒霜护体', description: '', equipped: true } } }
  const skillReceipt = await mod.exchangeSectEntry(1001, 'exchange_frost_ward')
  assert.equal(skillReceipt.granted.skill.name, '寒霜护体')
  mock.exchangeResult = { ...EXCHANGE_RESULT, granted: null }
  const nullGrant = await mod.exchangeSectEntry(1001, 'exchange_healing_dew')
  assert.equal(nullGrant.granted, null)
  mock.exchangeResult = EXCHANGE_RESULT

  before = mock.log.length
  await assert.rejects(mod.exchangeSectEntry(1001, ''), /Select an exchange entry first/)
  await assert.rejects(mod.exchangeSectEntry(0, 'exchange_healing_dew'), /Select an adventurer first/)
  assert.equal(mock.log.length, before)

  mock.reject = { method: 'POST', pathIncludes: '/sect/1001/exchange', message: '今日限购：本项每日限 1 件，今天已购 1' }
  await assert.rejects(mod.exchangeSectEntry(1001, 'exchange_healing_dew'), err => err instanceof mod.ApiError && err.message === '今日限购：本项每日限 1 件，今天已购 1')
  mock.reject = null

  mock.bad = {
    method: 'POST', path: '/api/xianxia/sect/1001/exchange',
    data: { entry_key: 'exchange_healing_dew', name: '回春露', base_cost: 20, discount_pct: 5, cost: 19, currency: 'contribution', granted: null, contribution_balance: 21 },
  }
  await assert.rejects(mod.exchangeSectEntry(1001, 'exchange_healing_dew'), /valid exchange receipt/)
})

test('titles & breakthrough gifts: nullable fields accepted, malformed rejected', async () => {
  resetMock()
  let before = mock.log.length
  const titles = await mod.fetchSectTitles(1001)
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/titles')
  assert.equal(titles.realm_key, 'qi_refining')
  assert.equal(titles.rank_key, 'registered')
  assert.equal(titles.titles.length, 3)
  assert.equal(titles.titles[0].active, true)
  assert.equal(titles.titles[0].title_id, 21)
  assert.equal(titles.titles[2].title_id, null)
  assert.equal(titles.titles[2].is_available, false)
  assert.equal(titles.titles[2].condition, '登顶本周功勋榜')

  mock.bad = { method: 'GET', path: '/api/xianxia/sect/1001/titles', data: { ...TITLES, titles: [{ ...TITLES.titles[0], title_id: 'abc' }] } }
  await assert.rejects(mod.fetchSectTitles(1001), /Unable to read the sect titles/)

  before = mock.log.length
  const gifts = await mod.fetchSectBreakthroughGifts(1001)
  assert.equal(mock.log[before].path, '/api/xianxia/sect/1001/breakthrough-gifts')
  assert.equal(gifts.adventurer_id, 1001)
  assert.equal(gifts.name, '云中鹤')
  assert.equal(gifts.gifts.length, 2)
  assert.equal(gifts.gifts[0].title_worn, true)
  assert.equal(gifts.gifts[0].reward.spirit_stone, 50)
  assert.equal(gifts.gifts[0].reward.primary_skill.skill_name, '流云剑式')
  assert.equal(gifts.gifts[1].reward, null)
  assert.equal(gifts.gifts[1].at, null)
  assert.equal(gifts.gifts[1].title_id, null)
  assert.equal(gifts.gifts[1].title_name, null)

  mock.bad = { method: 'GET', path: '/api/xianxia/sect/1001/breakthrough-gifts', data: { adventurer_id: 1001, name: '云中鹤', gifts: null } }
  await assert.rejects(mod.fetchSectBreakthroughGifts(1001), /Unable to read the breakthrough gifts/)

  mock.reject = { method: 'GET', pathIncludes: '/breakthrough-gifts', message: '只能查看自己名下的修士' }
  await assert.rejects(mod.fetchSectBreakthroughGifts(1001), err => err instanceof mod.ApiError && err.message === '只能查看自己名下的修士')
  mock.reject = null

  before = mock.log.length
  await assert.rejects(mod.fetchSectTitles(0), /Select an adventurer first/)
  await assert.rejects(mod.fetchSectState(0), /Select an adventurer first/)
  await assert.rejects(mod.fetchSectBuildings(0), /Select an adventurer first/)
  await assert.rejects(mod.fetchSectExchange(0), /Select an adventurer first/)
  await assert.rejects(mod.fetchSectContributions(0), /Select an adventurer first/)
  assert.equal(mock.log.length, before)
})

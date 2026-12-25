import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { build } from 'esbuild'

const root = process.cwd()

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/api/guild'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

function faction(overrides = {}) {
  return {
    key: 'zhenyue', name: '镇岳堂', member_count: 3, active_count: 2,
    capped_power: 15000, total_power: 18000, person_ratio: 0.5, power_ratio: 0.54,
    weighted_index: 0.518, weekly_winner: true,
    compensation: { next_pick: false, note: '本周加权指数居强，下一次每周再平衡由对方先手蛇形选人。' },
    ...overrides,
  }
}

function guildState(overrides = {}) {
  return {
    enabled: true,
    season: {
      season_key: 'guild-s0031', status: 'active', season_week: 1, season_week_count: 2,
      starts_at: '2026-12-21T00:00:00Z', ends_at: '2027-01-04T00:00:00Z', week_key: '2026-W52',
      weeks_remaining: 1, label: '第32届堂口会盟',
    },
    enrollment: {
      joined: true, faction_key: 'zhenyue', faction_name: '镇岳堂',
      awaiting_assignment: false, joined_at: '2026-12-22T08:10:00Z',
    },
    factions: [
      faction(),
      faction({
        key: 'tingtao', name: '听涛堂', member_count: 3, active_count: 1,
        capped_power: 13000, total_power: 13000, person_ratio: 0.5, power_ratio: 0.46,
        weighted_index: 0.482, weekly_winner: false,
        compensation: { next_pick: true, note: '本周加权指数居弱，下一次每周再平衡由本堂先手蛇形选人。' },
      }),
    ],
    balance: {
      week_key: '2026-W52', computed_at: '2026-12-21T00:05:00Z', person_weight: 55, power_weight: 45,
      power_cap: 6000, weaker_faction: 'tingtao', next_pick_faction: 'tingtao',
      snake_order: [
        { adventurer_id: 1003, name: '铁山', faction_key: 'zhenyue', power: 6000 },
        { adventurer_id: 1002, name: '沈青萝', faction_key: 'tingtao', power: 4200 },
        { adventurer_id: 1001, name: '云中鹤', faction_key: 'zhenyue', power: 3600 },
      ],
    },
    leaderboard: {
      week_key: '2026-W52',
      rows: [
        { position: 1, adventurer_id: 1001, name: '云中鹤', faction_key: 'zhenyue', faction_name: '镇岳堂', power: 3600, activity_count: 4 },
        { position: 2, adventurer_id: 1002, name: '沈青萝', faction_key: 'tingtao', faction_name: '听涛堂', power: 4200, activity_count: 2 },
        { position: 3, adventurer_id: 1004, name: '散人甲', faction_key: '', faction_name: '', power: 2400, activity_count: 1 },
      ],
      my_position: 1, my_activity_count: 4,
    },
    awards: {
      last_week_key: '2026-W51', winner_faction: 'zhenyue', winner_faction_name: '镇岳堂',
      task: { name: '堂口周课', spirit_stones: 50, materials: [{ name: '玄铁', quantity: 2 }, { name: '灵蚕丝', quantity: 1 }], requirement: '上一周在冠军堂口，且至少完成 1 次探险' },
      claimable: true, claimed: false, claimed_at: null, blockers: [],
    },
    history: [
      { season_key: 'guild-s0030', status: 'finished', winner_faction: 'tingtao', winner_faction_name: '听涛堂', starts_at: '2026-12-07T00:00:00Z', ends_at: '2026-12-21T00:00:00Z' },
      { season_key: 'guild-s0029', status: 'finished', winner_faction: null, winner_faction_name: null, starts_at: '2026-11-23T00:00:00Z', ends_at: '2026-12-07T00:00:00Z' },
    ],
    admin: null,
    ...overrides,
  }
}

function disabledState(overrides = {}) {
  return {
    enabled: false, season: null, enrollment: null, factions: [], balance: null,
    leaderboard: { week_key: '2026-W52', rows: [], my_position: null, my_activity_count: 0 },
    awards: null, history: [], admin: null,
    ...overrides,
  }
}

function awaitingState(overrides = {}) {
  const base = guildState()
  const pendingCompensation = { next_pick: false, note: '本周再平衡尚未定盘，先手归属待公示。' }
  return {
    ...base,
    enrollment: { joined: true, faction_key: null, faction_name: null, awaiting_assignment: true, joined_at: '2026-12-25T03:00:00Z' },
    balance: null,
    factions: [
      faction({ member_count: 0, active_count: 0, capped_power: 0, total_power: 0, person_ratio: 0, power_ratio: 0, weighted_index: 0, weekly_winner: false, compensation: pendingCompensation }),
      faction({ key: 'tingtao', name: '听涛堂', member_count: 0, active_count: 0, capped_power: 0, total_power: 0, person_ratio: 0, power_ratio: 0, weighted_index: 0, weekly_winner: false, compensation: pendingCompensation }),
    ],
    leaderboard: {
      week_key: '2026-W52',
      rows: [{ position: 1, adventurer_id: 1002, name: '沈青萝', faction_key: '', faction_name: '', power: 4200, activity_count: 2 }],
      my_position: null, my_activity_count: 0,
    },
    awards: {
      last_week_key: null, winner_faction: null, winner_faction_name: null, task: null,
      claimable: false, claimed: false, claimed_at: null,
      blockers: [{ code: 'no_winner', message: '本赛季还没有已结算的周次，堂口周课尚未开启' }],
    },
    ...overrides,
  }
}

const JOIN_MESSAGE = '已报名入堂，静候本周分边'
const CLAIM_MESSAGE = '堂口周课已领'
const JOIN_FRESH = {
  joined: true, already_joined: false, awaiting_assignment: true, faction_key: null, faction_name: null,
  season_key: 'guild-s0031', adventurer_id: 1001, joined_at: '2026-12-25T03:20:00Z',
}
const JOIN_ALREADY = {
  joined: true, already_joined: true, awaiting_assignment: false, faction_key: 'zhenyue', faction_name: '镇岳堂',
  season_key: 'guild-s0031', adventurer_id: 1001, joined_at: '2026-12-22T08:10:00Z',
}
const CLAIM_FRESH = {
  claimed: true, already_claimed: false, claimed_at: '2026-12-25T03:30:00Z', week_key: '2026-W51',
  season_key: 'guild-s0031', task_key: 'first_place_weekly', spirit_stones: 50,
  materials: [{ name: '玄铁', quantity: 2 }, { name: '灵蚕丝', quantity: 1 }],
}
const CLAIM_REPEAT = { claimed: true, already_claimed: true, claimed_at: null }

const state = {
  guild: guildState(), malformed: null, rejectState: null,
  join: { data: JOIN_FRESH, message: JOIN_MESSAGE }, rejectJoin: null, malformedJoin: null,
  claim: { data: CLAIM_FRESH, message: CLAIM_MESSAGE }, rejectClaim: null, malformedClaim: null,
  log: [], client: [],
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (req.headers.authorization !== 'Bearer p2g') {
    res.statusCode = 401
    res.end(JSON.stringify({ code: 401, message: '未登录', data: null }))
    return
  }
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  state.log.push({ method: req.method, path: url.pathname + url.search, body })
  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = (data, message = 'success') => send(200, { code: 200, message, data })
  const err = msg => send(400, { code: 400, message: msg, data: null })
  const sub = url.pathname.replace('/api/xianxia', '')

  if (req.method === 'GET' && sub === '/guild/state') {
    if (state.rejectState) return err(state.rejectState)
    if (state.malformed) return ok(mutateGuildState(state.malformed))
    return ok(state.guild)
  }
  if (req.method === 'POST' && sub === '/guild/join') {
    if (state.rejectJoin) return err(state.rejectJoin)
    if (state.malformedJoin) return ok(state.malformedJoin, state.join.message)
    return ok(state.join.data, state.join.message)
  }
  if (req.method === 'POST' && sub === '/guild/award/claim') {
    if (state.rejectClaim) return err(state.rejectClaim)
    if (state.malformedClaim) return ok(state.malformedClaim, state.claim.message)
    return ok(state.claim.data, state.claim.message)
  }
  send(404, { code: 404, message: 'not found', data: null })
})

function mutateGuildState(kind) {
  const base = guildState()
  if (kind === 'raw') return []
  if (kind === 'enabled-string') return { ...base, enabled: 'yes' }
  if (kind === 'no-leaderboard') return { ...base, leaderboard: null }
  if (kind === 'enrollment-faction-number') {
    return { ...base, enrollment: { ...base.enrollment, faction_key: 7, faction_name: null } }
  }
  if (kind === 'awaiting-bad-season') return { ...awaitingState(), season: { ...base.season, starts_at: null } }
  if (kind === 'leaderboard-null-faction') {
    return {
      ...base,
      leaderboard: {
        ...base.leaderboard,
        rows: [{ ...base.leaderboard.rows[0], faction_key: null, faction_name: null }],
      },
    }
  }
  if (kind === 'leaderboard-my-position-text') {
    return { ...base, leaderboard: { ...base.leaderboard, my_position: '1' } }
  }
  if (kind === 'factions-not-array') return { ...base, factions: {} }
  if (kind === 'balance-bad-weights') return { ...base, balance: { ...base.balance, person_weight: 55.5 } }
  if (kind === 'snake-missing-faction') {
    return {
      ...base,
      balance: { ...base.balance, snake_order: [{ ...base.balance.snake_order[0], faction_key: null }] },
    }
  }
  if (kind === 'awards-bad-task') {
    return { ...base, awards: { ...base.awards, task: { ...base.awards.task, spirit_stones: '50' } } }
  }
  if (kind === 'awards-bad-blocker') {
    return { ...base, awards: { ...base.awards, claimable: false, blockers: [{ code: 'no_activity', message: 404 }] } }
  }
  if (kind === 'history-bad-winner') {
    return { ...base, history: [{ ...base.history[0], winner_faction_name: 42 }] }
  }
  throw new Error(`unknown malformed kind: ${kind}`)
}

function reset() {
  state.guild = guildState()
  state.malformed = null
  state.rejectState = null
  state.join = { data: JOIN_FRESH, message: JOIN_MESSAGE }
  state.rejectJoin = null
  state.malformedJoin = null
  state.claim = { data: CLAIM_FRESH, message: CLAIM_MESSAGE }
  state.rejectClaim = null
  state.malformedClaim = null
  state.log = []
  state.client = []
}

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => {
    state.client.push({
      url: typeof input === 'string' ? input : String(input),
      method: init?.method ?? 'GET',
      cache: init?.cache ?? null,
    })
    return realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  }
  mod.setBearerToken('p2g')
})
after(() => server.close())

test('guild state: enabled snapshot parses, request path and no-store cache are correct', async () => {
  reset()
  const s = await mod.fetchGuildState(1001)
  assert.equal(s.enabled, true)
  assert.equal(s.season.season_key, 'guild-s0031')
  assert.equal(s.season.status, 'active')
  assert.equal(s.season.label, '第32届堂口会盟')
  assert.equal(s.enrollment.joined, true)
  assert.equal(s.enrollment.faction_key, 'zhenyue')
  assert.equal(s.enrollment.faction_name, '镇岳堂')
  assert.deepEqual(s.factions.map(f => f.name), ['镇岳堂', '听涛堂'])
  assert.equal(s.factions[0].weekly_winner, true)
  assert.equal(s.factions[1].compensation.next_pick, true)
  assert.equal(s.balance.weaker_faction, 'tingtao')
  assert.equal(s.balance.next_pick_faction, 'tingtao')
  assert.equal(s.balance.snake_order[0].adventurer_id, 1003)
  assert.equal(s.leaderboard.rows[2].faction_key, '')
  assert.equal(s.leaderboard.rows[2].faction_name, '')
  assert.equal(s.leaderboard.my_position, 1)
  assert.equal(s.leaderboard.my_activity_count, 4)
  assert.equal(s.awards.task.materials[0].quantity, 2)
  assert.equal(s.awards.claimable, true)
  assert.equal(s.history[1].winner_faction_name, null)

  assert.equal(state.log.length, 1)
  assert.equal(state.log[0].method, 'GET')
  assert.equal(state.log[0].path, '/api/xianxia/guild/state?adventurer_id=1001')
  assert.equal(state.client[0].cache, 'no-store')
  assert.equal(state.client[0].method, 'GET')

  // The endpoint accepts an omitted adventurer_id; the module skips the query parameter.
  const noId = await mod.fetchGuildState()
  assert.equal(noId.enabled, true)
  assert.equal(state.log[1].path, '/api/xianxia/guild/state')
  assert.equal(state.client[1].cache, 'no-store')
})

test('guild state: disabled, awaiting-assignment nulls and unassigned leaderboard rows are accepted', async () => {
  reset()
  state.guild = disabledState()
  const disabled = await mod.fetchGuildState(1001)
  assert.equal(disabled.enabled, false)
  assert.equal(disabled.season, null)
  assert.equal(disabled.enrollment, null)
  assert.deepEqual(disabled.factions, [])
  assert.equal(disabled.balance, null)
  assert.equal(disabled.awards, null)
  assert.deepEqual(disabled.history, [])
  assert.equal(disabled.leaderboard.my_position, null)
  assert.equal(disabled.leaderboard.my_activity_count, 0)

  const historyRow = guildState().history[0]
  state.guild = disabledState({ history: [historyRow] })
  const disabledWithHistory = await mod.fetchGuildState(1001)
  assert.equal(disabledWithHistory.enabled, false)
  assert.equal(disabledWithHistory.history.length, 1)
  assert.equal(disabledWithHistory.history[0].winner_faction_name, '听涛堂')

  state.guild = awaitingState()
  const awaiting = await mod.fetchGuildState(1001)
  assert.equal(awaiting.enrollment.joined, true)
  assert.equal(awaiting.enrollment.awaiting_assignment, true)
  assert.equal(awaiting.enrollment.faction_key, null)
  assert.equal(awaiting.enrollment.faction_name, null)
  assert.equal(awaiting.balance, null)
  assert.equal(awaiting.awards.last_week_key, null)
  assert.equal(awaiting.awards.winner_faction, null)
  assert.equal(awaiting.awards.winner_faction_name, null)
  assert.equal(awaiting.awards.task, null)
  assert.equal(awaiting.awards.blockers[0].code, 'no_winner')
  assert.equal(awaiting.leaderboard.rows[0].faction_key, '')
  assert.equal(awaiting.leaderboard.rows[0].faction_name, '')
  assert.equal(awaiting.leaderboard.my_position, null)

  // Expired history with a null champion is valid as well.
  state.guild = guildState({
    history: [{ season_key: 'guild-s0029', status: 'finished', winner_faction: null, winner_faction_name: null, starts_at: '2026-11-23T00:00:00Z', ends_at: '2026-12-07T00:00:00Z' }],
  })
  const nullWinner = await mod.fetchGuildState(1001)
  assert.equal(nullWinner.history[0].winner_faction, null)
  assert.equal(nullWinner.history[0].winner_faction_name, null)
})

test('guild state: malformed payloads reject with guard error, backend messages pass through', async () => {
  reset()
  const kinds = [
    'raw', 'enabled-string', 'no-leaderboard', 'enrollment-faction-number', 'awaiting-bad-season',
    'leaderboard-null-faction', 'leaderboard-my-position-text', 'factions-not-array',
    'balance-bad-weights', 'snake-missing-faction', 'awards-bad-task', 'awards-bad-blocker',
    'history-bad-winner',
  ]
  for (const kind of kinds) {
    state.malformed = kind
    await assert.rejects(
      mod.fetchGuildState(1001),
      err => err instanceof Error && err.name === 'Error' && err.message === 'Unable to read the guild war state.',
      `malformed kind ${kind} should be rejected`,
    )
  }
  state.malformed = null
  state.rejectState = '当前修士已坐化，无法查看堂口之争'
  await assert.rejects(
    mod.fetchGuildState(1001),
    err => err instanceof mod.ApiError && err.message === '当前修士已坐化，无法查看堂口之争',
  )
})

test('guild join: posts { adventurer_id }, keeps the server message, reports already_joined and awaiting_assignment', async () => {
  reset()
  state.guild = awaitingState()
  const fresh = await mod.joinGuild(1001)
  assert.equal(fresh.serverMessage, JOIN_MESSAGE)
  assert.equal(fresh.receipt.joined, true)
  assert.equal(fresh.receipt.already_joined, false)
  assert.equal(fresh.receipt.awaiting_assignment, true)
  assert.equal(fresh.receipt.faction_key, null)
  assert.equal(fresh.receipt.faction_name, null)
  assert.equal(fresh.receipt.season_key, 'guild-s0031')
  assert.equal(fresh.receipt.adventurer_id, 1001)
  assert.equal(fresh.receipt.joined_at, '2026-12-25T03:20:00Z')
  assert.equal(state.log.length, 1)
  assert.equal(state.log[0].method, 'POST')
  assert.equal(state.log[0].path, '/api/xianxia/guild/join')
  assert.deepEqual(state.log[0].body, { adventurer_id: 1001 })

  state.join.data = JOIN_ALREADY
  const already = await mod.joinGuild(1001)
  assert.equal(already.serverMessage, JOIN_MESSAGE)
  assert.equal(already.receipt.already_joined, true)
  assert.equal(already.receipt.faction_key, 'zhenyue')
  assert.equal(already.receipt.faction_name, '镇岳堂')

  state.rejectJoin = '入堂需等级达到 5 级（当前 1 级）'
  await assert.rejects(
    mod.joinGuild(1001),
    err => err instanceof mod.ApiError && err.message === '入堂需等级达到 5 级（当前 1 级）',
  )
  state.rejectJoin = null

  state.malformedJoin = { joined: true, already_joined: false }
  await assert.rejects(mod.joinGuild(1001), /Unable to read the guild enrolment receipt/)
  state.malformedJoin = null

  const before = state.log.length
  await assert.rejects(mod.joinGuild(0), /Select an adventurer first/)
  assert.equal(state.log.length, before)
})

test('guild award claim: posts { adventurer_id }, repeat claim succeeds with already_claimed, errors pass through', async () => {
  reset()
  const fresh = await mod.claimGuildAward(1001)
  assert.equal(fresh.serverMessage, CLAIM_MESSAGE)
  assert.equal(fresh.receipt.claimed, true)
  assert.equal(fresh.receipt.already_claimed, false)
  assert.equal(fresh.receipt.claimed_at, '2026-12-25T03:30:00Z')
  assert.equal(fresh.receipt.week_key, '2026-W51')
  assert.equal(fresh.receipt.season_key, 'guild-s0031')
  assert.equal(fresh.receipt.task_key, 'first_place_weekly')
  assert.equal(fresh.receipt.spirit_stones, 50)
  assert.deepEqual(fresh.receipt.materials, [{ name: '玄铁', quantity: 2 }, { name: '灵蚕丝', quantity: 1 }])
  assert.equal(state.log.length, 1)
  assert.equal(state.log[0].method, 'POST')
  assert.equal(state.log[0].path, '/api/xianxia/guild/award/claim')
  assert.deepEqual(state.log[0].body, { adventurer_id: 1001 })

  state.claim.data = CLAIM_REPEAT
  const repeat = await mod.claimGuildAward(1001)
  assert.equal(repeat.serverMessage, CLAIM_MESSAGE)
  assert.equal(repeat.receipt.claimed, true)
  assert.equal(repeat.receipt.already_claimed, true)
  assert.equal(repeat.receipt.claimed_at, null)
  assert.equal(repeat.receipt.spirit_stones, undefined)
  assert.equal(repeat.receipt.materials, undefined)

  state.rejectClaim = '尚未报名入堂，先报名再论周课'
  await assert.rejects(
    mod.claimGuildAward(1001),
    err => err instanceof mod.ApiError && err.message === '尚未报名入堂，先报名再论周课',
  )
  state.rejectClaim = null

  state.malformedClaim = { claimed: false, already_claimed: false, claimed_at: null }
  await assert.rejects(mod.claimGuildAward(1001), /Unable to read the guild award receipt/)
  state.malformedClaim = { claimed: true, already_claimed: 'no', claimed_at: null }
  await assert.rejects(mod.claimGuildAward(1001), /Unable to read the guild award receipt/)
  state.malformedClaim = { claimed: true, already_claimed: false, claimed_at: 'x', materials: [{ name: '玄铁' }] }
  await assert.rejects(mod.claimGuildAward(1001), /Unable to read the guild award receipt/)
  state.malformedClaim = null

  // The module only ever touches the three player endpoints; embeds leaderboard in state and never calls admin routes.
  const paths = state.log.map(entry => entry.path.replace('/api/xianxia', ''))
  assert.ok(paths.every(p => ['/guild/state', '/guild/join', '/guild/award/claim'].includes(p)), `unexpected paths: ${paths.join(', ')}`)
  assert.ok(!paths.some(p => p.includes('/guild/leaderboard') || p.includes('/guild/admin')))
})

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
      export * from './src/api/arena'
      export { setBearerToken, ApiError, apiRequest } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const SEGMENTS = [{ key: 'qi_refining:1', label: '炼气·初段' }, { key: 'foundation:2', label: '筑基·中段' }]
const RULES = {
  weekly_challenges: 2, challenges_used: 0, challenges_remaining: 2,
  defense_daily_limit: 5, weekly_freeze: 1, freeze_used: 0,
  token_item: '留影符', tokens_held: 1, token_weekly_grant: 0, token_hold_cap: 8,
  max_rounds: 30, score_win: 3, score_draw: 1, score_defense_win: 1, segments: SEGMENTS,
}
const TRAJECTORY = [
  { round: 1, actor: 'challenger', damage: 18, critical: false, dodged: false, challenger_hp: 180, defender_hp: 152 },
  { round: 1, actor: 'defender', damage: 0, critical: false, dodged: true, challenger_hp: 180, defender_hp: 152 },
]
const DUEL = {
  duel_id: 101, week_key: '2026-W52', result: 'win', rounds: 14, seed: '9f1c', created_at: '2026-12-23T04:05:00',
  challenger: { adventurer_id: 1001, name: '留影甲', realm_label: '筑基', power: 186, hp_left: 120, max_hp: 180 },
  defender: { adventurer_id: 456, name: '留影客', realm_label: '筑基', power: 172, hp_left: 0, max_hp: 170 },
  trajectory: TRAJECTORY,
  report: { status: 'ready', text: '留影甲以御水术压制对手，胜。', error: null },
}
const OPPONENT = {
  adventurer_id: 456, name: '留影客', level: 20, realm_label: '筑基', power: 172,
  defense_count_today: 1, can_challenge: true, blocked_reason: null,
}
const STANDINGS = {
  week_key: '2026-W52', segments: SEGMENTS, current_segment: 'foundation:2', my_position: 2,
  rows: [
    { position: 1, adventurer_id: 700, name: '魁首', realm_label: '筑基', power: 210, score: 9, wins: 3, losses: 0, draws: 0, defense_wins: 0, title_label: '留影·本周魁首' },
    { position: 2, adventurer_id: 1001, name: '留影甲', realm_label: '筑基', power: 186, score: 3, wins: 1, losses: 0, draws: 0, defense_wins: 0 },
  ],
}

function arenaState(overrides = {}) {
  return {
    enabled: true, week_key: '2026-W52', rules: { ...RULES },
    adventurer: { id: 1001, name: '留影甲', level: 20, realm_label: '筑基', power: 186 },
    snapshot: { frozen: true, power: 180, level: 20, realm_label: '筑基', frozen_at: '2026-12-23T04:00:00', can_freeze: false, blocked_reason: '本周留影已经冻结' },
    opponents: [OPPONENT], standings: STANDINGS, replays: [DUEL],
    recent_duels: [{ duel_id: 101, result: 'win', rounds: 14, defender_name: '留影客', created_at: '2026-12-23T04:05:00', report_status: 'ready', score_delta: 3 }],
    admin: null,
    ...overrides,
  }
}

const state = {
  arena: arenaState(),
  opponents: [OPPONENT],
  replays: [DUEL],
  duels: { 101: DUEL },
  malformed: null,
  rejectFreeze: null,
  rejectChallenge: null,
  log: [],
  gold: 900,
  spirit_stone: 12,
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('x-xianxia-mock', 'contract')
  if (req.headers.authorization !== 'Bearer arena-test') {
    res.statusCode = 401; res.end(JSON.stringify({ code: 401, message: '未登录', data: null })); return
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}
  state.log.push({ method: req.method, path: url.pathname + url.search, body, at: Date.now() })
  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = (data, message = 'success') => send(200, { code: 200, message, data })
  const err = msg => send(400, { code: 400, message: msg, data: null })
  const sub = url.pathname.replace('/api/xianxia', '')

  if (req.method === 'GET' && sub.startsWith('/arena/state')) {
    if (state.malformed === 'state') return ok({ ...arenaState(), opponents: null })
    return ok(state.arena)
  }
  if (req.method === 'GET' && sub.startsWith('/arena/opponents')) {
    if (state.malformed === 'opponents') return ok({ opponents: null })
    return ok({ opponents: state.opponents })
  }
  if (req.method === 'GET' && sub.startsWith('/arena/leaderboard')) {
    if (state.malformed === 'standings') return ok({ ...STANDINGS, rows: [{ position: 1 }] })
    return ok(STANDINGS)
  }
  if (req.method === 'GET' && sub.startsWith('/arena/replays')) {
    if (state.malformed === 'replays') return ok({ replays: null })
    return ok({ replays: state.replays })
  }
  let m = sub.match(/^\/arena\/duel\/(\d+)$/)
  if (req.method === 'GET' && m) {
    const d = state.duels[Number(m[1])]
    if (!d) return err('斗法记录不存在')
    if (state.malformed === 'duel') return ok({ ...d, trajectory: [{ round: 1 }] })
    return ok(d)
  }
  if (req.method === 'POST' && sub === '/arena/freeze') {
    if (state.rejectFreeze) return err(state.rejectFreeze)
    state.arena = arenaState({ rules: { ...RULES, freeze_used: 1 }, snapshot: { ...arenaState().snapshot, frozen: true } })
    return ok(state.arena, '留影已凝定，本周以此刻的道行应战')
  }
  if (req.method === 'POST' && sub === '/arena/challenge') {
    if (state.rejectChallenge) return err(state.rejectChallenge)
    if (body.defender_adventurer_id !== 456) return err('请选择要挑战的留影')
    // Only carried tokens and weekly usage change; no currency ledger change on server.
    state.arena = arenaState({
      rules: { ...RULES, tokens_held: 0, challenges_used: 1, challenges_remaining: 1 },
      standings: { ...STANDINGS, my_position: 1 },
      recent_duels: [{ duel_id: 101, result: 'win', rounds: 14, defender_name: '留影客', created_at: '2026-12-23T04:05:00', report_status: 'ready', score_delta: 3 }],
    })
    return ok({ ...DUEL, report: { status: 'pending', text: null, error: null } }, '递帖成功，战报生成中')
  }
  if (req.method === 'GET' && /^\/\d+$/.test(sub)) return ok({ id: 1001, owner_id: 8, name: '留影甲', status: 'resting', gold: state.gold })
  if (req.method === 'GET' && sub === '/1001/currencies') return ok({ gold: state.gold, spirit_stone: state.spirit_stone })
  send(404, { code: 404, message: 'not found', data: null })
})

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('arena-test')
})
after(() => server.close())

const results = {}

test('normal state: week key, rules, snapshot, opponents, standings, replays, recent duels, my score from standings row', async () => {
  const s = await mod.fetchArenaState(1001)
  assert.equal(s.enabled, true)
  assert.equal(s.week_key, '2026-W52')
  assert.equal(s.rules.tokens_held, 1)
  assert.equal(s.snapshot.frozen, true)
  assert.equal(s.opponents[0].adventurer_id, 456)
  assert.equal(s.standings.rows[0].title_label, '留影·本周魁首')
  assert.equal(s.replays[0].trajectory[0].challenger_hp, 180)
  assert.equal(mod.myArenaStanding(s, 1001).score, 3)
  assert.equal(s.standings.my_position, 2)
  results.normal = { weekKey: s.week_key, myScore: 3, myPosition: 2, trajectorySteps: s.replays[0].trajectory.length }
})

test('enabled=false state (snapshot null, segments empty) and server rejection of writes verbatim', async () => {
  const disabled = arenaState({
    enabled: false, snapshot: null, opponents: [], replays: [], recent_duels: [],
    rules: { ...RULES, segments: [], tokens_held: 0, challenges_used: 0 },
    standings: { ...STANDINGS, segments: [], current_segment: '', rows: [], my_position: null },
  })
  state.arena = disabled
  const got = await mod.fetchArenaState(1001)
  assert.equal(got.enabled, false)
  assert.equal(got.snapshot, null)
  assert.deepEqual(got.rules.segments, [])
  assert.equal(mod.myArenaStanding(got, 1001), null)
  state.rejectFreeze = '留影擂台尚未开放'
  state.rejectChallenge = '留影擂台尚未开放'
  await assert.rejects(mod.freezeArenaSnapshot(1001), err => err instanceof mod.ApiError && err.message === '留影擂台尚未开放')
  await assert.rejects(mod.challengeArenaOpponent(1001, 456), err => err instanceof mod.ApiError && err.message === '留影擂台尚未开放')
  state.rejectFreeze = null; state.rejectChallenge = null
  results.disabled = { enabled: got.enabled, snapshot: got.snapshot, writeError: '留影擂台尚未开放' }
})

test('empty lists and malformed fields: empty arrays pass, invalid payloads rejected (never cleared to empty)', async () => {
  const empty = arenaState({ opponents: [], replays: [], recent_duels: [] })
  state.arena = empty
  state.opponents = []
  state.replays = []
  const s = await mod.fetchArenaState(1001)
  assert.deepEqual(s.opponents, [])
  assert.deepEqual(s.replays, [])
  assert.deepEqual(await mod.fetchArenaOpponents(1001), [])
  assert.deepEqual(await mod.fetchArenaReplays(), [])

  state.malformed = 'state'
  await assert.rejects(mod.fetchArenaState(1001), /Unable to read the shadow arena state/)
  state.malformed = 'opponents'
  await assert.rejects(mod.fetchArenaOpponents(1001), /Unable to read the shadow arena opponents/)
  state.malformed = 'standings'
  await assert.rejects(mod.fetchArenaLeaderboard(), /Unable to read the arena leaderboard/)
  state.malformed = 'replays'
  await assert.rejects(mod.fetchArenaReplays(), /Unable to read the arena replays/)
  state.malformed = 'duel'
  await assert.rejects(mod.fetchArenaDuel(101), /Unable to read the duel report/)
  state.malformed = null
  results.emptyAndMalformed = { emptyArrays: true, malformedRejected: true }
})

test('error message pass-through on freeze, challenge and duel detail', async () => {
  state.rejectFreeze = '本周留影已经冻结，无法重复冻结'
  await assert.rejects(mod.freezeArenaSnapshot(1001), err => err instanceof mod.ApiError && err.message === '本周留影已经冻结，无法重复冻结')
  state.rejectFreeze = null
  state.rejectChallenge = '随身没有「留影符」，无法发起挑战；可去「宗门 → 宗门兑换」用贡献换取'
  await assert.rejects(mod.challengeArenaOpponent(1001, 456), err => err instanceof mod.ApiError && err.message === '随身没有「留影符」，无法发起挑战；可去「宗门 → 宗门兑换」用贡献换取')
  state.rejectChallenge = null
  await assert.rejects(mod.fetchArenaDuel(9999), err => err instanceof mod.ApiError && err.message === '斗法记录不存在')
  results.errorPassThrough = [
    '本周留影已经冻结，无法重复冻结',
    '随身没有「留影符」，无法发起挑战；可去「宗门 → 宗门兑换」用贡献换取',
    '斗法记录不存在',
  ]
})

test('write-then-refetch: freeze returns state + Chinese message; challenge returns bare duel; refetch state + wallet + duel', async () => {
  state.arena = arenaState()
  const before = state.log.length
  const frozen = await mod.freezeArenaSnapshot(1001)
  assert.equal(frozen.serverMessage, '留影已凝定，本周以此刻的道行应战')
  assert.equal(frozen.state.rules.freeze_used, 1)
  const afterFreeze = await mod.fetchArenaState(1001)
  assert.equal(afterFreeze.rules.freeze_used, 1)
  const wallet = await mod.apiRequest('/1001/currencies')

  const challenged = await mod.challengeArenaOpponent(1001, 456)
  assert.equal(challenged.serverMessage, '递帖成功，战报生成中')
  assert.equal(challenged.duel.duel_id, 101)
  assert.equal(challenged.duel.report.status, 'pending')
  const afterChallenge = await mod.fetchArenaState(1001)
  assert.equal(afterChallenge.rules.tokens_held, 0)
  assert.equal(afterChallenge.rules.challenges_used, 1)
  assert.equal(afterChallenge.standings.my_position, 1)
  const walletAfter = await mod.apiRequest('/1001/currencies')
  assert.equal(walletAfter.gold, 900, 'arena never mutates currency; server state only')

  const duelDetail = await mod.fetchArenaDuel(challenged.duel.duel_id)
  assert.equal(duelDetail.duel_id, 101)
  const seq = state.log.slice(before).map(e => `${e.method} ${e.path}`)
  const freezePost = seq.findIndex(x => x.includes('POST /api/xianxia/arena/freeze'))
  const challengePost = seq.findIndex(x => x.includes('POST /api/xianxia/arena/challenge'))
  assert.ok(freezePost >= 0 && seq.findIndex((x, i) => i > freezePost && x.includes('GET /api/xianxia/arena/state')) > freezePost)
  assert.ok(challengePost > freezePost && seq.findIndex((x, i) => i > challengePost && x.includes('GET /api/xianxia/arena/state')) > challengePost)
  assert.ok(seq.slice(challengePost).some(x => x.includes('/1001/currencies')))
  results.writeThenRefetch = {
    freezeMessage: frozen.serverMessage,
    challengeMessage: challenged.serverMessage,
    tokensAfter: afterChallenge.rules.tokens_held,
    positionAfter: afterChallenge.standings.my_position,
    currencyUnchanged: walletAfter.gold === 900 && wallet.gold === 900,
    sequence: seq,
  }

  writeFileSync(`${outDir}/p0-4-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

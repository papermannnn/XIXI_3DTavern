import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdirSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const root = process.cwd()
const outDir = `${root}/.tmp/p2-research`
mkdirSync(outDir, { recursive: true })

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/api/beast-garden'
      export { setBearerToken, ApiError } from './src/api/client'
    `,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const AFFINITY = {
  key: 'wood_wood', label: '木木相生', modifier: 1.15, root: 'wood', root_label: '木灵根',
  beast_element: 'wood', beast_element_label: '木',
}
const PET = {
  equipment_id: 61, adventurer_id: 1001, adventurer_name: '云中鹤', name: '小灰', species: '青丘狐',
  beast_key: 'qingqiu_fox', tier: 2, tier_label: '二阶', threat: 'low', rarity: 'rare', evolution_stage: 1,
  origin: '云岫林', element: 'wood', element_label: '木', source_dungeons: ['云岫林'], source_regions: ['青岚州'],
  carry_bonus_pct: 3, carry_bonus_text: '识途 +3%', location: 'carry', desc: '栖于林间的灵狐。',
  life: {
    life_id: 'sb_pet1', status: 'active', revision: 2, temperament: '安静', bond: '亲近', focus: '听风',
    marks: [{ name: '续荫', detail: '带着一缕余韵。' }], capabilities: [], relations: [], memory_count: 4,
    updated_at: '2026-12-25T01:00:00Z',
  },
  cradle_status: null,
}
const CRADLE = {
  id: 'cradle_abc', life_id: 'sb_new1', source_life_id: 'sb_pet1', request_id: 'req-1', species_key: 'qingqiu_fox',
  status: 'growing', hatch_at: '2026-12-25T08:00:00Z', created_at: '2026-12-25T02:00:00Z', updated_at: '2026-12-25T02:00:00Z',
  pet_name: '小月',
}
const GENERATION = {
  id: 'sbg_abc', life_id: 'sb_new1', status: 'pending', intent_kind: 'rest',
  intent_text: '唤醒灵胚，让新生灵兽第一次睁眼。', purpose: 'hatch', cradle_id: 'cradle_abc',
  result: null, error_code: null, model_used: null,
  created_at: '2026-12-25T02:01:00Z', updated_at: '2026-12-25T02:01:00Z',
}
function gardenPayload(overrides = {}) {
  return {
    adventurer: { id: 1001, name: '云中鹤' },
    garden: { garden_level: 4, tier_cap: 3, tier_label: '三阶' },
    pets: [PET],
    carry_states: [{ adventurer_id: 1001, adventurer_name: '云中鹤', carried: 1, warehoused: 0, limit: 2 }],
    codex: [{
      key: 'qingqiu_fox', name: '青丘狐', tier: 2, tier_label: '二阶', element: 'wood', element_label: '木',
      threat: 'low', rarity: 'rare', dungeons: ['云岫林'], regions: ['青岚州'], affinity: AFFINITY,
      carry_bonus_pct: 3, locked: false, required_tier: 1,
    }],
    zones: [{
      key: 'qinglan', name: '云岫林', theme: '林', effective_theme: '雾林', revision: 3,
      updated_at: '2026-12-25T01:00:00Z',
      state: { visitor: { species_key: 'qingqiu_fox', name: '青丘狐', mood: '安静', status: 'visiting' } },
      care_count: 2, attitude: { key: 'wary', label: '戒备', stage: 1, progress: 40, next_at: 3 },
      my_care: false, can_nurture: true,
    }],
    event: {
      id: 'sge_1', event_key: 'spirit_tide', ecology_day: '2026-12-25', ecology_revision: 1,
      status: 'active', payload: { title: '万灵夜渡', summary: '灵兽循着夜潮穿过灵苑。' },
      created_at: '2026-12-25T00:00:00Z', rolled_back_at: null,
    },
    metrics: { total_pets: 1 },
    cradles: [],
    legacy: [{ life_id: 'sb_old', name: '老灰', species_key: 'qingqiu_fox', memory_count: 7 }],
    can_nurture_visitor: true, my_nurtured_zone_key: '', round_day: '2026-12-25', round_resets_at: '2026-12-26T00:00:00Z',
    ...overrides,
  }
}
function pavilionPayload(overrides = {}) {
  const g = gardenPayload()
  return {
    pets: g.pets, carry_states: g.carry_states, garden: g.garden, codex: g.codex,
    count: g.pets.length, showcase_names: ['小灰'], ...overrides,
  }
}

const state = { garden: gardenPayload(), pavilion: pavilionPayload(), malformed: '', reject: '', log: [], wakeStatus: 'pending', leaderboard: { pets: [{ equipment_id: 61, name: '小灰', owner_id: 1001, owner_name: '云中鹤', species: '青丘狐', tier: 2, tier_label: '二阶', rarity: 'rare', evolution_stage: 1, origin: '云岫林' }], count: 37 } }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (req.headers.authorization !== 'Bearer p2beast') { res.statusCode = 401; res.end(JSON.stringify({ code: 401, message: '未登录', data: null })); return }
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  state.log.push({ method: req.method, path: url.pathname + url.search, body })
  const send = (status, payload) => { res.statusCode = status; res.end(JSON.stringify(payload)) }
  const ok = (data, message = 'success') => send(200, { code: 200, message, data })
  const err = msg => send(400, { code: 400, message: msg, data: null })
  const sub = url.pathname.replace('/api/xianxia', '')

  if (req.method === 'GET' && sub === '/my/beast-garden') {
    if (state.reject) return err(state.reject)
    if (state.malformed === 'garden') return ok(gardenPayload({ garden: { garden_level: 4, tier_cap: '3', tier_label: '三阶' } }))
    if (state.malformed === 'affinity') {
      const g = gardenPayload()
      g.codex[0].affinity = 1.15
      return ok(g)
    }
    return ok(state.garden)
  }
  if (req.method === 'GET' && sub === '/my/beast-pets') {
    if (state.malformed === 'pavilion') return ok(pavilionPayload({ count: '1' }))
    return ok(state.pavilion)
  }
  if (req.method === 'POST' && sub === '/1001/unequip') return ok({ ok: true, location: 'warehouse', item_id: body.item_id }, '已寄养到灵兽园')
  if (req.method === 'POST' && sub === '/1001/equip') return ok({ ok: true, location: 'carry', item_id: body.item_id }, '已设为随行')
  if (req.method === 'POST' && sub === '/my/beast-garden/visitors/qinglan/nurture') {
    if (state.reject) return err(state.reject)
    return ok({ key: 'qinglan', name: '云岫林', care_count: 3, my_care: true, attitude: { key: 'trust', label: '亲近', stage: 2, progress: 10, next_at: 5 } }, '你替它理顺了被夜露打湿的绒毛')
  }
  if (req.method === 'POST' && sub === '/my/beast-garden/cradles') {
    if (state.reject) return err(state.reject)
    if (!body.idempotency_key || body.idempotency_key.length > 80) return err('请求标识不合法')
    return ok({ cradle: { ...CRADLE, request_id: body.idempotency_key, pet_name: undefined }, pet_name: '小月' }, '灵胚已开始孕育')
  }
  if (req.method === 'POST' && sub === '/my/beast-garden/cradles/cradle_abc/wake') {
    if (state.reject) return err(state.reject)
    if (!body.idempotency_key || body.idempotency_key.length > 80) return err('请求标识不合法')
    return ok({ ...GENERATION, status: state.wakeStatus }, '唤灵已提交，静候它第一次睁眼')
  }
  if (req.method === 'GET' && sub === '/my/beast-generations/sbg_abc') return ok({ ...GENERATION, status: 'completed', result: { scene: '它睁开了眼。' } })
  if (req.method === 'GET' && sub === '/beast-pet-leaderboard') {
    if (state.malformed === 'leaderboard') return ok({ pets: state.leaderboard.pets, count: null })
    const limit = Number(url.searchParams.get('limit') || 20)
    return ok({ pets: state.leaderboard.pets.slice(0, limit), count: state.leaderboard.count })
  }
  if (req.method === 'POST' && sub === '/my/beast-pet-showcase') {
    if (state.reject) return err(state.reject)
    if (!body.pet_name) return ok({ adventurer_id: body.adventurer_id, showcase: null }, '已取消展示')
    return ok({ adventurer_id: body.adventurer_id, showcase: { name: body.pet_name, species: '青丘狐', tier: 2, tier_label: '二阶', rarity: 'rare' } }, '已挂出展示')
  }
  if (req.method === 'POST' && sub === '/my/beasts/%E5%B0%8F%E7%81%B0/release') {
    if (state.reject) return err(state.reject)
    if (body.confirmation !== '小灰') return err('请完整输入灵兽名以确认送别')
    return ok({ life_id: 'sb_pet1', name: '小灰', status: 'ended' }, '它已归于山海')
  }
  send(404, { code: 404, message: 'not found', data: null })
})

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const realFetch = globalThis.fetch
  const origin = `http://127.0.0.1:${server.address().port}`
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)
  mod.setBearerToken('p2beast')
})
after(() => server.close())
const results = {}

test('beast garden: affinity object, codex/zones/cradles/event parse; malformed rejected; server message kept', async () => {
  const g = await mod.fetchBeastGarden(1001)
  assert.equal(g.garden.garden_level, 4)
  assert.equal(g.codex[0].affinity.label, '木木相生')
  assert.equal(g.codex[0].affinity.modifier, 1.15)
  assert.equal(g.zones[0].attitude.label, '戒备')
  assert.equal(g.event.payload.title, '万灵夜渡')
  assert.equal(g.pets[0].life.memory_count, 4)
  assert.ok(state.log.some(e => e.path === '/api/xianxia/my/beast-garden?adventurer_id=1001'))

  state.malformed = 'garden'
  await assert.rejects(mod.fetchBeastGarden(1001), /Unable to read the spirit beast garden/)
  state.malformed = 'affinity'
  await assert.rejects(mod.fetchBeastGarden(1001), /Unable to read the spirit beast garden/)
  state.malformed = ''
  state.reject = '修士不存在'
  await assert.rejects(mod.fetchBeastGarden(9), err => err instanceof mod.ApiError && err.message === '修士不存在')
  state.reject = ''
  results.garden = { affinity: g.codex[0].affinity.key, zones: g.zones.length }
})

test('beast pavilion: count and showcase_names, malformed rejection', async () => {
  const p = await mod.fetchMyBeastPets()
  assert.equal(p.count, 1)
  assert.deepEqual(p.showcase_names, ['小灰'])
  state.malformed = 'pavilion'
  await assert.rejects(mod.fetchMyBeastPets(), /Unable to read the spirit pet pavilion/)
  state.malformed = ''
  results.pavilion = { count: p.count, showcase: p.showcase_names }
})

test('beast writes: move, nurture, cradle start/wake idempotency, generation refresh', async () => {
  const before = state.log.length
  const moved = await mod.moveBeastPet(1001, 61, 'warehouse')
  assert.equal(moved.serverMessage, '已寄养到灵兽园')
  await mod.moveBeastPet(1001, 61, 'carry')

  const nut = await mod.nurtureBeastZone(1001, 'qinglan')
  assert.equal(nut.serverMessage, '你替它理顺了被夜露打湿的绒毛')
  state.reject = '你今日已在「云岫林」照看过，明日再来'
  await assert.rejects(mod.nurtureBeastZone(1001, 'qinglan'), err => err instanceof mod.ApiError && err.message.includes('明日再来'))
  state.reject = ''

  await assert.rejects(mod.startBeastCradle('小灰', '  '), /idempotency key/)
  const key = `cradle:1001:小灰:${'a'.repeat(40)}`
  assert.ok(key.length <= 80)
  const started = await mod.startBeastCradle('小灰', key)
  assert.equal(started.receipt.pet_name, '小月')
  assert.equal(started.receipt.cradle.status, 'growing')
  assert.equal(state.log.at(-1).body.idempotency_key, key)

  const wakeKey = 'wake:cradle_abc:key-1'
  const woken = await mod.wakeBeastCradle('cradle_abc', wakeKey)
  assert.equal(woken.generation.status, 'pending')
  assert.equal(woken.generation.purpose, 'hatch')
  assert.equal(state.log.at(-1).body.idempotency_key, wakeKey)
  const gen = await mod.fetchBeastGeneration('sbg_abc')
  assert.equal(gen.status, 'completed')

  const seq = state.log.slice(before).map(e => `${e.method} ${e.path}`)
  assert.ok(seq.includes('POST /api/xianxia/1001/unequip'))
  assert.ok(seq.includes('POST /api/xianxia/my/beast-garden/visitors/qinglan/nurture'))
  assert.ok(seq.includes('POST /api/xianxia/my/beast-garden/cradles'))
  assert.ok(seq.includes('POST /api/xianxia/my/beast-garden/cradles/cradle_abc/wake'))
  results.writes = { seq, cradlePet: started.receipt.pet_name, wakeStatus: woken.generation.status }
})

test('beast showcase, release, leaderboard contract', async () => {
  const shown = await mod.setBeastShowcase(1001, '小灰')
  assert.equal(shown.receipt.showcase.name, '小灰')
  const cleared = await mod.setBeastShowcase(1001, null)
  assert.equal(cleared.receipt.showcase, null)
  assert.equal(state.log.at(-1).body.pet_name, '')

  await assert.rejects(mod.releaseBeast('小灰', '小'), err => err instanceof mod.ApiError && err.message.includes('完整输入'))
  const released = await mod.releaseBeast('小灰', '小灰')
  assert.equal(released.receipt.status, 'ended')
  assert.equal(state.log.at(-1).body.confirmation, '小灰')

  const lb = await mod.fetchBeastPetLeaderboard(200)
  assert.equal(lb.count, 37)
  assert.equal(state.log.at(-1).path.includes('limit=50'), true)
  state.malformed = 'leaderboard'
  await assert.rejects(mod.fetchBeastPetLeaderboard(), /Unable to read the spirit pet leaderboard/)
  state.malformed = ''
  results.showcaseRelease = { leaderboardCount: lb.count, releaseStatus: released.receipt.status }

  writeFileSync(`${outDir}/p2-beast-garden-contract-results.json`, JSON.stringify({ passed: true, results }, null, 2), 'utf-8')
})

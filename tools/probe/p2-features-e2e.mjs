import http from 'node:http'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import puppeteer from 'puppeteer-core'

const root = process.cwd()
const outDir = resolve(root, 'shots/p2-features')
mkdirSync(outDir, { recursive: true })
const only = (process.argv.find(a => a.startsWith('--only=')) || '--only=all').slice(7)
const shouldRun = name => only === 'all' || only === name
const seatFixture = JSON.parse(readFileSync(resolve(root, 'src/data/tavern-seats.mock.json'), 'utf8'))
const sleep = ms => new Promise(r => setTimeout(r, ms))

/* ---------------- beast garden fixtures ---------------- */
const AFFINITY = { key: 'wood_wood', label: '木木相生', modifier: 1.15, root: 'wood', root_label: '木灵根', beast_element: 'wood', beast_element_label: '木' }
function pet(overrides = {}) {
  return {
    equipment_id: 61, adventurer_id: 1001, adventurer_name: '云中鹤', name: '小灰', species: '青丘狐',
    beast_key: 'qingqiu_fox', tier: 2, tier_label: '二阶', threat: 'low', rarity: 'rare', evolution_stage: 1,
    origin: '云岫林', element: 'wood', element_label: '木', source_dungeons: ['云岫林'], source_regions: ['青岚州'],
    carry_bonus_pct: 3, carry_bonus_text: '识途 +3%', location: 'carry', desc: '栖于林间的灵狐。',
    life: {
      life_id: 'sb_pet1', status: 'active', revision: 2, temperament: '安静', bond: '亲近', focus: '听风',
      marks: [{ name: '续荫', detail: '带着一缕余韵。' }], capabilities: [], relations: [], memory_count: 4,
      updated_at: '2026-12-25T01:00:00Z',
    },
    cradle_status: null, ...overrides,
  }
}
const CRADLE = {
  id: 'cradle_abc', life_id: 'sb_new1', source_life_id: 'sb_pet1', request_id: 'old-key', species_key: 'qingqiu_fox',
  status: 'growing', hatch_at: '2026-12-25T08:00:00Z', created_at: '2026-12-25T02:00:00Z', updated_at: '2026-12-25T02:00:00Z',
}
const GENERATION = {
  id: 'sbg_abc', life_id: 'sb_new1', status: 'pending', intent_kind: 'rest',
  intent_text: '唤醒灵胚，让新生灵兽第一次睁眼。', purpose: 'hatch', cradle_id: 'cradle_abc',
  result: null, error_code: null, model_used: null, created_at: '2026-12-25T02:01:00Z', updated_at: '2026-12-25T02:01:00Z',
}
function beastGardenFixture() {
  return {
    adventurer: { id: 1001, name: '云中鹤' },
    garden: { garden_level: 4, tier_cap: 3, tier_label: '三阶' },
    pets: [pet()],
    carry_states: [{ adventurer_id: 1001, adventurer_name: '云中鹤', carried: 1, warehoused: 0, limit: 2 }],
    codex: [{
      key: 'qingqiu_fox', name: '青丘狐', tier: 2, tier_label: '二阶', element: 'wood', element_label: '木',
      threat: 'low', rarity: 'rare', dungeons: ['云岫林'], regions: ['青岚州'], affinity: AFFINITY,
      carry_bonus_pct: 3, locked: false, required_tier: 1,
    }],
    zones: [{
      key: 'qinglan', name: '云岫林', theme: '林', effective_theme: '雾林', revision: 3, updated_at: '2026-12-25T01:00:00Z',
      state: { visitor: { species_key: 'qingqiu_fox', name: '青丘狐', mood: '安静', status: 'visiting' } },
      care_count: 2, attitude: { key: 'wary', label: '戒备', stage: 1, progress: 40, next_at: 3 },
      my_care: false, can_nurture: true,
    }],
    event: {
      id: 'sge_1', event_key: 'spirit_tide', ecology_day: '2026-12-25', ecology_revision: 1, status: 'active',
      payload: { title: '万灵夜渡', summary: '灵兽循着夜潮穿过灵苑。', tags: ['夜潮'] },
      created_at: '2026-12-25T00:00:00Z', rolled_back_at: null,
    },
    metrics: { total_pets: 1 }, cradles: [],
    legacy: [{ life_id: 'sb_old', name: '老灰', species_key: 'qingqiu_fox', memory_count: 7 }],
    can_nurture_visitor: true, my_nurtured_zone_key: '', round_day: '2026-12-25', round_resets_at: '2026-12-26T00:00:00Z',
  }
}
function freshBeast() {
  const garden = beastGardenFixture()
  return {
    garden,
    pavilion: { pets: garden.pets, carry_states: garden.carry_states, garden: garden.garden, codex: garden.codex, count: 1, showcase_names: [] },
    board: { pets: [{ equipment_id: 61, name: '小灰', owner_id: 1001, owner_name: '云中鹤', species: '青丘狐', tier: 2, tier_label: '二阶', rarity: 'rare', evolution_stage: 1, origin: '云岫林' }], count: 37 },
    generation: { ...GENERATION }, generationStatus: 'pending', catalyst: 2, reject: '',
  }
}

/* ---------------- guild fixtures ---------------- */
const GUILD_FACTION = (o = {}) => ({
  key: 'zhenyue', name: '镇岳堂', member_count: 3, active_count: 2, capped_power: 15000, total_power: 18000,
  person_ratio: 0.5, power_ratio: 0.54, weighted_index: 0.518, weekly_winner: true,
  compensation: { next_pick: false, note: '本周加权指数居强，下一次每周再平衡由对方先手蛇形选人。' }, ...o,
})
function guildState(o = {}) {
  return {
    enabled: true,
    season: { season_key: 'guild-s0031', status: 'active', season_week: 1, season_week_count: 2, starts_at: '2026-12-21T00:00:00Z', ends_at: '2027-01-04T00:00:00Z', week_key: '2026-W52', weeks_remaining: 1, label: '第32届堂口会盟' },
    enrollment: { joined: true, faction_key: 'zhenyue', faction_name: '镇岳堂', awaiting_assignment: false, joined_at: '2026-12-22T08:10:00Z' },
    factions: [
      GUILD_FACTION(),
      GUILD_FACTION({ key: 'tingtao', name: '听涛堂', capped_power: 13000, total_power: 13000, power_ratio: 0.46, weighted_index: 0.482, weekly_winner: false, compensation: { next_pick: true, note: '本周加权指数居弱，下一次每周再平衡由本堂先手蛇形选人。' } }),
    ],
    balance: {
      week_key: '2026-W52', computed_at: '2026-12-21T00:05:00Z', person_weight: 55, power_weight: 45, power_cap: 6000,
      weaker_faction: 'tingtao', next_pick_faction: 'tingtao',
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
    admin: null, ...o,
  }
}
function disabledGuild() {
  return {
    enabled: false, season: null, enrollment: null, factions: [], balance: null,
    leaderboard: { week_key: '2026-W52', rows: [], my_position: null, my_activity_count: 0 }, awards: null, history: [], admin: null,
  }
}

/* ---------------- sect fixtures ---------------- */
const SECT_FACTION = { key: 'qingyun', name: '青山宗', world_name: '青岚州', contribution_label: '宗门贡献' }
const SECT_RANK_REGISTERED = {
  key: 'registered', name: '记名弟子', order: 1, realm_key: 'qi_refining', min_level: 1, min_stage: 0, min_contribution: 0,
  implemented: true, planned: false, privileges: ['宗门日俸', '宗门兑换'],
  capability: { rank_key: 'registered', available: true, name: '记名弟子权限', description: '可参与宗门共建与兑换', exchange_discount_pct: 0, note: '当前版本仅登记职位权限，不开放发布审批、秘境配额等操作。' },
}
const SECT_RANK_OUTER = {
  key: 'outer', name: '外门弟子', order: 2, realm_key: 'qi_refining', min_level: 6, min_stage: 1, min_contribution: 300,
  implemented: true, planned: false, privileges: ['每日灵石俸禄', '兑换折扣'],
  capability: { rank_key: 'outer', available: true, name: '外门弟子权限', description: '兑换可享宗门折扣', exchange_discount_pct: 5, note: '外门弟子权限已登记。' },
}
const SECT_RANK_ELDER = {
  key: 'elder', name: '长老', order: 6, realm_key: 'foundation', min_level: 30, min_stage: 2, min_contribution: 5000,
  implemented: false, planned: true, privileges: [], capability: {},
}
function sectEligibility(o = {}) {
  return { level: 12, realm_key: 'qi_refining', stage_index: 2, level_ok: true, realm_ok: true, contribution_ok: true, eligible: true, reasons: [], ...o }
}
function sectContribution(o = {}) {
  return {
    label: '宗门贡献', balance: 320, total: 520, sect_total: 18800, weekly: 120, week_key: '2026-W52',
    sources: [{ key: 'daily_stipend', label: '职位日俸', source_types: ['daily_stipend'] }], ...o,
  }
}
function sectMembership(o = {}) {
  return { faction_key: 'qingyun', rank_key: 'registered', status: 'active', joined_at: '2026-12-20T01:00:00', contribution: 320, weekly_contribution: 120, week_key: '2026-W52', last_promoted_at: null, ...o }
}
function sectState(o = {}) {
  const rank = o.rank !== undefined ? o.rank : SECT_RANK_REGISTERED
  const nextRank = o.next_rank !== undefined ? o.next_rank : SECT_RANK_OUTER
  const nextEligibility = o.next_eligibility !== undefined ? o.next_eligibility : sectEligibility()
  const base = {
    faction: SECT_FACTION, joined: true, level: 12, stamina: { current: 80, max: 100 },
    membership: sectMembership(), rank, rank_frozen: false, next_rank: nextRank, next_eligibility: nextEligibility,
    rank_ladder: [
      { ...SECT_RANK_REGISTERED, current: true, reached: true, eligibility: null },
      { ...SECT_RANK_OUTER, current: false, reached: false, eligibility: nextRank?.key === 'outer' ? nextEligibility : null },
      { ...SECT_RANK_ELDER, current: false, reached: false, eligibility: null },
    ],
    rank_stipend: { daily: 20, note: '每日首次打开宗门名册时自动发放，重复打开不重复领取。' },
    privileges: ['宗门日俸', '宗门兑换'],
    rank_capability: { ...SECT_RANK_REGISTERED.capability },
    authority: {
      implemented: false, planned_actions: ['发布宗门公告', '审批入宗申请'], available_actions: [],
      declared_privileges: ['宗门日俸', '宗门兑换'], note: '当前仅登记职位权限；发布、审批与配额操作尚未开放。',
    },
    join: { rank_key: 'registered', min_level: 1, ritual_name: '入宗仪式', ritual_text: '测灵根、过问心台，自此名列青山宗门墙。' },
    contribution: sectContribution(), rebirth_subsidy: {},
  }
  return { ...base, ...o, rank, next_rank: nextRank, next_eligibility: nextEligibility }
}
function unjoinedSectState(overrides = {}) {
  return {
    ...sectState({
      joined: false, membership: null, rank: null, next_rank: null, next_eligibility: null,
      privileges: [], rank_capability: { note: '入宗后解锁职位权限。' },
      contribution: sectContribution({ balance: 0, total: 0, weekly: 0, sources: [] }),
      rank_ladder: [
        { ...SECT_RANK_REGISTERED, current: false, reached: false, eligibility: null },
        { ...SECT_RANK_OUTER, current: false, reached: false, eligibility: null },
        { ...SECT_RANK_ELDER, current: false, reached: false, eligibility: null },
      ],
    }),
    ...overrides,
  }
}
function sectBuilding(key, name, o = {}) {
  return {
    key, name, icon: '*', order: 1, description: `${name}的说明由服务端下发。`, level: 1, max_level: 3, status: 'active',
    level_label: '初具规模', unlocks: {}, progress: { points: 120, required: 300, percent: 40, max_level: 3, at_max_level: false },
    next_level: { level: 2, label: '渐成气象', required_points: 300, unlocks: { discount: ['兑换九折'] } },
    help: { stamina_per_help: 10, points_per_help: 20 }, material_values: { wood: 1, stone: 1, iron_ore: 6, iron_ingot: 11 },
    last_upgraded_at: null, ...o,
  }
}
function sectPost(id, title, o = {}) {
  return {
    id, category_key: 'notice', category_name: '宗门公告', title, body: `${title}的正文由服务端下发。`,
    author_name: '执事·青岚', source: 'sect', is_pinned: id === 101, is_active: true, reply_count: id === 101 ? 1 : 0,
    flower_count: 3, flowered: false, created_at: '2026-12-22T03:00:00', ...o,
  }
}
function freshSect() {
  const posts = [
    sectPost(101, '宗门公告·冬季开炉'),
    sectPost(102, '世界线·青岚州近况'),
    sectPost(103, '共建进度·藏经阁修缮'),
    sectPost(104, '门规与说明·共修须知'),
  ]
  const details = {
    101: { ...posts[0], replies: [{ id: 501, content: '谨遵执事吩咐。', adventurer_id: 1003, adventurer_name: '铁山', created_at: '2026-12-22T05:00:00' }] },
    102: { ...posts[1], replies: [] },
    103: { ...posts[2], replies: [] },
    104: { ...posts[3], replies: [] },
  }
  return {
    state: sectState(),
    contributions: {
      faction: SECT_FACTION, joined: true, membership: sectMembership(), contribution: sectContribution(), rank: SECT_RANK_REGISTERED,
      weekly_position: 2, total_position: 5, week_key: '2026-W52',
      weekly_sources: [{ key: 'construction_help', label: '宗门帮工', amount: 60, source_types: ['sect_help'] }, { key: 'sect_donation', label: '材料上缴', amount: 60 }],
    },
    rankings: {
      faction: SECT_FACTION, week_key: '2026-W52', last_week_key: '2026-W51',
      last_week: [{ position: 1, adventurer_id: 1001, name: '云中鹤', contribution: 210, spirit_stone_reward: 100 }],
      weekly: [
        { position: 1, adventurer_id: 1003, name: '铁山', rank_key: 'outer', rank_name: '外门弟子', contribution: 150, total_contribution: 600 },
        { position: 2, adventurer_id: 1001, name: '云中鹤', rank_key: 'registered', rank_name: '记名弟子', contribution: 120, total_contribution: 320 },
      ],
      total: [
        { position: 1, adventurer_id: 1003, name: '铁山', rank_key: 'outer', rank_name: '外门弟子', contribution: 150, total_contribution: 600 },
        { position: 2, adventurer_id: 1001, name: '云中鹤', rank_key: 'registered', rank_name: '记名弟子', contribution: 120, total_contribution: 320 },
      ],
    },
    buildings: {
      faction: SECT_FACTION, joined: true, labor: { stamina_per_help: 10, points_per_help: 20 },
      buildings: [
        sectBuilding('library', '藏经阁', { order: 3 }),
        sectBuilding('beast_garden', '灵兽园', { order: 4, beast_tier_cap: 3, progress: { points: 300, required: 300, percent: 100, max_level: 3, at_max_level: true }, next_level: null }),
      ],
    },
    posts, details,
    categories: [{ key: 'notice', name: '宗门公告', order: 1 }, { key: 'rules', name: '门规与说明', order: 4 }],
    exchange: {
      faction: SECT_FACTION, joined: true, currency: 'contribution',
      entries: [
        {
          key: 'pill_qi', kind: 'item', ref: 'qi_gathering_pill', name: '聚气丹', description: '服之可助炼气修士稳固气海。',
          base_cost: 40, discount_pct: 5, cost: 38, currency: 'contribution', currency_label: '宗门贡献',
          min_rank_key: 'outer', building_key: 'alchemy', building_level: 1, quantity: 2, daily_limit: 2, weekly_limit: 10,
          daily_purchased: 0, weekly_purchased: 1,
          entitlement: { available: true, reasons: [], currency: 'contribution', base_cost: 40, discount_pct: 5, cost: 38, contribution_balance: 320, spirit_stone_balance: 88, building_level: 1 },
        },
        {
          key: 'art_sword', kind: 'technique', ref: 'qingyun_sword', name: '青云剑诀', description: '青山宗外门剑诀。',
          base_cost: 200, discount_pct: 0, cost: 200, currency: 'contribution', currency_label: '宗门贡献',
          min_rank_key: 'registered', building_key: 'library', building_level: 1, quantity: 1, daily_limit: 0, weekly_limit: 0,
          entitlement: { available: false, reasons: ['藏经阁等级不足（需 2 级，当前 1 级）'], currency: 'contribution', base_cost: 200, discount_pct: 0, cost: 200, contribution_balance: 320, spirit_stone_balance: 88, building_level: 1 },
        },
      ],
    },
    titles: {
      faction: SECT_FACTION, joined: true, realm_key: 'qi_refining', rank_key: 'registered',
      titles: [
        { code: 'sect_registered', name: '青山记名', description: '初入山门的记名铭牌。', frame_key: 'jade', is_available: true, condition: '完成入宗仪式', progress_current: 1, progress_required: 1, title_id: 21, active: true },
        { code: 'sect_outer', name: '青山外门', description: '外门弟子的青锋铭牌。', frame_key: 'gold', is_available: false, condition: '晋升外门弟子', progress_current: 1, progress_required: 2, title_id: null, active: false },
      ],
    },
    gifts: {
      adventurer_id: 1001, name: '云中鹤',
      gifts: [{
        realm_key: 'qi_refining', crossed_realm_label: '炼气', entered_realm_label: '筑基',
        narrative: '灵台澄明，气海翻涌，你跨过了筑基的门槛。',
        reward: { spirit_stone: 60, title_code: 'realm_zhuji', title_name: '筑基纪念', announced: true, spirit_stone_balance: 200, primary_skill: { skill_name: '青云剑诀', tier_label: '小成', affinity_label: '木灵根', points: 30 } },
        at: '2026-12-20T02:00:00', title_code: 'realm_zhuji', title_id: 33, title_name: '筑基纪念', title_worn: true,
      }],
    },
    rejectHelp: '', rejectReply: '', rejectExchange: '',
  }
}

const state = {
  apiLog: [], gold: 900, spirit_stone: 88, beast: freshBeast(), guild: guildState(), sect: freshSect(),
  guildJoinAlready: false, guildJoinReject: '', guildClaimReject: '', guildReject: '',
}

function ok(data, message = 'success') { return { status: 200, body: { code: 200, message, data } } }
function fail(message, status = 400) { return { status, body: { code: status, message, data: null } } }
const matches = (method, path, expected, wanted) => method === wanted && path === expected

function beastRoute(sub, method, body, url) {
  const b = state.beast
  if (matches(method, sub, '/my/beast-garden', 'GET')) {
    if (b.reject) return fail(b.reject)
    return ok(b.garden)
  }
  if (matches(method, sub, '/my/beast-pets', 'GET')) return ok(b.pavilion)
  if (matches(method, sub, '/beast-pet-leaderboard', 'GET')) return ok(b.board)
  if (matches(method, sub, '/1001/unequip', 'POST')) {
    const p = b.garden.pets.find(x => x.equipment_id === body.item_id)
    if (p) p.location = 'warehouse'
    const carry = b.garden.carry_states[0]
    if (carry) { carry.carried = Math.max(0, carry.carried - 1); carry.warehoused += 1 }
    b.pavilion.pets = b.garden.pets
    return ok({ ok: true, location: 'warehouse', item_id: body.item_id }, '已寄养到灵兽园')
  }
  if (matches(method, sub, '/1001/equip', 'POST')) {
    const p = b.garden.pets.find(x => x.equipment_id === body.item_id)
    if (p) p.location = 'carry'
    const carry = b.garden.carry_states[0]
    if (carry) { carry.warehoused = Math.max(0, carry.warehoused - 1); carry.carried += 1 }
    b.pavilion.pets = b.garden.pets
    return ok({ ok: true, location: 'carry', item_id: body.item_id }, '已设为随行')
  }
  if (method === 'POST' && sub === '/my/beast-garden/visitors/qinglan/nurture') {
    if (b.reject) return fail(b.reject)
    const zone = b.garden.zones.find(z => z.key === 'qinglan')
    if (zone) { zone.my_care = true; zone.can_nurture = false; zone.care_count += 1; zone.attitude = { key: 'trust', label: '亲近', stage: 2, progress: 10, next_at: 5 } }
    b.garden.my_nurtured_zone_key = 'qinglan'
    return ok({ ...zone, can_nurture: false }, '你替它理顺了被夜露打湿的绒毛')
  }
  if (matches(method, sub, '/my/beast-garden/cradles', 'POST')) {
    if (b.reject) return fail(b.reject)
    if (!body.idempotency_key || body.idempotency_key.length > 80) return fail('请求标识不合法')
    const cradle = { ...CRADLE, request_id: body.idempotency_key }
    if (!b.garden.cradles.some(c => c.id === cradle.id)) b.garden.cradles = [cradle]
    const source = b.garden.pets.find(p => p.name === body.source_name)
    if (source) source.cradle_status = 'growing'
    b.catalyst = Math.max(0, b.catalyst - 1)
    b.pavilion.pets = b.garden.pets
    return ok({ cradle, pet_name: '小月' }, '灵胚已开始孕育')
  }
  if (method === 'POST' && sub.startsWith('/my/beast-garden/cradles/') && sub.endsWith('/wake')) {
    if (b.reject) return fail(b.reject)
    if (!body.idempotency_key || body.idempotency_key.length > 80) return fail('请求标识不合法')
    const cradleId = decodeURIComponent(sub.slice('/my/beast-garden/cradles/'.length, -'/wake'.length))
    b.generation = { ...GENERATION, cradle_id: cradleId, status: 'pending' }
    return ok({ ...b.generation }, '唤灵已提交，静候它第一次睁眼')
  }
  if (method === 'GET' && sub === '/my/beast-generations/sbg_abc') {
    return ok({ ...b.generation, status: 'completed', result: { scene: '它睁开了眼，第一缕灵光落在苑中。' } })
  }
  if (matches(method, sub, '/my/beast-pet-showcase', 'POST')) {
    if (b.reject) return fail(b.reject)
    if (!body.pet_name) { b.pavilion.showcase_names = []; return ok({ adventurer_id: body.adventurer_id, showcase: null }, '已取消展示') }
    b.pavilion.showcase_names = [body.pet_name]
    return ok({ adventurer_id: body.adventurer_id, showcase: { name: body.pet_name, species: '青丘狐', tier: 2, tier_label: '二阶', rarity: 'rare' } }, '已挂出展示')
  }
  if (method === 'POST' && sub.startsWith('/my/beasts/') && sub.endsWith('/release')) {
    if (b.reject) return fail(b.reject)
    const name = decodeURIComponent(sub.slice('/my/beasts/'.length, -'/release'.length))
    if (body.confirmation !== name) return fail('请完整输入灵兽名以确认送别')
    const removed = b.garden.pets.find(p => p.name === name)
    b.garden.pets = b.garden.pets.filter(p => p.name !== name)
    b.pavilion.pets = b.garden.pets
    b.pavilion.count = b.garden.pets.length
    if (removed?.life?.life_id) b.garden.legacy = [{ life_id: removed.life.life_id, name, species_key: removed.beast_key, memory_count: removed.life.memory_count }, ...b.garden.legacy]
    return ok({ life_id: removed?.life?.life_id ?? 'sb_pet1', name, status: 'ended' }, '它已归于山海')
  }
  return null
}

function sectRoute(sub, method, body) {
  const s = state.sect
  if (method === 'GET' && sub === '/sect/1001') return ok(s.state)
  if (method === 'GET' && sub === '/sect/1001/contributions') return ok(s.contributions)
  if (method === 'GET' && sub === '/sect/rankings') return ok(s.rankings)
  if (method === 'GET' && sub === '/sect/1001/buildings') return ok(s.buildings)
  if (method === 'GET' && sub === '/sect/bulletin') return ok({ faction: SECT_FACTION, categories: s.categories, posts: s.posts })
  if (method === 'GET' && sub.startsWith('/sect/bulletin/')) {
    const id = Number(sub.split('/').pop())
    return s.details[id] ? ok(s.details[id]) : fail('帖子不存在或已下架')
  }
  if (method === 'POST' && sub === '/sect/1001/join') {
    if (!s.state.joined) {
      const joined = sectState()
      s.state = joined
      s.contributions = { ...s.contributions, joined: true, membership: joined.membership, contribution: joined.contribution, rank: joined.rank }
      s.buildings = { ...s.buildings, joined: true }
      s.exchange = { ...s.exchange, joined: true }
      s.titles = { ...s.titles, joined: true, rank_key: 'registered' }
    }
    return ok({ ...s.state, joined_now: true }, '入宗仪式已毕')
  }
  if (method === 'POST' && sub === '/sect/1001/promote') {
    const base = s.state
    s.state = {
      ...base, rank: SECT_RANK_OUTER, privileges: SECT_RANK_OUTER.privileges, rank_capability: { ...SECT_RANK_OUTER.capability },
      next_rank: SECT_RANK_ELDER,
      next_eligibility: sectEligibility({ level_ok: false, realm_ok: false, contribution_ok: false, eligible: false, reasons: ['需达到筑基期', '需累计宗门贡献 5000'] }),
      rank_ladder: base.rank_ladder.map(row => row.key === 'registered' ? { ...row, current: false, reached: true } : row.key === 'outer' ? { ...row, current: true, reached: true, eligibility: null } : row),
    }
    return ok({ ...s.state, promoted_to: 'outer' }, '职位已晋升')
  }
  if (method === 'POST' && sub === '/sect/1001/buildings/library/help') {
    if (s.rejectHelp) return fail(s.rejectHelp)
    const b = s.buildings.buildings.find(x => x.key === 'library')
    b.progress = { ...b.progress, points: b.progress.points + 20, percent: Math.min(100, Math.round((b.progress.points + 20) / b.progress.required * 100)) }
    s.state = { ...s.state, stamina: { ...s.state.stamina, current: Math.max(0, s.state.stamina.current - 10) } }
    return ok({ building: b, upgraded_to: null, adventurer_stamina: s.state.stamina.current, contribution_awarded: 10 }, '帮工已记入共建进度')
  }
  if (method === 'POST' && sub === '/sect/1001/buildings/library/donate') {
    if (s.rejectHelp) return fail(s.rejectHelp)
    if (!(Number.isInteger(body.amount) && body.amount > 0)) return fail('上缴数量必须为正整数')
    const b = s.buildings.buildings.find(x => x.key === 'library')
    const value = b.material_values[body.material_name]
    if (!value) return fail('未知的共建材料')
    const nextPoints = b.progress.points + value * body.amount
    b.progress = { ...b.progress, points: nextPoints, percent: Math.min(100, Math.round(nextPoints / b.progress.required * 100)) }
    return ok({ building: b, upgraded_to: null, material_balance: 20 - body.amount, contribution_awarded: value * body.amount * 2 }, '材料已上缴')
  }
  if (method === 'POST' && sub === '/sect/bulletin/101/flowers') {
    const p = s.posts.find(x => x.id === 101)
    p.flowered = true; p.flower_count += 1
    return ok({ post_id: 101, flower_count: p.flower_count, flowered: true }, '已献花')
  }
  if (method === 'POST' && sub.startsWith('/sect/bulletin/') && sub.endsWith('/replies')) {
    if (s.rejectReply) return fail(s.rejectReply)
    const id = Number(sub.split('/')[3])
    const d = s.details[id]
    if (!d) return fail('帖子不存在或已下架')
    d.replies = [...d.replies, { id: 600 + d.replies.length, content: body.content, adventurer_id: body.adventurer_id, adventurer_name: '云中鹤', created_at: '2026-12-25T03:00:00' }]
    d.reply_count = d.replies.length
    const p = s.posts.find(x => x.id === id)
    if (p) p.reply_count = d.reply_count
    return ok(d, '回帖已发布')
  }
  if (method === 'GET' && sub === '/sect/1001/exchange') return ok(s.exchange)
  if (method === 'POST' && sub === '/sect/1001/exchange') {
    if (s.rejectExchange) return fail(s.rejectExchange)
    const entry = s.exchange.entries.find(e => e.key === body.entry_key)
    if (!entry) return fail('兑换条目不存在')
    if (!entry.entitlement.available) return fail(entry.entitlement.reasons[0] || '当前不可兑换')
    const nextEntitlement = { ...entry.entitlement, contribution_balance: entry.entitlement.contribution_balance - entry.cost, available: false, reasons: ['今日兑换次数已达上限'] }
    s.exchange = { ...s.exchange, entries: s.exchange.entries.map(e => e.key === entry.key ? { ...e, daily_purchased: (e.daily_purchased ?? 0) + 1, entitlement: nextEntitlement } : e) }
    s.state = { ...s.state, contribution: { ...s.state.contribution, balance: nextEntitlement.contribution_balance } }
    return ok({
      entry_key: entry.key, name: entry.name, base_cost: entry.base_cost, discount_pct: entry.discount_pct, cost: entry.cost, currency: entry.currency,
      granted: { items: [{ name: entry.name, quantity: entry.quantity }] },
      contribution_balance: nextEntitlement.contribution_balance, spirit_stone_balance: nextEntitlement.spirit_stone_balance,
    }, '兑换完成')
  }
  if (method === 'GET' && sub === '/sect/1001/titles') return ok(s.titles)
  if (method === 'GET' && sub === '/sect/1001/breakthrough-gifts') return ok(s.gifts)
  return null
}

function guildRoute(sub, method, body) {
  if (matches(method, sub, '/guild/state', 'GET')) {
    if (state.guildReject) return fail(state.guildReject)
    return ok(state.guild)
  }
  if (matches(method, sub, '/guild/join', 'POST')) {
    if (state.guildJoinReject) return fail(state.guildJoinReject)
    if (!body.adventurer_id) return fail('缺少 adventurer_id')
    const already = state.guildJoinAlready
    if (!already) state.guild = { ...state.guild, enrollment: { joined: true, faction_key: null, faction_name: null, awaiting_assignment: true, joined_at: '2026-12-25T03:20:00Z' } }
    const receipt = already
      ? { joined: true, already_joined: true, awaiting_assignment: false, faction_key: 'zhenyue', faction_name: '镇岳堂', season_key: 'guild-s0031', adventurer_id: body.adventurer_id, joined_at: '2026-12-22T08:10:00Z' }
      : { joined: true, already_joined: false, awaiting_assignment: true, faction_key: null, faction_name: null, season_key: 'guild-s0031', adventurer_id: body.adventurer_id, joined_at: '2026-12-25T03:20:00Z' }
    return ok(receipt, '已报名入堂，静候本周分边')
  }
  if (matches(method, sub, '/guild/award/claim', 'POST')) {
    if (state.guildClaimReject) return fail(state.guildClaimReject)
    if (!body.adventurer_id) return fail('缺少 adventurer_id')
    state.guild = { ...state.guild, awards: state.guild.awards ? { ...state.guild.awards, claimable: false, claimed: true, claimed_at: '2026-12-25T03:30:00Z' } : null }
    return ok({ claimed: true, already_claimed: false, claimed_at: '2026-12-25T03:30:00Z', week_key: '2026-W51', season_key: 'guild-s0031', task_key: 'first_place_weekly', spirit_stones: 50, materials: [{ name: '玄铁', quantity: 2 }, { name: '灵蚕丝', quantity: 1 }] }, '堂口周课已领')
  }
  if (sub.startsWith('/guild/admin/')) return fail('forbidden', 403)
  return null
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('x-xianxia-mock', 'contract')
  if (url.pathname === '/__probe/seed' && req.method === 'POST') {
    let raw = ''
    for await (const c of req) raw += c
    const patch = raw ? JSON.parse(raw) : {}
    for (const key of ['beast', 'guild', 'sect', 'guildJoinAlready', 'guildJoinReject', 'guildClaimReject', 'guildReject', 'spirit_stone']) {
      if (patch[key] !== undefined) state[key] = patch[key]
    }
    if (patch.beastCradleReady) { for (const c of state.beast.garden.cradles) c.status = 'ready' }
    res.end(JSON.stringify({ ok: true })); return
  }
  if (url.pathname === '/__probe/log' && req.method === 'GET') { res.end(JSON.stringify({ apiLog: state.apiLog })); return }
  if (req.headers.authorization !== 'Bearer p0-e2e-token') { res.statusCode = 401; res.end(JSON.stringify({ code: 401, data: null, message: '登录已失效，请重新登录' })); return }
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  state.apiLog.push({ method: req.method, path: url.pathname + url.search, body, at: Date.now() })
  const sub = url.pathname.replace('/api/xianxia', '')
  const custom = sectRoute(sub, req.method, body) ?? beastRoute(sub, req.method, body, url) ?? guildRoute(sub, req.method, body, url)
  if (custom) { res.statusCode = custom.status; res.end(JSON.stringify(custom.body)); return }

  if (sub === '/main-adventurer' && req.method === 'GET') { res.end(JSON.stringify(ok({ main_adventurer_id: 1001, candidates: [{ id: 1001, name: '云中鹤', level: 20, status: 'resting' }] }).body)); return }
  if ((sub === '/tavern/seats' || sub === '/tea-house/seats' || sub === '/hot-spring/seats') && req.method === 'GET') { res.end(JSON.stringify(ok({ server_time: new Date().toISOString(), seats: seatFixture.seats.map(s => ({ ...s, adventurer: null })) }).body)); return }
  if (sub === '/tavern/drinks' || sub === '/tavern/foods' || sub === '/matchmaking/my' || sub === '/matchmaking/invites/my' || sub === '/invites/my' || sub === '/matchmaking/public-parties') { res.end(JSON.stringify(ok({ items: [] }).body)); return }
  if (sub === '/creation-options') { res.end(JSON.stringify(ok({ max_per_player: 8, name_max_length: 12, genders: ['male', 'female'], personalities: ['calm', 'bold'], skills: [], items: [] }).body)); return }
  if (sub === '/reservation-status') { res.end(JSON.stringify({ code: 200, message: 'success', data: null })); return }
  if (sub.startsWith('/logs')) { res.end(JSON.stringify(ok({ items: [], has_next: false, pages: 0, total: 0 }).body)); return }
  if (sub === '/list') { res.statusCode = 404; res.end(JSON.stringify(fail('not found', 404).body)); return }
  if (sub === '/1001' && url.searchParams.get('fresh') === '1') {
    const equipment = state.beast.catalyst > 0 ? [{ id: 1, name: '灵兽内丹', quantity: state.beast.catalyst, type: 'material' }] : []
    res.end(JSON.stringify(ok({ id: 1001, owner_id: 8, name: '云中鹤', status: 'resting', level: 20, gold: state.gold, equipment, warehouse: [], skills: [] }).body)); return
  }
  if (sub === '/1001' && req.method === 'GET') { res.end(JSON.stringify(ok({ id: 1001, owner_id: 8, name: '云中鹤', status: 'resting', gold: state.gold }).body)); return }
  if (sub === '/1001/currencies' && req.method === 'GET') { res.end(JSON.stringify(ok({ gold: state.gold, spirit_stone: state.spirit_stone }).body)); return }
  const cur = fail('not found', 404); res.statusCode = cur.status; res.end(JSON.stringify(cur.body))
})

async function freePort() { return new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) }) }) }
async function seed(patch) { await fetch(`http://127.0.0.1:${server.address().port}/__probe/seed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }) }
async function getLog() { return (await (await fetch(`http://127.0.0.1:${server.address().port}/__probe/log`)).json()).apiLog }

await new Promise(r => server.listen(0, '127.0.0.1', r))
const mockPort = server.address().port
const vitePort = await freePort()
const viteOrigin = `http://127.0.0.1:${vitePort}`
const viteLog = []
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', '.tmp/p0-evidence/vite.p0-probe.config.mjs', '--host', '127.0.0.1', '--port', String(vitePort), '--strictPort'], {
  cwd: root, env: { ...process.env, XIANXIA_API: `http://127.0.0.1:${mockPort}`, XIANXIA_AUTH_API: `http://127.0.0.1:${mockPort}`, XIANXIA_TOKEN: '', VITE_SOCIAL_SIMULATOR: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
})
vite.stdout.on('data', chunk => viteLog.push(String(chunk)))
vite.stderr.on('data', chunk => viteLog.push(String(chunk)))
let viteReady = false
for (let i = 0; i < 160; i++) {
  try { const r = await fetch(`${viteOrigin}/`); if (r.ok) { viteReady = true; break } } catch {}
  await sleep(250)
}
if (!viteReady) { console.error('vite did not start', viteLog.join('')); vite.kill('SIGTERM'); server.close(); process.exit(1) }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, pipe: true, protocolTimeout: 180000, args: ['--no-sandbox', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--disable-background-networking', '--no-proxy-server'] })
const overall = { base: viteOrigin, scenarios: {} }

function makeCtx(page, name) {
  const ctx = { name, checks: [], pageErrors: [] }
  const check = (label, okValue, detail) => { ctx.checks.push({ label, ok: Boolean(okValue), detail }); if (!okValue) ctx.failed = true }
  page.on('pageerror', e => ctx.pageErrors.push(String(e.stack ?? e)))
  page.setDefaultTimeout(30000)
  const waitVisible = async (sel, timeout = 30000) => page.waitForFunction(s => { const el = document.querySelector(s); if (!el) return false; const r = el.getBoundingClientRect(); const st = getComputedStyle(el); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' }, { timeout }, sel)
  const click = async sel => {
    await waitVisible(sel)
    let last = ''
    for (let i = 0; i < 20; i++) { const snap = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return ''; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',') }, sel); if (snap && snap === last) break; last = snap; await sleep(80) }
    let clicked = false
    for (let i = 0; i < 25; i++) {
      const info = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return { missing: true }; e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const disabled = e.matches(':disabled'); if (!disabled) e.click(); return { disabled } }, sel)
      if (!info.missing && !info.disabled) { clicked = true; break }
      await sleep(120)
    }
    if (!clicked) throw new Error(`cannot click ${sel}`)
    await sleep(150)
  }
  const newAuthedPage = async viewport => {
    await page.evaluateOnNewDocument(() => {
      sessionStorage.setItem('xianxia.session', JSON.stringify({ token: 'p0-e2e-token', user: { id: 8, username: 'xixi_tavern', display_name: '验收修士' } }))
      localStorage.setItem('xianxia.first-night.v1', JSON.stringify({ seen: true, completed: false, choice: null }))
      localStorage.setItem('xianxia.locale', 'zh')
      window.__intervals = []
      const orig = window.setInterval.bind(window)
      window.setInterval = (fn, ms, ...rest) => { window.__intervals.push(ms); return orig(fn, ms === 15000 ? 300 : ms, ...rest) }
    })
    await page.setViewport(viewport)
    await page.goto(`${viteOrigin}/?lang=zh`, { waitUntil: 'domcontentloaded', timeout: 120000 })
    await waitVisible('[data-action="toggle-hall-menu"]', 120000)
    await sleep(600)
  }
  const openDeskAdventure = async () => {
    await click('[data-action="toggle-hall-menu"]')
    await waitVisible('.hall-menu [data-action="open-adventure-desk"]')
    await click('.hall-menu [data-action="open-adventure-desk"]')
    await waitVisible('[data-adventure-desk]')
    await sleep(350)
    await waitVisible('[data-action="desk-tab-adventure"]')
    await click('[data-action="desk-tab-adventure"]')
    await waitVisible('[data-section="backend-feature-entries"]')
  }
  const overflow = sel => page.evaluate(s => {
    const root = document.querySelector(s); const rr = root.getBoundingClientRect()
    const inner = [...root.querySelectorAll('button, select, input, h2, h3, .row-item, .stats-grid > div')].map(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, sw: el.scrollWidth, cw: el.clientWidth } })
    return { innerWidth, docScrollWidth: document.documentElement.scrollWidth, panel: { left: rr.left, right: rr.right }, offenders: inner.filter(r => r.left < -1 || r.right > innerWidth + 1 || r.sw > r.cw + 2) }
  }, sel)
  return { ctx, check, sleep, waitVisible, click, newAuthedPage, openDeskAdventure, overflow }
}

async function scenario(name, options, fn) {
  const page = await browser.newPage()
  const c = makeCtx(page, name)
  const loaded = []
  page.on('response', r => { if (r.url().includes(options.chunk)) loaded.push(r.url()) })
  try {
    await c.newAuthedPage({ width: 1440, height: 960, deviceScaleFactor: 1 })
    await c.openDeskAdventure()
    c.check(`${name}: panel lazy-loaded only after entry click`, !loaded.some(u => u.includes(options.chunk)), loaded)
    await c.click(options.entry)
    await page.waitForSelector(options.panel, { timeout: 30000 })
    c.check(`${name}: async panel chunk fetched`, loaded.some(u => u.includes(options.chunk)))
    await fn(page, c, loaded)
    const mobile = await browser.newPage()
    const mc = makeCtx(mobile, `${name}-mobile`)
    await mc.newAuthedPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mc.openDeskAdventure()
    await mc.click(options.entry)
    await mobile.waitForSelector(options.panel, { timeout: 30000 })
    await c.sleep(300)
    const ov = await mc.overflow(options.panel)
    mc.check('390px no horizontal overflow', ov.docScrollWidth <= 390 && ov.panel.left >= 0 && ov.panel.right <= 391 && ov.offenders.length === 0, ov)
    await mobile.screenshot({ path: `${outDir}/p2-${name}-390.png` })
    await mobile.close()
    if (mc.ctx.failed) c.ctx.failed = true
    c.ctx.mobileOverflow = ov
  } catch (error) {
    c.ctx.fatal = String(error.stack ?? error)
    c.check(`${name}: scenario completed without fatal exception`, false, c.ctx.fatal)
    await page.screenshot({ path: `${outDir}/p2-${name}-failure.png` }).catch(() => {})
  } finally {
    overall.scenarios[name] = c.ctx
    await page.close()
  }
}

try {
  if (shouldRun('beast')) await scenario('beast', { entry: '[data-action="open-beast-garden"]', panel: '[data-beast-garden-panel]', chunk: 'BeastGardenPanel' }, async (page, c) => {
    await page.waitForSelector('[data-beast-garden-state="ready"]')
    const txt = await page.$eval('[data-beast-garden-panel]', el => el.textContent)
    c.check('beast garden shows pet, level, catalyst and codex from server', txt.includes('小灰') && txt.includes('灵苑等级 4') && txt.includes('灵兽内丹 2') && txt.includes('青丘狐'), txt.slice(0, 180))
    await page.screenshot({ path: `${outDir}/p2-beast-desktop.png` })

    // Garden tab + nurture confirm + refetch
    await c.click('[data-action="beast-tab-garden"]')
    c.check('garden tab renders zones, visitor, event title and cradle empty state', (await page.$eval('[data-beast-garden-panel]', el => el.textContent)).includes('万灵夜渡') && (await page.$eval('[data-beast-garden-panel]', el => el.textContent)).includes('青丘狐'))
    const seq0 = (await getLog()).length
    await c.click('[data-action="beast-nurture"][data-zone-key="qinglan"]')
    await page.waitForSelector('[data-action="beast-confirm-dialog"][data-confirm-kind="nurture"]')
    await c.click('[data-action="beast-confirm"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent?.includes('你替它理顺了被夜露打湿的绒毛'))
    const seq1 = (await getLog()).slice(seq0).map(e => `${e.method} ${e.path}`)
    const nutAt = seq1.findIndex(x => x.startsWith('POST /api/xianxia/my/beast-garden/visitors/qinglan/nurture'))
    c.check('nurture writes then refetches garden + pavilion', nutAt >= 0 && seq1.slice(nutAt + 1).some(x => x.startsWith('GET /api/xianxia/my/beast-garden')), seq1)
    c.check('cared zone button becomes disabled', await page.$eval('[data-action="beast-nurture"][data-zone-key="qinglan"]', el => el.disabled))

    // Cradle start with stable idempotency key + catalyst sync
    await c.click('[data-action="beast-tab-pets"]')
    await c.click('[data-action="beast-start-cradle"][data-pet-id="61"]')
    await page.waitForSelector('[data-action="beast-confirm-dialog"][data-confirm-kind="cradle"]')
    await c.click('[data-action="beast-confirm"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent?.includes('灵胚已开始孕育'))
    const cradlePost = (await getLog()).filter(e => e.method === 'POST' && e.path === '/api/xianxia/my/beast-garden/cradles').at(-1)
    c.check('cradle start sends source_name and <=80 char idempotency key', cradlePost?.body?.source_name === '小灰' && typeof cradlePost?.body?.idempotency_key === 'string' && cradlePost.body.idempotency_key.length > 0 && cradlePost.body.idempotency_key.length <= 80, cradlePost)
    await page.waitForFunction(() => document.querySelector('[data-beast-garden-panel]')?.textContent?.includes('灵兽内丹 1'))
    c.check('cradle start syncs catalyst count via catalog reload', true)
    await c.click('[data-action="beast-tab-garden"]')
    await page.waitForSelector('[data-cradle-id="cradle_abc"][data-cradle-status="growing"]')

    // Wake receipt: ready cradle -> confirm -> pending receipt -> manual refresh -> completed
    await seed({ beastCradleReady: true })
    await c.click('[data-action="beast-refresh"]')
    await page.waitForSelector('[data-action="beast-wake"][data-cradle-id="cradle_abc"]')
    await c.click('[data-action="beast-wake"][data-cradle-id="cradle_abc"]')
    await page.waitForSelector('[data-action="beast-confirm-dialog"][data-confirm-kind="wake"]')
    await c.click('[data-action="beast-confirm"]')
    await page.waitForSelector('[data-action="beast-generation-refresh"]')
    c.check('wake receipt shows pending async generation, not instant hatch', (await page.$eval('.gen-box', el => el.textContent)).includes('等待中'))
    const wakePost = (await getLog()).filter(e => e.method === 'POST' && e.path === '/api/xianxia/my/beast-garden/cradles/cradle_abc/wake').at(-1)
    c.check('wake sends idempotency key', typeof wakePost?.body?.idempotency_key === 'string' && wakePost.body.idempotency_key.length <= 80, wakePost)
    await c.click('[data-action="beast-generation-refresh"]')
    await page.waitForFunction(() => document.querySelector('.gen-box')?.textContent?.includes('它睁开了眼'))
    c.check('manual wake receipt refresh reads generation and shows server scene', true)

    // Showcase + move + error pass-through
    await c.click('[data-action="beast-tab-pets"]')
    const seq2 = (await getLog()).length
    await c.click('[data-action="beast-showcase"][data-pet-id="61"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent?.includes('已挂出展示'))
    const showSeq = (await getLog()).slice(seq2).map(e => `${e.method} ${e.path}`)
    c.check('showcase writes then refetches pavilion', showSeq.includes('POST /api/xianxia/my/beast-pet-showcase') && showSeq.slice(showSeq.indexOf('POST /api/xianxia/my/beast-pet-showcase') + 1).some(x => x.startsWith('GET /api/xianxia/my/beast-pets')), showSeq)
    await c.click('[data-action="beast-move"][data-pet-id="61"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent?.includes('已寄养到灵兽园'))
    c.check('move pet uses equip/unequip and updates location', await page.$eval('[data-pet-id="61"]', el => el.getAttribute('data-pet-location')) === 'warehouse')

    await seed({ beast: { ...state.beast, reject: '它还需要更多真实共历，才能把一缕余韵带入新生命' } })
    await page.evaluate(() => { const el = document.querySelector('[data-action="beast-release"][data-pet-id="61"]'); if (el) el.click() })
    await page.waitForSelector('[data-action="beast-confirm-dialog"][data-confirm-kind="release"]')
    c.check('release confirm stays disabled until exact name typed', await page.$eval('[data-action="beast-confirm"]', el => el.disabled))
    await page.type('[data-action="beast-release-input"]', '小灰')
    c.check('release confirm enables after exact name', !(await page.$eval('[data-action="beast-confirm"]', el => el.disabled)))
    await c.click('[data-action="beast-cancel-confirm"]')
    await seed({ beast: { ...state.beast, reject: '' } })
    await c.click('[data-action="beast-release"][data-pet-id="61"]')
    await page.type('[data-action="beast-release-input"]', '小灰')
    await c.click('[data-action="beast-confirm"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent?.includes('它已归于山海'))
    c.check('release removes pet and refetches empty pets list', (await page.$eval('[data-section="beast-pets"]', el => el.textContent)).includes('尚无灵宠'))

    // Error pass-through on nurture
    await seed({ beast: { ...freshBeast(), reject: '你今日已在「云岫林」照看过，明日再来' } })
    await c.click('[data-action="beast-tab-garden"]')
    await c.click('[data-action="beast-refresh"]')
    await page.waitForFunction(() => document.querySelector('[data-beast-garden-panel] [role="alert"]')?.textContent?.includes('明日再来'))
    c.check('beast error passes server Chinese message verbatim', true)

    // Leaderboard on demand (not polled) + empty state
    await seed({ beast: freshBeast() })
    await c.click('[data-action="beast-refresh"]')
    const beforeBoard = (await getLog()).filter(e => e.path.startsWith('/api/xianxia/beast-pet-leaderboard')).length
    await c.click('[data-action="beast-tab-ranking"]')
    await page.waitForFunction(() => document.querySelector('[data-section="beast-leaderboard"]')?.textContent?.includes('全服灵宠总数: 37'))
    const afterBoard = (await getLog()).filter(e => e.path.startsWith('/api/xianxia/beast-pet-leaderboard')).length
    c.check('leaderboard fetched on demand once, shows server count', afterBoard === beforeBoard + 1, { beforeBoard, afterBoard })
  })

  if (shouldRun('guild')) await scenario('guild', { entry: '[data-action="open-guild-war"]', panel: '[data-guild-panel]', chunk: 'GuildWarPanel' }, async (page, c) => {
    await seed({ guild: guildState(), guildJoinAlready: false, guildJoinReject: '', guildClaimReject: '', guildReject: '' })
    await page.waitForSelector('[data-guild-panel][data-enabled="true"]')
    const log0 = await getLog()
    const stateCalls = log0.filter(e => e.method === 'GET' && e.path.startsWith('/api/xianxia/guild/state')).length
    c.check('guild state read once on open, never polled or leaderboard/admin', stateCalls === 1 && !log0.some(e => e.path.includes('/guild/leaderboard') || e.path.includes('/guild/admin')), { stateCalls })
    const panelTxt = await page.$eval('[data-guild-panel]', el => el.textContent)
    c.check('guild shows dynamic faction names and season', panelTxt.includes('第32届堂口会盟') && panelTxt.includes('镇岳堂') && panelTxt.includes('听涛堂'))
    c.check('guild copy never claims expeditions add to hall total', panelTxt.includes('不会计入堂口总分') && !panelTxt.includes('算进本堂总分') && !panelTxt.includes('多打秘境'))
    c.check('guild balance weights/cap come from state', (await page.$eval('[data-field="person-weight"]', el => el.textContent)) === '55' && (await page.$eval('[data-field="power-cap"]', el => el.textContent)) === '6,000')
    await page.screenshot({ path: `${outDir}/p2-guild-desktop.png` })

    // Claim flow: confirm -> POST -> state + wallet refresh
    const seq0 = (await getLog()).length
    await c.click('[data-action="guild-claim"]')
    await page.waitForSelector('[data-action="guild-confirm-dialog"]')
    await c.click('[data-action="guild-confirm-claim"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '堂口周课已领')
    const seq1 = (await getLog()).slice(seq0).map(e => `${e.method} ${e.path}`)
    const claimAt = seq1.findIndex(x => x.startsWith('POST /api/xianxia/guild/award/claim'))
    c.check('claim POSTs adventurer_id then refetches state and wallet',
      claimAt >= 0 && seq1.slice(claimAt + 1).some(x => x.startsWith('GET /api/xianxia/guild/state'))
      && seq1.slice(claimAt + 1).some(x => x.startsWith('GET /api/xianxia/1001?fresh=1')), seq1)
    c.check('claim reward note and claimed button state update from server', (await page.$eval('[data-claim-note="rewards"]', el => el.textContent)).includes('50 灵石') && (await page.$eval('[data-claim-note="rewards"]', el => el.textContent)).includes('玄铁') && (await page.$eval('[data-action="guild-claim"]', el => el.disabled)))

    // Claim error pass-through
    const errState = guildState(); errState.awards = { ...errState.awards, claimable: true, claimed: false, claimed_at: null }
    await seed({ guild: errState, guildClaimReject: '上一周至少需要完成 1 次探险，才能领取堂口周课' })
    await c.click('[data-action="guild-refresh"]')
    await c.click('[data-action="guild-claim"]')
    await c.click('[data-action="guild-confirm-claim"]')
    await page.waitForFunction(() => document.querySelector('[data-guild-error]')?.textContent?.includes('至少需要完成 1 次探险'))
    c.check('claim failure shows server Chinese message verbatim', true)
    await seed({ guildClaimReject: '' })

    // Join flow: awaiting assignment null faction
    const unjoined = guildState({ enrollment: { joined: false, faction_key: null, faction_name: null, awaiting_assignment: false, joined_at: null } })
    await seed({ guild: unjoined })
    await c.click('[data-action="guild-refresh"]')
    await c.click('[data-action="guild-join"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '已报名入堂，静候本周分边')
    await page.waitForSelector('[data-join-note="awaiting"]')
    c.check('join shows awaiting-assignment state with null faction', (await page.$eval('[data-section="guild-enrollment"]', el => el.textContent)).includes('待分边'))
    const joinPost = (await getLog()).filter(e => e.method === 'POST' && e.path === '/api/xianxia/guild/join').at(-1)
    c.check('join posts { adventurer_id } only', joinPost?.body?.adventurer_id === 1001 && Object.keys(joinPost.body).length === 1, joinPost?.body)

    // already_joined success copy must not look like a new enrolment
    await seed({ guild: unjoined, guildJoinAlready: true })
    await c.click('[data-action="guild-refresh"]')
    await c.click('[data-action="guild-join"]')
    await page.waitForSelector('[data-join-note="already"]')
    c.check('already_joined receipt shows already note', (await page.$eval('[data-join-note="already"]', el => el.textContent)).includes('已经报名'))

    // Disabled state
    await seed({ guild: disabledGuild() })
    await c.click('[data-action="guild-refresh"]')
    await page.waitForSelector('[data-guild-state="disabled"]')
    c.check('disabled guild state shows not-open and no join/claim actions', !(await page.$('[data-action="guild-join"]')) && !(await page.$('[data-action="guild-claim"]')))
    await page.screenshot({ path: `${outDir}/p2-guild-disabled.png` })
  })

  if (shouldRun('sect')) await scenario('sect', { entry: '[data-action="open-sect"]', panel: '[data-sect-panel]', chunk: 'SectPanel' }, async (page, c) => {
    await page.waitForSelector('[data-sect-panel][data-joined="true"]')
    const txt = await page.$eval('[data-sect-panel]', el => el.textContent)
    c.check('sect overview shows server faction, rank, contribution and wallet', txt.includes('青山宗') && txt.includes('记名弟子') && txt.includes('宗门贡献') && txt.includes('320') && txt.includes('铜钱 900') && txt.includes('灵石 88'), txt.slice(0, 220))
    const stateCalls = async () => (await getLog()).filter(e => e.method === 'GET' && e.path === '/api/xianxia/sect/1001').length
    const calls0 = await stateCalls()
    await c.sleep(1200)
    const calls1 = await stateCalls()
    c.check('sect state (daily stipend side effect) is not polled', calls1 === calls0, { calls0, calls1 })
    await page.screenshot({ path: `${outDir}/p2-sect-desktop.png` })

    // Promote
    await c.click('[data-action="sect-promote"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '职位已晋升')
    const promo = (await getLog()).find(e => e.method === 'POST' && e.path === '/api/xianxia/sect/1001/promote')
    c.check('promote posts server-derived target rank', promo?.body?.target_rank_key === 'outer', promo?.body)
    await page.waitForFunction(() => document.querySelector('[data-section="sect-rank"]')?.textContent?.includes('外门弟子'))
    c.check('promoted rank shown from refreshed state', true)

    // Co-build help + donate validation and request
    await c.click('[data-action="sect-tab-cobuild"]')
    await page.waitForSelector('[data-building-key="library"]')
    c.check('donate disabled until positive amount entered', await page.$eval('[data-action="sect-donate-library"]', el => el.disabled))
    await c.click('[data-action="sect-help-library"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '帮工已记入共建进度')
    const helpPost = (await getLog()).filter(e => e.method === 'POST' && e.path === '/api/xianxia/sect/1001/buildings/library/help').at(-1)
    c.check('help posts without body and shows refreshed stamina', helpPost && Object.keys(helpPost.body).length === 0 && (await page.$eval('[data-section="sect-labor"]', el => el.textContent)).includes('70/100'))
    await page.type('[data-building-key="library"] input[type="number"]', '5')
    c.check('donate enables once amount is valid', !(await page.$eval('[data-action="sect-donate-library"]', el => el.disabled)))
    await c.click('[data-action="sect-donate-library"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '材料已上缴')
    const donatePost = (await getLog()).filter(e => e.method === 'POST' && e.path === '/api/xianxia/sect/1001/buildings/library/donate').at(-1)
    c.check('donate sends material_name and integer amount', donatePost?.body?.material_name === 'wood' && donatePost?.body?.amount === 5, donatePost?.body)
    c.check('donate disabled again after amount cleared', await page.$eval('[data-action="sect-donate-library"]', el => el.disabled))

    // Rankings
    await c.click('[data-action="sect-tab-rankings"]')
    await page.waitForSelector('[data-section="sect-rankings-weekly"]')
    const rankTxt = await page.$eval('[data-section="sect-rankings"]', el => el.textContent)
    c.check('rankings show weekly/total/last-week rows and rewards from server', rankTxt.includes('铁山') && rankTxt.includes('云中鹤') && rankTxt.includes('2026-W51') && rankTxt.includes('100'))

    // Bulletin: flower, detail, reply, error pass-through
    await c.click('[data-action="sect-tab-bulletin"]')
    await page.waitForSelector('[data-post-id="101"]')
    await c.click('[data-action="sect-bulletin-more"]')
    await page.waitForSelector('[data-post-id="104"]')
    await c.click('[data-action="sect-post-flower-101"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '已献花')
    c.check('flower disables after server marks flowered', await page.$eval('[data-action="sect-post-flower-101"]', el => el.disabled))
    await c.click('[data-action="sect-post-reply-101"]')
    await page.waitForSelector('[data-post-detail="101"] textarea')
    await page.waitForFunction(() => document.querySelector('[data-post-detail="101"]')?.textContent?.includes('谨遵执事吩咐'))
    await page.type('[data-post-detail="101"] textarea', '弟子谨记。')
    await c.click('[data-action="sect-reply-submit"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '回帖已发布')
    const replyPost = (await getLog()).filter(e => e.method === 'POST' && e.path === '/api/xianxia/sect/bulletin/101/replies').at(-1)
    c.check('reply sends trimmed content and adventurer_id, then refreshes post', replyPost?.body?.content === '弟子谨记。' && replyPost?.body?.adventurer_id === 1001 && (await page.$eval('[data-post-detail="101"]', el => el.textContent)).includes('弟子谨记。'), replyPost?.body)

    const errSect = freshSect(); errSect.rejectReply = '回帖太频繁，请 27 秒后再试'
    await seed({ sect: errSect })
    await c.click('[data-action="sect-refresh"]')
    await c.sleep(500)
    await c.click('[data-action="sect-post-reply-102"]')
    await page.waitForSelector('[data-post-detail="102"] textarea')
    await page.type('[data-post-detail="102"] textarea', '再试一次')
    await c.click('[data-action="sect-reply-submit"]')
    await page.waitForFunction(() => document.querySelector('[data-sect-action-error]')?.textContent?.includes('回帖太频繁'))
    c.check('reply failure shows server cooldown message verbatim', true)

    // Exchange: availability from entitlement, confirm, POST, state+exchange+wallet refetch
    await seed({ sect: freshSect() })
    await c.click('[data-action="sect-refresh"]')
    await c.sleep(500)
    await c.click('[data-action="sect-tab-exchange"]')
    await page.waitForSelector('[data-exchange-key="pill_qi"]')
    c.check('unavailable exchange entry disabled with server reasons', await page.$eval('[data-action="sect-exchange-art_sword"]', el => el.disabled) && (await page.$eval('[data-exchange-key="art_sword"]', el => el.textContent)).includes('藏经阁等级不足'))
    const seq0 = (await getLog()).length
    await c.click('[data-action="sect-exchange-pill_qi"]')
    await page.waitForSelector('[data-action="sect-confirm-dialog"]')
    await c.click('[data-action="sect-confirm-exchange"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '兑换完成')
    const seq1 = (await getLog()).slice(seq0).map(e => `${e.method} ${e.path}`)
    const exAt = seq1.findIndex(x => x === 'POST /api/xianxia/sect/1001/exchange')
    c.check('exchange POSTs entry_key then refetches state, exchange and wallet', exAt >= 0
      && seq1.slice(exAt + 1).some(x => x === 'GET /api/xianxia/sect/1001')
      && seq1.slice(exAt + 1).some(x => x.startsWith('GET /api/xianxia/sect/1001/exchange'))
      && seq1.slice(exAt + 1).some(x => x.startsWith('GET /api/xianxia/1001?fresh=1')), seq1)
    const exBody = (await getLog()).filter(e => e.method === 'POST' && e.path === '/api/xianxia/sect/1001/exchange').at(-1)
    c.check('exchange body only carries entry_key', exBody?.body?.entry_key === 'pill_qi' && Object.keys(exBody.body).length === 1, exBody?.body)
    c.check('exchange receipt shows server balances', (await page.$eval('[data-action="sect-exchange-receipt"]', el => el.textContent)).includes('聚气丹') && (await page.$eval('[data-action="sect-exchange-receipt"]', el => el.textContent)).includes('282'))

    // Honors
    await c.click('[data-action="sect-tab-honors"]')
    await page.waitForSelector('[data-section="sect-gifts"]')
    const honorTxt = await page.$eval('[data-section="sect-honors"]', el => el.textContent)
    c.check('honors show breakthrough gift narrative/reward and titles from server', honorTxt.includes('灵台澄明') && honorTxt.includes('灵石 +60') && honorTxt.includes('青山记名') && honorTxt.includes('青山外门'))

    // Unjoined state -> join flow
    const un = freshSect(); un.state = unjoinedSectState()
    await seed({ sect: un })
    await c.click('[data-action="sect-refresh"]')
    await page.waitForSelector('[data-sect-panel][data-joined="false"]')
    await c.click('[data-action="sect-tab-overview"]')
    await c.click('[data-action="sect-join"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '入宗仪式已毕')
    const joinPost = (await getLog()).filter(e => e.method === 'POST' && e.path === '/api/xianxia/sect/1001/join').at(-1)
    c.check('join POSTs without body and refreshes into joined state', joinPost && Object.keys(joinPost.body).length === 0 && (await page.$eval('[data-sect-panel]', el => el.getAttribute('data-joined'))) === 'true')

    // Write error pass-through (help with insufficient stamina)
    const errHelp = freshSect(); errHelp.rejectHelp = '精力不足：宗门帮工需要 10 点精力，当前 5 点。'
    await seed({ sect: errHelp })
    await c.click('[data-action="sect-refresh"]')
    await c.sleep(500)
    await c.click('[data-action="sect-tab-cobuild"]')
    await c.click('[data-action="sect-help-library"]')
    await page.waitForFunction(() => document.querySelector('[data-sect-action-error]')?.textContent === '精力不足：宗门帮工需要 10 点精力，当前 5 点。')
    c.check('write failure shows server Chinese message verbatim', true)
  })
} finally {
  writeFileSync(`${outDir}/p2-ui-report${only === 'all' ? '' : '-' + only}.json`, JSON.stringify({ ...overall, viteLog: viteLog.join('').slice(-4000) }, null, 2), 'utf-8')
  await browser.close().catch(() => {})
  vite.kill('SIGTERM')
  server.close()
}

const failed = Object.values(overall.scenarios).filter(s => s.failed || s.fatal)
if (failed.length) {
  console.error('P2 UI probe failed:', JSON.stringify(failed.map(s => ({ name: s.name, fatal: s.fatal, failedChecks: s.checks.filter(c => !c.ok), pageErrors: s.pageErrors.slice(0, 3) })), null, 2))
  process.exit(1)
}
console.log('P2 UI probe passed:', JSON.stringify(Object.fromEntries(Object.entries(overall.scenarios).map(([k, s]) => [k, { checks: s.checks.length, pageErrors: s.pageErrors.length }]))))

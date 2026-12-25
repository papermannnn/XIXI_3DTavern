import http from 'node:http'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import puppeteer from 'puppeteer-core'

const root = process.cwd()
const outDir = resolve(root, 'shots/p0-backend-features')
mkdirSync(outDir, { recursive: true })

const only = (process.argv.find(arg => arg.startsWith('--only=')) || '--only=all').slice(7)
const shouldRun = name => only === 'all' || only === name

const seatFixture = JSON.parse(readFileSync(resolve(root, 'src/data/tavern-seats.mock.json'), 'utf8'))
const hero = { id: 1001, name: '云中鹤', level: 20, status: 'resting' }

function baseCard(overrides = {}) {
  return {
    id: 522, tier: 'advanced', task_type: 'subjugation', title: '讨伐巡水散修',
    background: '暗渠入口传来新消息，水脉异动未平。', requirement_text: '前往暗渠入口，讨伐巡水散修并带回结果。',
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
  }
}

function tunnelBrief(overrides = {}) {
  return {
    enabled: true, is_pilot: true, map_context_key: 'water_vein_tunnel', dungeon_name: '水脉暗渠',
    generation: {
      id: 12, generation_no: 2, status: 'active', stage_index: 1, expand_count: 0,
      global_summary: '暗渠水脉持续外泄，入口符灯半数熄灭。', alert_level: 'alert',
      global_effects: [{ desc: '水脉涨潮，低处洞道湿滑' }], used_fallback: false,
      world_impacts: [{ summary: '北岭塌方后，暗渠支洞水势上涨。', severity: 'elevated' }], map_risk: null,
    },
    locked_zone_count: 2,
    map_risk: { status: 'high_risk', summary: '暗流涌动，非战斗人员回避。' },
    zones: [
      { zone_key: 'entrance_channel', name: '暗渠入口', status: 'open', visibility: 'scouted', summary: '符灯残损，可通行。', observed_at: '2026-12-24T03:00:00Z', end_reason: null },
      { zone_key: 'ferry_dock', name: '废弃渡口', status: 'ended', visibility: 'scouted', summary: '渡口水位回落。', observed_at: null, end_reason: 'max_explores_reached' },
    ],
    known_bosses: [
      { boss_key: 'patrolling_cultivator', name: '巡水散修', status: 'active', vitality: 'steady', known_traits: ['御水术', '水纹符咒'], ready_for_subjugation: true, is_bounty_locked: false },
      { boss_key: 'moss_turtle', name: '苔甲玄龟', status: 'defeated', vitality: 'defeated', known_traits: ['龟息'], ready_for_subjugation: false, is_bounty_locked: false },
    ],
    commissions: [],
    ...overrides,
  }
}

function freshLivingState() {
  return {
    board: {
      open: {
        junior: [],
        intermediate: [],
        advanced: [
          baseCard({ id: 522 }),
          baseCard({
            id: 523, title: '追猎苔甲玄龟残部', boss_name: '苔甲玄龟',
            living_context: { map_context_key: 'water_vein_tunnel', scope: 'subjugation', target_boss_key: 'moss_turtle', target_zone_key: 'entrance_channel', party_shared_reward: true },
          }),
          baseCard({
            id: 524, title: '寻访暗渠隐灵', boss_name: '隐灵',
            living_context: { map_context_key: 'water_vein_tunnel', scope: 'subjugation', target_boss_key: 'hidden_spirit', target_zone_key: 'entrance_channel', party_shared_reward: true },
          }),
          baseCard({
            id: 525, title: '渡口余波探查', boss_name: undefined, target_dungeons: ['废弃渡口'],
            living_context: { map_context_key: 'water_vein_tunnel', scope: 'exploration', target_boss_key: null, target_zone_key: 'ferry_dock', party_shared_reward: true },
          }),
          baseCard({
            id: 542, title: '封魔洞外围警戒', boss_name: undefined, target_dungeons: ['封魔洞'],
            living_context: { map_context_key: 'sealed_cavern', scope: 'exploration', target_boss_key: null, target_zone_key: 'sealed_gate' },
          }),
        ],
      },
      mine: baseCard({
        id: 600, title: '清理暗渠巡水妖修', status: 'accepted', accepted_by_adventurer_id: 1001, can_accept: undefined,
        living_context: { map_context_key: 'water_vein_tunnel', scope: 'subjugation', target_boss_key: 'patrolling_cultivator', target_zone_key: 'entrance_channel', party_shared_reward: true },
      }),
      contribution: 240, contribution_total: 300,
    },
    briefs: {
      water_vein_tunnel: tunnelBrief(),
      sealed_cavern: {
        enabled: false, is_pilot: false, map_context_key: 'sealed_cavern', dungeon_name: '封魔洞',
        generation: null, locked_zone_count: 0, zones: [], known_bosses: [], commissions: [],
      },
      error_cavern: tunnelBrief({ map_context_key: 'error_cavern', dungeon_name: '裂隙洞' }),
    },
    briefErrors: { error_cavern: { status: 400, message: '秘境传讯受阻，请稍后重试' } },
    acceptRejectMessage: null,
    cancelBehavior: 'normal',
    dungeons: [{ name: '水脉暗渠', rank: 2, level_desc: '筑基' }, { name: '封魔洞', rank: 3, level_desc: '金丹' }],
  }
}

function freshForgeState() {
  return {
    facilities: [
      { id: 31, status: 'built', disabled: false, template: { code: 'pill_furnace', name: '炼丹炉', handler_key: 'pill_furnace', settlement_config: { gold_cost: 100, usage_stamina_cost: 10, usage_duration_minutes: 1, daily_limit: 3 } } },
      { id: 32, status: 'built', disabled: false, template: { code: 'alchemy_workshop', name: '炼金工房', handler_key: 'alchemy_workshop', settlement_config: { gold_cost: 120, usage_stamina_cost: 12, usage_duration_minutes: 1 } } },
      { id: null, status: 'locked', disabled: false, lv2_locked_preview: true, template: { code: 'blacksmith', name: '铁匠铺', handler_key: 'blacksmith' } },
    ],
    details: {
      31: {
        id: 31, status: 'built', disabled: false, custom_name: '炼丹炉', today_usage_count: 0, cooldown_available_at: null,
        template: { code: 'pill_furnace', name: '炼丹炉', handler_key: 'pill_furnace', settlement_config: { gold_cost: 100, usage_stamina_cost: 10, usage_duration_minutes: 1, daily_limit: 3 } },
        helpers: [], my_adventurer: { id: 1001, name: '云中鹤', status: 'resting', gold: 900, stamina: 80 },
      },
      32: {
        id: 32, status: 'built', disabled: false, custom_name: '炼金工房', today_usage_count: 0, cooldown_available_at: null,
        template: { code: 'alchemy_workshop', name: '炼金工房', handler_key: 'alchemy_workshop', settlement_config: { gold_cost: 120, usage_stamina_cost: 12, usage_duration_minutes: 1 } },
        helpers: [], my_adventurer: { id: 1001, name: '云中鹤', status: 'resting', gold: 900, stamina: 80 },
      },
    },
    materials: { ling_herb: 6, moon_dew: 4 },
    meta: {
      ling_herb: { name: '灵草', family: 'herb', family_label: '草木', properties: ['restorative'], property_labels: ['滋养'], craft_handlers: ['pill_furnace', 'alchemy_workshop'] },
      moon_dew: { name: '月露', family: 'herb', family_label: '草木', properties: ['restorative'], property_labels: ['滋养'], craft_handlers: ['pill_furnace', 'alchemy_workshop'] },
    },
    forms: {
      pill_furnace: [{ code: 'pill', label: '丹药', families: ['herb'], family_labels: ['草木'], properties: ['restorative'], property_labels: ['滋养'], desc: '凝丹。' }],
      alchemy_workshop: [{ code: 'elixir', label: '灵药', families: ['herb'], family_labels: ['草木'], properties: ['restorative'], property_labels: ['滋养'], desc: '提炼灵液。' }],
    },
    heroStatus: 'resting',
    gold: 900,
    activity: [],
    rejectStart: null,
    rejectDecision: null,
    completeUsageMode: 'normal',
  }
}

function forgeProposal(overrides = {}) {
  return {
    adventurer_id: 1001, usage_session_id: 'e2e-sess-1', proposal_hash: 'f'.repeat(64),
    expires_at: '2026-12-24T10:20:00Z', feasible: true,
    direction: { code: 'preview', label: '丹药预告', summary: '以灵草与月露凝丹。', expected_rarity: ['common', 'rare'], possible_tradeoff: '失败时按本次失败损失结算。' },
    compatibility: 'excellent', risk_factors: [], success_chance_bps: 10000,
    loss_policy: { subject_max_condition_delta: 1, subject_condition_stage: 0, consumed_slots: [2], consume_auxiliary_materials: true, service_fee_refund_bps: 5000 },
    preserve_items: true, failure_reason: null, failure_narrative: null,
    ...overrides,
  }
}

function forgeRoute(sub, method, body, url) {
  const fs = state.forge
  if (method === 'GET' && sub === '/buildings') return ok({ buildings: fs.facilities })
  let m = sub.match(/^\/buildings\/(\d+)$/)
  if (method === 'GET' && m) return fs.details[Number(m[1])] ? ok(fs.details[Number(m[1])]) : fail('建筑不存在')
  m = sub.match(/^\/buildings\/(\d+)\/use-start$/)
  if (method === 'POST' && m) {
    const id = Number(m[1])
    if (fs.rejectStart) return fail(fs.rejectStart)
    if (body.craft_mode !== 'create' || body.material_refs.reduce((s, r) => s + (r.quantity || 0), 0) !== 2) return fail('以材造物需要总计 2 份投入')
    fs.heroStatus = 'building'
    const d = fs.details[id]
    d.helpers = [{ adventurer_id: 1001, adventurer_name: '云中鹤', owner_id: 8 }]
    d.my_adventurer = { id: 1001, name: '云中鹤', status: 'building', gold: fs.gold - 100, stamina: 70 }
    fs.gold -= 100
    return ok({ adventurer: { id: 1001, status: 'building', gold: fs.gold, stamina: 70 }, building: { id, status: 'built' }, usage_duration_minutes: 1, stamina_cost: 10 })
  }
  m = sub.match(/^\/buildings\/(\d+)\/forge-decision$/)
  if (method === 'POST' && m) {
    const id = Number(m[1])
    const d = fs.details[id]
    if (fs.rejectDecision) return fail(fs.rejectDecision)
    if (!d?.pending_forge_proposal) return fail('当前没有待确认的施工预告')
    if (body.proposal_hash !== d.pending_forge_proposal.proposal_hash) return fail('施工预告校验失败，请刷新后重试')
    delete d.pending_forge_proposal
    if (body.decision === 'abandon') {
      d.helpers = []
      d.my_adventurer.status = 'resting'
      fs.heroStatus = 'resting'
      d.today_usage_count = 1
      d.cooldown_available_at = '2026-12-24T12:00:00Z'
      fs.activity = [{ kind: 'building', id: 9101, building_instance_id: id, adventurer_id: 1001, usage_status: 'abandoned', result: { narrative: '本次施工预告已放弃；使用次数与冷却保留，投入物品保留，服务费不退。', abandoned: true } }]
      return ok({ status: 'abandoned', type: 'pill_furnace', success: false, abandoned: true, usage_session_id: body.usage_session_id, proposal_hash: body.proposal_hash, cooldown_cleared: false, narrative: '本次施工预告已放弃；使用次数与冷却保留，投入物品保留，服务费不退。' })
    }
    fs.activity = [{ kind: 'building', id: 9102, building_instance_id: id, adventurer_id: 1001, usage_status: 'awaiting_choice', result: { accepted: true } }]
    return ok({ status: 'executing', usage_session_id: body.usage_session_id, proposal_hash: body.proposal_hash })
  }
  m = sub.match(/^\/buildings\/(\d+)\/use-complete$/)
  if (method === 'POST' && m) {
    if (fs.completeUsageMode === 'error') return fail('该建筑会由酒馆自动收尾，无需手动重试')
    return ok({ message: '锻造进行中，铁匠正在熔炉前忙碌…' })
  }
  m = sub.match(/^\/(\d+)\/crafting\/preview$/)
  if (method === 'POST' && m) {
    if (body.material_refs.reduce((s, r) => s + (r.quantity || 0), 0) !== 2) return fail('以材造物需要总计 2 份投入')
    return ok({ mode: 'create', form: { label: '丹药' }, form_code: body.output_form, descriptors: body.material_refs })
  }
  if (method === 'GET' && /^\/\d+$/.test(sub)) {
    return ok({ id: 1001, owner_id: 8, name: '云中鹤', status: fs.heroStatus, gold: fs.gold, stamina: 70, warehouse: [], equipment: [], skills: [] })
  }
  m = sub.match(/^\/(\d+)\/materials$/)
  if (method === 'GET' && m) return ok({ materials: fs.materials, meta: fs.meta })
  if (method === 'GET' && sub === '/crafting/forms') {
    const hk = url.searchParams.get('handler_key')
    return ok({ handler_key: hk, forms: fs.forms[hk] || [] })
  }
  if (method === 'GET' && sub === '/my/activity') return ok({ entries: fs.activity, has_more: false, next_before: null })
  if (method === 'GET' && sub === '/1001/currencies') return ok({ gold: fs.gold, spirit_stone: 12 })
  return null
}


function ecoCopy() {
  return {
    title: '宗门世代档案', subtitle: '此处只记已经落定的事：世代、山河、首领行迹与归来者。',
    rotation_label: '下次轮换', disabled_hint: '宗门档案暂未开启，改日再来翻看。',
    unavailable_hint: '传讯灵简一时失灵，档案暂不可读，稍后再来。',
  }
}
function freshEcosystemState() {
  return {
    status: 200,
    message: '灵简传讯受阻，世代档案暂不可读',
    page: {
      enabled: true, degraded: false,
      rotation: { period: 'day', next_rotation_at: '2026-12-24T00:00:00Z' },
      copy: ecoCopy(),
      empty: { generation: '', regions: '', bosses: '', traces: '', featured: '' },
      generation: {
        label: '黑风岭·镇山印', theme: '阴脉裂缝一夜裂开三尺，山门外风声渐紧。', stage: '裂缝初开',
        stage_progress: { completed: 1, total: 2, percent: 50 }, started_at: '2026-12-20T02:00:00Z',
        status_summary: '议事厅已开放，阶段要务可查可接。本阶段 1/2 项已有结果。',
        impacts: [{ key: 'impact:abc', label: '异变', description: '北岭阴脉外溢，山路结霜。', tone: 'warning', tone_label: '警示' }],
      },
      regions: [{ key: 'blackwind_ridge', name: '黑风岭地界', identity_line: '散修线起点之一。', activity_count: 7, featured: true, risk_tone: 'stirred', risk_label: '风声渐紧' }],
      bosses: [{ key: 'boss:abc', name: '棺山老魈', state_label: '行踪不定 · 带伤', last_interaction: '2026-12-23T04:00:00Z', visible_note: '现身于乱葬盆地·哭棺坡；已知特性：畏火、夜行' }],
      traces: [{ adventurer_name: '归舟客', target_dungeon: '青牛镇·野狼沟', outcome_label: '历练归来', created_at: '2026-12-23T06:00:00Z' }],
      featured: [{ key: 'region:blackwind_ridge', label: '黑风岭地界', reason: '阴脉异变前沿', category: 'region', category_label: '山河' }],
    },
    featured: [],
  }
}

function freshArenaState() {
  const segments = [{ key: 'qi_refining:1', label: '炼气·初段' }, { key: 'foundation:2', label: '筑基·中段' }]
  const rules = {
    weekly_challenges: 2, challenges_used: 0, challenges_remaining: 2,
    defense_daily_limit: 5, weekly_freeze: 1, freeze_used: 0,
    token_item: '留影符', tokens_held: 1, token_weekly_grant: 0, token_hold_cap: 8,
    max_rounds: 30, score_win: 3, score_draw: 1, score_defense_win: 1, segments,
  }
  const trajectory = [
    { round: 1, actor: 'challenger', damage: 18, critical: false, dodged: false, challenger_hp: 180, defender_hp: 152 },
    { round: 1, actor: 'defender', damage: 0, critical: false, dodged: true, challenger_hp: 180, defender_hp: 152 },
  ]
  const duel = {
    duel_id: 101, week_key: '2026-W52', result: 'win', rounds: 14, seed: '9f1c', created_at: '2026-12-23T04:05:00',
    challenger: { adventurer_id: 1001, name: '留影甲', realm_label: '筑基', power: 186, hp_left: 120, max_hp: 180 },
    defender: { adventurer_id: 456, name: '留影客', realm_label: '筑基', power: 172, hp_left: 0, max_hp: 170 },
    trajectory, report: { status: 'ready', text: '留影甲以御水术压制对手，胜。', error: null },
  }
  const opponent = { adventurer_id: 456, name: '留影客', level: 20, realm_label: '筑基', power: 172, defense_count_today: 1, can_challenge: true, blocked_reason: null }
  const standings = {
    week_key: '2026-W52', segments, current_segment: 'foundation:2', my_position: 2,
    rows: [
      { position: 1, adventurer_id: 700, name: '魁首', realm_label: '筑基', power: 210, score: 9, wins: 3, losses: 0, draws: 0, defense_wins: 0, title_label: '留影·本周魁首' },
      { position: 2, adventurer_id: 1001, name: '留影甲', realm_label: '筑基', power: 186, score: 3, wins: 1, losses: 0, draws: 0, defense_wins: 0 },
    ],
  }
  const state = {
    enabled: true, week_key: '2026-W52', rules,
    adventurer: { id: 1001, name: '留影甲', level: 20, realm_label: '筑基', power: 186 },
    snapshot: { frozen: false, power: null, level: null, realm_label: null, frozen_at: null, can_freeze: true, blocked_reason: null },
    opponents: [opponent], standings, replays: [duel],
    recent_duels: [{ duel_id: 101, result: 'win', rounds: 14, defender_name: '留影客', created_at: '2026-12-23T04:05:00', report_status: 'ready', score_delta: 3 }],
    admin: null,
  }
  return { state, opponents: [opponent], replays: [duel], duels: { 101: duel }, rejectFreeze: null, rejectChallenge: null }
}

function arenaRoute(sub, method, body, url) {
  const ar = state.arena
  if (method === 'GET' && sub.startsWith('/arena/state')) return ok(ar.state)
  if (method === 'GET' && sub.startsWith('/arena/opponents')) return ok({ opponents: ar.opponents })
  if (method === 'GET' && sub.startsWith('/arena/leaderboard')) {
    const seg = url.searchParams.get('segment')
    return ok(seg && seg !== ar.state.standings.current_segment
      ? { ...ar.state.standings, current_segment: seg, rows: [] }
      : ar.state.standings)
  }
  if (method === 'GET' && sub.startsWith('/arena/replays')) return ok({ replays: ar.replays })
  let m = sub.match(/^\/arena\/duel\/(\d+)$/)
  if (method === 'GET' && m) {
    const d = ar.duels[Number(m[1])]
    return d ? ok(d) : fail('斗法记录不存在')
  }
  if (method === 'POST' && sub === '/arena/freeze') {
    if (ar.rejectFreeze) return fail(ar.rejectFreeze)
    ar.state.rules.freeze_used = 1
    ar.state.snapshot = { frozen: true, power: 180, level: 20, realm_label: '筑基', frozen_at: '2026-12-24T05:00:00', can_freeze: false, blocked_reason: '本周留影已经冻结' }
    return ok(ar.state, '留影已凝定，本周以此刻的道行应战')
  }
  if (method === 'POST' && sub === '/arena/challenge') {
    if (ar.rejectChallenge) return fail(ar.rejectChallenge)
    if (body.defender_adventurer_id !== 456) return fail('请选择要挑战的留影')
    ar.state.rules.tokens_held = 0
    ar.state.rules.challenges_used = 1
    ar.state.rules.challenges_remaining = 1
    ar.state.standings = { ...ar.state.standings, my_position: 1, rows: ar.state.standings.rows.map(r => r.adventurer_id === 1001 ? { ...r, score: 6, position: 1 } : r) }
    ar.duels[101] = { ...ar.duels[101], report: { status: 'pending', text: null, error: null } }
    return ok(ar.duels[101], '递帖成功，战报生成中')
  }
  return null
}

function createState() {
  return {
    hero: { ...hero },
    apiLog: [],
    living: freshLivingState(),
    forge: freshForgeState(),
    ecosystem: freshEcosystemState(),
    arena: freshArenaState(),
  }
}
const state = createState()

function ok(data, message = 'success') {
  return { status: 200, body: { code: 200, message, data } }
}
function fail(message, status = 400) {
  return { status, body: { code: status, message, data: null } }
}

function commissionRoute(url, method, body) {
  const ls = state.living
  const path = url.pathname.slice('/api/xianxia'.length)
  if (method === 'GET' && path === '/commissions') return ok(ls.board)
  let m = path.match(/^\/living-dungeons\/([^/]+)\/brief$/)
  if (method === 'GET' && m) {
    const key = decodeURIComponent(m[1])
    const err = ls.briefErrors[key]
    if (err) return fail(err.message, err.status)
    const brief = ls.briefs[key] ?? {
      enabled: false, is_pilot: false, map_context_key: key, dungeon_name: key,
      generation: null, locked_zone_count: 0, zones: [], known_bosses: [], commissions: [],
    }
    return ok(brief)
  }
  m = path.match(/^\/commissions\/(\d+)\/(accept|cancel|claim)$/)
  if (method === 'POST' && m) {
    const id = Number(m[1])
    const action = m[2]
    if (action === 'accept') {
      if (ls.acceptRejectMessage) {
        ls.board.open.advanced = ls.board.open.advanced.filter(row => row.id !== id)
        return fail(ls.acceptRejectMessage, 400)
      }
      const found = ls.board.open.advanced.find(row => row.id === id)
      if (!found) return fail('委托不存在')
      const mine = { ...found, status: 'accepted', accepted_by_adventurer_id: body.adventurer_id ?? state.hero.id, can_accept: undefined }
      ls.board.mine = mine
      ls.board.open.advanced = ls.board.open.advanced.filter(row => row.id !== id)
      return ok(mine)
    }
    if (action === 'cancel') {
      const mine = ls.board.mine
      if (!mine) return fail('只有进行中的委托才能取消')
      if (ls.cancelBehavior === 'expired-refund') {
        const expired = { ...mine, status: 'expired' }
        ls.board.mine = null
        return ok(expired, '生态悬赏「巡水散修」目标已失效自动退还')
      }
      if (ls.cancelBehavior === 'server-error') return fail('已在小队中，无法取消委托')
      ls.board.mine = null
      const reopened = { ...mine, status: 'open', accepted_by_adventurer_id: null }
      ls.board.open.advanced.unshift(reopened)
      return ok(reopened)
    }
    return fail('你没有该委托的可领奖励份额')
  }
  return null
}

function baseRoute(url, method, body) {
  const path = url.pathname
  if (path === '/api/auth/registration-config') return ok({ registration_enabled: true })
  if (!path.startsWith('/api/xianxia')) return null
  const sub = path.slice('/api/xianxia'.length)
  if (sub === '/main-adventurer') return ok({ main_adventurer_id: state.hero.id, candidates: [{ ...state.hero }] })
  if (sub === '/tavern/seats' || sub === '/tea-house/seats' || sub === '/hot-spring/seats') {
    return ok({ server_time: new Date().toISOString(), seats: seatFixture.seats.map(s => ({ ...s, adventurer: null })) })
  }
  if (sub === '/tavern/drinks') return ok({ items: [] })
  if (sub === '/tavern/foods') return ok({ items: [] })
  if (sub === '/matchmaking/my' || sub === '/matchmaking/invites/my' || sub === '/invites/my' || sub === '/matchmaking/public-parties') return ok({ items: [] })
  if (sub === '/matchmaking/available-dungeons') return ok({ items: state.living.dungeons, living_dungeon_enabled: true })
  if (sub.startsWith('/logs')) return ok({ items: [], has_next: false, pages: 0, total: 0 })
  if (sub === '/list') return fail('not found', 404)
  if (sub === '/commissions' || sub.startsWith('/living-dungeons/') || sub.startsWith('/commissions/')) return commissionRoute(url, method, body)
  if (method === 'GET' && sub === '/ecosystem/page') {
    const es = state.ecosystem
    if (es.status !== 200) return fail(es.message, es.status)
    return ok(es.page)
  }
  if (method === 'GET' && sub === '/ecosystem/featured') return ok({ featured: state.ecosystem.featured })
  const arena = arenaRoute(sub, method, body, url)
  if (arena) return arena
  const forge = forgeRoute(sub, method, body, url)
  if (forge) return forge
  return fail('not found', 404)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('x-xianxia-mock', 'contract')

  if (url.pathname === '/__probe/seed' && req.method === 'POST') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const patch = raw ? JSON.parse(raw) : {}
    if (patch.living) state.living = { ...state.living, ...patch.living }
    if (patch.forge) state.forge = { ...state.forge, ...patch.forge }
    if (patch.ecosystem) state.ecosystem = { ...state.ecosystem, ...patch.ecosystem }
    if (patch.arena) state.arena = { ...state.arena, ...patch.arena }
    res.end(JSON.stringify({ ok: true }))
    return
  }
  if (url.pathname === '/__probe/log' && req.method === 'GET') {
    res.end(JSON.stringify({ apiLog: state.apiLog }))
    return
  }
  if (url.pathname === '/__probe/reset' && req.method === 'POST') {
    const next = createState()
    Object.keys(state).forEach(key => delete state[key])
    Object.assign(state, next)
    res.end(JSON.stringify({ ok: true }))
    return
  }

  if (req.headers.authorization !== 'Bearer p0-e2e-token') {
    res.statusCode = 401
    res.end(JSON.stringify({ code: 401, data: null, message: '登录已失效，请重新登录' }))
    return
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}
  state.apiLog.push({ method: req.method, path: url.pathname + url.search, at: Date.now(), body })
  if (state.apiLog.length > 4000) state.apiLog.splice(0, 1000)
  const result = baseRoute(url, req.method, body) ?? fail('not found', 404)
  res.statusCode = result.status
  res.end(JSON.stringify(result.body))
})

async function freePort() {
  return new Promise(resolve => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port
      srv.close(() => resolve(port))
    })
  })
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function seed(patch) {
  await fetch(`http://127.0.0.1:${server.address().port}/__probe/seed`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
  })
}
async function getLog() {
  const r = await fetch(`http://127.0.0.1:${server.address().port}/__probe/log`)
  return (await r.json()).apiLog
}

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const mockPort = server.address().port
const vitePort = await freePort()
const viteOrigin = `http://127.0.0.1:${vitePort}`
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', '.tmp/p0-evidence/vite.p0-probe.config.mjs', '--host', '127.0.0.1', '--port', String(vitePort), '--strictPort'], {
  cwd: root,
  env: {
    ...process.env,
    XIANXIA_API: `http://127.0.0.1:${mockPort}`,
    XIANXIA_AUTH_API: `http://127.0.0.1:${mockPort}`,
    XIANXIA_TOKEN: '',
    VITE_SOCIAL_SIMULATOR: '0',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let viteOutput = ''
vite.stdout.on('data', chunk => { viteOutput += String(chunk) })
vite.stderr.on('data', chunk => { viteOutput += String(chunk) })

for (let i = 0; i < 120; i++) {
  try {
    const r = await fetch(`${viteOrigin}/api/auth/registration-config`)
    if (r.ok && r.headers.get('x-xianxia-mock') === 'contract') break
  } catch {}
  await sleep(250)
}

const chrome = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser = await puppeteer.launch({
  executablePath: chrome, headless: true, pipe: true, protocolTimeout: 180000,
  args: ['--no-sandbox', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--disable-background-networking', '--no-proxy-server'],
})

const overall = { base: viteOrigin, scenarios: {}, errors: [] }

function makeCtx(page, name) {
  const ctx = { name, checks: [], pageErrors: [], consoleErrors: [] }
  const check = (label, okValue, detail) => {
    ctx.checks.push({ label, ok: Boolean(okValue), detail })
    if (!okValue) ctx.failed = true
  }
  page.on('pageerror', error => ctx.pageErrors.push(String(error.stack ?? error)))
  page.on('console', msg => { if (msg.type() === 'error') ctx.consoleErrors.push(msg.text()) })
  page.setDefaultTimeout(30000)

  const waitVisible = async (selector, timeout = 30000) => {
    await page.waitForFunction(s => {
      const el = document.querySelector(s)
      if (!el) return false
      const r = el.getBoundingClientRect()
      const st = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'
    }, { timeout }, selector)
  }
  const click = async selector => {
    await waitVisible(selector)
    await page.evaluate(() => { window.__rectCache = new Map() })
    let last = ''
    for (let i = 0; i < 20; i++) {
      const snap = await page.evaluate(s => {
        const el = document.querySelector(s)
        if (!el) return ''
        const r = el.getBoundingClientRect()
        return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',')
      }, selector)
      if (snap && snap === last) break
      last = snap
      await sleep(80)
    }
    const info = await page.evaluate(s => {
      const el = document.querySelector(s)
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      const disabled = el.matches(':disabled')
      if (!disabled) el.click()
      return { disabled, nativeHit: top === el || el.contains(top) }
    }, selector)
    if (info.disabled) throw new Error(`Cannot click disabled ${selector}`)
    await sleep(150)
    return info
  }
  const newAuthedPage = async viewport => {
    await page.evaluateOnNewDocument(() => {
      sessionStorage.setItem('xianxia.session', JSON.stringify({
        token: 'p0-e2e-token', user: { id: 8, username: 'xixi_tavern', display_name: '验收修士' },
      }))
      localStorage.setItem('xianxia.first-night.v1', JSON.stringify({ seen: true, completed: false, choice: null }))
      localStorage.setItem('xianxia.locale', 'zh')
      window.__intervals = []
      const orig = window.setInterval.bind(window)
      window.setInterval = (fn, ms, ...rest) => {
        window.__intervals.push(ms)
        return orig(fn, ms === 15000 ? 250 : ms, ...rest)
      }
    })
    await page.setViewport(viewport)
    await page.goto(`${viteOrigin}/?lang=zh`, { waitUntil: 'domcontentloaded' })
    await waitVisible('[data-action="toggle-hall-menu"]', 120000)
    await page.waitForFunction(() => !document.querySelector('[data-adventure-desk]'), { timeout: 60000 })
    // Wait until live mode settled (seats snapshot succeeded).
    await sleep(600)
  }
  const openCommissions = async () => {
    await click('[data-action="toggle-hall-menu"]')
    await waitVisible('.hall-menu [data-action="open-adventure-desk"]')
    await click('.hall-menu [data-action="open-adventure-desk"]')
    await waitVisible('[data-adventure-desk]')
    await click('[data-action="desk-tab-commissions"]')
    await waitVisible('[data-desk-pane="commissions"]')
    await page.waitForFunction(() => !document.querySelector('[data-desk-pane="commissions"] .desk-state'), { timeout: 30000 }).catch(() => {})
  }
  const overflow = async (rootSelector) => page.evaluate(sel => {
    const root = document.querySelector(sel)
    const rr = root.getBoundingClientRect()
    const inner = [...root.querySelectorAll('button, select, .living-status, .desk-card')].map(el => {
      const r = el.getBoundingClientRect()
      return { tag: el.tagName, action: el.getAttribute('data-action'), left: r.left, right: r.right, width: r.width, sw: el.scrollWidth, cw: el.clientWidth }
    })
    return {
      innerWidth, docScrollWidth: document.documentElement.scrollWidth,
      panel: { left: rr.left, right: rr.right, width: rr.width },
      offenders: inner.filter(r => r.left < -1 || r.right > innerWidth + 1 || r.sw > r.cw + 2),
    }
  }, rootSelector)

  return { ctx, check, sleep, waitVisible, click, newAuthedPage, openCommissions, overflow }
}

async function scenarioLiving() {
  const page = await browser.newPage()
  const c = makeCtx(page, 'living')
  try {
    await seed({ living: freshLivingState() })
    await c.newAuthedPage({ width: 1440, height: 960, deviceScaleFactor: 1 })
    await c.openCommissions()
    await page.waitForSelector('[data-commission-id="522"] [data-field="living-target-status"]', { timeout: 30000 })
    await page.waitForFunction(() => document.querySelector('[data-commission-id="522"] [data-field="living-target-status"]')?.getAttribute('data-boss-life') === 'alive')
    await page.waitForFunction(() => document.querySelector('[data-commission-id="523"] [data-field="living-target-status"]')?.getAttribute('data-boss-life') === 'not-alive')

    const rows = await page.evaluate(() => {
      const read = sel => {
        const el = document.querySelector(sel)
        return { text: el?.textContent?.replace(/\s+/g, ' ').trim(), bossLife: el?.getAttribute('data-boss-life'), invalid: el?.getAttribute('data-invalid'), basis: el?.getAttribute('data-basis') }
      }
      return {
        mineTarget: read('[data-action="commission-mine"] [data-field="living-target-status"]'),
        mineValidity: read('[data-action="commission-mine"] [data-field="living-bounty-validity"]'),
        mineBriefOpen: Boolean(document.querySelector('[data-action="commission-mine"] [data-action="living-brief-card"]')),
        c522: read('[data-commission-id="522"] [data-field="living-target-status"]'),
        c523: read('[data-commission-id="523"] [data-field="living-target-status"]'),
        c523Validity: read('[data-commission-id="523"] [data-field="living-bounty-validity"]'),
        c524: read('[data-commission-id="524"] [data-field="living-target-status"]'),
        c525: read('[data-commission-id="525"] [data-field="living-target-status"]'),
      }
    })
    c.check('mine commission shows pre-departure brief desk-card and alive status from server', rows.mineBriefOpen && rows.mineTarget.bossLife === 'alive', rows)
    c.check('open card with active boss reports alive from brief status', rows.c522.bossLife === 'alive')
    c.check('open card with defeated boss reports not-alive from brief status', rows.c523.bossLife === 'not-alive' && rows.c523.text.includes('已击败'))
    c.check('unseen boss is unknown, never inferred dead, and unflagged bounty is not faked invalid/valid', rows.c524.bossLife === 'unknown' && rows.c523Validity.invalid === 'unreported', rows)
    c.check('exploration zone uses server zone status without inventing refund', rows.c525.text.includes('已告一段落'), rows.c525)
    await page.screenshot({ path: `${outDir}/p0-1-commissions-desktop.png` })

    // Expand open card brief -> desk-card content
    await c.click('[data-commission-id="522"] [data-action="toggle-living-brief"]')
    await page.waitForSelector('[data-commission-id="522"] [data-action="living-brief-card"] .risk-banner')
    c.check('living_context brief renders map risk and server copy verbatim', await page.evaluate(() =>
      document.querySelector('[data-commission-id="522"] .risk-banner')?.textContent?.includes('暗流涌动，非战斗人员回避。')))

    // 15s polling registration and cleanup when leaving commissions tab
    const pollBefore = (await getLog()).filter(e => e.method === 'GET' && e.path.startsWith('/api/xianxia/commissions')).length
    await c.sleep(1100)
    const intervals = await page.evaluate(() => window.__intervals)
    const pollMid = (await getLog()).filter(e => e.method === 'GET' && e.path.startsWith('/api/xianxia/commissions')).length
    await c.click('[data-action="desk-tab-journal"]')
    const afterLeave0 = (await getLog()).filter(e => e.method === 'GET' && e.path.startsWith('/api/xianxia/commissions')).length
    await c.sleep(900)
    const afterLeave1 = (await getLog()).filter(e => e.method === 'GET' && e.path.startsWith('/api/xianxia/commissions')).length
    c.check('commissions poll registers 15000ms interval, polls, and stops after leaving tab', intervals.includes(15000) && pollMid >= pollBefore + 2 && afterLeave1 === afterLeave0, { intervals: intervals.filter(x => x === 15000).length, pollBefore, pollMid, afterLeave0, afterLeave1 })

    // Pre-departure brief on Expedition page (before explore-start)
    await c.click('[data-action="desk-tab-adventure"]')
    await page.waitForSelector('[data-action="explore-dungeon"]')
    await page.select('[data-action="explore-dungeon"]', '水脉暗渠')
    await page.waitForSelector('[data-section="ordinary-expedition"] [data-action="living-brief-card"]', { timeout: 15000 })
    const order = await page.evaluate(() => {
      const brief = document.querySelector('[data-section="ordinary-expedition"] [data-action="living-brief-card"]')
      const start = document.querySelector('[data-action="explore-start"]')
      return { before: Boolean(brief.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING), enabled: brief?.getAttribute('data-enabled') }
    })
    c.check('Expedition route shows living brief before departure button', order.before && order.enabled === 'true', order)
    await page.screenshot({ path: `${outDir}/p0-1-pre-departure-brief-desktop.png` })

    await page.select('[data-action="explore-dungeon"]', '封魔洞')
    await page.waitForFunction(() => document.querySelector('[data-section="ordinary-expedition"] [data-action="living-brief-card"]')?.getAttribute('data-enabled') === 'false')
    const disabledInfo = await page.evaluate(() => {
      const card = document.querySelector('[data-section="ordinary-expedition"] [data-action="living-brief-card"]')
      return { text: card?.textContent, buttons: card?.querySelectorAll('button').length }
    })
    c.check('enabled=false brief shows 暂未开放 and no fake action buttons inside body', disabledInfo.text?.includes('暂未开放') && disabledInfo.buttons === 1, disabledInfo)

    // Error brief message pass-through + retry recovery on commissions card
    const ls = freshLivingState()
    ls.board.open.advanced.push(baseCard({
      id: 541, title: '探查裂隙洞异动',
      living_context: { map_context_key: 'error_cavern', scope: 'exploration', target_boss_key: null, target_zone_key: 'r1' },
    }))
    await seed({ living: ls })
    await c.click('[data-action="desk-tab-commissions"]')
    await page.waitForSelector('[data-desk-pane="commissions"]')
    await c.click('[data-action="commission-refresh"]')
    await c.click('[data-commission-id="541"] [data-action="toggle-living-brief"]')
    await page.waitForFunction(() => document.querySelector('[data-commission-id="541"] [data-brief-state="error"]')?.textContent?.includes('秘境传讯受阻，请稍后重试'))
    const lsRetry = freshLivingState()
    lsRetry.board = ls.board
    lsRetry.briefs.error_cavern = tunnelBrief({ map_context_key: 'error_cavern', dungeon_name: '裂隙洞' })
    lsRetry.briefErrors = {}
    await seed({ living: lsRetry })
    await c.click('[data-commission-id="541"] [data-action="living-brief-retry"]')
    await page.waitForFunction(() => document.querySelector('[data-commission-id="541"] [data-action="living-brief-card"]')?.getAttribute('data-enabled') === 'true')
    c.check('brief HTTP error passes Chinese message verbatim and retry recovers', true)

    // Write -> refetch on accept (server order POST -> GET /commissions)
    await seed({ living: freshLivingState() })
    await c.click('[data-action="commission-refresh"]')
    await page.waitForSelector('[data-action="commission-accept"][data-commission-id="522"]')
    // Clear current mine on server so 522 can be accepted cleanly
    await seed({ living: { ...freshLivingState(), board: { ...freshLivingState().board, mine: null } } })
    await c.click('[data-action="commission-refresh"]')
    await page.waitForFunction(() => !document.querySelector('[data-action="commission-mine"]'))
    const seqBefore = (await getLog()).length
    await c.click('[data-action="commission-accept"][data-commission-id="522"]')
    await page.waitForSelector('[data-action="commission-mine"][data-commission-id="522"]')
    const newEvents = (await getLog()).slice(seqBefore).filter(e => e.path.startsWith('/api/xianxia/commissions'))
    const postIdx = newEvents.findIndex(e => e.method === 'POST' && e.path.endsWith('/522/accept'))
    const getAfterPost = newEvents.findIndex((e, i) => i > postIdx && e.method === 'GET' && e.path.startsWith('/api/xianxia/commissions'))
    c.check('accept writes then re-pulls authoritative /commissions (POST precedes GET, mine from server)', postIdx >= 0 && getAfterPost > postIdx, { sequence: newEvents.map(e => `${e.method} ${e.path}`) })

    // Failed accept on target-invalid server message passes through verbatim + refreshes board
    const inv = freshLivingState()
    inv.board.mine = null
    inv.acceptRejectMessage = '该委托的目标已失效，无法接取'
    await seed({ living: inv })
    await c.click('[data-action="commission-refresh"]')
    await page.waitForSelector('[data-action="commission-accept"][data-commission-id="522"]')
    await c.click('[data-action="commission-accept"][data-commission-id="522"]')
    await page.waitForFunction(() => [...document.querySelectorAll('[data-desk-pane="commissions"] .error-line')].some(el => el.textContent === '该委托的目标已失效，无法接取'))
    const invRemoved = await page.evaluate(() => !document.querySelector('[data-commission-id="522"]'))
    c.check('target-invalidated accept passes server Chinese error verbatim and refreshes board', invRemoved)
    await page.screenshot({ path: `${outDir}/p0-1-server-error-desktop.png` })

    // Cancel refund message from server envelope preserved verbatim (never locally composed)
    await seed({ living: { ...freshLivingState(), cancelBehavior: 'expired-refund' } })
    await c.click('[data-action="commission-refresh"]')
    await page.waitForSelector('[data-action="commission-cancel"]')
    await c.click('[data-action="commission-cancel"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent?.includes('生态悬赏「巡水散修」目标已失效自动退还'))
    const refundText = await page.evaluate(() => document.querySelector('[data-server-message="true"]')?.textContent)
    c.check('cancel refund notice is exact server envelope message, not composed locally', refundText === '生态悬赏「巡水散修」目标已失效自动退还', refundText)
    await page.screenshot({ path: `${outDir}/p0-1-server-refund-desktop.png` })

    // Mobile 390px
    const mobile = await browser.newPage()
    const mc = makeCtx(mobile, 'living-mobile')
    await mc.newAuthedPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mc.openCommissions()
    await mobile.waitForSelector('[data-commission-id="522"] [data-field="living-target-status"]')
    await c.sleep(600)
    const ov = await mc.overflow('[data-adventure-desk]')
    mc.check('390px commissions panel and inner cards/controls do not overflow horizontally',
      ov.docScrollWidth <= 390 && ov.panel.left >= 0 && ov.panel.right <= 391 && ov.offenders.length === 0, ov)
    await mobile.screenshot({ path: `${outDir}/p0-1-commissions-390.png` })
    await mobile.close()
    c.ctx.mobileOverflow = ov
    if (mc.ctx.failed) c.ctx.failed = true
    c.ctx.rows = rows
  } catch (error) {
    c.ctx.fatal = String(error.stack ?? error)
    c.check('scenario completed without fatal exception', false, c.ctx.fatal)
    await page.screenshot({ path: `${outDir}/p0-1-failure.png` }).catch(() => {})
  } finally {
    overall.scenarios.living = c.ctx
    await page.close()
  }
}


async function scenarioForge() {
  const page = await browser.newPage()
  const c = makeCtx(page, 'forge')
  const loadedUrls = []
  page.on('response', r => { if (r.url().includes('ForgeProposalPanel')) loadedUrls.push(r.url()) })
  try {
    await seed({ living: freshLivingState(), forge: freshForgeState() })
    await c.newAuthedPage({ width: 1440, height: 960, deviceScaleFactor: 1 })
    await c.openCommissions()
    await c.click('[data-action="desk-tab-adventure"]')
    await page.waitForSelector('[data-action="open-forge-proposal"]')

    c.check('forge panel is lazy-loaded: module not fetched before click', !loadedUrls.some(u => u.includes('ForgeProposalPanel.vue')), loadedUrls)
    await c.click('[data-action="open-forge-proposal"]')
    await page.waitForSelector('[data-forge-panel][data-phase="idle"]', { timeout: 30000 })
    c.check('forge panel chunk fetched on open (lazy load)', loadedUrls.some(u => u.includes('ForgeProposalPanel')), loadedUrls)
    await page.waitForSelector('[data-material-row="ling_herb"]')

    const facilitiesText = await page.$eval('[data-action="forge-facility-select"]', el => el.textContent)
    c.check('facility list shows pill furnace and alchemy workshop with locked preview', facilitiesText.includes('炼丹炉') && facilitiesText.includes('炼金工房') && facilitiesText.includes('暂未开放'), facilitiesText)

    await c.click('[data-action="forge-material-inc"][data-material-code="ling_herb"]')
    await c.click('[data-action="forge-material-inc"][data-material-code="moon_dew"]')
    const portion = await page.$eval('[data-field="forge-portion-total"]', el => el.textContent.replace(/\s+/g, ' ').trim())
    c.check('two material portions selected from server material ledger', portion.includes('2/2'), portion)
    await c.click('[data-action="forge-preview-craft"]')
    await page.waitForSelector('[data-precheck-result]')
    c.check('server precheck passes through Chinese form label', (await page.$eval('[data-precheck-result]', el => el.textContent)).includes('服务端预检通过'))

    await c.click('[data-action="forge-use-start"]')
    await page.waitForSelector('[data-forge-panel][data-phase="working"]', { timeout: 30000 })
    await page.waitForSelector('[data-last-use-start]')
    const logAfterStart = (await getLog()).slice(-12).map(e => `${e.method} ${e.path}`)
    const startPostIdx = logAfterStart.findIndex(x => x.includes('POST /api/xianxia/buildings/31/use-start'))
    const refetchAfterStart = logAfterStart.slice(startPostIdx + 1).some(x => x.includes('GET /api/xianxia/buildings/31'))
    c.check('use-start writes then re-pulls authoritative detail / materials / wallet / activity', refetchAfterStart && logAfterStart.slice(startPostIdx + 1).some(x => x.includes('/1001/materials')), logAfterStart)

    // Server delivers deterministic proposal -> refresh sees it
    const fs = freshForgeState()
    fs.heroStatus = 'building'
    fs.details[31].helpers = [{ adventurer_id: 1001, adventurer_name: '云中鹤' }]
    fs.details[31].pending_forge_proposal = forgeProposal()
    await seed({ forge: fs })
    await c.click('[data-action="forge-refresh-state"]')
    await page.waitForSelector('[data-action="forge-proposal-card"][data-forge-state="awaiting_choice"]', { timeout: 20000 })
    const beforeWait = (await getLog()).filter(e => e.method === 'POST' && e.path.includes('/forge-decision')).length
    await c.sleep(1800)
    const afterWait = (await getLog()).filter(e => e.method === 'POST' && e.path.includes('/forge-decision')).length
    c.check('proposal never auto-confirms during polling (no decision POST without explicit click)', beforeWait === afterWait, { beforeWait, afterWait })
    const fields = await page.evaluate(() => ({
      rarity: document.querySelector('[data-field="proposal-rarity"]')?.textContent,
      rate: document.querySelector('[data-field="proposal-rate"]')?.textContent,
      loss: document.querySelector('[data-field="proposal-loss"]')?.textContent,
      deadline: document.querySelector('[data-field="proposal-deadline"]')?.textContent,
      hash: document.querySelector('[data-action="forge-proposal-card"]')?.getAttribute('data-proposal-hash'),
      accept: !!document.querySelector('[data-action="forge-decision-accept"]'),
      abandon: !!document.querySelector('[data-action="forge-decision-abandon"]'),
    }))
    c.check('proposal shows server rarity tier, bps rate, loss policy, deadline, hash, and two independent buttons',
      (fields.rarity ?? '').includes('凡品') && (fields.rate ?? '').includes('10000 bps') && (fields.loss ?? '').includes('消耗槽位: 2')
      && fields.deadline === '2026-12-24T10:20:00Z' && fields.hash === 'f'.repeat(64) && fields.accept && fields.abandon, fields)
    await page.screenshot({ path: `${outDir}/p0-2-proposal-desktop.png` })

    // Error pass-through on decision
    await seed({ forge: { ...fs, rejectDecision: '施工预告校验失败，请刷新后重试' } })
    await c.click('[data-action="forge-decision-accept"]')
    await page.waitForFunction(() => document.querySelector('[data-forge-error]')?.textContent === '施工预告校验失败，请刷新后重试')
    c.check('forge-decision error passes server Chinese message verbatim', true)

    // Explicit accept -> executing receipt + refetch (no local completion)
    await seed({ forge: fs })
    await c.click('[data-action="forge-refresh-state"]')
    await page.waitForSelector('[data-action="forge-proposal-card"]')
    await c.click('[data-action="forge-decision-accept"]')
    await page.waitForSelector('[data-action="forge-decision-result"][data-status="executing"]', { timeout: 20000 })
    await page.waitForSelector('[data-forge-panel][data-phase="working"]')
    c.check('explicit accept returns server executing status and refetches to working (not fabricated completed)', true)
    await page.screenshot({ path: `${outDir}/p0-2-executing-desktop.png` })

    const doneFs = freshForgeState()
    doneFs.heroStatus = 'resting'
    doneFs.activity = [{ kind: 'building', id: 9103, building_instance_id: 31, adventurer_id: 1001, usage_status: 'completed', result: { success: true, new_name: '凝气丹', narrative: '炉火纯青，凝成一枚凝气丹。' } }]
    await seed({ forge: doneFs })
    await c.click('[data-action="forge-refresh-state"]')
    await c.sleep(400)
    await page.waitForSelector('[data-action="forge-activity-item"][data-usage-status="completed"]')
    const historyText = await page.$eval('[data-action="forge-activity-item"][data-usage-status="completed"]', el => el.textContent)
    c.check('final completion shown only from server activity entry with narrative and new item', historyText.includes('凝气丹') && historyText.includes('炉火纯青，凝成一枚凝气丹。'), historyText)

    // Abandon branch with exact server narrative (no refund service fee)
    const abFs = freshForgeState()
    abFs.heroStatus = 'building'
    abFs.details[31].helpers = [{ adventurer_id: 1001 }]
    abFs.details[31].pending_forge_proposal = forgeProposal({ usage_session_id: 'e2e-sess-abandon', proposal_hash: 'e'.repeat(64) })
    await seed({ forge: abFs })
    await c.click('[data-action="forge-refresh-state"]')
    await page.waitForSelector('[data-action="forge-decision-abandon"]')
    await c.click('[data-action="forge-decision-abandon"]')
    await page.waitForSelector('[data-action="forge-decision-result"][data-status="abandoned"]')
    const narrative = await page.$eval('[data-action="forge-decision-result"] [data-server-content="narrative"]', el => el.textContent)
    c.check('abandon shows exact server narrative (fee/cooldown kept, no invented refund)', narrative === '本次施工预告已放弃；使用次数与冷却保留，投入物品保留，服务费不退。', narrative)
    await page.waitForSelector('[data-forge-panel][data-phase="idle"]')
    c.check('abandon refetches authoritative state (cooldown + today count from server)', (await page.$eval('[data-section="forge-server-meta"]', el => el.textContent)).includes('2026-12-24T12:00:00Z'))
    await page.screenshot({ path: `${outDir}/p0-2-abandon-desktop.png` })

    // Disabled facility branch (locked preview) -> 暂未开放, no fake buttons
    await page.select('[data-action="forge-facility-select"]', await page.$eval('[data-action="forge-facility-select"]', el => [...el.options].find(o => o.value.startsWith('preview:'))?.value))
    await page.waitForSelector('[data-forge-state="disabled"]')
    c.check('disabled/locked facility shows 暂未开放 with no fake forge buttons',
      (await page.$eval('[data-forge-state="disabled"]', el => el.textContent)).includes('暂未开放')
      && !(await page.$('[data-action="forge-use-start"]')) && !(await page.$('[data-action="forge-decision-accept"]')))

    // Empty materials branch + error pass-through on use-start
    await page.select('[data-action="forge-facility-select"]', 'id:31')
    await page.waitForSelector('[data-material-row="ling_herb"]')
    const emptyFs = freshForgeState()
    emptyFs.materials = {}
    emptyFs.meta = {}
    emptyFs.rejectStart = '冷却中，还需等待 12 分钟'
    await seed({ forge: emptyFs })
    await c.click('[data-action="forge-refresh-state"]')
    await page.waitForSelector('[data-forge-materials-empty]')
    c.check('empty material ledger shows real empty state and disabled start button',
      await page.$eval('[data-action="forge-use-start"]', el => el.matches(':disabled')))

    const errFs = freshForgeState()
    errFs.rejectStart = '冷却中，还需等待 12 分钟'
    await seed({ forge: errFs })
    await c.click('[data-action="forge-refresh-state"]')
    await page.waitForSelector('[data-material-row="ling_herb"]')
    await c.click('[data-action="forge-material-inc"][data-material-code="ling_herb"]')
    await c.click('[data-action="forge-material-inc"][data-material-code="moon_dew"]')
    await c.click('[data-action="forge-use-start"]')
    await page.waitForFunction(() => document.querySelector('[data-forge-error]')?.textContent === '冷却中，还需等待 12 分钟')
    c.check('use-start server Chinese error passes through verbatim', true)

    // Mobile 390px with proposal visible
    const mFs = freshForgeState()
    mFs.heroStatus = 'building'
    mFs.details[31].helpers = [{ adventurer_id: 1001 }]
    mFs.details[31].pending_forge_proposal = forgeProposal()
    await seed({ forge: mFs })
    const mobile = await browser.newPage()
    const mc = makeCtx(mobile, 'forge-mobile')
    await mc.newAuthedPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mc.openCommissions()
    await mc.click('[data-action="desk-tab-adventure"]')
    await mc.click('[data-action="open-forge-proposal"]')
    await mobile.waitForSelector('[data-action="forge-proposal-card"]', { timeout: 30000 })
    await c.sleep(400)
    const ov = await mc.overflow('[data-forge-panel]')
    await mobile.evaluate(() => { const b = document.querySelector('.forge-body'); if (b) b.scrollTop = b.scrollHeight })
    mc.check('390px forge proposal panel, buttons and rows do not overflow horizontally',
      ov.docScrollWidth <= 390 && ov.panel.left >= 0 && ov.panel.right <= 391 && ov.offenders.length === 0, ov)
    await mobile.screenshot({ path: `${outDir}/p0-2-proposal-390.png` })
    await mobile.close()
    if (mc.ctx.failed) c.ctx.failed = true
    c.ctx.mobileOverflow = ov
  } catch (error) {
    c.ctx.fatal = String(error.stack ?? error)
    c.check('scenario completed without fatal exception', false, c.ctx.fatal)
    await page.screenshot({ path: `${outDir}/p0-2-failure.png` }).catch(() => {})
  } finally {
    overall.scenarios.forge = c.ctx
    await page.close()
  }
}


async function scenarioEcosystem() {
  const page = await browser.newPage()
  const c = makeCtx(page, 'ecosystem')
  const loaded = []
  page.on('response', r => { if (r.url().includes('EcosystemScrollPanel')) loaded.push(r.url()) })
  try {
    await seed({ living: freshLivingState(), forge: freshForgeState(), ecosystem: freshEcosystemState() })
    await c.newAuthedPage({ width: 1440, height: 960, deviceScaleFactor: 1 })
    await c.openCommissions()
    await c.click('[data-action="desk-tab-adventure"]')
    await page.waitForSelector('[data-action="open-ecosystem"]')
    c.check('ecosystem panel lazy-loaded after click only', !loaded.some(u => u.includes('EcosystemScrollPanel.vue')), loaded)
    await c.click('[data-action="open-ecosystem"]')
    await page.waitForSelector('[data-ecosystem-panel][data-state="ready"]', { timeout: 30000 })
    c.check('ecosystem panel chunk fetched on open', loaded.some(u => u.includes('EcosystemScrollPanel')), loaded)

    const txt = await page.evaluate(() => ({
      title: document.querySelector('.eco-head h2')?.textContent,
      subtitle: document.querySelector('[data-server-content="subtitle"]')?.textContent,
      rotation: document.querySelector('.toolbar .micro')?.textContent,
      generationTheme: document.querySelector('[data-server-content="generation.theme"]')?.textContent,
      impactTone: document.querySelector('[data-impact-tone] .pill')?.textContent,
      regionRisk: document.querySelector('[data-region-key] .pill')?.textContent,
      bossState: document.querySelector('[data-actor-key] .pill')?.textContent,
      traceOutcome: document.querySelector('[data-section="ecosystem-traces"] .pill')?.textContent,
      featuredCat: document.querySelector('[data-section="ecosystem-featured"] .pill')?.textContent,
    }))
    c.check('server copy, generation theme, impacts, regions, bosses, traces, featured shown verbatim',
      txt.title === '宗门世代档案' && txt.subtitle === '此处只记已经落定的事：世代、山河、首领行迹与归来者。'
      && txt.rotation.includes('下次轮换') && txt.rotation.includes('2026-12-24T00:00:00Z')
      && txt.generationTheme === '阴脉裂缝一夜裂开三尺，山门外风声渐紧。'
      && txt.impactTone === '警示' && txt.regionRisk === '风声渐紧' && txt.bossState === '行踪不定 · 带伤'
      && txt.traceOutcome === '历练归来' && txt.featuredCat === '山河', txt)
    await page.screenshot({ path: `${outDir}/p0-3-ecosystem-desktop.png` })

    // degraded=true with enabled=true
    const deg = freshEcosystemState()
    deg.page.enabled = true; deg.page.degraded = true
    deg.page.generation = null; deg.page.regions = []; deg.page.bosses = []; deg.page.traces = []; deg.page.featured = []
    Object.keys(deg.page.empty).forEach(k => { deg.page.empty[k] = deg.page.copy.unavailable_hint })
    await seed({ ecosystem: deg })
    await c.click('[data-action="ecosystem-refresh"]')
    await page.waitForSelector('[data-ecosystem-panel][data-state="degraded"]')
    const degHint = await page.$eval('[data-server-content="unavailable_hint"]', el => el.textContent)
    c.check('degraded=true shows exact copy.unavailable_hint (not missed by enabled check)', degHint === '传讯灵简一时失灵，档案暂不可读，稍后再来。', degHint)
    await page.screenshot({ path: `${outDir}/p0-3-degraded-desktop.png` })

    // enabled=false
    const dis = freshEcosystemState()
    dis.page.enabled = false
    dis.page.generation = null; dis.page.regions = []; dis.page.bosses = []; dis.page.traces = []; dis.page.featured = []
    Object.keys(dis.page.empty).forEach(k => { dis.page.empty[k] = dis.page.copy.disabled_hint })
    await seed({ ecosystem: dis })
    await c.click('[data-action="ecosystem-refresh"]')
    await page.waitForSelector('[data-ecosystem-panel][data-state="disabled"]')
    const disHint = await page.$eval('[data-server-content="disabled_hint"]', el => el.textContent)
    c.check('enabled=false shows exact copy.disabled_hint with no fake write buttons', disHint === '宗门档案暂未开启，改日再来翻看。' && !(await page.$('[data-action="ecosystem-submit"]')), disHint)
    await page.screenshot({ path: `${outDir}/p0-3-disabled-desktop.png` })

    // partial empty sections + featured fallback from /ecosystem/featured
    const emp = freshEcosystemState()
    emp.page.generation = null; emp.page.regions = []; emp.page.bosses = []; emp.page.traces = []; emp.page.featured = []
    emp.page.empty = { generation: '本代档案尚未开卷，山门外的风声也还稀疏。', regions: '山河册页尚未展开。', bosses: '暂无可以确认的首领行迹。', traces: '江湖上还没有新的归来足迹。', featured: '本周精选尚未定档。' }
    emp.featured = [{ key: 'trace:1', label: '归舟客', reason: '自野狼沟归来 · 历练归来', category: 'trace', category_label: '行迹' }]
    await seed({ ecosystem: emp })
    await c.click('[data-action="ecosystem-refresh"]')
    await page.waitForSelector('[data-server-empty="regions"]')
    const emptyText = await page.$eval('[data-server-empty="regions"]', el => el.textContent)
    const featuredFallback = await page.$eval('[data-section="ecosystem-featured"]', el => el.textContent)
    c.check('empty sections show server empty.* verbatim and /ecosystem/featured fallback works',
      emptyText === '山河册页尚未展开。' && featuredFallback.includes('行迹'), { emptyText, featuredFallback })

    // error message pass-through
    await seed({ ecosystem: { ...emp, status: 503, message: '灵简传讯受阻，世代档案暂不可读' } })
    await c.click('[data-action="ecosystem-refresh"]')
    await page.waitForFunction(() => document.querySelector('[data-ecosystem-panel] .eco-error')?.textContent?.includes('灵简传讯受阻，世代档案暂不可读'))
    c.check('ecosystem HTTP error passes server Chinese message verbatim', true)

    const writeCalls = (await getLog()).filter(e => e.method !== 'GET' && e.path.includes('/ecosystem'))
    c.check('ecosystem panel is strictly read-only (zero write calls)', writeCalls.length === 0, writeCalls)

    // 390px
    await seed({ ecosystem: freshEcosystemState() })
    const mobile = await browser.newPage()
    const mc = makeCtx(mobile, 'ecosystem-mobile')
    await mc.newAuthedPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mc.openCommissions()
    await mc.click('[data-action="desk-tab-adventure"]')
    await mc.click('[data-action="open-ecosystem"]')
    await mobile.waitForSelector('[data-ecosystem-panel][data-state="ready"]', { timeout: 30000 })
    await c.sleep(300)
    const ov = await mc.overflow('[data-ecosystem-panel]')
    mc.check('390px ecosystem scroll panel has zero horizontal overflow',
      ov.docScrollWidth <= 390 && ov.panel.left >= 0 && ov.panel.right <= 391 && ov.offenders.length === 0, ov)
    await mobile.screenshot({ path: `${outDir}/p0-3-ecosystem-390.png` })
    await mobile.close()
    if (mc.ctx.failed) c.ctx.failed = true
    c.ctx.mobileOverflow = ov
  } catch (error) {
    c.ctx.fatal = String(error.stack ?? error)
    c.check('scenario completed without fatal exception', false, c.ctx.fatal)
    await page.screenshot({ path: `${outDir}/p0-3-failure.png` }).catch(() => {})
  } finally {
    overall.scenarios.ecosystem = c.ctx
    await page.close()
  }
}


async function scenarioArena() {
  const page = await browser.newPage()
  const c = makeCtx(page, 'arena')
  const loaded = []
  page.on('response', r => { if (r.url().includes('ShadowArenaPanel')) loaded.push(r.url()) })
  try {
    await seed({ living: freshLivingState(), forge: freshForgeState(), ecosystem: freshEcosystemState(), arena: freshArenaState() })
    await c.newAuthedPage({ width: 1440, height: 960, deviceScaleFactor: 1 })
    await c.openCommissions()
    await c.click('[data-action="desk-tab-adventure"]')
    await page.waitForSelector('[data-action="open-arena"]')
    c.check('arena panel lazy-loaded after click only', !loaded.some(u => u.includes('ShadowArenaPanel.vue')), loaded)
    await c.click('[data-action="open-arena"]')
    await page.waitForSelector('[data-arena-panel][data-enabled="true"]', { timeout: 30000 })
    c.check('arena panel chunk fetched on open', loaded.some(u => u.includes('ShadowArenaPanel')), loaded)

    const meta = await page.evaluate(() => ({
      week: document.querySelector('[data-arena-panel]')?.getAttribute('data-week-key'),
      score: document.querySelector('[data-field="arena-my-score"]')?.textContent,
      rank: document.querySelector('[data-section="arena-meta"] .stats-grid > div:nth-child(3) em')?.textContent,
      wallet: document.querySelector('[data-section="arena-meta"] .stats-grid > div:nth-child(4) strong')?.textContent,
      tokens: document.querySelector('[data-section="arena-meta"] .stats-grid > div:nth-child(4) em')?.textContent,
      snapshot: document.querySelector('[data-section="arena-meta"] .stats-grid > div:nth-child(1) strong')?.textContent,
      opponent: document.querySelector('[data-opponent-id="456"]')?.textContent,
      leaderboard: document.querySelector('[data-section="arena-leaderboard"]')?.textContent,
      replays: document.querySelector('[data-section="arena-replays"]')?.textContent,
    }))
    c.check('week key, my score from standings row, rank, wallet, tokens, snapshot, opponents, leaderboard, replays all shown',
      meta.week === '2026-W52' && meta.score === '3' && meta.rank.includes('2')
      && meta.wallet.includes('900') && meta.wallet.includes('12') && meta.tokens.includes('1 留影符')
      && meta.snapshot.includes('未凝定') && meta.opponent.includes('留影客')
      && meta.leaderboard.includes('留影·本周魁首') && meta.replays.includes('留影甲'), meta)
    await page.screenshot({ path: `${outDir}/p0-4-arena-desktop.png` })

    // Freeze explicit confirmation + write-then-refetch state & wallet
    const beforeFreezePost = (await getLog()).filter(e => e.method === 'POST' && e.path.includes('/arena/freeze')).length
    await c.click('[data-action="arena-freeze"]')
    await page.waitForSelector('[data-action="arena-confirm-dialog"]')
    c.check('freeze requires explicit confirmation (no POST on first click)',
      (await getLog()).filter(e => e.method === 'POST' && e.path.includes('/arena/freeze')).length === beforeFreezePost)
    const seq0 = (await getLog()).length
    await c.click('[data-action="arena-confirm-freeze"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '留影已凝定，本周以此刻的道行应战')
    const freezeEvents = (await getLog()).slice(seq0).filter(e => e.path.includes('/arena') || e.path.includes('/currencies'))
    const fp = freezeEvents.findIndex(e => e.method === 'POST' && e.path.includes('/arena/freeze'))
    c.check('freeze writes then re-pulls /arena/state and wallet', fp >= 0
      && freezeEvents.slice(fp + 1).some(e => e.method === 'GET' && e.path.includes('/arena/state'))
      && freezeEvents.slice(fp + 1).some(e => e.method === 'GET' && e.path.includes('/currencies')),
      freezeEvents.map(e => `${e.method} ${e.path}`))

    // Opponent shuffle + leaderboard segment switch
    const opBefore = (await getLog()).filter(e => e.path.includes('/arena/opponents')).length
    await c.click('[data-action="arena-refresh-opponents"]')
    await page.waitForFunction(n => document.querySelectorAll('[data-action="arena-select-opponent"]').length > 0 && true, opBefore)
    c.check('shuffle opponents triggers GET /arena/opponents', (await getLog()).filter(e => e.path.includes('/arena/opponents')).length > opBefore)
    await c.click('[data-action="arena-segment"][data-segment-key="qi_refining:1"]')
    await page.waitForFunction(() => document.querySelector('[data-section="arena-leaderboard"] .micro')?.textContent === 'qi_refining:1')
    c.check('leaderboard segment switch calls GET /arena/leaderboard with segment', (await getLog()).some(e => e.path.includes('/arena/leaderboard?') && e.path.includes('segment=qi_refining%3A1')))

    // Challenge explicit confirmation -> duel report + trajectory + refetch state & wallet
    const beforeChallengePost = (await getLog()).filter(e => e.method === 'POST' && e.path.includes('/arena/challenge')).length
    await c.click('[data-action="arena-select-opponent"][data-opponent-id="456"]')
    await page.waitForSelector('[data-action="arena-confirm-dialog"]')
    c.check('challenge requires explicit confirmation (no POST on opponent click)',
      (await getLog()).filter(e => e.method === 'POST' && e.path.includes('/arena/challenge')).length === beforeChallengePost)
    const seq1 = (await getLog()).length
    await c.click('[data-action="arena-confirm-challenge"]')
    await page.waitForSelector('[data-action="arena-duel-detail"][data-duel-id="101"]', { timeout: 20000 })
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '递帖成功，战报生成中')
    const challengeEvents = (await getLog()).slice(seq1).filter(e => e.path.includes('/arena') || e.path.includes('/currencies'))
    const cp = challengeEvents.findIndex(e => e.method === 'POST' && e.path.includes('/arena/challenge'))
    c.check('challenge writes then re-pulls /arena/state and wallet (no optimistic local score)', cp >= 0
      && challengeEvents.slice(cp + 1).some(e => e.method === 'GET' && e.path.includes('/arena/state'))
      && challengeEvents.slice(cp + 1).some(e => e.method === 'GET' && e.path.includes('/currencies')),
      challengeEvents.map(e => `${e.method} ${e.path}`))
    const afterChallenge = await page.evaluate(() => ({
      score: document.querySelector('[data-field="arena-my-score"]')?.textContent,
      tokens: document.querySelector('[data-section="arena-meta"] .stats-grid > div:nth-child(4) em')?.textContent,
      duelStatus: document.querySelector('[data-action="arena-duel-detail"]')?.getAttribute('data-report-status'),
      trajectorySteps: document.querySelector('[data-action="arena-trajectory"]')?.getAttribute('data-steps'),
    }))
    c.check('post-challenge score and tokens come from refetched server state, duel report + trajectory shown',
      afterChallenge.score === '6' && afterChallenge.tokens.includes('0 留影符')
      && afterChallenge.duelStatus === 'pending' && afterChallenge.trajectorySteps === '2', afterChallenge)
    await c.click('[data-action="arena-trajectory-toggle"]')
    await page.waitForFunction(() => document.querySelectorAll('.step-row').length === 2)
    c.check('trajectory expands to exact server step count with HP values', (await page.$eval('.step-list', el => el.textContent)).includes('180 / 152'))
    await page.screenshot({ path: `${outDir}/p0-4-duel-desktop.png` })

    // Duel report refresh from server
    const arReady = freshArenaState()
    arReady.state.rules.tokens_held = 0
    arReady.duels[101].report = { status: 'ready', text: '留影甲以御水术压制对手，胜。', error: null }
    await seed({ arena: arReady })
    await c.click('[data-action="arena-refresh-duel"]')
    await page.waitForSelector('[data-server-content="report.text"]')
    c.check('duel report text shown verbatim from server', (await page.$eval('[data-server-content="report.text"]', el => el.textContent)) === '留影甲以御水术压制对手，胜。')

    // enabled=false -> 暂未开放, no fake write buttons
    const dis = freshArenaState()
    dis.state.enabled = false
    dis.state.snapshot = null
    dis.state.opponents = []
    dis.state.replays = []
    dis.state.recent_duels = []
    dis.state.rules.segments = []
    dis.state.standings = { ...dis.state.standings, segments: [], current_segment: '', rows: [], my_position: null }
    await seed({ arena: dis })
    await c.click('[data-action="arena-refresh"]')
    await page.waitForSelector('[data-arena-panel][data-enabled="false"]')
    const disabledText = await page.$eval('[data-arena-state="disabled"]', el => el.textContent)
    c.check('enabled=false shows 暂未开放 and removes freeze/challenge buttons',
      disabledText.includes('暂未开放') && !(await page.$('[data-action="arena-freeze"]'))
      && !(await page.$('[data-action="arena-select-opponent"]')), disabledText)
    await page.screenshot({ path: `${outDir}/p0-4-disabled-desktop.png` })

    // Error pass-through on challenge
    const errAr = freshArenaState()
    errAr.rejectChallenge = '随身没有「留影符」，无法发起挑战；可去「宗门 → 宗门兑换」用贡献换取'
    await seed({ arena: errAr })
    await c.click('[data-action="arena-refresh"]')
    await page.waitForSelector('[data-action="arena-select-opponent"][data-opponent-id="456"]')
    await c.click('[data-action="arena-select-opponent"][data-opponent-id="456"]')
    await c.click('[data-action="arena-confirm-challenge"]')
    await page.waitForFunction(() => document.querySelector('[data-arena-error]')?.textContent === '随身没有「留影符」，无法发起挑战；可去「宗门 → 宗门兑换」用贡献换取')
    c.check('arena challenge error passes server Chinese message verbatim', true)

    // 390px
    await seed({ arena: freshArenaState() })
    const mobile = await browser.newPage()
    const mc = makeCtx(mobile, 'arena-mobile')
    await mc.newAuthedPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mc.openCommissions()
    await mc.click('[data-action="desk-tab-adventure"]')
    await mc.click('[data-action="open-arena"]')
    await mobile.waitForSelector('[data-arena-panel][data-enabled="true"]', { timeout: 30000 })
    await c.sleep(300)
    const ov = await mc.overflow('[data-arena-panel]')
    mc.check('390px arena panel, buttons and rows do not overflow horizontally',
      ov.docScrollWidth <= 390 && ov.panel.left >= 0 && ov.panel.right <= 391 && ov.offenders.length === 0, ov)
    await mobile.screenshot({ path: `${outDir}/p0-4-arena-390.png` })
    await mobile.close()
    if (mc.ctx.failed) c.ctx.failed = true
    c.ctx.mobileOverflow = ov
  } catch (error) {
    c.ctx.fatal = String(error.stack ?? error)
    c.check('scenario completed without fatal exception', false, c.ctx.fatal)
    await page.screenshot({ path: `${outDir}/p0-4-failure.png` }).catch(() => {})
  } finally {
    overall.scenarios.arena = c.ctx
    await page.close()
  }
}

try {
  if (shouldRun('living')) await scenarioLiving()
  if (shouldRun('forge')) await scenarioForge()
  if (shouldRun('ecosystem')) await scenarioEcosystem()
  if (shouldRun('arena')) await scenarioArena()
} finally {
  writeFileSync(`${outDir}/p0-ui-report${only === 'all' ? '' : '-' + only}.json`, JSON.stringify(overall, null, 2), 'utf-8')
  await browser.close().catch(() => {})
  vite.kill('SIGTERM')
  server.close()
}

const failedScenarios = Object.values(overall.scenarios).filter(s => s.failed || s.fatal)
if (failedScenarios.length) {
  console.error('UI probe failed:', JSON.stringify(failedScenarios.map(s => ({ name: s.name, fatal: s.fatal, failedChecks: s.checks.filter(c => !c.ok), pageErrors: s.pageErrors.slice(0, 5) })), null, 2))
  process.exit(1)
}
console.log('UI probe passed:', JSON.stringify(Object.fromEntries(Object.entries(overall.scenarios).map(([k, s]) => [k, { checks: s.checks.length, pageErrors: s.pageErrors.length }]))))

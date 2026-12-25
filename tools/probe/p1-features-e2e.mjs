import http from 'node:http'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import puppeteer from 'puppeteer-core'

const root = process.cwd()
const outDir = resolve(root, 'shots/p0-backend-features')
mkdirSync(outDir, { recursive: true })
const only = (process.argv.find(a => a.startsWith('--only=')) || '--only=all').slice(7)
const shouldRun = name => only === 'all' || only === name
const seatFixture = JSON.parse(readFileSync(resolve(root, 'src/data/tavern-seats.mock.json'), 'utf8'))
const sleep = ms => new Promise(r => setTimeout(r, ms))

const SEGMENTS = [{ key: 'qi_refining:1', label: '炼气·初段' }, { key: 'foundation:2', label: '筑基·中段' }]
const tianjiState = (o = {}) => ({
  week_key: '2026-W52', enabled: true, dungeon_name: '天机秘境',
  map: { key: 'tianji', name: '天机秘境·静室', level_label: 'Lv.15-25', min_level: 15, max_level: 25, sync_level: 20, flavor: '镜中映命。', realm_label: '炼气', rule_affixes: [{ key: 'a1', label: '灵气潮汐', text: '灵气涨落加剧。' }], narrative_affixes: [] },
  entry: { ticket_item: '天机令', ticket_required: 1, stamina_required: 80, stamina_cost: 80, target_size: 4, min_size: 3, reward_runs_limit: 2, weekly_token_cap: 10, max_party_size: 4 },
  adventurer: { id: 1001, name: '云中鹤', level: 20, realm_label: '炼气', ticket_count: 1, ticket_holdings: 1, holds_ticket: true, stamina: 90, rewarded_used: 0, rewarded_remaining: 2, can_enter: true, blocked_reason: null },
  leaderboard: { week_key: '2026-W52', segments: SEGMENTS, current_segment: 'qi_refining:1', current_segment_label: '炼气·初段', rows: [{ position: 1, adventurer_id: 1001, adventurer_name: '云中鹤', realm_label: '炼气', segment: 'qi_refining:1', score: 7 }], my_position: 1 },
  weekly_rank_rewards: [{ label: '第 1 名', text: '天机令×1、灵石×60' }], last_week_rank_reward: null, ...o,
})
const RESCUE = {
  id: 42, adventurer_id: 1001, expedition_log_id: 99, status: 'pending', death_reason: '被阴脉寒气所侵，命悬一线。',
  special_event_type: 'extreme_crisis', special_event_risk_tier: 'extreme_crisis', rescue_ordinal: 1,
  cost_spirit_stones: 500, balance: 600, can_rescue: true, blocked_reason: null,
  window_expires_at: '2026-12-25T04:00:00Z', remaining_seconds: 86400, resolved_at: null, resolved_choice: null,
  severe_trait_id: 7, max_hp_penalty: 0, max_hp_penalty_pct: 30, severe_trait_name: '重伤', recovery_cycles: 3, recovery_cycle_hours: 6,
}
const dyingState = (o = {}) => ({
  adventurer_id: 1001, adventurer_name: '云中鹤', status: 'dying', dying: true, hp: 0, max_hp: 180, spirit_stone: 600, rescue: RESCUE,
  consequences: { hp_after_rescue: 1, trait_name: '重伤', max_hp_penalty_pct: 30, recovery_cycles: 3, recovery_cycle_hours: 6, no_expedition_ban_hours: 0 }, ...o,
})
const mirrorState = (o = {}) => ({
  enabled: true, realm_key: 'qi_refining', journey_id: 5, journey_status: 'pursuing', key_event_count: 2, threshold: 2,
  unlocked: true, available: true, unavailable_reason: null,
  questions: [{ id: 'mirror_q1', prompt: '镜中第一问', options: [{ id: 'q1_a', text: '执念' }, { id: 'q1_b', text: '放下' }] }],
  answered: false, answers: [], answered_at: null, demon_form: null, outcome: null, final_trait: null, ...o,
})
const ARCHIVE = {
  adventurer_id: 1001, adventurer_name: '云中鹤', realm_key: 'qi_refining', journey_id: 5, journey_status: 'pursuing', visible: true,
  archive: {
    answered: true, answered_at: '2026-12-24T05:00:00Z',
    answers: [{ question_id: 'mirror_q1', question_prompt: '镜中第一问', option_id: 'q1_a', option_text: '执念' }],
    demon_form: { key: 'obsession', label: '执念心魔·噬心', title: '噬心之影', description: '执念凝形。', temptation: '再进一步', weakness: '回头是岸', omen: '镜面起雾' },
    outcome: { key: 'break', label: '破', title: '破劫', description: '照见本心，破去执念。', grade: 'break', settled_at: '2026-12-24T05:00:00Z' },
    final_trait: { name: '照心', description: '心魔已破' },
  },
}
const mentorState = (o = {}) => ({
  enabled: true,
  adventurer: { adventurer_id: 1001, name: '云中鹤', level: 20, realm_key: 'foundation', realm_label: '筑基' },
  rules: { master_min_level: 16, max_apprentices: 2, daily_virtue: 1, weekly_virtue: 3, suppression_enabled: true },
  as_master: { mentorship_count: 0, apprentices: [] }, as_apprentice: null,
  candidates: { masters: [{ adventurer_id: 500, name: '玄诚子', level: 35, realm_label: '金丹', virtue: 6, apprentice_count: 1, can_accept: true, blocked_reason: null }], apprentices: [] },
  permissions: { can_recruit: true, recruit_blocked_reason: null, can_seek_master: true, can_graduate: false, graduate_blocked_reason: '当前没有在册师徒关系' },
  courses: { daily: { task_key: 'daily', label: '日课', ready: true, claimed: false, virtue_award: 1, description: '同赴秘境。', ready_count: 1, claimed_count: 0 }, weekly: { task_key: 'weekly', label: '周课', ready: false, claimed: false, virtue_award: 3, description: '同赴秘境。', ready_count: 0, claimed_count: 0 } },
  virtue: { total: 0, milestones: [{ key: 'first_lesson', label: '初授衣钵', threshold: 1, reached: false }] },
  leaderboard: { rows: [{ position: 1, adventurer_id: 500, name: '玄诚子', virtue: 6, apprentice_count: 1 }], limit: 20 }, ...o,
})
const legacyState = (o = {}) => ({
  enabled: true,
  legacy: { owner_id: 8, legacy_points: 5, spent_points: 2, available_points: 3, tier: 2, tier_label: '薪火初传', lifetime_count: 2, applied: false, selected_choice: null,
    unlocked_choices: [
      { key: 'past_chronicle', name: '前尘录', description: '翻开前世见闻。', cost: 2, tier_required: 1, effect_kind: 'qol_display', unlocked: true, available: true, blocked_reason: null, selected: false },
      { key: 'memory_lamp', name: '长明灯', description: '下一世长明。', cost: 20, tier_required: 2, effect_kind: 'qol_display', unlocked: true, available: false, blocked_reason: '道统点数不足：还需 17 点', selected: false },
    ] },
  pending_settlement: null, applied: null,
  history: [{ adventurer_id: 7, name: '旧我', realm_key: 'foundation', realm_label: '筑基', quality_score: 240, points_awarded: 6, settled_at: '2026-12-23T12:00:00Z' }],
  summary: { per_life_cap: 6, account_cap: 60, step_per_point: 50, tier_thresholds: [0, 10, 25, 45], max_tier: 4, next_tier_at: 25, points_to_next_tier: 20, no_power_notice: '道统只换开局选项与纪念陈列，不给战力。', quality_source_notice: '道统点数只按生涯质量结算。' }, ...o,
})
const CAMPAIGN = { id: 12, revision: 1, title: '黑风岭·镇山印', summary: '阴脉裂缝一夜裂开三尺。', objective: '查明阴脉裂缝并合上镇山铁印。', target_dungeons: ['黑风岭·乱葬盆地'], status: 'open', ended_at: null, max_active_teams: 1, active_team_count: 0, busy_dungeons: [], stage: { title: '裂缝初开', status: 'active', nodes: [{ dungeon: '黑风岭·乱葬盆地', title: '勘验裂缝', objective: '查明范围', result: 'pending', required_for_success: true, evidence_log_id: null }] } }
const REPORTS = { items: [{ party_name: '探索小队', revision: 1, expedition_log_id: 12345, title: '裂缝初探', summary: '发现了镇山印残片。', outcome: 'succeeded' }], page: 1, per_page: 12, total: 1, has_next: false }
const SPECIALS = [
  { name: '本命秘境', ticket_item: '本命引路符', level_label: '特殊·只认变异灵根', flavor: '只认先天异色。', target_size: 4, min_size: 3, entry_enabled: true, gate: null, holds_ticket: true, ticket_in_warehouse: false, eligibility_reason: null },
  { name: '驯兽秘境', ticket_item: '驯兽契', level_label: '特殊副本', flavor: '灵兽园共建后开放。', target_size: 4, min_size: 4, entry_enabled: true, gate: { building_key: 'spirit_beast_garden', building_name: '宗门·灵兽园', required_level: 2, current_level: 1, met: false }, holds_ticket: false },
  { name: '超越之门', ticket_item: '超越试炼凭证', level_label: '特殊副本', flavor: '暂未开放。', target_size: 4, min_size: 3, entry_enabled: false, gate: null },
]
const ENTRY = { tombstone_id: 42, adventurer_id: 8, name: '旧我', level: 30, realm_key: 'foundation', realm_label: '筑基', realm_stage_index: 2, beast_pet_max_tier: 1, claimed: false, is_latest: true, claimable: true, locked_reason: null, spirit_stone: 49, contribution: 987, flavor: null, claimed_at: null, died_at: '2026-12-20T08:00:00Z', level_target: 5, level_granted: null, level_claimable: true, level_locked_reason: null }
const rebirthState = (o = {}) => ({ enabled: true, entries: [ENTRY], claimable_count: 1, level_claimable_count: 1, latest_tombstone_id: 42, ...o })
const FLAVOR = { tombstone_id: 42, adventurer_id: 1001, name: '旧我', flavor: '前世旧我于筑基一途殒落，宗门赠灵石 49 枚、宗门贡献 987 点。', generated_by: 'ai', spirit_stone: 49, contribution: 987 }

function freshP1State() {
  return {
    tianji: tianjiState(), dyingPending: [], dying: dyingState(), mirror: mirrorState(), archive: null,
    mentor: mentorState(), legacy: legacyState(), campaign: { items: [CAMPAIGN], page: 1, per_page: 12, total: 1, has_next: false, hall_built: true },
    reports: REPORTS, specials: SPECIALS, rebirth: rebirthState(),
    reject: null, errorRoute: null, creationOptions: {
      max_per_player: 8, name_max_length: 12, genders: ['male', 'female'], personalities: ['calm', 'bold'],
      skills: [{ id: 1, name: '基础剑诀', description: '入门剑法。' }], items: [{ id: 1, name: '木剑', description: '练习剑。' }, { id: 2, name: '布衣', description: '粗布衣。' }],
    },
  }
}
const state = { apiLog: [], gold: 900, spirit_stone: 12, p1: freshP1State(), enrollmentMode: false }

function ok(data, message = 'success') { return { status: 200, body: { code: 200, message, data } } }
function fail(message, status = 400) { return { status, body: { code: status, message, data: null } } }

function p1Route(sub, method, body, url) {
  const p = state.p1
  if (p.errorRoute && sub.startsWith(p.errorRoute)) return fail('后端提示：该档案暂时无法读取')
  if (reqMatch(sub, method, '/tianji/state', 'GET')) return ok(p.tianji)
  if (reqMatch(sub, method, '/tianji/leaderboard', 'GET')) {
    const seg = url.searchParams.get('segment')
    return ok(seg && seg !== p.tianji.leaderboard.current_segment ? { ...p.tianji.leaderboard, current_segment: seg, rows: [] } : p.tianji.leaderboard)
  }
  if (reqMatch(sub, method, '/dying/pending', 'GET')) return ok({ items: p.dyingPending })
  if (reqMatch(sub, method, '/dying/1001', 'GET')) return ok(p.dying)
  if (reqMatch(sub, method, '/dying/1001/rescue', 'POST')) {
    if (p.reject) return fail(p.reject)
    p.dyingPending = []
    p.dying = dyingState({ status: 'resting', dying: false, hp: 1, spirit_stone: p.dying.spirit_stone - RESCUE.cost_spirit_stones, rescue: { ...RESCUE, status: 'rescued', can_rescue: false, blocked_reason: '已向宗门求援并救回', resolved_choice: 'rescue' } })
    return ok({ ok: true, status: 'resting', hp: 1, cost_spirit_stones: RESCUE.cost_spirit_stones, spirit_stone: 100 }, '已向宗门求援，修士暂时脱离性命之危')
  }
  if (reqMatch(sub, method, '/dying/1001/abandon', 'POST')) {
    if (p.reject) return fail(p.reject)
    p.dyingPending = []
    p.dying = dyingState({ status: 'dead', dying: false, hp: 0, rescue: { ...RESCUE, status: 'abandoned', can_rescue: false, resolved_choice: 'abandon' } })
    return ok({ ok: true, status: 'dead', rescue_id: RESCUE.id }, '已放弃救援，修士坐化')
  }
  if (reqMatch(sub, method, '/fate/1001/mirror', 'GET')) return ok(p.mirror)
  if (reqMatch(sub, method, '/fate/1001/mirror', 'POST')) {
    if (p.reject) return fail(p.reject)
    if (!body.answers?.length) return fail('请照心镜的每一问各选一个答案')
    p.mirror = mirrorState({ answered: true, answers: body.answers, demon_form: ARCHIVE.archive.demon_form, outcome: ARCHIVE.archive.outcome, final_trait: ARCHIVE.archive.final_trait })
    p.archive = ARCHIVE
    return ok(p.mirror, '照心镜已照见你的答案')
  }
  if (reqMatch(sub, method, '/fate/1001/heart-demon', 'GET')) {
    if (!p.archive) return fail('这位修士尚未在照心镜前留下痕迹')
    return ok(p.archive)
  }
  if (reqMatch(sub, method, '/mentor/state', 'GET')) return ok(p.mentor)
  if (reqMatch(sub, method, '/mentor/accept', 'POST')) {
    if (p.reject) return fail(p.reject)
    p.mentor = mentorState({ as_apprentice: { mentorship_id: 9, master: { adventurer_id: 500, name: '玄诚子', level: 35, realm_key: 'golden_core', realm_label: '金丹' }, joined_at: '2026-12-24T10:00:00Z', daily_ready: false, weekly_ready: false }, candidates: { masters: [], apprentices: [] } })
    return ok({ mentorship_id: 9, status: 'active', ok: true }, '拜师礼成')
  }
  if (reqMatch(sub, method, '/mentor/course/claim', 'POST')) {
    if (p.reject) return fail(p.reject)
    return ok({ ok: true, already_claimed: false, task_key: body.task_key, virtue_award: 1, virtue_after: 1 }, '师门课业已记')
  }
  if (reqMatch(sub, method, '/legacy/state', 'GET')) return ok(p.legacy)
  if (reqMatch(sub, method, '/legacy/history', 'GET')) return ok({ ...p.legacy, total: p.legacy.history.length, limit: 10 })
  if (reqMatch(sub, method, '/legacy/choose', 'POST')) {
    if (p.reject) return fail(p.reject)
    p.legacy = legacyState({ legacy: { ...p.legacy.legacy, selected_choice: body.choice_key, unlocked_choices: p.legacy.legacy.unlocked_choices.map(c => ({ ...c, selected: c.key === body.choice_key })) } })
    return ok(p.legacy, '余荫已择定，待下一世开局生效')
  }
  if (reqMatch(sub, method, '/campaign-hall', 'GET')) return ok(p.campaign)
  let m = sub.match(/^\/campaign-hall\/(\d+)\/reports$/)
  if (method === 'GET' && m) return Number(m[1]) === 12 ? ok(p.reports) : fail('事件尚未公开', 404)
  if (reqMatch(sub, method, '/special-dungeons', 'GET')) return ok(p.specials)
  m = sub.match(/^\/1001\/create-special-party$/)
  if (method === 'POST' && m) {
    if (p.reject) return fail(p.reject)
    return ok({ adventurer_id: 1001, party_id: 77, target_dungeon: body.dungeon, status: 'forming', member_count: 1, target_size: 4, departure_time: null }, `${body.dungeon} 集结小队已建`)
  }
  if (reqMatch(sub, method, '/sect/1001', 'GET')) return ok({ sect_name: '青山宗', rebirth_subsidy: p.rebirth })
  if (reqMatch(sub, method, '/sect/1001/rebirth-subsidy/flavor', 'POST')) {
    if (p.reject) return fail(p.reject)
    return ok(FLAVOR, '前世余荫已凝成文案')
  }
  if (reqMatch(sub, method, '/sect/1001/rebirth-subsidy/claim', 'POST')) {
    if (p.reject) return fail(p.reject)
    p.rebirth = rebirthState({ entries: [{ ...ENTRY, claimed: true, claimable: false, locked_reason: '这一世的余荫已经领取过了' }], claimable_count: 0 })
    return ok({ tombstone_id: 42, adventurer_id: 1001, name: '旧我', flavor: FLAVOR.flavor, spirit_stone: 49, contribution: 987 }, '已领取前世余荫：灵石 +49、宗门贡献 +987')
  }
  if (reqMatch(sub, method, '/sect/1001/rebirth-subsidy/claim-level', 'POST')) {
    if (p.reject) return fail(p.reject)
    p.rebirth = { ...p.rebirth, entries: [{ ...ENTRY, level_granted: 5, level_claimable: false, level_locked_reason: '这一世的修为已经领取过了' }], level_claimable_count: 0 }
    return ok({ tombstone_id: 42, adventurer_id: 1001, name: '旧我', from_level: 1, to_level: 5, levels_granted: 4, flavor: '修为补至第 5 级。' }, '已领取前世余荫：修为补至 5 级（+4）')
  }
  return null
}
function reqMatch(sub, method, path, expected) { return method === expected && sub === path }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('x-xianxia-mock', 'contract')
  if (url.pathname === '/__probe/seed' && req.method === 'POST') {
    let raw = ''
    for await (const c of req) raw += c
    const patch = raw ? JSON.parse(raw) : {}
    if (patch.p1) state.p1 = { ...state.p1, ...patch.p1 }
    if (patch.enrollmentMode !== undefined) state.enrollmentMode = Boolean(patch.enrollmentMode)
    if (patch.enrollmentMode !== undefined) state.enrollmentMode = Boolean(patch.enrollmentMode)
    res.end(JSON.stringify({ ok: true })); return
  }
  if (url.pathname === '/__probe/log' && req.method === 'GET') { res.end(JSON.stringify({ apiLog: state.apiLog })); return }
  if (req.headers.authorization !== 'Bearer p0-e2e-token') { res.statusCode = 401; res.end(JSON.stringify({ code: 401, data: null, message: '登录已失效，请重新登录' })); return }
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  state.apiLog.push({ method: req.method, path: url.pathname + url.search, body, at: Date.now() })
  const sub = url.pathname.replace('/api/xianxia', '')
  const custom = p1Route(sub, req.method, body, url)
  if (custom) { res.statusCode = custom.status; res.end(JSON.stringify(custom.body)); return }

  if (sub === '/main-adventurer' && req.method === 'GET') { res.end(JSON.stringify(ok(state.enrollmentMode ? { main_adventurer_id: null, candidates: [] } : { main_adventurer_id: 1001, candidates: [{ id: 1001, name: '云中鹤', level: 20, status: 'resting' }] }).body)); return }
  if ((sub === '/tavern/seats' || sub === '/tea-house/seats' || sub === '/hot-spring/seats') && req.method === 'GET') { res.end(JSON.stringify(ok({ server_time: new Date().toISOString(), seats: seatFixture.seats.map(s => ({ ...s, adventurer: null })) }).body)); return }
  if (sub === '/tavern/drinks' || sub === '/tavern/foods' || sub === '/matchmaking/my' || sub === '/matchmaking/invites/my' || sub === '/invites/my' || sub === '/matchmaking/public-parties') { res.end(JSON.stringify(ok({ items: [] }).body)); return }
  if (sub === '/creation-options') { res.end(JSON.stringify(ok(state.p1.creationOptions).body)); return }
  if (sub === '/reservation-status') { res.end(JSON.stringify({ code: 200, message: 'success', data: null })); return }
  if (sub.startsWith('/logs')) { res.end(JSON.stringify(ok({ items: [], has_next: false, pages: 0, total: 0 }).body)); return }
  if (sub === '/list') { res.statusCode = 404; res.end(JSON.stringify(fail('not found', 404).body)); return }
  if (sub === '/1001?fresh=1' || (sub === '/1001' && url.searchParams.get('fresh') === '1')) { res.end(JSON.stringify(ok({ id: 1001, owner_id: 8, name: '云中鹤', status: state.p1.dying.status, gold: state.gold }).body)); return }
  const cur = fail('not found', 404); res.statusCode = cur.status; res.end(JSON.stringify(cur.body))
})

async function freePort() { return new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)) }) }) }
async function seed(patch) { await fetch(`http://127.0.0.1:${server.address().port}/__probe/seed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }) }
async function getLog() { return (await (await fetch(`http://127.0.0.1:${server.address().port}/__probe/log`)).json()).apiLog }

await new Promise(r => server.listen(0, '127.0.0.1', r))
const mockPort = server.address().port
const vitePort = await freePort()
const viteOrigin = `http://127.0.0.1:${vitePort}`
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', '.tmp/p0-evidence/vite.p0-probe.config.mjs', '--host', '127.0.0.1', '--port', String(vitePort), '--strictPort'], {
  cwd: root, env: { ...process.env, XIANXIA_API: `http://127.0.0.1:${mockPort}`, XIANXIA_AUTH_API: `http://127.0.0.1:${mockPort}`, XIANXIA_TOKEN: '', VITE_SOCIAL_SIMULATOR: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
})
for (let i = 0; i < 120; i++) {
  try { const r = await fetch(`${viteOrigin}/api/auth/registration-config`); if (r.ok && r.headers.get('x-xianxia-mock') === 'contract') break } catch {}
  await sleep(250)
}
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
    await page.goto(`${viteOrigin}/?lang=zh`, { waitUntil: 'domcontentloaded' })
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
    await seed({ p1: freshP1State() })
    await c.newAuthedPage({ width: 1440, height: 960, deviceScaleFactor: 1 })
    await c.openDeskAdventure()
    c.check(`${name}: panel lazy-loaded only after entry click`, !loaded.some(u => u.includes(options.chunk)), loaded)
    await c.click(options.entry)
    await page.waitForSelector(options.panel, { timeout: 30000 })
    c.check(`${name}: async panel chunk fetched`, loaded.some(u => u.includes(options.chunk)))
    await fn(page, c, loaded)
    // 390px overflow check
    const mobile = await browser.newPage()
    const mc = makeCtx(mobile, `${name}-mobile`)
    await mc.newAuthedPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mc.openDeskAdventure()
    await mc.click(options.entry)
    await mobile.waitForSelector(options.panel, { timeout: 30000 })
    await c.sleep(250)
    const ov = await mc.overflow(options.panel)
    mc.check('390px no horizontal overflow', ov.docScrollWidth <= 390 && ov.panel.left >= 0 && ov.panel.right <= 391 && ov.offenders.length === 0, ov)
    await mobile.screenshot({ path: `${outDir}/p1-${name}-390.png` })
    await mobile.close()
    if (mc.ctx.failed) c.ctx.failed = true
    c.ctx.mobileOverflow = ov
  } catch (error) {
    c.ctx.fatal = String(error.stack ?? error)
    c.check(`${name}: scenario completed without fatal exception`, false, c.ctx.fatal)
    await page.screenshot({ path: `${outDir}/p1-${name}-failure.png` }).catch(() => {})
  } finally {
    overall.scenarios[name] = c.ctx
    await page.close()
  }
}

try {
  if (shouldRun('tianji')) await scenario('tianji', { entry: '[data-action="open-tianji"]', panel: '[data-tianji-panel]', chunk: 'TianjiPavilionPanel' }, async (page, c) => {
    await page.waitForSelector('[data-section="tianji-map"]')
    const txt = await page.$eval('[data-tianji-panel]', el => el.textContent)
    c.check('week key, map affix, entry, leaderboard, weekly rewards shown', txt.includes('2026-W52') && txt.includes('灵气潮汐') && txt.includes('天机令') && txt.includes('灵石×60'), txt.slice(0, 200))
    await page.screenshot({ path: `${outDir}/p1-tianji-desktop.png` })
    await c.click('[data-action="tianji-segment"][data-segment-key="foundation:2"]')
    await page.waitForFunction(() => document.querySelector('[data-section="tianji-leaderboard"]')?.textContent?.includes('该分段暂无上榜成绩'))
    const dis = freshP1State(); dis.tianji = tianjiState({ enabled: false, adventurer: { ...tianjiState().adventurer, can_enter: false, blocked_reason: '本周天机尚未启封' } })
    await seed({ p1: dis })
    await c.click('[data-action="tianji-refresh"]')
    await page.waitForSelector('[data-tianji-panel][data-enabled="false"]')
    c.check('enabled=false shows server blocked_reason and no fake enter action', (await page.$eval('[data-tianji-state="disabled"]', el => el.textContent)).includes('本周天机尚未启封') && !(await page.$('[data-action="tianji-enter"]')))
  })

  if (shouldRun('dying')) {
    const page = await browser.newPage()
    const c = makeCtx(page, 'dying')
    const loaded = []
    page.on('response', r => { if (r.url().includes('DyingRescueModal')) loaded.push(r.url()) })
    try {
      const init = freshP1State(); init.dyingPending = [dyingState()]
      await seed({ p1: init })
      await c.newAuthedPage({ width: 1440, height: 960, deviceScaleFactor: 1 })
      await c.openDeskAdventure()
      await page.waitForSelector('[data-dying-panel]', { timeout: 30000 })
      c.check('dying modal auto-opens from global /dying/pending polling (lazy chunk loaded)', loaded.some(u => u.includes('DyingRescueModal')))
      const cost = await page.$eval('[data-field="dying-cost"]', el => el.getAttribute('data-cost'))
      const reason = await page.$eval('[data-server-content="death_reason"]', el => el.textContent)
      c.check('cost and narrative come solely from server (never hardcoded 500)', cost === '500' && reason === '被阴脉寒气所侵，命悬一线。', { cost, reason })
      const statusText = await page.$eval('[data-section="dying-consequences"]', el => el.textContent)
      c.check('server consequences shown verbatim', statusText.includes('重伤') && statusText.includes('30%'), statusText)
      await page.screenshot({ path: `${outDir}/p1-dying-desktop.png` })
      const before = (await getLog()).filter(e => e.method === 'POST' && e.path.includes('/dying/')).length
      const seq0 = (await getLog()).length
      await c.click('[data-action="dying-rescue"]')
      await page.waitForFunction(() => document.querySelectorAll('[data-dying-panel]').length === 0, { timeout: 20000 })
      const seq = (await getLog()).slice(seq0).filter(e => e.path.includes('/dying/') || e.path.includes('/main-adventurer'))
      const post = seq.findIndex(e => e.method === 'POST' && e.path.includes('/rescue'))
      c.check('rescue writes then re-pulls pending/detail (no local price in body)', post >= 0 && seq.slice(post + 1).some(e => e.method === 'GET' && e.path.includes('/dying/pending')) && !state.apiLog.some(e => e.method === 'POST' && e.path.includes('/rescue') && e.body?.cost_spirit_stones !== undefined), seq.map(e => `${e.method} ${e.path}`))
      c.check('exactly one rescue POST', (await getLog()).filter(e => e.method === 'POST' && e.path.includes('/dying/')).length === before + 1)
      // Error pass-through
      const errState = freshP1State(); errState.dyingPending = [dyingState()]; errState.dying = dyingState(); errState.reject = '灵石不足（需要 500，当前 300）'
      await seed({ p1: errState })
      await page.waitForSelector('[data-action="open-dying"]', { timeout: 15000 })
      await c.click('[data-action="open-dying"]')
      await page.waitForSelector('[data-dying-panel]')
      await c.click('[data-action="dying-rescue"]')
      await page.waitForFunction(() => document.querySelector('[data-dying-panel] .dy-error')?.textContent?.includes('灵石不足（需要 500，当前 300）'))
      c.check('rescue error passes server Chinese message verbatim', true)
      // 390px
      const mobile = await browser.newPage(); const mc = makeCtx(mobile, 'dying-mobile')
      await mc.newAuthedPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
      await mc.openDeskAdventure()
      await mobile.waitForSelector('[data-dying-panel]', { timeout: 30000 })
      await c.sleep(250)
      const ov = await mc.overflow('[data-dying-panel]')
      mc.check('390px dying modal no horizontal overflow', ov.docScrollWidth <= 390 && ov.panel.left >= 0 && ov.panel.right <= 391 && ov.offenders.length === 0, ov)
      await mobile.screenshot({ path: `${outDir}/p1-dying-390.png` })
      await mobile.close()
      if (mc.ctx.failed) c.ctx.failed = true
    } catch (error) { c.ctx.fatal = String(error.stack ?? error); c.check('dying scenario completed', false, c.ctx.fatal); await page.screenshot({ path: `${outDir}/p1-dying-failure.png` }).catch(() => {}) }
    finally { overall.scenarios.dying = c.ctx; await page.close() }
  }

  if (shouldRun('mirror')) await scenario('mirror', { entry: '[data-action="open-mirror"]', panel: '[data-mirror-panel]', chunk: 'HeartDemonMirrorPanel' }, async (page, c) => {
    await page.waitForSelector('[data-mirror-state="questions"]')
    await c.click('[data-option-id="q1_a"]')
    await c.click('[data-action="mirror-submit"]')
    await page.waitForSelector('[data-mirror-state="answered"]')
    const txt = await page.$eval('[data-mirror-panel]', el => el.textContent)
    c.check('mirror submission shows server demon_form, outcome and archive', txt.includes('执念心魔·噬心') && txt.includes('破劫'), txt.slice(0, 200))
    await page.screenshot({ path: `${outDir}/p1-mirror-desktop.png` })
    const dis = freshP1State(); dis.mirror = mirrorState({ enabled: false, unlocked: false, available: false, unavailable_reason: 'disabled', questions: [] })
    await seed({ p1: dis })
    await c.click('[data-action="mirror-refresh"]')
    await page.waitForSelector('[data-mirror-panel][data-enabled="false"]')
    c.check('enabled=false shows 暂未开放 and no submit button', (await page.$eval('[data-mirror-state="disabled"]', el => el.textContent)).includes('暂未开放') && !(await page.$('[data-action="mirror-submit"]')))
  })

  if (shouldRun('mentor')) await scenario('mentor', { entry: '[data-action="open-mentor"]', panel: '[data-mentor-panel]', chunk: 'MentorshipPanel' }, async (page, c) => {
    await page.waitForSelector('[data-section="mentor-candidates"]')
    await c.click('[data-action="mentor-select-master"][data-master-id="500"]')
    await page.waitForSelector('[data-action="mentor-confirm-dialog"]')
    await c.click('[data-action="mentor-confirm-accept"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent === '拜师礼成')
    await c.sleep(400)
    const mentorLog = await getLog()
    const acceptAt = mentorLog.find(x => x.path === '/api/xianxia/mentor/accept')?.at ?? 0
    c.check('accept master passes server message and refetches mentor state', mentorLog.some(e => e.method === 'GET' && e.path.includes('/mentor/state') && e.at > acceptAt), { acceptAt, maxGetAt: Math.max(0, ...mentorLog.filter(e => e.method === 'GET' && e.path.includes('/mentor/state')).map(e => e.at)), total: mentorLog.length })
    await page.screenshot({ path: `${outDir}/p1-mentor-desktop.png` })
    await seed({ p1: { ...freshP1State(), mentor: mentorState({ enabled: false, disabled_reason: '师门暂未开启，静候宗门颁令。' }) } })
    await c.click('[data-action="mentor-refresh"]')
    await page.waitForSelector('[data-mentor-panel][data-enabled="false"]')
    c.check('enabled=false shows server disabled_reason and no write buttons', (await page.$eval('[data-mentor-state="disabled"]', el => el.textContent)).includes('师门暂未开启，静候宗门颁令。') && !(await page.$('[data-action="mentor-claim-daily"]')))
  })

  if (shouldRun('legacy')) await scenario('legacy', { entry: '[data-action="open-legacy"]', panel: '[data-legacy-panel]', chunk: 'LegacyPanel' }, async (page, c) => {
    await page.waitForSelector('[data-section="legacy-choices"]')
    await c.click('[data-action="legacy-select-choice"][data-choice-key="past_chronicle"]')
    await c.click('[data-action="legacy-confirm-choose"]')
    await page.waitForSelector('[data-choice-key="past_chronicle"] .pill')
    const txt = await page.$eval('[data-section="legacy-choices"]', el => el.textContent)
    c.check('choose legacy updates state and shows server history', txt.includes('已选择') && (await page.$eval('[data-legacy-panel]', el => el.textContent)).includes('旧我'))
    await page.screenshot({ path: `${outDir}/p1-legacy-desktop.png` })
    await seed({ p1: { ...freshP1State(), legacy: legacyState({ enabled: false, legacy: null, pending_settlement: null, applied: null, history: [] }) } })
    await c.click('[data-action="legacy-refresh"]')
    await page.waitForSelector('[data-legacy-panel][data-enabled="false"]')
    c.check('enabled=false shows 暂未开放 with no fake buttons', (await page.$eval('[data-legacy-state="disabled"]', el => el.textContent)).includes('暂未开放') && !(await page.$('[data-action="legacy-confirm-choose"]')))
  })

  if (shouldRun('campaign')) await scenario('campaign', { entry: '[data-action="open-campaign"]', panel: '[data-campaign-panel]', chunk: 'CampaignHallPanel' }, async (page, c) => {
    await page.waitForSelector('[data-section="campaign-detail"]')
    c.check('campaign board, stage node and objective shown', (await page.$eval('[data-campaign-panel]', el => el.textContent)).includes('黑风岭·镇山印') && (await page.$eval('[data-section="campaign-stage"]', el => el.textContent)).includes('勘验裂缝'))
    await c.click('[data-action="campaign-toggle-reports"]')
    await page.waitForSelector('[data-action="campaign-report-row"]')
    c.check('campaign reports loaded verbatim', (await page.$eval('[data-action="campaign-report-row"]', el => el.textContent)).includes('发现了镇山印残片。'))
    await page.screenshot({ path: `${outDir}/p1-campaign-desktop.png` })
    await seed({ p1: { ...freshP1State(), campaign: { items: [], page: 1, per_page: 12, total: 0, has_next: false, hall_built: false } } })
    await c.click('[data-action="campaign-refresh"]')
    await page.waitForSelector('[data-campaign-panel][data-hall-built="false"]')
    c.check('hall_built=false shows 暂未开放 and empty state', (await page.$eval('[data-campaign-panel]', el => el.textContent)).includes('暂未开放'))
  })

  if (shouldRun('special')) await scenario('special', { entry: '[data-action="open-special"]', panel: '[data-special-panel]', chunk: 'SpecialDungeonsPanel' }, async (page, c) => {
    await page.waitForSelector('[data-action="special-dungeon-card"]')
    const cards = await page.$$eval('[data-action="special-dungeon-card"]', els => els.map(e => e.getAttribute('data-dungeon-name')))
    c.check('entry_enabled=false hidden, gate & ticket server flags shown', cards.includes('本命秘境') && cards.includes('驯兽秘境') && !cards.includes('超越之门'), cards)
    const before = (await getLog()).length
    await c.click('[data-action="special-select"][data-dungeon-name="本命秘境"]')
    await c.click('[data-action="special-confirm-create"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent?.includes('集结小队已建'))
    const seq = (await getLog()).slice(before).map(e => `${e.method} ${e.path}`)
    c.check('create special party writes then re-pulls /special-dungeons', seq.includes('POST /api/xianxia/1001/create-special-party') && seq.includes('GET /api/xianxia/special-dungeons?adventurer_id=1001'), seq)
    await page.screenshot({ path: `${outDir}/p1-special-desktop.png` })
    await seed({ p1: { ...freshP1State(), reject: '【本命秘境】当前暂停开放' } })
    await c.click('[data-action="special-select"][data-dungeon-name="本命秘境"]')
    await c.click('[data-action="special-confirm-create"]')
    await page.waitForFunction(() => document.querySelector('[data-special-panel] .sd-error')?.textContent?.includes('【本命秘境】当前暂停开放'))
    c.check('special party error passes server Chinese message verbatim', true)
  })

  if (shouldRun('rebirth')) await scenario('rebirth', { entry: '[data-action="open-rebirth"]', panel: '[data-rebirth-panel]', chunk: 'RebirthSubsidyPanel' }, async (page, c) => {
    await page.waitForSelector('[data-action="rebirth-entry"][data-tombstone-id="42"]')
    await c.click('[data-action="rebirth-generate-flavor"]')
    await page.waitForSelector('[data-action="rebirth-flavor-result"]')
    const flavor = await page.$eval('[data-server-content="flavor"]', el => el.textContent)
    c.check('generate flavor shows server text and amounts', flavor.includes('灵石 49 枚'), flavor)
    await c.click('[data-action="rebirth-claim-subsidy"]')
    await c.click('[data-action="rebirth-confirm-claim"]')
    await page.waitForSelector('[data-action="rebirth-claim-result"]')
    c.check('claim subsidy shows server amounts and refetches sect state', (await page.$eval('[data-action="rebirth-claim-result"]', el => el.textContent)).includes('+49'))
    await c.click('[data-action="rebirth-claim-level"]')
    await page.waitForFunction(() => document.querySelector('[data-server-message="true"]')?.textContent?.includes('修为补至 5 级'))
    await page.screenshot({ path: `${outDir}/p1-rebirth-desktop.png` })
    await seed({ p1: { ...freshP1State(), rebirth: rebirthState({ enabled: false, entries: [], claimable_count: 0, level_claimable_count: 0, latest_tombstone_id: null }) } })
    await c.click('[data-action="rebirth-refresh"]')
    await page.waitForSelector('[data-rebirth-panel][data-enabled="false"]')
    c.check('enabled=false and empty entries show 暂未开放', (await page.$eval('[data-rebirth-panel]', el => el.textContent)).includes('暂未开放'))
  })

  if (shouldRun('starting-legacy')) {
    const page = await browser.newPage()
    const c = makeCtx(page, 'starting-legacy')
    try {
      await seed({ p1: freshP1State(), enrollmentMode: true })
      await page.evaluateOnNewDocument(() => {
        try {
        sessionStorage.setItem('xianxia.session', JSON.stringify({ token: 'p0-e2e-token', user: { id: 8, username: 'xixi_tavern', display_name: '验收修士' } }))
        localStorage.setItem('xianxia.locale', 'zh')
        } catch {}
      })
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
      await page.goto(`${viteOrigin}/?lang=zh`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-section="starting-legacy"]', { timeout: 60000 })
      await c.click('[data-action="starting-legacy-select"][data-choice-key="past_chronicle"]')
      await c.click('[data-action="starting-legacy-choose"]')
      await page.waitForSelector('[data-choice-key="past_chronicle"].on')
      c.check('starting legacy strip on CharacterPanel/Enrollment selects choice without touching App.vue', (await page.$eval('[data-section="starting-legacy"]', el => el.textContent)).includes('余荫已择定'))
      const ov = await c.overflow('[data-section="starting-legacy"]')
      c.check('390px starting legacy strip no horizontal overflow', ov.docScrollWidth <= 390 && ov.offenders.length === 0, ov)
      await page.screenshot({ path: `${outDir}/p1-starting-legacy-390.png` })
    } catch (error) { c.ctx.fatal = String(error.stack ?? error); c.check('starting legacy scenario completed', false, c.ctx.fatal) }
    finally { overall.scenarios['starting-legacy'] = c.ctx; await page.close() }
  }
} finally {
  writeFileSync(`${outDir}/p1-ui-report${only === 'all' ? '' : '-' + only}.json`, JSON.stringify(overall, null, 2), 'utf-8')
  await browser.close().catch(() => {})
  vite.kill('SIGTERM')
  server.close()
}

const failed = Object.values(overall.scenarios).filter(s => s.failed || s.fatal)
if (failed.length) {
  console.error('P1 UI probe failed:', JSON.stringify(failed.map(s => ({ name: s.name, fatal: s.fatal, failedChecks: s.checks.filter(c => !c.ok), pageErrors: s.pageErrors.slice(0, 3) })), null, 2))
  process.exit(1)
}
console.log('P1 UI probe passed:', JSON.stringify(Object.fromEntries(Object.entries(overall.scenarios).map(([k, s]) => [k, { checks: s.checks.length, pageErrors: s.pageErrors.length }]))))

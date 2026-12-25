// 出发时冻结真实名单。一支匹配队伍只有一份日志、一次结算。
import { GameError, selected, deposit, sand } from './characters.mjs'
import { settleCommissionForAdventure } from './commissions.mjs'
import { iso, owns, player } from './world.mjs'

const EVENTS = (hero, dungeon) => [
  `${hero.name}独自离了酒馆，沿山路向${dungeon}而去。林间风声渐紧，远处传来断续的兽鸣。`,
  `行至半途，忽见山石后伏着一头受惊的精怪。${hero.name}凝神避过扑击，反手还了一剑，逼得它退入密林。`,
  `循着溪声又走一程，雾中隐有古阵残痕。他收好沿途拾到的灵砂，确认日头西斜后转身踏上归路。`,
]
const RESULT = (hero, dungeon) => `${hero.name}自${dungeon}平安归来，衣袖沾着山雾与草屑。此行收获灵砂一份，并已记下沿途所见。`

function narration(heroes, dungeon) {
  const [leader, partner] = heroes
  if (!partner) return { events: EVENTS(leader, dungeon), summary: RESULT(leader, dungeon) }
  const friends = heroes.map(h => h.name).join('、')
  return {
    events: [
      `${friends}在酒馆门前碰面，结伴前往${dungeon}。`,
      `山雾渐浓，${leader.name}发现溪边的足印，${partner.name}循声探路，众人绕过了藏在林间的精怪。`,
      '暮色初合，伙伴们分好溪畔拾得的灵砂，沿着来时留下的路标回到酒馆。',
    ],
    summary: `${friends}从${dungeon}平安归来，各得灵砂一份。`,
  }
}

export function dispatch(world, tickets, at) {
  const leader = tickets[0]
  const memberIds = tickets.flatMap(t => t.memberIds)
  const heroes = memberIds.map(id => player(world, id).hero)
  for (const hero of heroes) hero.status = 'exploring'
  for (const t of tickets) t.status = 'dispatched'
  world.logs.push({
    id: world.next.log++, threadId: leader.threadId, memberIds, members: heroes.map(h => h.name),
    partyName: `${heroes[0].name}的小队`, targetDungeon: leader.targetDungeon,
    status: 'generating', createdAt: iso(at), updatedAt: iso(at), result_summary: '',
    fullLog: { status: 'generating', events: [], summary: '队伍正在赶往目标地牢……', departure_msg: '酒馆的大门在身后合拢，一行人踏入山雾。', member_updates: [] },
  })
}

function settle(world, { state, hero }, log) {
  const hpBefore = hero.hp
  hero.hp = Math.max(1, hero.hp - 8)
  hero.gold += 18
  hero.spirit_stone += 2
  deposit(world, hero, sand, 1)
  hero.status = 'resting'
  settleCommissionForAdventure(state, hero, log.targetDungeon, log.id)
  return {
    id: hero.id, name: hero.name, is_dead: false, hp_before: hpBefore, hp_change: hero.hp - hpBefore,
    remaining_hp: hero.hp, max_hp: hero.max_hp, gold_change: 18, spirit_stone_change: 2, score: 36,
    used_skills: [hero.skills[0]?.name].filter(Boolean), new_traits: [], new_skills: [],
    new_equipments: { [sand.name]: { rarity: sand.rarity, quantity: 1 } },
  }
}

export function progressLogs(world, now) {
  let changed = false
  for (const log of world.logs) {
    const started = Date.parse(log.createdAt)
    if (log.status === 'completed' || now < started + 220) continue
    const done = now >= started + 570
    if (!done && log.status === 'in_progress') continue
    const members = log.memberIds.map(id => player(world, id))
    const { events, summary } = narration(members.map(m => m.hero), log.targetDungeon)
    changed = true
    log.status = done ? 'completed' : 'in_progress'
    log.updatedAt = iso(started + (done ? 570 : 220))
    if (!done) {
      log.fullLog = { status: log.status, events: events.slice(0, 2), summary: '探险正在进行中...', member_updates: [] }
      continue
    }
    log.result_summary = summary
    log.fullLog = {
      status: log.status, events, summary, member_updates: members.map(m => settle(world, m, log)),
      run_notices: [{ kind: 'return', text: '队伍已平安返回酒馆。' }],
    }
  }
  return changed
}

function summaryOf(log, state, heroId = selected(state)?.id) {
  const mine = log.memberIds.filter(id => owns(state, id))
  return {
    id: log.id, status: log.status, created_at: log.createdAt, updated_at: log.updatedAt,
    party_name: log.partyName, target_dungeon: log.targetDungeon, temporary_location_name: null,
    result_summary: log.result_summary, adventurer_id: mine.includes(heroId) ? heroId : mine[0],
    adventurer_ids: log.memberIds, member_ids: log.memberIds, members: log.members, special_event_theme: null, is_favorited: false,
  }
}

export function logsPage(world, state, query) {
  const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1)
  const perPage = Math.min(100, Math.max(1, parseInt(query.get('per_page') || '10', 10) || 10))
  const advParam = query.get('adventurer_id')
  const advId = advParam != null && /^\d+$/.test(advParam) ? Number(advParam) : null
  const status = query.get('status')
  const search = (query.get('search') || '').trim().toLowerCase()
  const excludeFailed = ['1', 'true', 'yes'].includes(query.get('exclude_failed') || '')
  let rows = world.logs.filter(log => log.memberIds.some(id => owns(state, id) && (advParam == null || id === advId)))
  if (status) rows = rows.filter(log => log.status === status)
  else if (excludeFailed) rows = rows.filter(log => log.status !== 'failed')
  if (search) rows = rows.filter(log => [log.partyName, log.targetDungeon, log.result_summary].some(v => (v || '').toLowerCase().includes(search)))
  rows = rows.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
  const total = rows.length
  const items = rows.slice((page - 1) * perPage, page * perPage).map(log => summaryOf(log, state, advId))
  return { items, page, per_page: perPage, total, pages: Math.ceil(total / perPage), has_next: page * perPage < total, has_prev: page > 1 }
}

export function logDetail(world, state, logId) {
  const log = world.logs.find(l => l.id === logId && l.memberIds.some(id => owns(state, id)))
  if (!log) throw new GameError('日志不存在', 404)
  return { ...summaryOf(log, state), full_log: log.fullLog, relationship_changes: [], thread_id: log.threadId, like_info: likeInfo(world, state, log) }
}

function likeInfo(world, state, log) {
  const info = { can_like: false, reason: '', from_adventurer_id: null, liked_adventurer_id: null, liked_adventurer_name: null, candidates: [] }
  if (log.status !== 'completed') return { ...info, reason: '探险结算完成后才能点赞' }
  const mine = log.memberIds.filter(id => owns(state, id)).sort((a, b) => a - b)
  const prior = log.likes?.find(like => mine.includes(like.from))
  const from = prior?.from ?? mine.find(id => world.logs.findLast(l => l.status === 'completed' && l.memberIds.includes(id))?.id === log.id)
  if (!from) return { ...info, reason: '只能给上一把探险的队友点赞' }
  info.from_adventurer_id = from
  info.candidates = log.memberIds.filter(id => id !== from).sort((a, b) => a - b).map(id => {
    const { name, praise_count = 0 } = player(world, id).hero
    return { id, name, praise_count }
  })
  if (prior) {
    info.liked_adventurer_id = prior.to
    info.liked_adventurer_name = player(world, prior.to).hero.name
    info.reason = '你已经给本次探险的队友点过赞'
  } else if (info.candidates.length) info.can_like = true
  else info.reason = '没有可点赞的队友'
  return info
}

export function likeLog(world, state, logId, to) {
  const { like_info: info } = logDetail(world, state, logId)
  if (!info.can_like) throw new GameError(info.reason)
  if (!info.candidates.some(c => c.id === to)) throw new GameError('只能给本次探险的队友点赞')
  const log = world.logs.find(l => l.id === logId)
  log.likes ??= []
  log.likes.push({ from: info.from_adventurer_id, to })
  const { hero } = player(world, to)
  hero.praise_count = (hero.praise_count ?? 0) + 1
  return { message: '点赞成功', log: logDetail(world, state, logId) }
}

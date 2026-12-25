// 对齐修仙包 matchmaking service。普通招募的出发人数在隔离服设为 2；不造人补位。
import { randomInt } from 'node:crypto'
import { GameError, requireHero, selected } from './characters.mjs'
import { blocked, identity, iso, owns, peer, player } from './world.mjs'
import { dispatch, progressLogs } from './adventures.mjs'

const LIMIT = 6, READY = 2, QUEUE_MS = 1250, DEPART_MS = 1250
const open = t => ['forming', 'queued'].includes(t.status)
const desc = name => DUNGEONS.find(d => d.name === name)?.level_desc ?? null
const rankOf = h => Math.min(6, Math.max(0, Math.floor((h.level - 1) / 2)))
export const DUNGEONS = [
  { name: '青牛镇·野狼沟', rank: 0, level_desc: 'Lv.1-3' },
  { name: '白石镇·黑松林', rank: 1, level_desc: 'Lv.3-5' },
  { name: '黑风岭·乱葬盆地', rank: 2, level_desc: 'Lv.5-7' },
  { name: '河湾集·废弃渡口', rank: 3, level_desc: 'Lv.7-9' },
  { name: '药园·百草圃', rank: 4, level_desc: 'Lv.9-11' },
  { name: '山魈洞', rank: 5, level_desc: 'Lv.11-13' },
  { name: '黑风寨废址', rank: 6, level_desc: 'Lv.13-15' },
]

function availableDungeons(state) {
  const rank = rankOf(requireHero(state))
  return {
    items: DUNGEONS.filter(d => d.rank <= rank).map(d => ({ ...d, living_dungeon_eligible: false })),
    selectable_ranks: Array.from({ length: rank + 1 }, (_, i) => i), living_dungeon_enabled: false,
  }
}

function normalize(value) {
  if (value == null) return null
  if (typeof value !== 'string') throw new GameError('匹配地图格式错误')
  const name = value.trim()
  return !name || ['random', 'any', '任意'].includes(name.toLowerCase()) ? null : name
}

function checkFree(hero, preferences) {
  if (!['resting', 'idle'].includes(hero.status)) throw new GameError(`${hero.name} 当前状态无法加入小队`)
  for (const name of preferences) {
    const d = DUNGEONS.find(d => d.name === name)
    if (!d) throw new GameError('未知或未开放的匹配地图')
    if (rankOf(hero) < d.rank) throw new GameError(`当前境界不足，无法选择「${name}」`)
  }
}

function overview(t) {
  return {
    invite_code: t.code, preferred_dungeon: t.preferences[0] ?? null, preferred_dungeons: [...t.preferences].sort(),
    preferred_dungeon_level_desc: desc(t.preferences[0]), description: t.description, campaign_task_title: null,
    member_count: t.memberIds.length,
  }
}

function publicView(world, t) {
  const members = t.memberIds.map(id => {
    const { name, level } = player(world, id).hero
    return { adventurer_id: id, name, level, active_title: null }
  })
  return {
    ...overview(t), id: t.id, members, created_at: t.createdAt, allow_solo_fill: t.fill,
    living_dungeon_mode: t.living, living_dungeon_available: false, auto_generated: false,
    has_fate_dungeon_risk: false, fate_risk_member_names: [], fate_risk_reward_levels: [],
  }
}

function ticketView(world, state, t) {
  const owner = state.accountId === t.owner
  const payload = {
    ...publicView(world, t), queue_type: t.type, status: t.status, access_mode: t.access, queued_at: t.queuedAt,
    match_error: t.error, campaign_departure_deadline: null, auto_queue_at: null, auto_queue_paused_seconds: null,
    member_limit: LIMIT, ready_member_threshold: t.type === 'group' || world.pairSolos ? READY : 1,
    pending_fate_risk_member_names: [], fate_risk_confirmation_required: false, is_owner: owner,
    can_edit_description: owner && t.type === 'group' && open(t), thread_id: t.threadId,
  }
  if (t.status === 'queued') payload.queue_parties_ahead = 0
  if (t.status === 'matched') Object.assign(payload, {
    matched_party_id: t.partyId, matched_party_status: 'forming', matched_party_dungeon: t.targetDungeon,
    matched_party_dungeon_level_desc: desc(t.targetDungeon), matched_party_departure_time: iso(t.departure),
  })
  return payload
}

function codeFor(world) {
  let code
  do { code = String(randomInt(1000000)).padStart(6, '0') } while (world.tickets.some(t => t.code === code))
  return code
}

function revoke(world, predicate) {
  for (const invite of world.invites) {
    if (invite.status === 'pending' && predicate(invite)) invite.status = 'cancelled'
  }
}

function create(world, state, body, group = true) {
  if (group && state.accountId === 8) throw new GameError('请先注册并创建角色', 403)
  // 与正式旧 HTTP 路由一致：路径中的 adv_id 仅为兼容参数，实际使用账号主控。
  const hero = requireHero(state)
  const names = !group && body.preferred_dungeons != null ? body.preferred_dungeons : [body.preferred_dungeon ?? body.dungeon]
  if (!Array.isArray(names)) throw new GameError('匹配地图列表格式错误')
  const preferences = [...new Set(names.map(normalize).filter(Boolean))]
  checkFree(hero, preferences)
  for (const key of ['allow_solo_fill', 'living_dungeon_mode']) {
    if (body[key] != null && typeof body[key] !== 'boolean') throw new GameError(`${key} 必须为布尔值`)
  }
  const createdAt = iso(Date.now())
  const t = {
    id: world.next.ticket++, type: group ? 'group' : 'solo', owner: state.accountId, memberIds: [hero.id],
    status: group ? 'forming' : 'queued', access: group && body.access_mode === 'invite' ? 'invite' : 'public',
    code: group ? codeFor(world) : null, threadId: group ? world.next.thread++ : undefined,
    createdAt, queuedAt: group ? null : createdAt, preferences, fill: group && body.allow_solo_fill === true,
    description: group ? [...String(body.description ?? '').trim()].slice(0, 500).join('') : '',
    living: group && (body.living_dungeon_mode ?? true), error: '',
  }
  world.tickets.push(t)
  hero.status = 'in_party'
  revoke(world, inv => inv.to === hero.id)
  return { ticket: ticketView(world, state, t) }
}

function getTicket(world, id) {
  const t = world.tickets.find(row => row.id === id)
  if (!t) throw new GameError('小队不存在')
  return t
}

function canJoin(world, t, hero) {
  if (t.type !== 'group' || t.status !== 'forming') throw new GameError('小队不存在或已开始匹配')
  if (t.memberIds.length >= LIMIT) throw new GameError('小队已满')
  if (t.memberIds.some(id => blocked(world, id, hero.id))) throw new GameError('当前无法结伴', 403)
  checkFree(hero, t.preferences)
}

function join(world, state, t, hero, invite) {
  if (state.accountId === 8 || t.owner === state.accountId) throw new GameError('不能加入该小队')
  canJoin(world, t, hero)
  // 模拟器更保守：私队不允许通过顺序票号绕过邀约，须接受邀请或持有邀请码。
  if (t.access === 'invite' && !invite) throw new GameError('请先接受邀请或输入邀请码', 403)
  t.memberIds.push(hero.id)
  hero.status = 'in_party'
  if (invite?.id) invite.status = 'accepted'
  revoke(world, inv => inv.to === hero.id || (inv.ticketId === t.id && t.memberIds.length === LIMIT))
  return { ticket: ticketView(world, state, t) }
}

function inviteView(world, inv) {
  const t = getTicket(world, inv.ticketId)
  return {
    id: inv.id, created_at: iso(inv.created), ticket: { ...overview(t), queue_type: t.type },
    // 以下四项为隔离服标记目标及过期时间的扩展字段。
    target_adventurer_id: inv.to, ticket_id: t.id, expires_at: iso(inv.expires), inviter_adventurer: identity(player(world, inv.from).hero),
  }
}

function invitePlayer(world, state, t, id) {
  const target = peer(world, state, id)
  canJoin(world, t, target)
  if (world.invites.some(i => i.ticketId === t.id && i.to === id && i.status === 'pending')) throw new GameError('已向该玩家发送过邀请')
  const created = Date.now()
  if (world.invites.filter(i => owns(state, i.from) && i.created > created - 10000).length >= 8) throw new GameError('邀请过于频繁', 429)
  const inv = { id: world.next.invite++, from: t.memberIds[0], to: id, ticketId: t.id, status: 'pending', created, expires: created + 15 * 60000 }
  world.invites.push(inv)
  return { invite: inviteView(world, inv) }
}

function answer(world, state, id, action) {
  const inv = world.invites.find(i => i.id === id && i.status === 'pending')
  if (!inv || !owns(state, inv.to)) throw new GameError('邀请不存在或已处理')
  if (action === 'accept') return join(world, state, getTicket(world, inv.ticketId), selected(state, inv.to), inv)
  inv.status = 'declined'
  return { declined: true, invite_id: id }
}

function stop(t, error = '') {
  t.status = 'forming'
  t.queuedAt = null
  t.error = error
}

function modify(world, state, t, action, body) {
  if (!open(t)) throw new GameError('该小队已成团或结束')
  if (action === 'join') return join(world, state, t, requireHero(state))
  if (action === 'leave') {
    if (state.accountId === t.owner) throw new GameError('队长请使用取消小队')
    const id = t.memberIds.find(id => owns(state, id))
    if (!id) throw new GameError('你的修士不在该小队中')
    const hero = selected(state, id)
    t.memberIds = t.memberIds.filter(other => other !== id)
    hero.status = 'resting'
    if (t.status === 'queued') stop(t, `${hero.name} 已退队，匹配已取消，请队长确认后重新开始匹配`)
    return { left: true, ticket_id: t.id, adventurer_id: id }
  }
  if (state.accountId !== t.owner) throw new GameError('只有队长可以操作')
  if (action === 'cancel' && (t.type === 'solo' || t.status === 'forming')) {
    t.status = 'cancelled'
    for (const id of t.memberIds) player(world, id).hero.status = 'resting'
    revoke(world, i => i.ticketId === t.id)
    return { cancelled: true, ticket_id: t.id }
  }
  if (t.type !== 'group') throw new GameError('该报名不是小队')
  if (action === 'invite') return invitePlayer(world, state, t, body.adventurer_id)
  if (action === 'description') {
    if (typeof body.description !== 'string' || [...body.description.trim()].length > 500) throw new GameError('小队描述须为不超过 500 字的文字')
    t.description = body.description.trim()
    return { ticket_id: t.id, description: t.description }
  }
  if (action === 'solo-fill') {
    if (typeof body.allow_solo_fill !== 'boolean') throw new GameError('allow_solo_fill 必须为布尔值')
    t.fill = body.allow_solo_fill
    t.error = ''
  } else if (action === 'make-public') {
    if (t.access === 'public') throw new GameError('小队已是公开')
    t.access = 'public'
  } else if (action === 'start') {
    if (t.status !== 'forming') throw new GameError('小队已开始匹配')
    t.status = 'queued'
    t.queuedAt = iso(Date.now())
    t.error = ''
    revoke(world, i => i.ticketId === t.id)
  } else if (action === 'stop' || action === 'cancel') {
    if (t.status !== 'queued') throw new GameError('小队未在排队')
    stop(t)
  } else throw new GameError('未知操作', 404)
  return { ticket: ticketView(world, state, t) }
}

function candidates(world, state, t, query) {
  if (t.owner !== state.accountId || t.status !== 'forming') throw new GameError('只有创建小队的队长可以邀请玩家')
  const text = (query.get('search') ?? '').trim().toLowerCase()
  const items = []
  for (const other of world.states) {
    if (state === other || other.accountId === 8) continue
    for (const hero of other.heroes) {
      if (!hero.name.toLowerCase().includes(text)) continue
      try { canJoin(world, t, hero) } catch (err) { if (err instanceof GameError) continue; throw err }
      items.push({ adventurer_id: hero.id, name: hero.name, level: hero.level, status: hero.status, is_followed: state.followed.includes(hero.id) })
    }
  }
  items.sort((a, b) => Number(b.is_followed) - Number(a.is_followed) || a.name.localeCompare(b.name))
  return { items: items.slice(0, 30) }
}

export function matchmaking(world, state, method, path, body, query) {
  const solo = path.match(/^\/(\d+)\/matchmaking\/solo$/)
  if (method === 'POST' && solo) return create(world, state, body, false)
  const action = path.slice('/matchmaking/'.length)
  if (method === 'GET') {
    if (action === 'available-dungeons') return availableDungeons(state)
    if (action === 'my') {
      const mine = world.tickets.filter(t => (open(t) || t.status === 'matched') && t.memberIds.some(id => owns(state, id)))
      return { items: mine.slice(0, 20).map(t => ticketView(world, state, t)) }
    }
    if (action === 'public-parties') {
      const rows = world.tickets.filter(t => t.type === 'group' && t.status === 'forming' && t.access === 'public' && t.owner !== state.accountId)
      return { items: rows.slice(0, 50).map(t => publicView(world, t)) }
    }
    if (action === 'invites/my') {
      const mine = world.invites.filter(i => i.status === 'pending' && owns(state, i.to))
      return { items: mine.slice(0, 20).map(i => inviteView(world, i)) }
    }
    const list = action.match(/^(\d+)\/invite-candidates$/)
    if (list) return candidates(world, state, getTicket(world, Number(list[1])), query)
  }
  if (method === 'POST') {
    if (action === 'create-party') return create(world, state, body)
    const code = action.match(/^code\/(\d{6})\/join$/)
    if (code) {
      const t = world.tickets.find(t => t.code === code[1])
      if (!t) throw new GameError('小队邀请码不存在')
      return join(world, state, t, requireHero(state), true)
    }
    const response = action.match(/^invites\/(\d+)\/(accept|decline)$/)
    if (response) return answer(world, state, Number(response[1]), response[2])
  }
  const edit = action.match(/^(\d+)\/(description|make-public|solo-fill|invite|join|leave|start|stop|cancel)$/)
  if (edit && method === (edit[2] === 'description' ? 'PUT' : 'POST')) return modify(world, state, getTicket(world, Number(edit[1])), edit[2], body)
  throw new GameError('未知匹配请求', 404)
}

function match(world, anchor, queued, now) {
  const due = Date.parse(anchor.queuedAt) + QUEUE_MS
  if (anchor.status !== 'queued' || due > now) return false
  const group = anchor.type === 'group'
  const chosen = [anchor]
  const ids = [...anchor.memberIds]
  let choices = anchor.preferences.length ? anchor.preferences : DUNGEONS.filter(d => ids.every(id => rankOf(player(world, id).hero) >= d.rank)).map(d => d.name)
  if ((group ? anchor.fill : world.pairSolos) && anchor.owner !== 8) {
    for (const t of queued) {
      if (ids.length === LIMIT) break
      if (t.type !== 'solo' || t.status !== 'queued' || t.owner === 8 || chosen.some(other => other.owner === t.owner)) continue
      const id = t.memberIds[0]
      if (ids.some(member => blocked(world, member, id))) continue
      const rank = rankOf(player(world, id).hero)
      const overlap = choices.filter(name => (!t.preferences.length || t.preferences.includes(name)) && DUNGEONS.find(d => d.name === name).rank <= rank)
      if (!overlap.length) continue
      choices = overlap
      chosen.push(t)
      ids.push(id)
    }
  }
  if ((group || world.pairSolos) && ids.length < READY && anchor.owner !== 8) return false
  const partyId = world.next.party++
  const threadId = anchor.threadId ?? (ids.length > 1 ? world.next.thread++ : undefined)
  const departure = Math.max(due, ...chosen.map(t => Date.parse(t.queuedAt))) + DEPART_MS
  for (const t of chosen) Object.assign(t, { status: 'matched', partyId, departure, threadId, targetDungeon: choices[0] })
  return true
}

// 按绝对时刻推进，重启后的一次请求即可追平离线时间。取消/停止后不会遗留计时器。
export function advance(world, now = Date.now()) {
  let changed = false
  for (const inv of world.invites) {
    if (inv.status === 'pending' && now >= inv.expires) { inv.status = 'expired'; changed = true }
  }
  const queued = world.tickets.filter(t => t.status === 'queued').sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
  for (const t of queued) if (match(world, t, queued, now)) changed = true
  for (const t of world.tickets) {
    if (t.status !== 'matched' || now < t.departure) continue
    const party = world.tickets.filter(row => row.partyId === t.partyId).sort((a, b) => a.type.localeCompare(b.type))
    dispatch(world, party, t.departure)
    changed = true
  }
  return progressLogs(world, now) || changed
}

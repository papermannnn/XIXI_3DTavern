// 仅隔离模拟器提供的扩展。不冒充正式服聊天；会话和读游标归属角色。
import { GameError, characterDetail } from './characters.mjs'
import { active, blocked, identity, iso, owns, peer, player } from './world.mjs'

export function profile(world, state, id) {
  const { hero, state: owner } = player(world, id)
  if (owner.accountId === 8 && state !== owner) throw new GameError('修士不存在', 404)
  return {
    ...(owner === state && characterDetail(owner, hero)),
    praise_count: hero.praise_count ?? 0,
    ...identity(hero), gender: hero.gender, level: hero.level, status: hero.status, personality: [hero.personality],
    active_title: null, is_player_created: owner.accountId !== 8, is_followed: state.followed.includes(id), is_mine: owner === state,
  }
}

export function follow(world, state, id, enabled) {
  if (enabled) peer(world, state, id)
  state.followed = state.followed.filter(item => item !== id)
  if (enabled) state.followed.push(id)
  return { adventurer_id: id, is_followed: enabled }
}

function text(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || [...value].length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
    throw new GameError(`${label}需为 1 至 ${max} 个字符`)
  }
  return value.trim()
}

// 出发前从活跃票据取实时成员，出发后只认日志名单。禁止凭队号读其它队会话。
function parties(world, me) {
  const groups = new Map()
  for (const t of world.tickets) {
    if (!t.threadId || !['forming', 'queued', 'matched'].includes(t.status)) continue
    const group = groups.get(t.threadId) ?? { id: t.threadId, name: `${player(world, t.memberIds[0]).hero.name}的小队`, ids: [], updated_at: t.createdAt }
    group.ids.push(...t.memberIds)
    groups.set(group.id, group)
  }
  for (const log of world.logs) {
    if (log.threadId) groups.set(log.threadId, { id: log.threadId, name: log.partyName, ids: log.memberIds, updated_at: log.updatedAt, log_id: log.id })
  }
  return [...groups.values()].filter(g => g.ids.includes(me))
}

function conversation(kind, id, me) {
  return kind === 'party' ? `p:${id}` : `d:${Math.min(id, me)}:${Math.max(id, me)}`
}

function view({ id, sender, body, created_at }) { return { id, sender, body, created_at } }

function inbox(world, me, teams, visible) {
  const threads = new Map()
  const markers = new Map(world.reads.filter(r => r.me === me).map(r => [r.key, r.through]))
  for (const { ids, ...team } of teams) threads.set(conversation('party', team.id), { ...team, kind: 'party', unread: 0 })
  for (const message of visible) {
    const { key, id, sender, created_at } = message
    if (!threads.has(key)) {
      const target = message.audience.find(x => x !== me)
      threads.set(key, { kind: 'direct', ...identity(player(world, target).hero), unread: 0 })
    }
    const row = threads.get(key)
    if (sender.id !== me && id > (markers.get(key) ?? 0)) row.unread++
    if (!row.updated_at || row.updated_at < created_at) row.updated_at = created_at
  }
  return {
    adventurer_id: me, threads: [...threads.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    blocked: world.blocks.filter(b => b.from === me).map(b => identity(player(world, b.to).hero)),
  }
}

function setBlock(world, state, me, { adventurer_id: id, blocked: enabled }) {
  if (typeof enabled !== 'boolean') throw new GameError('请指定屏蔽状态')
  peer(world, state, id)
  world.blocks = world.blocks.filter(b => b.from !== me || b.to !== id)
  if (enabled) {
    world.blocks.push({ from: me, to: id })
    for (const invite of world.invites) {
      if (invite.status !== 'pending') continue
      const ticket = world.tickets.find(item => item.id === invite.ticketId)
      if (ticket?.memberIds.some(memberId => blocked(world, memberId, invite.to))) invite.status = 'cancelled'
    }
  }
  return { blocked: enabled }
}

function report(world, me, visible, { message_id: id, reason }) {
  const message = visible.find(m => m.id === id && m.sender.id !== me)
  if (!message) throw new GameError('无可举报的消息', 404)
  const detail = text(reason, 400, '举报原因')
  if (!world.reports.some(r => r.me === me && r.id === id)) {
    world.reports.push({ me, id, reason: detail, created_at: iso(Date.now()) })
  }
  return { reported: true }
}

function post(world, state, hero, key, audience, body) {
  const clientId = text(body.client_id, 128, '发送标识')
  const content = text(body.body, 400, '消息')
  const prior = world.messages.find(m => m.sender.id === hero.id && m.clientId === clientId)
  if (prior) {
    if (prior.key !== key || prior.body !== content) throw new GameError('发送标识已用于另一条消息', 409)
    return { message: view(prior) }
  }
  const now = Date.now()
  const recent = world.messages.filter(m => owns(state, m.sender.id) && Date.parse(m.created_at) > now - 10000)
  if (recent.length >= 8) throw new GameError('发送过快，请稍后再试', 429)
  const message = { id: world.next.message++, sender: identity(hero), body: content, created_at: iso(now), clientId, key, audience }
  world.messages.push(message)
  return { message: view(message) }
}

export function social(world, state, method, path, body) {
  if (method === 'GET' && path === 'capabilities') return { simulator: true, direct: true, party: true, max_length: 400 }
  const match = path.match(/^(\d+)\/(.+)$/)
  if (!match || state.accountId === 8) throw new GameError('无可用角色', 403)
  const me = Number(match[1]), action = match[2]
  const hero = active(state, me)
  const teams = parties(world, me)
  const visible = world.messages.filter(m => m.audience.includes(me) && (!m.key.startsWith('p:') || teams.some(t => m.key === conversation('party', t.id))))
  if (method === 'GET' && action === 'inbox') return inbox(world, me, teams, visible)
  if (method === 'POST' && action === 'block') return setBlock(world, state, me, body)
  if (method === 'POST' && action === 'report') return report(world, me, visible, body)
  const history = action.match(/^history\/(\d+)$/)
  if (method === 'GET' && history) {
    const other = peer(world, state, Number(history[1]))
    const logs = world.logs.filter(l => l.memberIds.includes(me) && l.memberIds.includes(other.id))
    return { items: logs.reverse().map(l => ({ id: l.id, target_dungeon: l.targetDungeon, created_at: l.createdAt })) }
  }
  const parts = action.match(/^(direct|party)\/(\d+)(\/read)?$/)
  if (!parts) throw new GameError('会话不存在', 404)
  const kind = parts[1], id = Number(parts[2]), key = conversation(kind, id, me)
  const thread = kind === 'party' ? teams.find(t => t.id === id) : { ids: [me, id], name: peer(world, state, id).name }
  if (!thread) throw new GameError('会话不存在', 404)
  const messages = visible.filter(m => m.key === key)
  const can_send = !thread.ids.some(other => blocked(world, me, other))
  if (method === 'GET' && !parts[3]) {
    return {
      adventurer_id: me, kind, id, name: thread.name, messages: messages.map(view), can_send, log_id: thread.log_id,
      blocked: kind === 'direct' && world.blocks.some(b => b.from === me && b.to === id),
    }
  }
  if (method !== 'POST') throw new GameError('不支持的请求', 405)
  if (parts[3]) {
    if (!messages.some(m => m.id === body.through_id)) throw new GameError('无效的已读位置')
    const cursor = world.reads.find(r => r.me === me && r.key === key)
    if (cursor) cursor.through = Math.max(cursor.through, body.through_id)
    else world.reads.push({ me, key, through: body.through_id })
    return { ok: true }
  }
  if (!can_send) throw new GameError('当前无法发送消息', 403)
  return post(world, state, hero, key, thread.ids, body)
}

import test, { before, after } from "node:test"
import assert from "node:assert/strict"
import { once } from "node:events"
import { setTimeout as wait } from "node:timers/promises"
import { spawn } from "node:child_process"
import { existsSync, readFileSync, rmSync } from "node:fs"
import { relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { server } from "./server.mjs"
import { openWorld } from "./world.mjs"

const root = fileURLToPath(new URL("../../", import.meta.url))
let number = 0
const username = prefix => `${prefix}_${Date.now()}_${++number}`

before(async () => {
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
})
after(() => server.close())

function api(token = null, base = `http://127.0.0.1:${server.address().port}`) {
  return async (path, body, expected = 200, method = body === undefined ? "GET" : "POST") => {
    const target = path.startsWith("/api/") || path.startsWith("/__") ? path : path.startsWith("/auth/") ? `/api${path}` : `/api/xianxia${path}`
    const response = await fetch(`${base}${target}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    })
    const data = await response.json()
    assert.equal(response.status, expected, `${method} ${path}: ${data.message ?? "unexpected response"}`)
    if (!("code" in data)) return data
    assert.equal(data.code, expected)
    return data.data
  }
}

async function account(prefix, base) {
  const auth = api(null, base)
  const user = username(prefix)
  const result = await auth("/auth/register", { username: user, password: "social-test-password" }, 201)
  return { user: result.user, token: result.token, api: api(result.token, base) }
}

async function createHero(session, name) {
  const opts = await session.api("/creation-options")
  return session.api("/adventurers/create", {
    name, gender: opts.genders[0], personality: opts.personalities[0],
    skill_template_id: opts.skills[0].id, item_ids: opts.items.slice(0, 2).map(item => item.id),
  }, 201)
}

async function until(read, ready, message, timeoutMs = 9000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    const value = await read()
    if (ready(value)) return value
    await wait(35)
  }
  assert.fail(message)
}

async function completed(session, logId) {
  return until(() => session.api(`/logs/${logId}`), log => log.status === "completed", `log ${logId} did not complete`)
}

test("profiles are private projections; follows and tavern ownership are real", async () => {
  const a = await account("profile_a")
  const b = await account("profile_b")
  const heroA = await createHero(a, "青岚")
  await createHero(b, "玄川")
  const caps = await a.api("/social/capabilities")
  assert.equal(caps.simulator, true)
  assert.equal(caps.direct, true)
  assert.equal(caps.party, true)
  const card = await b.api(`/${heroA.id}`)
  assert.equal(card.is_player_created, true)
  assert.equal(card.is_followed, false)
  assert.equal(card.is_mine, false)
  assert.equal(card.name, heroA.name)
  assert.deepEqual(card.personality, [heroA.personality])
  assert.equal("owner_id" in card, false)
  assert.equal("gold" in card, false)
  assert.equal("equipment" in card, false)
  assert.deepEqual(await b.api(`/${heroA.id}/follow`, {}), { adventurer_id: heroA.id, is_followed: true })
  assert.deepEqual(await b.api(`/${heroA.id}/follow`, {}), { adventurer_id: heroA.id, is_followed: true })
  assert.equal((await b.api(`/${heroA.id}`)).is_followed, true)
  assert.equal((await a.api(`/${heroA.id}`)).is_mine, true)
  assert.deepEqual(await b.api(`/${heroA.id}/unfollow`, {}), { adventurer_id: heroA.id, is_followed: false })
  assert.deepEqual(await b.api(`/${heroA.id}/unfollow`, {}), { adventurer_id: heroA.id, is_followed: false })
  await b.api("/999999", undefined, 404)
  const bLegacy = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/me`, { headers: { Authorization: `Bearer dev-session-${b.user.username}-12345` } })
  assert.equal(bLegacy.status, 401)
  const demoLegacy = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/me`, { headers: { Authorization: "Bearer dev-session-xixi_tavern-12345" } })
  assert.equal(demoLegacy.status, 200)
  await api()("/auth/login", { username: b.user.username, password: "wrong-password" }, 401)
  await a.api("/tavern/seats/1/sit", { adventurer_id: heroA.id })
  const seatedB = (await b.api("/tavern/seats")).seats.find(seat => seat.id === 1)
  assert.equal(seatedB.adventurer.is_mine, false)
  await b.api("/tavern/seats/1/leave", {}, 400)
  await a.api("/tavern/seats/1/leave", {})
  assert.ok((await b.api("/tea-house/seats")).seats.every(seat => seat.adventurer == null))
  assert.ok((await b.api("/hot-spring/seats")).seats.every(seat => seat.adventurer == null))
  assert.deepEqual((await b.api("/dormitory")).rooms, [])
})

test("public recruitment produces one shared log, thread and reciprocal likes", async () => {
  const a = await account("public_a")
  const b = await account("public_b")
  const c = await account("public_c")
  const heroA = await createHero(a, "松风")
  const heroB = await createHero(b, "白露")
  const heroC = await createHero(c, "竹影")
  const dungeon = (await a.api("/matchmaking/available-dungeons")).items[0].name
  const created = await a.api("/matchmaking/create-party", { preferred_dungeon: dungeon, access_mode: "public", description: "在溪边会合", allow_solo_fill: false })
  const ticketId = created.ticket.id
  const threadId = created.ticket.thread_id
  assert.ok(Number.isInteger(threadId))
  assert.equal(created.ticket.status, "forming")
  assert.equal(created.ticket.queue_type, "group")
  assert.equal(created.ticket.ready_member_threshold, 2)
  assert.equal(created.ticket.member_limit, 6)
  assert.equal(created.ticket.can_edit_description, true)
  assert.equal(created.ticket.members[0].adventurer_id, heroA.id)
  const publicList = await c.api("/matchmaking/public-parties")
  const publicTicket = publicList.items.find(item => item.id === ticketId)
  assert.ok(publicTicket)
  assert.equal(publicTicket.description, "在溪边会合")
  assert.equal("thread_id" in publicTicket, false)
  assert.equal("owner_id" in publicTicket, false)
  const joined = await b.api(`/matchmaking/${ticketId}/join`, {})
  assert.equal(joined.ticket.is_owner, false)
  assert.equal(joined.ticket.members.length, 2)
  assert.equal(joined.ticket.thread_id, threadId)
  assert.ok((await b.api("/matchmaking/my")).items.some(item => item.id === ticketId))
  await b.api(`/matchmaking/${ticketId}/start`, {}, 400)
  await b.api(`/matchmaking/${ticketId}/cancel`, {}, 400)
  await b.api(`/matchmaking/${ticketId}/description`, { description: "越权修改" }, 400, "PUT")
  assert.deepEqual(await a.api(`/matchmaking/${ticketId}/description`, { description: "山风相候" }, 200, "PUT"), { ticket_id: ticketId, description: "山风相候" })
  assert.equal((await c.api("/matchmaking/public-parties")).items.find(item => item.id === ticketId).description, "山风相候")
  const left = await b.api(`/matchmaking/${ticketId}/leave`, {})
  assert.deepEqual(left, { left: true, ticket_id: ticketId, adventurer_id: heroB.id })
  assert.ok(!(await b.api("/matchmaking/my")).items.some(item => item.id === ticketId))
  await b.api(`/matchmaking/${ticketId}/join`, {})
  const directBefore = await c.api(`/social/${heroC.id}/inbox`)
  assert.deepEqual(directBefore.threads, [])
  await c.api(`/social/${heroC.id}/party/${threadId}`, undefined, 404)
  const first = (await a.api(`/social/${heroA.id}/party/${threadId}`, { body: "到坊市门口碰面", client_id: "party-a-1" })).message
  const retry = (await a.api(`/social/${heroA.id}/party/${threadId}`, { body: "到坊市门口碰面", client_id: "party-a-1" })).message
  assert.equal(retry.id, first.id)
  await a.api(`/social/${heroA.id}/party/${threadId}`, { body: "改了正文", client_id: "party-a-1" }, 409)
  const second = (await a.api(`/social/${heroA.id}/party/${threadId}`, { body: "我带了地图", client_id: "party-a-2" })).message
  const bInbox = await b.api(`/social/${heroB.id}/inbox`)
  assert.equal(bInbox.threads.find(item => item.kind === "party").unread, 2)
  assert.equal((await b.api(`/social/${heroB.id}/party/${threadId}`)).messages.length, 2)
  await b.api(`/social/${heroB.id}/party/${threadId}/read`, { through_id: second.id })
  assert.equal((await b.api(`/social/${heroB.id}/inbox`)).threads.find(item => item.kind === "party").unread, 0)
  const third = (await a.api(`/social/${heroA.id}/party/${threadId}`, { body: "最后确认路线", client_id: "party-a-3" })).message
  await b.api(`/social/${heroB.id}/party/${threadId}/read`, { through_id: first.id })
  await b.api(`/social/${heroB.id}/party/${threadId}/read`, { through_id: third.id + 1 }, 400)
  assert.equal((await b.api(`/social/${heroB.id}/inbox`)).threads.find(item => item.kind === "party").unread, 1)
  await b.api(`/social/${heroB.id}/party/${threadId}/read`, { through_id: third.id })
  const reply = (await b.api(`/social/${heroB.id}/party/${threadId}`, { body: "我准时到", client_id: "party-b-1" })).message
  assert.equal((await a.api(`/social/${heroA.id}/inbox`)).threads.find(item => item.kind === "party").unread, 1)
  await a.api(`/social/${heroA.id}/party/${threadId}/read`, { through_id: reply.id })
  const queued = await a.api(`/matchmaking/${ticketId}/start`, {})
  assert.equal(queued.ticket.status, "queued")
  assert.ok(!(await c.api("/matchmaking/public-parties")).items.some(item => item.id === ticketId))
  assert.equal((await a.api(`/matchmaking/${ticketId}/stop`, {})).ticket.status, "forming")
  await a.api(`/matchmaking/${ticketId}/start`, {})
  const matched = await until(async () => {
    const [aList, bList] = await Promise.all([a.api("/matchmaking/my"), b.api("/matchmaking/my")])
    const aTicket = aList.items.find(item => item.id === ticketId)
    const bTicket = bList.items.find(item => item.id === ticketId)
    return aTicket?.status === "matched" && bTicket?.status === "matched" && aTicket.matched_party_id === bTicket.matched_party_id ? { aTicket, bTicket } : null
  }, Boolean, "group did not match both accounts")
  assert.equal(matched.aTicket.thread_id, threadId)
  assert.equal(matched.bTicket.thread_id, threadId)
  assert.equal(matched.aTicket.matched_party_status, "forming")
  await until(async () => (await a.api("/matchmaking/my")).items.find(item => item.id === ticketId) ?? null, value => value === null, "matched party did not depart")
  const pageA = await a.api(`/logs?adventurer_id=${heroA.id}&page=1&per_page=10`)
  const pageB = await b.api(`/logs?adventurer_id=${heroB.id}&page=1&per_page=10`)
  assert.equal(pageA.total, 1)
  assert.equal(pageB.total, 1)
  const logId = pageA.items[0].id
  assert.equal(pageB.items[0].id, logId)
  await c.api(`/logs/${logId}`, undefined, 404)
  const detail = await completed(a, logId)
  assert.equal(detail.thread_id, threadId)
  assert.deepEqual(new Set(detail.member_ids), new Set([heroA.id, heroB.id]))
  assert.deepEqual(new Set(detail.members), new Set([heroA.name, heroB.name]))
  assert.equal(detail.full_log.member_updates.length, 2)
  assert.equal((await b.api(`/logs/${logId}`)).thread_id, threadId)
  await c.api(`/social/${heroC.id}/party/${threadId}`, undefined, 404)
  const chat = await a.api(`/social/${heroA.id}/party/${threadId}`)
  assert.equal(chat.blocked, false)
  const note = await b.api(`/social/${heroB.id}/party/${threadId}`, { body: "平安归来", client_id: "after-trip" })
  assert.equal((await a.api(`/social/${heroA.id}/party/${threadId}`)).messages.at(-1).id, note.message.id)
  assert.equal(chat.log_id, logId)
  assert.ok(chat.messages.some(message => message.body === "到坊市门口碰面"))
  const sharedHistory = await a.api(`/social/${heroA.id}/history/${heroB.id}`)
  assert.deepEqual(sharedHistory.items.map(item => item.id), [logId])
  assert.deepEqual((await a.api(`/social/${heroA.id}/history/${heroC.id}`)).items, [])
  assert.equal((await a.api(`/logs/${logId}`)).like_info.can_like, true)
  const likeA = await a.api(`/logs/${logId}/like`, { to_adventurer_id: heroB.id })
  assert.equal(likeA.message, "点赞成功")
  assert.equal(likeA.log.like_info.liked_adventurer_id, heroB.id)
  assert.equal(likeA.log.like_info.can_like, false)
  await a.api(`/logs/${logId}/like`, { to_adventurer_id: heroB.id }, 400)
  await b.api(`/logs/${logId}/like`, { to_adventurer_id: heroA.id })
  assert.equal((await a.api(`/${heroB.id}`)).praise_count, 1)
  assert.equal((await b.api(`/${heroA.id}`)).praise_count, 1)
  await c.api(`/logs/${logId}/like`, { to_adventurer_id: heroA.id }, 404)
})

test("private invitations bind the target, blocking cancels them, and roles lose access", async () => {
  const a = await account("invite_a")
  const b = await account("invite_b")
  const c = await account("invite_c")
  const heroA = await createHero(a, "听雪")
  const heroB = await createHero(b, "拂衣")
  const heroC = await createHero(c, "秋水")
  const ticket = (await a.api("/matchmaking/create-party", { access_mode: "invite", description: "只邀熟人" })).ticket
  assert.equal(ticket.access_mode, "invite")
  assert.ok(!(await c.api("/matchmaking/public-parties")).items.some(item => item.id === ticket.id))
  await c.api(`/matchmaking/${ticket.id}/join`, {}, 403)
  const first = (await a.api(`/matchmaking/${ticket.id}/invite`, { adventurer_id: heroB.id })).invite
  assert.equal(first.target_adventurer_id, heroB.id)
  assert.equal(first.ticket_id, ticket.id)
  assert.equal(first.ticket.queue_type, "group")
  assert.equal(first.inviter_adventurer.id, heroA.id)
  assert.ok(first.expires_at)
  assert.equal((await b.api("/matchmaking/invites/my")).items[0].id, first.id)
  assert.deepEqual((await c.api("/matchmaking/invites/my")).items, [])
  await c.api(`/matchmaking/invites/${first.id}/accept`, {}, 400)
  assert.deepEqual(await b.api(`/social/${heroB.id}/block`, { adventurer_id: heroA.id, blocked: true }), { blocked: true })
  assert.ok((await b.api(`/social/${heroB.id}/inbox`)).blocked.some(item => item.id === heroA.id))
  assert.deepEqual((await b.api("/matchmaking/invites/my")).items, [])
  await a.api(`/matchmaking/${ticket.id}/invite`, { adventurer_id: heroB.id }, 403)
  const blockedDm = await a.api(`/social/${heroA.id}/direct/${heroB.id}`)
  assert.equal(blockedDm.can_send, false)
  await a.api(`/social/${heroA.id}/direct/${heroB.id}`, { body: "屏蔽生效", client_id: "blocked-dm" }, 403)
  await b.api(`/social/${heroB.id}/block`, { adventurer_id: heroA.id, blocked: false })
  const declined = (await a.api(`/matchmaking/${ticket.id}/invite`, { adventurer_id: heroB.id })).invite
  assert.deepEqual(await b.api(`/matchmaking/invites/${declined.id}/decline`, {}), { declined: true, invite_id: declined.id })
  await b.api(`/matchmaking/invites/${declined.id}/accept`, {}, 400)
  await a.api(`/social/${heroA.id}/party/${ticket.thread_id}`, { body: "队长准备中", client_id: "before-entry" })
  const accepted = (await a.api(`/matchmaking/${ticket.id}/invite`, { adventurer_id: heroB.id })).invite
  const joined = await b.api(`/matchmaking/invites/${accepted.id}/accept`, {})
  assert.equal(joined.ticket.member_count, 2)
  assert.equal(joined.ticket.thread_id, ticket.thread_id)
  const msg = (await a.api(`/social/${heroA.id}/direct/${heroB.id}`, { body: "路过东岸茶楼", client_id: "direct-a-1" })).message
  assert.deepEqual(await b.api(`/social/${heroB.id}/report`, { message_id: msg.id, reason: "骚扰内容" }), { reported: true })
  assert.deepEqual(await b.api(`/social/${heroB.id}/report`, { message_id: msg.id, reason: "重复举报" }), { reported: true })
  await b.api(`/social/${heroB.id}/report`, { message_id: msg.id, reason: "" }, 400)
  await a.api(`/social/${heroA.id}/report`, { message_id: msg.id, reason: "自己发的消息" }, 404)
  await c.api(`/social/${heroC.id}/report`, { message_id: msg.id, reason: "不可见" }, 404)
  await a.api(`/social/${heroA.id}/party/${ticket.thread_id}`, { body: "先定路线", client_id: "plan" })
  const joinedThread = await b.api(`/social/${heroB.id}/party/${ticket.thread_id}`)
  assert.equal(joinedThread.messages.length, 1)
  assert.equal(joinedThread.messages[0].body, "先定路线")
  await a.api(`/matchmaking/${ticket.id}/start`, {})
  await b.api(`/matchmaking/${ticket.id}/leave`, {})
  await b.api(`/social/${heroB.id}/party/${ticket.thread_id}`, undefined, 404)
  await b.api(`/social/${heroB.id}/party/${ticket.thread_id}`, { body: "离队后", client_id: "left" }, 404)
  assert.equal((await a.api("/matchmaking/my")).items[0].status, "forming")
  await a.api(`/matchmaking/${ticket.id}/cancel`, {})
  const heroB2 = await createHero(b, "折柳")
  await b.api(`/${heroB2.id}/main-adventurer`, {})
  await b.api(`/social/${heroB.id}/inbox`, undefined, 403)
  await b.api(`/social/${heroB.id}/direct/${heroA.id}`, { body: "旧角色", client_id: "inactive-role" }, 403)
  assert.deepEqual((await b.api(`/social/${heroB2.id}/inbox`)).threads, [])
  const otherTicket = (await a.api("/matchmaking/create-party", { access_mode: "invite" })).ticket
  const bound = (await a.api(`/matchmaking/${otherTicket.id}/invite`, { adventurer_id: heroB.id })).invite
  const consent = await b.api(`/matchmaking/invites/${bound.id}/accept`, { adventurer_id: heroB2.id })
  assert.deepEqual(consent.ticket.members.map(m => m.adventurer_id), [heroA.id, heroB.id])
  await b.api(`/social/${heroB2.id}/party/${otherTicket.thread_id}`, undefined, 404)
  await a.api(`/matchmaking/${otherTicket.id}/cancel`, {})
  const newer = (await a.api(`/social/${heroA.id}/direct/${heroB2.id}`, { body: "给新主控的信", client_id: "direct-a-2" })).message
  const inboxB2 = await b.api(`/social/${heroB2.id}/inbox`)
  assert.equal(inboxB2.threads[0].id, heroA.id)
  assert.equal((await b.api(`/social/${heroB2.id}/direct/${heroA.id}`)).messages[0].id, newer.id)
})

test("messages enforce the 400-character limit, per-account rate limit and retry idempotency", async () => {
  const sender = await account("rate_sender")
  const receiver = await account("rate_receiver")
  const heroS = await createHero(sender, "疏桐")
  const heroR = await createHero(receiver, "清和")
  const long = "字".repeat(400)
  const first = (await sender.api(`/social/${heroS.id}/direct/${heroR.id}`, { body: long, client_id: "limited-0" })).message
  assert.equal([...first.body].length, 400)
  assert.equal((await sender.api(`/social/${heroS.id}/direct/${heroR.id}`, { body: long, client_id: "limited-0" })).message.id, first.id)
  await sender.api(`/social/${heroS.id}/direct/${heroR.id}`, { body: "不同正文", client_id: "limited-0" }, 409)
  await sender.api(`/social/${heroS.id}/direct/${heroR.id}`, { body: "" , client_id: "empty" }, 400)
  await sender.api(`/social/${heroS.id}/direct/${heroR.id}`, { body: "字".repeat(401), client_id: "too-long" }, 400)
  for (let i = 1; i < 8; i++) await sender.api(`/social/${heroS.id}/direct/${heroR.id}`, { body: `消息${i}`, client_id: `limited-${i}` })
  await sender.api(`/social/${heroS.id}/direct/${heroR.id}`, { body: "第九条", client_id: "limited-8" }, 429)
  const retry = await sender.api(`/social/${heroS.id}/direct/${heroR.id}`, { body: long, client_id: "limited-0" })
  assert.equal(retry.message.id, first.id)
  assert.equal((await receiver.api(`/social/${heroR.id}/inbox`)).threads[0].unread, 8)
  await receiver.api(`/social/${heroS.id}/inbox`, undefined, 403)
  const wrongPath = await receiver.api(`/${heroS.id}/matchmaking/solo`, {})
  assert.deepEqual(wrongPath.ticket.members.map(member => member.adventurer_id), [heroR.id])
  assert.deepEqual((await sender.api("/matchmaking/my")).items, [])
  await receiver.api(`/matchmaking/${wrongPath.ticket.id}/cancel`, {})
})

test("isolated state survives restart and paired solo tickets share one offline result", async t => {
  assert.throws(() => openWorld("state.json"))
  assert.throws(() => openWorld(".tmp/not-social-mock/state.json"))
  const filename = `social-mock-contract-${process.pid}-${Date.now()}.json`
  const temp = resolve(root, ".tmp", filename)
  const stateFile = relative(root, temp).replaceAll("\\", "/")
  let child
  async function start() {
    child = spawn(process.execPath, ["tools/mock-server/server.mjs", "--port", "0", "--state-file", stateFile, "--pair-solos"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    let output = ""
    let error = ""
    let settled = false
    const running = new Promise((resolveReady, rejectReady) => {
      child.stdout.on("data", chunk => {
        output += chunk.toString()
        const marker = output.match(/127[.]0[.]0[.]1:([0-9]+)/)
        if (marker && !settled) { settled = true; resolveReady({ child, base: `http://127.0.0.1:${marker[1]}` }) }
      })
      child.stderr.on("data", chunk => { error += chunk.toString() })
      child.once("error", rejectReady)
      child.once("exit", (code, signal) => { if (!settled) rejectReady(new Error(`mock exited ${code}/${signal}: ${error}`)) })
    })
    return running
  }
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, "exit")
    child.kill()
    await done
  }
  t.after(async () => {
    await stop()
    assert.equal(stateFile, `.tmp/${filename}`)
    assert.equal(resolve(root, stateFile), temp)
    rmSync(temp, { force: true })
  })
  const firstRun = await start()
  const a = await account("persist_a", firstRun.base)
  const b = await account("persist_b", firstRun.base)
  const heroA = await createHero(a, "流萤")
  const heroB = await createHero(b, "星河")
  const dungeon = (await a.api("/matchmaking/available-dungeons")).items[0].name
  const queuedA = await a.api(`/${heroA.id}/matchmaking/solo`, { preferred_dungeon: dungeon })
  assert.equal(queuedA.ticket.status, "queued")
  await b.api(`/${heroB.id}/matchmaking/solo`, { preferred_dungeon: dungeon })
  const paired = await until(async () => {
    const [aMine, bMine] = await Promise.all([a.api("/matchmaking/my"), b.api("/matchmaking/my")])
    const ta = aMine.items[0], tb = bMine.items[0]
    return ta?.status === "matched" && tb?.status === "matched" && ta.matched_party_id === tb.matched_party_id ? { ta, tb } : null
  }, Boolean, "two solo signups did not pair")
  assert.ok(paired.ta.thread_id)
  assert.equal(paired.ta.thread_id, paired.tb.thread_id)
  await a.api(`/${heroB.id}/follow`, {})
  const note = (await a.api(`/social/${heroA.id}/party/${paired.ta.thread_id}`, { body: "等你一同出发", client_id: "offline-note" })).message
  await b.api(`/social/${heroB.id}/party/${paired.tb.thread_id}/read`, { through_id: note.id })
  const direct = `/social/${heroA.id}/direct/${heroB.id}`
  const privateNote = { body: "重登再看这封信", client_id: "direct-offline" }
  const { message: dm } = await a.api(direct, privateNote)
  const oldToken = a.token
  await stop()
  await wait(3100)
  const secondRun = await start()
  const expired = await fetch(`${secondRun.base}/api/auth/me`, { headers: { Authorization: `Bearer ${oldToken}` } })
  assert.equal(expired.status, 401)
  async function login(session, base) {
    const data = await api(null, base)("/auth/login", { username: session.user.username, password: "social-test-password" })
    return { api: api(data.token, base) }
  }
  const a2 = await login(a, secondRun.base)
  const b2 = await login(b, secondRun.base)
  const myAfterRestart = await a2.api("/matchmaking/my")
  assert.ok(!(myAfterRestart.items ?? []).length)
  const logsA = await a2.api(`/logs?adventurer_id=${heroA.id}&page=1&per_page=10`)
  const logsB = await b2.api(`/logs?adventurer_id=${heroB.id}&page=1&per_page=10`)
  assert.equal(logsA.items[0].id, logsB.items[0].id)
  const logId = logsA.items[0].id
  const detail = await completed(a2, logId)
  assert.equal(detail.thread_id, paired.ta.thread_id)
  assert.deepEqual(new Set(detail.member_ids), new Set([heroA.id, heroB.id]))
  assert.equal((await b2.api(`/social/${heroB.id}/party/${paired.tb.thread_id}`)).messages[0].id, note.id)
  const restored = (await b2.api(`/social/${heroB.id}/inbox`)).threads
  assert.equal(restored.find(t => t.kind === "party").unread, 0)
  assert.equal(restored.find(t => t.kind === "direct").unread, 1)
  assert.equal((await a2.api(direct, privateNote)).message.id, dm.id)
  const inboxPath = `/social/${heroB.id}/direct/${heroA.id}`
  assert.deepEqual((await b2.api(inboxPath)).messages, [dm])
  await b2.api(`${inboxPath}/read`, { through_id: dm.id })
  assert.equal((await a2.api(`/${heroB.id}`)).is_followed, true)
  const next = (await a2.api(`/social/${heroA.id}/party/${paired.ta.thread_id}`, { body: "重启后继续", client_id: "after-restart" })).message
  assert.ok(next.id > note.id)
  assert.equal((await b2.api(`/social/${heroB.id}/inbox`)).threads.find(t => t.kind === "party").unread, 1)
  await b2.api(`/social/${heroB.id}/party/${paired.tb.thread_id}/read`, { through_id: next.id })
  const liked = await a2.api(`/logs/${logId}/like`, { to_adventurer_id: heroB.id })
  assert.equal(liked.log.like_info.liked_adventurer_id, heroB.id)
  await stop()
  assert.equal(existsSync(resolve(root, stateFile)), true)
  const saved = JSON.parse(readFileSync(resolve(root, stateFile), "utf8"))
  assert.ok(saved.messages.some(message => message.clientId === "offline-note"))
  assert.ok(!JSON.stringify(saved).includes(oldToken))
  assert.ok(!JSON.stringify(saved).includes("social-test-password"))
  const thirdRun = await start()
  const a3 = await login(a, thirdRun.base)
  assert.equal((await a3.api(`/${heroB.id}`)).praise_count, 1)
  assert.equal((await a3.api(`/logs/${logId}`)).like_info.liked_adventurer_id, heroB.id)
})

test("solo fill is owner-controlled, independent of board visibility, and takes real signups only", async () => {
  const a = await account("honest_a")
  const b = await account("honest_b")
  const hero = await createHero(a, "浮舟")
  const second = await createHero(b, "归鸿")
  const ticket = (await a.api("/matchmaking/create-party", { access_mode: "invite" })).ticket
  const team = `/matchmaking/${ticket.id}`
  assert.equal((await a.api(`${team}/make-public`, {})).ticket.allow_solo_fill, false)
  await b.api(`${team}/solo-fill`, { allow_solo_fill: true }, 400)
  await a.api(`${team}/solo-fill`, { allow_solo_fill: "yes" }, 400)
  await a.api(`${team}/invite`, { adventurer_id: second.id })
  await a.api(`${team}/start`, {})
  assert.deepEqual((await b.api("/matchmaking/invites/my")).items, [])
  assert.equal((await a.api(`${team}/cancel`, {})).ticket.status, "forming")
  await a.api(`${team}/start`, {})
  await wait(1350)
  const [waiting] = (await a.api("/matchmaking/my")).items
  assert.equal(waiting.status, "queued")
  assert.deepEqual(waiting.members.map(member => member.adventurer_id), [hero.id])
  assert.equal((await a.api(`${team}/solo-fill`, { allow_solo_fill: true })).ticket.allow_solo_fill, true)
  await b.api(`/${second.id}/matchmaking/solo`, {})
  const [filled] = (await a.api("/matchmaking/my")).items
  const [solo] = (await b.api("/matchmaking/my")).items
  assert.equal(filled.status, "matched")
  assert.equal(filled.matched_party_id, solo.matched_party_id)
  assert.equal(filled.thread_id, solo.thread_id)
  await a.api(`${team}/solo-fill`, { allow_solo_fill: false }, 400)
})

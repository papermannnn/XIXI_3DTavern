// node --test tools/probe/party-contract.test.mjs — no live requests, browser or generated files.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

// Exercise the actual TS store, auth state, API wrappers and envelope parser together.
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/data/party-store'; export {session,guest} from './src/data/auth-store'", resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser', minify: true,
  define: { 'import.meta.hot': 'false', 'process.env.NODE_ENV': '"production"' },
})
const desk = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const scope = { accountId: 7, adventurerId: 11, enabled: true }
const group = (ids, fields = {}) => ({
  id: 501, status: 'forming', queue_type: 'group', is_owner: true, access_mode: 'invite',
  member_limit: 6, ready_member_threshold: 4, member_count: ids.length, allow_solo_fill: false,
  members: ids.map(adventurer_id => ({ adventurer_id, name: 'Traveller' })), ...fields,
})
const note = { id: 701, ticket: { queue_type: 'group', member_count: 1, description: 'At dusk' } }
const ok = data => Response.json({ code: 200, data, message: 'success' })
function setup(t) {
  const state = { candidates: [11], main: 11, invites: [], tickets: [], public: [], writes: [], respond: () => ok({}) }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = url.replace(/^\/api\/xianxia\/(matchmaking\/)?/, '')
    if (init.method) {
      state.writes.push([init.method, path, init.body && JSON.parse(init.body)])
      return state.respond(path)
    }
    if (path === 'main-adventurer') return ok({ main_adventurer_id: state.main, candidates: state.candidates.map(id => ({ id })) })
    if (path === 'invites/my') return ok({ items: state.invites })
    if (path === 'my') return ok({ items: state.tickets })
    if (path === 'public-parties') return ok({ items: state.public })
    if (path === 'available-dungeons') return ok({ items: [{ name: 'Hill' }] })
    throw new Error(`Unexpected GET: ${url}`)
  })
  desk.session.value = { user: { id: 7 } }
  desk.setPartyScope(scope)
  t.after(() => desk.setPartyScope(null))
  return state
}

test('only unambiguous invitations reach the panel and the global count', async t => {
  const state = setup(t)
  state.candidates = [11, 22]
  state.invites = [note, { ...note, id: 702, target_adventurer_id: 22 }, { ...note, id: 703, target_adventurer_id: 11 },
    { ...note, id: 704, target_adventurer_id: 11, expires_at: '2001-01-01T00:00:00Z' }]
  await desk.refreshParty()
  assert.equal(desk.protectedInbox.value, true)
  assert.deepEqual(desk.partyInvites.value.map(i => i.id), [703])
  assert.equal(desk.partyInvitationCount.value, 1)
  assert.equal(await desk.answerInvitation(701, true), false)
  assert.equal(await desk.answerInvitation(702, false), false)
  assert.deepEqual(state.writes, [])
  desk.setPartyScope({ ...scope, accountId: 9 })
  assert.equal(desk.partyInvitationCount.value, 0)
  assert.equal(await desk.inviteFellow(33), false)
})

test('targetless invite: sole candidate fallback, fresh roster and inbox before replying', async t => {
  const state = setup(t)
  state.main = null
  state.invites = [note]
  await desk.refreshParty()
  assert.equal(desk.partyInvitationCount.value, 1)
  state.candidates.push(22)
  assert.equal(await desk.answerInvitation(701, true), false)
  state.candidates.pop()
  await desk.refreshParty()
  state.invites = []
  assert.equal(await desk.answerInvitation(701, false), false)
  assert.deepEqual(state.writes, [])
  state.invites = [note]
  await desk.refreshParty()
  state.respond = () => { state.invites = []; return ok({ declined: true, invite_id: 701 }) }
  assert.equal(await desk.answerInvitation(701, false), true)
  assert.deepEqual(state.writes, [['POST', 'invites/701/decline', undefined]])
  assert.equal(desk.partyInvitationCount.value, 0)
})

test('accept uses invite ID, then requires this adventurer on the returned ticket and /my', async t => {
  const state = setup(t)
  state.invites = [note]
  const joined = group([22, 11], { is_owner: false })
  await desk.refreshParty()
  state.respond = () => ok({ ticket: joined })
  state.tickets = [group([22])]
  assert.equal(await desk.answerInvitation(701, true), false)
  assert.equal(desk.partyTicket.value, null)
  assert.equal(desk.partyNotice.value, '')
  state.respond = () => { state.invites = []; state.tickets = [joined]; return ok({ ticket: joined }) }
  assert.equal(await desk.answerInvitation(701, true), true)
  assert.deepEqual(state.writes[1], ['POST', 'invites/701/accept', undefined])
  assert.deepEqual(desk.partyTicket.value.members.map(m => m.adventurer_id), [22, 11])
})

test('calling card creates an unlisted forming ticket once; duplicate clicks and 404 do not create alternative writes', async t => {
  const state = setup(t)
  state.respond = path => {
    if (path === 'create-party') { state.tickets = [group([11])]; return ok({ ticket: state.tickets[0] }) }
    return Response.json({ code: 404, message: 'Invitation route unavailable', data: null }, { status: 404 })
  }
  const first = desk.inviteFellow(22, 'Hill')
  assert.equal(await desk.inviteFellow(22), false)
  assert.equal(await first, false)
  assert.equal(desk.partyError.value, 'Invitation route unavailable')
  assert.deepEqual(state.writes, [
    ['POST', 'create-party', { preferred_dungeon: 'Hill', description: '', access_mode: 'invite', allow_solo_fill: false }],
    ['POST', '501/invite', { adventurer_id: 22 }],
  ])
  state.respond = () => ok({ invite: note })
  assert.equal(await desk.inviteFellow(33, 'Some other route'), true)
  assert.deepEqual(state.writes.slice(2), [['POST', '501/invite', { adventurer_id: 33 }]])
})

test('scope changes between create and invite prevent the second POST and late feedback', async t => {
  const state = setup(t)
  state.respond = () => {
    desk.setPartyScope({ ...scope, adventurerId: 22 })
    return ok({ ticket: group([11]) })
  }
  assert.equal(await desk.inviteFellow(33), false)
  assert.deepEqual(state.writes.map(w => w[1]), ['create-party'])
  assert.equal(desk.partyFor.value, 22)
  assert.equal(desk.partyTicket.value, null)
  assert.equal(desk.partyNotice.value + desk.partyError.value, '')
})

test('join requires a current public listing; leave cannot select among two owned members', async t => {
  const state = setup(t)
  assert.equal(await desk.joinPublicParty(501), false)
  state.public = [{ id: 501, members: [{ adventurer_id: 33 }], member_count: 1 }]
  state.respond = () => { state.tickets = [group([33, 11], { is_owner: false })]; return ok({ ticket: state.tickets[0] }) }
  assert.equal(await desk.joinPublicParty(501), true)
  state.tickets = [group([33, 11, 22], { is_owner: false })]
  state.candidates.push(22)
  assert.equal(await desk.manageParty(501, 'leave'), false)
  assert.equal(await desk.manageParty(501, 'cancel'), false)
  assert.deepEqual(state.writes, [['POST', '501/join', {}]])
})

test('a queued response is not departure; cancelling may just return the party to forming', async t => {
  const state = setup(t)
  state.tickets = [group([11, 22])]
  state.respond = () => { state.tickets[0].status = 'queued'; return ok({ ticket: { ...state.tickets[0], is_owner: undefined } }) }
  assert.equal(await desk.manageParty(501, 'start'), true)
  assert.equal(desk.partyTicket.value.status, 'queued')
  assert.doesNotMatch(desk.partyNotice.value, /departed|set out|matched/i)
  state.tickets[0].status = 'forming'
  state.respond = () => ok({ ticket: state.tickets[0] })
  assert.equal(await desk.manageParty(501, 'cancel'), true)
  assert.match(desk.partyNotice.value, /still together/)
})

test('background polling reads only the inbox, pauses while hidden, and clears on sign-out', async t => {
  const state = setup(t)
  desk.setPartyScope(null)
  const win = new EventTarget()
  const doc = new EventTarget()
  let tick
  win.setInterval = callback => { tick = callback; return 1 }
  win.clearInterval = () => { tick = undefined }
  globalThis.window = win
  globalThis.document = doc
  t.after(() => { desk.setPartyScope(null); delete globalThis.window; delete globalThis.document })
  state.invites = [{ ...note, target_adventurer_id: 11 }]
  desk.setPartyScope(scope)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(desk.partyInvitationCount.value, 1)
  doc.hidden = true
  tick()
  assert.equal(fetch.mock.calls.length, 1)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), Array(2).fill('/api/xianxia/matchmaking/invites/my'))
  desk.setPartyScope(null)
  assert.equal(tick, undefined)
  assert.equal(desk.partyInvitationCount.value, 0)
})

test('no invitation follows an unconfirmed, public or foreign new ticket', async t => {
  const state = setup(t)
  for (const ticket of [group([11], { is_owner: false }), group([11], { status: 'queued' }),
    group([11], { access_mode: 'public' }), group([33])]) {
    state.respond = () => ok({ ticket })
    assert.equal(await desk.inviteFellow(22), false)
    assert.equal(desk.partyNotice.value, '')
  }
  assert.deepEqual(state.writes.map(w => w[1]), Array(4).fill('create-party'))
})

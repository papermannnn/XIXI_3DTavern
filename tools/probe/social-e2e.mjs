/**
 * Two real accounts in separate Chrome contexts against an isolated loopback simulator.
 * Run with mock --pair-solos and Vite started with VITE_SOCIAL_SIMULATOR=1;
 * SOCIAL_URL defaults to http://127.0.0.1:5460/. Optional CHROME_PATH.
 * Screenshots and a credential-free report are written to shots/social-audit/.
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const url = new URL(process.env.SOCIAL_URL ?? 'http://127.0.0.1:5460/')
assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
  !url.username && !url.password && !url.search && !url.hash, 'SOCIAL_URL must be an isolated HTTP loopback server')
// A local Vite origin alone does not prove that both upstreams are isolated.
for (const [path, expected] of [['/api/auth/registration-config', 200], ['/api/xianxia/main-adventurer', 401]]) {
  const response = await fetch(new URL(path, url), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.equal(response.headers.get('x-xianxia-mock'), 'contract', 'Use the local contract simulator on both proxies')
  assert.equal(response.status, expected)
  await response.body?.cancel()
}
const dir = 'shots/social-audit'
mkdirSync(dir, { recursive: true })
const report = { ok: false, startedAt: new Date().toISOString(), origin: url.origin, steps: [], screenshots: [], pageErrors: [], blockedRequests: 0 }
const action = name => `[data-action="${name}"]`
const peer = (name, id) => `${action(name)}[data-adventurer-id="${id}"]`
const desk = '[data-adventure-desk]'
const folio = '[data-social-folio][open]'
let active, browser
const players = []

async function player(label, mobile) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  const viewport = { width: mobile ? 390 : 1440, height: mobile ? 844 : 960, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 }
  await page.setViewport(viewport)
  page.setDefaultTimeout(45000)
  page.on('pageerror', error => report.pageErrors.push({ label, error: error.message }))
  await page.setRequestInterception(true)
  page.on('request', req => {
    const target = new URL(req.url())
    const localSocket = target.host === url.host && ['ws:', 'wss:'].includes(target.protocol)
    if (target.origin === url.origin || localSocket || ['data:', 'blob:', 'about:'].includes(target.protocol)) return req.continue()
    report.blockedRequests++
    return req.abort('blockedbyclient')
  })
  const suffix = randomBytes(5).toString('hex')
  const name = label + [...suffix.slice(0, 5)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')
  const user = { label, name, page, viewport, username: 'social_' + suffix, password: randomBytes(16).toString('hex') }
  players.push(user)
  return user
}

async function front(p, step) {
  active = p
  report.stage = `${p.label}: ${step}`
  await p.page.bringToFront()
  await p.page.waitForFunction(() => !document.hidden, { polling: 100, timeout: 15000 })
}
const visible = (p, selector, timeout = 45000) => p.page.waitForSelector(selector, { visible: true, timeout })
const gone = (p, selector) => p.page.waitForSelector(selector, { hidden: true })
async function press(p, selector) {
  const enabled = selector + ':not(:disabled)'
  await visible(p, enabled)
  // Wait for the enclosing Vue slide transition, and centre controls in nested scroll panes.
  await p.page.$eval(enabled, async el => {
    const panel = el.closest('.panel, dialog, .gate')
    if (panel) await Promise.allSettled(panel.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished))
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  })
  if (p.viewport.hasTouch) await p.page.tap(enabled)
  else await p.page.click(enabled)
}
const act = (p, name) => press(p, action(name))
async function closeDesk(p) { await act(p, 'close-adventure-desk'); await gone(p, desk) }
async function closeMail(p) { await act(p, 'social-close'); await gone(p, folio) }

// Observe the requests made by the UI. Never copy headers, sessions or auth responses into evidence.
async function response(p, method, path) {
  const r = await p.page.waitForResponse(res => {
    const u = new URL(res.url())
    return res.request().method() === method && u.origin === url.origin &&
      (typeof path === 'string' ? u.pathname === '/api/xianxia' + path : path.test(u.pathname))
  })
  assert.ok(r.ok(), `${method} ${path}: HTTP ${r.status()}`)
  return (await r.json()).data
}
async function post(p, selector, path) {
  const [data] = await Promise.all([response(p, 'POST', path), press(p, selector)])
  return data
}

async function shot(p, step, selector) {
  await visible(p, selector)
  const layout = await p.page.$eval(selector, async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await Promise.allSettled(el.getAnimations({ subtree: true }).filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished))
    const r = el.getBoundingClientRect()
    const panes = [el, ...el.querySelectorAll('.desk-body, .party-panel, [data-action=fellow-card]')]
    return { width: innerWidth, height: innerHeight, left: r.left, top: r.top, right: innerWidth - r.right, bottom: innerHeight - r.bottom,
      overflow: Math.max(document.documentElement.scrollWidth - innerWidth, ...panes.map(x => x.scrollWidth - x.clientWidth)) }
  })
  const path = `${dir}/${p.label}-${step}.png`
  await p.page.screenshot({ path })
  report.screenshots.push({ path, layout })
  assert.equal(layout.width, p.viewport.width)
  assert.equal(layout.height, p.viewport.height)
  assert.ok(Math.min(layout.left, layout.top, layout.right, layout.bottom) >= -1 && layout.overflow <= 1, `${step}: ${JSON.stringify(layout)}`)
}

async function credentials(p, signup) {
  await press(p, signup ? action('open-signup') : '.poster-actions .quiet:not([data-action])')
  const pass = `form input[autocomplete=${signup ? 'new' : 'current'}-password]`
  await visible(p, pass)
  await p.page.type('form input[autocomplete=username]', p.username)
  await p.page.type(pass, p.password)
  if (signup) await p.page.type('form input[placeholder="how others see you"]', 'Traveller ' + p.label)
  await press(p, '.gate form button[type=submit]')
  await gone(p, '.gate')
}

async function prepare(p) {
  await front(p, 'register and create')
  await p.page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await visible(p, action('open-signup'))
  assert.equal(await p.page.evaluate(async () => (await import(location.origin + '/src/api/social.ts')).socialSimulator), true,
    'Refusing to register: use VITE_SOCIAL_SIMULATOR=1 and the same isolated loopback proxy for game and auth')
  await credentials(p, true)
  await visible(p, '[data-onboarding]', 120000)
  await visible(p, action('character-name') + ':enabled')
  await p.page.type(action('character-name'), p.name)
  for (const field of ['gender', 'personality', 'skill', 'item-1', 'item-2']) {
    const selector = action('character-' + field)
    const choice = await p.page.$eval(selector, el => [...el.options].find(option => option.value && !option.disabled)?.value)
    assert.ok(choice, field)
    await p.page.select(selector, choice)
  }
  const hero = await post(p, action('character-create'), '/adventurers/create')
  const skip = action('skip-first-night')
  await visible(p, skip, 120000)
  // Opening the signed-in hall is what enables mail; observe the request before the click.
  const [caps] = await Promise.all([response(p, 'GET', '/social/capabilities'), press(p, skip)])
  assert.ok(caps.simulator === true && caps.direct === true && caps.party === true)
  await visible(p, action('toggle-hall-menu'))
  await p.page.waitForSelector('.scene-fade.on', { hidden: true })
  await act(p, 'toggle-hall-menu')
  await act(p, 'open-adventure-desk')
  p.id = hero.id
  await visible(p, '.travelling-as strong')
  await visible(p, action('explore-start') + ':enabled')
  assert.equal(await p.page.$eval('.travelling-as strong', el => el.textContent), p.name)
  report.steps.push({ step: 'registered-and-created', player: p.label, id: p.id, hero: p.name })
  await shot(p, 'ready', desk)
}

async function solo(p) {
  await front(p, 'solo sign-up')
  const { ticket } = await post(p, action('explore-start'), `/${p.id}/matchmaking/solo`)
  assert.equal(ticket.queue_type, 'solo')
  assert.equal(ticket.ready_member_threshold, 2, 'Start the isolated mock with --pair-solos')
  assert.deepEqual(ticket.members.map(m => m.adventurer_id), [p.id])
  report.steps.push({ step: 'solo', player: p.label, ticketId: ticket.id })
  await act(p, 'explore-wait-away')
  await gone(p, desk)
  return ticket.id
}

async function journal(p, other, previous) {
  await front(p, previous ? 'second joint log' : 'paired solos log')
  const lamp = action('journey-lamp') + '[data-phase=completed][data-log-id]' + (previous ? `:not([data-log-id="${previous}"])` : '')
  await visible(p, lamp, 90000)
  const id = await p.page.$eval(lamp, el => Number(el.dataset.logId))
  assert.ok(Number.isSafeInteger(id) && id > 0 && id !== previous)
  await press(p, lamp)
  const detail = `${action('journal-detail')}[data-log-id="${id}"]`
  await visible(p, `${detail} .status[data-status=completed]`)
  await visible(p, peer('journal-peer', other.id))
  assert.equal(await p.page.$(peer('journal-peer', p.id)), null)
  const story = await p.page.$eval(action('journal-story'), el => el.innerText)
  assert.ok(story.includes(p.name) && story.includes(other.name), 'Both travellers appear in the story')
  await shot(p, previous ? 'second-journal' : 'first-journal', desk)
  report.steps.push({ step: 'completed-journal', player: p.label, logId: id, peerId: other.id })
  return id
}

async function card(p, other) {
  await press(p, peer('journal-peer', other.id))
  const selector = peer('fellow-card', other.id)
  await visible(p, selector)
  await p.page.waitForFunction((s, name) => document.querySelector(s)?.innerText.includes(name), {}, selector, other.name)
}

async function appreciate(p, other, logId) {
  await front(p, 'calling card, like and follow')
  await card(p, other)
  const { log } = await post(p, action('fellow-like'), `/logs/${logId}/like`)
  assert.equal(log.like_info.liked_adventurer_id, other.id)
  await visible(p, action('fellow-liked'))
  const followed = await post(p, action('fellow-follow'), `/${other.id}/follow`)
  assert.equal(followed.adventurer_id, other.id)
  assert.equal(followed.is_followed, true)
  await visible(p, action('fellow-follow') + '[aria-pressed=true]')
  await p.page.waitForFunction(() => document.querySelector('.fellow-portrait img')?.naturalWidth === 232)
  await shot(p, 'calling-card', folio)
  await closeMail(p)
  report.steps.push({ step: 'liked-and-followed', player: p.label, peerId: other.id })
}

async function received(p, from, text) {
  const selector = `${action('mail-message')}[data-sender-id="${from.id}"]`
  await p.page.waitForFunction((s, body) => [...document.querySelectorAll(s)].some(el => el.innerText.includes(body)), {}, selector, text)
}
async function send(p, kind, id, text) {
  const input = action('mail-input')
  await visible(p, input + ':enabled:not([readonly])')
  await p.page.type(input, text)
  assert.equal(await p.page.$eval(input, el => el.value), text)
  const { message } = await post(p, action('mail-send'), `/social/${p.id}/${kind}/${id}`)
  assert.equal(message.sender.id, p.id)
  assert.equal(message.body, text)
  await received(p, p, text)
  report.steps.push({ step: 'sent-' + kind, player: p.label, id, messageId: message.id })
}

async function readDirect(p, from, text) {
  await visible(p, action('mail-alert'), 90000)
  await shot(p, 'crane', '.crane')
  await act(p, 'mail-alert')
  const thread = `${action('mail-thread')}[data-kind=direct][data-id="${from.id}"]`
  await Promise.all([response(p, 'POST', `/social/${p.id}/direct/${from.id}/read`), press(p, thread)])
  await received(p, from, text)
  await shot(p, 'direct-received', folio)
  report.steps.push({ step: 'read-direct', player: p.label, senderId: from.id })
}

async function exchange(a, b) {
  await front(b, 'sign out before message')
  await closeDesk(b)
  await act(b, 'toggle-hall-menu')
  await Promise.all([b.page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }), press(b, '.menu-account .menu-link')])
  await visible(b, action('open-signup'))
  assert.ok(await b.page.evaluate(() => !sessionStorage.getItem('xianxia.session')))
  report.steps.push({ step: 'B-signed-out' })
  await front(a, 'send offline letter')
  await card(a, b)
  await act(a, 'fellow-write')
  const letter = '谢谢你在溪边等我！明早一起去青牛镇吗？'
  const reply = '好呀，我在酒馆门前等你。'
  await send(a, 'direct', b.id, letter)
  await shot(a, 'offline-letter', folio)
  await closeMail(a)
  await closeDesk(a)
  await front(b, 'sign back in and reply')
  await credentials(b, false)
  await visible(b, action('toggle-hall-menu'), 120000)
  await readDirect(b, a, letter)
  await send(b, 'direct', a.id, reply)
  await closeMail(b)
  await front(a, 'read reply')
  await readDirect(a, b, reply)
  await closeMail(a)
}

async function invite(a, b, logId, prior) {
  await front(a, prior ? 'invite again' : 'invite from journal')
  if (!prior) {
    await act(a, 'toggle-hall-menu')
    await act(a, 'open-adventure-log')
    await press(a, `${action('journal-open-log')}[data-log-id="${logId}"]`)
  }
  await card(a, b)
  await act(a, 'fellow-invite')
  if (!prior) {
    const routeSelector = action('fellow-route')
    await visible(a, routeSelector)
    const selected = await a.page.$eval(routeSelector, el => el.value)
    assert.ok(selected, 'Invitation uses the default available destination')
    await a.page.select(routeSelector, selected)
  }
  const { invite } = await post(a, action('fellow-confirm'), /^\/api\/xianxia\/matchmaking\/\d+\/invite$/)
  assert.equal(invite.target_adventurer_id, b.id)
  assert.equal(invite.inviter_adventurer.id, a.id)
  await visible(a, action('invitation-sent'))
  if (prior) {
    assert.notEqual(invite.id, prior.id)
    assert.equal(invite.ticket_id, prior.ticket_id)
    await act(a, 'fellow-party')
    await visible(a, '.party-panel')
  } else await closeMail(a)
  report.steps.push({ step: 'invited', inviteId: invite.id, ticketId: invite.ticket_id, target: b.id })
  return { id: invite.id, ticket_id: invite.ticket_id }
}

async function answer(b, invitation, accept) {
  const choice = accept ? 'accept' : 'decline'
  await front(b, choice)
  await visible(b, action('invite-alert'), 90000)
  await act(b, 'invite-alert')
  const row = `.party-invite[data-invite-id="${invitation.id}"]`
  await visible(b, row)
  await shot(b, 'invite-' + choice, desk)
  const result = await post(b, `${row} .party-${choice}`, `/matchmaking/invites/${invitation.id}/${choice}`)
  await gone(b, row)
  await visible(b, '.party-refresh:enabled')
  report.steps.push({ step: choice, inviteId: invitation.id })
  if (accept) {
    assert.equal(result.ticket.id, invitation.ticket_id)
    assert.equal(result.ticket.is_owner, false)
    return result.ticket.thread_id
  }
  assert.equal(result.declined, true)
  assert.equal(await b.page.$('.party-mine'), null)
  await closeDesk(b)
}

async function party(p, other, ticketId) {
  await front(p, 'verify group')
  await press(p, '.party-refresh')
  const team = `.party-mine[data-ticket-id="${ticketId}"]`
  await visible(p, `${team} .party-member[data-adventurer-id="${other.id}"]`)
  const ids = await p.page.$$eval(`${team} .party-member`, rows => rows.map(el => Number(el.dataset.adventurerId)))
  assert.deepEqual(ids.sort((x, y) => x - y), [p.id, other.id].sort((x, y) => x - y))
  await shot(p, 'party', desk)
  report.steps.push({ step: 'party-members', player: p.label, ticketId, memberIds: ids })
}

async function run() {
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--hide-scrollbars',
      '--disable-background-networking', '--no-proxy-server'],
  })
  const a = await player('A', false), b = await player('B', true)
  report.viewports = players.map(p => ({ player: p.label, ...p.viewport }))
  await prepare(a)
  await prepare(b)
  assert.notEqual(a.id, b.id)
  // The first solo remains queued until the second solo signup arrives.
  const firstTicket = await solo(a)
  assert.notEqual(await solo(b), firstTicket)
  const first = await journal(a, b)
  assert.equal(await journal(b, a), first)
  report.firstLogId = first
  await appreciate(a, b, first)
  await appreciate(b, a, first)
  await exchange(a, b)
  const rejected = await invite(a, b, first)
  await answer(b, rejected, false)
  const accepted = await invite(a, b, first, rejected)
  const thread = await answer(b, accepted, true)
  assert.ok(Number.isSafeInteger(thread) && thread > 0)
  const plan = '山路有雾，我带了灯。'
  const home = '我们平安归来啦，下回见！'
  await party(b, a, accepted.ticket_id)
  await press(b, '.party-thread')
  await send(b, 'party', thread, plan)
  await closeMail(b)
  await closeDesk(b)
  await party(a, b, accepted.ticket_id)
  await press(a, '.party-thread')
  await received(a, b, plan)
  await shot(a, 'party-letters', folio)
  await closeMail(a)
  const { ticket } = await post(a, '.party-start', `/matchmaking/${accepted.ticket_id}/start`)
  assert.equal(ticket.status, 'queued')
  assert.equal(ticket.thread_id, thread)
  await visible(a, '.party-refresh:enabled')
  await closeDesk(a)
  const second = await journal(a, b, first)
  assert.equal(await journal(b, a, first), second)
  report.secondLogId = second
  await act(b, 'journal-thread')
  await received(b, b, plan)
  await send(b, 'party', thread, home)
  await front(a, 'continue same conversation after return')
  await act(a, 'journal-thread')
  await received(a, b, plan)
  await received(a, b, home)
  await shot(a, 'after-return', folio)
  report.steps.push({ step: 'continued-party-conversation', threadId: thread, logId: second })
  assert.deepEqual(report.pageErrors, [])
  assert.equal(report.blockedRequests, 0, 'Non-local resources were requested')
  report.ok = true
}

function redact(value) {
  let text = String(value).replace(/\b[a-f0-9]{64}\b/gi, '[redacted]')
  for (const p of players) text = text.replaceAll(p.username, '[account]').replaceAll(p.password, '[redacted]')
  return text
}

try {
  await run()
} catch (error) {
  process.exitCode = 1
  report.failure = redact(error.stack ?? error)
  if (active && !(await active.page.$('.gate').catch(() => true))) {
    await active.page.screenshot({ path: `${dir}/failure-${active.label}.png` }).catch(() => {})
  }
} finally {
  await browser?.close()
  report.finishedAt = new Date().toISOString()
  const json = JSON.stringify(report, (_, v) => typeof v === 'string' ? redact(v) : v, 2)
  assert.ok(players.every(p => !json.includes(p.username) && !json.includes(p.password)), 'Report must not contain credentials')
  writeFileSync(`${dir}/report.json`, json + '\n')
  console.log(json)
}

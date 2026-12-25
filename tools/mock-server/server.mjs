/**
 * 本地契约模拟器（开发期用，不进构建产物）。
 *
 * 依据修仙包 routes.py 与 services 的只读真源回放本地写接口；不访问真实后端。
 * 默认内存。可选 --state-file .tmp/social-mock-demo.json 仅保存此模拟服的领域状态。
 * 启动：node tools/mock-server/server.mjs --port 5311；--pair-solos 让单排等待另一名玩家。
 * 仅监听本机；指定 --state-file 后每个进程独占一个 .tmp/social-mock-* 文件，重启需重新登录。
 * 扩展标识：登录后 GET /api/xianxia/social/capabilities 的 data.simulator 为 true。
 */
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GameError, creationOptions, deposit, roster, selected, saveCharacter, initializeInventory } from './characters.mjs'
import { logsPage, logDetail, likeLog } from './adventures.mjs'
import { canLogin, hashPassword, openWorld, owns } from './world.mjs'
import { matchmaking, advance } from './matchmaking.mjs'
import { profile, social, follow } from './social.mjs'
import {
  initializeMarket, listings, myListings, sell, buy, cancelListing,
  submitOffer, getOffersForListing, cancelOffer, rejectOffer, acceptOffer, getMyOffers,
  createBuyOrder, listBuyOrders, myBuyOrders, cancelBuyOrder, submitBuyOffer,
  getOffersForOrder, cancelBuyOffer, rejectBuyOffer, acceptBuyOffer, getMyBuyOffers, acceptBuyOffers,
  slotInfo, purchaseSlots, updateWantNote,
  auctionSummary, auctionLots, auctionHistory, placeAuctionBid, cancelAuctionBid,
} from './market.mjs'
import { initializeCommissions, commissionBoard, acceptCommission, cancelCommission, claimCommission } from './commissions.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const portIndex = args.indexOf('--port')
const port = portIndex >= 0 ? Number(args[portIndex + 1]) : 5311
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))
const fileIndex = args.indexOf('--state-file')
if (fileIndex >= 0 && !args[fileIndex + 1]) throw new Error('--state-file 需要文件名')
const { world, commit } = openWorld(fileIndex >= 0 ? args[fileIndex + 1] : undefined)
world.pairSolos = args.includes('--pair-solos')
const seatsFixture = read('src/data/fixtures/tavern-seats.real.json')
const drinksFixture = read('src/data/fixtures/tavern-drinks.real.json')
const foodsFixture = read('src/data/fixtures/tavern-foods.real.json')
const commissionsFixture = read('src/data/fixtures/api/commissions.json')
const buildingsFixture = read('src/data/fixtures/api/buildings.json')
const buildingRows = buildingsFixture.data.buildings.map(row => ({ ...row }))
const seats = seatsFixture.data.seats.map((seat) => ({ ...seat, adventurer: null, drink: null, food: null, chatter: null, incoming_treat_requests: [] }))
const drinks = drinksFixture.data.drinks
const foods = foodsFixture.data.foods

let requests = 0
const sessions = new Map()
const byName = username => world.accounts.find(a => a.user.username === username)

const envelope = (code, data, message = 'success') => JSON.stringify({ code, data, message })
function send(res, status, body) {
  if (res.req.method !== 'GET' && status < 300) commit()
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'x-xianxia-mock': 'contract' })
  res.end(body)
}
function newState(account) {
  const state = { accountId: account.id, username: account.username, heroes: [], mainId: null, reservation: null, followed: [], beastMode: 'none', commissionItems: [], commissionSlots: { junior: 0, intermediate: 0, advanced: 1 }, commissionLastRefill: null, partyRewards: [], nextPartyRewardId: 1, lastDispatch: null }
  initializeCommissions(state, commissionsFixture)
  return state
}
function seedDemoAccount() {
  const demo = { id: 8, username: 'xixi_tavern', display_name: '修仙分部管理' }
  world.accounts.push({ user: demo })
  const state = newState(demo)
  state.heroes.push({ id: 1001, name: '云中鹤', gender: '男', personality: '勇毅', level: 18, status: 'idle', hp: 100, max_hp: 100, gold: 120, contribution: Number(commissionsFixture.data.contribution) || 24, contribution_total: Number(commissionsFixture.data.contribution_total) || 20, skills: [{ id: 1, name: '引气诀', description: '引天地灵气入体，调息凝神。' }], equipments: [{ id: 1, name: '青木剑', type: 'weapon', rarity: 'common', description: '轻巧的练习用剑。' }, { id: 3, name: '护身符', type: 'accessory', rarity: 'common', description: '以朱砂绘成的护身灵符。' }], created_at: new Date().toISOString() })
  state.mainId = 1001
  world.states.push(state)
}
if (!byName('xixi_tavern')) seedDemoAccount()
for (const state of world.states) for (const hero of state.heroes) initializeInventory(world, hero)
initializeMarket(world)

function issueToken(account) {
  const token = randomBytes(32).toString('hex')
  sessions.set(token, account)
  return token
}
function authAccount(req) {
  const token = (req.headers.authorization ?? '').match(/^Bearer\s+(.+)$/)?.[1]
  if (!token) return null
  if (/^dev-session-xixi_tavern-\d+$/.test(token)) return byName('xixi_tavern').user
  return sessions.get(token) ?? null
}
async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 64 * 1024) throw new GameError('请求体过长', 413)
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  let value
  try { value = JSON.parse(text) } catch { throw new GameError('请求体不是有效 JSON') }
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new GameError('请求体必须是 JSON 对象')
  return value
}
function seatSnapshot(state) {
  return { server_time: new Date().toISOString(), seats: seats.map(seat => {
    const person = seat.adventurer
    return person ? { ...seat, adventurer: { ...person, is_mine: owns(state, person.id) } } : seat
  }) }
}
function vacantSeats(key) {
  const data = read(`src/data/fixtures/api/${key}_seats.json`).data
  return { ...data, server_time: new Date().toISOString(), seats: data.seats.map(seat => ({
    ...seat, adventurer: null, chatter: null, drink: null, tea: null,
  })) }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    const path = url.pathname
    requests += 1
    const auth = req.headers.authorization ?? ''
    const isAuthEntry = path === '/api/auth/registration-config' || path === '/api/auth/login' || path === '/api/auth/register'
    let account = null
    if (!isAuthEntry) {
      if (!auth.startsWith('Bearer ')) return send(res, 401, envelope(401, null, '登录已失效，请重新登录'))
      account = authAccount(req)
      if (!account) return send(res, 401, envelope(401, null, '登录已失效，请重新登录'))
    }
    // 等完整请求到达后同步校验、变更、落盘；并发重试无法穿过校验窗口。
    const input = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {}
    if (advance(world)) commit()

    // —— 平台账号（注册/登录） ——
    if (req.method === 'GET' && path === '/api/auth/registration-config') {
      return send(res, 200, envelope(200, { registration_mode: 'open', registration_open: true, invite_required: false, invite_optional: false, default_account_level: 1 }))
    }
    if (req.method === 'POST' && path === '/api/auth/register') {
      const body = input
      const username = typeof body.username === 'string' ? body.username.trim() : ''
      const password = typeof body.password === 'string' ? body.password : ''
      if (!username || !password) return send(res, 400, envelope(400, null, '用户名和密码必填'))
      if (byName(username)) throw new GameError('用户名已存在', 409)
      const created = { id: world.next.account++, username, display_name: typeof body.display_name === 'string' && body.display_name.trim() ? body.display_name.trim() : username }
      world.accounts.push({ user: created, ...hashPassword(password) })
      world.states.push(newState(created))
      return send(res, 201, envelope(201, { token: issueToken(created), user: created }, '注册成功'))
    }
    if (req.method === 'POST' && path === '/api/auth/login') {
      const candidate = byName(typeof input.username === 'string' ? input.username.trim() : '')
      if (!canLogin(candidate, input.password)) throw new GameError('用户名或密码错误', 401)
      return send(res, 200, envelope(200, { token: issueToken(candidate.user), user: candidate.user }))
    }
    if (req.method === 'GET' && path === '/api/auth/me') return send(res, 200, envelope(200, account))
    if (!account) throw new GameError('请求不存在', 404)
    const state = world.states.find(s => s.accountId === account.id)
    const gamePath = path.startsWith('/api/xianxia/') ? path.slice('/api/xianxia'.length) : ''
    const ok = data => send(res, 200, envelope(200, data))
    if (gamePath.startsWith('/social/')) return ok(social(world, state, req.method, gamePath.slice(8), input))
    const heroPath = gamePath.match(/^\/(\d+)(?:\/(follow|unfollow))?$/)
    if (heroPath && req.method === 'GET' && !heroPath[2]) return ok(profile(world, state, Number(heroPath[1])))
    if (heroPath && req.method === 'POST' && heroPath[2]) return ok(follow(world, state, Number(heroPath[1]), heroPath[2] === 'follow'))
    const currencies = gamePath.match(/^\/(\d+)\/currencies$/)
    if (req.method === 'GET' && currencies) {
      const id = Number(currencies[1])
      const hero = selected(state, id)
      if (!hero) {
        if (!world.states.some(other => owns(other, id))) throw new GameError('冒险者不存在', 404)
        throw new GameError('只能查看自己冒险者的货币', 403)
      }
      return ok({ gold: hero.gold, spirit_stone: hero.spirit_stone })
    }

    if (req.method === 'GET' && gamePath === '/market/listings') return ok(listings(world, url.searchParams))
    if (req.method === 'GET' && gamePath === '/market/my') return ok(myListings(world, state))
    if (req.method === 'POST' && gamePath === '/market/listings') return send(res, 201, envelope(201, sell(world, state, input)))
    const listingPatch = gamePath.match(/^\/market\/listings\/(\d+)$/)
    if (req.method === 'PATCH' && listingPatch) return ok(updateWantNote(world, state, Number(listingPatch[1]), input))
    if (req.method === 'GET' && gamePath === '/market/slot-info') return ok(slotInfo(world, state, url.searchParams))
    if (req.method === 'POST' && gamePath === '/market/purchase-slots') return ok(purchaseSlots(world, state, input))
    if (req.method === 'GET' && gamePath === '/market/my-offers') return ok(getMyOffers(world, state))
    if (req.method === 'GET' && gamePath === '/market/my-buy-offers') return ok(getMyBuyOffers(world, state))
    if (req.method === 'GET' && gamePath === '/market/buy-orders') return ok(listBuyOrders(world, state, url.searchParams))
    if (req.method === 'POST' && gamePath === '/market/buy-orders') return send(res, 201, envelope(201, createBuyOrder(world, state, input)))
    if (req.method === 'GET' && gamePath === '/market/my-buy-orders') return ok(myBuyOrders(world, state))
    if (req.method === 'GET' && gamePath === '/secret-auction/summary') return ok(auctionSummary(world))
    if (req.method === 'GET' && gamePath === '/secret-auction/lots') return ok(auctionLots(world, state, url.searchParams))
    if (req.method === 'GET' && gamePath === '/secret-auction/history') return ok(auctionHistory(world, state, url.searchParams))
    const auctionBid = gamePath.match(/^\/secret-auction\/lots\/(\d+)\/bid$/)
    if (auctionBid && req.method === 'POST') return ok(placeAuctionBid(world, state, Number(auctionBid[1]), input))
    if (auctionBid && req.method === 'DELETE') return ok(cancelAuctionBid(world, state, Number(auctionBid[1]), input))

    const trade = gamePath.match(/^\/market\/listings\/(\d+)\/(buy|cancel)$/)
    if (req.method === 'POST' && trade) {
      const id = Number(trade[1])
      return ok(trade[2] === 'buy' ? buy(world, state, id, input) : cancelListing(world, state, id))
    }
    const listingOffers = gamePath.match(/^\/market\/listings\/(\d+)\/offers$/)
    if (req.method === 'GET' && listingOffers) return ok(getOffersForListing(world, state, Number(listingOffers[1])))
    if (req.method === 'POST' && listingOffers) return send(res, 201, envelope(201, submitOffer(world, state, Number(listingOffers[1]), input)))
    const offerAction = gamePath.match(/^\/market\/listings\/(\d+)\/offers\/(\d+)\/(accept|reject)$/)
    if (req.method === 'POST' && offerAction) {
      const [, listingId, offerId, action] = offerAction
      return ok(action === 'accept'
        ? acceptOffer(world, state, Number(listingId), Number(offerId))
        : rejectOffer(world, state, Number(listingId), Number(offerId)))
    }
    const cancelOfferMatch = gamePath.match(/^\/market\/offers\/(\d+)\/cancel$/)
    if (req.method === 'POST' && cancelOfferMatch) return ok(cancelOffer(world, state, Number(cancelOfferMatch[1])))

    const orderAction = gamePath.match(/^\/market\/buy-orders\/(\d+)\/(cancel|offers)$/)
    if (orderAction) {
      const orderId = Number(orderAction[1])
      if (orderAction[2] === 'cancel' && req.method === 'POST') return ok(cancelBuyOrder(world, state, orderId))
      if (orderAction[2] === 'offers' && req.method === 'GET') return ok(getOffersForOrder(world, state, orderId))
      if (orderAction[2] === 'offers' && req.method === 'POST') return send(res, 201, envelope(201, submitBuyOffer(world, state, orderId, input)))
    }
    const acceptBuyBatch = gamePath.match(/^\/market\/buy-orders\/(\d+)\/offers\/accept$/)
    if (req.method === 'POST' && acceptBuyBatch) return ok(acceptBuyOffers(world, state, Number(acceptBuyBatch[1]), input.offer_ids))
    const buyOfferAction = gamePath.match(/^\/market\/buy-orders\/(\d+)\/offers\/(\d+)\/(accept|reject)$/)
    if (req.method === 'POST' && buyOfferAction) {
      const [, orderId, offerId, action] = buyOfferAction
      return ok(action === 'accept'
        ? acceptBuyOffer(world, state, Number(orderId), Number(offerId))
        : rejectBuyOffer(world, state, Number(orderId), Number(offerId)))
    }
    const cancelBuyOfferMatch = gamePath.match(/^\/market\/buy-offers\/(\d+)\/cancel$/)
    if (req.method === 'POST' && cancelBuyOfferMatch) return ok(cancelBuyOffer(world, state, Number(cancelBuyOfferMatch[1])))

    // —— 创角、预约、主控（均只读写当前账号） ——
    if (req.method === 'GET' && path === '/api/xianxia/creation-options') return send(res, 200, envelope(200, creationOptions(state)))
    if (req.method === 'POST' && path === '/api/xianxia/reserve') {
      const reservation = saveCharacter(world, state, input, 'reserve')
      return send(res, 201, envelope(201, reservation, '预约成功'))
    }
    if (req.method === 'GET' && path === '/api/xianxia/reservation-status') return send(res, 200, envelope(200, state.reservation ?? null))
    if (req.method === 'POST' && path === '/api/xianxia/reservation/cancel') {
      if (!state.reservation) throw new GameError('你没有待处理的预约')
      state.reservation = null
      return send(res, 200, envelope(200, { cancelled: true }))
    }
    if (req.method === 'PUT' && path === '/api/xianxia/reservation/update') {
      return send(res, 200, envelope(200, saveCharacter(world, state, input, 'update')))
    }
    if (req.method === 'POST' && path === '/api/xianxia/adventurers/create') {
      if (!creationOptions(state).direct_creation_enabled) throw new GameError('当前酒馆未开放直接创建，请先提交预约')
      return send(res, 201, envelope(201, saveCharacter(world, state, input, 'create'), '创建成功'))
    }
    if (req.method === 'GET' && path === '/api/xianxia/main-adventurer') return send(res, 200, envelope(200, roster(state)))
    // /list is the account's own character cards (including fallen/archived); the real route returns a bare array.
    if (req.method === 'GET' && path === '/api/xianxia/list') {
      return send(res, 200, envelope(200, state.heroes.map(({ id, name, level, status }) => ({ id, name, level, status }))))
    }
    const mainMatch = path.match(/^\/api\/xianxia\/(\d+)\/main-adventurer$/)
    if (req.method === 'POST' && mainMatch) {
      const hero = state.heroes.find(item => item.id === Number(mainMatch[1]))
      if (!hero) throw new GameError('修士不存在', 404)
      if (hero.status === 'dead' || hero.status === 'archived') throw new GameError(`${hero.name} 已死亡或封存，不能设为操控角色`)
      state.mainId = hero.id
      return send(res, 200, envelope(200, { main_adventurer_id: hero.id, name: hero.name }))
    }

    if (/^\/(?:\d+\/)?matchmaking\//.test(gamePath)) {
      return ok(matchmaking(world, state, req.method, gamePath, input, url.searchParams))
    }
    if (req.method === 'GET' && gamePath === '/logs') return ok(logsPage(world, state, url.searchParams))
    const logMatch = gamePath.match(/^\/logs\/(\d+)(\/like)?$/)
    if (logMatch && req.method === 'GET' && !logMatch[2]) return ok(logDetail(world, state, Number(logMatch[1])))
    if (logMatch && req.method === 'POST' && logMatch[2]) return ok(likeLog(world, state, Number(logMatch[1]), input.to_adventurer_id))

    // —— 委托（余额与进行中的委托按角色归属） ——
    if (req.method === 'GET' && path === '/api/xianxia/commissions') {
      const raw = url.searchParams.get('adventurer_id')
      const adventurerId = raw != null && /^\d+$/.test(raw) ? Number(raw) : null
      return send(res, 200, envelope(200, commissionBoard(state, adventurerId)))
    }
    const commissionAction = path.match(/^\/api\/xianxia\/commissions\/(\d+)\/(accept|cancel|claim)$/)
    if (req.method === 'POST' && commissionAction) {
      const id = Number(commissionAction[1])
      const result = commissionAction[2] === 'accept' ? acceptCommission(state, id, input) : commissionAction[2] === 'cancel' ? cancelCommission(state, id) : claimCommission(state, id, input)
      return send(res, 200, envelope(200, result))
    }
    const departMatch = path.match(/^\/api\/xianxia\/(\d+)\/start-party-departure\/(\d+)$/)
    if (req.method === 'POST' && departMatch) {
      const acceptedCommission = state.commissionItems.find(item => item.status === 'accepted' && item.accepted_by_user_id === state.accountId)
      if (!acceptedCommission) return send(res, 400, envelope(400, null, '还没有接下的委托'))
      const dispatchCounter = world.next.dispatch++
      state.lastDispatch = { id: dispatchCounter, partyId: Number(departMatch[2]) }
      return send(res, 200, envelope(200, { dispatch_id: dispatchCounter, party_id: Number(departMatch[2]) }))
    }
    const reportMatch = path.match(/^\/api\/xianxia\/campaign-hall\/(\d+)\/reports$/)
    if (req.method === 'GET' && reportMatch) {
      const log = world.logs.find(l => l.id === Number(reportMatch[1]) && l.memberIds.some(id => owns(state, id)))
      return ok({ reports: log ? [{ id: log.id, title: `${log.partyName} · 战报`, summary: log.result_summary, member_updates: log.fullLog.member_updates, created_at: log.createdAt }] : [] })
    }

    // —— 原有酒馆、场景、灵兽接口（保留既有测试行为） ——
    if (req.method === 'GET' && path === '/api/xianxia/tavern/seats') return send(res, 200, envelope(200, seatSnapshot(state)))
    if (req.method === 'POST' && path === '/api/xianxia/__beast') {
      state.beastMode = input.mode === 'demo' ? 'demo' : 'none'
      return send(res, 200, JSON.stringify({ mode: state.beastMode }))
    }
    if (req.method === 'GET' && path === '/api/xianxia/my/beasts') {
      if (state.beastMode !== 'demo') return send(res, 404, envelope(404, null, '还没有灵兽'))
      return send(res, 200, envelope(200, { beasts: [{ id: 9001, life_id: 'life-demo-0001', name: '团子', species: '云纹灵狐', level: 12, rarity: 'rare', marks: [{ key: 'first_bond', name: '初契' }, { key: 'frost_mark', name: '霜纹' }, { key: 'moon_mark', name: '望月' }] }] }))
    }
    if (req.method === 'GET' && path === '/api/xianxia/buildings') return send(res, 200, envelope(200, { ...buildingsFixture.data, buildings: buildingRows }))
    if (req.method === 'GET' && gamePath === '/dormitory') return ok({ rooms: [], page: 1, pages: 0, per_page: 12, total: 0, has_next: false, has_prev: false, server_time: new Date().toISOString() })
    if (req.method === 'GET' && gamePath === '/tea-house/seats') return ok(vacantSeats('tea-house'))
    if (req.method === 'GET' && path === '/api/xianxia/tea-house/teas') return send(res, 200, envelope(200, read('src/data/fixtures/api/tea-house_teas.json').data))
    if (req.method === 'GET' && gamePath === '/hot-spring/seats') return ok(vacantSeats('hot-spring'))
    if (req.method === 'GET' && path === '/api/xianxia/hot-spring/drinks') return send(res, 200, envelope(200, read('src/data/fixtures/api/hot-spring_drinks.json').data))
    if (req.method === 'GET' && path === '/api/xianxia/tavern/drinks') return send(res, 200, envelope(200, { drinks }))
    if (req.method === 'GET' && path === '/api/xianxia/tavern/foods') return send(res, 200, envelope(200, { foods }))

    const seatMatch = path.match(/^\/api\/xianxia\/tavern\/seats\/(\d+)\/(sit|leave|order|order-food)$/)
    if (req.method === 'POST' && seatMatch) {
      const seat = seats.find(item => item.id === Number(seatMatch[1]))
      if (!seat) return send(res, 404, envelope(404, null, '座位不存在'))
      const payload = input
      const action = seatMatch[2]
      if (action === 'sit') {
        if (seat.adventurer) return send(res, 400, envelope(400, null, '这个座位已经有人了'))
        const hero = payload.adventurer_id != null ? state.heroes.find(item => item.id === Number(payload.adventurer_id)) : selected(state)
        if (!hero) return send(res, 400, envelope(400, null, '你当前没有可操作的存活修士'))
        if (hero.status === 'dead' || hero.status === 'archived' || hero.status === 'exploring') return send(res, 400, envelope(400, null, '当前状态无法入座'))
        if (seats.some(s => s.adventurer?.id === hero.id)) throw new GameError('该修士已有座位')
        seat.adventurer = { id: hero.id, name: hero.name }
        return send(res, 200, envelope(200, { seat_id: seat.id }))
      }
      if (!seat.adventurer) return send(res, 400, envelope(400, null, '这个座位没有人'))
      if (!owns(state, seat.adventurer.id)) throw new GameError('只能操作自己的冒险者')
      if (action === 'leave') { seat.adventurer = null; seat.drink = null; seat.food = null; return send(res, 200, envelope(200, { seat_id: seat.id })) }
      const hero = state.heroes.find(item => item.id === seat.adventurer.id)
      if (!hero) return send(res, 400, envelope(400, null, '这个座位不属于当前账号'))
      if (action === 'order') {
        const drink = drinks.find(item => item.key === payload.drink_key)
        if (!drink) return send(res, 404, envelope(404, null, '没有这款酒'))
        if (hero.gold < drink.price) return send(res, 400, envelope(400, null, `铜钱不足，点不起这杯『${drink.name}』`))
        hero.gold -= drink.price
        seat.drink = { key: drink.key, name: drink.name, icon: drink.icon, price: drink.price, text: '端起来抿了一口，没说话。' }
        return send(res, 200, envelope(200, { seat_id: seat.id, drink: seat.drink, gold_balance: hero.gold }))
      }
      const food = foods.find(item => item.key === payload.food_key)
      if (!food) return send(res, 404, envelope(404, null, '没有这道菜'))
      if (hero.gold < food.price) return send(res, 400, envelope(400, null, `铜钱不足，点不起这盘『${food.name}』`))
      hero.gold -= food.price
      seat.food = { key: food.key, name: food.name, icon: food.icon, price: food.price, expires_at: new Date(Date.now() + 30 * 60_000).toISOString() }
      return send(res, 200, envelope(200, { seat_id: seat.id, food: seat.food, gold_balance: hero.gold }))
    }

    if (req.method === 'POST' && path === '/api/xianxia/__contribution') {
      const hero = selected(state)
      if (!hero) throw new GameError('你当前没有可操作的存活修士')
      const payload = input
      if (typeof payload.value === 'number') hero.contribution = payload.value
      return send(res, 200, JSON.stringify({ contribution: hero.contribution }))
    }
    // Test control: seed a warehouse stack so barter/buy-order probes do not depend on starter equipment.
    if (req.method === 'POST' && path === '/api/xianxia/__warehouse-item') {
      const hero = selected(state)
      if (!hero) throw new GameError('你当前没有可操作的存活修士')
      const name = typeof input.name === 'string' ? input.name.trim() : ''
      const quantity = input.quantity
      if (!name || !Number.isSafeInteger(quantity) || quantity < 1) throw new GameError('name 与正整数 quantity 必填')
      const item = deposit(world, hero, {
        name, type: typeof input.type === 'string' ? input.type : 'material',
        rarity: typeof input.rarity === 'string' ? input.rarity : 'common',
        desc: typeof input.desc === 'string' ? input.desc : '',
      }, quantity)
      return send(res, 200, JSON.stringify({ item }))
    }
    if (req.method === 'POST' && path === '/api/xianxia/__gold') {
      const hero = selected(state)
      if (!hero) throw new GameError('你当前没有可操作的存活修士')
      const payload = input
      if (typeof payload.value === 'number') hero.gold = payload.value
      return send(res, 200, JSON.stringify({ gold: hero.gold }))
    }
    // Test control: this mock never kills anyone through gameplay, so probes can set the state.
    if (req.method === 'POST' && path === '/api/xianxia/__hero-status') {
      const payload = input
      const allowed = ['idle', 'resting', 'dead', 'archived']
      const hero = state.heroes.find(item => item.id === Number(payload.adv_id))
      if (!hero || !allowed.includes(payload.status)) throw new GameError('无效的角色或状态')
      hero.status = payload.status
      return send(res, 200, JSON.stringify({ id: hero.id, status: hero.status }))
    }
    // Test control: toggle a building status/disabled flag without editing the captured fixture.
    if (req.method === 'POST' && path === '/api/xianxia/__building') {
      if (input.reset === true) {
        buildingRows.length = 0
        buildingRows.push(...buildingsFixture.data.buildings.map(row => ({ ...row })))
        return send(res, 200, JSON.stringify({ reset: true, count: buildingRows.length }))
      }
      const row = buildingRows.find(item => item.id === Number(input.id))
      if (!row) throw new GameError('建筑不存在')
      if (input.status != null) {
        if (!['locked', 'building', 'built', 'upgrading'].includes(input.status)) throw new GameError('无效的建筑状态')
        row.status = input.status
      }
      if (input.disabled != null) row.disabled = Boolean(input.disabled)
      return send(res, 200, JSON.stringify({ id: row.id, status: row.status, disabled: row.disabled }))
    }
    if (req.method === 'GET' && path === '/__stats') return send(res, 200, JSON.stringify({ requests, gold: selected(state)?.gold ?? 0 }))
    return send(res, 404, envelope(404, null, 'not found'))
  } catch (error) {
    if (error instanceof GameError) return send(res, error.status, envelope(error.status, null, error.message))
    console.error('[contract] request failed', error)
    if (!res.headersSent) send(res, 500, envelope(500, null, '模拟器内部错误'))
  }
})

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(port, '127.0.0.1', () => {
    console.log(`[contract] 契约模拟器 http://127.0.0.1:${server.address().port}  座位=${seats.length} 酒=${drinks.length} 餐=${foods.length}`)
  })
}
export { server }

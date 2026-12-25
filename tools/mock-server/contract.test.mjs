import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { server } from './server.mjs'

before(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
})
after(() => server.close())

function client(token) {
  return async (path, body, expected = 200, method = body === undefined ? 'GET' : 'POST') => {
    const prefix = path === '/__stats' ? '' : path.startsWith('/auth/') ? '/api' : '/api/xianxia'
    const url = `http://127.0.0.1:${server.address().port}${prefix}${path}`
    const response = await fetch(url, {
      method, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    })
    const data = await response.json()
    assert.equal(response.status, expected, `${method} ${path} ${data.message}`)
    if (!('code' in data)) return data // test controls
    assert.equal(data.code, expected)
    return data.data
  }
}
async function session(username, login = false) {
  const path = login ? '/auth/login' : '/auth/register'
  const result = await client()(path, { username, password: 'demo-password' }, login ? 200 : 201)
  return client(result.token)
}
async function draft(api, name) {
  const opts = await api('/creation-options')
  assert.ok(opts.direct_creation_enabled)
  return {
    name, gender: opts.genders[0], personality: opts.personalities[0],
    skill_template_id: opts.skills[0].id, item_ids: opts.items.slice(0, 2).map(i => i.id),
  }
}

test('mock identity header marks auth and protected preflight responses', async () => {
  const base = `http://127.0.0.1:${server.address().port}`
  const config = await fetch(`${base}/api/auth/registration-config`)
  assert.equal(config.status, 200)
  assert.equal(config.headers.get('x-xianxia-mock'), 'contract')
  const protectedResponse = await fetch(`${base}/api/xianxia/main-adventurer`)
  assert.equal(protectedResponse.status, 401)
  assert.equal(protectedResponse.headers.get('x-xianxia-mock'), 'contract')
})

test('empty accounts, reservation edits and selected hero survive a new login', async () => {
  const api = await session('roster')
  const other = await session('other')
  assert.deepEqual(await api('/main-adventurer'), { main_adventurer_id: null, candidates: [] })
  await api('/matchmaking/available-dungeons', undefined, 400)
  const body = await draft(api, '青岚')
  await api('/adventurers/create', { ...body, item_ids: [1, 1] }, 400)
  const reservation = await api('/reserve', body, 201)
  assert.equal(reservation.status, 'pending')
  assert.equal(await other('/reservation-status'), null)
  await api('/reservation/update', { name: '青霜' }, 200, 'PUT')
  const pending = await (await session('roster', true))('/reservation-status')
  assert.equal(pending.id, reservation.id)
  assert.equal(pending.name, '青霜')
  await api('/adventurers/create', body, 400)
  assert.deepEqual(await api('/reservation/cancel', {}), { cancelled: true })
  assert.equal(await api('/reservation-status'), null)
  await api('/adventurers/create', body, 201)
  const hero = await api('/adventurers/create', { ...body, name: '青霜' }, 201)
  assert.equal((await api('/main-adventurer')).candidates.length, 2)
  assert.deepEqual(await api(`/${hero.id}/main-adventurer`, {}), { main_adventurer_id: hero.id, name: hero.name })
  const again = await session('roster', true)
  assert.equal((await again('/main-adventurer')).main_adventurer_id, hero.id)
  assert.deepEqual((await other('/main-adventurer')).candidates, [])
})

test('zero contribution allows solo, queued cancellation makes no log, personal history is isolated', async () => {
  const api = await session('traveller')
  const other = await session('reader')
  const hero = await api('/adventurers/create', await draft(api, '玄川'), 201)
  const dungeon = (await api('/matchmaking/available-dungeons')).items[0].name
  const solo = `/${hero.id}/matchmaking/solo`
  const history = `/logs?adventurer_id=${hero.id}&page=1&per_page=10`
  assert.equal((await api('/commissions')).contribution, 0)
  const { ticket } = await api(solo, { preferred_dungeon: dungeon })
  assert.equal(ticket.status, 'queued')
  assert.deepEqual(await api(`/matchmaking/${ticket.id}/cancel`, {}), { cancelled: true, ticket_id: ticket.id })
  assert.deepEqual((await api('/matchmaking/my')).items, [])
  await wait(1400)
  assert.deepEqual((await api(history)).items, [])
  const queued = await api(solo, { preferred_dungeon: dungeon })
  assert.equal(queued.ticket.members[0].adventurer_id, hero.id)
  await api(solo, {}, 400)
  assert.deepEqual((await other('/matchmaking/my')).items, [])
  const log = await completed(api, history)
  assert.deepEqual(log.members, [hero.name])
  assert.equal(log.full_log.member_updates[0].id, hero.id)
  assert.ok(log.full_log.events.length && log.result_summary)
  const again = await session('traveller', true)
  const page = await again(history)
  assert.deepEqual(page.items.map(item => item.id), [log.id])
  assert.equal('full_log' in page.items[0], false)
  assert.deepEqual(await again(`/logs/${log.id}`), log)
  const update = log.full_log.member_updates[0]
  const detail = await again(`/${hero.id}?fresh=1`)
  assert.deepEqual([detail.hp, detail.gold], [update.remaining_hp, hero.gold + update.gold_change])
  assert.deepEqual(await again(`/${hero.id}/currencies`), { gold: detail.gold, spirit_stone: update.spirit_stone_change })
  assert.deepEqual(detail.warehouse.map(({ name, quantity }) => [name, quantity]), [['灵砂', 1]])
  assert.equal(detail.warehouse[0].quantity, update.new_equipments['灵砂'].quantity)
  assert.deepEqual((await again(`/${hero.id}?fresh=1`)).warehouse, detail.warehouse)
  assert.deepEqual((await other(history)).items, [])
  await other(`/logs/${log.id}`, undefined, 404)
})

async function completed(api, history) {
  const until = Date.now() + 12000
  const statuses = new Set()
  let sawMatch = false
  while (Date.now() < until) {
    const ticket = (await api('/matchmaking/my')).items[0]
    if (ticket?.status === 'matched') {
      sawMatch = true
      assert.ok(ticket.matched_party_id && ticket.matched_party_dungeon)
      assert.equal(ticket.matched_party_status, 'forming')
    }
    if (!ticket) {
      const row = (await api(history)).items[0]
      assert.ok(row)
      statuses.add(row.status)
      const log = await api(`/logs/${row.id}`)
      assert.equal(log.id, row.id)
      if (log.status === 'completed') {
        assert.equal(sawMatch, true)
        assert.ok(statuses.has('in_progress') || statuses.has('generating'), 'log should expose an in-flight phase')
        assert.ok(log.full_log.events.length && log.full_log.member_updates.length)
        return log
      }
      assert.deepEqual(log.full_log.member_updates, [])
      assert.equal(log.full_log.status, log.status)
      if (log.status === 'generating') assert.deepEqual(log.full_log.events, [])
    }
    await wait(30)
  }
  assert.fail('expedition did not complete')
}

test('commissions charge and refund the owner, then settle and pay only once', async () => {
  const api = await session('notice-board')
  const other = await session('other-board')
  const hero = await api('/adventurers/create', await draft(api, '松风'), 201)
  const dungeon = (await api('/matchmaking/available-dungeons')).items[0].name
  const target = (await api('/commissions')).open.advanced.find(c => c.target_dungeons.includes(dungeon))
  const task = `/commissions/${target.id}`
  const body = { adventurer_id: hero.id }
  await api(task + '/accept', body, 400)
  await api('/__contribution', { value: target.accept_cost })
  const accepted = await api(task + '/accept', body)
  assert.equal(accepted.id, target.id)
  const board = await api('/commissions')
  assert.equal(board.contribution, 0)
  assert.equal(board.mine.status, 'accepted')
  assert.ok(!board.open.advanced.some(c => c.id === target.id))
  assert.ok((await other('/commissions')).open.advanced.some(c => c.id === target.id))
  await api(task + '/claim', body, 400)
  assert.equal((await api(task + '/cancel', {})).status, 'open')
  assert.equal((await api('/commissions')).contribution, target.accept_cost)
  await api(task + '/accept', body)
  await api(`/${hero.id}/matchmaking/solo`, { preferred_dungeon: dungeon })
  await api(task + '/cancel', {}, 400)
  await completed(api, `/logs?adventurer_id=${hero.id}`)
  const fulfilled = await api('/commissions')
  assert.equal(fulfilled.mine.status, 'fulfilled')
  assert.equal(fulfilled.mine.my_party_reward.status, 'claimable')
  const goldBefore = (await api('/__stats')).gold
  const claim = await api(task + '/claim', body)
  assert.equal(claim.status, 'claimed')
  assert.equal(claim.commission_status, 'claimed')
  assert.ok(claim.reward_gold > 0 && Array.isArray(claim.granted_items))
  assert.equal((await api('/__stats')).gold, goldBefore + claim.reward_gold)
  await api(task + '/claim', body, 400)
  const paid = await api('/commissions')
  assert.equal(paid.mine, null)
  assert.deepEqual(paid.party_rewards, [])
})

test('non-living commission claim returns the direct reward receipt', async () => {
  const api = await session('xixi_tavern', true)
  const hero = (await api('/main-adventurer')).main_adventurer_id
  const { items } = await api('/matchmaking/available-dungeons')
  const board = await api('/commissions')
  const target = board.open.advanced.find(c => !c.living_context && items.some(d => c.target_dungeons.includes(d.name)))
  assert.ok(target)
  const task = `/commissions/${target.id}`
  await api('/__contribution', { value: target.accept_cost })
  await api(task + '/accept', { adventurer_id: hero })
  await api(task + '/claim', {}, 400)
  await api(`/${hero}/matchmaking/solo`, { preferred_dungeon: target.target_dungeons[0] })
  await completed(api, `/logs?adventurer_id=${hero}`)
  const receipt = await api(task + '/claim', {})
  assert.deepEqual(receipt, { id: target.id, status: 'claimed', reward_gold: target.reward_gold, granted_items: [] })
  assert.equal((await api('/commissions')).mine, null)
})

test('existing demo account, tavern and beast controls', async () => {
  const api = await session('xixi_tavern', true)
  assert.equal((await api('/main-adventurer')).main_adventurer_id, 1001)
  await api('/__gold', { value: 1000 })
  const seat = `/tavern/seats/${(await api('/tavern/seats')).seats[0].id}`
  await api(seat + '/sit', { adventurer_id: 1001 })
  const drink = (await api('/tavern/drinks')).drinks[0]
  assert.equal((await api(seat + '/order', { drink_key: drink.key })).gold_balance, 1000 - drink.price)
  await api(seat + '/leave', {})
  await api('/my/beasts', undefined, 404)
  await api('/__beast', { mode: 'demo' })
  assert.ok((await api('/my/beasts')).beasts.length)
})

test('fresh character detail keeps the chosen loadout private and per adventurer', async () => {
  const api = await session('loadout')
  const other = await session('spectator')
  const options = await api('/creation-options')
  const chosen = [options.items[3], options.items[2]]
  const first = await api('/adventurers/create', {
    ...await draft(api, 'Shan'), skill_template_id: options.skills[2].id, item_ids: chosen.map(item => item.id),
  }, 201)
  const second = await api('/adventurers/create', await draft(api, 'Lan'), 201)
  await api(`/${second.id}/main-adventurer`, {})
  const path = `/${first.id}?fresh=1`
  const detail = await api(path)
  assert.equal(detail.id, first.id)
  assert.equal(detail.owner_id, (await api('/auth/me')).id)
  assert.equal(detail.is_mine, true)
  assert.deepEqual([detail.hp, detail.max_hp, detail.gold], [100, 100, 120])
  assert.deepEqual(detail.skills, [{ ...options.skills[2], equipped: true }])
  assert.deepEqual(detail.equipment.map(item => [item.name, item.type, item.rarity, item.desc, item.quantity]),
    chosen.map(item => [item.name, item.type, item.rarity, item.description, 1]))
  assert.equal(new Set(detail.equipment.map(item => item.id)).size, 2)
  assert.deepEqual(detail.warehouse, [])
  assert.deepEqual(await api(`/${first.id}/currencies`), { gold: 120, spirit_stone: 0 })
  assert.deepEqual(await (await session('loadout', true))(path), detail)
  assert.equal((await api(`/${second.id}?fresh=1`)).skills[0].name, options.skills[0].name)
  const card = await other(path)
  assert.equal(card.is_mine, false)
  for (const key of ['warehouse', 'equipment', 'owner_id', 'gold', 'skills']) assert.equal(key in card, false)
  await other(`/${first.id}/currencies`, undefined, 403)
  await api('/999999/currencies', undefined, 404)
  await api('/999999?fresh=1', undefined, 404)
  await client()(path, undefined, 401)
})

test('market escrow, filtered pages, partial sale and cancellation reconcile both accounts', async () => {
  const seller = await session('merchant')
  const buyer = await session('customer')
  const a = await seller('/adventurers/create', await draft(seller, 'Willow'), 201)
  const b = await buyer('/adventurers/create', await draft(buyer, 'Reed'), 201)
  const own = `/${a.id}?fresh=1`
  const theirs = `/${b.id}?fresh=1`
  const path = '/market/listings'
  await client()(path, undefined, 401)
  const market = await seller(path + '?rarity=common&listing_type=sell&q=灵砂')
  assert.deepEqual(market.sell_price_range.common, { min: 10, max: 50 })
  assert.equal(market.sell_fee_rate, 0.2)
  const seed = market.items.find(item => item.seller_adventurer_id === 1001)
  assert.ok(seed && seed.quantity >= 4)
  assert.equal('status' in seed, false)
  await seller(`${path}/${seed.id}/buy`, { adventurer_id: a.id, quantity: 4 })
  const initial = await seller(own)
  const item = initial.warehouse[0]
  assert.deepEqual([item.name, item.quantity, initial.gold], ['灵砂', 4, 80])
  const listing = { adventurer_id: a.id, warehouse_item_id: item.id, listing_type: 'sell', quantity: 3, price: 40 }
  await buyer(path, listing, 400)
  await buyer(path, { ...listing, adventurer_id: b.id }, 400)
  for (const invalid of [{ price: 29 }, { price: 151 }, { quantity: 0 }, { quantity: 5 }, { warehouse_item_id: initial.equipment[0].id }]) {
    await seller(path, { ...listing, ...invalid }, 400)
  }
  assert.deepEqual(await seller(own), initial)
  const posted = await seller(path, listing, 201)
  const entry = `${path}/${posted.id}`
  assert.deepEqual([posted.status, posted.quantity, posted.price, posted.seller_fee_paid], ['active', 3, 40, 0])
  assert.equal((await seller(own)).warehouse[0].quantity, 1)
  const first = await buyer(path + '?page=1&per_page=1&q=灵砂')
  const second = await buyer(path + '?page=2&per_page=1&q=灵砂')
  assert.deepEqual([first.items[0].id, first.has_next, second.has_prev, second.items[0].id], [posted.id, true, true, seed.id])
  assert.deepEqual((await buyer(path + '?search=wILLoW')).items.map(item => item.id), [posted.id])
  assert.equal((await buyer(path + '?listing_type=barter')).total, 0)
  assert.equal((await buyer(path + '?rarity=rare')).total, 0)
  assert.equal((await buyer(path + '?q=missing')).total, 0)
  await buyer(path + '?rarity=bogus', undefined, 400)
  assert.deepEqual(await buyer('/market/my'), { active: [], history: [] })
  await buyer(entry + '/cancel', undefined, 400, 'POST')
  await buyer(entry + '/buy', { adventurer_id: a.id }, 400)
  await seller(entry + '/buy', { adventurer_id: a.id }, 400)
  for (const quantity of [0, -1, 1.5, 4]) await buyer(entry + '/buy', { adventurer_id: b.id, quantity }, 400)
  await buyer('/__gold', { value: 12 })
  await buyer(entry + '/buy', { adventurer_id: b.id, quantity: 1 }, 400)
  assert.deepEqual((await buyer(theirs)).warehouse, [])
  assert.equal((await seller('/market/my')).active[0].quantity, 3)
  await buyer('/__gold', { value: 120 })
  const paid = await buyer(entry + '/buy', { adventurer_id: b.id, quantity: 1 })
  assert.deepEqual(paid, {
    listing_id: posted.id, item_name: item.name, quantity_bought: 1, price_paid: 13.33, seller_income: 10.66,
    market_fee: 2.67, listing_completed: false, listing_remaining_quantity: 2, listing_remaining_price: 26.67,
  })
  const received = await buyer(theirs)
  assert.deepEqual([received.gold, received.warehouse[0].quantity], [106.67, 1])
  assert.notEqual(received.warehouse[0].id, item.id)
  assert.equal((await seller(`/${a.id}/currencies`)).gold, 90.66)
  const remaining = (await seller('/market/my')).active[0]
  assert.deepEqual([remaining.quantity, remaining.price], [2, 26.67])
  assert.deepEqual(await seller(entry + '/cancel', undefined, 200, 'POST'), { listing_id: posted.id, item_name: item.name, fee_refunded: 0 })
  await seller(entry + '/cancel', {}, 400)
  await buyer(entry + '/buy', { adventurer_id: b.id }, 400)
  const reloaded = await session('merchant', true)
  const returned = await reloaded(own)
  assert.deepEqual(returned.warehouse, [{ ...item, quantity: 3 }])
  assert.equal(returned.gold, 90.66)
  const mine = await reloaded('/market/my')
  assert.deepEqual(mine.active, [])
  assert.equal(mine.history[0].status, 'cancelled')
  assert.equal((await buyer(path + '?q=willow')).total, 0)

  const final = await seller(path, { ...listing, price: 30 }, 201)
  assert.deepEqual((await seller(own)).warehouse, [])
  const finish = () => buyer(`${path}/${final.id}/buy`, { adventurer_id: b.id })
  const result = await finish()
  assert.equal(result.listing_completed, true)
  assert.equal('listing_remaining_quantity' in result, false)
  await buyer(`${path}/${final.id}/buy`, { adventurer_id: b.id }, 400)
  await seller(`${path}/${final.id}/cancel`, {}, 400)
  const receipt = (await seller('/market/my')).history[0]
  assert.deepEqual([receipt.status, receipt.buyer_name, receipt.seller_fee_paid], ['completed', b.name, 6])
  assert.equal((await seller(own)).gold, 114.66)
  const purchased = await buyer(theirs)
  assert.deepEqual([purchased.warehouse.length, purchased.warehouse[0].quantity, purchased.gold], [1, 4, 76.67])
  assert.deepEqual(await buyer('/market/my'), { active: [], history: [] })
})

test('market barter offers, wanted orders and my-offer management reconcile both sides', async () => {
  const ownerA = await session('parter')
  const ownerB = await session('offering')
  const ownerC = await session('wanted')
  const a = await ownerA('/adventurers/create', await draft(ownerA, 'Parter'), 201)
  const b = await ownerB('/adventurers/create', await draft(ownerB, 'Offerer'), 201)
  const c = await ownerC('/adventurers/create', await draft(ownerC, 'Wanter'), 201)
  const grant = async (api, name, rarity, quantity, desc = '') => {
    const result = await api('/__warehouse-item', { name, rarity, type: 'material', quantity, desc })
    return result.item
  }
  const jadeA = await grant(ownerA, '青玉', 'common', 3, '温润的青玉。')
  const teaA = await grant(ownerA, '灵茶', 'common', 1, '一盏灵茶。')
  const stoneB = await grant(ownerB, '赤石', 'common', 4, '赤色的矿石。')
  const warehouse = async (api, id) => (await api(`/${id}?fresh=1`)).warehouse
  const row = (rows, name) => rows.find(item => item.name === name)

  const barter = await ownerA('/market/listings', {
    adventurer_id: a.id, warehouse_item_id: row(await warehouse(ownerA, a.id), '青玉').id,
    listing_type: 'barter', quantity: 2, want_note: '想换赤石',
  }, 201)
  assert.deepEqual([barter.listing_type, barter.quantity, barter.want_note, barter.seller_fee_paid], ['barter', 2, '想换赤石', 2])
  assert.equal(row(await warehouse(ownerA, a.id), '青玉').quantity, 1)
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 118)
  assert.equal((await ownerB('/market/listings?listing_type=barter')).items[0].id, barter.id)
  await ownerA(`/market/listings/${barter.id}/offers`, { adventurer_id: a.id, offered_warehouse_item_id: stoneB.id, quantity: 1 }, 400)
  await ownerB(`/market/listings/${barter.id}/offers`, { adventurer_id: b.id, offered_warehouse_item_id: stoneB.id, quantity: 3 }, 400)
  const offer = await ownerB(`/market/listings/${barter.id}/offers`, {
    adventurer_id: b.id, offered_warehouse_item_id: stoneB.id, quantity: 2,
  }, 201)
  assert.deepEqual([offer.offered_item_name, offer.offered_quantity, offer.status, offer.buyer_name], ['赤石', 2, 'pending', b.name])
  await ownerB(`/market/listings/${barter.id}/offers`, { adventurer_id: b.id, offered_warehouse_item_id: stoneB.id, quantity: 1 }, 400)
  await ownerB(`/market/listings/${barter.id}/offers/${offer.id}/accept`, {}, 400)
  const offers = await ownerA(`/market/listings/${barter.id}/offers`)
  assert.deepEqual([offers.listing.id, offers.offers[0].id, offers.offers[0].buyer_name], [barter.id, offer.id, b.name])
  const accepted = await ownerA(`/market/listings/${barter.id}/offers/${offer.id}/accept`, {})
  assert.deepEqual([accepted.trade_quantity, accepted.listing_completed, accepted.received_item, accepted.given_item, accepted.fee_paid],
    [2, true, '青玉', '赤石', 2])
  const aAfter = await warehouse(ownerA, a.id)
  const bAfter = await warehouse(ownerB, b.id)
  assert.deepEqual([row(aAfter, '青玉').quantity, row(aAfter, '赤石').quantity, row(aAfter, '灵茶').quantity], [1, 2, 1])
  assert.deepEqual([row(bAfter, '青玉').quantity, row(bAfter, '赤石').quantity], [2, 2])
  assert.equal((await ownerB(`/${b.id}/currencies`)).gold, 118)
  const myOffers = await ownerB('/market/my-offers')
  assert.equal(myOffers.offers[0].status, 'accepted')
  assert.equal(myOffers.offers[0].listing.id, barter.id)

  // Barter listing withdrawal refunds the prepaid seller fee; buyer offers can be cancelled.
  const tea = row(await warehouse(ownerA, a.id), '灵茶')
  const second = await ownerA('/market/listings', {
    adventurer_id: a.id, warehouse_item_id: tea.id, listing_type: 'barter', quantity: 1,
  }, 201)
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 116)
  const pendingOffer = await ownerB(`/market/listings/${second.id}/offers`, {
    adventurer_id: b.id, offered_warehouse_item_id: stoneB.id, quantity: 1,
  }, 201)
  const cancelled = await ownerB(`/market/offers/${pendingOffer.id}/cancel`, {})
  assert.deepEqual(cancelled, { offer_id: pendingOffer.id, listing_id: second.id })
  assert.equal((await ownerB('/market/my-offers')).offers[0].status, 'cancelled')
  const withdrawn = await ownerA(`/market/listings/${second.id}/cancel`, {})
  assert.deepEqual([withdrawn.listing_id, withdrawn.fee_refunded], [second.id, 2])
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 118)
  assert.equal(row(await warehouse(ownerA, a.id), '灵茶').quantity, 1)

  // Wanted order: create, offer from another account, accept, then check both ledgers.
  const wanted = await ownerC('/market/buy-orders', {
    adventurer_id: c.id, prices: { common: 20 }, note: '求一盏灵茶',
  }, 201)
  assert.deepEqual([wanted.status, wanted.prices.common, wanted.keep_open], ['active', 20, false])
  assert.equal((await ownerB('/market/buy-orders')).items[0].id, wanted.id)
  await ownerC(`/market/buy-orders/${wanted.id}/offers`, { adventurer_id: c.id, warehouse_item_id: teaA.id, quantity: 1 }, 400)
  const teaAfterWithdraw = row(await warehouse(ownerA, a.id), '灵茶')
  const shown = await ownerA(`/market/buy-orders/${wanted.id}/offers`, {
    adventurer_id: a.id, warehouse_item_id: teaAfterWithdraw.id, quantity: 1,
  }, 201)
  assert.deepEqual([shown.item_name, shown.quantity, shown.status, shown.seller_name], ['灵茶', 1, 'pending', a.name])
  const wantedOffers = await ownerC(`/market/buy-orders/${wanted.id}/offers`)
  assert.equal(wantedOffers.offers[0].id, shown.id)
  const bought = await ownerC(`/market/buy-orders/${wanted.id}/offers/${shown.id}/accept`, {})
  assert.deepEqual([bought.offer_count, bought.quantity_total, bought.price_paid, bought.seller_income, bought.market_fee, bought.buy_order_status],
    [1, 1, 20, 16, 4, 'completed'])
  assert.equal((await ownerC(`/${c.id}/currencies`)).gold, 100)
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 134)
  assert.equal(row(await warehouse(ownerA, a.id), '灵茶'), undefined)
  assert.equal(row(await warehouse(ownerC, c.id), '灵茶').quantity, 1)
  const history = await ownerC('/market/my-buy-orders')
  assert.equal(history.active.length, 0)
  assert.equal(history.history[0].status, 'completed')
  assert.equal(history.history[0].accepted_offers[0].id, shown.id)
  assert.equal(history.history[0].price_paid, 20)

  // keep_open stays active after a trade; cancel still closes it; a cancelled order rejects pending shows.
  const open = await ownerC('/market/buy-orders', {
    adventurer_id: c.id, prices: { common: 30 }, keep_open: true, note: '长期收青玉',
  }, 201)
  const jade = row(await warehouse(ownerA, a.id), '青玉')
  const openOffer = await ownerA(`/market/buy-orders/${open.id}/offers`, {
    adventurer_id: a.id, warehouse_item_id: jade.id, quantity: 1,
  }, 201)
  const openDeal = await ownerC(`/market/buy-orders/${open.id}/offers/${openOffer.id}/accept`, {})
  assert.equal(openDeal.buy_order_status, 'active')
  assert.equal(openDeal.keep_open, true)
  assert.equal((await ownerC('/market/my-buy-orders')).active[0].id, open.id)
  assert.equal((await ownerC(`/${c.id}/currencies`)).gold, 70)
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 158)
  assert.equal((await ownerC(`/market/buy-orders/${open.id}/cancel`, {})).buy_order_id, open.id)
  const closed = await ownerC('/market/my-buy-orders')
  assert.equal(closed.active.length, 0)
  assert.equal(closed.history[0].status, 'cancelled')

  const last = await ownerC('/market/buy-orders', { adventurer_id: c.id, prices: { common: 15 } }, 201)
  const stone = row(await warehouse(ownerA, a.id), '赤石')
  const lastOffer = await ownerA(`/market/buy-orders/${last.id}/offers`, {
    adventurer_id: a.id, warehouse_item_id: stone.id, quantity: 1,
  }, 201)
  await ownerC(`/market/buy-orders/${last.id}/cancel`, {})
  assert.equal((await ownerA('/market/my-buy-offers')).offers.find(item => item.id === lastOffer.id).status, 'rejected')
  await ownerA(`/market/buy-offers/${lastOffer.id}/cancel`, {}, 400)
  const repeat = await ownerA('/market/buy-orders', { adventurer_id: a.id, prices: {} }, 400)
  assert.equal(repeat, null)
})

test('market slots, want_note edits and completed barter projections stay server-owned', async () => {
  const ownerA = await session('slots-a')
  const ownerB = await session('slots-b')
  const a = await ownerA('/adventurers/create', await draft(ownerA, 'SlotA'), 201)
  const b = await ownerB('/adventurers/create', await draft(ownerB, 'SlotB'), 201)
  const item = (await ownerA('/__warehouse-item', { name: '青玉', rarity: 'common', type: 'material', quantity: 4 })).item
  const slotPath = `/market/slot-info?adventurer_id=${a.id}`
  const before = await ownerA(slotPath)
  assert.deepEqual([before.active_count, before.base_slots, before.extra_slots, before.max_slots], [0, 3, 0, 3])
  const makeBarter = async (note = null) => ownerA('/market/listings', {
    adventurer_id: a.id, warehouse_item_id: item.id, listing_type: 'barter', quantity: 1,
    ...(note ? { want_note: note } : {}),
  }, 201)
  const first = await makeBarter('想换赤石')
  const second = await makeBarter()
  const third = await makeBarter()
  assert.equal((await ownerA(slotPath)).active_count, 3)
  await ownerA('/market/listings', { adventurer_id: a.id, warehouse_item_id: item.id, listing_type: 'barter', quantity: 1 }, 400)
  const purchased = await ownerA('/market/purchase-slots', { adventurer_id: a.id })
  assert.deepEqual([purchased.extra_slots, purchased.cost], [2, 50])
  assert.ok(purchased.expires_at)
  const after = await ownerA(slotPath)
  assert.deepEqual([after.active_count, after.base_slots, after.extra_slots, after.max_slots], [3, 3, 2, 5])
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 114 - 50)
  const fourth = await makeBarter()
  assert.equal((await ownerA(slotPath)).active_count, 4)

  const edited = await ownerA(`/market/listings/${first.id}`, { want_note: '换一块赤石' }, 200, 'PATCH')
  assert.deepEqual(edited, { listing_id: first.id, want_note: '换一块赤石' })
  const activeRow = (await ownerA('/market/my')).active.find(row => row.id === first.id)
  assert.equal(activeRow.want_note, '换一块赤石')
  assert.equal((await ownerA(`/market/listings/${first.id}`, { want_note: '' }, 200, 'PATCH')).want_note, null)

  const stone = (await ownerB('/__warehouse-item', { name: '赤石', rarity: 'common', type: 'material', quantity: 1 })).item
  const offer = await ownerB(`/market/listings/${first.id}/offers`, {
    adventurer_id: b.id, offered_warehouse_item_id: stone.id, quantity: 1,
  }, 201)
  await ownerA(`/market/listings/${first.id}/offers/${offer.id}/accept`, {})
  const history = (await ownerA('/market/my')).history.find(row => row.id === first.id)
  assert.deepEqual([history.status, history.quantity], ['completed', 1])
  await ownerA(`/market/listings/${first.id}`, { want_note: '太晚了' }, 400, 'PATCH')
  await ownerB(`/market/listings/${second.id}`, { want_note: '越权' }, 400, 'PATCH')
  await ownerA(`/market/listings/${second.id}/cancel`, {})
  await ownerA(`/market/listings/${second.id}`, { want_note: '已撤单' }, 400, 'PATCH')
  const stack = (await ownerA(`/${a.id}?fresh=1`)).warehouse.find(row => row.name === '青玉')
  assert.ok(stack)
  const sell = await ownerA('/market/listings', {
    adventurer_id: a.id, warehouse_item_id: stack.id, listing_type: 'sell', quantity: 1, price: 10,
  }, 201)
  await ownerA(`/market/listings/${sell.id}`, { want_note: '卖单不能改备注' }, 400, 'PATCH')
  await ownerB('/__gold', { value: 10 })
  await ownerB('/market/purchase-slots', { adventurer_id: b.id }, 400)
  await ownerA('/market/purchase-slots', {}, 400)
  assert.equal((await ownerA('/market/my')).active.length, 3)
})

test('secret auction bids are sealed, escrowed server-side and cancellable', async () => {
  const ownerA = await session('auction-a')
  const ownerB = await session('auction-b')
  const a = await ownerA('/adventurers/create', await draft(ownerA, '拍甲'), 201)
  const b = await ownerB('/adventurers/create', await draft(ownerB, '拍乙'), 201)
  await ownerA('/__gold', { value: 200 })
  await ownerB('/__gold', { value: 200 })
  const lots = await ownerA(`/secret-auction/lots?adventurer_id=${a.id}`)
  const lot = lots.items.find(row => row.reserve_price > 0 && row.status === undefined)
  assert.ok(lot)
  assert.equal('winning_amount' in lot, false)
  assert.equal('my_bid_amount' in lot, false)
  await ownerA('/secret-auction/summary')
  await ownerA(`/secret-auction/lots/${lot.id}/bid`, { adventurer_id: a.id, amount: 1 }, 400)
  const placed = await ownerA(`/secret-auction/lots/${lot.id}/bid`, { adventurer_id: a.id, amount: lot.reserve_price + 40 })
  assert.deepEqual([placed.my_bid_amount, placed.bid_count], [lot.reserve_price + 40, 1])
  const seenByA = (await ownerA(`/secret-auction/lots?adventurer_id=${a.id}`)).items.find(row => row.id === lot.id)
  assert.equal(seenByA.my_bid_amount, lot.reserve_price + 40)
  const seenByB = (await ownerB(`/secret-auction/lots?adventurer_id=${b.id}`)).items.find(row => row.id === lot.id)
  assert.equal('my_bid_amount' in seenByB, false)
  assert.equal(seenByB.bid_count, 1)
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 200 - lot.reserve_price - 40)
  const changed = await ownerA(`/secret-auction/lots/${lot.id}/bid`, { adventurer_id: a.id, amount: lot.reserve_price })
  assert.equal(changed.my_bid_amount, lot.reserve_price)
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 200 - lot.reserve_price)
  await ownerB(`/secret-auction/lots/${lot.id}/bid`, { adventurer_id: a.id, amount: 30 }, 400)
  const cancelled = await ownerA(`/secret-auction/lots/${lot.id}/bid`, { adventurer_id: a.id }, 200, 'DELETE')
  assert.equal(cancelled.bid_count, 0)
  assert.equal((await ownerA(`/${a.id}/currencies`)).gold, 200)
  await ownerA(`/secret-auction/lots/${lot.id}/bid`, { adventurer_id: a.id }, 400, 'DELETE')
  const history = await ownerA(`/secret-auction/history?adventurer_id=${a.id}`)
  assert.ok(history.items.length >= 3)
  assert.deepEqual(new Set(history.items.map(row => row.status)), new Set(['settled_won', 'settled_pass', 'cancelled']))
  assert.ok(history.items.every(row => !('winning_amount' in row) && !('reserve_price' in row)))
  const won = history.items.find(row => row.status === 'settled_won')
  assert.ok(won.winner_name)
  await ownerA('/__gold', { value: 5 })
  await ownerA(`/secret-auction/lots/${lot.id}/bid`, { adventurer_id: a.id, amount: lot.reserve_price }, 400)
  const closed = (await ownerA(`/secret-auction/history?adventurer_id=${a.id}`)).items.find(row => row.status === 'settled_won')
  await ownerA(`/secret-auction/lots/${closed.id}/bid`, { adventurer_id: a.id, amount: 10 }, 400)
  await ownerA(`/secret-auction/lots?adventurer_id=${b.id}`, undefined, 400)
})

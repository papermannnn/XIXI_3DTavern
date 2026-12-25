// 模拟服的坊市：卖钱挂单、以物易物出价、求购单与展示。字段口径对齐
// game-packs/xianxia/backend/plugins/xianxia/{routes,models,services/adventurer_s1_market_service}.py。
// 整堆托管；卖钱成交时扣卖家手续费；barter 挂单时预扣卖方手续费、撤单退还、成交时买方付费。
import { deposit, GameError, sand, selected } from './characters.mjs'
import { owns, player } from './world.mjs'

const fees = { common: 2, rare: 12, epic: 60, legendary: 250 }
const sell_price_range = {
  common: { min: 10, max: 50 }, rare: { min: 60, max: 300 },
  epic: { min: 400, max: 1500 }, legendary: { min: 2000, max: 10000 },
}
const sell_fee_rate = 0.2
const maxListings = 3
const slotCost = 50
const slotCount = 2
const slotDurationHours = 24
const maxBuyOffersPerOrder = 100
const rarityLabels = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' }
const money = n => Number(Number(n).toFixed(2))
const now = () => new Date().toISOString()
const active = row => row.status === 'active'
const qtyOf = row => Math.max(1, Number(row.quantity) || 1)
const itemQty = row => Math.max(1, Number(row.quantity) || 1)

function itemOf(row) {
  return { name: row.name, type: row.type ?? '', rarity: row.rarity ?? 'common', desc: row.desc ?? row.description ?? '' }
}
function snapshot(item) {
  return { name: item.name, type: item.type ?? '', rarity: item.rarity ?? 'common', desc: item.desc ?? '' }
}
function take(item, quantity) {
  item.quantity = itemQty(item) - quantity
  if (item.quantity <= 0) item.quantity = 0
}
function removeFromWarehouse(hero, item) {
  if (item.quantity > 0) return
  const index = hero.warehouse.indexOf(item)
  if (index >= 0) hero.warehouse.splice(index, 1)
}
function listingSummary(row) {
  return {
    id: row.id, item_name: row.item.name, item_type: row.item.type,
    rarity: row.item.rarity, status: row.status, quantity: qtyOf(row),
    evolution_stage: 0,
  }
}

export function initializeMarket(world) {
  if (world.listings) {
    // 旧状态文件没有这些集合：补齐，避免读档后新接口 500。
    world.offers ??= []
    world.buyOrders ??= []
    world.buyOffers ??= []
    world.auctionLots ??= []
    world.auctionBids ??= []
    world.next.offer ??= 1
    world.next.buyOrder ??= 1
    world.next.buyOffer ??= 1
    world.next.auctionLot ??= 1
    world.next.auctionBid ??= 1
    for (const hero of world.states.flatMap(state => state.heroes)) {
      hero.market_extra_slots ??= 0
      hero.market_extra_slots_expires_at ??= null
    }
    for (const row of world.listings) {
      row.listing_type ??= 'sell'
      row.want_note ??= null
      row.traded_item_name ??= null
      row.updated_at ??= row.created_at ?? now()
    }
    if (!world.auctionSeeded) seedAuction(world)
    return
  }
  world.listings = []
  world.offers = []
  world.buyOrders = []
  world.buyOffers = []
  world.auctionLots = []
  world.auctionBids = []
  world.next.listing = 1
  world.next.offer = 1
  world.next.buyOrder = 1
  world.next.buyOffer = 1
  world.next.auctionLot = 1
  world.next.auctionBid = 1
  listStack(world, player(world, 1001).hero, sand, 10, 100, 'sell')
  seedAuction(world)
}

function listStack(world, seller, item, quantity, price = null, listingType = 'sell', wantNote = null, fee = 0) {
  const at = now()
  const row = {
    id: world.next.listing++, item: snapshot(item), quantity, price, listing_type: listingType,
    want_note: wantNote, seller_adventurer_id: seller.id, seller_name: seller.name, status: 'active',
    seller_fee_paid: fee, buyer_name: null, traded_item_name: null, created_at: at, updated_at: at, completed_at: null,
  }
  world.listings.unshift(row)
  return row
}

function seedAuction(world) {
  if (world.auctionSeeded) return
  const stamp = now()
  const at = hours => new Date(Date.now() + hours * 3600_000).toISOString()
  world.auctionLots.push(
    { id: world.next.auctionLot++, item_name: '青玉残片', item_type: 'material', desc: '断口仍泛着温润的青光，可作炼器辅材。', rarity: 'common', quantity: 1, ends_at: at(2), reserve_price: 20, status: 'open', winner_adventurer_id: null, winning_amount: null, bidder_ids: [], bid_count: 0, created_at: stamp, updated_at: stamp },
    { id: world.next.auctionLot++, item_name: '月华石', item_type: 'material', desc: '月下拾得的银白石髓，灵气内敛。', rarity: 'rare', quantity: 1, ends_at: at(3), reserve_price: 100, status: 'open', winner_adventurer_id: null, winning_amount: null, bidder_ids: [], bid_count: 0, created_at: stamp, updated_at: stamp },
    { id: world.next.auctionLot++, item_name: '古铜镜', item_type: 'special', desc: '镜背铸着模糊的山纹，照影微迟。', rarity: 'rare', quantity: 1, ends_at: at(-1), reserve_price: 60, status: 'settled_won', winner_adventurer_id: 1001, winning_amount: 180, bidder_ids: [1001], bid_count: 3, created_at: stamp, updated_at: stamp },
    { id: world.next.auctionLot++, item_name: '残破符纸', item_type: 'material', desc: '朱砂已褪，只剩半道符纹。', rarity: 'common', quantity: 1, ends_at: at(-2), reserve_price: 10, status: 'settled_pass', winner_adventurer_id: null, winning_amount: null, bidder_ids: [1001], bid_count: 1, created_at: stamp, updated_at: stamp },
    { id: world.next.auctionLot++, item_name: '夜游灯', item_type: 'special', desc: '灯芯早冷，灯罩却还留着夜路的潮气。', rarity: 'epic', quantity: 1, ends_at: at(-3), reserve_price: 500, status: 'cancelled', winner_adventurer_id: null, winning_amount: null, bidder_ids: [], bid_count: 0, created_at: stamp, updated_at: stamp },
  )
  world.auctionBids.push(
    { id: world.next.auctionBid++, lot_id: 3, adventurer_id: 1001, amount: 180, status: 'held', created_at: stamp, updated_at: stamp },
    { id: world.next.auctionBid++, lot_id: 4, adventurer_id: 1001, amount: 15, status: 'refunded', created_at: stamp, updated_at: stamp },
  )
  world.auctionSeeded = true
}

// 公开列表不含交易回执；新挂单和历史记录也不附带卖方名字。
function view(row, tradeInfo = false, withSeller = true) {
  const { id, item, quantity, price, seller_adventurer_id, created_at, status, buyer_name, completed_at, seller_fee_paid, listing_type, want_note, traded_item_name } = row
  return {
    id, item_name: item.name, item_type: item.type, rarity: item.rarity, desc: item.desc, quantity: qtyOf(row),
    uses_left: null, evolution_stage: 0, recovery_minutes: 0, recovering: false,
    listing_type: listing_type ?? 'sell', seller_adventurer_id, created_at, want_note,
    seller_name: withSeller ? row.seller_name : null,
    ...(listing_type !== 'barter' && price != null && { price }),
    ...(tradeInfo && { status, traded_item_name, buyer_name, seller_fee_paid, completed_at }),
  }
}

export function listings(world, query) {
  const page = Math.max(1, parseInt(query.get('page'), 10) || 1)
  const per_page = Math.min(100, Math.max(1, parseInt(query.get('per_page'), 10) || 20))
  const rarity = query.get('rarity')
  if (rarity && !Object.hasOwn(sell_price_range, rarity)) throw new GameError('无效的稀有度')
  const listingType = query.get('listing_type')
  const keyword = (query.get('q') || query.get('search') || '').trim().slice(0, 50).toLowerCase()
  const rows = world.listings.filter(row =>
    active(row) && (!rarity || row.item.rarity === rarity) && (!listingType || row.listing_type === listingType) &&
    (!keyword || [row.item.name, row.item.desc, row.seller_name, row.want_note ?? ''].some(s => s.toLowerCase().includes(keyword))))
  const total = rows.length
  const items = rows.slice((page - 1) * per_page, page * per_page).map(row => view(row))
  return {
    items, page, per_page, total, pages: Math.ceil(total / per_page), has_next: page * per_page < total, has_prev: page > 1,
    fees, sell_price_range, sell_fee_rate, my_pending_offer_count: 0,
  }
}

export function myListings(world, state) {
  const mine = world.listings.filter(row => owns(state, row.seller_adventurer_id))
  const closed = mine.filter(row => !active(row)).sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
  return {
    active: mine.filter(active).map(row => view(row, true)),
    history: closed.slice(0, 10).map(row => view(row, true, false)),
  }
}

function trader(state, id, label = '冒险者') {
  if (!Number.isSafeInteger(id)) throw new GameError('缺少 adventurer_id')
  const hero = selected(state, id)
  if (!hero) throw new GameError('无权操作此冒险者')
  if (!['idle', 'resting'].includes(hero.status)) throw new GameError('当前状态无法进行交易')
  return hero
}

function warehouseItem(hero, body, prefix = '') {
  const id = body[`${prefix}warehouse_item_id`] ?? body[`${prefix}item_id`] ?? body.item_id
  if (id != null) {
    const item = hero.warehouse.find(row => row.id === id)
    if (!item) throw new GameError('未找到指定仓库物品')
    return item
  }
  const name = typeof body.item_name === 'string' && body.item_name.trim()
  if (!name) throw new GameError('缺少 adventurer_id 或 warehouse_item_id')
  const rows = hero.warehouse.filter(item => item.name === name)
  if (!rows.length) throw new GameError(`未找到「${name}」`)
  if (rows.length > 1) throw new GameError(`有多件「${name}」，请指定 item_id`)
  return rows[0]
}

function moveQuantity(item, raw) {
  const quantity = raw ?? itemQty(item)
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new GameError('数量须为正整数')
  if (quantity > itemQty(item)) throw new GameError(`数量不能超过堆叠数量 ${itemQty(item)}`)
  return quantity
}

function tradeQty(listingQty, requested, offeredQty) {
  listingQty = Math.max(1, Number(listingQty) || 1)
  offeredQty = Math.max(1, Number(offeredQty) || 1)
  const quantity = requested == null ? listingQty : requested
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new GameError('交换数量至少为 1')
  if (quantity > listingQty) throw new GameError(`该挂单仅剩 ${listingQty} 件`)
  if (offeredQty < quantity) throw new GameError(`出价物品数量不足（需要 ${quantity} 件，当前 ${offeredQty} 件）`)
  return quantity
}

export function sell(world, state, body) {
  const listingType = body.listing_type ?? 'barter'
  if (!['barter', 'sell'].includes(listingType)) throw new GameError('无效的挂单类型')
  const seller = trader(state, body.adventurer_id)
  const count = world.listings.filter(row => row.seller_adventurer_id === seller.id && active(row)).length
  const slotInfo = slotInfoFor(world, seller)
  if (count >= slotInfo.max_slots) throw new GameError(`同时挂单已达上限 ${slotInfo.max_slots} 件`)
  const item = warehouseItem(seller, body)
  const quantity = moveQuantity(item, body.quantity)
  const wantNote = listingType === 'barter' && typeof body.want_note === 'string'
    ? (body.want_note.trim().slice(0, 200) || null) : null
  let price = null
  if (listingType === 'sell') {
    if (body.price == null) throw new GameError('卖钱模式必须设定售价')
    const raw = typeof body.price === 'string' ? Number(body.price) : body.price
    if (!Number.isFinite(raw)) throw new GameError('售价格式不正确')
    price = money(raw)
    if (price <= 0) throw new GameError('售价必须大于 0')
    const range = sell_price_range[item.rarity]
    if (!range) throw new GameError(`稀有度「${item.rarity}」不支持卖钱`)
    const note = quantity > 1 ? `（${quantity} 件）` : ''
    if (price < range.min * quantity) throw new GameError(`售价不能低于 ${range.min * quantity} 铜钱${note}`)
    if (price > range.max * quantity) throw new GameError(`售价不能超过 ${range.max * quantity} 铜钱${note}`)
  } else {
    const fee = fees[item.rarity] ?? 0
    if (fee > 0 && seller.gold < fee - 0.001) throw new GameError(`铜钱不足以预付手续费（${fee} 铜钱）`)
    if (fee > 0) seller.gold = money(seller.gold - fee)
    take(item, quantity)
    removeFromWarehouse(seller, item)
    return view(listStack(world, seller, item, quantity, null, 'barter', wantNote, fee), true, false)
  }
  take(item, quantity)
  removeFromWarehouse(seller, item)
  return view(listStack(world, seller, item, quantity, price, 'sell'), true, false)
}

export function cancelListing(world, state, id) {
  const row = world.listings.find(item => item.id === id)
  if (!row) throw new GameError('挂单不存在')
  const seller = trader(state, row.seller_adventurer_id)
  if (!active(row)) throw new GameError('该挂单已成交或已取消')
  const refund = row.listing_type === 'barter' ? money(row.seller_fee_paid ?? 0) : 0
  deposit(world, seller, row.item, row.quantity)
  if (refund > 0) seller.gold = money(seller.gold + refund)
  row.status = 'cancelled'
  row.updated_at = now()
  return { listing_id: id, item_name: row.item.name, fee_refunded: refund }
}

export function buy(world, state, id, body) {
  const buyer = trader(state, body.adventurer_id)
  const row = world.listings.find(item => item.id === id)
  if (!row || !active(row)) throw new GameError('该挂单已成交或已下架')
  if (row.listing_type === 'barter') throw new GameError('该挂单不是卖钱模式，不能购买')
  if (row.seller_adventurer_id === buyer.id) throw new GameError('不能购买自己挂的物品')
  const quantity = body.quantity ?? row.quantity
  if (!Number.isSafeInteger(quantity)) throw new GameError('quantity 须为整数')
  if (quantity < 1) throw new GameError('购买数量至少为 1')
  if (quantity > row.quantity) throw new GameError(`该挂单仅剩 ${row.quantity} 件`)
  const completed = quantity === row.quantity
  const paid = completed ? row.price : money(row.price / row.quantity * quantity)
  if (buyer.gold < paid) throw new GameError(`铜钱不足（需要 ${paid} 铜钱）`)
  const seller = player(world, row.seller_adventurer_id).hero
  const income = money(paid * (1 - sell_fee_rate))
  const fee = money(paid - income)

  buyer.gold = money(buyer.gold - paid)
  seller.gold = money(seller.gold + income)
  deposit(world, buyer, row.item, quantity)
  row.updated_at = now()
  if (completed) {
    row.status = 'completed'
    row.completed_at = row.updated_at
    row.buyer_name = buyer.name
    row.seller_fee_paid = fee
  } else {
    row.quantity -= quantity
    row.price = money(row.price - paid)
  }
  return {
    listing_id: id, item_name: row.item.name, quantity_bought: quantity, price_paid: paid,
    seller_income: income, market_fee: fee, listing_completed: completed,
    ...(!completed && { listing_remaining_quantity: row.quantity, listing_remaining_price: row.price }),
  }
}

// ── barter 出价 ──────────────────────────────────────────────────────────────

function offerView(offer, { buyerName = null, listing = null } = {}) {
  return {
    id: offer.id, listing_id: offer.listing_id, buyer_adventurer_id: offer.buyer_adventurer_id,
    buyer_name: buyerName ?? offer.buyer_name, offered_item_name: offer.item.name,
    offered_item_type: offer.item.type, offered_rarity: offer.item.rarity,
    offered_quantity: offer.offered_quantity, listing_quantity: offer.listing_quantity,
    offered_uses_left: null, offered_evolution_stage: 0, offered_desc: offer.item.desc,
    status: offer.status, created_at: offer.created_at,
    ...(listing && { listing }),
  }
}

export function submitOffer(world, state, listingId, body) {
  const buyer = trader(state, body.adventurer_id)
  const listing = world.listings.find(row => row.id === listingId)
  if (!listing || !active(listing)) throw new GameError('该挂单已成交或已下架')
  if (listing.listing_type !== 'barter') throw new GameError('该挂单不是以物易物模式，不能出价')
  if (listing.seller_adventurer_id === buyer.id) throw new GameError('不能对自己的挂单出价')
  if (body.quantity != null && !Number.isSafeInteger(body.quantity)) throw new GameError('quantity 须为整数')
  const item = warehouseItem(buyer, { warehouse_item_id: body.offered_warehouse_item_id ?? body.offered_item_id, item_id: body.offered_item_id })
  if (item.rarity !== listing.item.rarity) throw new GameError('只能用同稀有度的物品出价')
  const quantity = tradeQty(listing.quantity, body.quantity, itemQty(item))
  const existing = world.offers.find(row => row.listing_id === listingId && row.buyer_adventurer_id === buyer.id && row.status === 'pending')
  if (existing) throw new GameError('你已经对该挂单出过价了，请先取消再重新出价')
  const at = now()
  const offer = {
    id: world.next.offer++, listing_id: listingId, buyer_adventurer_id: buyer.id, buyer_name: buyer.name,
    item: snapshot(item), offered_quantity: quantity, listing_quantity: quantity,
    source_warehouse_item_id: item.id, status: 'pending', created_at: at, updated_at: at,
  }
  world.offers.push(offer)
  return offerView(offer)
}

export function getOffersForListing(world, state, listingId) {
  const listing = world.listings.find(row => row.id === listingId)
  if (!listing) throw new GameError('挂单不存在')
  trader(state, listing.seller_adventurer_id)
  const rows = world.offers.filter(row => row.listing_id === listingId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
  const offers = rows.map(row => offerView(row, { listing: listingSummary(listing) }))
  return {
    listing: view(listing, true, true),
    offers,
  }
}

export function cancelOffer(world, state, offerId) {
  const offer = world.offers.find(row => row.id === offerId)
  if (!offer) throw new GameError('出价记录不存在')
  const buyer = trader(state, offer.buyer_adventurer_id)
  if (offer.status !== 'pending') throw new GameError('该出价已不是待处理状态')
  offer.status = 'cancelled'
  offer.updated_at = now()
  return { offer_id: offerId, listing_id: offer.listing_id }
}

export function rejectOffer(world, state, listingId, offerId) {
  const listing = world.listings.find(row => row.id === listingId)
  if (!listing) throw new GameError('挂单不存在')
  const seller = trader(state, listing.seller_adventurer_id)
  if (!active(listing)) throw new GameError('挂单已结束或归属已变化，请刷新后重试')
  const offer = world.offers.find(row => row.id === offerId && row.listing_id === listingId)
  if (!offer || offer.status !== 'pending') throw new GameError('报价已被处理或不属于该挂单')
  offer.status = 'rejected'
  offer.updated_at = now()
  return { offer_id: offerId, listing_id: listingId }
}

export function acceptOffer(world, state, listingId, offerId) {
  const listing = world.listings.find(row => row.id === listingId)
  if (!listing || !active(listing)) throw new GameError('该挂单已成交或已下架')
  const seller = trader(state, listing.seller_adventurer_id)
  const offer = world.offers.find(row => row.id === offerId && row.listing_id === listingId)
  if (!offer) throw new GameError('出价不存在或不属于该挂单')
  if (offer.status !== 'pending') throw new GameError('该出价已不是待处理状态')
  const buyer = player(world, offer.buyer_adventurer_id).hero
  if (offer.item.rarity !== listing.item.rarity) throw new GameError('只能用同稀有度的物品交换')
  const source = buyer.warehouse.find(row => row.id === offer.source_warehouse_item_id)
  if (!source) throw new GameError('出价的原物品实例已不在对方仓库，无法成交')
  const trade = tradeQty(listing.quantity, offer.listing_quantity ?? offer.offered_quantity, itemQty(source))
  if (trade > listing.quantity) throw new GameError(`该挂单仅剩 ${listing.quantity} 件，无法按 ${trade} 件成交`)
  if (itemQty(source) < trade) throw new GameError(`出价物品数量不足（需要 ${trade} 件，当前 ${itemQty(source)} 件）`)
  const fee = fees[listing.item.rarity] ?? 0
  if (fee > 0 && buyer.gold < fee - 0.001) throw new GameError('对方铜钱不足以支付手续费，暂无法成交')

  take(source, trade)
  removeFromWarehouse(buyer, source)
  if (fee > 0) buyer.gold = money(buyer.gold - fee)
  deposit(world, buyer, listing.item, trade)
  deposit(world, seller, offer.item, trade)

  const completed = trade >= listing.quantity
  listing.updated_at = now()
  if (completed) {
    listing.status = 'completed'
    listing.quantity = 0
    listing.buyer_name = buyer.name
    listing.traded_item_name = offer.item.name
    listing.completed_at = now()
  } else {
    listing.quantity -= trade
  }
  offer.status = 'accepted'
  offer.updated_at = now()
  for (const other of world.offers) {
    if (other.id === offer.id || other.listing_id !== listingId || other.status !== 'pending') continue
    if (completed || (other.listing_quantity ?? other.offered_quantity) > listing.quantity) {
      other.status = 'rejected'
      other.updated_at = now()
    }
  }
  return {
    listing_id: listingId, trade_quantity: trade, listing_completed: completed,
    received_item: listing.item.name, given_item: offer.item.name, fee_paid: fee,
    seller_fee_prepaid: money(listing.seller_fee_paid ?? 0) > 0,
  }
}


// ── 挂单格子 ────────────────────────────────────────────────────────────────
function slotInfoFor(world, hero) {
  const nowMs = Date.now()
  const expiry = hero.market_extra_slots_expires_at ? Date.parse(hero.market_extra_slots_expires_at) : NaN
  const extra = Number.isFinite(expiry) && expiry > nowMs ? Math.max(0, Number(hero.market_extra_slots) || 0) : 0
  if (!extra) {
    hero.market_extra_slots = 0
    hero.market_extra_slots_expires_at = null
  }
  const active_count = world.listings.filter(row => row.seller_adventurer_id === hero.id && active(row)).length
  return {
    active_count,
    base_slots: maxListings,
    extra_slots: extra,
    max_slots: maxListings + extra,
    extra_slots_expires_at: extra && Number.isFinite(expiry) ? new Date(expiry).toISOString() : null,
  }
}

export function slotInfo(world, state, query) {
  const id = Number(query.get('adventurer_id'))
  if (!Number.isSafeInteger(id)) throw new GameError('缺少 adventurer_id')
  const hero = selected(state, id)
  if (!hero) throw new GameError('无权操作此冒险者')
  return slotInfoFor(world, hero)
}

export function purchaseSlots(world, state, body) {
  const hero = trader(state, body.adventurer_id)
  if (hero.gold < slotCost - 0.001) throw new GameError(`铜钱不足（需要 ${slotCost} 铜钱）`)
  const nowMs = Date.now()
  const current = hero.market_extra_slots_expires_at ? Date.parse(hero.market_extra_slots_expires_at) : NaN
  const base = Number.isFinite(current) && current > nowMs ? current : nowMs
  const expires = new Date(base + slotDurationHours * 3600_000)
  hero.gold = money(hero.gold - slotCost)
  hero.market_extra_slots = slotCount
  hero.market_extra_slots_expires_at = expires.toISOString()
  return { extra_slots: slotCount, expires_at: expires.toISOString(), cost: slotCost }
}

export function updateWantNote(world, state, id, body) {
  const listing = world.listings.find(row => row.id === id)
  if (!listing) throw new GameError('挂单不存在')
  trader(state, listing.seller_adventurer_id)
  if (!active(listing)) throw new GameError('该挂单已成交或已取消')
  if (listing.listing_type !== 'barter') throw new GameError('只有以物易物模式可以设置备注')
  const note = String(body.want_note ?? '').trim().slice(0, 200) || null
  listing.want_note = note
  listing.updated_at = now()
  return { listing_id: listing.id, want_note: note }
}

export function getMyOffers(world, state) {
  const advIds = state.heroes.map(hero => hero.id)
  if (!advIds.length) return { offers: [] }
  const rows = world.offers.filter(row => advIds.includes(row.buyer_adventurer_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).slice(0, 50)
  const listingIds = new Set(rows.map(row => row.listing_id))
  const listingMap = new Map(world.listings.filter(row => listingIds.has(row.id)).map(row => [row.id, row]))
  return {
    offers: rows.map(row => offerView(row, {
      listing: listingMap.has(row.listing_id) ? listingSummary(listingMap.get(row.listing_id)) : null,
    })),
  }
}

// ── 求购单 ──────────────────────────────────────────────────────────────────

function priceMap(order) {
  return Object.fromEntries(Object.entries(order.prices).filter(([, price]) => price != null))
}

function priceFor(order, rarity) {
  const value = order.prices[rarity]
  return Number.isFinite(value) && value > 0 ? money(value) : null
}

function orderView(order, { buyerName = null, tradeInfo = false, acceptedOffer = null, acceptedOffers = null } = {}) {
  return {
    id: order.id, buyer_adventurer_id: order.buyer_adventurer_id, buyer_name: buyerName ?? order.buyer_name,
    note: order.note, prices: priceMap(order), keep_open: order.keep_open, created_at: order.created_at,
    ...(tradeInfo && {
      status: order.status, accepted_offer_id: order.accepted_offer_id,
      price_paid: order.price_paid == null ? null : money(order.price_paid),
      seller_income: order.seller_income == null ? null : money(order.seller_income),
      market_fee: money(order.market_fee ?? 0), completed_at: order.completed_at,
    }),
    ...(acceptedOffer && { accepted_offer: acceptedOffer }),
    ...(acceptedOffers != null && { accepted_offers: acceptedOffers }),
  }
}

function buyOfferView(offer, { orderSummary = null } = {}) {
  return {
    id: offer.id, buy_order_id: offer.buy_order_id, seller_adventurer_id: offer.seller_adventurer_id,
    seller_name: offer.seller_name, item_name: offer.item.name, item_type: offer.item.type,
    rarity: offer.item.rarity, desc: offer.item.desc, quantity: offer.quantity,
    uses_left: null, evolution_stage: 0, status: offer.status, created_at: offer.created_at,
    ...(orderSummary && { buy_order: orderSummary }),
  }
}

function normalizePrices(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new GameError('prices 必须是按稀有度设置的价格对象')
  const unknown = Object.keys(raw).filter(key => !Object.hasOwn(sell_price_range, key))
  if (unknown.length) throw new GameError(`包含无效的稀有度：${unknown.sort().join(', ')}`)
  const normalized = {}
  for (const rarity of Object.keys(sell_price_range)) {
    const value = raw[rarity]
    if (value == null || value === '') continue
    const price = money(value)
    if (!Number.isFinite(price)) throw new GameError(`${rarityLabels[rarity]}求购价格格式不正确`)
    if (price <= 0) throw new GameError(`${rarityLabels[rarity]}求购价格必须大于 0`)
    const range = sell_price_range[rarity]
    if (price < range.min) throw new GameError(`求购单价不能低于 ${range.min} 铜钱`)
    if (price > range.max) throw new GameError(`求购单价不能超过 ${range.max} 铜钱`)
    normalized[rarity] = price
  }
  if (!Object.keys(normalized).length) throw new GameError('至少设置一个稀有度的求购价格')
  return normalized
}

export function createBuyOrder(world, state, body) {
  const buyer = trader(state, body.adventurer_id)
  if (typeof body.keep_open !== 'undefined' && typeof body.keep_open !== 'boolean') throw new GameError('持续求购选项必须为布尔值')
  const prices = normalizePrices(body.prices)
  const note = body.note == null ? null : (String(body.note).trim().slice(0, 200) || null)
  const order = {
    id: world.next.buyOrder++, buyer_adventurer_id: buyer.id, buyer_name: buyer.name, note, prices,
    keep_open: Boolean(body.keep_open), status: 'active', accepted_offer_id: null,
    price_paid: null, seller_income: null, market_fee: 0, completed_at: null,
    created_at: now(), updated_at: now(),
  }
  world.buyOrders.unshift(order)
  return orderView(order, { tradeInfo: true })
}

export function listBuyOrders(world, state, query) {
  const page = Math.max(1, parseInt(query.get('page'), 10) || 1)
  const per_page = Math.min(100, Math.max(1, parseInt(query.get('per_page'), 10) || 20))
  const rarity = query.get('rarity')
  if (rarity && !Object.hasOwn(sell_price_range, rarity)) throw new GameError('无效的稀有度')
  const keyword = (query.get('q') || query.get('search') || '').trim().slice(0, 50).toLowerCase()
  const rows = world.buyOrders.filter(row => active(row) && (!rarity || row.prices[rarity] != null)
    && (!keyword || [row.note ?? '', row.buyer_name].some(value => value.toLowerCase().includes(keyword))))
  const total = rows.length
  const items = rows.slice((page - 1) * per_page, page * per_page).map(row => {
    const mine = owns(state, row.buyer_adventurer_id)
    const count = world.buyOffers.filter(offer => offer.buy_order_id === row.id && offer.status === 'pending').length
    return {
      ...orderView(row, { tradeInfo: false }),
      ...(mine && count && { offers_count: count }),
    }
  })
  const mineAsSeller = state.heroes.map(hero => hero.id)
  const myPending = world.buyOffers.filter(offer => mineAsSeller.includes(offer.seller_adventurer_id) && offer.status === 'pending').length
  return {
    items, page, per_page, total, pages: Math.ceil(total / per_page), has_next: page * per_page < total, has_prev: page > 1,
    my_pending_offer_count: myPending, sell_price_range, sell_fee_rate,
  }
}

export function myBuyOrders(world, state) {
  const advIds = state.heroes.map(hero => hero.id)
  const mine = world.buyOrders.filter(row => advIds.includes(row.buyer_adventurer_id))
  const activeRows = mine.filter(active).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
  const historyRows = mine.filter(row => !active(row)).sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id).slice(0, 20)
  const historyItems = historyRows.map(row => {
    const accepted = world.buyOffers.filter(offer => offer.buy_order_id === row.id && offer.status === 'accepted')
      .map(offer => buyOfferView(offer))
    return orderView(row, {
      tradeInfo: true,
      acceptedOffer: accepted.find(offer => offer.id === row.accepted_offer_id) ?? accepted[0] ?? null,
      acceptedOffers: accepted,
    })
  })
  return {
    active: activeRows.map(row => orderView(row, { tradeInfo: true })),
    history: historyItems,
  }
}

export function cancelBuyOrder(world, state, orderId) {
  const order = world.buyOrders.find(row => row.id === orderId)
  if (!order) throw new GameError('求购单不存在')
  trader(state, order.buyer_adventurer_id)
  if (!active(order)) throw new GameError('该求购单已成交或已取消')
  order.status = 'cancelled'
  order.updated_at = now()
  for (const offer of world.buyOffers) {
    if (offer.buy_order_id === orderId && offer.status === 'pending') {
      offer.status = 'rejected'
      offer.updated_at = now()
    }
  }
  return { buy_order_id: orderId }
}

export function submitBuyOffer(world, state, orderId, body) {
  const seller = trader(state, body.adventurer_id)
  const order = world.buyOrders.find(row => row.id === orderId)
  if (!order || !active(order)) throw new GameError('该求购单已成交或已取消')
  if (order.buyer_adventurer_id === seller.id) throw new GameError('不能向自己的求购单展示物品')
  if (!Number.isSafeInteger(body.warehouse_item_id)) throw new GameError('缺少 adventurer_id 或 warehouse_item_id')
  const item = seller.warehouse.find(row => row.id === body.warehouse_item_id)
  if (!item) throw new GameError('未找到指定仓库物品')
  if (priceFor(order, item.rarity) == null) throw new GameError('该求购单没有设置此稀有度的价格')
  const pending = world.buyOffers.filter(offer => offer.buy_order_id === orderId && offer.status === 'pending').length
  if (pending >= maxBuyOffersPerOrder) throw new GameError('该求购单待处理展示已满，请等待求购者处理')
  if (body.quantity != null && !Number.isSafeInteger(body.quantity)) throw new GameError('quantity 须为整数')
  const quantity = moveQuantity(item, body.quantity)
  const duplicate = world.buyOffers.find(offer => offer.buy_order_id === orderId
    && offer.source_warehouse_item_id === item.id && offer.status === 'pending')
  if (duplicate) throw new GameError('该物品已经展示给这位求购者')
  const at = now()
  const offer = {
    id: world.next.buyOffer++, buy_order_id: orderId, seller_adventurer_id: seller.id, seller_name: seller.name,
    source_warehouse_item_id: item.id, item: snapshot(item), quantity, status: 'pending',
    created_at: at, updated_at: at,
  }
  world.buyOffers.push(offer)
  return buyOfferView(offer, { orderSummary: { id: order.id, buyer_name: order.buyer_name, note: order.note, prices: priceMap(order), status: order.status } })
}

export function getOffersForOrder(world, state, orderId) {
  const order = world.buyOrders.find(row => row.id === orderId)
  if (!order) throw new GameError('求购单不存在')
  trader(state, order.buyer_adventurer_id)
  const offers = world.buyOffers.filter(offer => offer.buy_order_id === orderId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
  return { buy_order: orderView(order, { tradeInfo: true }), offers: offers.map(offer => buyOfferView(offer)) }
}

export function cancelBuyOffer(world, state, offerId) {
  const offer = world.buyOffers.find(row => row.id === offerId)
  if (!offer) throw new GameError('展示记录不存在')
  trader(state, offer.seller_adventurer_id)
  if (offer.status !== 'pending') throw new GameError('该展示已不是待处理状态')
  offer.status = 'cancelled'
  offer.updated_at = now()
  return { offer_id: offerId, buy_order_id: offer.buy_order_id }
}

export function rejectBuyOffer(world, state, orderId, offerId) {
  const order = world.buyOrders.find(row => row.id === orderId)
  if (!order) throw new GameError('挂单不存在')
  trader(state, order.buyer_adventurer_id)
  if (!active(order)) throw new GameError('挂单已结束或归属已变化，请刷新后重试')
  const offer = world.buyOffers.find(row => row.id === offerId && row.buy_order_id === orderId)
  if (!offer || offer.status !== 'pending') throw new GameError('报价已被处理或不属于该挂单')
  offer.status = 'rejected'
  offer.updated_at = now()
  return { offer_id: offerId, buy_order_id: orderId }
}

export function getMyBuyOffers(world, state) {
  const advIds = state.heroes.map(hero => hero.id)
  const rows = world.buyOffers.filter(row => advIds.includes(row.seller_adventurer_id) && row.status !== 'pending')
  const pending = world.buyOffers.filter(row => advIds.includes(row.seller_adventurer_id) && row.status === 'pending')
  const all = [...pending, ...rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).slice(0, 50)]
  const orderMap = new Map(world.buyOrders.map(order => [order.id, order]))
  return {
    offers: all.map(row => {
      const order = orderMap.get(row.buy_order_id)
      return buyOfferView(row, {
        orderSummary: order ? { id: order.id, buyer_name: order.buyer_name, note: order.note, prices: priceMap(order), status: order.status } : null,
      })
    }),
  }
}

export function acceptBuyOffers(world, state, orderId, offerIds) {
  if (!Array.isArray(offerIds) || !offerIds.length) throw new GameError('offer_ids 必须是非空数组')
  if (offerIds.length > maxBuyOffersPerOrder) throw new GameError(`一次最多选择 ${maxBuyOffersPerOrder} 个展示`)
  const seen = new Set()
  for (const [index, offerId] of offerIds.entries()) {
    if (!Number.isSafeInteger(offerId) || offerId <= 0) throw new GameError(`offer_ids[${index}] 必须是正整数`)
    if (seen.has(offerId)) throw new GameError(`offer_ids[${index}] 与前面的展示重复`)
    seen.add(offerId)
  }
  const order = world.buyOrders.find(row => row.id === orderId)
  if (!order || !active(order)) throw new GameError('该求购单已成交或已取消')
  const buyer = trader(state, order.buyer_adventurer_id)
  const selected = []
  for (const offerId of offerIds) {
    const offer = world.buyOffers.find(row => row.id === offerId && row.buy_order_id === orderId)
    if (!offer || offer.status !== 'pending') throw new GameError('部分展示已不是待处理状态，请刷新后重试')
    const seller = player(world, offer.seller_adventurer_id).hero
    const source = seller.warehouse.find(row => row.id === offer.source_warehouse_item_id)
    if (!source) throw new GameError('展示物品已不在对方仓库')
    if (seller.id === buyer.id) throw new GameError('不能购买自己展示的物品')
    if (itemQty(source) < offer.quantity) throw new GameError(`展示物品数量不足（需要 ${offer.quantity} 件，当前 ${itemQty(source)} 件）`)
    const unit = priceFor(order, offer.item.rarity)
    if (unit == null) throw new GameError('该求购单没有设置此稀有度的价格')
    selected.push({ offer, seller, source, unit, line: money(unit * offer.quantity) })
  }
  if (new Set(selected.map(row => row.source.id)).size !== selected.length) throw new GameError('所选展示包含重复的来源物品，请刷新后重试')
  const total = money(selected.reduce((sum, row) => sum + row.line, 0))
  if (buyer.gold < total) throw new GameError(`金币不足（需要 ${total} 金币）`)

  const income = money(selected.reduce((sum, row) => sum + row.line * (1 - sell_fee_rate), 0))
  const fee = money(total - income)
  const remainingBySource = new Map()
  buyer.gold = money(buyer.gold - total)
  for (const row of selected) {
    remainingBySource.set(row.source.id, itemQty(row.source) - row.offer.quantity)
    row.seller.gold = money(row.seller.gold + row.line * (1 - sell_fee_rate))
    take(row.source, row.offer.quantity)
    removeFromWarehouse(row.seller, row.source)
    deposit(world, buyer, row.offer.item, row.offer.quantity)
    row.offer.status = 'accepted'
    row.offer.updated_at = now()
  }
  const at = now()
  if (order.keep_open) {
    order.accepted_offer_id ??= offerIds[0]
    order.price_paid = money((order.price_paid ?? 0) + total)
    order.seller_income = money((order.seller_income ?? 0) + income)
    order.market_fee = money((order.market_fee ?? 0) + fee)
  } else {
    order.status = 'completed'
    order.accepted_offer_id = offerIds[0]
    order.price_paid = total
    order.seller_income = income
    order.market_fee = fee
    order.completed_at = at
  }
  order.updated_at = at
  const selectedIds = new Set(selected.map(row => row.offer.id))
  for (const offer of world.buyOffers) {
    if (selectedIds.has(offer.id) || offer.status !== 'pending') continue
    if (!order.keep_open && offer.buy_order_id === orderId) {
      offer.status = 'rejected'
      offer.updated_at = at
      continue
    }
    const remaining = remainingBySource.get(offer.source_warehouse_item_id)
    if (remaining !== undefined && offer.quantity > remaining) {
      offer.status = 'rejected'
      offer.updated_at = at
    }
  }
  const acceptedOffers = selected.map(row => {
    const view = buyOfferView(row.offer)
    return {
      ...view, unit_price: row.unit, price_paid: row.line,
      seller_income: money(row.line * (1 - sell_fee_rate)), market_fee: money(row.line - row.line * (1 - sell_fee_rate)),
    }
  })
  return {
    buy_order_id: orderId, offer_ids: [...offerIds], offer_count: offerIds.length,
    quantity_total: selected.reduce((sum, row) => sum + row.offer.quantity, 0),
    accepted_offers: acceptedOffers, price_paid: total, seller_income: income, market_fee: fee,
    keep_open: order.keep_open, buy_order_status: order.status,
  }
}

export function acceptBuyOffer(world, state, orderId, offerId) {
  const result = acceptBuyOffers(world, state, orderId, [offerId])
  const accepted = result.accepted_offers[0]
  return { ...result, offer_id: accepted.id, item_name: accepted.item_name, rarity: accepted.rarity, quantity: accepted.quantity }
}

// ── 隐秘拍卖行 ──────────────────────────────────────────────────────────────
const auctionActive = lot => lot.status === 'open'
const auctionHeldBids = (world, lotId) => world.auctionBids.filter(row => row.lot_id === lotId && row.status === 'held')

function auctionHeroName(world, id) {
  return world.states.flatMap(state => state.heroes).find(hero => hero.id === id)?.name ?? null
}

function auctionViewer(state, raw) {
  if (raw == null || raw === '') return null
  if (!/^\d+$/.test(String(raw))) throw new GameError('缺少 adventurer_id')
  const hero = selected(state, Number(raw))
  if (!hero) throw new GameError('无权操作此冒险者')
  return hero
}

function auctionLotView(world, lot, viewer) {
  const held = auctionHeldBids(world, lot.id)
  const mine = viewer ? held.find(row => row.adventurer_id === viewer.id) : null
  return {
    id: lot.id, item_name: lot.item_name, item_type: lot.item_type, desc: lot.desc,
    rarity: lot.rarity, quantity: lot.quantity, ends_at: lot.ends_at,
    bid_count: held.length, reserve_price: money(lot.reserve_price),
    ...(mine && { my_bid_amount: money(mine.amount) }),
  }
}

function auctionHistoryView(world, lot, viewer) {
  const participated = viewer ? (lot.bidder_ids ?? []).includes(viewer.id) : false
  const won = Boolean(viewer && lot.status === 'settled_won' && lot.winner_adventurer_id === viewer.id)
  return {
    id: lot.id, item_name: lot.item_name, desc: lot.desc, rarity: lot.rarity,
    quantity: lot.quantity, ends_at: lot.ends_at, status: lot.status,
    bid_count: Number(lot.bid_count) || 0,
    ...(lot.status === 'settled_won' && lot.winner_adventurer_id
      ? { winner_name: auctionHeroName(world, lot.winner_adventurer_id) ?? undefined } : {}),
    ...(participated ? { my_result: won ? 'won' : 'lost' } : {}),
  }
}

function auctionPage(rows, page, perPage) {
  const total = rows.length
  return {
    items: rows.slice((page - 1) * perPage, page * perPage),
    page, per_page: perPage, total, pages: Math.ceil(total / perPage),
    has_next: page * perPage < total, has_prev: page > 1,
  }
}

export function auctionLots(world, state, query) {
  const page = Math.max(1, parseInt(query.get('page'), 10) || 1)
  const perPage = Math.min(100, Math.max(1, parseInt(query.get('per_page'), 10) || 20))
  const viewer = auctionViewer(state, query.get('adventurer_id'))
  const rows = world.auctionLots.filter(auctionActive)
    .sort((a, b) => a.ends_at.localeCompare(b.ends_at) || a.id - b.id)
  const pageData = auctionPage(rows, page, perPage)
  return { ...pageData, items: pageData.items.map(lot => auctionLotView(world, lot, viewer)) }
}

export function auctionHistory(world, state, query) {
  const page = Math.max(1, parseInt(query.get('page'), 10) || 1)
  const perPage = Math.min(100, Math.max(1, parseInt(query.get('per_page'), 10) || 20))
  const viewer = auctionViewer(state, query.get('adventurer_id'))
  const rows = world.auctionLots.filter(lot => !auctionActive(lot))
    .sort((a, b) => b.ends_at.localeCompare(a.ends_at) || b.id - a.id)
  const pageData = auctionPage(rows, page, perPage)
  return { ...pageData, items: pageData.items.map(lot => auctionHistoryView(world, lot, viewer)) }
}

export function auctionSummary(world) {
  return { available: true, open_count: world.auctionLots.filter(auctionActive).length }
}

export function placeAuctionBid(world, state, lotId, body) {
  const hero = trader(state, body.adventurer_id)
  const amount = money(body.amount)
  if (!Number.isFinite(amount) || amount <= 0) throw new GameError('出价须大于 0')
  const lot = world.auctionLots.find(row => row.id === lotId)
  if (!lot || !auctionActive(lot)) throw new GameError('拍品不存在或已结束')
  if (Date.parse(lot.ends_at) <= Date.now()) throw new GameError('拍品已截止，无法出价')
  if (lot.reserve_price > 0 && amount < lot.reserve_price) throw new GameError(`出价须不低于底价 ${money(lot.reserve_price)}💰`)
  let bid = world.auctionBids.find(row => row.lot_id === lotId && row.adventurer_id === hero.id)
  const oldAmount = bid && bid.status === 'held' ? money(bid.amount) : 0
  const delta = money(amount - oldAmount)
  if (delta > 0 && hero.gold < delta - 0.001) throw new GameError(`铜钱不足（需要 ${delta} 铜钱）`)
  hero.gold = money(hero.gold - delta)
  if (!bid) {
    bid = { id: world.next.auctionBid++, lot_id: lotId, adventurer_id: hero.id, amount, status: 'held', created_at: now(), updated_at: now() }
    world.auctionBids.push(bid)
  } else {
    bid.amount = amount
    bid.status = 'held'
    bid.updated_at = now()
  }
  if (!(lot.bidder_ids ?? []).includes(hero.id)) lot.bidder_ids = [...(lot.bidder_ids ?? []), hero.id]
  return { lot_id: lotId, my_bid_amount: amount, bid_count: auctionHeldBids(world, lotId).length }
}

export function cancelAuctionBid(world, state, lotId, body) {
  const hero = trader(state, body.adventurer_id)
  const lot = world.auctionLots.find(row => row.id === lotId)
  if (!lot || !auctionActive(lot)) throw new GameError('拍品不存在或已结束')
  const bid = world.auctionBids.find(row => row.lot_id === lotId && row.adventurer_id === hero.id && row.status === 'held')
  if (!bid) throw new GameError('你没有对此拍品的出价')
  hero.gold = money(hero.gold + money(bid.amount))
  bid.status = 'refunded'
  bid.updated_at = now()
  return { lot_id: lotId, bid_count: auctionHeldBids(world, lotId).length }
}

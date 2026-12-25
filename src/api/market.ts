import { apiDelete, apiPatch, apiPost, apiRequest } from './client'

export type ListingType = 'barter' | 'sell'
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary'
export const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary']

export interface MarketListing {
  id: number
  item_name: string
  item_type?: string
  rarity?: string
  quantity: number
  uses_left?: number | null
  evolution_stage?: number
  desc?: string
  clue_label?: string
  listing_type: ListingType
  price?: number
  seller_adventurer_id: number
  seller_name?: string | null
  buyer_name?: string | null
  want_note?: string | null
  status?: string
  created_at?: string
}

export interface MarketListingsPage {
  items: MarketListing[]
  page: number
  pages: number
  total: number
  fees?: Record<string, number>
  sell_price_range?: Record<string, { min: number; max: number }>
  sell_fee_rate?: number
  my_pending_offer_count?: number
}

export interface MyMarketListings { active: MarketListing[]; history: MarketListing[] }

export interface MarketOffer {
  id: number
  listing_id: number
  buyer_adventurer_id: number
  buyer_name?: string | null
  offered_item_name: string
  offered_item_type?: string
  offered_rarity: string
  offered_quantity: number
  listing_quantity?: number | null
  offered_desc?: string
  status: string
  created_at?: string
  listing?: MarketOfferListingSummary
}

export interface MarketOfferListingSummary {
  id: number
  item_name: string
  item_type?: string
  rarity: string
  status: string
  evolution_stage?: number
  seller_name?: string
}

export interface MarketOfferSheet { listing: MarketListing; offers: MarketOffer[] }

export interface MarketBuyOfferRecord {
  id: number
  buy_order_id: number
  seller_adventurer_id: number
  seller_name?: string | null
  item_name: string
  item_type?: string
  rarity: string
  desc?: string
  quantity: number
  status: string
  created_at?: string
  buy_order?: {
    id: number
    buyer_name?: string
    note?: string | null
    prices: Record<string, number>
    status: string
  }
}

export interface MarketBuyOrder {
  id: number
  buyer_adventurer_id: number
  buyer_name?: string | null
  note?: string | null
  prices: Record<string, number>
  keep_open: boolean
  created_at?: string
  status?: string
  offers_count?: number
  accepted_offer_id?: number | null
  price_paid?: number | null
  seller_income?: number | null
  market_fee?: number | null
  completed_at?: string | null
  accepted_offer?: MarketBuyOfferRecord | null
  accepted_offers?: MarketBuyOfferRecord[]
}

export interface MarketBuyOrdersPage {
  items: MarketBuyOrder[]
  page: number
  pages: number
  total: number
  sell_price_range?: Record<string, { min: number; max: number }>
  sell_fee_rate?: number
  my_pending_offer_count?: number
}

export interface MyMarketBuyOrders { active: MarketBuyOrder[]; history: MarketBuyOrder[] }
export interface MarketBuyOfferSheet { buy_order: MarketBuyOrder; offers: MarketBuyOfferRecord[] }
export interface MyMarketOffers { offers: MarketOffer[] }

export interface BarterAcceptReceipt {
  listing_id: number
  trade_quantity: number
  listing_completed: boolean
  received_item: string
  given_item: string
  fee_paid: number
  seller_fee_prepaid?: boolean
}

export interface BuyOrderAcceptReceipt {
  buy_order_id: number
  offer_ids: number[]
  offer_count: number
  quantity_total: number
  accepted_offers: MarketBuyOfferRecord[]
  price_paid: number
  seller_income: number
  market_fee: number
  keep_open: boolean
  buy_order_status: string
}

const id = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const num = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const prices = (value: unknown): value is Record<string, number> => !!value && typeof value === 'object'
  && !Array.isArray(value) && Object.entries(value).every(([key, price]) => RARITIES.includes(key as Rarity) && num(price) && price > 0)

function listingOK(row: MarketListing) {
  return id(row?.id) && text(row?.item_name) && Number.isSafeInteger(row?.quantity) && row.quantity > 0
    && (row.listing_type === 'barter' || row.listing_type === 'sell')
    && (row.listing_type === 'barter' || num(row.price))
    && id(row?.seller_adventurer_id)
}
const listingsOK = (rows: MarketListing[]) => Array.isArray(rows) && rows.every(listingOK)
const pageOK = (data: { page?: number; pages?: number; total?: number }, page?: number) =>
  Number.isSafeInteger(data.page) && data.page! > 0 && Number.isSafeInteger(data.pages) && data.pages! >= 0
  && Number.isSafeInteger(data.total) && data.total! >= 0 && (page === undefined || data.page === page)

function offerOK(row: MarketOffer) {
  return id(row?.id) && id(row?.listing_id) && id(row?.buyer_adventurer_id)
    && text(row?.offered_item_name) && text(row?.offered_rarity)
    && Number.isSafeInteger(row?.offered_quantity) && row.offered_quantity > 0
    && text(row?.status)
}
function buyOfferOK(row: MarketBuyOfferRecord) {
  return id(row?.id) && id(row?.buy_order_id) && id(row?.seller_adventurer_id)
    && text(row?.item_name) && text(row?.rarity)
    && Number.isSafeInteger(row?.quantity) && row.quantity > 0 && text(row?.status)
}
function buyOrderOK(row: MarketBuyOrder) {
  return id(row?.id) && id(row?.buyer_adventurer_id) && prices(row?.prices)
    && typeof row?.keep_open === 'boolean'
}

export async function fetchMarketListings({ page, search, listingType, signal }: { page: number; search: string; listingType?: ListingType; signal?: AbortSignal }) {
  const query = new URLSearchParams({ page: String(page), per_page: '20' })
  if (search.trim()) query.set('q', search.trim())
  if (listingType) query.set('listing_type', listingType)
  const data = await apiRequest<MarketListingsPage>(`/market/listings?${query}`, { signal, cache: 'no-store' })
  if (!listingsOK(data.items) || !pageOK(data, page)) throw new Error('Unable to read the market listings.')
  return data
}

export async function fetchMyMarketListings(signal?: AbortSignal) {
  const data = await apiRequest<MyMarketListings>('/market/my', { signal, cache: 'no-store' })
  if (!listingsOK(data.active) || !listingsOK(data.history)) throw new Error('Unable to read your listings.')
  return data
}

export async function fetchBuyOrders({ page, search, signal }: { page: number; search: string; signal?: AbortSignal }) {
  const query = new URLSearchParams({ page: String(page), per_page: '20' })
  if (search.trim()) query.set('q', search.trim())
  const data = await apiRequest<MarketBuyOrdersPage>(`/market/buy-orders?${query}`, { signal, cache: 'no-store' })
  if (!Array.isArray(data.items) || !data.items.every(buyOrderOK) || !pageOK(data, page)) throw new Error('Unable to read the wanted board.')
  return data
}

export async function fetchMyBuyOrders(signal?: AbortSignal) {
  const data = await apiRequest<MyMarketBuyOrders>('/market/my-buy-orders', { signal, cache: 'no-store' })
  if (!Array.isArray(data.active) || !data.active.every(buyOrderOK)
    || !Array.isArray(data.history) || !data.history.every(buyOrderOK)) throw new Error('Unable to read your wanted orders.')
  return data
}

export async function fetchMyOffers(signal?: AbortSignal) {
  const data = await apiRequest<MyMarketOffers>('/market/my-offers', { signal, cache: 'no-store' })
  if (!Array.isArray(data.offers) || !data.offers.every(offerOK)) throw new Error('Unable to read your offers.')
  return data
}

export async function fetchMyBuyOffers(signal?: AbortSignal) {
  const data = await apiRequest<{ offers: MarketBuyOfferRecord[] }>('/market/my-buy-offers', { signal, cache: 'no-store' })
  if (!Array.isArray(data.offers) || !data.offers.every(buyOfferOK)) throw new Error('Unable to read your wanted offers.')
  return data
}

export async function fetchOffersForListing(listingId: number, signal?: AbortSignal) {
  const data = await apiRequest<MarketOfferSheet>(`/market/listings/${listingId}/offers`, { signal, cache: 'no-store' })
  if (!listingOK(data.listing) || !Array.isArray(data.offers) || !data.offers.every(offerOK)) throw new Error('Unable to read offers for this listing.')
  return data
}

export async function fetchOffersForBuyOrder(orderId: number, signal?: AbortSignal) {
  const data = await apiRequest<MarketBuyOfferSheet>(`/market/buy-orders/${orderId}/offers`, { signal, cache: 'no-store' })
  if (!buyOrderOK(data.buy_order) || !Array.isArray(data.offers) || !data.offers.every(buyOfferOK)) throw new Error('Unable to read offers for this wanted order.')
  return data
}

// price is the total for the selected stack. A missing quantity on either POST means the entire stack.
export function createSellListing(adventurerId: number, warehouseItemId: number, quantity: number, price: number) {
  return apiPost<MarketListing>('/market/listings', {
    adventurer_id: adventurerId, warehouse_item_id: warehouseItemId, listing_type: 'sell', quantity, price,
  })
}

export function createBarterListing(adventurerId: number, warehouseItemId: number, quantity: number, wantNote?: string) {
  return apiPost<MarketListing>('/market/listings', {
    adventurer_id: adventurerId, warehouse_item_id: warehouseItemId, listing_type: 'barter', quantity,
    ...(wantNote?.trim() ? { want_note: wantNote.trim() } : {}),
  })
}

export function buyMarketListing(listingId: number, adventurerId: number, quantity: number) {
  return apiPost<{ listing_id: number; item_name: string; quantity_bought: number; price_paid: number }>(
    `/market/listings/${listingId}/buy`, { adventurer_id: adventurerId, quantity },
  )
}

export function cancelMarketListing(listingId: number) {
  return apiPost<{ listing_id: number; item_name: string; fee_refunded?: number }>(`/market/listings/${listingId}/cancel`)
}

export function submitBarterOffer(listingId: number, adventurerId: number, warehouseItemId: number, quantity: number) {
  return apiPost<MarketOffer>(`/market/listings/${listingId}/offers`, {
    adventurer_id: adventurerId, offered_warehouse_item_id: warehouseItemId, quantity,
  })
}

export function cancelBarterOffer(offerId: number) {
  return apiPost<{ offer_id: number; listing_id: number }>(`/market/offers/${offerId}/cancel`)
}

export function acceptBarterOffer(listingId: number, offerId: number) {
  return apiPost<BarterAcceptReceipt>(`/market/listings/${listingId}/offers/${offerId}/accept`)
}

export function rejectBarterOffer(listingId: number, offerId: number) {
  return apiPost<{ offer_id: number; listing_id: number }>(`/market/listings/${listingId}/offers/${offerId}/reject`)
}

export function createBuyOrder(adventurerId: number, orderPrices: Partial<Record<Rarity, number>>, note?: string, keepOpen = false) {
  return apiPost<MarketBuyOrder>('/market/buy-orders', {
    adventurer_id: adventurerId,
    prices: orderPrices,
    ...(note?.trim() ? { note: note.trim() } : {}),
    keep_open: keepOpen,
  })
}

export function cancelBuyOrder(orderId: number) {
  return apiPost<{ buy_order_id: number }>(`/market/buy-orders/${orderId}/cancel`)
}

export function submitBuyOrderOffer(orderId: number, adventurerId: number, warehouseItemId: number, quantity: number) {
  return apiPost<MarketBuyOfferRecord>(`/market/buy-orders/${orderId}/offers`, {
    adventurer_id: adventurerId, warehouse_item_id: warehouseItemId, quantity,
  })
}

export function cancelBuyOffer(offerId: number) {
  return apiPost<{ offer_id: number; buy_order_id: number }>(`/market/buy-offers/${offerId}/cancel`)
}

export function rejectBuyOffer(orderId: number, offerId: number) {
  return apiPost<{ offer_id: number; buy_order_id: number }>(`/market/buy-orders/${orderId}/offers/${offerId}/reject`)
}

export function acceptBuyOffer(orderId: number, offerId: number) {
  return apiPost<BuyOrderAcceptReceipt>(`/market/buy-orders/${orderId}/offers/${offerId}/accept`)
}

// ── 挂单扩容（真实路由：GET /market/slot-info?adventurer_id=、POST /market/purchase-slots） ──
export interface MarketSlotInfo {
  active_count: number
  base_slots: number
  extra_slots: number
  max_slots: number
  extra_slots_expires_at: string | null
}

export interface MarketSlotReceipt {
  extra_slots: number
  expires_at: string
  cost: number
}

export interface WantNoteReceipt { listing_id: number; want_note: string | null }

const slotInfoOK = (data: MarketSlotInfo) =>
  Number.isSafeInteger(data?.active_count) && data.active_count >= 0
  && Number.isSafeInteger(data?.base_slots) && data.base_slots > 0
  && Number.isSafeInteger(data?.extra_slots) && data.extra_slots >= 0
  && Number.isSafeInteger(data?.max_slots) && data.max_slots >= data.base_slots
  && (data.extra_slots_expires_at === null || typeof data.extra_slots_expires_at === 'string')

export async function fetchMarketSlotInfo(adventurerId: number, signal?: AbortSignal) {
  const data = await apiRequest<MarketSlotInfo>(`/market/slot-info?adventurer_id=${adventurerId}`, { signal, cache: 'no-store' })
  if (!slotInfoOK(data)) throw new Error('Unable to read your listing slots.')
  return data
}

export async function purchaseMarketSlots(adventurerId: number) {
  const data = await apiPost<MarketSlotReceipt>('/market/purchase-slots', { adventurer_id: adventurerId })
  if (!Number.isSafeInteger(data?.extra_slots) || data.extra_slots < 1 || !num(data?.cost) || data.cost <= 0
    || !text(data?.expires_at)) throw new Error('The server did not confirm the slot purchase.')
  return data
}

// 真实后端只有 PATCH /market/listings/{id}（want_note）；没有改价路由，不要在前端假装能改价。
export async function updateListingWantNote(listingId: number, wantNote: string) {
  const data = await apiPatch<WantNoteReceipt>(`/market/listings/${listingId}`, { want_note: wantNote })
  if (!id(data?.listing_id) || (data.want_note !== null && typeof data.want_note !== 'string')) {
    throw new Error('The server did not confirm the note update.')
  }
  return data
}

// ── 隐秘拍卖行（真实路由：/secret-auction/lots、/history、/lots/{id}/bid POST/DELETE） ──
export interface SecretAuctionLot {
  id: number
  item_name: string
  item_type?: string
  desc?: string
  rarity: string
  quantity: number
  ends_at: string
  bid_count: number
  reserve_price: number
  my_bid_amount?: number
  is_immutable?: boolean
}

export type AuctionHistoryStatus = 'settled_won' | 'settled_pass' | 'cancelled'

export interface SecretAuctionHistoryLot {
  id: number
  item_name: string
  desc?: string
  rarity: string
  quantity: number
  ends_at: string
  status: AuctionHistoryStatus
  bid_count: number
  winner_name?: string
  my_result?: 'won' | 'lost'
  is_immutable?: boolean
}

export interface SecretAuctionPage {
  items: SecretAuctionLot[]
  page: number
  pages: number
  total: number
}

export interface SecretAuctionHistoryPage {
  items: SecretAuctionHistoryLot[]
  page: number
  pages: number
  total: number
}

export interface AuctionBidReceipt { lot_id: number; my_bid_amount: number; bid_count: number }
export interface AuctionBidCancelReceipt { lot_id: number; bid_count: number }

const auctionLotOK = (row: SecretAuctionLot) =>
  id(row?.id) && text(row?.item_name) && text(row?.rarity)
  && Number.isSafeInteger(row?.quantity) && row.quantity > 0
  && text(row?.ends_at) && Number.isSafeInteger(row?.bid_count) && row.bid_count >= 0
  && num(row?.reserve_price) && row.reserve_price >= 0
  && (row.my_bid_amount === undefined || (num(row.my_bid_amount) && row.my_bid_amount > 0))

const AUCTION_HISTORY_STATUSES: AuctionHistoryStatus[] = ['settled_won', 'settled_pass', 'cancelled']
const auctionHistoryOK = (row: SecretAuctionHistoryLot) =>
  auctionLotOK({ ...row, bid_count: row?.bid_count ?? 0, reserve_price: 0 } as SecretAuctionLot)
  && AUCTION_HISTORY_STATUSES.includes(row?.status)
  && (row.winner_name === undefined || typeof row.winner_name === 'string')
  && (row.my_result === undefined || row.my_result === 'won' || row.my_result === 'lost')

export async function fetchSecretAuctionLots(adventurerId: number, page = 1, signal?: AbortSignal) {
  const query = new URLSearchParams({ adventurer_id: String(adventurerId), page: String(page), per_page: '20' })
  const data = await apiRequest<SecretAuctionPage>(`/secret-auction/lots?${query}`, { signal, cache: 'no-store' })
  if (!Array.isArray(data.items) || !data.items.every(auctionLotOK) || !pageOK(data, page)) {
    throw new Error('Unable to read the hidden auction lots.')
  }
  return data
}

export async function fetchSecretAuctionHistory(adventurerId: number, page = 1, signal?: AbortSignal) {
  const query = new URLSearchParams({ adventurer_id: String(adventurerId), page: String(page), per_page: '20' })
  const data = await apiRequest<SecretAuctionHistoryPage>(`/secret-auction/history?${query}`, { signal, cache: 'no-store' })
  if (!Array.isArray(data.items) || !data.items.every(auctionHistoryOK) || !pageOK(data, page)) {
    throw new Error('Unable to read the hidden auction history.')
  }
  return data
}

export async function placeSecretAuctionBid(lotId: number, adventurerId: number, amount: number) {
  const data = await apiPost<AuctionBidReceipt>(`/secret-auction/lots/${lotId}/bid`, { adventurer_id: adventurerId, amount })
  if (!id(data?.lot_id) || !num(data?.my_bid_amount) || data.my_bid_amount <= 0 || !Number.isSafeInteger(data?.bid_count)) {
    throw new Error('The server did not confirm the bid.')
  }
  return data
}

export async function cancelSecretAuctionBid(lotId: number, adventurerId: number) {
  const data = await apiDelete<AuctionBidCancelReceipt>(`/secret-auction/lots/${lotId}/bid`, { adventurer_id: adventurerId })
  if (!id(data?.lot_id) || !Number.isSafeInteger(data?.bid_count)) throw new Error('The server did not confirm the cancellation.')
  return data
}

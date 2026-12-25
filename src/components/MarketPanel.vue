<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { t, locale } from '../data/i18n'
import { guest, session } from '../data/auth-store'
import { isLive, mainAdventurerId } from '../data/tavern-store'
import { fetchPlayerState, type PlayerItem, type PlayerState } from '../api/player-state'
import {
  buyMarketListing, cancelBarterOffer, cancelBuyOffer, cancelBuyOrder, cancelMarketListing, createBarterListing,
  createBuyOrder, createSellListing, fetchBuyOrders, fetchMarketListings, fetchMyBuyOffers, fetchMyBuyOrders,
  fetchMyMarketListings, fetchMyOffers, fetchOffersForBuyOrder, fetchOffersForListing, rejectBarterOffer, rejectBuyOffer,
  RARITIES, submitBarterOffer, submitBuyOrderOffer, acceptBarterOffer, acceptBuyOffer,
  fetchMarketSlotInfo, purchaseMarketSlots, updateListingWantNote,
  type BuyOrderAcceptReceipt, type ListingType, type MarketBuyOfferRecord, type MarketBuyOrder,
  type MarketBuyOrdersPage, type MarketListing, type MarketListingsPage, type MarketOffer,
  type MyMarketBuyOrders, type MyMarketListings, type MyMarketOffers, type Rarity,
  type MarketSlotInfo,
} from '../api/market'

const emit = defineEmits<{ close: []; inventory: [] }>()
type Tab = 'browse' | 'sell' | 'wanted' | 'my'
type OfferSource = { kind: 'listing'; row: MarketListing } | { kind: 'order'; order: MarketBuyOrder }
type Review =
  | { kind: 'buy'; row: MarketListing }
  | { kind: 'sell' }
  | { kind: 'cancel'; row: MarketListing }
  | { kind: 'offer'; row: MarketListing }
  | { kind: 'barter' }
  | { kind: 'order-offer'; order: MarketBuyOrder }
  | { kind: 'order-create' }
  | { kind: 'order-cancel'; order: MarketBuyOrder }
  | { kind: 'cancel-offer'; offer: MarketOffer }
  | { kind: 'cancel-buy-offer'; offer: MarketBuyOfferRecord }
  | { kind: 'offers'; source: OfferSource }
  | { kind: 'slots' }
  | { kind: 'edit-note'; row: MarketListing }
type SheetOffer = {
  id: number; itemName: string; rarity: string; quantity: number; status: string
  buyerName?: string | null; sellerName?: string | null; desc?: string; unitPrice?: number
}
type Sheet = {
  source: OfferSource
  listing?: MarketListing
  order?: MarketBuyOrder
  offers: SheetOffer[]
  loading: boolean
  error: string
}

const DEFAULT_FEES: Record<string, number> = { common: 2, rare: 12, epic: 60, legendary: 250 }
const tab = ref<Tab>('browse')
const review = shallowRef<Review>()
const sheet = shallowRef<Sheet>()
const choice = shallowRef<{ offer: SheetOffer; action: 'accept' | 'reject' }>()
const player = shallowRef<PlayerState>()
const listings = shallowRef<MarketListingsPage>()
const mine = shallowRef<MyMarketListings>()
const wanted = shallowRef<MarketBuyOrdersPage>()
const myOrders = shallowRef<MyMarketBuyOrders>()
const mySalesOffers = shallowRef<MyMarketOffers>()
const myWantedOffers = shallowRef<{ offers: MarketBuyOfferRecord[] }>()
const slots = shallowRef<MarketSlotInfo>()
const query = ref('')
const keyword = ref('')
const wantedQuery = ref('')
const wantedKeyword = ref('')
const wantedPage = ref(1)
const loading = ref(false)
const writing = ref(false)
const busy = computed(() => loading.value || writing.value)
const errors = ref<Array<string | (() => string)>>([])
const notice = shallowRef<'' | (() => string)>('')
const itemId = ref<number>()
const quantity = ref(1)
const price = ref<number>()
const buyQty = ref(1)
const offerItemId = ref<number>()
const offerQty = ref(1)
const orderItemId = ref<number>()
const orderQty = ref(1)
const barterItemId = ref<number>()
const barterQty = ref(1)
const barterNote = ref('')
const editNote = ref('')
const orderNote = ref('')
const orderKeepOpen = ref(false)
const orderPrices = reactive<Record<Rarity, number | undefined>>({
  common: undefined, rare: undefined, epic: undefined, legendary: undefined,
})
let scope = 0
let sheetScope = 0
let read: AbortController | undefined

const actor = computed(() => {
  const id = mainAdventurerId.value
  return isLive.value && session.value && !guest.value && id !== null && Number.isSafeInteger(id) && id > 0 ? id : null
})
// /market/my, /market/my-offers and /market/my-buy-orders span an account. Only act on the current adventurer.
const currentSeller = (row: MarketListing) => row.seller_adventurer_id === actor.value
const currentBuyer = (order: MarketBuyOrder) => order.buyer_adventurer_id === actor.value
const activeListings = computed(() => (mine.value?.active ?? []).filter(currentSeller))
const historyListings = computed(() => (mine.value?.history ?? []).filter(currentSeller))
const activeOrders = computed(() => (myOrders.value?.active ?? []).filter(currentBuyer))
const historyOrders = computed(() => (myOrders.value?.history ?? []).filter(currentBuyer))
const myBarterOffers = computed(() => (mySalesOffers.value?.offers ?? []).filter(row => row.buyer_adventurer_id === actor.value))
const myOrderOffers = computed(() => (myWantedOffers.value?.offers ?? []).filter(row => row.seller_adventurer_id === actor.value))
const warehouse = computed(() => player.value?.warehouse ?? [])
const blocked = computed(() => player.value?.status && !['idle', 'resting'].includes(player.value.status))
const canTrade = computed(() => !!actor.value && player.value?.id === actor.value && !blocked.value && !busy.value)
const selected = computed(() => warehouse.value.find(item => item.id === itemId.value && !item.is_player_locked))
const inStock = (n: number, stock: number) => Number.isSafeInteger(n) && n > 0 && n <= stock
const sellQtyOK = computed(() => !!selected.value && inStock(quantity.value, selected.value.quantity ?? 1))
const range = computed(() => {
  const rarity = selected.value?.rarity
  const perItem = rarity && listings.value?.sell_price_range?.[rarity]
  if (!perItem || !sellQtyOK.value) return
  return { min: perItem.min * quantity.value, max: perItem.max * quantity.value }
})
const feeRate = computed(() => listings.value?.sell_fee_rate)
const sellOK = computed(() => {
  const total = price.value
  return sellQtyOK.value && total != null && Number.isFinite(total) && total > 0 && Number(total.toFixed(2)) === total
    && (!range.value || (total >= range.value.min && total <= range.value.max))
})
const estimate = computed(() => {
  const target = review.value
  if (target?.kind !== 'buy' || !inStock(buyQty.value, target.row.quantity)) return
  const { price, quantity } = target.row
  if (price != null && Number.isFinite(price) && price > 0) return (price / quantity) * buyQty.value
})
const fees = computed(() => listings.value?.fees ?? DEFAULT_FEES)
const offerEligible = computed(() => {
  const target = review.value
  if (target?.kind !== 'offer') return [] as PlayerItem[]
  return warehouse.value.filter(item => !item.is_player_locked && item.rarity === target.row.rarity)
})
const offerItem = computed(() => offerEligible.value.find(item => item.id === offerItemId.value))
const offerMax = computed(() => {
  const target = review.value
  if (target?.kind !== 'offer' || !offerItem.value) return 0
  return Math.min(target.row.quantity, offerItem.value.quantity ?? 1)
})
const offerQtyOK = computed(() => !!offerItem.value && inStock(offerQty.value, offerMax.value))
const orderEligible = computed(() => {
  const target = review.value
  if (target?.kind !== 'order-offer') return [] as PlayerItem[]
  return warehouse.value.filter(item => !item.is_player_locked && (target.order.prices[item.rarity ?? ''] ?? 0) > 0)
})
const orderItem = computed(() => orderEligible.value.find(item => item.id === orderItemId.value))
const orderMax = computed(() => orderItem.value?.quantity ?? 1)
const orderQtyOK = computed(() => !!orderItem.value && inStock(orderQty.value, orderMax.value))
const orderUnit = computed(() => {
  const target = review.value
  if (target?.kind !== 'order-offer' || !orderItem.value) return
  const value = target.order.prices[orderItem.value.rarity ?? '']
  return value && Number.isFinite(value) && value > 0 ? value : undefined
})
const orderLine = computed(() => orderUnit.value === undefined ? undefined : orderUnit.value * orderQty.value)
const barterItem = computed(() => warehouse.value.find(item => item.id === barterItemId.value && !item.is_player_locked))
const barterMax = computed(() => barterItem.value?.quantity ?? 1)
const barterOK = computed(() => !!barterItem.value && inStock(barterQty.value, barterMax.value))
const barterFee = computed(() => barterItem.value ? (fees.value[barterItem.value.rarity ?? ''] ?? DEFAULT_FEES[barterItem.value.rarity ?? ''] ?? 0) : 0)
const orderPricePayload = computed<Partial<Record<Rarity, number>>>(() => {
  const output: Partial<Record<Rarity, number>> = {}
  for (const rarity of RARITIES) {
    const value = orderPrices[rarity]
    if (typeof value === 'number' && Number.isFinite(value) && value > 0 && Number(value.toFixed(2)) === value) output[rarity] = value
  }
  return output
})
const orderCreateOK = computed(() => Object.keys(orderPricePayload.value).length > 0)
const slotUsed = computed(() => slots.value?.active_count ?? null)
const slotMax = computed(() => slots.value?.max_slots ?? null)
const slotPriceHint = 50
const slotAddHint = 2
const slotDurationHint = 24
function formatText(text: string, ...values: unknown[]) {
  return text.replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)] ?? ''))
}
function displayLabel(value?: string | null) {
  if (!value) return ''
  return t(value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, ' '))
}
const coins = (n: number) => n.toLocaleString(locale.value, { maximumFractionDigits: 2 })
const totalPrice = (row: MarketListing) => typeof row.price === 'number' && row.price > 0 ? formatText(t('{0} Copper total'), coins(row.price)) : t('Price unavailable')
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const statusClass = (status: string) => status === 'pending' ? 'pending' : status === 'accepted' ? 'accepted' : 'closed'
const historyStatus = (status?: string) => displayLabel(status || 'closed')
function expiryLabel(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(locale.value, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
const pricesText = (order: MarketBuyOrder) => RARITIES.filter(rarity => order.prices[rarity] != null)
  .map(rarity => `${displayLabel(rarity)} ${coins(order.prices[rarity])}`).join(' · ')
const sellRangesText = computed(() => {
  const ranges = listings.value?.sell_price_range
  if (!ranges) return ''
  return RARITIES.map(rarity => `${displayLabel(rarity)} ${coins(ranges[rarity]?.min ?? 0)}–${coins(ranges[rarity]?.max ?? 0)}`).join(' · ')
})
const sheetTitle = computed(() => {
  const current = sheet.value
  if (!current) return ''
  return current.source.kind === 'listing' ? current.source.row.item_name : pricesText(current.source.order)
})
const sheetSubtitle = computed(() => {
  const current = sheet.value
  if (!current) return ''
  return current.source.kind === 'listing'
    ? formatText(t('Listed: {0} · {1}'), current.source.row.quantity, current.source.row.listing_type === 'barter' ? t('Barter') : totalPrice(current.source.row))
    : (current.source.order.note || t('No note'))
})

function clearSale() {
  itemId.value = undefined
  quantity.value = 1
  price.value = undefined
}
function clearBarter() {
  barterItemId.value = undefined
  barterQty.value = 1
  barterNote.value = ''
}
function clearOrderDraft() {
  orderNote.value = ''
  orderKeepOpen.value = false
  for (const rarity of RARITIES) orderPrices[rarity] = undefined
}

// A failed refresh must not leave the previous wallet or stock available for a new trade.
async function refresh(page = listings.value?.page ?? 1, search = keyword.value, full = true) {
  const id = actor.value
  if (!id || writing.value || loading.value || (review.value && review.value.kind !== 'offers')) return
  const controller = new AbortController()
  read = controller
  const { signal } = controller
  const timeout = setTimeout(() => controller.abort(), 15000)
  loading.value = true
  errors.value = []
  keyword.value = search
  listings.value = undefined
  wanted.value = undefined
  if (full) {
    player.value = undefined
    mine.value = undefined
    myOrders.value = undefined
    mySalesOffers.value = undefined
    myWantedOffers.value = undefined
    slots.value = undefined
    clearSale()
    clearBarter()
    clearOrderDraft()
  }
  const [board, detail, personal, wantedBoard, wantedMine, salesOffers, wantedOffers, slotInfo] = await Promise.allSettled([
    fetchMarketListings({ page, search, signal }),
    full ? fetchPlayerState(id, signal) : player.value,
    full ? fetchMyMarketListings(signal) : mine.value,
    fetchBuyOrders({ page: wantedPage.value, search: wantedKeyword.value, signal }),
    full ? fetchMyBuyOrders(signal) : myOrders.value,
    full ? fetchMyOffers(signal) : mySalesOffers.value,
    full ? fetchMyBuyOffers(signal) : myWantedOffers.value,
    full ? fetchMarketSlotInfo(id, signal) : slots.value,
  ])
  clearTimeout(timeout)
  if (read !== controller || actor.value !== id) return
  read = undefined
  loading.value = false
  if (signal.aborted) {
    errors.value = [() => formatText(t('The market took too long to respond. Please refresh.'))]
    return
  }
  if (board.status === 'fulfilled') listings.value = board.value
  if (detail.status === 'fulfilled') player.value = detail.value
  if (personal.status === 'fulfilled') mine.value = personal.value
  if (wantedBoard.status === 'fulfilled') wanted.value = wantedBoard.value
  if (wantedMine.status === 'fulfilled') myOrders.value = wantedMine.value
  if (salesOffers.status === 'fulfilled') mySalesOffers.value = salesOffers.value
  if (wantedOffers.status === 'fulfilled') myWantedOffers.value = wantedOffers.value
  if (slotInfo.status === 'fulfilled' && slotInfo.value) slots.value = slotInfo.value
  for (const result of [board, detail, personal, wantedBoard, wantedMine, salesOffers, wantedOffers, slotInfo]) {
    if (result.status === 'rejected') errors.value.push(message(result.reason))
  }
}

function submitSearch() {
  notice.value = ''
  void refresh(1, query.value.trim(), false)
}
function clearSearch() {
  query.value = ''
  submitSearch()
}
function goPage(page: number) {
  if (!listings.value || page < 1 || page > Math.max(1, listings.value.pages)) return
  void refresh(page, keyword.value, false)
}
function submitWantedSearch() {
  notice.value = ''
  wantedPage.value = 1
  void refresh(listings.value?.page ?? 1, keyword.value, false)
}
function clearWantedSearch() {
  wantedQuery.value = ''
  wantedKeyword.value = ''
  wantedPage.value = 1
  void refresh(listings.value?.page ?? 1, keyword.value, false)
}
function goWantedPage(page: number) {
  if (!wanted.value || page < 1 || page > Math.max(1, wanted.value.pages)) return
  wantedPage.value = page
  void refresh(listings.value?.page ?? 1, keyword.value, false)
}

function reset() {
  scope++
  sheetScope++
  read?.abort()
  read = undefined
  review.value = undefined
  sheet.value = undefined
  choice.value = undefined
  player.value = listings.value = mine.value = wanted.value = myOrders.value = undefined
  mySalesOffers.value = undefined
  myWantedOffers.value = undefined
  slots.value = undefined
  loading.value = writing.value = false
  query.value = keyword.value = wantedQuery.value = wantedKeyword.value = notice.value = ''
  wantedPage.value = 1
  errors.value = []
  tab.value = 'browse'
  clearSale()
  clearBarter()
  clearOrderDraft()
  editNote.value = ''
}
watch([actor, session], () => { reset(); void refresh() }, { immediate: true, flush: 'sync' })
onBeforeUnmount(reset)

function begin(target: Review) {
  if (!canTrade.value || review.value) return
  notice.value = ''
  review.value = target
}
function setTab(next: Tab) {
  if (review.value || sheet.value || choice.value || next === tab.value) return
  notice.value = ''
  tab.value = next
  // Other accounts may have posted while this panel stayed open: re-read the account-scoped boards.
  if (next === 'sell' || next === 'wanted' || next === 'my') void refresh(listings.value?.page ?? 1, keyword.value, true)
}
function pickItem() {
  quantity.value = 1
  price.value = undefined
}
function pickBarterItem() {
  barterQty.value = 1
}
function pickOfferItem() {
  offerQty.value = 1
}
function pickOrderItem() {
  orderQty.value = 1
}
function openSellReview() {
  if (!sellOK.value || !selected.value) return
  begin({ kind: 'sell' })
}
function openBarterReview() {
  if (!barterOK.value || !barterItem.value) return
  begin({ kind: 'barter' })
}
function openBuy(row: MarketListing) {
  if (row.listing_type !== 'sell' || currentSeller(row) || typeof row.price !== 'number' || !(row.price > 0)) return
  begin({ kind: 'buy', row })
}
function openCancel(row: MarketListing) {
  if (!mine.value?.active.some(item => item.id === row.id) || !currentSeller(row)) return
  begin({ kind: 'cancel', row })
}
function openBarterOffer(row: MarketListing) {
  if (row.listing_type !== 'barter' || currentSeller(row)) return
  const eligible = warehouse.value.filter(item => !item.is_player_locked && item.rarity === row.rarity)
  if (!eligible.length) {
    notice.value = () => t('You need an unlocked item of the same rarity in your warehouse to make an offer.')
    return
  }
  offerItemId.value = undefined
  offerQty.value = 1
  begin({ kind: 'offer', row })
}
function openOrderOffer(order: MarketBuyOrder) {
  if (currentBuyer(order)) return
  const eligible = warehouse.value.filter(item => !item.is_player_locked && (order.prices[item.rarity ?? ''] ?? 0) > 0)
  if (!eligible.length) {
    notice.value = () => t('You have no unlocked items that match this buy order.')
    return
  }
  orderItemId.value = undefined
  orderQty.value = 1
  begin({ kind: 'order-offer', order })
}
function openOrderCreate() {
  if (!canTrade.value) return
  clearOrderDraft()
  begin({ kind: 'order-create' })
}
function openOrderCancel(order: MarketBuyOrder) {
  if (!activeOrders.value.some(item => item.id === order.id)) return
  begin({ kind: 'order-cancel', order })
}
function openCancelOffer(offer: MarketOffer) {
  if (offer.status !== 'pending') return
  begin({ kind: 'cancel-offer', offer })
}
function openCancelBuyOffer(offer: MarketBuyOfferRecord) {
  if (offer.status !== 'pending') return
  begin({ kind: 'cancel-buy-offer', offer })
}
function openSlots() {
  if (!slots.value || !canTrade.value) return
  begin({ kind: 'slots' })
}
function openEditNote(row: MarketListing) {
  if (row.listing_type !== 'barter' || row.status !== 'active' || !currentSeller(row)) return
  if (!activeListings.value.some(item => item.id === row.id)) return
  editNote.value = row.want_note ?? ''
  begin({ kind: 'edit-note', row })
}
function dismiss() {
  if (writing.value) return
  review.value = undefined
  sheet.value = undefined
  choice.value = undefined
}

async function openOffers(source: OfferSource) {
  if (!canTrade.value) return
  const token = ++sheetScope
  notice.value = ''
  choice.value = undefined
  review.value = { kind: 'offers', source }
  sheet.value = { source, offers: [], loading: true, error: '' }
  try {
    if (source.kind === 'listing') {
      const data = await fetchOffersForListing(source.row.id)
      if (token !== sheetScope) return
      sheet.value = {
        source, listing: data.listing, loading: false, error: '',
        offers: data.offers.map(offer => ({
          id: offer.id, itemName: offer.offered_item_name, rarity: offer.offered_rarity,
          quantity: offer.offered_quantity, status: offer.status, buyerName: offer.buyer_name,
          desc: offer.offered_desc,
        })),
      }
    } else {
      const data = await fetchOffersForBuyOrder(source.order.id)
      if (token !== sheetScope) return
      sheet.value = {
        source, order: data.buy_order, loading: false, error: '',
        offers: data.offers.map(offer => ({
          id: offer.id, itemName: offer.item_name, rarity: offer.rarity, quantity: offer.quantity,
          status: offer.status, sellerName: offer.seller_name, desc: offer.desc,
          unitPrice: data.buy_order.prices[offer.rarity],
        })),
      }
    }
  } catch (error) {
    if (token !== sheetScope) return
    sheet.value = { ...(sheet.value ?? { source, offers: [], loading: false, error: '' }), loading: false, error: message(error) }
  }
}
function openListingOffers(row: MarketListing) { void openOffers({ kind: 'listing', row }) }
function openOrderOffers(order: MarketBuyOrder) { void openOffers({ kind: 'order', order }) }
function decide(offer: SheetOffer, action: 'accept' | 'reject') {
  if (!canTrade.value) return
  choice.value = { offer, action }
}
async function confirmDecision() {
  const target = choice.value
  const current = sheet.value
  if (!target || !current || !canTrade.value) return
  writing.value = true
  errors.value = []
  try {
    const source = current.source
    if (source.kind === 'listing') {
      if (target.action === 'accept') {
        const receipt = await acceptBarterOffer(source.row.id, target.offer.id)
        notice.value = () => formatText(t('Traded {0} × {1} for {0} × {2}. Fee: {3} Copper.'), receipt.trade_quantity, receipt.given_item, receipt.received_item, coins(receipt.fee_paid))
      } else {
        await rejectBarterOffer(source.row.id, target.offer.id)
        notice.value = () => t('Offer declined. The item stays with its owner.')
      }
    } else {
      if (target.action === 'accept') {
        const receipt: BuyOrderAcceptReceipt = await acceptBuyOffer(source.order.id, target.offer.id)
        notice.value = () => formatText(t('Purchased {0} for {1} Copper. Buy order: {2}.'), receipt.quantity_total, coins(receipt.price_paid), displayLabel(receipt.buy_order_status))
      } else {
        await rejectBuyOffer(source.order.id, target.offer.id)
        notice.value = () => t('Offer declined. The item stays with its owner.')
      }
    }
    choice.value = undefined
    review.value = undefined
    sheet.value = undefined
    writing.value = false
    await refresh(listings.value?.page ?? 1, keyword.value, true)
  } catch (error) {
    errors.value = [message(error)]
    choice.value = undefined
  } finally {
    writing.value = false
  }
}

async function transact() {
  const target = review.value
  const id = actor.value
  if (!target || !id || !canTrade.value) return
  const pageNo = listings.value?.page ?? 1
  const search = keyword.value
  const generation = scope
  if (target.kind === 'buy' && estimate.value === undefined) return
  if (target.kind === 'sell' && (!sellOK.value || !selected.value)) return
  if (target.kind === 'cancel' && !mine.value?.active.some(item => item.id === target.row.id)) return
  if (target.kind === 'offer' && (!offerQtyOK.value || !offerItem.value)) return
  if (target.kind === 'barter' && (!barterOK.value || !barterItem.value)) return
  if (target.kind === 'order-offer' && (!orderQtyOK.value || !orderItem.value)) return
  if (target.kind === 'order-create' && !orderCreateOK.value) return
  if (target.kind === 'slots' && !slots.value) return
  if (target.kind === 'edit-note' && (!activeListings.value.some(item => item.id === target.row.id) || target.row.listing_type !== 'barter')) return
  writing.value = true
  errors.value = []
  notice.value = ''
  try {
    if (target.kind === 'slots') {
      const receipt = await purchaseMarketSlots(id)
      if (generation !== scope) return
      notice.value = () => formatText(t('Added {0} listing slots until {1} for {2} Copper.'), receipt.extra_slots, expiryLabel(receipt.expires_at), coins(receipt.cost))
    } else if (target.kind === 'edit-note') {
      const receipt = await updateListingWantNote(target.row.id, editNote.value)
      if (generation !== scope) return
      notice.value = () => receipt.want_note ? formatText(t('Updated note for {0}: {1}'), target.row.item_name, receipt.want_note) : formatText(t('Cleared the note for {0}.'), target.row.item_name)
    } else if (target.kind === 'buy') {
      const receipt = await buyMarketListing(target.row.id, id, buyQty.value)
      if (generation !== scope) return
      notice.value = () => Number.isFinite(receipt.price_paid) && Number.isSafeInteger(receipt.quantity_bought)
        ? formatText(t('Bought {0} × {1} for {2} Copper.'), receipt.quantity_bought, receipt.item_name || target.row.item_name, coins(receipt.price_paid))
        : t('Purchase complete. Check your warehouse.')
    } else if (target.kind === 'sell') {
      const listing = await createSellListing(id, selected.value!.id, quantity.value, price.value!)
      if (generation !== scope) return
      notice.value = () => formatText(t('Listed {0} × {1} · {2}.'), listing.quantity, listing.item_name, totalPrice(listing))
    } else if (target.kind === 'cancel') {
      const receipt = await cancelMarketListing(target.row.id)
      if (generation !== scope) return
      notice.value = () => formatText(t('Listing withdrawn. {0} is back in your warehouse.'), receipt.item_name || target.row.item_name)
        + (receipt.fee_refunded ? ' ' + formatText(t('Refund: {0} Copper.'), coins(receipt.fee_refunded)) : '')
    } else if (target.kind === 'offer') {
      const offer = await submitBarterOffer(target.row.id, id, offerItem.value!.id, offerQty.value)
      if (generation !== scope) return
      notice.value = () => formatText(t('Offered {0} × {1} for {2} × {3}. Awaiting the seller’s reply.'), offer.offered_quantity, offer.offered_item_name, target.row.quantity, target.row.item_name)
    } else if (target.kind === 'barter') {
      const listing = await createBarterListing(id, barterItem.value!.id, barterQty.value, barterNote.value)
      if (generation !== scope) return
      const fee = barterFee.value
      notice.value = () => formatText(t('Listed {0} × {1} for barter. Listing fee: {2} Copper.'), listing.quantity, listing.item_name, coins(fee))
        + (listing.want_note ? ' ' + t('Seeking:') + ' ' + listing.want_note : '')
    } else if (target.kind === 'order-offer') {
      const offer = await submitBuyOrderOffer(target.order.id, id, orderItem.value!.id, orderQty.value)
      if (generation !== scope) return
      notice.value = () => formatText(t('Offered {0} × {1} to {2}. Awaiting a reply.'), offer.quantity, offer.item_name, target.order.buyer_name || t('the buyer'))
    } else if (target.kind === 'order-create') {
      const order = await createBuyOrder(id, orderPricePayload.value, orderNote.value, orderKeepOpen.value)
      if (generation !== scope) return
      notice.value = () => formatText(t('Buy order posted: {0}.'), pricesText(order))
    } else if (target.kind === 'order-cancel') {
      await cancelBuyOrder(target.order.id)
      if (generation !== scope) return
      notice.value = () => t('Buy order cancelled. All pending offers were declined.')
    } else if (target.kind === 'cancel-offer') {
      await cancelBarterOffer(target.offer.id)
      if (generation !== scope) return
      notice.value = () => t('Barter offer withdrawn.')
    } else if (target.kind === 'cancel-buy-offer') {
      await cancelBuyOffer(target.offer.id)
      if (generation !== scope) return
      notice.value = () => t('Offer withdrawn from the buy order.')
    }
    review.value = undefined
    sheet.value = undefined
    writing.value = false
    // Never patch a wallet or a stack locally: re-read the server’s state after every accepted write.
    await refresh(pageNo, search, true)
  } catch (error) {
    if (generation === scope) {
      errors.value = [message(error)]
      review.value = undefined
    }
  } finally {
    if (generation === scope) writing.value = false
  }
}
</script>

<template>
  <aside class="market-panel panel" data-market-panel :data-market-tab="tab" :aria-busy="busy" aria-labelledby="market-title" @keydown.stop @keydown.esc="review ? dismiss() : emit('close')">
    <header class="market-head">
      <div><p class="eyebrow">{{ t('Foothill Market') }}</p><h2 id="market-title">{{ t('Personal market') }}</h2></div>
      <button type="button" class="icon-btn" data-action="close-market" :aria-label="t('Close market')" @click="emit('close')">✕</button>
    </header>
    <div class="market-wallet">
      <span v-if="player">{{ t('Trading as') }} <strong>{{ player.name }}</strong></span>
      <span v-else class="dim-note">{{ loading ? t('Checking your wallet…') : t('Wallet unavailable') }}</span>
      <span class="coins" :data-market-balance="player?.gold">{{ formatText(t('{0} Copper'), player?.gold === undefined ? '—' : coins(player.gold)) }}</span>
    </div>
    <div class="market-links">
      <button type="button" class="link-btn" data-action="market-inventory" @click="emit('inventory')">{{ t('Open inventory') }}</button>
      <button type="button" class="link-btn" data-action="market-refresh" :disabled="busy || !!review || !actor" @click="refresh()">{{ t('Refresh') }}</button>
    </div>
    <div v-if="!actor" class="market-state" data-market-unavailable>
      <h3>{{ t('Sign in with an adventurer to trade.') }}</h3>
      <p>{{ t('Trading requires a live connection.') }}</p>
    </div>
    <template v-else>
      <nav class="market-tabs" :aria-label="t('Market sections')">
        <button type="button" data-action="market-tab-browse" :class="{ on: tab === 'browse' }" :aria-pressed="tab === 'browse'" :disabled="!!review" @click="setTab('browse')">{{ t('Browse') }}</button>
        <button type="button" data-action="market-tab-sell" :class="{ on: tab === 'sell' }" :aria-pressed="tab === 'sell'" :disabled="!!review" @click="setTab('sell')">{{ t('Sell') }}</button>
        <button type="button" data-action="market-tab-wanted" :class="{ on: tab === 'wanted' }" :aria-pressed="tab === 'wanted'" :disabled="!!review" @click="setTab('wanted')">{{ t('Wanted') }}</button>
        <button type="button" data-action="market-tab-my" :class="{ on: tab === 'my' }" :aria-pressed="tab === 'my'" :disabled="!!review" @click="setTab('my')">{{ t('My market') }}</button>
      </nav>
      <div v-if="errors.length" class="error-line" role="alert" data-market-error>
        <p v-for="(line, index) in errors" :key="index">{{ typeof line === 'function' ? line() : t(line) }}</p>
      </div>
      <p v-if="notice" class="ok-line" role="status" data-market-notice>{{ typeof notice === 'function' ? notice() : notice }}</p>
      <p v-if="blocked" class="hint" data-market-blocked>{{ t('You can browse while your cultivator is busy, but you cannot trade.') }}</p>
      <section v-if="!review && (tab === 'sell' || tab === 'my')" class="slot-bar" data-market-slot-bar>
        <span class="slot-text">{{ t('Listing slots:') }} <strong data-market-slot-used>{{ slotUsed ?? '—' }}</strong> / <strong data-market-slot-max>{{ slotMax ?? '—' }}</strong>
          <template v-if="slots"> {{ formatText(t('(base {0}'), slots.base_slots) }}<template v-if="slots.extra_slots"> {{ formatText(t('+ extra {0}'), slots.extra_slots) }}</template>)</template>
          <template v-if="slots?.extra_slots_expires_at"> {{ formatText(t('· extra until {0}'), expiryLabel(slots.extra_slots_expires_at)) }}</template>
        </span>
        <button type="button" class="slot-btn" data-action="market-slots" :disabled="!canTrade || !slots" @click="openSlots">{{ formatText(t('Expand +{0} · {1} Copper'), slotAddHint, coins(slotPriceHint)) }}</button>
      </section>

      <section v-if="review && review.kind === 'offers' && sheet" class="market-body market-confirm" data-market-offers-sheet>
        <p class="eyebrow">{{ sheet.source.kind === 'listing' ? t('Offers on your listing') : t('Showcases on your wanted order') }}</p>
        <h3>{{ sheetTitle }}</h3>
        <p class="hint">{{ sheetSubtitle }}</p>
        <div v-if="sheet.loading" class="market-state">{{ t('Loading offers…') }}</div>
        <div v-else-if="sheet.error" class="error-line" role="alert">{{ t(sheet.error) }}</div>
        <div v-else-if="!sheet.offers.length" class="market-state">{{ t('No offers yet.') }}</div>
        <template v-else>
          <article v-for="offer in sheet.offers" :key="offer.id" class="listing-card" data-market-offer-row :data-offer-id="offer.id" :data-offer-status="offer.status">
            <div class="listing-title"><strong>{{ offer.itemName }} ×{{ offer.quantity }}</strong><span class="pill">{{ displayLabel(offer.rarity) }}</span><span class="pill" :class="statusClass(offer.status)">{{ displayLabel(offer.status) }}</span></div>
            <p v-if="offer.desc" class="listing-desc">{{ offer.desc }}</p>
            <p class="listing-meta"><span>{{ offer.buyerName ? formatText(t('From {0}'), offer.buyerName) : offer.sellerName ? formatText(t('From {0}'), offer.sellerName) : '' }}</span><span v-if="offer.unitPrice != null" class="price">{{ formatText(t('{0} Copper each'), coins(offer.unitPrice)) }}</span></p>
            <div v-if="offer.status === 'pending'" class="listing-actions">
              <button type="button" class="wide-btn primary-action" data-action="market-offer-accept" :disabled="writing" @click="decide(offer, 'accept')">{{ sheet.source.kind === 'listing' ? t('Accept trade') : t('Accept offer') }}</button>
              <button type="button" class="wide-btn" data-action="market-offer-reject" :disabled="writing" @click="decide(offer, 'reject')">{{ t('Reject') }}</button>
            </div>
          </article>
        </template>
        <div v-if="choice" class="market-choice" data-market-offer-decision>
          <p class="hint">{{ choice.action === 'accept' ? t('Accept this offer?') : t('Decline this offer?') }} <strong>{{ choice.offer.quantity }} × {{ choice.offer.itemName }}</strong></p>
          <button type="button" class="wide-btn primary-action" data-action="market-offer-decision-confirm" :disabled="writing" @click="confirmDecision">{{ choice.action === 'accept' ? t('Confirm acceptance') : t('Confirm rejection') }}</button>
          <button type="button" class="wide-btn" :disabled="writing" @click="choice = undefined">{{ t('Back') }}</button>
        </div>
        <button type="button" class="wide-btn" data-action="market-back" :disabled="writing" @click="dismiss">{{ t('Back') }}</button>
      </section>

      <section v-else-if="review" class="market-body market-confirm" data-market-confirm :data-confirm-kind="review.kind">
        <template v-if="review.kind === 'buy'">
          <p class="eyebrow">{{ t('Confirm purchase') }}</p>
          <h3>{{ review.row.item_name }}</h3>
          <p class="hint">{{ formatText(t('{0} available · {1}. You pay only for the quantity you buy.'), review.row.quantity, totalPrice(review.row)) }}</p>
          <label class="field-label">{{ t('Quantity') }}<input v-model.number="buyQty" type="number" inputmode="numeric" min="1" :max="review.row.quantity" step="1" data-action="market-buy-quantity" :disabled="writing" /></label>
          <p v-if="!inStock(buyQty, review.row.quantity)" class="error-text">{{ formatText(t('Choose a whole number from 1 to {0}.'), review.row.quantity) }}</p>
          <p class="total-line">{{ t('Estimated total') }} <strong data-market-confirm-total>{{ formatText(t('{0} Copper'), estimate === undefined ? '—' : coins(estimate)) }}</strong></p>
          <p class="dim-note">{{ t('Items go to your warehouse. The final price is set at purchase and may change.') }}</p>
          <button type="button" class="wide-btn primary-action" data-action="market-buy-confirm" :disabled="!canTrade || !inStock(buyQty, review.row.quantity) || estimate === undefined" @click="transact">{{ formatText(t('Confirm purchase · {0} Copper'), estimate === undefined ? '—' : coins(estimate)) }}</button>
        </template>
        <template v-else-if="review.kind === 'sell' && selected">
          <p class="eyebrow">{{ t('Confirm listing') }}</p>
          <h3>{{ formatText(t('{0} · {1} of {2}'), selected.name, quantity, selected.quantity ?? 1) }}</h3>
          <p class="hint">{{ t('Total listing price:') }} <strong>{{ formatText(t('{0} Copper'), coins(price!)) }}</strong></p>
          <p class="dim-note">{{ t('Listed items leave your warehouse until sold or withdrawn.') }}</p>
          <p v-if="feeRate != null && price != null" class="dim-note">{{ formatText(t('Estimated proceeds after fees: {0} Copper.'), coins(price * (1 - feeRate))) }}</p>
          <button type="button" class="wide-btn primary-action" data-action="market-sell-confirm" :disabled="!canTrade || !sellOK" @click="transact">{{ t('Confirm listing') }}</button>
        </template>
        <template v-else-if="review.kind === 'cancel'">
          <p class="eyebrow">{{ t('Confirm withdrawal') }}</p>
          <h3>{{ formatText(t('Withdraw {0}?'), review.row.item_name) }}</h3>
          <p class="hint">{{ formatText(t('The remaining {0} will return to your warehouse.'), review.row.quantity) }}<template v-if="review.row.listing_type === 'barter'"> {{ formatText(t('The listing fee of {0} Copper will be refunded.'), coins(fees[review.row.rarity ?? ''] ?? 0)) }}</template></p>
          <button type="button" class="wide-btn primary-action" data-action="market-cancel-confirm" :disabled="!canTrade" @click="transact">{{ t('Confirm withdrawal') }}</button>
        </template>
        <template v-else-if="review.kind === 'offer'">
          <p class="eyebrow">{{ t('Offer a barter trade') }}</p>
          <h3>{{ formatText(t('{0} · {1} available'), review.row.item_name, review.row.quantity) }}</h3>
          <p class="hint">{{ t('Offer the same number of items of this rarity:') }} <strong>{{ displayLabel(review.row.rarity) }}</strong> {{ t('The seller decides whether to accept.') }}</p>
          <p v-if="review.row.want_note" class="hint">{{ formatText(t('They want: {0}'), review.row.want_note) }}</p>
          <div v-if="!offerEligible.length" class="market-state">{{ formatText(t('You have no unlocked {0} item in your warehouse.'), displayLabel(review.row.rarity)) }}</div>
          <template v-else>
            <label class="field-label">{{ t('Your item') }}
              <select v-model="offerItemId" data-action="market-offer-item" :disabled="writing" @change="pickOfferItem">
                <option :value="undefined" disabled>{{ t('Choose an item…') }}</option>
                <option v-for="item in offerEligible" :key="item.id" :value="item.id" :data-market-warehouse-item="item.id" :data-quantity="item.quantity ?? 1">{{ item.name }} · ×{{ item.quantity ?? 1 }} · #{{ item.id }}</option>
              </select>
            </label>
            <label v-if="offerItem" class="field-label">{{ t('Quantity to swap') }}<input v-model.number="offerQty" type="number" inputmode="numeric" min="1" :max="offerMax" step="1" data-action="market-offer-quantity" :disabled="writing" /></label>
            <p v-if="offerItem && !offerQtyOK" class="error-text">{{ formatText(t('Choose a whole number from 1 to {0}.'), offerMax) }}</p>
            <p v-if="offerItem" class="total-line">{{ t('Swap') }} <strong>{{ offerQty }} × {{ offerItem.name }}</strong> {{ t('for') }} <strong>{{ offerQty }} × {{ review.row.item_name }}</strong>.</p>
            <button type="button" class="wide-btn primary-action" data-action="market-offer-confirm" :disabled="!canTrade || !offerQtyOK" @click="transact">{{ t('Send offer') }}</button>
          </template>
        </template>
        <template v-else-if="review.kind === 'barter' && barterItem">
          <p class="eyebrow">{{ t('Confirm barter listing') }}</p>
          <h3>{{ formatText(t('{0} · {1} of {2}'), barterItem.name, barterQty, barterItem.quantity ?? 1) }}</h3>
          <p class="hint">{{ formatText(t('List this item for an equal-rarity swap. The listing fee is {0} Copper and is refunded if you withdraw.'), coins(barterFee)) }}</p>
          <label class="field-label">{{ t('What do you want? (optional)') }}<input v-model="barterNote" maxlength="200" :placeholder="t('e.g. a same-tier spirit tea')" data-action="market-barter-note" :disabled="writing" /></label>
          <button type="button" class="wide-btn primary-action" data-action="market-barter-confirm" :disabled="!canTrade || !barterOK" @click="transact">{{ t('Confirm barter listing') }}</button>
        </template>
        <template v-else-if="review.kind === 'order-offer'">
          <p class="eyebrow">{{ t('Show an item to the buyer') }}</p>
          <h3>{{ pricesText(review.order) }}</h3>
          <p class="hint">{{ review.order.note || t('No note') }} · {{ review.order.keep_open ? t('Stays open after a trade') : t('Closes after one trade') }}</p>
          <div v-if="!orderEligible.length" class="market-state">{{ t('You have no unlocked warehouse item at a rarity this order buys.') }}</div>
          <template v-else>
            <label class="field-label">{{ t('Your item') }}
              <select v-model="orderItemId" data-action="market-order-item" :disabled="writing" @change="pickOrderItem">
                <option :value="undefined" disabled>{{ t('Choose an item…') }}</option>
                <option v-for="item in orderEligible" :key="item.id" :value="item.id" :data-market-warehouse-item="item.id" :data-quantity="item.quantity ?? 1">{{ item.name }} · ×{{ item.quantity ?? 1 }} · {{ displayLabel(item.rarity) }}</option>
              </select>
            </label>
            <label v-if="orderItem" class="field-label">{{ t('Quantity to show') }}<input v-model.number="orderQty" type="number" inputmode="numeric" min="1" :max="orderMax" step="1" data-action="market-order-quantity" :disabled="writing" /></label>
            <p v-if="orderItem && !orderQtyOK" class="error-text">{{ formatText(t('Choose a whole number from 1 to {0}.'), orderMax) }}</p>
            <p v-if="orderUnit != null && orderLine != null" class="total-line">{{ t('Buyer pays') }} <strong>{{ formatText(t('{0} Copper'), coins(orderLine)) }}</strong> {{ formatText(t('if they accept ({0} each).'), coins(orderUnit)) }}</p>
            <button type="button" class="wide-btn primary-action" data-action="market-order-offer-confirm" :disabled="!canTrade || !orderQtyOK" @click="transact">{{ t('Show item') }}</button>
          </template>
        </template>
        <template v-else-if="review.kind === 'order-create'">
          <p class="eyebrow">{{ t('Post a wanted order') }}</p>
          <h3>{{ t('What are you buying?') }}</h3>
          <p class="hint">{{ t('Set a unit price for at least one rarity. You pay when you accept an offer.') }}</p>
          <label v-for="rarity in RARITIES" :key="rarity" class="field-label">{{ formatText(t('{0} price (Copper each)'), displayLabel(rarity)) }}
            <input v-model.number="orderPrices[rarity]" type="number" inputmode="decimal" min="0.01" step="0.01" :data-action="`market-order-price-${rarity}`" :disabled="writing" />
          </label>
          <p v-if="sellRangesText" class="dim-note">{{ formatText(t('Price ranges: {0}'), sellRangesText) }}</p>
          <label class="field-label">{{ t('Note (optional)') }}<input v-model="orderNote" maxlength="200" data-action="market-order-note" :disabled="writing" /></label>
          <label class="check-line"><input v-model="orderKeepOpen" type="checkbox" data-action="market-order-keep-open" :disabled="writing" /> {{ t('Keep this order open after a trade') }}</label>
          <p v-if="!orderCreateOK" class="error-text">{{ t('Set at least one positive price.') }}</p>
          <button type="button" class="wide-btn primary-action" data-action="market-order-create-confirm" :disabled="!canTrade || !orderCreateOK" @click="transact">{{ t('Confirm wanted order') }}</button>
        </template>
        <template v-else-if="review.kind === 'order-cancel'">
          <p class="eyebrow">{{ t('Cancel wanted order') }}</p>
          <h3>{{ pricesText(review.order) }}</h3>
          <p class="hint">{{ t('This closes the order and rejects every pending showcase.') }}</p>
          <button type="button" class="wide-btn primary-action" data-action="market-order-cancel-confirm" :disabled="!canTrade" @click="transact">{{ t('Cancel wanted order') }}</button>
        </template>
        <template v-else-if="review.kind === 'cancel-offer'">
          <p class="eyebrow">{{ t('Cancel your offer') }}</p>
          <h3>{{ review.offer.offered_item_name }} ×{{ review.offer.offered_quantity }}</h3>
          <p class="hint">{{ t('The offer stops waiting for the seller. Your item stays in your warehouse.') }}</p>
          <button type="button" class="wide-btn primary-action" data-action="market-cancel-offer-confirm" :disabled="!canTrade" @click="transact">{{ t('Cancel offer') }}</button>
        </template>
        <template v-else-if="review.kind === 'cancel-buy-offer'">
          <p class="eyebrow">{{ t('Cancel your showcase') }}</p>
          <h3>{{ review.offer.item_name }} ×{{ review.offer.quantity }}</h3>
          <p class="hint">{{ t('The buyer will no longer see this showcase. Your item stays in your warehouse.') }}</p>
          <button type="button" class="wide-btn primary-action" data-action="market-cancel-buy-offer-confirm" :disabled="!canTrade" @click="transact">{{ t('Cancel showcase') }}</button>
        </template>
        <template v-else-if="review.kind === 'slots'">
          <p class="eyebrow">{{ t('Expand listing slots') }}</p>
          <h3>{{ formatText(t('+{0} listing slots · {1} hours'), slotAddHint, slotDurationHint) }}</h3>
          <p class="hint">{{ formatText(t('Each purchase costs {0} Copper and adds {1} hours to the duration of your extra slots.'), coins(slotPriceHint), slotDurationHint) }}</p>
          <p class="total-line">{{ t('Current use') }} <strong>{{ slotUsed ?? '—' }} / {{ slotMax ?? '—' }}</strong>{{ slots?.extra_slots_expires_at ? formatText(t(' · extra slots until {0}'), expiryLabel(slots.extra_slots_expires_at)) : '' }}</p>
          <p class="dim-note">{{ t('Your balance and listings refresh automatically after purchase.') }}</p>
          <button type="button" class="wide-btn primary-action" data-action="market-slots-confirm" :disabled="!canTrade || !slots" @click="transact">{{ formatText(t('Buy {0} slots · {1} Copper'), slotAddHint, coins(slotPriceHint)) }}</button>
        </template>
        <template v-else-if="review.kind === 'edit-note'">
          <p class="eyebrow">{{ t('Edit the barter note') }}</p>
          <h3>{{ review.row.item_name }}</h3>
          <p class="hint">{{ t('You can change the note while the listing stays active. The price cannot be changed.') }}</p>
          <label class="field-label">{{ t('What do you want? (optional, 200 characters)') }}<input v-model="editNote" maxlength="200" data-action="market-edit-note-input" :disabled="writing" /></label>
          <button type="button" class="wide-btn primary-action" data-action="market-edit-note-confirm" :disabled="!canTrade" @click="transact">{{ t('Save note') }}</button>
        </template>
        <button type="button" class="wide-btn" data-action="market-back" :disabled="writing" @click="dismiss">{{ t('Back') }}</button>
      </section>

      <div v-else-if="tab === 'browse'" class="market-body" data-market-pane="browse">
        <form class="search-row" role="search" @submit.prevent="submitSearch">
          <input v-model="query" type="search" maxlength="50" :placeholder="t('Search item, description, seller…')" :aria-label="t('Search listings')" data-action="market-search-input" />
          <button type="submit" data-action="market-search" :disabled="busy">{{ t('Search') }}</button>
          <button v-if="keyword" type="button" data-action="market-search-clear" :disabled="busy" @click="clearSearch">{{ t('Clear') }}</button>
        </form>
        <p class="dim-note">{{ t('Copper listings can be bought. Barter listings accept equal-rarity offers from your warehouse.') }}</p>
        <div v-if="loading && !listings" class="market-state">{{ t('Loading listings…') }}</div>
        <template v-else-if="listings">
          <div v-if="!listings.items.length" class="market-state">{{ listings.page > 1 ? t('This page is empty. Try the previous page.') : keyword ? formatText(t('No listings match “{0}”.'), keyword) : t('No active listings yet.') }}</div>
          <article v-for="row in listings.items" :key="row.id" class="listing-card" data-market-listing :data-listing-id="row.id" :data-listing-type="row.listing_type">
            <div class="listing-title"><strong>{{ row.item_name }} {{ row.clue_label }}</strong><span v-if="row.rarity" class="pill">{{ displayLabel(row.rarity) }}</span><span class="pill">×{{ row.quantity }}</span></div>
            <p v-if="row.uses_left != null" class="dim-note">{{ formatText(t('Uses left: {0}'), row.uses_left) }}</p>
            <p v-if="row.desc" class="listing-desc">{{ row.desc }}</p>
            <p v-if="row.listing_type === 'barter'" class="barter-note">{{ t('Barter listing · same-rarity swap') }}{{ row.want_note ? formatText(t(' · wants: {0}'), row.want_note) : '' }}</p>
            <div class="listing-meta"><span>{{ formatText(t('Seller: {0}'), row.seller_name || t('Unknown')) }}</span><span v-if="row.listing_type === 'sell'" class="price">{{ totalPrice(row) }}</span></div>
            <div class="listing-actions">
              <template v-if="row.listing_type === 'sell'">
                <button v-if="currentSeller(row)" type="button" class="wide-btn" disabled>{{ t('Your listing · manage in My market') }}</button>
                <button v-else type="button" class="wide-btn primary-action" data-action="market-buy" :disabled="!canTrade || !(typeof row.price === 'number' && row.price > 0)" @click="openBuy(row)">{{ t('Buy for Copper') }}</button>
              </template>
              <template v-else>
                <button v-if="currentSeller(row)" type="button" class="wide-btn" disabled>{{ t('Your barter listing · manage in My market') }}</button>
                <button v-else type="button" class="wide-btn primary-action" data-action="market-offer" :disabled="!canTrade || !warehouse.some(item => !item.is_player_locked && item.rarity === row.rarity)" @click="openBarterOffer(row)">{{ t('Offer a trade') }}</button>
              </template>
            </div>
          </article>
          <div class="pagination">
            <button type="button" data-action="market-prev" :disabled="busy || listings.page <= 1" @click="goPage(listings.page - 1)">{{ t('Previous') }}</button>
            <span data-market-page>{{ formatText(t('Page {0} of {1} · {2} listings'), listings.page, Math.max(1, listings.pages), listings.total) }}</span>
            <button type="button" data-action="market-next" :disabled="busy || listings.page >= listings.pages" @click="goPage(listings.page + 1)">{{ t('Next') }}</button>
          </div>
        </template>
      </div>

      <div v-else-if="tab === 'sell'" class="market-body" data-market-pane="sell">
        <h3 class="section-title">{{ t('Sell for Copper') }}</h3>
        <p class="hint">{{ t('Sell from your warehouse. Choose a whole stack or part of it, then set the total price.') }}</p>
        <div v-if="loading && !player" class="market-state">{{ t('Checking your warehouse…') }}</div>
        <div v-else-if="!player" class="market-state">{{ t('Your warehouse is unavailable. Refresh to try again.') }}</div>
        <div v-else-if="!player.warehouse" class="market-state">{{ t('Your warehouse could not be read. Refresh to try again.') }}</div>
        <div v-else-if="!player.warehouse.length" class="market-state">{{ t('Your warehouse is empty. Nothing can be listed yet.') }}</div>
        <template v-else>
          <label class="field-label">{{ t('Warehouse item') }}
            <select v-model="itemId" data-action="market-sell-item" :disabled="writing" @change="pickItem">
              <option :value="undefined" disabled>{{ t('Choose an item…') }}</option>
              <option v-for="item in player.warehouse" :key="item.id" :value="item.id" :disabled="!!item.is_player_locked" :data-market-warehouse-item="item.id" :data-quantity="item.quantity ?? 1">{{ item.name }} · ×{{ item.quantity ?? 1 }} · #{{ item.id }}{{ item.is_player_locked ? t(' · protected') : '' }}</option>
            </select>
          </label>
          <template v-if="selected">
            <p class="dim-note">{{ [displayLabel(selected.rarity), t(selected.condition_label || ''), selected.recovering ? t('Recovering') : ''].filter(Boolean).join(' · ') }}</p>
            <p v-if="selected.desc" class="listing-desc">{{ selected.desc }}</p>
            <label class="field-label">{{ t('Quantity to list') }}<input v-model.number="quantity" type="number" inputmode="numeric" min="1" :max="selected.quantity ?? 1" step="1" data-action="market-sell-quantity" :disabled="writing" /></label>
            <p v-if="!sellQtyOK" class="error-text">{{ formatText(t('Choose a whole number from 1 to {0}.'), selected.quantity ?? 1) }}</p>
            <label class="field-label">{{ t('Total asking price (Copper)') }}<input v-model.number="price" type="number" inputmode="decimal" min="0.01" step="0.01" :placeholder="t('Total for this quantity')" data-action="market-sell-price" :disabled="writing" /></label>
            <p v-if="range" class="dim-note">{{ formatText(t('{0}–{1} Copper for this quantity.'), coins(range.min), coins(range.max)) }}</p>
            <p v-if="price != null && price > 0 && !sellOK" class="error-text">{{ t('Enter a total within the price range, with up to two decimal places.') }}</p>
            <p v-if="feeRate != null" class="dim-note">{{ formatText(t('Sale fee: {0}%.'), coins(feeRate * 100)) }} <span v-if="sellOK && price != null">{{ formatText(t('Estimated proceeds: {0} Copper.'), coins(price * (1 - feeRate))) }}</span></p>
            <button type="button" class="wide-btn primary-action" data-action="market-sell" :disabled="!canTrade || !sellOK" @click="openSellReview">{{ t('Review listing') }}</button>
          </template>
        </template>

        <h3 class="section-title barter-section">{{ t('List for barter') }}</h3>
        <p class="hint">{{ t('Barter listings swap equal counts of the same rarity. The listing fee is prepaid and refunded if you withdraw.') }}</p>
        <div v-if="player?.warehouse?.length">
          <label class="field-label">{{ t('Warehouse item') }}
            <select v-model="barterItemId" data-action="market-barter-item" :disabled="writing" @change="pickBarterItem">
              <option :value="undefined" disabled>{{ t('Choose an item…') }}</option>
              <option v-for="item in player.warehouse" :key="item.id" :value="item.id" :disabled="!!item.is_player_locked" :data-market-warehouse-item="item.id" :data-quantity="item.quantity ?? 1">{{ item.name }} · ×{{ item.quantity ?? 1 }} · {{ displayLabel(item.rarity) }}{{ item.is_player_locked ? t(' · protected') : '' }}</option>
            </select>
          </label>
          <template v-if="barterItem">
            <label class="field-label">{{ t('Quantity to list') }}<input v-model.number="barterQty" type="number" inputmode="numeric" min="1" :max="barterMax" step="1" data-action="market-barter-quantity" :disabled="writing" /></label>
            <p v-if="!barterOK" class="error-text">{{ formatText(t('Choose a whole number from 1 to {0}.'), barterMax) }}</p>
            <p class="dim-note">{{ formatText(t('Listing fee: {0} Copper (refunded on withdrawal).'), coins(barterFee)) }}</p>
            <button type="button" class="wide-btn primary-action" data-action="market-barter" :disabled="!canTrade || !barterOK" @click="openBarterReview">{{ t('Review barter listing') }}</button>
          </template>
        </div>
        <div v-else-if="!loading" class="market-state">{{ t('Your warehouse is empty. Nothing can be listed yet.') }}</div>
      </div>

      <div v-else-if="tab === 'wanted'" class="market-body" data-market-pane="wanted">
        <div class="wanted-head">
          <div><h3 class="section-title">{{ t('Wanted board') }}</h3><p class="hint">{{ t('Buyers post a per-rarity price. Show an eligible warehouse item; the buyer chooses.') }}</p></div>
          <button type="button" class="link-btn" data-action="market-order-create" :disabled="!canTrade" @click="openOrderCreate">{{ t('Post a wanted order') }}</button>
        </div>
        <form class="search-row" role="search" @submit.prevent="submitWantedSearch">
          <input v-model="wantedQuery" type="search" maxlength="50" :placeholder="t('Search note or buyer…')" :aria-label="t('Search wanted orders')" data-action="market-wanted-search-input" />
          <button type="submit" data-action="market-wanted-search" :disabled="busy">{{ t('Search') }}</button>
          <button v-if="wantedKeyword" type="button" data-action="market-wanted-search-clear" :disabled="busy" @click="clearWantedSearch">{{ t('Clear') }}</button>
        </form>
        <div v-if="loading && !wanted" class="market-state">{{ t('Loading buy orders…') }}</div>
        <template v-else-if="wanted">
          <div v-if="!wanted.items.length" class="market-state">{{ wanted.page > 1 ? t('This page is empty. Try the previous page.') : wantedKeyword ? formatText(t('No wanted orders match “{0}”.'), wantedKeyword) : t('No active wanted orders yet.') }}</div>
          <article v-for="order in wanted.items" :key="order.id" class="listing-card" data-market-buy-order :data-order-id="order.id">
            <div class="listing-title"><strong>{{ order.buyer_name || t('A buyer') }}</strong><span v-if="order.keep_open" class="pill">{{ t('stays open') }}</span><span v-if="order.offers_count" class="pill">{{ formatText(t('{0} offers'), order.offers_count) }}</span></div>
            <p class="listing-meta"><span>{{ pricesText(order) }}</span></p>
            <p v-if="order.note" class="listing-desc">{{ order.note }}</p>
            <div class="listing-actions">
              <template v-if="currentBuyer(order)">
                <button type="button" class="wide-btn" data-action="market-order-offers" @click="openOrderOffers(order)">{{ t('View showcases') }}</button>
                <button type="button" class="wide-btn" data-action="market-order-cancel" :disabled="!canTrade" @click="openOrderCancel(order)">{{ t('Cancel order') }}</button>
              </template>
              <button v-else type="button" class="wide-btn primary-action" data-action="market-order-offer" :disabled="!canTrade || !warehouse.some(item => !item.is_player_locked && (order.prices[item.rarity ?? ''] ?? 0) > 0)" @click="openOrderOffer(order)">{{ t('Show an item') }}</button>
            </div>
          </article>
          <div class="pagination">
            <button type="button" data-action="market-wanted-prev" :disabled="busy || wanted.page <= 1" @click="goWantedPage(wanted.page - 1)">{{ t('Previous') }}</button>
            <span data-market-wanted-page>{{ formatText(t('Page {0} of {1} · {2} orders'), wanted.page, Math.max(1, wanted.pages), wanted.total) }}</span>
            <button type="button" data-action="market-wanted-next" :disabled="busy || wanted.page >= wanted.pages" @click="goWantedPage(wanted.page + 1)">{{ t('Next') }}</button>
          </div>
        </template>
      </div>

      <div v-else class="market-body" data-market-pane="my">
        <div v-if="!mine && !myOrders && !mySalesOffers && !myWantedOffers" class="market-state">{{ loading ? t('Loading your market…') : t('Your market is unavailable. Try refreshing.') }}</div>
        <template v-else>
          <section>
            <h3 class="section-title">{{ t('My listings') }}</h3>
            <div v-if="!activeListings.length && !historyListings.length" class="market-state">{{ formatText(t('No listings for {0} yet.'), player?.name || t('this adventurer')) }}</div>
            <article v-for="row in activeListings" :key="row.id" class="listing-card" data-market-my-listing :data-listing-id="row.id" :data-listing-type="row.listing_type">
              <div class="listing-title"><strong>{{ row.item_name }}</strong><span class="pill">×{{ row.quantity }}</span><span class="pill">{{ row.listing_type === 'sell' ? t('Copper') : t('Barter') }}</span></div>
              <p class="listing-meta"><span>{{ row.listing_type === 'sell' ? totalPrice(row) : formatText(t('Barter · {0}'), row.want_note ? t('wants: ') + row.want_note : t('wants a same-rarity swap')) }}</span><span>{{ displayLabel(row.rarity) }}</span></p>
              <div class="listing-actions">
                <button v-if="row.listing_type === 'barter'" type="button" class="wide-btn" data-action="market-listing-offers" @click="openListingOffers(row)">{{ t('View offers') }}</button>
                <button v-if="row.listing_type === 'barter'" type="button" class="wide-btn" data-action="market-edit-note" :disabled="!canTrade" @click="openEditNote(row)">{{ t('Edit note') }}</button>
                <button type="button" class="wide-btn" data-action="market-cancel" :disabled="!canTrade" @click="openCancel(row)">{{ t('Withdraw listing') }}</button>
              </div>
            </article>
            <article v-for="row in historyListings" :key="row.id" class="listing-card history" data-market-my-history :data-listing-id="row.id" :data-market-history-status="row.status">
              <div class="listing-title"><strong>{{ row.item_name }}</strong><span v-if="row.status === 'completed'" class="pill completed" data-market-completed>{{ t('Completed') }}</span><span v-else class="pill">{{ historyStatus(row.status) }}</span></div>
              <p class="listing-meta">
                <span v-if="row.status === 'completed'">{{ formatText(t('Completed · {0}'), row.listing_type === 'sell' ? totalPrice(row) : t('Barter')) }}</span>
                <span v-else>×{{ row.quantity }} · {{ row.listing_type === 'sell' ? totalPrice(row) : t('Barter') }}</span>
                <span>{{ row.buyer_name ? formatText(t('Buyer: {0}'), row.buyer_name) : '' }}</span>
              </p>
            </article>
          </section>

          <section>
            <h3 class="section-title">{{ t('My wanted orders') }}</h3>
            <div v-if="!activeOrders.length && !historyOrders.length" class="market-state">{{ formatText(t('No wanted orders for {0}.'), player?.name || t('this adventurer')) }}</div>
            <article v-for="order in activeOrders" :key="order.id" class="listing-card" data-market-my-order :data-order-id="order.id">
              <div class="listing-title"><strong>{{ pricesText(order) }}</strong><span v-if="order.keep_open" class="pill">{{ t('stays open') }}</span></div>
              <p class="listing-meta"><span>{{ order.note || t('No note') }}</span><span>{{ order.keep_open ? t('Open until cancelled') : t('Closes after one trade') }}</span></p>
              <div class="listing-actions">
                <button type="button" class="wide-btn" data-action="market-order-offers" @click="openOrderOffers(order)">{{ t('View showcases') }}</button>
                <button type="button" class="wide-btn" data-action="market-order-cancel" :disabled="!canTrade" @click="openOrderCancel(order)">{{ t('Cancel order') }}</button>
              </div>
            </article>
            <article v-for="order in historyOrders" :key="order.id" class="listing-card history" data-market-my-order-history :data-order-id="order.id">
              <div class="listing-title"><strong>{{ pricesText(order) }}</strong><span class="pill">{{ displayLabel(order.status || 'closed') }}</span></div>
              <p class="listing-meta"><span>{{ order.note || t('No note') }}</span><span>{{ order.price_paid != null ? formatText(t('Paid {0} Copper'), coins(order.price_paid)) : '' }}</span></p>
            </article>
          </section>

          <section>
            <h3 class="section-title">{{ t('My barter offers') }}</h3>
            <div v-if="!myBarterOffers.length" class="market-state">{{ t('You have not offered a barter trade.') }}</div>
            <article v-for="offer in myBarterOffers" :key="offer.id" class="listing-card" data-market-my-offer :data-offer-id="offer.id" :data-offer-status="offer.status">
              <div class="listing-title"><strong>{{ offer.offered_item_name }} ×{{ offer.offered_quantity }}</strong><span class="pill">{{ displayLabel(offer.offered_rarity) }}</span><span class="pill" :class="statusClass(offer.status)">{{ displayLabel(offer.status) }}</span></div>
              <p class="listing-meta"><span>{{ formatText(t('For {0}{1}'), offer.listing?.item_name || formatText(t('listing #{0}'), offer.listing_id), offer.listing?.seller_name ? ` · ${offer.listing.seller_name}` : '') }}</span></p>
              <div v-if="offer.status === 'pending'" class="listing-actions">
                <button type="button" class="wide-btn" data-action="market-cancel-offer" :disabled="!canTrade" @click="openCancelOffer(offer)">{{ t('Cancel offer') }}</button>
              </div>
            </article>
          </section>

          <section>
            <h3 class="section-title">{{ t('My wanted showcases') }}</h3>
            <div v-if="!myOrderOffers.length" class="market-state">{{ t('You have not shown an item to a wanted order.') }}</div>
            <article v-for="offer in myOrderOffers" :key="offer.id" class="listing-card" data-market-my-buy-offer :data-offer-id="offer.id" :data-offer-status="offer.status">
              <div class="listing-title"><strong>{{ offer.item_name }} ×{{ offer.quantity }}</strong><span class="pill">{{ displayLabel(offer.rarity) }}</span><span class="pill" :class="statusClass(offer.status)">{{ displayLabel(offer.status) }}</span></div>
              <p class="listing-meta"><span>{{ formatText(t('To {0}{1}'), offer.buy_order?.buyer_name || formatText(t('order #{0}'), offer.buy_order_id), offer.buy_order?.prices?.[offer.rarity] != null ? formatText(t(' · {0} Copper each'), coins(offer.buy_order.prices[offer.rarity])) : '') }}</span></p>
              <div v-if="offer.status === 'pending'" class="listing-actions">
                <button type="button" class="wide-btn" data-action="market-cancel-buy-offer" :disabled="!canTrade" @click="openCancelBuyOffer(offer)">{{ t('Cancel showcase') }}</button>
              </div>
            </article>
          </section>
        </template>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.market-panel { position: absolute; top: 78px; right: 22px; bottom: 44px; width: min(500px, calc(100vw - 32px)); display: flex; flex-direction: column; padding: 18px; overflow: hidden; box-shadow: 0 24px 60px rgba(0, 0, 0, .5); }
.market-head { display: flex; justify-content: space-between; align-items: flex-start; flex: none; }
.eyebrow { margin: 0 0 4px; color: var(--ink-gold); font-size: 10px; letter-spacing: .18em; text-transform: uppercase; }
.market-head h2 { margin: 0; font-size: 19px; font-weight: 500; letter-spacing: .08em; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 5px; min-width: 38px; min-height: 38px; }
.market-wallet { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-top: 12px; color: var(--ink-muted); font-size: 12px; overflow-wrap: anywhere; }
.market-wallet strong { color: var(--ink-paper); font-weight: 500; }
.coins { color: var(--ink-gold); white-space: nowrap; font-variant-numeric: tabular-nums; }
.market-links { display: flex; justify-content: space-between; gap: 10px; margin-top: 6px; }
.link-btn { padding: 4px 0; border: 0; background: transparent; color: var(--ink-gold); font: inherit; font-size: 11px; text-decoration: underline; }
.link-btn:disabled { opacity: .45; }
.market-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin: 10px 0 4px; flex: none; }
.market-tabs button { min-height: 36px; border: 1px solid rgba(143, 160, 168, .23); border-radius: 7px; background: rgba(10, 15, 19, .5); color: var(--ink-muted); font: inherit; font-size: 11.5px; }
.market-tabs button.on { border-color: rgba(216, 171, 90, .62); background: rgba(216, 171, 90, .12); color: var(--ink-gold); }
.market-tabs button:disabled { opacity: .55; }
.market-body { flex: 1; min-height: 0; overflow-y: auto; overflow-wrap: anywhere; padding: 8px 4px 4px 0; overscroll-behavior: contain; }
.market-state { text-align: center; padding: 22px 8px; line-height: 1.7; color: rgba(232, 226, 212, .84); font-size: 12.5px; }
.market-state h3 { margin: 0 0 8px; color: var(--ink-gold); font-size: 17px; font-weight: 500; }
.market-state p { margin: 0; }
.hint, .dim-note { margin: 8px 0; font-size: 11.5px; line-height: 1.65; color: var(--ink-muted); }
.search-row { display: flex; gap: 5px; margin: 8px 0; }
.search-row input { flex: 1; min-width: 0; min-height: 38px; padding: 6px 8px; border: 1px solid rgba(143, 160, 168, .3); border-radius: 6px; background: #111a1f; color: var(--ink-paper); font: inherit; font-size: 12px; }
.search-row button { padding: 5px 9px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 6px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font: inherit; font-size: 11px; }
.search-row button:disabled { opacity: .45; }
.listing-card { padding: 11px; margin: 8px 0; border: 1px solid rgba(143, 160, 168, .22); border-radius: 9px; background: rgba(10, 15, 19, .46); }
.listing-card.history { opacity: .8; }
.listing-title { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.listing-title strong { margin-right: auto; color: var(--ink-paper); font-size: 13.5px; font-weight: 500; }
.pill { padding: 2px 7px; border: 1px solid rgba(143, 160, 168, .28); border-radius: 999px; color: var(--ink-muted); font-size: 10px; }
.pill.pending { border-color: rgba(216, 171, 90, .5); color: var(--ink-gold); }
.pill.accepted { border-color: rgba(95, 174, 154, .5); color: var(--ink-jade); }
.pill.closed { opacity: .7; }
.listing-desc { margin: 6px 0; color: rgba(232, 226, 212, .8); font-size: 11.5px; line-height: 1.6; }
.listing-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 5px; margin: 7px 0 0; color: var(--ink-muted); font-size: 11px; }
.price { color: var(--ink-gold); }
.barter-note { margin: 6px 0; color: var(--ink-gold); font-size: 11px; line-height: 1.55; }
.listing-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.wide-btn { width: 100%; min-height: 38px; padding: 7px 9px; border: 1px solid rgba(216, 171, 90, .5); border-radius: 8px; background: rgba(216, 171, 90, .14); color: var(--ink-gold); font: inherit; font-size: 12.5px; }
.wide-btn:disabled { opacity: .5; cursor: default; }
.primary-action { color: #21190e; background: var(--ink-gold); }
.pagination { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 12px 0 2px; color: var(--ink-muted); font-size: 10.5px; text-align: center; }
.pagination button { padding: 6px 8px; border: 1px solid rgba(216, 171, 90, .35); border-radius: 6px; background: transparent; color: var(--ink-gold); font: inherit; font-size: 11px; }
.pagination button:disabled { opacity: .4; }
.error-line, .ok-line { margin: 8px 0; padding: 7px 10px; border-radius: 8px; font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.error-line { border: 1px solid rgba(192, 86, 63, .55); color: #f0b8a8; max-height: 18dvh; overflow-y: auto; }
.error-line p { margin: 0; }
.error-text { margin: 6px 0; color: #f0b8a8; font-size: 11px; }
.ok-line { border: 1px solid rgba(95, 174, 154, .45); color: var(--ink-jade); }
.field-label { display: grid; gap: 6px; margin: 10px 0; font-size: 11px; color: var(--ink-muted); }
.field-label input, .field-label select { width: 100%; min-width: 0; min-height: 38px; padding: 6px 8px; border: 1px solid rgba(143, 160, 168, .3); border-radius: 6px; background: #111a1f; color: var(--ink-paper); font: inherit; font-size: 13px; }
.check-line { display: flex; align-items: center; gap: 8px; margin: 10px 0; font-size: 11.5px; color: var(--ink-muted); }
.check-line input { width: 18px; height: 18px; }
.section-title { margin: 14px 0 6px; color: var(--ink-gold); font-size: 12px; font-weight: 500; letter-spacing: .1em; }
.barter-section { margin-top: 24px; padding-top: 14px; border-top: 1px solid rgba(143, 160, 168, .18); }
.wanted-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.wanted-head .section-title { margin-top: 0; }
.wanted-head .link-btn { white-space: nowrap; margin-top: 6px; }
.market-confirm h3 { margin: 4px 0 8px; color: var(--ink-paper); font-size: 17px; font-weight: 500; }
.market-confirm .wide-btn { margin-top: 8px; }
.total-line { margin: 10px 0 4px; font-size: 12px; color: var(--ink-muted); }
.total-line strong { color: var(--ink-gold); font-weight: 500; }
.market-choice { margin: 10px 0; padding: 10px; border: 1px solid rgba(216, 171, 90, .45); border-radius: 9px; background: rgba(216, 171, 90, .08); }
.slot-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; margin: 8px 0 2px; padding: 7px 9px; border: 1px solid rgba(143, 160, 168, .2); border-radius: 8px; background: rgba(10, 15, 19, .35); color: var(--ink-muted); font-size: 11px; line-height: 1.5; }
.slot-text strong { color: var(--ink-paper); font-weight: 500; }
.slot-btn { flex: none; min-height: 34px; padding: 5px 9px; border: 1px solid rgba(216, 171, 90, .45); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font: inherit; font-size: 10.5px; }
.slot-btn:disabled { opacity: .5; }
.pill.completed { border-color: rgba(95, 174, 154, .55); color: var(--ink-jade); }
.market-panel { z-index: 5; pointer-events: auto; }
@media (max-height: 520px) {
  .market-panel.panel { top: 8px; bottom: 8px; overflow-y: auto; }
  .market-body { flex: none; overflow: visible; }
}
@media (max-width: 720px) { .market-panel { top: 62px; right: 12px; bottom: 20px; width: calc(100vw - 24px); padding: 14px; } .market-tabs button { min-height: 40px; font-size: 11px; } .wide-btn { min-height: 42px; } }
@media (max-width: 720px) { .slot-bar { align-items: stretch; } .slot-btn { width: 100%; min-height: 40px; } }
</style>

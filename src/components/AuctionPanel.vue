<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { t, locale } from '../data/i18n'
import { guest, session } from '../data/auth-store'
import { isLive, mainAdventurerId } from '../data/tavern-store'
import { fetchPlayerState, type PlayerState } from '../api/player-state'
import {
  cancelSecretAuctionBid, fetchSecretAuctionHistory, fetchSecretAuctionLots, placeSecretAuctionBid,
  type AuctionHistoryStatus, type SecretAuctionHistoryLot, type SecretAuctionHistoryPage,
  type SecretAuctionLot, type SecretAuctionPage,
} from '../api/market'

const emit = defineEmits<{ close: [] }>()
type Tab = 'open' | 'history'
const tab = ref<Tab>('open')
const lots = shallowRef<SecretAuctionPage>()
const history = shallowRef<SecretAuctionHistoryPage>()
const player = shallowRef<PlayerState>()
const loading = ref(false)
const writing = ref(false)
const errors = ref<Array<string | (() => string)>>([])
const notice = shallowRef<'' | (() => string)>('')
const bidTarget = shallowRef<SecretAuctionLot>()
const bidAmount = ref<number>()
const cancelTarget = shallowRef<SecretAuctionLot>()
let scope = 0
let read: AbortController | undefined

const actor = computed(() => {
  const id = mainAdventurerId.value
  return isLive.value && session.value && !guest.value && id !== null && Number.isSafeInteger(id) && id > 0 ? id : null
})
const blocked = computed(() => player.value?.status && !['idle', 'resting'].includes(player.value.status))
const canBid = computed(() => !!actor.value && player.value?.id === actor.value && !blocked.value && !writing.value && !loading.value)
function formatText(text: string, ...values: unknown[]) {
  return text.replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)] ?? ''))
}
function displayLabel(value?: string | null) {
  if (!value) return ''
  return t(value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, ' '))
}
const coins = (n: number) => n.toLocaleString(locale.value, { maximumFractionDigits: 2 })
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const statusLabel = (status: AuctionHistoryStatus) => status === 'settled_won' ? t('Sold') : status === 'settled_pass' ? t('Unsold') : t('Cancelled')
function endLabel(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(locale.value, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
function reset() {
  scope++
  read?.abort()
  read = undefined
  lots.value = undefined
  history.value = undefined
  player.value = undefined
  loading.value = writing.value = false
  errors.value = []
  notice.value = ''
  bidTarget.value = undefined
  cancelTarget.value = undefined
  bidAmount.value = undefined
  tab.value = 'open'
}
async function refresh(openPage = lots.value?.page ?? 1, historyPage = history.value?.page ?? 1) {
  const id = actor.value
  if (!id || writing.value || loading.value || bidTarget.value || cancelTarget.value) return
  const controller = new AbortController()
  read = controller
  const timeout = setTimeout(() => controller.abort(), 15000)
  loading.value = true
  errors.value = []
  const [openResult, historyResult, playerResult] = await Promise.allSettled([
    fetchSecretAuctionLots(id, openPage, controller.signal),
    fetchSecretAuctionHistory(id, historyPage, controller.signal),
    fetchPlayerState(id, controller.signal),
  ])
  clearTimeout(timeout)
  if (read !== controller || actor.value !== id) return
  read = undefined
  loading.value = false
  if (controller.signal.aborted) {
    errors.value = [() => formatText(t('The hidden auction took too long to respond. Please refresh.'))]
    return
  }
  if (openResult.status === 'fulfilled') lots.value = openResult.value
  if (historyResult.status === 'fulfilled') history.value = historyResult.value
  if (playerResult.status === 'fulfilled') player.value = playerResult.value
  for (const result of [openResult, historyResult, playerResult]) {
    if (result.status === 'rejected') errors.value.push(message(result.reason))
  }
}
watch([actor, session], () => { reset(); void refresh() }, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => { scope++; read?.abort() })

function setTab(next: Tab) {
  if (writing.value || bidTarget.value || cancelTarget.value || next === tab.value) return
  tab.value = next
  notice.value = ''
}
function openBid(lot: SecretAuctionLot) {
  if (!canBid.value) return
  notice.value = ''
  errors.value = []
  cancelTarget.value = undefined
  bidTarget.value = lot
  bidAmount.value = lot.my_bid_amount ?? (lot.reserve_price > 0 ? lot.reserve_price : undefined)
}
function openCancel(lot: SecretAuctionLot) {
  if (!canBid.value || lot.my_bid_amount === undefined) return
  notice.value = ''
  errors.value = []
  bidTarget.value = undefined
  cancelTarget.value = lot
}
function dismissConfirm() {
  if (writing.value) return
  bidTarget.value = undefined
  cancelTarget.value = undefined
}
async function submitBid() {
  const target = bidTarget.value
  const id = actor.value
  const amount = bidAmount.value
  if (!target || !id || !canBid.value || amount == null || !Number.isFinite(amount) || amount <= 0) return
  if (target.reserve_price > 0 && amount < target.reserve_price) {
    errors.value = [() => formatText(t('Bid at least {0} Copper to meet the reserve.'), coins(target.reserve_price))]
    return
  }
  const generation = scope
  writing.value = true
  errors.value = []
  notice.value = ''
  try {
    const receipt = await placeSecretAuctionBid(target.id, id, amount)
    if (generation !== scope) return
    notice.value = () => formatText(t('{0} · {1} Copper held · Bidders: {2}'), receipt.my_bid_amount === amount && target.my_bid_amount !== undefined ? t('Bid updated') : t('Bid placed'), coins(receipt.my_bid_amount), receipt.bid_count)
    bidTarget.value = undefined
    writing.value = false
    await refresh(lots.value?.page ?? 1, history.value?.page ?? 1)
  } catch (error) {
    if (generation === scope) {
      errors.value = [message(error)]
      bidTarget.value = undefined
    }
  } finally {
    if (generation === scope) writing.value = false
  }
}
async function confirmCancel() {
  const target = cancelTarget.value
  const id = actor.value
  if (!target || !id || !canBid.value) return
  const generation = scope
  writing.value = true
  errors.value = []
  notice.value = ''
  try {
    await cancelSecretAuctionBid(target.id, id)
    if (generation !== scope) return
    notice.value = () => formatText(t('Bid withdrawn. Your deposit for {0} has been returned.'), target.item_name)
    cancelTarget.value = undefined
    writing.value = false
    await refresh(lots.value?.page ?? 1, history.value?.page ?? 1)
  } catch (error) {
    if (generation === scope) {
      errors.value = [message(error)]
      cancelTarget.value = undefined
    }
  } finally {
    if (generation === scope) writing.value = false
  }
}
function goOpen(page: number) {
  if (!lots.value || page < 1 || page > Math.max(1, lots.value.pages)) return
  void refresh(page, history.value?.page ?? 1)
}
function goHistory(page: number) {
  if (!history.value || page < 1 || page > Math.max(1, history.value.pages)) return
  void refresh(lots.value?.page ?? 1, page)
}
</script>

<template>
  <aside class="auction-panel panel" data-auction-panel :data-auction-tab="tab" :aria-busy="loading || writing" aria-labelledby="auction-title" @keydown.stop>
    <header class="auction-head">
      <div><p class="eyebrow">{{ t('Sealed bids') }}</p><h2 id="auction-title">{{ t('Hidden auction') }}</h2></div>
      <button type="button" class="icon-btn" data-action="close-auction" :aria-label="t('Close auction')" @click="emit('close')">✕</button>
    </header>
    <div class="auction-wallet">
      <span v-if="player">{{ t('Bidding as') }} <strong>{{ player.name }}</strong></span>
      <span v-else class="dim-note">{{ loading ? t('Checking your wallet…') : t('Wallet unavailable') }}</span>
      <span class="coins" :data-auction-balance="player?.gold">{{ formatText(t('{0} Copper'), player?.gold === undefined ? '—' : coins(player.gold)) }}</span>
    </div>
    <div class="auction-links">
      <button type="button" class="link-btn" data-action="auction-refresh" :disabled="loading || writing || !!bidTarget || !!cancelTarget || !actor" @click="refresh()">{{ t('Refresh') }}</button>
    </div>
    <div v-if="!actor" class="auction-state" data-auction-unavailable>
      <h3>{{ t('Sign in with an adventurer to bid.') }}</h3>
      <p>{{ t('The hidden auction requires a live connection and an idle or resting adventurer.') }}</p>
    </div>
    <template v-else>
      <nav class="auction-tabs" :aria-label="t('Auction sections')">
        <button type="button" data-action="auction-tab-open" :class="{ on: tab === 'open' }" :aria-pressed="tab === 'open'" :disabled="!!bidTarget || !!cancelTarget" @click="setTab('open')">{{ t('Open lots') }}</button>
        <button type="button" data-action="auction-tab-history" :class="{ on: tab === 'history' }" :aria-pressed="tab === 'history'" :disabled="!!bidTarget || !!cancelTarget" @click="setTab('history')">{{ t('History') }}</button>
      </nav>
      <div v-if="errors.length" class="error-line" role="alert" data-auction-error>
        <p v-for="(line, index) in errors" :key="index">{{ typeof line === 'function' ? line() : t(line) }}</p>
      </div>
      <p v-if="notice" class="ok-line" role="status" data-auction-notice>{{ typeof notice === 'function' ? notice() : notice }}</p>
      <p v-if="blocked" class="hint" data-auction-blocked>{{ t('You can browse lots while your cultivator is busy, but you cannot bid.') }}</p>

      <section v-if="bidTarget" class="auction-body auction-confirm" data-auction-bid-form>
        <p class="eyebrow">{{ t('Sealed bid') }}</p>
        <h3>{{ bidTarget.item_name }} · {{ displayLabel(bidTarget.rarity) }}</h3>
        <p class="hint">{{ t('Bid funds are held until the auction ends. If you change your bid, only the difference is charged or refunded.') }}</p>
        <p v-if="bidTarget.reserve_price > 0" class="dim-note">{{ formatText(t('Reserve price: {0} Copper. A bid must be at least this high.'), coins(bidTarget.reserve_price)) }}</p>
        <p v-if="player?.gold !== undefined" class="dim-note">{{ formatText(t('Wallet: {0} Copper.'), coins(player.gold ?? 0)) }}</p>
        <label class="field-label">{{ t('Bid amount (Copper)') }}<input v-model.number="bidAmount" type="number" inputmode="decimal" min="0.01" step="0.01" data-action="auction-bid-amount" :disabled="writing" /></label>
        <p v-if="bidAmount != null && (!Number.isFinite(bidAmount) || bidAmount <= 0)" class="error-text">{{ t('Enter a positive amount.') }}</p>
        <button type="button" class="wide-btn primary-action" data-action="auction-bid-confirm" :disabled="!canBid || bidAmount == null || !Number.isFinite(bidAmount) || bidAmount <= 0 || (bidTarget.reserve_price > 0 && bidAmount < bidTarget.reserve_price)" @click="submitBid">{{ bidTarget.my_bid_amount !== undefined ? t('Change bid') : t('Place bid') }}</button>
        <button type="button" class="wide-btn" data-action="auction-back" :disabled="writing" @click="dismissConfirm">{{ t('Back') }}</button>
      </section>

      <section v-else-if="cancelTarget" class="auction-body auction-confirm" data-auction-cancel-form>
        <p class="eyebrow">{{ t('Withdraw sealed bid') }}</p>
        <h3>{{ cancelTarget.item_name }}</h3>
        <p class="hint">{{ t('Your bid will be removed and your Copper returned. Other bidders cannot see your bid.') }}</p>
        <button type="button" class="wide-btn primary-action" data-action="auction-cancel-bid-confirm" :disabled="!canBid" @click="confirmCancel">{{ t('Withdraw bid') }}</button>
        <button type="button" class="wide-btn" data-action="auction-back" :disabled="writing" @click="dismissConfirm">{{ t('Back') }}</button>
      </section>

      <div v-else-if="tab === 'open'" class="auction-body" data-auction-pane="open">
        <p class="hint">{{ t('Only the number of bidders is public. The highest bid wins. If the highest bids tie, the lot goes unsold and everyone gets a refund. You may change or withdraw your bid before bidding closes.') }}</p>
        <div v-if="loading && !lots" class="auction-state">{{ t('Loading lots…') }}</div>
        <template v-else-if="lots">
          <div v-if="!lots.items.length" class="auction-state">{{ lots.page > 1 ? t('This page is empty. Try the previous page.') : t('No lots are open right now.') }}</div>
          <article v-for="lot in lots.items" :key="lot.id" class="lot-card" data-auction-lot :data-auction-id="lot.id">
            <div class="lot-title"><strong>{{ lot.item_name }}</strong><span class="pill">{{ displayLabel(lot.rarity) }}</span><span class="pill">×{{ lot.quantity }}</span><span v-if="lot.is_immutable" class="pill immutable">{{ t('Immutable') }}</span></div>
            <p v-if="lot.desc" class="lot-desc">{{ lot.desc }}</p>
            <p class="lot-meta"><span>{{ formatText(t('Bidders: {0}'), lot.bid_count) }}</span><span v-if="lot.reserve_price > 0">{{ formatText(t('Reserve {0}'), coins(lot.reserve_price)) }}</span><span>{{ formatText(t('Ends {0}'), endLabel(lot.ends_at)) }}</span></p>
            <p v-if="lot.my_bid_amount !== undefined" class="my-bid" data-auction-my-bid>{{ t('Your sealed bid:') }} <strong>{{ formatText(t('{0} Copper'), coins(lot.my_bid_amount)) }}</strong></p>
            <div class="lot-actions">
              <button type="button" class="wide-btn primary-action" data-action="auction-bid" :disabled="!canBid" @click="openBid(lot)">{{ lot.my_bid_amount !== undefined ? t('Change bid') : t('Place a bid') }}</button>
              <button v-if="lot.my_bid_amount !== undefined" type="button" class="wide-btn" data-action="auction-cancel-bid" :disabled="!canBid" @click="openCancel(lot)">{{ t('Withdraw bid') }}</button>
            </div>
          </article>
          <div class="pagination">
            <button type="button" data-action="auction-prev" :disabled="loading || lots.page <= 1" @click="goOpen(lots.page - 1)">{{ t('Previous') }}</button>
            <span data-auction-page>{{ formatText(t('Page {0} of {1} · {2} lots'), lots.page, Math.max(1, lots.pages), lots.total) }}</span>
            <button type="button" data-action="auction-next" :disabled="loading || lots.page >= lots.pages" @click="goOpen(lots.page + 1)">{{ t('Next') }}</button>
          </div>
        </template>
      </div>

      <div v-else class="auction-body" data-auction-pane="history">
        <p class="hint">{{ t('Closed lots show the result and winner name, never any bid amount or final price.') }}</p>
        <div v-if="loading && !history" class="auction-state">{{ t('Loading auction history…') }}</div>
        <template v-else-if="history">
          <div v-if="!history.items.length" class="auction-state">{{ history.page > 1 ? t('This page is empty. Try the previous page.') : t('No closed lots yet.') }}</div>
          <article v-for="lot in history.items" :key="lot.id" class="lot-card history" data-auction-history :data-auction-id="lot.id" :data-auction-status="lot.status">
            <div class="lot-title"><strong>{{ lot.item_name }}</strong><span class="pill">{{ displayLabel(lot.rarity) }}</span><span class="pill">{{ statusLabel(lot.status) }}</span></div>
            <p v-if="lot.desc" class="lot-desc">{{ lot.desc }}</p>
            <p class="lot-meta"><span>{{ formatText(t('Bidders: {0}'), lot.bid_count) }}</span><span>{{ formatText(t('Ended {0}'), endLabel(lot.ends_at)) }}</span></p>
            <p v-if="lot.winner_name" class="winner">{{ t('Winner:') }} <strong>{{ lot.winner_name }}</strong></p>
            <p v-if="lot.my_result === 'won'" class="result won">{{ t('You won this lot.') }}</p>
            <p v-else-if="lot.my_result === 'lost'" class="result lost">{{ t('Your bid was refunded.') }}</p>
          </article>
          <div class="pagination">
            <button type="button" data-action="auction-prev" :disabled="loading || history.page <= 1" @click="goHistory(history.page - 1)">{{ t('Previous') }}</button>
            <span data-auction-page>{{ formatText(t('Page {0} of {1} · {2} lots'), history.page, Math.max(1, history.pages), history.total) }}</span>
            <button type="button" data-action="auction-next" :disabled="loading || history.page >= history.pages" @click="goHistory(history.page + 1)">{{ t('Next') }}</button>
          </div>
        </template>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.auction-panel { position: absolute; top: 78px; right: 22px; bottom: 44px; width: min(500px, calc(100vw - 32px)); display: flex; flex-direction: column; padding: 18px; overflow: hidden; box-shadow: 0 24px 60px rgba(0, 0, 0, .5); z-index: 6; pointer-events: auto; --auction-violet: #9b8bd8; }
.auction-head { display: flex; justify-content: space-between; align-items: flex-start; flex: none; }
.eyebrow { margin: 0 0 4px; color: var(--auction-violet); font-size: 10px; letter-spacing: .18em; text-transform: uppercase; }
.auction-head h2 { margin: 0; font-size: 19px; font-weight: 500; letter-spacing: .08em; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 5px; min-width: 38px; min-height: 38px; }
.auction-wallet { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-top: 12px; color: var(--ink-muted); font-size: 12px; overflow-wrap: anywhere; }
.auction-wallet strong { color: var(--ink-paper); font-weight: 500; }
.coins { color: var(--ink-gold); white-space: nowrap; font-variant-numeric: tabular-nums; }
.auction-links { display: flex; justify-content: flex-end; margin-top: 6px; }
.link-btn { padding: 4px 0; border: 0; background: transparent; color: var(--ink-gold); font: inherit; font-size: 11px; text-decoration: underline; }
.link-btn:disabled { opacity: .45; }
.auction-tabs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; margin: 10px 0 4px; flex: none; }
.auction-tabs button { min-height: 38px; border: 1px solid rgba(155, 139, 216, .32); border-radius: 7px; background: rgba(10, 15, 19, .5); color: var(--ink-muted); font: inherit; font-size: 12px; }
.auction-tabs button.on { border-color: rgba(155, 139, 216, .75); background: rgba(155, 139, 216, .16); color: #c9bdf5; }
.auction-tabs button:disabled { opacity: .55; }
.auction-body { flex: 1; min-height: 0; overflow-y: auto; overflow-wrap: anywhere; padding: 8px 4px 4px 0; overscroll-behavior: contain; }
.auction-state { text-align: center; padding: 22px 8px; line-height: 1.7; color: rgba(232, 226, 212, .84); font-size: 12.5px; }
.auction-state h3 { margin: 0 0 8px; color: var(--auction-violet); font-size: 17px; font-weight: 500; }
.auction-state p { margin: 0; }
.hint, .dim-note { margin: 8px 0; font-size: 11.5px; line-height: 1.65; color: var(--ink-muted); }
.lot-card { padding: 11px; margin: 8px 0; border: 1px solid rgba(155, 139, 216, .26); border-radius: 9px; background: rgba(10, 15, 19, .46); }
.lot-card.history { opacity: .82; border-color: rgba(143, 160, 168, .22); }
.lot-title { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.lot-title strong { margin-right: auto; color: var(--ink-paper); font-size: 13.5px; font-weight: 500; }
.pill { padding: 2px 7px; border: 1px solid rgba(143, 160, 168, .28); border-radius: 999px; color: var(--ink-muted); font-size: 10px; }
.pill.immutable { border-color: rgba(155, 139, 216, .55); color: #c9bdf5; }
.lot-desc { margin: 6px 0; color: rgba(232, 226, 212, .8); font-size: 11.5px; line-height: 1.6; }
.lot-meta { display: flex; flex-wrap: wrap; gap: 5px 11px; margin: 7px 0 0; color: var(--ink-muted); font-size: 11px; }
.my-bid { margin: 7px 0 0; padding: 7px 9px; border: 1px solid rgba(155, 139, 216, .42); border-radius: 7px; background: rgba(155, 139, 216, .1); color: #c9bdf5; font-size: 11.5px; }
.winner { margin: 7px 0 0; font-size: 11.5px; color: var(--ink-paper); }
.result { margin: 5px 0 0; font-size: 11.5px; font-weight: 600; }
.result.won { color: var(--ink-jade); }
.result.lost { color: var(--ink-muted); }
.lot-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.wide-btn { width: 100%; min-height: 38px; padding: 7px 9px; border: 1px solid rgba(155, 139, 216, .55); border-radius: 8px; background: rgba(155, 139, 216, .12); color: #c9bdf5; font: inherit; font-size: 12.5px; }
.wide-btn:disabled { opacity: .5; cursor: default; }
.primary-action { color: #161225; background: #b9aaf0; border-color: #b9aaf0; }
.pagination { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 12px 0 2px; color: var(--ink-muted); font-size: 10.5px; text-align: center; }
.pagination button { padding: 6px 8px; border: 1px solid rgba(155, 139, 216, .4); border-radius: 6px; background: transparent; color: #c9bdf5; font: inherit; font-size: 11px; }
.pagination button:disabled { opacity: .4; }
.auction-confirm h3 { margin: 4px 0 8px; color: var(--ink-paper); font-size: 17px; font-weight: 500; }
.auction-confirm .wide-btn { margin-top: 8px; }
.field-label { display: grid; gap: 6px; margin: 10px 0; font-size: 11px; color: var(--ink-muted); }
.field-label input { width: 100%; min-width: 0; min-height: 38px; padding: 6px 8px; border: 1px solid rgba(143, 160, 168, .3); border-radius: 6px; background: #111a1f; color: var(--ink-paper); font: inherit; font-size: 13px; }
.error-line, .ok-line { margin: 8px 0; padding: 7px 10px; border-radius: 8px; font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.error-line { border: 1px solid rgba(192, 86, 63, .55); color: #f0b8a8; max-height: 18dvh; overflow-y: auto; }
.error-line p { margin: 0; }
.error-text { margin: 6px 0; color: #f0b8a8; font-size: 11px; }
.ok-line { border: 1px solid rgba(95, 174, 154, .45); color: var(--ink-jade); }
@media (max-height: 520px) { .auction-panel.panel { top: 8px; bottom: 8px; overflow-y: auto; } .auction-body { flex: none; overflow: visible; } }
@media (max-width: 720px) { .auction-panel { top: 62px; right: 12px; bottom: 20px; width: calc(100vw - 24px); padding: 14px; } .auction-tabs button { min-height: 42px; } .wide-btn { min-height: 42px; } }
</style>

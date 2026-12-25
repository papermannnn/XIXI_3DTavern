<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isZh, locale, t, tp } from '../data/i18n'
import {
  claimGuildAward, fetchGuildState, joinGuild,
  type GuildAwardReceipt, type GuildAwardTask, type GuildWarState,
} from '../api/guild'
import { fetchPlayerState, fetchPlayerWallet, type PlayerState } from '../api/player-state'
import { ensureMainAdventurer, isLive, mainAdventurerId } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()

const state = ref<GuildWarState | null>(null)
const advId = ref<number | null>(null)
const player = ref<PlayerState | null>(null)
const wallet = ref<{ gold?: number; spirit_stone?: number } | null>(null)
const loading = ref(true)
const refreshing = ref(false)
const joining = ref(false)
const claiming = ref(false)
const errorText = ref('')
const actionError = ref('')
const serverNotice = ref('')
const joinNotes = ref<{ already: boolean; awaiting: boolean }>({ already: false, awaiting: false })
const claimReceipt = ref<GuildAwardReceipt | null>(null)
const confirmClaim = ref(false)

let disposed = false
let loadSeq = 0

const statusLabels: Record<string, string> = {
  active: 'Ongoing',
  finished: 'Finished',
}

const busy = computed(() => refreshing.value || joining.value || claiming.value)
const enrollment = computed(() => state.value?.enrollment ?? null)
const awards = computed(() => state.value?.awards ?? null)
const myFactionKey = computed(() => enrollment.value?.faction_key ?? null)
const confirmTask = computed(() => awards.value?.task ?? null)
const listSeparator = computed(() => (isZh.value ? '、' : ', '))

const canJoin = computed(() => Boolean(
  isLive.value && state.value?.enabled && state.value.season?.status === 'active'
  && enrollment.value?.joined !== true && !joining.value && advId.value !== null,
))
const canClaim = computed(() => Boolean(
  isLive.value && state.value?.enabled && awards.value?.claimable === true
  && awards.value.claimed !== true && awards.value.task != null
  && !claiming.value && advId.value !== null,
))

const winnerLabel = computed(() => {
  const current = awards.value
  if (!current) return ''
  return current.winner_faction_name || factionName(current.winner_faction) || t('No champion decided')
})
const weakerFactionLabel = computed(() => {
  const balance = state.value?.balance
  if (!balance) return ''
  return balance.weaker_faction ? factionName(balance.weaker_faction) || balance.weaker_faction : t('Not decided yet')
})
const nextPickLabel = computed(() => {
  const balance = state.value?.balance
  if (!balance) return ''
  return balance.next_pick_faction ? factionName(balance.next_pick_faction) || balance.next_pick_faction : t('Not decided yet')
})
const claimRewardsNote = computed(() => {
  const receipt = claimReceipt.value
  if (!receipt || receipt.already_claimed) return ''
  const parts: string[] = []
  if (receipt.spirit_stones != null) parts.push(tp('{n} spirit stones', { n: fmt(receipt.spirit_stones) }))
  for (const material of receipt.materials ?? []) parts.push(`${material.name} ×${fmt(material.quantity)}`)
  if (!parts.length) return ''
  return tp('Rewards credited: {rewards}', { rewards: parts.join(listSeparator.value) })
})

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
function fmt(value: number) {
  return value.toLocaleString(locale.value === 'zh' ? 'zh-CN' : 'en-US')
}
function pct(value: number) {
  return `${(value * 100).toFixed(1)}%`
}
function parseServerTime(raw: string | null | undefined): Date | null {
  if (!raw) return null
  const text = raw.trim()
  if (!text) return null
  // Server timestamps are UTC; a bare ISO string without a zone would otherwise be read as local time.
  const normalized = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(text) ? text : `${text}Z`
  const date = new Date(normalized)
  return Number.isFinite(date.getTime()) ? date : null
}
function formatDate(raw: string | null | undefined) {
  const date = parseServerTime(raw)
  if (!date) return '—'
  return date.toLocaleDateString(locale.value === 'zh' ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}
function formatDateTime(raw: string | null | undefined) {
  const date = parseServerTime(raw)
  if (!date) return '—'
  return date.toLocaleString(locale.value === 'zh' ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
function factionName(key: string | null | undefined) {
  if (!key) return ''
  return state.value?.factions.find(faction => faction.key === key)?.name ?? ''
}
function keyedFactionName(key: string) {
  return factionName(key) || key || t('Unassigned')
}
function rowFactionName(row: { faction_key: string; faction_name: string }) {
  return row.faction_name || factionName(row.faction_key) || t('Unassigned')
}
function rewardsText(task: GuildAwardTask | null | undefined) {
  if (!task) return ''
  const parts = [tp('{n} spirit stones', { n: fmt(task.spirit_stones) })]
  for (const material of task.materials) parts.push(`${material.name} ×${fmt(material.quantity)}`)
  return parts.join(listSeparator.value)
}

async function refreshWallet() {
  const id = advId.value
  if (id === null) return
  try {
    const nextPlayer = await fetchPlayerState(id)
    if (disposed || advId.value !== id) return
    player.value = nextPlayer
    const nextWallet = await fetchPlayerWallet(nextPlayer).catch(() => null)
    if (!disposed && advId.value === id && nextWallet) wallet.value = nextWallet
  } catch {
    // Wallet display is best effort; the guild state stays authoritative.
  }
}

async function load(quiet = false, options: { wallet?: boolean } = {}) {
  if (disposed || !isLive.value) return
  const seq = ++loadSeq
  refreshing.value = true
  if (!state.value) loading.value = true
  try {
    let id = advId.value
    if (id === null) {
      id = await ensureMainAdventurer().catch(() => null)
      if (disposed || seq !== loadSeq) return
      if (id === null) {
        state.value = null
        loading.value = false
        return
      }
      if (mainAdventurerId.value !== null && mainAdventurerId.value !== id) {
        applyAdventurerChange(mainAdventurerId.value)
        return
      }
      advId.value = id
    }
    const next = await fetchGuildState(id)
    if (disposed || seq !== loadSeq || advId.value !== id) return
    state.value = next
    if (!quiet) errorText.value = ''
    if (options.wallet !== false) await refreshWallet()
  } catch (error) {
    if (!disposed && seq === loadSeq && (!quiet || !state.value)) errorText.value = msgOf(error)
  } finally {
    if (!disposed && seq === loadSeq) {
      refreshing.value = false
      loading.value = false
    }
  }
}

function applyAdventurerChange(next: number | null) {
  loadSeq++
  advId.value = next
  state.value = null
  player.value = null
  wallet.value = null
  errorText.value = ''
  actionError.value = ''
  serverNotice.value = ''
  joinNotes.value = { already: false, awaiting: false }
  claimReceipt.value = null
  confirmClaim.value = false
  refreshing.value = false
  loading.value = true
  if (next !== null) void load()
  else loading.value = false
}

watch(mainAdventurerId, next => {
  if (disposed || !isLive.value) return
  if (next === advId.value) return
  // ensureMainAdventurer may auto-select the first main while the opening request is still resolving it.
  if (advId.value === null && refreshing.value && next !== null) return
  applyAdventurerChange(next)
})

async function runJoin() {
  const id = advId.value
  if (id === null || joining.value || !canJoin.value) return
  joining.value = true
  actionError.value = ''
  serverNotice.value = ''
  joinNotes.value = { already: false, awaiting: false }
  try {
    const result = await joinGuild(id)
    if (disposed || advId.value !== id) return
    serverNotice.value = result.serverMessage
    joinNotes.value = { already: result.receipt.already_joined, awaiting: result.receipt.awaiting_assignment }
  } catch (error) {
    if (!disposed && advId.value === id) actionError.value = msgOf(error)
  } finally {
    // Re-pull authoritative state after every write attempt; never patch enrolment locally.
    if (!disposed && advId.value === id) await load(true, { wallet: false })
    joining.value = false
  }
}

function openClaimConfirm() {
  if (!canClaim.value) return
  confirmClaim.value = true
}

async function runClaim() {
  const id = advId.value
  if (id === null || claiming.value) return
  if (!canClaim.value) {
    confirmClaim.value = false
    return
  }
  claiming.value = true
  actionError.value = ''
  serverNotice.value = ''
  claimReceipt.value = null
  try {
    const result = await claimGuildAward(id)
    if (disposed || advId.value !== id) return
    serverNotice.value = result.serverMessage
    claimReceipt.value = result.receipt
    confirmClaim.value = false
    await refreshWallet()
  } catch (error) {
    if (!disposed && advId.value === id) actionError.value = msgOf(error)
    confirmClaim.value = false
  } finally {
    confirmClaim.value = false
    // Always re-pull state after a claim attempt; the server is the only source of reward truth.
    if (!disposed && advId.value === id) await load(true, { wallet: false })
    claiming.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (confirmClaim.value) {
    confirmClaim.value = false
    return
  }
  emit('close')
}

onMounted(() => {
  if (document.pointerLockElement) document.exitPointerLock()
  window.addEventListener('keydown', onKeydown)
  void load()
})
onBeforeUnmount(() => {
  disposed = true
  loadSeq++
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="gw-overlay" @click.self="emit('close')">
      <section class="gw-dialog panel" data-guild-panel :data-enabled="state ? String(state.enabled) : 'loading'"
        :data-season-status="state?.season?.status || ''" role="dialog" aria-modal="true" :aria-label="t('Guild War')">
        <header class="gw-head">
          <div>
            <p class="eyebrow">{{ t('Two halls · Biweekly season') }}<template v-if="state?.season?.label"> · {{ state.season.label }}</template></p>
            <h2>{{ t('Guild War') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-guild" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>

        <div class="gw-body">
          <div v-if="loading" class="gw-state" data-guild-state="loading">{{ t('Reading the guild war records…') }}</div>
          <div v-else-if="!isLive" class="gw-state" data-guild-state="offline">{{ t('Sign in with a live connection to view the Guild War.') }}</div>
          <div v-else-if="errorText && !state" class="gw-error" data-guild-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="gw-btn" data-action="guild-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <div v-else-if="advId === null" class="gw-state" data-guild-state="no-adventurer">
            <p>{{ t('No main cultivator is available for this account yet. Create or choose one in the Fieldbook, then try again.') }}</p>
            <button type="button" class="gw-btn" data-action="guild-retry" :disabled="refreshing" @click="load()">{{ t('Retry') }}</button>
          </div>

          <template v-else-if="state">
            <div class="toolbar">
              <button type="button" class="gw-btn" data-action="guild-refresh" :disabled="busy" @click="load()">{{ t('Refresh guild state') }}</button>
              <span class="micro">{{ t('Read once on open; refresh manually.') }} · {{ t('Spirit stones') }} {{ wallet?.spirit_stone ?? '—' }}</span>
            </div>
            <div v-if="errorText" class="gw-error compact" role="alert">{{ errorText }}</div>
            <div v-if="actionError" class="gw-error compact" data-guild-error role="alert">{{ actionError }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>
            <p v-if="joinNotes.already" class="gw-note" data-join-note="already">{{ t('You had already enrolled this season; your existing enrolment stands.') }}</p>
            <p v-if="joinNotes.awaiting" class="gw-note warn" data-join-note="awaiting">{{ t('Enrolment recorded. You are awaiting this week’s faction assignment; the server places new members at the next weekly rebalance.') }}</p>
            <p v-if="claimReceipt?.already_claimed" class="gw-note" data-claim-note="already">{{ t('This week’s champion hall task reward was already claimed earlier.') }}</p>
            <p v-if="claimRewardsNote" class="gw-note jade" data-claim-note="rewards">{{ claimRewardsNote }}</p>

            <section v-if="!state.enabled" class="gw-banner" data-guild-state="disabled">
              <strong>{{ t('The Guild War is not open yet.') }}</strong>
              <p class="micro">{{ t('Enrolment, faction balance and weekly rewards will appear here once the server opens the season.') }}</p>
            </section>
            <section v-else-if="!state.season" class="gw-banner" data-guild-state="no-season">
              <strong>{{ t('No season has been posted for the Guild War yet.') }}</strong>
              <p class="micro">{{ t('Past seasons and any settled records remain listed below.') }}</p>
            </section>
            <template v-else>
              <section class="gw-card" data-section="guild-season" :data-season-key="state.season.season_key" :data-season-status="state.season.status">
                <div class="row-between">
                  <h3>{{ t('Season overview') }}</h3>
                  <span class="pill" data-field="season-status">{{ t(statusLabels[state.season.status] ?? state.season.status) }}</span>
                </div>
                <div class="stats-grid">
                  <div>
                    <span>{{ t('Season') }}</span>
                    <strong>{{ state.season.label }}</strong>
                    <em>{{ state.season.season_key }}</em>
                  </div>
                  <div>
                    <span>{{ t('Season window') }}</span>
                    <strong>{{ formatDate(state.season.starts_at) }} – {{ formatDate(state.season.ends_at) }}</strong>
                    <em>{{ state.season.week_key }} · {{ tp('Week {current} of {total}', { current: fmt(state.season.season_week), total: fmt(state.season.season_week_count) }) }} · {{ tp('Weeks remaining: {n}', { n: fmt(state.season.weeks_remaining) }) }}</em>
                  </div>
                </div>
                <p class="micro rule-note">{{ t('How the weekly index works: each hall is scored only by member share and capped power share, weighted by the server. Expedition activity never adds to a hall’s total score; it only affects activity leaderboard rank, weekly task eligibility, and deep tie-breaks.') }}</p>
              </section>

              <section class="gw-card" data-section="guild-enrollment">
                <div class="row-between">
                  <h3>{{ t('My hall') }}</h3>
                  <span v-if="state.enrollment?.joined" class="pill" data-field="enrollment-state">
                    {{ state.enrollment?.awaiting_assignment || !state.enrollment?.faction_name ? t('Awaiting assignment') : t('Enrolled') }}
                  </span>
                </div>
                <template v-if="state.enrollment?.joined">
                  <p v-if="state.enrollment?.faction_name" class="server-copy faction-highlight" data-field="my-faction">{{ state.enrollment?.faction_name }}</p>
                  <p v-else class="warn-note" data-field="awaiting-assignment">{{ t('You are enrolled and awaiting assignment. Factions are assigned by the server at the weekly rebalance, so your hall will be posted then.') }}</p>
                  <p class="micro">{{ t('Enrolled on') }} {{ formatDateTime(state.enrollment?.joined_at) }}</p>
                </template>
                <template v-else>
                  <p class="hint">{{ t('Enrol to enter this season’s two-hall contest. You cannot pick a hall yourself; the server assigns factions by capped power each week after a snake draft.') }}</p>
                  <p v-if="state.season.status !== 'active'" class="micro">{{ t('Enrolment is only open while the season is active.') }}</p>
                  <button type="button" class="gw-btn primary" data-action="guild-join" :disabled="!canJoin" @click="runJoin">
                    {{ joining ? t('Enrolling…') : t('Enrol in the Guild War') }}
                  </button>
                </template>
              </section>

              <section class="gw-card" data-section="guild-factions">
                <div class="row-between">
                  <h3>{{ t('Hall standings') }}</h3>
                  <span class="micro">{{ t('Names and figures come from the server.') }}</span>
                </div>
                <p v-if="!state.factions.length" class="hint">{{ t('No hall balance has been posted yet.') }}</p>
                <div v-else class="faction-grid">
                  <article v-for="faction in state.factions" :key="faction.key" class="faction-card"
                    :data-faction-key="faction.key" :data-my-faction="faction.key === myFactionKey ? 'true' : 'false'"
                    :data-weekly-winner="String(faction.weekly_winner)">
                    <div class="row-between">
                      <strong class="faction-name">{{ faction.name }}</strong>
                      <span class="tag-row">
                        <span v-if="faction.weekly_winner" class="pill winner" data-tag="weekly-winner">{{ t('Weekly champion') }}</span>
                        <span v-if="faction.key === myFactionKey" class="pill mine" data-tag="my-faction">{{ t('My hall') }}</span>
                      </span>
                    </div>
                    <dl class="metric-list">
                      <div><dt>{{ t('Hall members') }}</dt><dd>{{ fmt(faction.member_count) }}</dd></div>
                      <div><dt>{{ t('Active members') }}</dt><dd>{{ fmt(faction.active_count) }}</dd></div>
                      <div><dt>{{ t('Capped power') }}</dt><dd>{{ fmt(faction.capped_power) }}</dd></div>
                      <div><dt>{{ t('Total power') }}</dt><dd>{{ fmt(faction.total_power) }}</dd></div>
                      <div><dt>{{ t('Member share') }}</dt><dd>{{ pct(faction.person_ratio) }}</dd></div>
                      <div><dt>{{ t('Power share') }}</dt><dd>{{ pct(faction.power_ratio) }}</dd></div>
                      <div class="strong-row"><dt>{{ t('Weighted index') }}</dt><dd data-field="weighted-index">{{ pct(faction.weighted_index) }}</dd></div>
                    </dl>
                    <p class="comp-line">
                      <span class="pill" :class="{ on: faction.compensation.next_pick }" :data-next-pick="String(faction.compensation.next_pick)">
                        {{ faction.compensation.next_pick ? t('Next week’s snake first pick') : t('Not next week’s first pick') }}
                      </span>
                    </p>
                    <p class="micro">{{ faction.compensation.note }}</p>
                  </article>
                </div>
              </section>

              <section class="gw-card" data-section="guild-balance">
                <div class="row-between">
                  <h3>{{ t('This week’s balance') }}</h3>
                  <span v-if="state.balance" class="micro">{{ state.balance.week_key }}</span>
                </div>
                <p v-if="!state.balance" class="hint" data-balance-empty>{{ t('This week’s balance has not been settled yet.') }}</p>
                <template v-else>
                  <div class="stats-grid">
                    <div><span>{{ t('Member weight') }}</span><strong data-field="person-weight">{{ fmt(state.balance.person_weight) }}</strong></div>
                    <div><span>{{ t('Power weight') }}</span><strong data-field="power-weight">{{ fmt(state.balance.power_weight) }}</strong></div>
                    <div><span>{{ t('Power cap') }}</span><strong data-field="power-cap">{{ fmt(state.balance.power_cap) }}</strong></div>
                    <div><span>{{ t('Computed at') }}</span><strong>{{ formatDateTime(state.balance.computed_at) }}</strong></div>
                  </div>
                  <div class="balance-picks">
                    <p><span>{{ t('Weaker hall this week') }}</span><strong>{{ weakerFactionLabel }}</strong></p>
                    <p><span>{{ t('Next snake first pick') }}</span><strong>{{ nextPickLabel }}</strong></p>
                  </div>
                  <h4>{{ t('Snake draft order') }}</h4>
                  <p v-if="!state.balance.snake_order.length" class="hint">{{ t('No snake draft order has been recorded for this week.') }}</p>
                  <ol v-else class="snake-list" data-list="snake-order">
                    <li v-for="(entry, index) in state.balance.snake_order" :key="entry.adventurer_id" class="snake-row"
                      :data-adventurer-id="entry.adventurer_id" :data-faction-key="entry.faction_key">
                      <span class="snake-pos">{{ index + 1 }}</span>
                      <span class="snake-name">{{ entry.name }}</span>
                      <span class="pill">{{ keyedFactionName(entry.faction_key) }}</span>
                      <span class="micro">{{ t('Power') }} {{ fmt(entry.power) }}</span>
                    </li>
                  </ol>
                </template>
              </section>

              <section class="gw-card" data-section="guild-awards">
                <div class="row-between">
                  <h3>{{ t('Champion hall weekly task') }}</h3>
                  <span v-if="state.awards" class="pill" data-field="award-state">
                    {{ state.awards.claimed ? t('Claimed') : state.awards.claimable ? t('Claimable') : t('Not claimable') }}
                  </span>
                </div>
                <p v-if="!state.awards" class="hint" data-awards-empty>{{ t('No weekly champion task is posted for this season yet.') }}</p>
                <template v-else>
                  <p class="micro award-winner">
                    <span>{{ t('Last week’s champion') }}:</span> <strong data-field="winner-faction">{{ winnerLabel }}</strong>
                    · {{ t('Last settled week') }}: {{ state.awards.last_week_key || '—' }}
                  </p>
                  <template v-if="state.awards.task">
                    <div class="award-task" data-field="award-task">
                      <div class="row-between">
                        <strong>{{ state.awards.task.name }}</strong>
                        <span class="pill">{{ tp('{n} spirit stones', { n: fmt(state.awards.task.spirit_stones) }) }}</span>
                      </div>
                      <ul v-if="state.awards.task.materials.length" class="material-list" data-list="award-materials">
                        <li v-for="material in state.awards.task.materials" :key="material.name">
                          <span>{{ material.name }}</span><strong>×{{ fmt(material.quantity) }}</strong>
                        </li>
                      </ul>
                      <p class="micro">{{ t('Requirement') }}: {{ state.awards.task.requirement }}</p>
                    </div>
                  </template>
                  <p v-else-if="!state.awards.blockers.length" class="hint" data-awards-empty-task>{{ t('No weekly task reward has been posted for last week yet.') }}</p>
                  <ul v-if="state.awards.blockers.length" class="blocker-list" data-list="award-blockers">
                    <li v-for="(blocker, index) in state.awards.blockers" :key="`${blocker.code}-${index}`" class="warn-note" :data-blocker-code="blocker.code">{{ blocker.message }}</li>
                  </ul>
                  <p v-if="state.awards.claimed" class="micro" data-field="claimed-at">
                    {{ state.awards.claimed_at ? tp('Claimed on {date}', { date: formatDateTime(state.awards.claimed_at) }) : t('Claimed') }}
                  </p>
                  <button type="button" class="gw-btn primary" data-action="guild-claim" :disabled="!canClaim" @click="openClaimConfirm">
                    {{ claiming ? t('Claiming…') : state.awards.claimed ? t('Weekly task reward claimed') : t('Claim weekly task reward') }}
                  </button>
                </template>
              </section>

              <section class="gw-card" data-section="guild-leaderboard">
                <div class="row-between">
                  <h3>{{ t('Weekly activity leaderboard') }}</h3>
                  <span class="micro">{{ state.leaderboard.week_key }}</span>
                </div>
                <div class="stats-grid">
                  <div>
                    <span>{{ t('My rank') }}</span>
                    <strong data-field="my-position">{{ state.leaderboard.my_position === null ? t('Not ranked') : `#${fmt(state.leaderboard.my_position)}` }}</strong>
                  </div>
                  <div>
                    <span>{{ t('My expeditions this week') }}</span>
                    <strong data-field="my-activity">{{ fmt(state.leaderboard.my_activity_count) }}</strong>
                  </div>
                </div>
                <p class="micro">{{ t('Expedition activity only affects this leaderboard, weekly task eligibility and deep tie-breaks; it never adds to a hall’s total score.') }}</p>
                <p v-if="!state.leaderboard.rows.length" class="hint" data-leaderboard-empty>{{ t('No one has completed an expedition this week yet, so the activity leaderboard is empty.') }}</p>
                <ul v-else class="list">
                  <li v-for="row in state.leaderboard.rows" :key="row.adventurer_id" class="row-item" :class="{ mine: row.adventurer_id === advId }"
                    :data-adventurer-id="row.adventurer_id" :data-my-row="row.adventurer_id === advId ? 'true' : 'false'">
                    <div class="row-between">
                      <strong>#{{ fmt(row.position) }} {{ row.name }}</strong>
                      <span class="pill">{{ rowFactionName(row) }}</span>
                    </div>
                    <p class="micro">{{ tp('Expeditions: {n}', { n: fmt(row.activity_count) }) }} · {{ t('Power') }} {{ fmt(row.power) }}</p>
                  </li>
                </ul>
              </section>
            </template>

            <section class="gw-card" data-section="guild-history">
              <h3>{{ t('Past seasons') }}</h3>
              <p v-if="!state.history.length" class="hint">{{ t('No finished seasons have been recorded yet.') }}</p>
              <ul v-else class="list">
                <li v-for="row in state.history" :key="row.season_key" class="row-item" :data-season-key="row.season_key">
                  <div class="row-between">
                    <strong>{{ row.season_key }}</strong>
                    <span class="pill">{{ t(statusLabels[row.status] ?? row.status) }}</span>
                  </div>
                  <p class="micro">{{ t('Champion') }}: {{ row.winner_faction_name || t('No champion decided') }}</p>
                  <p class="micro">{{ formatDate(row.starts_at) }} – {{ formatDate(row.ends_at) }}</p>
                </li>
              </ul>
            </section>
          </template>
        </div>

        <div v-if="confirmClaim" class="confirm-overlay" data-action="guild-confirm-dialog" @click.self="confirmClaim = false">
          <div class="confirm-box panel" role="alertdialog" aria-modal="true" :aria-label="t('Confirm weekly task reward')">
            <h3>{{ t('Confirm weekly task reward') }}</h3>
            <p>{{ t('Claiming the champion hall weekly task reward is final: the server credits it once per week and it cannot be undone.') }}</p>
            <ul class="confirm-list">
              <li><span>{{ t('Champion hall') }}</span><strong>{{ winnerLabel }}</strong></li>
              <template v-if="confirmTask">
                <li><span>{{ t('Weekly task') }}</span><strong>{{ confirmTask.name }}</strong></li>
                <li><span>{{ t('Rewards') }}</span><strong>{{ rewardsText(confirmTask) }}</strong></li>
                <li><span>{{ t('Requirement') }}</span><strong>{{ confirmTask.requirement }}</strong></li>
              </template>
            </ul>
            <div class="confirm-actions">
              <button type="button" class="gw-btn" data-action="guild-cancel-claim" @click="confirmClaim = false">{{ t('Cancel') }}</button>
              <button type="button" class="gw-btn primary" data-action="guild-confirm-claim" :disabled="claiming" @click="runClaim">{{ claiming ? t('Claiming…') : t('Confirm claim') }}</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.gw-overlay { position: fixed; inset: 0; z-index: 1668; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.gw-dialog { position: relative; width: min(680px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.gw-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.gw-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); letter-spacing: .04em; }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; overflow-wrap: anywhere; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; flex: none; }
.icon-btn:focus-visible, .gw-btn:focus-visible { outline: 2px solid var(--ink-gold); outline-offset: 2px; }
.gw-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.gw-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; line-height: 1.7; }
.gw-state p { margin: 0 0 10px; }
.gw-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.gw-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 8px; overflow-wrap: anywhere; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; line-height: 1.55; }
.gw-note { margin: 6px 0; padding: 7px 10px; border-left: 2px solid rgba(143, 160, 168, .45); background: rgba(143, 160, 168, .07); color: var(--ink-muted); font-size: 11.5px; line-height: 1.6; }
.gw-note.warn { border-left-color: #e79b88; color: #e79b88; background: rgba(192, 86, 63, .07); }
.gw-note.jade { border-left-color: var(--ink-jade); color: var(--ink-jade); background: rgba(95, 174, 154, .06); }
.gw-banner { margin: 10px 0; padding: 11px 12px; border-left: 2px solid var(--ink-muted); background: rgba(143, 160, 168, .08); color: var(--ink-paper); font-size: 12px; line-height: 1.6; }
.gw-banner strong { display: block; margin-bottom: 3px; font-weight: 500; color: var(--ink-gold); }
.gw-banner .micro { margin: 0; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.gw-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; line-height: 1.35; }
.gw-btn:disabled { opacity: .45; cursor: default; }
.gw-btn.primary { background: var(--ink-gold); color: #21190e; border-color: var(--ink-gold); font-weight: 600; }
.gw-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.gw-card h3 { margin: 0 0 7px; font-size: 13.5px; font-weight: 500; color: var(--ink-gold); }
.gw-card h4 { margin: 10px 0 4px; font-size: 12px; font-weight: 500; color: var(--ink-gold); }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; line-height: 1.45; max-width: 100%; overflow-wrap: anywhere; }
.pill.winner { background: rgba(216, 171, 90, .18); }
.pill.mine, .pill.on { border-color: rgba(95, 174, 154, .6); color: var(--ink-jade); background: rgba(95, 174, 154, .1); }
.tag-row { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.6; }
.hint { font-size: 11.5px; }
.rule-note { margin: 8px 0 0; padding-top: 7px; border-top: 1px solid rgba(216, 171, 90, .12); }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.faction-highlight { font-size: 14px; color: var(--ink-gold); margin: 6px 0; }
.warn-note { margin: 5px 0; font-size: 11px; color: #e79b88; line-height: 1.6; overflow-wrap: anywhere; }
.stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin-bottom: 7px; }
.stats-grid > div { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 2px; font-size: 11.5px; min-width: 0; }
.stats-grid span { font-size: 10.5px; color: var(--ink-muted); }
.stats-grid strong { font-weight: 500; color: var(--ink-paper); overflow-wrap: anywhere; }
.stats-grid em { font-style: normal; font-size: 10.5px; color: var(--ink-muted); overflow-wrap: anywhere; }
.faction-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 8px; }
.faction-card { min-width: 0; padding: 10px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 9px; background: rgba(10, 15, 19, .35); display: grid; gap: 5px; }
.faction-card[data-my-faction="true"] { border-color: rgba(216, 171, 90, .5); }
.faction-name { font-size: 14px; font-weight: 500; color: var(--ink-paper); overflow-wrap: anywhere; }
.metric-list { margin: 4px 0 0; padding: 0; display: grid; gap: 4px; }
.metric-list > div { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 11.5px; }
.metric-list dt { color: var(--ink-muted); font-size: 10.5px; }
.metric-list dd { margin: 0; color: var(--ink-paper); text-align: right; overflow-wrap: anywhere; }
.metric-list .strong-row { padding-top: 5px; border-top: 1px solid rgba(216, 171, 90, .16); }
.metric-list .strong-row dd { color: var(--ink-gold); font-size: 13px; font-weight: 600; }
.comp-line { margin: 4px 0 0; }
.balance-picks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin: 8px 0; }
.balance-picks p { margin: 0; padding: 7px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; display: grid; gap: 2px; font-size: 11.5px; min-width: 0; }
.balance-picks span { font-size: 10.5px; color: var(--ink-muted); }
.balance-picks strong { font-weight: 500; color: var(--ink-paper); overflow-wrap: anywhere; }
.snake-list { list-style: none; margin: 4px 0 0; padding: 0; display: grid; gap: 4px; }
.snake-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; padding: 6px 8px; border: 1px solid rgba(143, 160, 168, .14); border-radius: 7px; background: rgba(10, 15, 19, .3); font-size: 11.5px; }
.snake-pos { flex: none; min-width: 18px; color: var(--ink-muted); font-size: 10.5px; }
.snake-name { flex: 1 1 80px; min-width: 0; color: var(--ink-paper); overflow-wrap: anywhere; }
.award-winner { margin: 0 0 7px; overflow-wrap: anywhere; }
.award-winner strong { color: var(--ink-paper); font-weight: 500; }
.award-task { margin: 7px 0; padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 5px; }
.award-task strong { font-weight: 500; color: var(--ink-paper); }
.material-list { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 5px; }
.material-list li { display: inline-flex; align-items: baseline; gap: 4px; max-width: 100%; padding: 3px 8px; border: 1px solid rgba(216, 171, 90, .24); border-radius: 999px; font-size: 10.5px; color: var(--ink-paper); overflow-wrap: anywhere; }
.material-list li strong { color: var(--ink-gold); font-weight: 500; }
.blocker-list { list-style: none; margin: 7px 0; padding: 0; display: grid; gap: 3px; }
.blocker-list .warn-note { margin: 0; }
.gw-card [data-action="guild-claim"], .gw-card [data-action="guild-join"] { width: 100%; margin-top: 8px; }
.list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 6px; }
.row-item { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 4px; font-size: 12px; }
.row-item strong { font-weight: 500; color: var(--ink-paper); overflow-wrap: anywhere; }
.row-item.mine { border-color: rgba(216, 171, 90, .55); background: rgba(216, 171, 90, .06); }
.confirm-overlay { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .75); }
.confirm-box { width: min(430px, 100%); max-height: calc(100vh - 48px); overflow-y: auto; padding: 16px; overflow-wrap: anywhere; }
.confirm-box h3 { margin: 0 0 8px; font-size: 15px; font-weight: 500; color: var(--ink-gold); }
.confirm-box p { margin: 0 0 10px; font-size: 12px; line-height: 1.6; color: var(--ink-paper); }
.confirm-list { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 6px; }
.confirm-list li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 10px; padding: 6px 8px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 7px; font-size: 11.5px; }
.confirm-list span { color: var(--ink-muted); font-size: 10.5px; }
.confirm-list strong { font-weight: 500; color: var(--ink-paper); text-align: right; overflow-wrap: anywhere; }
.confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
@media (max-width: 620px) {
  .faction-grid { grid-template-columns: 1fr; }
  .balance-picks { grid-template-columns: 1fr; }
}
@media (max-width: 720px) {
  .gw-overlay { padding: 8px; align-items: stretch; }
  .gw-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .gw-head { padding: 12px 13px 8px; }
  .gw-head h2 { font-size: 17px; }
  .gw-body { padding: 2px 12px 14px; }
  .confirm-actions { grid-template-columns: 1fr; }
}
@media (max-width: 480px) {
  .stats-grid { grid-template-columns: 1fr; }
}
</style>

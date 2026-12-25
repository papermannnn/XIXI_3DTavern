<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t, tp } from '../data/i18n'
import {
  challengeArenaOpponent, fetchArenaDuel, fetchArenaLeaderboard, fetchArenaOpponents,
  fetchArenaReplays, fetchArenaState, freezeArenaSnapshot, myArenaStanding,
  type ArenaDuel, type ArenaOpponent, type ArenaState, type ArenaStandings,
} from '../api/arena'
import { fetchPlayerState, fetchPlayerWallet, type PlayerState } from '../api/player-state'
import { ensureMainAdventurer, isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
const actionError = ref('')
const serverNotice = ref('')
const state = ref<ArenaState | null>(null)
const opponents = ref<ArenaOpponent[]>([])
const standings = ref<ArenaStandings | null>(null)
const replays = ref<ArenaDuel[]>([])
const duel = ref<ArenaDuel | null>(null)
const player = ref<PlayerState | null>(null)
const wallet = ref<{ gold?: number; spirit_stone?: number } | null>(null)
const advId = ref<number | null>(null)
const confirmFreeze = ref(false)
const confirmOpponent = ref<ArenaOpponent | null>(null)
const trajectoryExpanded = ref(false)
const segmentOverride = ref<string | null>(null)

let disposed = false
let pollInFlight = false
let pollTimer: number | undefined
let reportTimer: number | undefined

const resultLabels: Record<string, string> = {
  win: 'Arena win', loss: 'Arena loss', draw: 'Arena draw',
}
const reportLabels: Record<string, string> = {
  pending: 'Report pending', generating: 'Report generating', ready: 'Report ready', failed: 'Report failed',
}
const actorLabels: Record<string, string> = {
  challenger: 'Challenger', defender: 'Defender',
}

const myRow = computed(() => advId.value !== null ? myArenaStanding(state.value, advId.value) : null)
const myScore = computed(() => myRow.value?.score ?? null)
const myPosition = computed(() => state.value?.standings.my_position ?? null)
const canFreeze = computed(() => Boolean(state.value?.enabled && state.value.snapshot?.can_freeze && !busy.value && isLive.value))
const shownTrajectory = computed(() => {
  const steps = duel.value?.trajectory ?? []
  return trajectoryExpanded.value ? steps : steps.slice(0, 3)
})

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
function resultLabel(value?: string) {
  return value ? t(resultLabels[value] ?? value) : ''
}
function reportLabel(value?: string) {
  return value ? t(reportLabels[value] ?? value) : ''
}

async function refreshWallet() {
  if (advId.value === null) return
  const id = advId.value
  const pRes = await fetchPlayerState(id)
  if (disposed) return
  player.value = pRes
  const nextWallet = await fetchPlayerWallet(pRes).catch(() => null)
  if (!disposed && nextWallet) wallet.value = nextWallet
}

async function load(quiet = false) {
  if (disposed || !isLive.value) return
  if (pollInFlight && quiet) return
  pollInFlight = true
  try {
    if (advId.value === null) advId.value = await ensureMainAdventurer()
    if (disposed || advId.value === null) return
    const next = await fetchArenaState(advId.value)
    if (disposed) return
    state.value = next
    opponents.value = next.opponents
    const override = segmentOverride.value
    if (override && next.standings.segments.some(seg => seg.key === override)) {
      standings.value = await fetchArenaLeaderboard({ adventurerId: advId.value, segment: override, limit: 50 }).catch(() => next.standings)
    } else {
      segmentOverride.value = null
      standings.value = next.standings
    }
    replays.value = next.replays
    if (!quiet) errorText.value = ''
    await refreshWallet()
  } catch (error) {
    if (!disposed && (!quiet || !state.value)) errorText.value = msgOf(error)
  } finally {
    pollInFlight = false
    if (!disposed) loading.value = false
  }
}

async function reloadOpponents() {
  if (advId.value === null || busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    opponents.value = await fetchArenaOpponents(advId.value, 20)
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    busy.value = false
  }
}

async function switchSegment(key: string) {
  if (advId.value === null || busy.value || standings.value?.current_segment === key) return
  busy.value = true
  actionError.value = ''
  try {
    standings.value = await fetchArenaLeaderboard({ adventurerId: advId.value, segment: key, limit: 50 })
    segmentOverride.value = key
    segmentOverride.value = key
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    busy.value = false
  }
}

async function reloadReplays() {
  if (busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    replays.value = await fetchArenaReplays(10)
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    busy.value = false
  }
}

async function runFreeze() {
  if (advId.value === null || busy.value || !state.value?.enabled) return
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  try {
    const receipt = await freezeArenaSnapshot(advId.value)
    serverNotice.value = receipt.serverMessage
    state.value = receipt.state
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    confirmFreeze.value = false
    // Always re-pull authoritative state and wallet after a write; never patch scores locally.
    await load().catch(() => {})
    busy.value = false
  }
}

async function runChallenge() {
  const target = confirmOpponent.value
  if (advId.value === null || !target || busy.value || !state.value?.enabled) return
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  try {
    const receipt = await challengeArenaOpponent(advId.value, target.adventurer_id)
    duel.value = receipt.duel
    trajectoryExpanded.value = false
    serverNotice.value = receipt.serverMessage
    startReportPoll()
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    confirmOpponent.value = null
    await load().catch(() => {})
    busy.value = false
  }
}

async function openDuel(duelId: number) {
  actionError.value = ''
  try {
    duel.value = await fetchArenaDuel(duelId)
    trajectoryExpanded.value = false
    startReportPoll()
  } catch (error) {
    actionError.value = msgOf(error)
  }
}

function startReportPoll() {
  if (reportTimer !== undefined) window.clearInterval(reportTimer)
  reportTimer = undefined
  const status = duel.value?.report.status
  if (status !== 'pending' && status !== 'generating') return
  reportTimer = window.setInterval(async () => {
    const id = duel.value?.duel_id
    if (disposed || id === undefined || document.visibilityState === 'hidden') return
    try {
      const next = await fetchArenaDuel(id)
      if (!disposed && duel.value?.duel_id === id) duel.value = next
      if (next.report.status !== 'pending' && next.report.status !== 'generating') {
        if (reportTimer !== undefined) window.clearInterval(reportTimer)
        reportTimer = undefined
      }
    } catch {
      // Keep the last verified report; explicit refresh button remains available.
    }
  }, 15_000)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (confirmFreeze.value || confirmOpponent.value) {
      confirmFreeze.value = false
      confirmOpponent.value = null
    } else emit('close')
  }
}
function onVisibility() {
  if (document.visibilityState === 'visible' && isLive.value) void load(true)
}

onMounted(() => {
  if (document.pointerLockElement) document.exitPointerLock()
  void load()
  pollTimer = window.setInterval(() => {
    if (document.visibilityState !== 'hidden' && isLive.value) void load(true)
  }, 15_000)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  disposed = true
  if (pollTimer !== undefined) window.clearInterval(pollTimer)
  if (reportTimer !== undefined) window.clearInterval(reportTimer)
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="arena-overlay" @click.self="emit('close')">
      <section class="arena-dialog panel" data-arena-panel :data-enabled="state ? String(state.enabled) : 'loading'" :data-week-key="state?.week_key || ''" role="dialog" aria-modal="true" :aria-label="t('Shadow Arena')">
        <header class="arena-head">
          <div>
            <p class="eyebrow">{{ t('Weekly shadow duels') }}<template v-if="state?.week_key"> · {{ state.week_key }}</template></p>
            <h2>{{ t('Shadow Arena') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-arena" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>

        <div class="arena-body">
          <div v-if="loading" class="arena-state" data-arena-state="loading">{{ t('Reading the shadow arena…') }}</div>
          <div v-else-if="!isLive" class="arena-state" data-arena-state="offline">{{ t('Sign in with a live connection to enter the arena.') }}</div>
          <div v-else-if="errorText && !state" class="arena-error" data-arena-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="arena-btn" data-action="arena-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="state">
            <div class="toolbar">
              <button type="button" class="arena-btn" data-action="arena-refresh" :disabled="busy" @click="load()">{{ t('Refresh state') }}</button>
              <span class="micro">{{ t('Auto-refresh every 15s from server') }}</span>
            </div>
            <div v-if="errorText" class="arena-error compact" role="status">{{ errorText }}</div>
            <div v-if="actionError" class="arena-error compact" data-arena-error role="alert">{{ actionError }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>

            <section class="arena-card" data-section="arena-meta">
              <div class="stats-grid">
                <div><span>{{ t('My shadow') }}</span><strong v-if="state.snapshot?.frozen">{{ t('Frozen') }} · {{ state.snapshot.power }} {{ t('Power') }}</strong><strong v-else>{{ t('Not frozen') }}</strong><em>{{ state.snapshot?.blocked_reason || state.snapshot?.frozen_at || '—' }}</em></div>
                <div><span>{{ t('Live adventurer') }}</span><strong>{{ state.adventurer.name }}</strong><em>{{ state.adventurer.realm_label }} · {{ t('Lv.') }} {{ state.adventurer.level }} · {{ state.adventurer.power }} {{ t('Power') }}</em></div>
                <div><span>{{ t('Weekly score & rank') }}</span><strong data-field="arena-my-score">{{ myScore === null ? t('Not on this week’s ranked list') : myScore }}</strong><em>{{ t('Rank') }} {{ myPosition === null ? '—' : myPosition }}</em></div>
                <div><span>{{ t('Wallet & tokens') }}</span><strong>{{ t('Copper') }} {{ wallet?.gold ?? player?.gold ?? '—' }} · {{ t('Spirit stones') }} {{ wallet?.spirit_stone ?? '—' }}</strong><em>{{ state.rules.tokens_held }} {{ state.rules.token_item }} · {{ state.rules.challenges_remaining }}/{{ state.rules.weekly_challenges }} {{ t('Challenges left') }}</em></div>
              </div>
              <p class="micro">{{ t('Server rules') }}: {{ t('Max rounds') }} {{ state.rules.max_rounds }} · {{ t('Freeze used') }} {{ state.rules.freeze_used }}/{{ state.rules.weekly_freeze }} · {{ t('Defense daily limit') }} {{ state.rules.defense_daily_limit }}</p>
              <button v-if="state.enabled" type="button" class="arena-btn primary" data-action="arena-freeze" :disabled="!canFreeze" @click="confirmFreeze = true">
                {{ state.snapshot?.frozen ? t('Shadow already frozen') : t('Freeze this week’s shadow') }}
              </button>
              <p v-if="state.snapshot?.blocked_reason" class="hint">{{ state.snapshot.blocked_reason }}</p>
              <div v-if="!state.enabled" class="disabled-banner" data-arena-state="disabled">{{ t('Not open yet') }} · {{ state.week_key }}</div>
            </section>

            <section class="arena-card" data-section="arena-opponents">
              <div class="row-between">
                <h3>{{ t('Opponent shadows') }}</h3>
                <button v-if="state.enabled" type="button" class="arena-btn" data-action="arena-refresh-opponents" :disabled="busy || advId === null" @click="reloadOpponents">{{ t('Shuffle opponents') }}</button>
              </div>
              <p v-if="!opponents.length" class="hint">{{ t('No opponent shadows are available this week.') }}</p>
              <ul v-else class="list">
                <li v-for="opp in opponents" :key="opp.adventurer_id" class="row-item" :data-opponent-id="opp.adventurer_id">
                  <div class="row-between">
                    <strong>{{ opp.name }}</strong>
                    <span class="pill">{{ opp.realm_label }} · {{ t('Lv.') }} {{ opp.level }} · {{ opp.power }} {{ t('Power') }}</span>
                  </div>
                  <p class="micro">{{ t('Defenses today') }}: {{ opp.defense_count_today }}/{{ state.rules.defense_daily_limit }}<template v-if="opp.blocked_reason"> · {{ opp.blocked_reason }}</template></p>
                  <button v-if="state.enabled" type="button" class="arena-btn" data-action="arena-select-opponent" :data-opponent-id="opp.adventurer_id" :disabled="!opp.can_challenge || busy" @click="confirmOpponent = opp">{{ t('Challenge') }}</button>
                </li>
              </ul>
            </section>

            <section v-if="duel" class="arena-card duel-card" data-action="arena-duel-detail" :data-duel-id="duel.duel_id" :data-result="duel.result" :data-report-status="duel.report.status">
              <div class="row-between">
                <h3>{{ t('Duel report') }} #{{ duel.duel_id }}</h3>
                <span class="pill">{{ resultLabel(duel.result) }} · {{ duel.rounds }} {{ t('Rounds') }}</span>
              </div>
              <p class="micro">{{ reportLabel(duel.report.status) }}<template v-if="duel.created_at"> · {{ duel.created_at }}</template><template v-if="duel.seed"> · seed {{ duel.seed }}</template></p>
              <div class="fighters">
                <div><span>{{ t('Challenger') }}</span><strong>{{ duel.challenger.name }}</strong><em>{{ duel.challenger.realm_label }} · {{ duel.challenger.power }} {{ t('Power') }}</em><em v-if="duel.challenger.hp_left != null">{{ duel.challenger.hp_left }}/{{ duel.challenger.max_hp }} {{ t('HP') }}</em></div>
                <div><span>{{ t('Defender') }}</span><strong>{{ duel.defender.name }}</strong><em>{{ duel.defender.realm_label }} · {{ duel.defender.power }} {{ t('Power') }}</em><em v-if="duel.defender.hp_left != null">{{ duel.defender.hp_left }}/{{ duel.defender.max_hp }} {{ t('HP') }}</em></div>
              </div>
              <p v-if="duel.report.text" class="server-copy" data-server-content="report.text">{{ duel.report.text }}</p>
              <p v-if="duel.report.error" class="warn-note">{{ duel.report.error }}</p>
              <button type="button" class="arena-btn" data-action="arena-refresh-duel" :disabled="busy" @click="openDuel(duel.duel_id)">{{ t('Refresh report') }}</button>

              <div v-if="duel.trajectory.length" class="trajectory" data-action="arena-trajectory" :data-steps="duel.trajectory.length">
                <div class="row-between">
                  <h4>{{ t('Server duel trajectory') }}</h4>
                  <button type="button" class="inline-btn" data-action="arena-trajectory-toggle" @click="trajectoryExpanded = !trajectoryExpanded">
                    {{ trajectoryExpanded ? t('Collapse steps') : tp('Show {n} more steps', { n: Math.max(0, duel.trajectory.length - 3) }) }}
                  </button>
                </div>
                <ol class="step-list">
                  <li v-for="(step, idx) in shownTrajectory" :key="idx" class="step-row" :data-round="step.round" :data-actor="step.actor">
                    {{ t(actorLabels[step.actor] ?? step.actor) }} · {{ t('Round') }} {{ step.round }} · {{ step.damage }} {{ t('Damage') }}
                    <template v-if="step.dodged"> · {{ t('Dodged') }}</template>
                    <template v-if="step.critical"> · {{ t('Critical') }}</template>
                    <span class="micro"> ({{ step.challenger_hp }} / {{ step.defender_hp }} {{ t('HP') }})</span>
                  </li>
                </ol>
              </div>
            </section>

            <section class="arena-card" data-section="arena-leaderboard">
              <div class="row-between">
                <h3>{{ t('Weekly leaderboard') }}</h3>
                <span class="micro">{{ standings?.current_segment }}</span>
              </div>
              <div v-if="standings?.segments.length" class="segment-bar">
                <button v-for="seg in standings.segments" :key="seg.key" type="button" class="seg-btn" :class="{ on: standings.current_segment === seg.key }"
                  :data-action="standings.current_segment === seg.key ? undefined : 'arena-segment'" :data-segment-key="seg.key" :disabled="busy" @click="switchSegment(seg.key)">{{ seg.label }}</button>
              </div>
              <p v-if="!standings?.rows.length" class="hint">{{ t('No ranked shadows in this segment yet.') }}</p>
              <ul v-else class="list">
                <li v-for="row in standings.rows" :key="row.adventurer_id" class="row-item" data-action="arena-leaderboard-row" :data-position="row.position" :data-adventurer-id="row.adventurer_id">
                  <div class="row-between"><strong>#{{ row.position }} {{ row.name }}</strong><span class="pill">{{ row.score }} {{ t('Arena score') }}</span></div>
                  <p class="micro">{{ row.realm_label }} · {{ row.power }} {{ t('Power') }} · {{ row.wins }} {{ t('Wins') }} / {{ row.losses }} {{ t('Losses') }} / {{ row.draws }} {{ t('Draws') }} · {{ row.defense_wins }} {{ t('Defense wins') }}<template v-if="row.title_label"> · {{ row.title_label }}</template></p>
                </li>
              </ul>
            </section>

            <section class="arena-card" data-section="arena-replays">
              <div class="row-between">
                <h3>{{ t('Weekly replays') }}</h3>
                <button type="button" class="arena-btn" data-action="arena-refresh-replays" :disabled="busy" @click="reloadReplays">{{ t('Refresh replays') }}</button>
              </div>
              <p v-if="!replays.length" class="hint">{{ t('No replays this week yet.') }}</p>
              <ul v-else class="list">
                <li v-for="replay in replays" :key="replay.duel_id" class="row-item" data-action="arena-replay-item" :data-duel-id="replay.duel_id">
                  <div class="row-between"><strong>{{ replay.challenger.name }} vs {{ replay.defender.name }}</strong><span class="pill">{{ resultLabel(replay.result) }}</span></div>
                  <p class="micro">{{ replay.rounds }} {{ t('Rounds') }}<template v-if="replay.created_at"> · {{ replay.created_at }}</template> · {{ reportLabel(replay.report.status) }}</p>
                  <button type="button" class="arena-btn" data-action="arena-open-duel" :data-duel-id="replay.duel_id" @click="openDuel(replay.duel_id)">{{ t('Open duel report') }}</button>
                </li>
              </ul>
            </section>

            <section v-if="state.recent_duels.length" class="arena-card" data-section="arena-recent-duels">
              <h3>{{ t('Recent duels') }}</h3>
              <ul class="list">
                <li v-for="recent in state.recent_duels" :key="recent.duel_id" class="row-item" data-action="arena-recent-duel" :data-duel-id="recent.duel_id">
                  <div class="row-between"><strong>#{{ recent.duel_id }} · {{ recent.defender_name }}</strong><span class="pill">{{ resultLabel(recent.result) }}</span></div>
                  <p class="micro">{{ recent.rounds }} {{ t('Rounds') }} · {{ reportLabel(recent.report_status) }} · {{ t('Arena score delta') }} {{ recent.score_delta }}<template v-if="recent.created_at"> · {{ recent.created_at }}</template></p>
                  <button type="button" class="arena-btn" data-action="arena-open-duel" :data-duel-id="recent.duel_id" @click="openDuel(recent.duel_id)">{{ t('Open duel report') }}</button>
                </li>
              </ul>
            </section>
          </template>
        </div>

        <div v-if="confirmFreeze || confirmOpponent" class="confirm-overlay" data-action="arena-confirm-dialog">
          <div class="confirm-box panel">
            <h3>{{ confirmFreeze ? t('Confirm shadow freeze') : t('Confirm challenge') }}</h3>
            <p v-if="confirmFreeze">{{ t('Freezing locks this week’s level, realm and power into your shadow. This uses the server weekly freeze once.') }}</p>
            <p v-else-if="confirmOpponent">{{ tp('Challenge {name} ({realm} · Lv.{level} · Power {power})? Submitting consumes one carried token; scores and tokens are settled by the server.', { name: confirmOpponent.name, realm: confirmOpponent.realm_label, level: confirmOpponent.level, power: confirmOpponent.power }) }}</p>
            <div class="confirm-actions">
              <button type="button" class="arena-btn" data-action="arena-cancel-confirm" @click="confirmFreeze = false; confirmOpponent = null">{{ t('Cancel') }}</button>
              <button v-if="confirmFreeze" type="button" class="arena-btn primary" data-action="arena-confirm-freeze" :disabled="busy" @click="runFreeze">{{ t('Confirm freeze') }}</button>
              <button v-else type="button" class="arena-btn primary" data-action="arena-confirm-challenge" :disabled="busy" @click="runChallenge">{{ t('Confirm challenge') }}</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.arena-overlay { position: fixed; inset: 0; z-index: 1680; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.arena-dialog { position: relative; width: min(660px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.arena-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.arena-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); letter-spacing: .04em; }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.arena-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.arena-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.arena-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.arena-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 10px; overflow-wrap: anywhere; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.arena-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 11.5px; }
.arena-btn:disabled { opacity: .45; cursor: default; }
.arena-btn.primary { background: var(--ink-gold); color: #21190e; border-color: var(--ink-gold); font-weight: 600; }
.arena-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.arena-card h3 { margin: 0 0 7px; font-size: 13.5px; font-weight: 500; color: var(--ink-gold); }
.arena-card h4 { margin: 0; font-size: 12px; font-weight: 500; color: var(--ink-gold); }
.stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
.stats-grid > div { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 2px; font-size: 11.5px; }
.stats-grid span { font-size: 10.5px; color: var(--ink-muted); }
.stats-grid strong { font-weight: 500; color: var(--ink-paper); overflow-wrap: anywhere; }
.stats-grid em { font-style: normal; font-size: 10.5px; color: var(--ink-muted); overflow-wrap: anywhere; }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.hint { font-size: 11.5px; }
.micro.standalone { display: block; margin-top: 6px; }
.disabled-banner { margin-top: 9px; padding: 9px 11px; border-left: 2px solid var(--ink-muted); background: rgba(143, 160, 168, .08); color: var(--ink-muted); font-size: 12px; }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 7px; }
.row-item { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 5px; font-size: 12px; }
.row-item strong { font-weight: 500; color: var(--ink-paper); }
.segment-bar { display: flex; flex-wrap: wrap; gap: 5px; margin: 4px 0 8px; }
.seg-btn { min-height: 30px; padding: 3px 9px; border: 1px solid rgba(143, 160, 168, .22); border-radius: 999px; background: transparent; color: var(--ink-muted); font-size: 10.5px; }
.seg-btn.on { border-color: var(--ink-gold); color: var(--ink-gold); background: rgba(216, 171, 90, .12); }
.fighters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin: 8px 0; }
.fighters > div { padding: 7px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; display: grid; gap: 2px; font-size: 11.5px; }
.fighters span { font-size: 10px; color: var(--ink-muted); }
.fighters strong { font-weight: 500; }
.fighters em { font-style: normal; font-size: 10.5px; color: var(--ink-muted); }
.server-copy { margin: 6px 0; font-size: 12px; color: var(--ink-jade); line-height: 1.65; overflow-wrap: anywhere; }
.warn-note { margin: 6px 0; font-size: 11px; color: #e79b88; overflow-wrap: anywhere; }
.trajectory { margin-top: 10px; padding-top: 8px; border-top: 1px solid rgba(216, 171, 90, .14); }
.inline-btn { padding: 0; border: 0; background: transparent; color: var(--ink-gold); font-size: 11px; text-decoration: underline; }
.step-list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 3px; font-size: 11px; color: rgba(232, 226, 212, .84); }
.step-row { padding: 4px 7px; border-left: 2px solid rgba(143, 160, 168, .25); }
.step-row[data-actor="challenger"] { border-left-color: var(--ink-gold); }
.step-row[data-actor="defender"] { border-left-color: var(--ink-jade); }
.confirm-overlay { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .75); }
.confirm-box { width: min(420px, 100%); padding: 16px; overflow-wrap: anywhere; }
.confirm-box h3 { margin: 0 0 8px; font-size: 15px; font-weight: 500; color: var(--ink-gold); }
.confirm-box p { margin: 0 0 12px; font-size: 12px; line-height: 1.6; color: var(--ink-paper); }
.confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
@media (max-width: 720px) {
  .arena-overlay { padding: 8px; align-items: stretch; }
  .arena-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .arena-head { padding: 12px 13px 8px; }
  .arena-head h2 { font-size: 17px; }
  .arena-body { padding: 2px 12px 14px; }
  .stats-grid, .fighters { grid-template-columns: 1fr; }
  .confirm-actions { grid-template-columns: 1fr; }
}
</style>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../data/i18n'
import {
  chooseLegacy, fetchLegacyHistory, fetchLegacyState,
  type LegacyChoice, type LegacyHistoryPayload, type LegacyState,
} from '../api/legacy'
import { isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const state = ref<LegacyState | null>(null)
const history = ref<LegacyHistoryPayload | null>(null)
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
const serverNotice = ref('')
const confirmChoice = ref<LegacyChoice | null>(null)
let disposed = false
let pollInFlight = false
let pollTimer: number | undefined

const choices = computed(() => state.value?.legacy?.unlocked_choices ?? [])

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function load(quiet = false, force = false) {
  if (disposed || !isLive.value) return
  if (pollInFlight && quiet && !force) return
  pollInFlight = true
  busy.value = true
  try {
    const [nextState, nextHistory] = await Promise.all([fetchLegacyState(), fetchLegacyHistory(10)])
    if (disposed) return
    state.value = nextState
    history.value = nextHistory
    if (!quiet) errorText.value = ''
  } catch (error) {
    if (!disposed && (!quiet || !state.value)) errorText.value = msgOf(error)
  } finally {
    pollInFlight = false
    busy.value = false
    if (!disposed) loading.value = false
  }
}

async function runChoose() {
  const choice = confirmChoice.value
  if (!choice || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const receipt = await chooseLegacy(choice.key)
    state.value = receipt.state
    serverNotice.value = receipt.serverMessage
    confirmChoice.value = null
  } catch (error) {
    errorText.value = msgOf(error)
    confirmChoice.value = null
  } finally {
    await load(true, true).catch(() => {})
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (confirmChoice.value) confirmChoice.value = null
    else emit('close')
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
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="lg-overlay" @click.self="emit('close')">
      <section class="lg-dialog panel" data-legacy-panel :data-enabled="state ? String(state.enabled) : 'loading'" role="dialog" aria-modal="true" :aria-label="t('Dao Legacy')">
        <header class="lg-head">
          <div>
            <p class="eyebrow">{{ t('Reincarnation heritage') }}</p>
            <h2>{{ t('Dao Legacy') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-legacy" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>
        <div class="lg-body">
          <div v-if="loading" class="lg-state" data-legacy-state="loading">{{ t('Reading the legacy archive…') }}</div>
          <div v-else-if="!isLive" class="lg-state" data-legacy-state="offline">{{ t('Sign in with a live connection to view your legacy.') }}</div>
          <div v-else-if="errorText && !state" class="lg-error" data-legacy-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="lg-btn" data-action="legacy-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="state">
            <div class="toolbar">
              <button type="button" class="lg-btn" data-action="legacy-refresh" :disabled="busy" @click="load()">{{ t('Refresh state') }}</button>
              <span class="micro">{{ t('Auto-refresh every 15s from server') }}</span>
            </div>
            <div v-if="errorText" class="lg-error compact" role="alert">{{ errorText }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>

            <div v-if="!state.enabled" class="lg-banner" data-legacy-state="disabled">{{ t('Not open yet') }}</div>
            <template v-else>
              <section class="lg-card" data-section="legacy-status">
                <div class="stats-grid">
                  <div><span>{{ t('Legacy tier') }}</span><strong>{{ state.legacy?.tier_label || '—' }}</strong><em>{{ t('Tier') }} {{ state.legacy?.tier ?? '—' }} · {{ t('Lifetimes') }} {{ state.legacy?.lifetime_count ?? '—' }}</em></div>
                  <div><span>{{ t('Legacy points') }}</span><strong>{{ state.legacy?.available_points ?? '—' }} / {{ state.legacy?.legacy_points ?? '—' }}</strong><em>{{ t('Spent') }} {{ state.legacy?.spent_points ?? '—' }} · {{ t('Next tier in') }} {{ state.summary.points_to_next_tier }}</em></div>
                </div>
                <p class="micro">{{ state.summary.no_power_notice }}</p>
                <p class="micro">{{ state.summary.quality_source_notice }}</p>
              </section>

              <section v-if="state.applied" class="lg-card" data-section="legacy-applied">
                <h3>{{ t('Applied legacy') }}</h3>
                <p class="server-copy">{{ state.applied.name }} · {{ state.applied.display_text }}</p>
                <p class="micro">{{ state.applied.adventurer_name }} · {{ state.applied.applied_at || '—' }}</p>
              </section>
              <section v-if="state.pending_settlement" class="lg-card" data-section="legacy-pending">
                <h3>{{ t('Pending settlement') }}</h3>
                <p class="micro">{{ state.pending_settlement.name }} · {{ state.pending_settlement.realm_label }} · {{ t('Lv.') }} {{ state.pending_settlement.level }}</p>
                <p class="micro">{{ t('Estimated points') }} {{ state.pending_settlement.estimated_points }} · {{ state.pending_settlement.blocked_reason || '—' }}</p>
              </section>

              <section class="lg-card" data-section="legacy-choices">
                <h3>{{ t('Next life legacy choices') }}</h3>
                <p v-if="!choices.length" class="hint">{{ t('No legacy choices are available yet.') }}</p>
                <ul v-else class="list">
                  <li v-for="c in choices" :key="c.key" class="row-item" :data-choice-key="c.key">
                    <div class="row-between"><strong>{{ c.name }}</strong><span class="pill">{{ t('Cost') }} {{ c.cost }} · {{ t('Tier') }} {{ c.tier_required }}</span></div>
                    <p class="server-copy">{{ c.description }}</p>
                    <p v-if="c.blocked_reason" class="warn-note">{{ c.blocked_reason }}</p>
                    <button type="button" class="lg-btn" data-action="legacy-select-choice" :data-choice-key="c.key"
                      :disabled="!c.available || c.selected || busy" @click="confirmChoice = c">
                      {{ c.selected ? t('Selected') : t('Choose legacy') }}
                    </button>
                  </li>
                </ul>
              </section>

              <section class="lg-card" data-section="legacy-history">
                <h3>{{ t('Legacy history') }}</h3>
                <p v-if="!history?.history.length" class="hint">{{ t('No past lives settled yet.') }}</p>
                <ul v-else class="list">
                  <li v-for="(row, idx) in history.history" :key="idx" class="row-item" :data-adventurer-id="row.adventurer_id">
                    <div class="row-between"><strong>{{ row.name }} · {{ row.realm_label }}</strong><span class="pill">+{{ row.points_awarded }} {{ t('Legacy points') }}</span></div>
                    <p class="micro">{{ t('Quality') }} {{ row.quality_score }} · {{ row.settled_at || '—' }}</p>
                  </li>
                </ul>
              </section>
            </template>

            <div v-if="confirmChoice" class="confirm-overlay" data-action="legacy-confirm-dialog">
              <div class="confirm-box panel">
                <h3>{{ t('Confirm legacy choice') }}</h3>
                <p>{{ confirmChoice.name }} · {{ t('Cost') }} {{ confirmChoice.cost }} {{ t('Legacy points') }}</p>
                <p class="micro">{{ t('Takes effect in your next life; server records the choice now.') }}</p>
                <div class="confirm-actions">
                  <button type="button" class="lg-btn" data-action="legacy-cancel-confirm" @click="confirmChoice = null">{{ t('Cancel') }}</button>
                  <button type="button" class="lg-btn primary" data-action="legacy-confirm-choose" :disabled="busy" @click="runChoose">{{ t('Confirm') }}</button>
                </div>
              </div>
            </div>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.lg-overlay { position: fixed; inset: 0; z-index: 1664; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.lg-dialog { position: relative; width: min(620px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.lg-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.lg-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.lg-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.lg-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.lg-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.lg-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 8px; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; }
.lg-banner { margin: 10px 0; padding: 10px 12px; border-left: 2px solid var(--ink-muted); background: rgba(143, 160, 168, .08); color: var(--ink-muted); font-size: 12px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.lg-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
.lg-btn:disabled { opacity: .45; }
.lg-btn.primary { background: var(--ink-gold); color: #21190e; font-weight: 600; }
.lg-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.lg-card h3 { margin: 0 0 7px; font-size: 13.5px; font-weight: 500; color: var(--ink-gold); }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.hint { font-size: 11.5px; }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.warn-note { margin: 5px 0; font-size: 11px; color: #e79b88; }
.stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin-bottom: 7px; }
.stats-grid > div { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; display: grid; gap: 2px; font-size: 11.5px; }
.stats-grid span { font-size: 10.5px; color: var(--ink-muted); }
.stats-grid strong { font-weight: 500; color: var(--ink-paper); }
.stats-grid em { font-style: normal; font-size: 10.5px; color: var(--ink-muted); }
.list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 6px; }
.row-item { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 5px; font-size: 12px; }
.confirm-overlay { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .75); }
.confirm-box { width: min(400px, 100%); padding: 16px; }
.confirm-box h3 { margin: 0 0 8px; font-size: 15px; color: var(--ink-gold); }
.confirm-box p { margin: 0 0 12px; font-size: 12px; }
.confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
@media (max-width: 720px) {
  .lg-overlay { padding: 8px; align-items: stretch; }
  .lg-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .lg-head { padding: 12px 13px 8px; }
  .lg-body { padding: 2px 12px 14px; }
  .stats-grid, .confirm-actions { grid-template-columns: 1fr; }
}
</style>

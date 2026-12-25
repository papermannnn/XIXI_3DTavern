<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../data/i18n'
import { fetchTianjiLeaderboard, fetchTianjiState, type TianjiLeaderboard, type TianjiState } from '../api/tianji'
import { ensureMainAdventurer, isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const state = ref<TianjiState | null>(null)
const leaderboard = ref<TianjiLeaderboard | null>(null)
const advId = ref<number | null>(null)
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
let disposed = false
let pollInFlight = false
let pollTimer: number | undefined

const effectiveLeaderboard = computed(() => leaderboard.value ?? state.value?.leaderboard ?? null)
const affixes = computed(() => {
  const map = state.value?.map
  return map ? [...map.rule_affixes, ...map.narrative_affixes] : []
})

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function load(quiet = false) {
  if (disposed || !isLive.value) return
  if (pollInFlight && quiet) return
  pollInFlight = true
  busy.value = true
  try {
    if (advId.value === null) advId.value = await ensureMainAdventurer()
    if (disposed) return
    const next = await fetchTianjiState(advId.value)
    if (disposed) return
    state.value = next
    leaderboard.value = next.leaderboard
    if (!quiet) errorText.value = ''
  } catch (error) {
    if (!disposed && (!quiet || !state.value)) errorText.value = msgOf(error)
  } finally {
    pollInFlight = false
    busy.value = false
    if (!disposed) loading.value = false
  }
}

async function switchSegment(key: string) {
  if (advId.value === null || busy.value || effectiveLeaderboard.value?.current_segment === key) return
  busy.value = true
  errorText.value = ''
  try {
    leaderboard.value = await fetchTianjiLeaderboard({ adventurerId: advId.value, segment: key, limit: 50 })
  } catch (error) {
    errorText.value = msgOf(error)
  } finally {
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close')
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
    <div class="tj-overlay" @click.self="emit('close')">
      <section class="tj-dialog panel" data-tianji-panel :data-enabled="state ? String(state.enabled) : 'loading'" role="dialog" aria-modal="true" :aria-label="t('Tianji Pavilion')">
        <header class="tj-head">
          <div>
            <p class="eyebrow">{{ t('Weekly secret realm') }}<template v-if="state?.week_key"> · {{ state.week_key }}</template></p>
            <h2>{{ state?.dungeon_name || t('Tianji Pavilion') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-tianji" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>

        <div class="tj-body">
          <div v-if="loading" class="tj-state" data-tianji-state="loading">{{ t('Reading the Tianji Pavilion…') }}</div>
          <div v-else-if="!isLive" class="tj-state" data-tianji-state="offline">{{ t('Sign in with a live connection to read Tianji.') }}</div>
          <div v-else-if="errorText && !state" class="tj-error" data-tianji-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="tj-btn" data-action="tianji-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="state">
            <div class="toolbar">
              <button type="button" class="tj-btn" data-action="tianji-refresh" :disabled="busy" @click="load()">{{ t('Refresh state') }}</button>
              <span class="micro">{{ t('Auto-refresh every 15s from server') }}</span>
            </div>
            <div v-if="errorText" class="tj-error compact" role="status">{{ errorText }}</div>

            <div v-if="!state.enabled" class="tj-banner" data-tianji-state="disabled">
              {{ t('Not open yet') }}<template v-if="state.adventurer.blocked_reason"> · {{ state.adventurer.blocked_reason }}</template>
            </div>

            <section class="tj-card" data-section="tianji-map">
              <div class="row-between"><h3>{{ state.map.name }}</h3><span class="pill">{{ state.map.realm_label }} · {{ state.map.level_label }}</span></div>
              <p class="micro">{{ t('Sync level') }} {{ state.map.sync_level }} · {{ t('Lv.') }} {{ state.map.min_level }}–{{ state.map.max_level }}</p>
              <p class="server-copy">{{ state.map.flavor }}</p>
              <ul v-if="affixes.length" class="list">
                <li v-for="(afx, idx) in affixes" :key="idx" class="row-item"><span class="pill">{{ afx.label }}</span><span>{{ afx.text }}</span></li>
              </ul>
            </section>

            <section class="tj-card" data-section="tianji-entry">
              <h3>{{ t('Entry requirements') }}</h3>
              <div class="stats-grid">
                <div><span>{{ t('Ticket & stamina') }}</span><strong>{{ state.adventurer.holds_ticket ? t('Holds ticket') : t('No ticket') }} · {{ state.entry.ticket_item }}</strong><em>{{ t('Stamina') }} {{ state.adventurer.stamina }} / {{ state.entry.stamina_cost }} · {{ state.entry.ticket_required }}</em></div>
                <div><span>{{ t('Rewarded runs') }}</span><strong>{{ state.adventurer.rewarded_remaining }} / {{ state.entry.reward_runs_limit }}</strong><em>{{ t('Weekly token cap') }} {{ state.entry.weekly_token_cap }}</em></div>
                <div><span>{{ t('Party size') }}</span><strong>{{ state.entry.min_size }}–{{ state.entry.max_party_size }} {{ t('Members') }}</strong><em>{{ t('Target size') }} {{ state.entry.target_size }}</em></div>
                <div><span>{{ t('Can enter') }}</span><strong>{{ state.adventurer.can_enter ? t('Eligible') : t('Not eligible') }}</strong><em>{{ state.adventurer.blocked_reason || '—' }}</em></div>
              </div>
              <p class="hint">{{ t('Entering a Tianji party is handled by the special-dungeon gathering board; this panel is read-only.') }}</p>
            </section>

            <section class="tj-card" data-section="tianji-leaderboard">
              <div class="row-between"><h3>{{ t('Weekly leaderboard') }}</h3><span class="micro">{{ t('Rank') }} {{ effectiveLeaderboard?.my_position ?? '—' }}</span></div>
              <div v-if="effectiveLeaderboard?.segments.length" class="segment-bar">
                <button v-for="seg in effectiveLeaderboard.segments" :key="seg.key" type="button" class="seg-btn"
                  :class="{ on: effectiveLeaderboard.current_segment === seg.key }"
                  :data-action="effectiveLeaderboard.current_segment === seg.key ? undefined : 'tianji-segment'"
                  :data-segment-key="seg.key" :disabled="busy" @click="switchSegment(seg.key)">{{ seg.label }}</button>
              </div>
              <p v-if="!effectiveLeaderboard?.rows.length" class="hint">{{ t('No ranked scores in this segment yet.') }}</p>
              <ul v-else class="list">
                <li v-for="row in effectiveLeaderboard.rows" :key="row.adventurer_id" class="row-item" data-action="tianji-leaderboard-row" :data-position="row.position">
                  <div class="row-between"><strong>#{{ row.position }} {{ row.adventurer_name }}</strong><span class="pill">{{ row.score }} {{ t('Arena score') }}</span></div>
                  <p class="micro">{{ row.realm_label }} · {{ row.segment }}</p>
                </li>
              </ul>
            </section>

            <section v-if="state.weekly_rank_rewards.length" class="tj-card" data-section="tianji-weekly-rewards">
              <h3>{{ t('Weekly rank rewards') }}</h3>
              <p v-for="(reward, idx) in state.weekly_rank_rewards" :key="idx" class="server-copy"><strong>{{ reward.label }}</strong> · {{ reward.text }}</p>
            </section>

            <section v-if="state.last_week_rank_reward" class="tj-card" data-section="tianji-last-reward">
              <h3>{{ t('Last week rank reward') }}</h3>
              <p class="micro">{{ state.last_week_rank_reward.week_key }} · {{ state.last_week_rank_reward.segment_label }} · #{{ state.last_week_rank_reward.rank }} · {{ state.last_week_rank_reward.score }} {{ t('Arena score') }}</p>
              <p class="server-copy">{{ t('Spirit stones') }} {{ state.last_week_rank_reward.spirit_stone }} · {{ t('Tianji token') }} {{ state.last_week_rank_reward.tianji_token }}</p>
              <p v-if="state.last_week_rank_reward.ticket_error" class="warn-note">{{ state.last_week_rank_reward.ticket_error }}</p>
            </section>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.tj-overlay { position: fixed; inset: 0; z-index: 1670; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.tj-dialog { width: min(620px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.tj-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.tj-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.tj-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.tj-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.tj-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.tj-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 10px; overflow-wrap: anywhere; }
.tj-banner { margin: 10px 0; padding: 10px 12px; border-left: 2px solid var(--ink-muted); background: rgba(143, 160, 168, .08); color: var(--ink-muted); font-size: 12px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.tj-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .4); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
.tj-btn:disabled { opacity: .5; }
.tj-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.tj-card h3 { margin: 0 0 7px; font-size: 13.5px; font-weight: 500; color: var(--ink-gold); }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.hint { font-size: 11.5px; }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.warn-note { margin: 6px 0; font-size: 11px; color: #e79b88; overflow-wrap: anywhere; }
.stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
.stats-grid > div { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 2px; font-size: 11.5px; }
.stats-grid span { font-size: 10.5px; color: var(--ink-muted); }
.stats-grid strong { font-weight: 500; color: var(--ink-paper); }
.stats-grid em { font-style: normal; font-size: 10.5px; color: var(--ink-muted); overflow-wrap: anywhere; }
.list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 6px; }
.row-item { padding: 7px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-size: 11.5px; }
.segment-bar { display: flex; flex-wrap: wrap; gap: 5px; margin: 4px 0 8px; }
.seg-btn { min-height: 30px; padding: 3px 9px; border: 1px solid rgba(143, 160, 168, .22); border-radius: 999px; background: transparent; color: var(--ink-muted); font-size: 10.5px; }
.seg-btn.on { border-color: var(--ink-gold); color: var(--ink-gold); background: rgba(216, 171, 90, .12); }
@media (max-width: 720px) {
  .tj-overlay { padding: 8px; align-items: stretch; }
  .tj-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .tj-head { padding: 12px 13px 8px; }
  .tj-body { padding: 2px 12px 14px; }
  .stats-grid { grid-template-columns: 1fr; }
}
</style>

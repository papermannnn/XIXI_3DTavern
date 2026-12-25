<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../data/i18n'
import { createSpecialParty, fetchSpecialDungeons, type SpecialDungeon } from '../api/special-dungeons'
import { fetchPlayerState, fetchPlayerWallet, type PlayerState } from '../api/player-state'
import { ensureMainAdventurer, isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const rows = ref<SpecialDungeon[]>([])
const advId = ref<number | null>(null)
const player = ref<PlayerState | null>(null)
const wallet = ref<{ gold?: number; spirit_stone?: number } | null>(null)
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
const serverNotice = ref('')
const confirmDungeon = ref<SpecialDungeon | null>(null)
let disposed = false
let pollInFlight = false
let pollTimer: number | undefined

const visibleRows = computed(() => rows.value.filter(item => item.entry_enabled !== false))

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
function canEnter(d: SpecialDungeon) {
  return Boolean(isLive.value && d.entry_enabled !== false && d.gate?.met !== false
    && !d.eligibility_reason && d.holds_ticket !== false && !busy.value && advId.value !== null)
}
function actionLabel(d: SpecialDungeon) {
  if (d.entry_enabled === false) return t('Not open yet')
  if (d.gate && d.gate.met === false) return t('Building gate not met')
  if (d.eligibility_reason) return t('Not eligible')
  if (d.ticket_in_warehouse) return t('Ticket in warehouse')
  if (d.holds_ticket === false) return t('Missing ticket')
  return t('Form a party')
}

async function load(quiet = false, force = false) {
  if (disposed || !isLive.value) return
  if (pollInFlight && quiet && !force) return
  pollInFlight = true
  busy.value = true
  try {
    if (advId.value === null) advId.value = await ensureMainAdventurer()
    const id = advId.value
    if (disposed || id === null) return
    rows.value = await fetchSpecialDungeons(id)
    const p = await fetchPlayerState(id).catch(() => null)
    if (p && !disposed) {
      player.value = p
      wallet.value = await fetchPlayerWallet(p).catch(() => null)
    }
    if (!quiet) errorText.value = ''
  } catch (error) {
    if (!disposed && (!quiet || !rows.value.length)) errorText.value = msgOf(error)
  } finally {
    pollInFlight = false
    busy.value = false
    if (!disposed) loading.value = false
  }
}

async function runCreate() {
  const d = confirmDungeon.value
  if (!d || advId.value === null || busy.value || !canEnter(d)) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const receipt = await createSpecialParty(advId.value, d.name)
    serverNotice.value = receipt.serverMessage
    confirmDungeon.value = null
  } catch (error) {
    errorText.value = msgOf(error)
    confirmDungeon.value = null
  } finally {
    await load(true, true).catch(() => {})
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (confirmDungeon.value) confirmDungeon.value = null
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
    <div class="sd-overlay" @click.self="emit('close')">
      <section class="sd-dialog panel" data-special-panel role="dialog" aria-modal="true" :aria-label="t('Special Dungeons')">
        <header class="sd-head">
          <div>
            <p class="eyebrow">{{ t('Ticket-gated realms') }}</p>
            <h2>{{ t('Special Dungeons') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-special" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>
        <div class="sd-body">
          <div v-if="loading" class="sd-state" data-special-state="loading">{{ t('Reading the special dungeon list…') }}</div>
          <div v-else-if="!isLive" class="sd-state" data-special-state="offline">{{ t('Sign in with a live connection to read special dungeons.') }}</div>
          <div v-else-if="errorText && !rows.length" class="sd-error" data-special-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="sd-btn" data-action="special-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else>
            <div class="toolbar">
              <button type="button" class="sd-btn" data-action="special-refresh" :disabled="busy" @click="load()">{{ t('Refresh state') }}</button>
              <span class="micro">{{ t('Auto-refresh every 15s from server') }} · {{ t('Copper') }} {{ wallet?.gold ?? player?.gold ?? '—' }} · {{ t('Spirit stones') }} {{ wallet?.spirit_stone ?? '—' }}</span>
            </div>
            <div v-if="errorText" class="sd-error compact" role="status">{{ errorText }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>
            <div v-if="!visibleRows.length" class="sd-card" data-special-state="empty">{{ t('Not open yet') }}</div>
            <article v-for="d in visibleRows" :key="d.name" class="sd-card" data-action="special-dungeon-card" :data-dungeon-name="d.name" :data-holds-ticket="String(d.holds_ticket)">
              <div class="row-between"><h3>{{ d.name }}</h3><span class="pill">{{ d.level_label }}</span></div>
              <p class="server-copy">{{ d.flavor }}</p>
              <p class="micro">{{ t('Ticket') }} {{ d.ticket_item }} · {{ d.min_size }}–{{ d.target_size }} {{ t('Members') }}<template v-if="d.holds_ticket !== undefined"> · {{ d.holds_ticket ? t('Holds ticket') : (d.ticket_in_warehouse ? t('Ticket in warehouse') : t('Missing ticket')) }}</template></p>
              <p v-if="d.gate" class="micro">{{ d.gate.building_name }} Lv.{{ d.gate.required_level }} · {{ t('Current') }} Lv.{{ d.gate.current_level }} · {{ d.gate.met ? t('Met') : t('Not met') }}</p>
              <p v-if="d.eligibility_reason" class="warn-note">{{ d.eligibility_reason }}</p>
              <div v-if="d.weekly_map" class="weekly">
                <p class="micro">{{ d.weekly_map.week_key }} · {{ d.weekly_map.name }} {{ d.weekly_map.level_label }}</p>
                <p v-for="(a, idx) in [...d.weekly_map.rule_affixes, ...d.weekly_map.narrative_affixes]" :key="idx" class="micro">· {{ a.label }}: {{ a.text }}</p>
              </div>
              <button type="button" class="sd-btn primary" data-action="special-select" :data-dungeon-name="d.name" :disabled="!canEnter(d)" @click="confirmDungeon = d">{{ actionLabel(d) }}</button>
            </article>

            <div v-if="confirmDungeon" class="confirm-overlay" data-action="special-confirm-dialog">
              <div class="confirm-box panel">
                <h3>{{ t('Confirm special party') }}</h3>
                <p>{{ t('Form a party for') }}「{{ confirmDungeon.name }}」? {{ confirmDungeon.ticket_item }}</p>
                <div class="confirm-actions">
                  <button type="button" class="sd-btn" data-action="special-cancel-confirm" @click="confirmDungeon = null">{{ t('Cancel') }}</button>
                  <button type="button" class="sd-btn primary" data-action="special-confirm-create" :disabled="busy" @click="runCreate">{{ t('Confirm') }}</button>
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
.sd-overlay { position: fixed; inset: 0; z-index: 1663; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.sd-dialog { position: relative; width: min(620px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.sd-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.sd-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.sd-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.sd-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.sd-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.sd-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 8px; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; }
.warn-note { margin: 5px 0; font-size: 11px; color: #e79b88; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.sd-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
.sd-btn:disabled { opacity: .45; }
.sd-btn.primary { background: var(--ink-gold); color: #21190e; font-weight: 600; }
.sd-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.sd-card h3 { margin: 0 0 7px; font-size: 14px; font-weight: 500; color: var(--ink-gold); }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.micro { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.weekly { margin: 6px 0; padding: 7px 9px; border-left: 2px solid var(--ink-jade); background: rgba(95, 174, 154, .06); }
.confirm-overlay { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .75); }
.confirm-box { width: min(400px, 100%); padding: 16px; }
.confirm-box h3 { margin: 0 0 8px; font-size: 15px; color: var(--ink-gold); }
.confirm-box p { margin: 0 0 12px; font-size: 12px; }
.confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
@media (max-width: 720px) {
  .sd-overlay { padding: 8px; align-items: stretch; }
  .sd-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .sd-head { padding: 12px 13px 8px; }
  .sd-body { padding: 2px 12px 14px; }
  .confirm-actions { grid-template-columns: 1fr; }
}
</style>

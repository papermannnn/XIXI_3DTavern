<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../data/i18n'
import { abandonDying, fetchDyingState, rescueDying, type DyingState } from '../api/dying'
import { dyingPending, refreshDyingPending } from '../data/dying-store'
import { fetchPlayerState } from '../api/player-state'
import { refreshMainAdventurer } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const current = ref<DyingState | null>(null)
const loading = ref(false)
const busy = ref(false)
const confirmAbandon = ref(false)
const errorText = ref('')
const serverNotice = ref('')
let disposed = false
let currentId: number | null = null
let dismissed = false

const rescue = computed(() => current.value?.rescue ?? null)
const canRescue = computed(() => Boolean(current.value?.dying && rescue.value?.can_rescue && !busy.value))

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function loadState(advId: number) {
  loading.value = true
  errorText.value = ''
  try {
    const next = await fetchDyingState(advId)
    if (!disposed) current.value = next
  } catch (error) {
    if (!disposed) errorText.value = msgOf(error)
  } finally {
    if (!disposed) loading.value = false
  }
}

async function afterWrite(advId: number) {
  // Authoritative re-pull: pending queue, detail state, live character status and wallet.
  await Promise.allSettled([
    refreshDyingPending(),
    fetchDyingState(advId).then(next => { if (!disposed) current.value = next }),
    fetchPlayerState(advId).catch(() => null),
    refreshMainAdventurer(),
  ])
  // Advance to the next pending rescue, if any.
  const next = dyingPending.value.find(item => item.dying && item.adventurer_id !== advId)
  if (next && !disposed) {
    currentId = next.adventurer_id
    await loadState(next.adventurer_id)
  } else {
    emit('close')
  }
}

async function doRescue() {
  const c = current.value
  const r = rescue.value
  if (!c || !r || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    // NEVER send a locally invented price; only the server-issued rescue_id.
    const receipt = await rescueDying(c.adventurer_id, r.id)
    serverNotice.value = receipt.serverMessage
    await afterWrite(c.adventurer_id)
  } catch (error) {
    const message = msgOf(error)
    await loadState(c.adventurer_id).catch(() => {})
    errorText.value = message
    await refreshDyingPending().catch(() => {})
  } finally {
    busy.value = false
  }
}

async function doAbandon() {
  const c = current.value
  const r = rescue.value
  if (!c || !r || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const receipt = await abandonDying(c.adventurer_id, r.id)
    serverNotice.value = receipt.serverMessage
    confirmAbandon.value = false
    await afterWrite(c.adventurer_id)
  } catch (error) {
    const message = msgOf(error)
    await loadState(c.adventurer_id).catch(() => {})
    errorText.value = message
  } finally {
    busy.value = false
  }
}

watch(dyingPending, items => {
  if (disposed || dismissed) return
  const first = items.find(item => item.dying)
  if (!first) return
  if (currentId !== first.adventurer_id) {
    currentId = first.adventurer_id
    void loadState(first.adventurer_id)
  }
}, { immediate: true })

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (confirmAbandon.value) confirmAbandon.value = false
    else { dismissed = true; emit('close') }
  }
}

onMounted(() => {
  if (document.pointerLockElement) document.exitPointerLock()
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="dy-overlay" data-dying-modal>
      <section class="dy-dialog panel" data-dying-panel :data-adv-id="current?.adventurer_id ?? ''" :data-dying="String(Boolean(current?.dying))" role="dialog" aria-modal="true" :aria-label="t('Dying rescue')">
        <header class="dy-head">
          <div>
            <p class="eyebrow">{{ t('Sect rescue') }}</p>
            <h2>{{ t('Fighting for life') }} · {{ current?.adventurer_name || '—' }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="dying-dismiss" :aria-label="t('Close')" @click="dismissed = true; emit('close')">✕</button>
        </header>
        <div class="dy-body">
          <div v-if="loading" class="dy-state" data-dying-state="loading">{{ t('Reading the rescue state…') }}</div>
          <div v-else-if="errorText && !current" class="dy-error" data-dying-state="error" role="alert">
            <p>{{ errorText }}</p>
            <button type="button" class="dy-btn" data-action="dying-retry" @click="currentId && loadState(currentId)">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="current">
            <div v-if="errorText" class="dy-error compact" role="alert">{{ errorText }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>
            <p class="dy-narrative" data-server-content="death_reason">{{ rescue?.death_reason || t('This adventurer is fighting for life.') }}</p>
            <div class="dy-grid">
              <div><span>{{ t('Status') }}</span><strong>{{ current.status }}</strong></div>
              <div><span>{{ t('HP') }}</span><strong>{{ current.hp }} / {{ current.max_hp }}</strong></div>
              <div><span>{{ t('Spirit stones') }}</span><strong>{{ current.spirit_stone }}</strong></div>
              <div><span>{{ t('Rescue cost (server)') }}</span><strong data-field="dying-cost" :data-cost="rescue?.cost_spirit_stones">{{ rescue?.cost_spirit_stones ?? '—' }}</strong></div>
              <div><span>{{ t('Window expires') }}</span><strong>{{ rescue?.window_expires_at || '—' }}</strong></div>
              <div><span>{{ t('Remaining seconds') }}</span><strong>{{ rescue?.remaining_seconds ?? '—' }}</strong></div>
            </div>
            <p v-if="rescue?.blocked_reason" class="warn-note">{{ rescue.blocked_reason }}</p>
            <div class="dy-consequences" data-section="dying-consequences">
              <h3>{{ t('Rescue consequences') }}</h3>
              <p class="micro">{{ t('HP after rescue') }} {{ current.consequences.hp_after_rescue }} · {{ t('Severe trait') }} {{ current.consequences.trait_name }} ({{ t('Max HP penalty') }} {{ current.consequences.max_hp_penalty_pct }}%) · {{ t('Recovery cycles') }} {{ current.consequences.recovery_cycles }} × {{ current.consequences.recovery_cycle_hours }}h</p>
            </div>
            <div v-if="confirmAbandon" class="dy-confirm" data-action="dying-abandon-confirm">
              <p>{{ t('Abandoning ends this adventurer permanently. Confirm?') }}</p>
              <div class="dy-actions">
                <button type="button" class="dy-btn" data-action="dying-abandon-cancel" @click="confirmAbandon = false">{{ t('Cancel') }}</button>
                <button type="button" class="dy-btn danger" data-action="dying-abandon-confirm-btn" :disabled="busy" @click="doAbandon">{{ t('Confirm abandon') }}</button>
              </div>
            </div>
            <div v-else class="dy-actions">
              <button type="button" class="dy-btn primary" data-action="dying-rescue" :disabled="!canRescue || busy" @click="doRescue">{{ busy ? t('Submitting…') : t('Request sect rescue') }}</button>
              <button type="button" class="dy-btn danger" data-action="dying-abandon" :disabled="!current.dying || busy" @click="confirmAbandon = true">{{ t('Abandon') }}</button>
            </div>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.dy-overlay { position: fixed; inset: 0; z-index: 1800; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .78); }
.dy-dialog { width: min(540px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .7); border-color: rgba(192, 86, 63, .55); }
.dy-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.dy-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: #e79b88; }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.dy-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.dy-state { padding: 26px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.dy-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.dy-error.compact { margin: 8px 0; }
.dy-error p { margin: 0 0 8px; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; }
.warn-note { margin: 6px 0; font-size: 11px; color: #e79b88; }
.dy-narrative { margin: 8px 0 12px; font-size: 13px; line-height: 1.7; color: var(--ink-paper); }
.dy-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
.dy-grid > div { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 2px; font-size: 11.5px; }
.dy-grid span { font-size: 10.5px; color: var(--ink-muted); }
.dy-grid strong { font-weight: 500; color: var(--ink-gold); overflow-wrap: anywhere; }
.dy-consequences { margin-top: 10px; padding: 9px 10px; border: 1px solid rgba(216, 171, 90, .2); border-radius: 9px; background: rgba(10, 15, 19, .35); }
.dy-consequences h3 { margin: 0 0 5px; font-size: 12px; color: var(--ink-gold); font-weight: 500; }
.micro { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.dy-confirm { margin-top: 10px; padding: 10px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; background: rgba(192, 86, 63, .1); font-size: 12px; }
.dy-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
.dy-btn { min-height: 42px; padding: 8px 10px; border: 1px solid rgba(216, 171, 90, .45); border-radius: 8px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12.5px; }
.dy-btn:disabled { opacity: .45; }
.dy-btn.primary { background: var(--ink-gold); color: #21190e; font-weight: 600; }
.dy-btn.danger { border-color: rgba(192, 86, 63, .65); color: #f0b8a8; background: rgba(192, 86, 63, .14); }
@media (max-width: 720px) {
  .dy-overlay { padding: 8px; align-items: stretch; }
  .dy-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .dy-head { padding: 12px 13px 8px; }
  .dy-body { padding: 2px 12px 14px; }
  .dy-grid, .dy-actions { grid-template-columns: 1fr; }
}
</style>

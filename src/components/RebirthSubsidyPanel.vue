<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../data/i18n'
import {
  claimRebirthLevel, claimRebirthSubsidy, fetchSectRebirthSubsidy, generateRebirthFlavor,
  type RebirthClaimResult, type RebirthFlavorResult, type RebirthSubsidyEntry, type RebirthSubsidyState,
} from '../api/rebirth-subsidy'
import { fetchPlayerState, fetchPlayerWallet, type PlayerState } from '../api/player-state'
import { ensureMainAdventurer, isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const state = ref<RebirthSubsidyState | null>(null)
const advId = ref<number | null>(null)
const player = ref<PlayerState | null>(null)
const wallet = ref<{ gold?: number; spirit_stone?: number } | null>(null)
const selectedId = ref<number | null>(null)
const flavor = ref<RebirthFlavorResult | null>(null)
const lastClaim = ref<RebirthClaimResult | null>(null)
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
const serverNotice = ref('')
const confirmClaim = ref(false)
let disposed = false
let pollInFlight = false
let pollTimer: number | undefined

const selected = computed<RebirthSubsidyEntry | null>(() => state.value?.entries.find(e => e.tombstone_id === selectedId.value) ?? null)

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function refreshWallet() {
  if (advId.value === null) return
  const p = await fetchPlayerState(advId.value).catch(() => null)
  if (p && !disposed) {
    player.value = p
    wallet.value = await fetchPlayerWallet(p).catch(() => null)
  }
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
    const next = await fetchSectRebirthSubsidy(id)
    if (disposed) return
    state.value = next
    if (selectedId.value === null || !next.entries.some(e => e.tombstone_id === selectedId.value)) {
      selectedId.value = next.entries.find(e => e.claimable)?.tombstone_id ?? next.entries[0]?.tombstone_id ?? null
    }
    await refreshWallet()
    if (!quiet) errorText.value = ''
  } catch (error) {
    if (!disposed && (!quiet || !state.value)) errorText.value = msgOf(error)
  } finally {
    pollInFlight = false
    busy.value = false
    if (!disposed) loading.value = false
  }
}

async function generate() {
  const entry = selected.value
  if (!entry || advId.value === null || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  flavor.value = null
  lastClaim.value = null
  try {
    const receipt = await generateRebirthFlavor(advId.value, entry.tombstone_id)
    flavor.value = receipt.result
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    errorText.value = msgOf(error)
  } finally {
    busy.value = false
  }
}

async function runClaim() {
  const f = flavor.value
  if (!f || advId.value === null || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const receipt = await claimRebirthSubsidy(advId.value, f.tombstone_id, f.flavor)
    lastClaim.value = receipt.result
    serverNotice.value = receipt.serverMessage
    confirmClaim.value = false
  } catch (error) {
    errorText.value = msgOf(error)
    confirmClaim.value = false
  } finally {
    await load(true, true).catch(() => {})
    busy.value = false
  }
}

async function runClaimLevel() {
  const entry = selected.value
  if (!entry || advId.value === null || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const receipt = await claimRebirthLevel(advId.value, entry.tombstone_id)
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    errorText.value = msgOf(error)
  } finally {
    await load(true, true).catch(() => {})
    busy.value = false
  }
}

function selectEntry(id: number) {
  selectedId.value = id
  flavor.value = null
  lastClaim.value = null
  errorText.value = ''
  serverNotice.value = ''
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
    <div class="rb-overlay" @click.self="emit('close')">
      <section class="rb-dialog panel" data-rebirth-panel :data-enabled="state ? String(state.enabled) : 'loading'" role="dialog" aria-modal="true" :aria-label="t('Rebirth Subsidy')">
        <header class="rb-head">
          <div>
            <p class="eyebrow">{{ t('Past life heritage') }}</p>
            <h2>{{ t('Rebirth Subsidy') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-rebirth" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>
        <div class="rb-body">
          <div v-if="loading" class="rb-state" data-rebirth-state="loading">{{ t('Reading the rebirth subsidy…') }}</div>
          <div v-else-if="!isLive" class="rb-state" data-rebirth-state="offline">{{ t('Sign in with a live connection to read the rebirth subsidy.') }}</div>
          <div v-else-if="errorText && !state" class="rb-error" data-rebirth-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="rb-btn" data-action="rebirth-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="state">
            <div class="toolbar">
              <button type="button" class="rb-btn" data-action="rebirth-refresh" :disabled="busy" @click="load()">{{ t('Refresh state') }}</button>
              <span class="micro">{{ t('Auto-refresh every 15s from server') }} · {{ t('Spirit stones') }} {{ wallet?.spirit_stone ?? '—' }}</span>
            </div>
            <div v-if="errorText" class="rb-error compact" role="alert">{{ errorText }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>
            <div v-if="state.note" class="warn-note">{{ state.note }}</div>
            <div v-if="!state.enabled && !state.entries.length" class="rb-banner" data-rebirth-state="disabled">{{ t('Not open yet') }}</div>

            <section class="rb-card" data-section="rebirth-entries">
              <h3>{{ t('Past life tombstones') }}</h3>
              <p v-if="!state.entries.length" class="hint">{{ t('No past-life rebirth subsidy is available.') }}</p>
              <ul v-else class="list">
                <li v-for="entry in state.entries" :key="entry.tombstone_id" class="row-item"
                  data-action="rebirth-entry" :data-tombstone-id="entry.tombstone_id" :class="{ on: entry.tombstone_id === selectedId }">
                  <button type="button" class="entry-btn" @click="selectEntry(entry.tombstone_id)">
                    <div class="row-between"><strong>{{ entry.name }} · {{ entry.realm_label }}</strong><span class="pill">{{ t('Lv.') }} {{ entry.level }}</span></div>
                    <p class="micro">{{ t('Spirit stones') }} {{ entry.spirit_stone }} · {{ t('Contribution') }} {{ entry.contribution }} · {{ t('Level target') }} {{ entry.level_target }}</p>
                    <p v-if="entry.locked_reason" class="warn-note">{{ entry.locked_reason }}</p>
                    <p v-if="entry.level_locked_reason" class="micro">{{ entry.level_locked_reason }}</p>
                  </button>
                </li>
              </ul>
            </section>

            <section v-if="selected" class="rb-card" data-section="rebirth-detail" :data-tombstone-id="selected.tombstone_id">
              <div class="row-between"><h3>{{ selected.name }}</h3><span class="pill">{{ selected.claimed ? t('Claimed') : t('Unclaimed') }}</span></div>
              <p class="micro">{{ selected.realm_label }} · {{ t('Lv.') }} {{ selected.level }} · {{ selected.died_at || '—' }}</p>
              <div class="rb-actions">
                <button v-if="selected.claimable" type="button" class="rb-btn" data-action="rebirth-generate-flavor" :disabled="busy" @click="generate">{{ flavor ? t('Regenerate legacy text') : t('Generate legacy text') }}</button>
                <button v-if="selected.level_claimable" type="button" class="rb-btn" data-action="rebirth-claim-level" :disabled="busy" @click="runClaimLevel">{{ t('Claim level subsidy') }}</button>
              </div>
              <div v-if="flavor" class="flavor-box" data-action="rebirth-flavor-result" :data-generated-by="flavor.generated_by">
                <p class="server-copy" data-server-content="flavor">{{ flavor.flavor }}</p>
                <p class="micro">{{ t('Spirit stones') }} +{{ flavor.spirit_stone }} · {{ t('Contribution') }} +{{ flavor.contribution }}</p>
                <button type="button" class="rb-btn primary" data-action="rebirth-claim-subsidy" :disabled="busy" @click="confirmClaim = true">{{ t('Claim rebirth subsidy') }}</button>
              </div>
              <div v-if="lastClaim" class="ok-note" data-action="rebirth-claim-result">
                {{ t('Claimed rebirth subsidy') }}: {{ t('Spirit stones') }} +{{ lastClaim.spirit_stone }} · {{ t('Contribution') }} +{{ lastClaim.contribution }}
              </div>
            </section>

            <div v-if="confirmClaim" class="confirm-overlay" data-action="rebirth-confirm-dialog">
              <div class="confirm-box panel">
                <h3>{{ t('Confirm rebirth subsidy') }}</h3>
                <p>{{ t('Claim the past-life subsidy now?') }}</p>
                <div class="confirm-actions">
                  <button type="button" class="rb-btn" data-action="rebirth-cancel-confirm" @click="confirmClaim = false">{{ t('Cancel') }}</button>
                  <button type="button" class="rb-btn primary" data-action="rebirth-confirm-claim" :disabled="busy" @click="runClaim">{{ t('Confirm') }}</button>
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
.rb-overlay { position: fixed; inset: 0; z-index: 1661; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.rb-dialog { position: relative; width: min(620px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.rb-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.rb-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.rb-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.rb-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.rb-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.rb-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 8px; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; }
.warn-note { margin: 5px 0; font-size: 11px; color: #e79b88; }
.rb-banner { margin: 10px 0; padding: 10px 12px; border-left: 2px solid var(--ink-muted); background: rgba(143, 160, 168, .08); color: var(--ink-muted); font-size: 12px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.rb-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
.rb-btn:disabled { opacity: .45; }
.rb-btn.primary { background: var(--ink-gold); color: #21190e; font-weight: 600; }
.rb-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.rb-card h3 { margin: 0 0 7px; font-size: 13.5px; font-weight: 500; color: var(--ink-gold); }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.hint { font-size: 11.5px; }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 6px; }
.row-item { border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); }
.row-item.on { border-color: var(--ink-gold); }
.entry-btn { width: 100%; padding: 8px 9px; border: 0; background: transparent; text-align: left; display: grid; gap: 5px; }
.rb-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 9px; }
.flavor-box { margin-top: 10px; padding: 9px 10px; border-left: 2px solid var(--ink-jade); background: rgba(95, 174, 154, .06); }
.confirm-overlay { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .75); }
.confirm-box { width: min(400px, 100%); padding: 16px; }
.confirm-box h3 { margin: 0 0 8px; font-size: 15px; color: var(--ink-gold); }
.confirm-box p { margin: 0 0 12px; font-size: 12px; }
.confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
@media (max-width: 720px) {
  .rb-overlay { padding: 8px; align-items: stretch; }
  .rb-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .rb-head { padding: 12px 13px 8px; }
  .rb-body { padding: 2px 12px 14px; }
  .confirm-actions { grid-template-columns: 1fr; }
}
</style>

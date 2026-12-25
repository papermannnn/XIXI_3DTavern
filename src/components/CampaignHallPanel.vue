<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../data/i18n'
import { fetchCampaignHall, fetchCampaignReports, type Campaign, type CampaignReportsPage } from '../api/campaign'
import { isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const board = ref<Awaited<ReturnType<typeof fetchCampaignHall>> | null>(null)
const selectedId = ref<number | null>(null)
const reports = ref<CampaignReportsPage | null>(null)
const reportsOpen = ref(false)
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
const reportError = ref('')
let disposed = false
let pollInFlight = false
let pollTimer: number | undefined

const selected = computed<Campaign | null>(() => board.value?.items.find(item => item.id === selectedId.value) ?? null)

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function load(quiet = false) {
  if (disposed || !isLive.value) return
  if (pollInFlight && quiet) return
  pollInFlight = true
  busy.value = true
  try {
    const next = await fetchCampaignHall(1, 12)
    if (disposed) return
    board.value = next
    if (selectedId.value === null || !next.items.some(item => item.id === selectedId.value)) {
      selectedId.value = next.items.find(item => item.status !== 'ended')?.id ?? next.items[0]?.id ?? null
    }
    if (!quiet) errorText.value = ''
  } catch (error) {
    if (!disposed && (!quiet || !board.value)) errorText.value = msgOf(error)
  } finally {
    pollInFlight = false
    busy.value = false
    if (!disposed) loading.value = false
  }
}

async function toggleReports() {
  if (selectedId.value === null) return
  if (reportsOpen.value) { reportsOpen.value = false; return }
  reportsOpen.value = true
  reports.value = null
  reportError.value = ''
  busy.value = true
  try {
    reports.value = await fetchCampaignReports(selectedId.value, 1, 12)
  } catch (error) {
    reportError.value = msgOf(error)
  } finally {
    busy.value = false
  }
}

function selectCampaign(id: number) {
  selectedId.value = id
  reportsOpen.value = false
  reports.value = null
  reportError.value = ''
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
    <div class="cp-overlay" @click.self="emit('close')">
      <section class="cp-dialog panel" data-campaign-panel :data-hall-built="board ? String(board.hall_built) : 'loading'" role="dialog" aria-modal="true" :aria-label="t('Campaign Hall')">
        <header class="cp-head">
          <div>
            <p class="eyebrow">{{ t('Blackwind Ridge') }}</p>
            <h2>{{ t('Campaign Hall') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-campaign" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>
        <div class="cp-body">
          <div v-if="loading" class="cp-state" data-campaign-state="loading">{{ t('Reading the campaign hall…') }}</div>
          <div v-else-if="!isLive" class="cp-state" data-campaign-state="offline">{{ t('Sign in with a live connection to read the campaign hall.') }}</div>
          <div v-else-if="errorText && !board" class="cp-error" data-campaign-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="cp-btn" data-action="campaign-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="board">
            <div class="toolbar">
              <button type="button" class="cp-btn" data-action="campaign-refresh" :disabled="busy" @click="load()">{{ t('Refresh state') }}</button>
              <span class="micro">{{ t('Auto-refresh every 15s from server') }}</span>
            </div>
            <div v-if="errorText" class="cp-error compact" role="status">{{ errorText }}</div>
            <div v-if="!board.hall_built" class="cp-banner" data-campaign-state="disabled">{{ t('Not open yet') }} · {{ t('The campaign hall has not been built.') }}</div>

            <div class="cp-columns">
              <ul class="directory" data-section="campaign-directory">
                <li v-for="item in board.items" :key="item.id" class="dir-item" :class="{ on: item.id === selectedId }"
                  data-action="campaign-select" :data-campaign-id="item.id" :data-status="item.status">
                  <button type="button" @click="selectCampaign(item.id)">
                    <strong>{{ item.title }}</strong>
                    <span class="pill">{{ item.status }}</span>
                  </button>
                </li>
              </ul>
              <div v-if="!board.items.length" class="cp-card" data-campaign-state="empty">{{ t('No public campaign reports yet.') }}</div>
              <div v-else-if="selected" class="cp-card" data-section="campaign-detail" :data-campaign-id="selected.id">
                <div class="row-between"><h3>{{ selected.title }}</h3><span class="pill">{{ selected.status }}</span></div>
                <p class="server-copy">{{ selected.summary }}</p>
                <p class="server-copy">{{ selected.objective }}</p>
                <p class="micro">{{ t('Teams') }} {{ selected.active_team_count }} / {{ selected.max_active_teams }} · {{ t('Target dungeons') }}: {{ selected.target_dungeons.join(' · ') }}</p>
                <p v-if="selected.world_notice" class="notice"><strong>{{ selected.world_notice.title }}</strong> · {{ selected.world_notice.summary }}</p>
                <div v-if="selected.stage" class="stage" data-section="campaign-stage">
                  <h4>{{ selected.stage.title }} <span class="pill">{{ selected.stage.status }}</span></h4>
                  <p v-for="(node, idx) in selected.stage.nodes" :key="idx" class="node-row" :data-node-result="node.result">
                    <strong>{{ node.title }}</strong> · {{ node.dungeon }} · {{ node.result }}
                    <span class="micro">{{ node.objective }}</span>
                    <span v-if="node.challenge" class="micro"> · {{ t('Recommended level') }} {{ node.challenge.recommended_level }}</span>
                  </p>
                </div>
                <button type="button" class="cp-btn" data-action="campaign-toggle-reports" :disabled="busy" @click="toggleReports">
                  {{ reportsOpen ? t('Hide reports') : t('Read campaign reports') }}
                </button>
                <div v-if="reportsOpen" class="reports" data-section="campaign-reports">
                  <div v-if="reportError" class="cp-error compact" role="alert">{{ reportError }}</div>
                  <div v-else-if="!reports" class="micro">{{ t('Reading reports…') }}</div>
                  <p v-else-if="!(reports?.items.length)" class="hint">{{ t('No reports published for this campaign yet.') }}</p>
                  <article v-for="(r, idx) in reports?.items ?? []" :key="idx" class="report-item" data-action="campaign-report-row" :data-outcome="r.outcome">
                    <div class="row-between"><strong>{{ r.title }}</strong><span class="pill">{{ r.outcome }}</span></div>
                    <p class="server-copy">{{ r.summary }}</p>
                    <p class="micro">{{ r.party_name }} · {{ t('Revision') }} {{ r.revision }}<template v-if="r.expedition_log_id != null"> · #{{ r.expedition_log_id }}</template></p>
                  </article>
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
.cp-overlay { position: fixed; inset: 0; z-index: 1662; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.cp-dialog { width: min(720px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.cp-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.cp-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.cp-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.cp-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.cp-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.cp-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 8px; }
.cp-banner { margin: 10px 0; padding: 10px 12px; border-left: 2px solid var(--ink-muted); background: rgba(143, 160, 168, .08); color: var(--ink-muted); font-size: 12px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.cp-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
.cp-btn:disabled { opacity: .45; }
.cp-columns { display: grid; grid-template-columns: 190px minmax(0, 1fr); gap: 10px; margin-top: 8px; }
.directory { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; align-content: start; }
.dir-item button { width: 100%; padding: 9px 10px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; background: rgba(10, 15, 19, .4); color: var(--ink-paper); display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 5px; font-size: 12px; text-align: left; }
.dir-item.on button { border-color: var(--ink-gold); background: rgba(216, 171, 90, .12); }
.cp-card { min-width: 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.cp-card h3 { margin: 0 0 7px; font-size: 14px; font-weight: 500; color: var(--ink-gold); }
.cp-card h4 { margin: 9px 0 5px; font-size: 12.5px; font-weight: 500; color: var(--ink-gold); }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.hint { font-size: 11.5px; }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.notice { margin: 7px 0; padding: 7px 9px; border-left: 2px solid var(--ink-gold); background: rgba(216, 171, 90, .08); font-size: 11.5px; }
.stage { margin-top: 8px; padding-top: 6px; border-top: 1px solid rgba(216, 171, 90, .14); }
.node-row { margin: 5px 0; padding: 6px 8px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 7px; font-size: 11.5px; display: grid; gap: 2px; }
.node-row[data-node-result="confirmed"] { border-left: 2px solid var(--ink-jade); }
.node-row[data-node-result="failed"] { border-left: 2px solid var(--ink-blood); }
.reports { margin-top: 10px; padding-top: 8px; border-top: 1px solid rgba(216, 171, 90, .14); display: grid; gap: 7px; }
.report-item { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; }
@media (max-width: 720px) {
  .cp-overlay { padding: 8px; align-items: stretch; }
  .cp-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .cp-head { padding: 12px 13px 8px; }
  .cp-body { padding: 2px 12px 14px; }
  .cp-columns { grid-template-columns: 1fr; }
}
</style>

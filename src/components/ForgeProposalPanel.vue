<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { t, tp } from '../data/i18n'
import {
  FORGE_HANDLER_KEYS, fetchForgeActivity, fetchForgeBuildingDetail, fetchForgeBuildings,
  fetchForgeForms, fetchForgeMaterials, forgeActivityFor, forgeHandlerOf, isForgeFacilityAvailable,
  previewForgeCraft, startForgeUsage, decideForgeProposal,
  type ForgeActivityEntry, type ForgeBuildingDetail, type ForgeDecisionResult, type ForgeFacility,
  type ForgeForm, type ForgeHandlerKey, type ForgeMaterialsPayload, type ForgeUseStartReceipt,
} from '../api/forge'
import { activeForgeProposal, buildMaterialRefs, deriveForgePhase, totalMaterialPortions } from '../data/forge-flow'
import { fetchPlayerState, fetchPlayerWallet, type PlayerState } from '../api/player-state'
import { ensureMainAdventurer, isLive } from '../data/tavern-store'
import { guest, isSignedIn } from '../data/auth-store'

const props = withDefaults(defineProps<{ initialBuildingId?: number | null }>(), { initialBuildingId: null })
const emit = defineEmits<{ close: [] }>()

const loading = ref(true)
const busy = ref(false)
const deciding = ref(false)
const loadError = ref('')
const errorText = ref('')
const actionError = ref('')
const facilities = ref<ForgeFacility[]>([])
const selectedKey = ref('')
const detail = ref<ForgeBuildingDetail | null>(null)
const player = ref<PlayerState | null>(null)
const wallet = ref<{ gold?: number; spirit_stone?: number } | null>(null)
const materials = ref<ForgeMaterialsPayload | null>(null)
const forms = ref<ForgeForm[]>([])
const formsLoading = ref(false)
const formsError = ref('')
const activity = ref<ForgeActivityEntry[]>([])
const advId = ref<number | null>(null)

const portions = reactive<Record<string, number>>({})
const outputForm = ref('')
const lastStart = ref<ForgeUseStartReceipt | null>(null)
const lastDecision = ref<ForgeDecisionResult | null>(null)
const precheckText = ref('')

let disposed = false
let refreshSeq = 0
let refreshAbort: AbortController | undefined
let refreshInFlight = false
let formsSeq = 0
let initialized = false
let pollTimer: number | undefined

function facilityKey(item: ForgeFacility, index: number) {
  return item.id !== null ? `id:${item.id}` : `preview:${forgeHandlerOf(item)}:${index}`
}
const selectedFacility = computed(() => facilities.value.find((f, i) => facilityKey(f, i) === selectedKey.value) ?? null)
const selectedFormDesc = computed(() => forms.value.find(f => f.code === outputForm.value)?.desc || '')
const todayCountLabel = computed(() => detail.value?.today_usage_count !== undefined ? tp('Used {n} today', { n: detail.value.today_usage_count }) : t('Today count unreported'))
const buildingId = computed(() => selectedFacility.value?.id ?? null)
const handlerKey = computed<ForgeHandlerKey | null>(() => {
  const raw = selectedFacility.value ? forgeHandlerOf(selectedFacility.value) : ''
  return (FORGE_HANDLER_KEYS as readonly string[]).includes(raw) ? raw as ForgeHandlerKey : null
})
const settlement = computed(() => selectedFacility.value?.template.settlement_config ?? detail.value?.template.settlement_config ?? {})
const phase = computed(() => deriveForgePhase({
  facility: selectedFacility.value,
  detail: detail.value,
  adventurerId: advId.value,
  playerStatus: player.value?.status,
}))
const proposal = computed(() => activeForgeProposal(detail.value))
const selectedPortions = computed(() => totalMaterialPortions(portions))
const materialRefs = computed(() => buildMaterialRefs(portions))
const relatedActivity = computed(() => advId.value !== null && buildingId.value !== null
  ? forgeActivityFor(activity.value, advId.value, buildingId.value).slice(0, 6)
  : [])

const canStartForm = computed(() => phase.value === 'idle' && isLive.value && advId.value !== null
  && !busy.value && !deciding.value && selectedPortions.value === 2 && Boolean(outputForm.value))

const materialRows = computed(() => {
  const payload = materials.value
  if (!payload) return []
  const handler = handlerKey.value
  return Object.entries(payload.materials)
    .filter(([, qty]) => qty > 0)
    .filter(([code]) => {
      const handlers = payload.meta[code]?.craft_handlers
      return !handler || !Array.isArray(handlers) || !handlers.length || handlers.includes(handler)
    })
    .map(([code, qty]) => {
      const meta = payload.meta[code]
      return {
        code, balance: qty, portion: portions[code] ?? 0,
        name: meta?.name || code,
        family: meta?.family_label || '',
        props: (meta?.property_labels?.length ? meta.property_labels : meta?.properties) || [],
      }
    })
})

const rarityLabels: Record<string, string> = {
  common: 'Rarity common', rare: 'Rarity rare', epic: 'Rarity epic', legendary: 'Rarity legendary',
}
const riskLabels: Record<string, string> = {
  cross_craft: 'Cross-craft risk', subject_damaged: 'Subject wear risk',
  volatile_material: 'Volatile material risk', unproven_combination: 'Unproven pairing risk',
}
const usageStatusLabels: Record<string, string> = {
  completed: 'Usage completed', abandoned: 'Usage abandoned', business_failed: 'Usage business failed',
  system_void: 'Usage voided by server', awaiting_choice: 'Awaiting choice',
}

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function bpsText(bps: number) {
  const percent = (bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)
  return `${bps} bps (${percent}%)`
}

function rarityLabel(code: string) {
  return t(rarityLabels[code] ?? code)
}

function usageStatusLabel(code?: string) {
  return code ? t(usageStatusLabels[code] ?? code) : ''
}

function resultText(entry: ForgeActivityEntry): string {
  const r = entry.result
  if (!r || typeof r !== 'object') return ''
  return typeof r.narrative === 'string' ? r.narrative : ''
}

function newItemLabel(entry: ForgeActivityEntry): string {
  const r = entry.result
  if (!r || typeof r.new_name !== 'string') return ''
  return r.new_name
}

function canInc(portion: number, balance: number) {
  return phase.value === 'idle' && selectedPortions.value < 2 && portion < 2 && portion < balance && !busy.value
}

function inc(code: string) {
  const row = materialRows.value.find(item => item.code === code)
  if (!row || !canInc(row.portion, row.balance)) return
  portions[code] = row.portion + 1
}
function dec(code: string) {
  const current = portions[code] ?? 0
  if (current <= 0) return
  portions[code] = current - 1
}

async function loadForms() {
  const key = handlerKey.value
  const seq = ++formsSeq
  if (!key) { forms.value = []; outputForm.value = ''; return }
  formsLoading.value = true
  formsError.value = ''
  try {
    const list = await fetchForgeForms(key)
    if (disposed || seq !== formsSeq) return
    forms.value = list
    if (!list.some(form => form.code === outputForm.value)) outputForm.value = list[0]?.code ?? ''
  } catch (error) {
    if (disposed || seq !== formsSeq) return
    formsError.value = msgOf(error)
  } finally {
    if (seq === formsSeq) formsLoading.value = false
  }
}

/** Re-pull all authoritative server reads; never overwrite on rejected reads or stale responses. */
async function refreshAuthoritative(quiet = false) {
  if (disposed || !isLive.value || advId.value === null) return
  // A poll tick skips while a refresh is already running; only an explicit user
  // refresh supersedes an older in-flight request.
  if (refreshInFlight && quiet) return
  refreshAbort?.abort()
  const controller = new AbortController()
  refreshAbort = controller
  refreshInFlight = true
  const signal = controller.signal
  const seq = ++refreshSeq
  const currentBuilding = buildingId.value
  const id = advId.value
  const [pRes, dRes, mRes, aRes] = await Promise.allSettled([
    fetchPlayerState(id, signal),
    currentBuilding !== null ? fetchForgeBuildingDetail(currentBuilding, signal) : Promise.resolve(null),
    fetchForgeMaterials(id, signal),
    fetchForgeActivity(signal),
  ])
  refreshInFlight = false
  if (disposed || signal.aborted || seq !== refreshSeq) return
  if (pRes.status === 'fulfilled') {
    player.value = pRes.value
    fetchPlayerWallet(pRes.value).then(w => { if (!disposed) wallet.value = w }).catch(() => { if (!disposed) wallet.value = null })
  } else if (!quiet) {
    wallet.value = null
  }
  if (dRes.status === 'fulfilled') detail.value = dRes.value
  if (mRes.status === 'fulfilled') materials.value = mRes.value
  if (aRes.status === 'fulfilled') activity.value = aRes.value

  const firstRejected = [dRes, mRes, aRes, pRes].find(item => item.status === 'rejected') as PromiseRejectedResult | undefined
  if (firstRejected && (!quiet || dRes.status === 'rejected')) errorText.value = msgOf(firstRejected.reason)
  else if (!firstRejected) errorText.value = ''
}

async function selectFacilityByKey(key: string) {
  if (initialized && selectedKey.value === key && detail.value !== null) return
  selectedKey.value = key
  detail.value = null
  lastDecision.value = null
  lastStart.value = null
  actionError.value = ''
  errorText.value = ''
  precheckText.value = ''
  if (!initialized) return
  await Promise.all([loadForms(), refreshAuthoritative()])
}

async function loadInitial() {
  loading.value = true
  loadError.value = ''
  initialized = false
  selectedKey.value = ''
  try {
    if (!isSignedIn.value || guest.value || !isLive.value) return
    advId.value = await ensureMainAdventurer()
    if (!advId.value || disposed) return
    facilities.value = await fetchForgeBuildings()
    if (disposed) return
    const pillIdx = facilities.value.findIndex(f => forgeHandlerOf(f) === 'pill_furnace' && isForgeFacilityAvailable(f))
    const anyIdx = facilities.value.findIndex(f => isForgeFacilityAvailable(f))
    const initialIdx = props.initialBuildingId !== null ? facilities.value.findIndex(f => f.id === props.initialBuildingId) : -1
    const idx = initialIdx >= 0 ? initialIdx : (pillIdx >= 0 ? pillIdx : (anyIdx >= 0 ? anyIdx : 0))
    initialized = true
    if (facilities.value.length && idx >= 0 && idx < facilities.value.length) {
      selectedKey.value = facilityKey(facilities.value[idx], idx)
      await Promise.all([loadForms(), refreshAuthoritative()])
    }
  } catch (error) {
    loadError.value = msgOf(error)
  } finally {
    loading.value = false
  }
}

async function runPrecheck() {
  if (!handlerKey.value || advId.value === null || busy.value) return
  actionError.value = ''
  precheckText.value = ''
  try {
    const res = await previewForgeCraft(handlerKey.value, { adventurerId: advId.value, outputForm: outputForm.value, materialRefs: materialRefs.value })
    const form = res.form && typeof res.form === 'object' ? (res.form as Record<string, unknown>).label : undefined
    precheckText.value = `${t('Server precheck passed')}${typeof form === 'string' ? ` · ${form}` : ''}`
  } catch (error) {
    actionError.value = msgOf(error)
  }
}

async function submitStart() {
  if (!canStartForm.value || buildingId.value === null || advId.value === null) return
  busy.value = true
  actionError.value = ''
  lastDecision.value = null
  lastStart.value = null
  try {
    const receipt = await startForgeUsage(buildingId.value, {
      adventurerId: advId.value, outputForm: outputForm.value, materialRefs: materialRefs.value,
    })
    lastStart.value = receipt
    for (const key of Object.keys(portions)) delete portions[key]
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    // Write-then-refetch: authoritative session, wallet, materials and activity.
    await refreshAuthoritative(true).catch(() => {})
    busy.value = false
  }
}

async function submitDecision(decision: 'accept' | 'abandon') {
  const p = proposal.value
  if (!p || deciding.value || !isLive.value || buildingId.value === null) return
  deciding.value = true
  actionError.value = ''
  lastDecision.value = null
  try {
    const receipt = await decideForgeProposal(buildingId.value, {
      usageSessionId: p.usage_session_id, proposalHash: p.proposal_hash, decision,
    })
    lastDecision.value = receipt
    if (receipt.status === 'system_error' && receipt.error) actionError.value = receipt.error
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    await refreshAuthoritative(true).catch(() => {})
    deciding.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close')
}
function onVisibility() {
  if (document.visibilityState === 'visible') void refreshAuthoritative(true)
}

onMounted(() => {
  if (document.pointerLockElement) document.exitPointerLock()
  void loadInitial()
  pollTimer = window.setInterval(() => {
    if (document.visibilityState !== 'hidden' && isLive.value) void refreshAuthoritative(true)
  }, 15_000)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  disposed = true
  if (pollTimer !== undefined) window.clearInterval(pollTimer)
  refreshAbort?.abort()
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="forge-overlay" @click.self="emit('close')">
      <section class="forge-dialog panel" data-forge-panel :data-phase="phase" :data-activity-count="relatedActivity.length" :data-player-status="player?.status || ''" role="dialog" aria-modal="true" :aria-label="t('Two-stage forge proposal')">
        <header class="forge-head">
          <div>
            <p class="eyebrow">{{ t('Server proposal · explicit choice') }}</p>
            <h2>{{ t('Alchemy & Furnace Workshop') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-forge-proposal" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>

        <div class="forge-body">
          <div v-if="loading" class="forge-state" data-forge-state="loading">{{ t('Loading workshop state…') }}</div>
          <div v-else-if="!isSignedIn || guest || !isLive" class="forge-state" data-forge-state="offline">{{ t('Sign in with a live connection to use the workshop.') }}</div>
          <div v-else-if="loadError" class="forge-error" data-forge-state="error" role="alert">
            <p class="server-error">{{ loadError }}</p>
            <button type="button" class="forge-btn" data-action="forge-reload-initial" @click="loadInitial">{{ t('Retry') }}</button>
          </div>
          <template v-else>
            <div v-if="facilities.length" class="facility-bar">
              <label class="field-label">{{ t('Workshop') }}
                <select :value="selectedKey" data-action="forge-facility-select" @change="selectFacilityByKey(($event.target as HTMLSelectElement).value)">
                  <option v-for="(f, i) in facilities" :key="facilityKey(f, i)" :value="facilityKey(f, i)">
                    {{ f.template.name }} · {{ forgeHandlerOf(f) }}{{ isForgeFacilityAvailable(f) ? '' : ' (' + t('Not open yet') + ')' }}
                  </option>
                </select>
              </label>
            </div>

            <div v-if="!facilities.length" class="forge-empty" data-forge-state="empty">
              <p>{{ t('Not open yet') }}</p>
            </div>
            <template v-else-if="selectedFacility">
              <section v-if="phase === 'disabled'" class="desk-card" data-forge-state="disabled">
                <h3>{{ selectedFacility.template.name }}</h3>
                <p class="muted">{{ t('Not open yet') }} · {{ selectedFacility.status }}</p>
              </section>

              <template v-else>
                <section class="meta-grid" data-section="forge-server-meta">
                  <div><span>{{ t('Character') }}</span><strong>{{ player?.name || advId }}</strong><em>{{ player?.status || '—' }}</em></div>
                  <div><span>{{ t('Wallet & stamina') }}</span><strong>{{ t('Copper') }} {{ wallet?.gold ?? player?.gold ?? '—' }}</strong><em>{{ t('Stamina') }} {{ player?.stamina ?? '—' }}</em></div>
                  <div><span>{{ t('Server cost') }}</span><strong>{{ t('Fee') }} {{ settlement.gold_cost ?? '—' }}</strong><em>{{ t('Stamina cost') }} {{ settlement.usage_stamina_cost ?? '—' }}</em></div>
                  <div><span>{{ t('Usage & cooldown') }}</span><strong>{{ settlement.usage_duration_minutes ?? '—' }} min · {{ todayCountLabel }}</strong><em v-if="detail?.cooldown_available_at">{{ detail.cooldown_available_at }}</em><em v-else>{{ t('No server cooldown timestamp') }}</em></div>
                </section>

                <div class="toolbar">
                  <button type="button" class="ghost-btn" data-action="forge-refresh-state" :disabled="busy || deciding" @click="refreshAuthoritative(false)">{{ t('Refresh') }}</button>
                  <span class="micro">{{ t('Auto-refresh every 15s from server') }}</span>
                </div>

                <div v-if="errorText" class="forge-error compact" role="status">{{ errorText }}</div>
                <div v-if="actionError" class="forge-error compact" data-forge-error role="alert">{{ actionError }}</div>
                <p v-if="lastStart" class="ok-note" data-last-use-start>
                  {{ t('Use-start accepted by server') }} · {{ t('Duration (min)') }} {{ lastStart.usage_duration_minutes }} · {{ t('Stamina cost') }} {{ lastStart.stamina_cost }}
                </p>

                <section v-if="phase === 'idle'" class="desk-card" data-section="forge-inputs">
                  <div class="row-between">
                    <h3>{{ t('Create · two material portions') }}</h3>
                    <span class="pill" data-field="forge-portion-total">{{ tp('Portions {n}/2', { n: selectedPortions }) }}</span>
                  </div>
                  <p class="hint">{{ t('Invested materials stay untouched until the server proposal is accepted. Server checks rules and form compatibility.') }}</p>

                  <div v-if="!materials" class="muted">{{ t('Loading material ledger…') }}</div>
                  <div v-else-if="!materialRows.length" class="muted" data-forge-materials-empty>{{ t('No usable base materials in this character’s material ledger.') }}</div>
                  <ul v-else class="material-list">
                    <li v-for="row in materialRows" :key="row.code" class="material-row" :data-material-row="row.code">
                      <div class="material-info">
                        <strong>{{ row.name }}</strong>
                        <small>{{ row.code }} · {{ t('Balance') }} {{ row.balance }}<template v-if="row.family"> · {{ row.family }}</template></small>
                        <small v-if="row.props.length">{{ row.props.join(' · ') }}</small>
                      </div>
                      <div class="stepper">
                        <button type="button" data-action="forge-material-dec" :data-material-code="row.code" :disabled="row.portion <= 0 || busy" :aria-label="t('Decrease material')" @click="dec(row.code)">−</button>
                        <b>{{ row.portion }}</b>
                        <button type="button" data-action="forge-material-inc" :data-material-code="row.code" :disabled="!canInc(row.portion, row.balance)" :aria-label="t('Increase material')" @click="inc(row.code)">+</button>
                      </div>
                    </li>
                  </ul>

                  <label class="field-label">{{ t('Output form') }}
                    <select v-model="outputForm" data-action="forge-output-form" :disabled="formsLoading || !forms.length || busy">
                      <option v-if="!forms.length" value="">{{ formsLoading ? t('Loading forms…') : t('No output forms returned') }}</option>
                      <option v-for="form in forms" :key="form.code" :value="form.code">{{ form.label }} · {{ form.code }}</option>
                    </select>
                  </label>
                  <p v-if="formsError" class="forge-error compact" role="alert">{{ formsError }}</p>
                  <p v-if="selectedFormDesc" class="hint">{{ selectedFormDesc }}</p>
                  <p class="hint">{{ t('Precheck is a read-only server validation and never consumes materials.') }}</p>

                  <div class="desk-actions two-col">
                    <button type="button" class="forge-btn" data-action="forge-preview-craft" :disabled="busy || selectedPortions !== 2 || !outputForm" @click="runPrecheck">{{ t('Server precheck') }}</button>
                    <button type="button" class="forge-btn primary" data-action="forge-use-start" :disabled="!canStartForm" @click="submitStart">{{ busy ? t('Submitting…') : t('Invest and start') }}</button>
                  </div>
                  <p v-if="precheckText" class="ok-note" data-precheck-result>{{ precheckText }}</p>
                </section>

                <section v-else-if="phase === 'working'" class="desk-card" data-section="forge-waiting" data-forge-state="working">
                  <h3>{{ t('Server is handling this session') }}</h3>
                  <p class="hint">{{ t('Deterministic proposal generation or execution after acceptance runs on the server. Keep this panel open to watch authoritative status; nothing is auto-confirmed for you.') }}</p>
                  <p class="muted">{{ t('Character server status') }}: <code>{{ player?.status }}</code></p>
                </section>

                <section v-else-if="proposal" class="desk-card proposal-card" data-action="forge-proposal-card" data-forge-state="awaiting_choice" :data-proposal-hash="proposal.proposal_hash">
                  <p class="eyebrow">{{ t('Deterministic server proposal') }}</p>
                  <h3>{{ proposal.direction?.label || t('Proposal preview') }}</h3>
                  <p v-if="proposal.direction?.summary" class="hint">{{ proposal.direction.summary }}</p>

                  <dl class="kv">
                    <div><dt>{{ t('Expected rarity tier') }}</dt><dd data-field="proposal-rarity">{{ (proposal.direction?.expected_rarity ?? []).map(rarityLabel).join(' / ') || '—' }}</dd></div>
                    <div><dt>{{ t('Success rate (server)') }}</dt><dd data-field="proposal-rate" :data-bps="proposal.success_chance_bps">{{ bpsText(proposal.success_chance_bps) }}</dd></div>
                    <div><dt>{{ t('Failure loss (server policy)') }}</dt><dd data-field="proposal-loss">
                      {{ t('Consumed slots') }}: {{ proposal.loss_policy.consumed_slots?.join(', ') ?? '—' }}
                      · {{ t('Service fee refund bps') }}: {{ proposal.loss_policy.service_fee_refund_bps ?? '—' }}
                      · {{ t('Subject max condition delta') }}: {{ proposal.loss_policy.subject_max_condition_delta ?? '—' }}
                      · {{ t('Auxiliary consumed flag') }}: {{ String(proposal.loss_policy.consume_auxiliary_materials) }}
                    </dd></div>
                    <div><dt>{{ t('Choice deadline (server)') }}</dt><dd data-field="proposal-deadline"><time :datetime="proposal.expires_at || undefined">{{ proposal.expires_at || '—' }}</time></dd></div>
                    <div><dt>{{ t('Session & hash') }}</dt><dd class="mono">{{ proposal.usage_session_id }}<br>{{ proposal.proposal_hash }}</dd></div>
                  </dl>

                  <p v-if="proposal.compatibility" class="hint">{{ t('Compatibility') }}: {{ proposal.compatibility }}</p>
                  <p v-if="proposal.risk_factors.length" class="hint">{{ t('Risk factors') }}: {{ proposal.risk_factors.map(r => t(riskLabels[r] ?? r)).join(' · ') }}</p>
                  <p v-if="proposal.preserve_items !== undefined" class="micro">{{ t('Preserve items flag') }}: {{ String(proposal.preserve_items) }}</p>
                  <p v-if="proposal.direction?.possible_tradeoff" class="hint">{{ proposal.direction.possible_tradeoff }}</p>
                  <p v-if="proposal.failure_narrative" class="warn-note">{{ proposal.failure_narrative }}</p>
                  <p v-if="proposal.feasible === false" class="warn-note">{{ t('Server marked this proposal infeasible. Accept is disabled; only abandon is offered.') }}</p>
                  <p v-if="proposal.failure_reason" class="warn-note">{{ proposal.failure_reason }}</p>

                  <p class="abandon-rule">{{ t('Server rule: abandoning preserves undeducted inputs but does not refund service fee, cooldown, or daily usage count. Timeout follows server recovery rules.') }}</p>
                  <div class="desk-actions two-col decision-actions">
                    <button type="button" class="forge-btn primary" data-action="forge-decision-accept" :disabled="deciding || proposal.feasible !== true || !isLive" @click="submitDecision('accept')">{{ deciding ? t('Submitting…') : t('Accept proposal & roll') }}</button>
                    <button type="button" class="forge-btn danger" data-action="forge-decision-abandon" :disabled="deciding || !isLive" @click="submitDecision('abandon')">{{ deciding ? t('Submitting…') : t('Abandon proposal') }}</button>
                  </div>
                </section>
              </template>
            </template>

            <section v-if="lastDecision" class="desk-card receipt-card" data-action="forge-decision-result" :data-status="lastDecision.status">
              <p class="eyebrow">{{ t('Decision receipt (server)') }}</p>
              <h3>{{ lastDecision.status }}</h3>
              <p v-if="lastDecision.narrative" class="server-copy" data-server-content="narrative">{{ lastDecision.narrative }}</p>
              <p v-if="lastDecision.error" class="warn-note">{{ lastDecision.error }}</p>
              <p v-if="lastDecision.refund" class="hint">{{ t('Server refund fields') }}: {{ JSON.stringify(lastDecision.refund) }}</p>
              <p v-if="lastDecision.consumed_item_names?.length" class="hint">{{ lastDecision.consumed_item_names.join(' · ') }}</p>
              <p v-if="lastDecision.roll" class="hint">{{ t('Server roll record') }}: {{ JSON.stringify(lastDecision.roll) }}</p>
            </section>

            <section v-if="relatedActivity.length" class="activity-block" data-section="forge-activity">
              <h4>{{ t('Authoritative workshop history') }}</h4>
              <article v-for="entry in relatedActivity" :key="entry.id" class="desk-card activity-card" data-action="forge-activity-item" :data-usage-status="entry.usage_status" :data-activity-id="entry.id">
                <div class="row-between">
                  <strong>{{ entry.building_name || '—' }}</strong>
                  <span class="pill">{{ usageStatusLabel(entry.usage_status) }} · {{ entry.usage_status }}</span>
                </div>
                <p v-if="newItemLabel(entry)" class="item-line">{{ newItemLabel(entry) }}</p>
                <p v-if="resultText(entry)" class="server-copy" data-server-content="activity-narrative">{{ resultText(entry) }}</p>
                <p v-if="entry.refund" class="hint">{{ t('Server refund fields') }}: {{ JSON.stringify(entry.refund) }}</p>
                <p v-if="entry.created_at" class="micro">{{ entry.created_at }}</p>
              </article>
            </section>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.forge-overlay { position: fixed; inset: 0; z-index: 1700; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.forge-dialog { width: min(600px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.forge-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 16px 18px 10px; flex: none; }
.forge-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-paper); letter-spacing: .04em; }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .14em; color: var(--ink-gold); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.forge-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.forge-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.forge-empty { padding: 22px 12px; text-align: center; color: var(--ink-gold); }
.facility-bar { margin: 4px 0 10px; }
.field-label { display: grid; gap: 5px; margin: 8px 0; font-size: 11px; color: var(--ink-muted); }
.field-label select { width: 100%; min-width: 0; min-height: 38px; padding: 6px 8px; border: 1px solid rgba(143, 160, 168, .32); border-radius: 6px; background: #111a1f; color: var(--ink-paper); font: inherit; font-size: 13px; }
.desk-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .24); border-radius: 10px; background: rgba(10, 15, 19, .42); min-width: 0; }
.desk-card h3 { margin: 0 0 6px; font-size: 15px; font-weight: 500; color: var(--ink-paper); }
.desk-card h4 { margin: 0 0 6px; font-size: 13px; font-weight: 500; color: var(--ink-gold); }
.meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin: 8px 0; }
.meta-grid > div { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 2px; font-size: 11px; }
.meta-grid span { color: var(--ink-muted); font-size: 10.5px; }
.meta-grid strong { color: var(--ink-gold); font-weight: 500; overflow-wrap: anywhere; }
.meta-grid em { font-style: normal; color: var(--ink-muted); font-size: 10.5px; overflow-wrap: anywhere; }
.toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.ghost-btn { min-height: 34px; padding: 5px 12px; border: 1px solid rgba(216, 171, 90, .38); border-radius: 7px; background: rgba(216, 171, 90, .08); color: var(--ink-gold); font-size: 12px; }
.micro, .muted { font-size: 11px; color: var(--ink-muted); line-height: 1.55; }
.hint { margin: 5px 0; font-size: 11.5px; line-height: 1.6; color: rgba(232, 226, 212, .8); overflow-wrap: anywhere; }
.material-list { list-style: none; margin: 8px 0; padding: 0; display: grid; gap: 6px; }
.material-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .2); border-radius: 8px; background: rgba(10, 15, 19, .4); min-width: 0; }
.material-info { min-width: 0; display: grid; gap: 2px; font-size: 12px; overflow-wrap: anywhere; }
.material-info strong { font-weight: 500; color: var(--ink-paper); }
.material-info small { font-size: 10.5px; color: var(--ink-muted); }
.stepper { flex: none; display: flex; align-items: center; gap: 7px; }
.stepper button { width: 32px; height: 32px; border-radius: 6px; border: 1px solid rgba(216, 171, 90, .4); background: rgba(216, 171, 90, .12); color: var(--ink-gold); font-size: 16px; }
.stepper button:disabled { opacity: .4; }
.stepper b { min-width: 16px; text-align: center; color: var(--ink-gold); font-size: 13px; }
.desk-actions { display: grid; gap: 8px; margin-top: 10px; }
.two-col { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.forge-btn { width: 100%; min-height: 42px; padding: 8px 10px; border: 1px solid rgba(216, 171, 90, .5); border-radius: 8px; background: rgba(216, 171, 90, .12); color: var(--ink-gold); font-size: 12.5px; line-height: 1.4; overflow-wrap: anywhere; }
.forge-btn:disabled { opacity: .45; cursor: default; }
.forge-btn.primary { background: var(--ink-gold); color: #21190e; border-color: var(--ink-gold); font-weight: 600; }
.forge-btn.danger { border-color: rgba(192, 86, 63, .65); color: #f0b8a8; background: rgba(192, 86, 63, .14); }
.forge-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.forge-error.compact { margin: 8px 0; overflow-wrap: anywhere; }
.server-error { margin: 0 0 10px; overflow-wrap: anywhere; }
.ok-note { margin: 8px 0 0; font-size: 11.5px; color: var(--ink-jade); overflow-wrap: anywhere; }
.row-between { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10.5px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; }
.kv { margin: 8px 0 0; display: grid; gap: 7px; }
.kv > div { display: grid; grid-template-columns: 128px minmax(0, 1fr); gap: 8px; font-size: 11.5px; line-height: 1.55; }
.kv dt { color: var(--ink-muted); }
.kv dd { margin: 0; color: var(--ink-paper); overflow-wrap: anywhere; }
.mono { font-family: ui-monospace, monospace; font-size: 10px; color: var(--ink-muted) !important; }
.warn-note { margin: 6px 0 0; font-size: 11px; color: #e79b88; line-height: 1.55; overflow-wrap: anywhere; }
.abandon-rule { margin: 10px 0 0; padding: 8px 9px; border-left: 2px solid var(--ink-gold); background: rgba(216, 171, 90, .07); font-size: 11px; line-height: 1.6; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.receipt-card { border-color: rgba(95, 174, 154, .4); }
.server-copy { margin: 6px 0; font-size: 12px; color: var(--ink-jade); line-height: 1.65; overflow-wrap: anywhere; }
.activity-block { margin-top: 12px; }
.activity-card { margin: 7px 0; }
.activity-card strong { font-size: 12.5px; font-weight: 500; }
.item-line { margin: 6px 0 0; font-size: 13px; color: var(--ink-gold); }
@media (max-width: 720px) {
  .forge-overlay { padding: 8px; align-items: stretch; }
  .forge-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .forge-head { padding: 12px 13px 8px; }
  .forge-head h2 { font-size: 17px; }
  .forge-body { padding: 2px 12px 14px; }
  .two-col { grid-template-columns: 1fr; }
  .kv > div { grid-template-columns: 1fr; gap: 2px; }
  .meta-grid { grid-template-columns: 1fr; }
  .stepper button { width: 38px; height: 38px; }
}
</style>

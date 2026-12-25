<script setup lang="ts">
import { t, locale } from '../data/i18n'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  fetchJournalDetail, fetchJournalPage,
  type JournalAssets, type JournalPage, type JournalStatus, type JournalSummary,
} from '../api/journal'
import { journeyText, markJourneyRead } from '../data/journey'
import { journalParty, validId } from '../api/journal'
import { openProfile, openPost } from '../data/folio'
import { socialReady } from '../data/social-store'

const props = defineProps<{ adventurerId: number; initialLogId?: number }>()
const emit = defineEmits<{ explore: []; inventory: [] }>()

const header = ref<HTMLElement>()
const page = shallowRef<JournalPage>()
const selectedId = ref<number>()
const detail = shallowRef<Awaited<ReturnType<typeof fetchJournalDetail>>>()
const loading = ref(false)
const error = ref('')
const hint = ref<number>()
let pageNumber = 1
let request: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined

const labels: Record<JournalStatus, string> = {
  generating: 'Preparing', in_progress: 'In progress', completed: 'Completed', failed: 'Failed',
}
const active = (row?: JournalSummary) => row?.status === 'generating' || row?.status === 'in_progress'
const updating = computed(() => selectedId.value ? active(detail.value) : page.value?.items.some(active))
const terminal = (row: JournalSummary) => row.status === 'completed' || row.status === 'failed'
const settlement = computed(() => detail.value?.settlement)
const party = computed(() => detail.value ? journalParty(detail.value, props.adventurerId) : [])
const hasCompanions = computed(() => party.value.some(member => member.id !== props.adventurerId))
const members = computed(() => {
  const names = detail.value?.members?.filter(name => typeof name === 'string' && name.trim())
  if (names?.length) return names
  return (detail.value?.full_log?.member_updates ?? []).map(member => member?.name)
    .filter(name => typeof name === 'string' && name.trim())
})
const notices = computed(() => detail.value?.run_notices ?? detail.value?.full_log?.run_notices ?? [])
const summary = computed(() => journeyText(detail.value?.full_log, 'summary') || journeyText(detail.value, 'result_summary'))
const events = computed(() => (detail.value?.full_log?.events ?? [])
  .map(event => typeof event === 'string' ? event : journeyText(event, 'text') || journeyText(event, 'content') || journeyText(event, 'summary'))
  .filter(line => typeof line === 'string' && line.trim()))

function stop() {
  request?.abort()
  clearTimeout(timer)
}

function scheduleRefresh() {
  timer = setTimeout(() => {
    if (typeof document !== 'undefined' && document.hidden) scheduleRefresh()
    else void load()
  }, 12_000)
}

async function load() {
  stop()
  request = new AbortController()
  const { signal } = request
  const adventurerId = props.adventurerId
  loading.value = true
  error.value = ''
  try {
    if (!selectedId.value) {
      const result = await fetchJournalPage(adventurerId, pageNumber, signal)
      if (signal.aborted || props.adventurerId !== adventurerId) return
      page.value = result
      // A hint can be stale after a character switch. Resolve it only on a verified page.
      if (hint.value && result.items.some(row => row.id === hint.value)) {
        selectedId.value = hint.value
        hint.value = undefined
      }
    }
    if (selectedId.value && page.value?.adventurerId === adventurerId) {
      const result = await fetchJournalDetail(page.value, selectedId.value, signal)
      if (signal.aborted || props.adventurerId !== adventurerId || result.id !== selectedId.value) return
      detail.value = result
      if (terminal(result)) markJourneyRead(adventurerId, result.id)
    }
  } catch (cause) {
    if (!signal.aborted) error.value = cause instanceof Error ? cause.message : 'Unable to load your journal.'
  } finally {
    if (!signal.aborted) {
      loading.value = false
      if (!error.value && updating.value) scheduleRefresh()
    }
  }
}

function navigate(number: number, logId?: number) {
  if (number !== pageNumber) page.value = undefined
  pageNumber = number
  if (logId) hint.value = undefined
  selectedId.value = logId
  detail.value = undefined
  void load()
  void nextTick(() => header.value?.scrollIntoView?.({ block: 'nearest' }))
}

watch([() => props.adventurerId, () => props.initialLogId], ([id, initial], previous) => {
  // Consuming a notification can clear its hint. Keep the open article on screen.
  if (previous?.[0] === id && initial == null) return
  page.value = undefined
  hint.value = initial && Number.isSafeInteger(initial) && initial > 0 ? initial : undefined
  navigate(1)
}, { immediate: true })
onBeforeUnmount(stop)

function title(row: JournalSummary) {
  return journeyText(row, 'temporary_location_name') || journeyText(row, 'target_dungeon') || row.party_name || t('Expedition') + ' #' + row.id
}

function metadata(row: JournalSummary) {
  const date = row.created_at && new Date(row.created_at)
  const time = date && Number.isFinite(date.getTime())
    ? date.toLocaleString(locale.value === 'zh' ? 'zh-CN' : 'en', { dateStyle: 'medium', timeStyle: 'short' }) : row.created_at
  return [row.party_name !== title(row) && row.party_name, time].filter(Boolean).join(' · ')
}

function assetNames(assets?: JournalAssets) {
  if (!assets) return []
  if (!Array.isArray(assets)) return Object.keys(assets)
  return assets.map(item => typeof item === 'string' ? item : item?.name).filter(Boolean)
}

const changes = computed(() => {
  const member = settlement.value
  const rows: { label: string; value: string }[] = []
  if (!member) return rows
  function add(label: string, value?: string) {
    if (value) rows.push({ label, value })
  }
  function delta(label: string, amount?: number) {
    if (amount != null) add(label, amount > 0 ? `+${amount}` : String(amount))
  }
  if (member.is_dead != null) add('Outcome', member.is_dead ? t('Fallen') : t('Returned'))
  if (member.remaining_hp != null) add('HP', member.max_hp != null ? `${member.remaining_hp} / ${member.max_hp}` : String(member.remaining_hp))
  delta('HP change', member.hp_change)
  delta('Spirit stones', member.spirit_stone_change)
  delta('Copper', member.gold_change)
  if (member.score != null) add('Score', String(member.score))
  if (member.strength_increase) delta('Strength', member.strength_increase)
  if (member.agility_increase) delta('Agility', member.agility_increase)
  if (member.intelligence_increase) delta('Intelligence', member.intelligence_increase)
  if (member.luck_increase) delta('Luck', member.luck_increase)
  add('New class', member.new_class)
  add('New traits', assetNames(member.new_traits).join(', '))
  add('New skills', assetNames(member.new_skills).join(', '))
  add('Consumed', assetNames(member.consumed_equipments).join(', '))
  add('Lost', [...assetNames(member.removed_traits), ...assetNames(member.removed_skills)].join(', '))
  add('Updated', [...member.modified_traits ?? [], ...member.modified_skills ?? [], ...member.modified_equipments ?? []].join(', '))
  return rows
})
</script>

<template>
  <div class="journal" :aria-busy="loading">
    <header ref="header" class="bar">
      <button v-if="selectedId" type="button" data-action="journal-back-list" @click="navigate(pageNumber)">{{ t('← All records') }}</button>
      <span v-else class="caption">{{ t('Personal records') }}</span>
      <button type="button" data-action="journal-refresh" :disabled="loading" @click="load">{{ t('Refresh') }}</button>
    </header>
    <p v-if="updating && !error" class="muted" role="status">{{ t('New entries update automatically. You can close the journal while you wait.') }}</p>
    <div v-if="error" class="state" role="alert">
      <h3>{{ selectedId ? t('Could not open this entry') : t('Could not load your journal') }}</h3>
      <p class="warning">{{ t(error) }}</p>
      <button type="button" :data-action="selectedId ? 'journal-retry-detail' : 'journal-retry-list'" @click="load">{{ t('Retry') }}</button>
    </div>
    <div v-else-if="!selectedId && page" data-action="journal-list" :data-page="page.page">
      <p v-if="hint" class="muted">{{ t('That entry is not on this page. Refresh or check older records.') }}</p>
      <ol v-if="page.items.length" class="records">
        <li v-for="row in page.items" :key="row.id">
          <button type="button" class="record" data-action="journal-open-log" :data-log-id="row.id" @click="navigate(pageNumber, row.id)">
            <span class="bar">
              <strong>{{ title(row) }}</strong>
              <span class="status" :data-status="row.status">{{ t(labels[row.status] || row.status) }}</span>
            </span>
            <span class="muted">{{ metadata(row) }}</span>
            <span v-if="journeyText(row, 'result_summary')" class="excerpt">{{ journeyText(row, 'result_summary') }}</span>
          </button>
        </li>
      </ol>
      <div v-else-if="page.page === 1 && !page.has_next" class="state">
        <h3>{{ t('No entries yet') }}</h3>
        <p>{{ t('If you’ve signed up, check back after departure. Your first entry will appear here.') }}</p>
        <button type="button" data-action="journal-explore" @click="emit('explore')">{{ t('Find companions') }}</button>
      </div>
      <p v-else class="muted">{{ t('No records on this page.') }}</p>
      <nav v-if="page.page > 1 || page.has_next" class="bar" :aria-label="t('Journal pages')">
        <button type="button" data-action="journal-page-prev" :disabled="page.page <= 1 || loading" @click="navigate(pageNumber - 1)">{{ t('Previous') }}</button>
        <span>{{ t('Page') }} {{ page.page }}</span>
        <button type="button" data-action="journal-page-next" :disabled="!page.has_next || loading" @click="navigate(pageNumber + 1)">{{ t('Next') }}</button>
      </nav>
    </div>
    <article v-else-if="detail" data-action="journal-detail" :data-log-id="detail.id">
      <div class="bar">
        <h3>{{ title(detail) }}</h3>
        <span class="status" :data-status="detail.status">{{ t(labels[detail.status] || detail.status) }}</span>
      </div>
      <p class="muted">{{ metadata(detail) }}</p>
      <div v-if="hasCompanions" class="party" data-action="journal-members">
        <span class="caption">{{ t('On the road with') }}</span>
        <template v-for="member in party" :key="member.id">
          <button v-if="member.id !== adventurerId" class="peer" data-action="journal-peer" :data-adventurer-id="member.id"
            @click="openProfile(member.id, detail)">{{ member.name }} ↗</button>
        </template>
        <p v-if="members.length > party.length" class="muted">{{ members.join(' · ') }}</p>
      </div>
      <p v-else-if="members.length" class="party" data-action="journal-members"><span class="caption">{{ t('Party') }}</span> {{ members.join(' · ') }}</p>
      <section data-action="journal-story">
        <h4 class="caption">{{ t('Expedition log') }}</h4>
        <p v-for="(line, index) in events" :key="index" class="prose">{{ line }}</p>
        <p v-if="summary && !events.includes(summary)" class="prose">{{ summary }}</p>
        <p v-if="!events.length && !summary" class="muted">
          {{ updating ? t('Waiting for news from the party.') : t('No account of this journey was recorded.') }}
        </p>
        <p v-for="(notice, index) in notices" :key="index" class="notice">{{ journeyText(notice, 'text') }}</p>
      </section>
      <details class="settlement" data-action="journal-settlement">
        <summary class="caption">{{ t('Expedition results') }}</summary>
        <p v-if="updating" class="muted">{{ t('Results will appear when the expedition ends.') }}</p>
        <template v-else-if="settlement">
          <dl v-if="changes.length">
            <div v-for="row in changes" :key="row.label" class="bar"><dt>{{ t(row.label) }}</dt><dd>{{ row.value }}</dd></div>
          </dl>
          <p v-if="settlement.is_dead && journeyText(settlement, 'death_reason')" class="warning">{{ journeyText(settlement, 'death_reason') }}</p>
          <p v-if="settlement.new_equipments && Object.keys(settlement.new_equipments).length" class="caption loot-heading">{{ t('Items gained on this journey') }}</p>
          <div v-for="(item, name) in settlement.new_equipments" :key="name" class="loot">
            <strong>{{ name }} ×{{ item.quantity ?? 1 }}</strong>
            <p v-if="journeyText(item, 'desc')" class="muted">{{ journeyText(item, 'desc') }}</p>
          </div>
          <p v-for="(lost, index) in settlement.discarded_equipments" :key="index" class="warning">{{ journeyText(lost, 'message') || lost.name }}</p>
        </template>
        <p v-else class="muted">{{ t('No results were recorded.') }}</p>
      </details>
      <button v-if="socialReady && validId(detail.thread_id)" class="again" data-action="journal-thread" @click="openPost('party', detail.thread_id)">{{ t('Letters from this party →') }}</button>
      <button v-if="terminal(detail)" type="button" class="again" data-action="journal-inventory" @click="emit('inventory')">{{ t('View current items →') }}</button>
      <button v-if="terminal(detail)" type="button" class="again" data-action="journal-set-out-again" @click="emit('explore')">{{ t('Set out again →') }}</button>
    </article>
    <p v-else class="state" role="status">{{ t('Loading records…') }}</p>
  </div>
</template>

<style scoped>
.journal { min-width: 0; overflow-wrap: anywhere; color: var(--ink-paper); font-size: 14px; line-height: 1.6; }
.bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
header, nav { padding: 6px 0; }
h3, h4, p, dd { margin: 0; }
h3 { font-size: 18px; font-weight: 500; }
.caption { color: var(--ink-gold); text-transform: uppercase; letter-spacing: .12em; font-size: 12px; font-weight: 500; }
.muted, dt { display: block; color: #a8b7bc; font-size: 12px; }
.muted:empty { display: none; }
button { min-height: 40px; padding: 6px 12px; border: 1px solid var(--ink-line); border-radius: 8px; background: rgba(216,171,90,.07); color: var(--ink-gold); font-size: 13px; }
button:disabled { opacity: .48; cursor: default; }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--ink-gold); outline-offset: -2px; }
button:enabled:hover { background: rgba(216,171,90,.13); }
.state { text-align: center; padding: 30px 8px; }
.state p { margin: 6px 0 16px; }
.state button { min-width: 120px; }
.records { list-style: none; padding: 0; margin: 4px 0 10px; }
.records li, section, .settlement { border-top: 1px solid var(--ink-line); }
.record { display: block; width: 100%; border: 0; padding: 13px 3px; background: transparent; color: inherit; text-align: left; line-height: 1.55; }
.record strong { font-size: 15px; }
.status { flex: none; font-size: 12px; color: var(--ink-gold); }
.status[data-status="completed"], .loot strong { color: #8fd6bc; }
.status[data-status="failed"], .warning { color: #ffb39d; }
.excerpt { margin-top: 6px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
article, section, .settlement { margin-top: 14px; padding: 0 2px; }
section { padding-top: 14px; }
.caption, .loot, .notice { margin: 6px 0; }
.party { margin-top: 8px; color: var(--ink-muted); font-size: 13px; }
.party .caption { margin-right: 6px; }
.party .peer { margin: 3px 6px 3px 0; color: #a0dec9; border-color: #84cdb858; background: #1e4b4455; }
.settlement summary { cursor: pointer; padding: 12px 0; }
.again { margin-top: 16px; width: 100%; min-height: 44px; }
.loot-heading { margin-top: 12px; }
.prose, .notice { margin: 10px 0; font-size: 15px; line-height: 1.85; white-space: pre-wrap; }
.notice { padding-left: 10px; border-left: 2px solid var(--ink-jade); font-size: 13px; }
dl { margin: 4px 0 10px; }
dl .bar { align-items: baseline; padding: 4px 0; border-bottom: 1px solid rgba(143,160,168,.12); }
dt { flex: none; }
dd { text-align: right; font-variant-numeric: tabular-nums; }
</style>

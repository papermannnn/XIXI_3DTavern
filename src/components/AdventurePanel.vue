<script setup lang="ts">
import { t, locale } from '../data/i18n'
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { guest } from '../data/auth-store'
import { firstNight, FIRST_NIGHT_OUTCOMES } from '../data/first-night'
import { secondNight, endings, secondNightLabel, secondNightUnlocked } from '../data/second-night'
import { invalidateRoster, isLive, mainAdventurerId, refreshMainAdventurer } from '../data/tavern-store'
import PartyPanel from './PartyPanel.vue'
import { openPost, openProfile } from '../data/folio'
import { validId } from '../api/journal'
import { partyInvitationCount } from '../data/party-store'
import type { WireMainAdventurer } from '../types'
import {
  board, busy as commissionBusy, cancelMine, claimMine, errorText as commissionError,
  message as commissionMessage, mine, openBoard, pollBoard, refreshBoard, resetAdventure,
  serverNotice as commissionServerNotice, takeCommission, tiers,
} from '../data/adventure-store'
import { onBeforeUnmount } from 'vue'
import LivingBriefCard from './LivingBriefCard.vue'
import { livingContextKey } from '../api/living-dungeons'
import { mapKeyForDungeonName } from '../data/living-status'
import { syncBoardLivingBriefs } from '../data/living-brief-store'
import {
  exploreBusy, exploreChoice, exploreDungeons, exploreError, exploreFor, exploreLoading,
  exploreNotice, exploreTickets, leaveQueue, loadExplore, startSolo,
} from '../data/explore-store'
import { journey, journeyText, refreshJourney } from '../data/journey'
const CharacterPanel = defineAsyncComponent(async () => (await import('./CharacterPanel.vue')).default)
const ForgeProposalPanel = defineAsyncComponent(async () => (await import('./ForgeProposalPanel.vue')).default)
const EcosystemScrollPanel = defineAsyncComponent(async () => (await import('./EcosystemScrollPanel.vue')).default)
const ShadowArenaPanel = defineAsyncComponent(async () => (await import('./ShadowArenaPanel.vue')).default)
const TianjiPavilionPanel = defineAsyncComponent(async () => (await import('./TianjiPavilionPanel.vue')).default)
const DyingRescueModal = defineAsyncComponent(async () => (await import('./DyingRescueModal.vue')).default)
const HeartDemonMirrorPanel = defineAsyncComponent(async () => (await import('./HeartDemonMirrorPanel.vue')).default)
const MentorshipPanel = defineAsyncComponent(async () => (await import('./MentorshipPanel.vue')).default)
const LegacyPanel = defineAsyncComponent(async () => (await import('./LegacyPanel.vue')).default)
const CampaignHallPanel = defineAsyncComponent(async () => (await import('./CampaignHallPanel.vue')).default)
const SpecialDungeonsPanel = defineAsyncComponent(async () => (await import('./SpecialDungeonsPanel.vue')).default)
const RebirthSubsidyPanel = defineAsyncComponent(async () => (await import('./RebirthSubsidyPanel.vue')).default)
const BeastGardenPanel = defineAsyncComponent(async () => (await import('./BeastGardenPanel.vue')).default)
const GuildWarPanel = defineAsyncComponent(async () => (await import('./GuildWarPanel.vue')).default)
const SectPanel = defineAsyncComponent(async () => (await import('./SectPanel.vue')).default)
type BackendModal = 'forge' | 'ecosystem' | 'arena' | 'tianji' | 'mirror' | 'mentor' | 'legacy' | 'campaign' | 'special' | 'rebirth' | 'beast' | 'guild' | 'sect'
const backendModal = ref<BackendModal | null>(null)
function openBackendModal(which: BackendModal) {
  backendModal.value = which
  if (document.pointerLockElement) document.exitPointerLock()
}
import { dyingPending, startDyingPolling } from '../data/dying-store'
const dyingOpen = ref(false)
watch(dyingPending, items => { if (items.some(item => item.dying)) dyingOpen.value = true })
import JournalPanel from './JournalPanel.vue'
const PlayerStatusPanel = defineAsyncComponent(async () => (await import('./PlayerStatusPanel.vue')).default)
import type { Commission } from '../api/adventure'
import type { MatchTicket } from '../api/explore'
import { fetchOwnedCharacters, isHistorical, type OwnedCharacter } from '../api/journal-characters'
import { ApiError } from '../api/client'

type DeskTab = 'status' | 'inventory' | 'journal' | 'adventure' | 'commissions' | 'characters' | 'party'
const props = defineProps<{ initialTab?: DeskTab; initialLogId?: number; initialAdventurerId?: number }>()
const emit = defineEmits<{ close: []; tea: []; replay: []; secondNight: []; signin: []; evidence: [] }>()

const tab = ref<DeskTab>(props.initialTab ?? 'adventure')
const tabs: { key: DeskTab; label: string }[] = [
  { key: 'status', label: 'My status' },
  { key: 'inventory', label: 'Items' },
  { key: 'journal', label: 'Journal' },
  { key: 'adventure', label: 'Expedition' },
  { key: 'party', label: 'Parties' },
  { key: 'commissions', label: 'Commissions' },
  { key: 'characters', label: 'Adventurer' },
]
const story = computed(() => firstNight.keepsake ? FIRST_NIGHT_OUTCOMES[firstNight.keepsake] : null)
const followUp = computed(() => secondNight.completed && secondNight.ending && secondNight.sourceChoice === story.value?.id
  ? endings[secondNight.ending] : null)
const guestRecord = computed(() => guest.value && ['status', 'inventory', 'journal'].includes(tab.value))
const roster = ref<WireMainAdventurer | null>(null)
const rosterLoading = ref(true)
const rosterError = ref('')
const ownedCharacters = ref<OwnedCharacter[] | null>(null)
const ownedError = ref('')
const journalChoice = ref<number | null>(null)
const tierTone: Record<string, string> = { junior: 'a', intermediate: 'b', advanced: 'c' }

const advId = computed<number | null>(() => roster.value?.main_adventurer_id ?? roster.value?.candidates?.[0]?.id ?? null)
const currentAdv = computed(() => roster.value?.candidates.find((candidate) => candidate.id === advId.value) ?? null)
// GET /list keeps dead and archived characters. Reading their journals never makes
// them the main adventurer: only roster candidates can set out, trade or take commissions.
const journalCharacters = computed(() => (ownedCharacters.value ?? []).filter(isHistorical))
const defaultJournalCharacter = computed(() => journalCharacters.value.length === 1 ? journalCharacters.value[0].id : null)
const journalCharacterId = computed<number | null>(() => journalChoice.value ?? advId.value ?? defaultJournalCharacter.value)
const journalCharacter = computed(() => ownedCharacters.value?.find(character => character.id === journalCharacterId.value) ?? null)
const missingLetterCharacter = computed(() => {
  const target = props.initialAdventurerId
  return Boolean(ownedCharacters.value && validId(target) && !ownedCharacters.value.some(character => character.id === target))
})
const statusLabels: Record<string, string> = { dead: 'Fallen', archived: 'Archived' }
const statusLabel = (status: string) => t(statusLabels[status] ?? status)
const contribution = computed(() => board.value?.contribution ?? 0)
const slots = computed(() => board.value?.slots ?? { junior: 0, intermediate: 0, advanced: 0 })
const hasOpenCommission = computed(() => tiers.value.some((tier) => tier.items.some((item) => item.can_accept)))
const journalHint = computed(() => journalCharacterId.value === props.initialAdventurerId ? props.initialLogId : undefined)
const activeTicket = computed<MatchTicket | null>(() => exploreFor.value === advId.value ? exploreTickets.value[0] ?? null : null)
const travel = computed(() => exploreFor.value === advId.value ? journey.value : null)
const underway = computed(() => travel.value?.phase === 'generating' || travel.value?.phase === 'in_progress')
const destination = computed(() => exploreDungeons.value.find(item => item.name === exploreChoice.value))
const canStart = computed(() => isLive.value && advId.value !== null && exploreFor.value === advId.value &&
  !!destination.value?.name && !activeTicket.value && !underway.value && !exploreBusy.value && !exploreLoading.value)
const canClaim = computed(() => ['claimable', 'fulfilled', 'completed'].includes(mine.value?.status ?? ''))

let rosterRequest = 0

function ticketStatus(ticket: MatchTicket) {
  if (ticket.status === 'queued') return 'Looking for companions'
  if (ticket.status === 'matched') return 'Your party has formed'
  if (ticket.status === 'forming') return 'Gathering the party'
  return ticket.status
}

const ticketDestination = computed(() => {
  const ticket = activeTicket.value
  return journeyText(ticket, 'matched_party_dungeon') || journeyText(ticket, 'preferred_dungeon') || ticket?.preferred_dungeons?.join(', ')
})
const departure = computed(() => {
  const time = activeTicket.value?.matched_party_departure_time
  if (!time) return ''
  const date = new Date(time)
  return Number.isFinite(date.getTime()) ? date.toLocaleString(locale.value === 'zh' ? 'zh-CN' : 'en', { dateStyle: 'medium', timeStyle: 'short' }) : ''
})
// A solo ticket can list only the applicant, even once the party has formed.
const signedUp = computed(() => (activeTicket.value?.members ?? []).filter(member => member?.name?.trim()))
const inGroup = computed(() => activeTicket.value?.queue_type === 'group')
const mineContextKey = computed(() => livingContextKey(mine.value?.living_context))
const departureMapKey = computed(() => {
  if (activeTicket.value) return mapKeyForDungeonName(board.value, ticketDestination.value || null)
  const option = destination.value as (typeof destination.value & { map_context_key?: string; context_key?: string }) | undefined
  const explicit = option?.map_context_key || option?.context_key
  if (typeof explicit === 'string' && explicit) return explicit
  return mapKeyForDungeonName(board.value, destination.value?.name)
})

function contextKeyOf(item: Commission) {
  return livingContextKey(item.living_context) ?? ''
}

function rewardLabel(reward: Commission['reward_items'][number]) {
  if (typeof reward === 'string') return reward
  return `${reward.name || reward.key || ''} ×${reward.quantity ?? reward.count ?? 1}`
}

let boardPollTimer: number | undefined
function stopBoardPolling() {
  if (boardPollTimer !== undefined) window.clearInterval(boardPollTimer)
  boardPollTimer = undefined
}
function boardPollTick() {
  if (document.visibilityState === 'hidden' || tab.value !== 'commissions' || !isLive.value) return
  void pollBoard().then(() => { if (tab.value === 'commissions') void syncBoardLivingBriefs(board.value, advId.value) })
}
watch([tab, isLive], ([current, live]) => {
  stopBoardPolling()
  if (current === 'commissions' && live) boardPollTimer = window.setInterval(boardPollTick, 15_000)
})
onBeforeUnmount(stopBoardPolling)

async function loadRoster(quiet = false) {
  const request = ++rosterRequest
  if (!quiet) rosterLoading.value = true
  rosterError.value = ''
  if (!isLive.value) {
    if (!quiet) {
      rosterLoading.value = false
      rosterError.value = 'Offline demo data — sign in with a live connection to manage adventurers.'
    }
    return
  }
  const next = await refreshMainAdventurer()
  if (request !== rosterRequest) return
  if (next) roster.value = next
  else rosterError.value = 'Check your connection and try again.'
  if (!quiet) rosterLoading.value = false
}

async function syncActiveTab(force = false) {
  const id = advId.value
  if (!isLive.value || id === null) return
  if (tab.value === 'adventure') {
    if (force || exploreFor.value !== id || !exploreDungeons.value.length) await loadExplore(id)
    else await refreshJourney()
    void openBoard(id).then(() => syncBoardLivingBriefs(board.value, id))
  } else if (tab.value === 'commissions') {
    if (force) resetAdventure()
    await openBoard(id)
    void syncBoardLivingBriefs(board.value, id, force)
  }
}

async function retryRoster() {
  await loadRoster()
  await syncActiveTab(true)
}

async function loadOwnedCharacters() {
  if (!isLive.value || guest.value) return
  try {
    const rows = await fetchOwnedCharacters()
    ownedCharacters.value = rows
    ownedError.value = ''
  } catch (cause) {
    // A runtime build without the owner roster simply has no history picker.
    if (cause instanceof ApiError && cause.status === 404) {
      ownedCharacters.value = null
      ownedError.value = ''
      return
    }
    // Keep the last verified roster; an error must not look like an empty account.
    ownedError.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function chooseJournalCharacter(character: OwnedCharacter) {
  journalChoice.value = character.id === advId.value ? null : character.id
}

// A letter names an adventurer ID. Select it only when this account's own roster proves it.
function applyLetterTarget() {
  const target = props.initialAdventurerId
  const rows = ownedCharacters.value
  if (!rows || !validId(target) || journalChoice.value === target) return
  if (rows.some(character => character.id === target)) journalChoice.value = target === advId.value ? null : target
}

async function onCharacterChanged() {
  const hadAdventurer = advId.value !== null
  journalChoice.value = null
  invalidateRoster()
  resetAdventure()
  await loadRoster(true)
  if (!hadAdventurer && advId.value !== null) {
    tab.value = 'adventure' // The tab watcher loads the first destinations.
    return
  }
  await syncActiveTab(true)
}

async function startExplore() {
  if (!canStart.value || advId.value === null) return
  await startSolo(advId.value)
  await refreshJourney()
}

async function cancelQueue() {
  if (!activeTicket.value) return
  await leaveQueue(activeTicket.value.id)
  await refreshJourney()
}

async function reloadExplore() {
  if (advId.value === null) return
  await loadExplore(advId.value)
  await refreshJourney()
}

function accept(item: Commission) {
  void takeCommission(item)
}

watch(() => props.initialTab, next => { if (next) tab.value = next })
watch(tab, () => {
  if (tab.value === 'journal' && !ownedCharacters.value) void loadOwnedCharacters()
  void syncActiveTab()
})
watch([ownedCharacters, () => roster.value, () => advId.value], () => { applyLetterTarget() }, { immediate: true })
// A main selected while this desk stayed mounted must refresh the local roster even
// after the character panel that issued it unmounted, so Items follows the new main.
watch(mainAdventurerId, next => {
  if (!validId(next) || next === advId.value) return
  journalChoice.value = null
  void loadRoster(true)
})
watch(isLive, (live) => {
  if (live && !guest.value && !roster.value && !rosterLoading.value) void retryRoster()
  if (live && !ownedCharacters.value) void loadOwnedCharacters()
})
onMounted(async () => {
  startDyingPolling()
  if (guest.value) return
  await loadRoster()
  await syncActiveTab(true)
  await loadOwnedCharacters()
})
</script>

<template>
  <aside class="adv-panel panel" data-adventure-desk :data-desk-tab="tab">
    <header class="head">
      <div>
        <p class="eyebrow">{{ guest ? t('Guest · Local story') : currentAdv?.name || t('Fieldbook') }}</p>
        <h2>{{ guest && !guestRecord ? t('Pine Hollow') : t(tabs.find(item => item.key === tab)?.label ?? '') }}</h2>
      </div>
      <div class="head-tools">
        <button type="button" class="proof-link" data-action="open-evidence-desk" @click="emit('evidence')">{{ t('Ledger of proof') }}</button>
        <button class="icon-btn" data-action="close-adventure-desk" :aria-label="t('Close Fieldbook')" @click="emit('close')">✕</button>
      </div>
    </header>

    <section v-if="guest && !guestRecord" class="desk-body guest-note" data-guest-notice>
      <p class="eyebrow">{{ t('A note from Mara') }}</p>
      <template v-if="firstNight.keepsake === 'lin'">
        <h3>{{ t('Where the brass is warm') }}</h3>
        <p>{{ t('Lin found a thread tied around the clapper. My brother wore that colour on his wrist. I’ve left the thread with the tea master.') }}</p>
      </template>
      <template v-else-if="firstNight.keepsake === 'shen'">
        <h3>{{ t('The pine cone opened') }}</h3>
        <p>{{ t('When the frost melted, a seed fell out. It rang against the cup like a tiny bell. I took it to the tea master.') }}</p>
      </template>
      <template v-else>
        <h3>{{ t('The bell beneath Pine Hollow') }}</h3>
        <p>{{ t('My brother is missing. If you can spare a lamp, meet me at the corner table.') }}</p>
      </template>
      <button v-if="firstNight.keepsake" class="wide-btn" data-action="visit-tea" @click="emit('tea')">{{ t('Visit the tea house →') }}</button>
      <button v-if="secondNightUnlocked" class="wide-btn" data-action="open-second-night-mara" @click="emit('secondNight')">{{ t(secondNightLabel) }} →</button>
      <button class="wide-btn" data-action="replay-board" @click="emit('replay')">{{ firstNight.keepsake ? t('Try the other path') : t('Meet Mara') }}</button>
      <p class="dim-note">{{ t('Guest preview · Sign in to find companions or take a commission.') }}</p>
      <button class="wide-btn" data-action="board-signin" @click="emit('signin')">{{ t('Sign in') }}</button>
    </section>

    <template v-else>
      <nav class="desk-tabs" :aria-label="t('Fieldbook sections')">
        <button v-for="item in guest ? tabs.slice(0, 3) : tabs" :key="item.key" type="button" class="desk-tab" :class="{ on: tab === item.key }" :aria-current="tab === item.key ? 'page' : undefined" :data-action="'desk-tab-' + item.key" @click="tab = item.key">{{ t(item.label) }}{{ item.key === 'party' && partyInvitationCount ? ' · ' + partyInvitationCount : '' }}</button>
      </nav>

      <div v-if="guestRecord" class="desk-body guest-record" data-guest-record>
        <p class="eyebrow">{{ t('Prologue · Saved on this device') }}</p>
        <template v-if="story">
          <h3>{{ tab === 'inventory' ? t('Story keepsake') : t(story.reportTitle) }}</h3>
          <p v-if="tab !== 'inventory'">{{ t(story.reportLead) }} {{ t(story.reportBody) }}</p>
          <p class="keepsake">{{ t(story.keepsake) }}</p>
          <p v-if="followUp && tab !== 'inventory'"><strong>{{ t('Second night ·') }} {{ t(followUp.title) }}</strong><br>{{ t(followUp.text) }}</p>
          <p>{{ t('This clue belongs to Mara’s story. No items or rewards were added to an account.') }}</p>
          <button class="wide-btn" data-action="status-second-night" @click="emit('secondNight')">{{ t(secondNightLabel) }} →</button>
        </template>
        <template v-else>
          <h3>{{ t('No keepsake yet') }}</h3>
          <button class="wide-btn" @click="emit('replay')">{{ t('Meet Mara →') }}</button>
        </template>
        <h3>{{ t('Begin your own journey') }}</h3>
        <p>{{ t('Sign in and create a cultivator. Open Expedition to choose a route and find companions. No commission required.') }}</p>
        <p>{{ t('Check My status for party news, Journal for expedition results and Items for what you carry.') }}</p>
        <button class="wide-btn primary-action" data-action="status-signin" @click="emit('signin')">{{ t('Sign in or create a cultivator →') }}</button>
      </div>
      <div v-else-if="rosterLoading" class="desk-state">{{ t('Checking your adventurers…') }}</div>
      <div v-else-if="rosterError || !roster" class="desk-body desk-state" data-desk-pane="roster-error" role="alert">
        <h3>{{ t('We could not load your adventurers.') }}</h3>
        <p>{{ t(rosterError) }}</p>
        <button class="wide-btn" data-action="adventure-roster-retry" @click="retryRoster">{{ t('Retry') }}</button>
      </div>
      <div v-else-if="tab === 'characters'" class="desk-body" data-desk-pane="characters">
        <CharacterPanel :roster="roster" @changed="onCharacterChanged" @explore="tab = 'adventure'" />
      </div>
      <div v-else-if="tab === 'journal'" class="desk-body" data-desk-pane="journal">
        <div v-if="ownedError" class="error-line" role="alert" data-journal-history-error>
          <p>{{ t(ownedError) }}</p>
          <button class="inline-link" data-action="journal-history-retry" @click="loadOwnedCharacters">{{ t('Retry') }}</button>
        </div>
        <p v-if="missingLetterCharacter" class="hint" data-journal-missing-letter>
          {{ t('That letter came from a character this account no longer lists.') }}
        </p>
        <section v-if="journalCharacters.length || (ownedCharacters && ownedCharacters.length > 1)" class="character-picker" data-journal-characters :aria-label="t('Choose a journal')">
          <p class="eyebrow">{{ t('Choose a journal') }}</p>
          <div class="character-choices">
            <button v-for="character in ownedCharacters" :key="character.id" type="button" class="character-choice"
              :class="{ on: character.id === journalCharacterId }" :aria-pressed="character.id === journalCharacterId"
              :data-character-id="character.id" :data-character-status="character.status"
              @click="chooseJournalCharacter(character)">
              {{ character.name }}<span v-if="isHistorical(character)"> · {{ statusLabel(character.status) }}</span>
            </button>
          </div>
          <p v-if="journalCharacterId !== advId && journalCharacter" class="dim-note">
            {{ t('Past records only. {name} can no longer travel, trade, or take commissions.').replace('{name}', () => journalCharacter?.name ?? '') }}
          </p>
        </section>
        <JournalPanel v-if="journalCharacterId" :key="journalCharacterId" :adventurer-id="journalCharacterId"
          :initial-log-id="journalHint" @inventory="tab = 'inventory'" @explore="tab = 'adventure'" />
        <div v-else class="desk-state" data-desk-pane="journal-empty">
          <h3>{{ journalCharacters.length ? t('Choose an old record above.') : t('Your journal starts with an adventurer.') }}</h3>
          <p v-if="journalCharacters.length">{{ t('Fallen and archived characters keep their journals here.') }}</p>
          <p v-else>{{ t('Create a character first. Its records will appear here after the first expedition.') }}</p>
          <button v-if="!journalCharacters.length" class="wide-btn" data-action="journal-create-first" @click="tab = 'characters'">{{ t('Create an adventurer →') }}</button>
        </div>
      </div>
      <div v-else-if="advId === null" class="desk-body desk-state" data-desk-pane="no-character">
        <h3>{{ journalCharacters.length ? t('These travels need a living adventurer.') : t('Every expedition starts with an adventurer.') }}</h3>
        <p v-if="journalCharacters.length">{{ t('Your past entries are still in the Journal. Create a new cultivator to travel, trade or take commissions.') }}</p>
        <p v-else>{{ t('Name your cultivator and choose a starting skill and two pieces of gear.') }}</p>
        <button class="wide-btn" data-action="desk-create-first" @click="tab = 'characters'">{{ t('Create an adventurer →') }}</button>
        <button v-if="journalCharacters.length" class="wide-btn" data-action="desk-open-old-journal" @click="tab = 'journal'">{{ t('Read your old records →') }}</button>
      </div>

      <div v-else-if="tab === 'status' || tab === 'inventory'" class="desk-body" :data-desk-pane="tab" :key="tab">
        <section v-if="tab === 'status' && story" class="story-record" data-story-record>
          <p class="eyebrow">{{ t('Local prologue · Story items only') }}</p>
          <span>{{ t(story.keepsake) }}<template v-if="followUp"> · {{ t(followUp.title) }}</template></span>
          <button class="inline-link" data-action="status-second-night" @click="emit('secondNight')">{{ t(secondNightLabel) }} →</button>
        </section>
        <PlayerStatusPanel :adventurer-id="advId" :section="tab" @journal="tab = 'journal'" @inventory="tab = 'inventory'"
          @explore="tab = 'adventure'" @characters="tab = 'characters'" />
      </div>

      <div v-else-if="tab === 'party'" class="desk-body" data-desk-pane="party">
        <PartyPanel v-if="advId === mainAdventurerId" :key="advId" :adventurer-id="advId" :enabled="isLive"
          @changed="refreshJourney()" @profile="openProfile($event)" @thread="openPost('party', $event)" @journal="tab = 'journal'" />
        <button v-else class="wide-btn" @click="retryRoster">{{ t('Refresh adventurer') }}</button>
      </div>
      <div v-else-if="tab === 'adventure'" class="desk-body" data-desk-pane="adventure">
        <div class="travelling-as">
          <div><p class="eyebrow">{{ t('Travelling as') }}</p><strong>{{ currentAdv?.name || t('Adventurer') }}</strong></div>
          <span v-if="currentAdv?.level != null" class="small-pill">{{ t('Lv.') }} {{ currentAdv.level }}</span>
        </div>
        <div class="backend-entry-bar" data-section="backend-feature-entries">
          <button type="button" class="backend-entry-btn" data-action="open-forge-proposal" @click="openBackendModal('forge')">{{ t('Workshop proposal') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-ecosystem" @click="openBackendModal('ecosystem')">{{ t('Generation scroll') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-arena" @click="openBackendModal('arena')">{{ t('Shadow Arena') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-tianji" @click="openBackendModal('tianji')">{{ t('Tianji Pavilion') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-mirror" @click="openBackendModal('mirror')">{{ t('Heart Demon Mirror') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-mentor" @click="openBackendModal('mentor')">{{ t('Mentorship') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-legacy" @click="openBackendModal('legacy')">{{ t('Dao Legacy') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-campaign" @click="openBackendModal('campaign')">{{ t('Campaign Hall') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-special" @click="openBackendModal('special')">{{ t('Special Dungeons') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-rebirth" @click="openBackendModal('rebirth')">{{ t('Rebirth Subsidy') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-beast-garden" @click="openBackendModal('beast')">{{ t('Spirit Beast Garden') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-guild-war" @click="openBackendModal('guild')">{{ t('Guild War') }}</button>
          <button type="button" class="backend-entry-btn" data-action="open-sect" @click="openBackendModal('sect')">{{ t('Sect') }}</button>
          <button v-if="dyingPending.length" type="button" class="backend-entry-btn" data-action="open-dying" @click="dyingOpen = true">{{ t('Fighting for life') }} · {{ dyingPending.length }}</button>
        </div>
        <div v-if="exploreError" class="error-line" role="alert">{{ t(exploreError) }}</div>
        <div v-if="!activeTicket && travel?.phase === 'checking'" class="hint" role="status" data-action="explore-checking">
          {{ t('Checking for a journal entry. Your sign-up may have ended without a departure.') }}
        </div>
        <div v-else-if="!activeTicket && (travel?.phase === 'completed' || travel?.phase === 'failed')" class="ok-line" role="status">
          {{ t('A new entry is ready in your journal.') }}
        </div>
        <div v-else-if="exploreNotice && !activeTicket && !underway" class="ok-line" role="status">{{ t(exploreNotice) }}</div>

        <section v-if="activeTicket" class="desk-card ticket-card" data-action="explore-ticket" :data-ticket-id="activeTicket.id" :data-status="activeTicket.status">
          <p class="eyebrow">{{ ticketDestination || t('Expedition') }}</p>
          <h3 role="status">{{ t(ticketStatus(activeTicket)) }}</h3>
          <div v-if="signedUp.length" class="hint">{{ t('Signed up:') }}
            <template v-for="(person, index) in signedUp" :key="index">
              <span v-if="index"> · </span>
              <button v-if="validId(person.adventurer_id) && person.adventurer_id !== advId" class="inline-link"
                :data-adventurer-id="person.adventurer_id" @click="openProfile(person.adventurer_id)">{{ person.name }} ↗</button>
              <span v-else>{{ person.name }}</span><span v-if="person.level != null"> {{ t('Lv.') }} {{ person.level }}</span>
            </template>
          </div>
          <button v-if="inGroup" class="wide-btn" data-action="manage-party" @click="tab = 'party'">{{ t('Manage party →') }}</button>
          <template v-if="activeTicket.status === 'matched'">
            <p v-if="activeTicket.matched_party_id != null" class="hint">{{ t('Party #') }}{{ activeTicket.matched_party_id }}</p>
            <p class="hint">{{ departure ? t('Departure:') + ' ' + departure : t('Waiting for departure.') }}</p>
          </template>
          <p v-else-if="activeTicket.queue_position != null" class="hint">{{ t('Queue position:') }} {{ activeTicket.queue_position }}</p>
          <p class="hint">{{ t('You can close this panel or leave the game while you wait. Check your journal for news after departure.') }}</p>
          <button class="wide-btn primary-action" data-action="explore-wait-away" @click="emit('close')">{{ t('Close and keep waiting') }}</button>
          <button v-if="!inGroup && (activeTicket.status === 'queued' || activeTicket.status === 'forming')" class="wide-btn leave-queue" data-action="explore-cancel" :disabled="exploreBusy || !isLive" @click="cancelQueue">{{ t('Leave the queue') }}</button>
          <LivingBriefCard v-if="departureMapKey" :context-key="departureMapKey" :adventurer-id="advId" initial-expanded />
        </section>

        <section v-else-if="underway" class="desk-card" data-action="explore-underway">
          <p v-if="travel?.destination" class="eyebrow">{{ travel.destination }}</p>
          <h3 role="status">{{ travel?.phase === 'generating' ? t('Preparing your expedition') : t('Expedition underway') }}</h3>
          <p class="hint">{{ t('You can close this panel or leave the game. Your journal will be here when you return.') }}</p>
        </section>

        <section v-else class="desk-card" data-section="ordinary-expedition">
          <h3>{{ t('Choose your route') }}</h3>
          <p class="hint">{{ t('Sign up on your own and we’ll look for companions. No commission or contribution required.') }}</p>
          <label class="field-label">{{ t('Destination') }}
            <select data-action="explore-dungeon" v-model="exploreChoice" :disabled="exploreBusy || exploreLoading || !exploreDungeons.length || !isLive">
              <option v-if="!exploreDungeons.length" value="">{{ exploreLoading ? t('Checking routes…') : t('No routes available') }}</option>
              <option v-for="dungeon in exploreDungeons" :key="dungeon.name" :value="dungeon.name">{{ [journeyText(dungeon, 'name'), journeyText(dungeon, 'level_desc')].filter(Boolean).join(' · ') }}</option>
            </select>
          </label>
          <div v-if="destination" class="route-info" aria-live="polite">
            <span v-if="destination.rank != null">{{ t('Risk rank') }} {{ destination.rank }}</span>
            <span v-if="journeyText(destination, 'level_desc')">{{ journeyText(destination, 'level_desc') }}</span>
          </div>
          <p v-if="destination" class="hint">{{ t('Adventurers risk injury or death. Your Journal will tell the tale.') }}</p>
          <p v-else-if="!exploreLoading && !exploreError" class="hint">{{ t('No routes are open for this adventurer. Refresh to check again.') }}</p>
          <LivingBriefCard v-if="departureMapKey && exploreChoice" :context-key="departureMapKey" :adventurer-id="advId" initial-expanded />
          <button class="wide-btn primary-action" data-action="explore-start" :disabled="!canStart" @click="startExplore">{{ exploreBusy ? t('Signing up…') : t('Find companions') }}</button>
        </section>

        <div class="desk-actions">
          <button class="wide-btn" data-action="explore-journal" @click="tab = 'journal'">{{ t('Open my journal →') }}</button>
          <button class="wide-btn" data-action="explore-refresh" :disabled="exploreBusy || exploreLoading || !isLive" @click="reloadExplore">{{ t('Refresh status') }}</button>
        </div>
      </div>

      <div v-else-if="tab === 'commissions'" class="desk-body" data-desk-pane="commissions">
        <div v-if="!isLive" class="offline-note">{{ t('Offline demo data — commission actions are not submitted.') }}</div>
        <div v-if="commissionError" class="error-line" role="alert">{{ t(commissionError) }}</div>
        <div v-if="commissionMessage" class="ok-line" role="status">{{ t(commissionMessage) }}</div>
        <div v-if="commissionServerNotice" class="ok-line" role="status" data-server-message="true">{{ commissionServerNotice }}</div>
        <div v-if="commissionBusy && !board" class="desk-state">{{ t('Reading the commission board…') }}</div>
        <template v-else-if="board">
          <div class="meta-row"><span>{{ t('Contribution') }} {{ contribution }}</span><span>{{ t('Slots:') }} {{ t('Junior') }} {{ slots.junior }} / {{ t('Intermediate') }} {{ slots.intermediate }} / {{ t('Advanced') }} {{ slots.advanced }}</span></div>
          <button class="wide-btn" data-action="commission-refresh" :disabled="commissionBusy" @click="refreshBoard">{{ t('Refresh board') }}</button>

          <section v-if="mine" class="desk-card mine-card" data-action="commission-mine" :data-status="mine.status" :data-commission-id="mine.id">
            <p class="eyebrow">{{ t('Current commission') }}</p>
            <h3>{{ journeyText(mine, 'title') }}</h3>
            <p class="hint">{{ journeyText(mine, 'requirement_text') }}</p>
            <p class="dim-note">{{ t('Progress') }} {{ mine.progress_count }} / {{ mine.required_count }} · {{ t('Status') }} {{ t(mine.status.charAt(0).toUpperCase() + mine.status.slice(1)) }}</p>
            <LivingBriefCard v-if="mineContextKey" :context-key="mineContextKey" :commission="mine" :adventurer-id="advId" initial-expanded />
            <div class="desk-actions">
              <button v-if="canClaim" class="wide-btn" data-action="commission-claim" :disabled="commissionBusy" @click="claimMine">{{ t('Claim reward') }}</button>
              <button v-if="mine.status === 'accepted'" class="wide-btn" data-action="commission-cancel" :disabled="commissionBusy" @click="cancelMine">{{ t('Cancel commission') }}</button>
            </div>
          </section>

          <p v-if="!hasOpenCommission" class="quiet-board">{{ t('No commissions are open to you tonight. Check back as your standing grows.') }}</p>
          <div v-for="tier in tiers" :key="tier.key" class="tier">
            <h4><i :class="tierTone[tier.key]" />{{ t(tier.label) }}</h4>
            <p v-if="!tier.items.length" class="dim-note">{{ t('No commissions at this tier today.') }}</p>
            <article v-for="item in tier.items" :key="item.id" class="card" :data-commission-id="item.id">
              <div class="card-head">
                <strong>{{ journeyText(item, 'title') }}</strong>
                <span class="cost">{{ item.accept_cost }} {{ t('contribution') }}</span>
              </div>
              <p class="req">{{ journeyText(item, 'requirement_text') }}</p>
              <p class="dim-note">{{ journeyText(item, 'boss_name') ? t('Target:') + ' ' + journeyText(item, 'boss_name') : journeyText(item, 'background') }}</p>
              <LivingBriefCard v-if="contextKeyOf(item)" :context-key="contextKeyOf(item)" :commission="item" :adventurer-id="advId" />
              <div class="card-foot">
                <span>{{ t('Reward') }} {{ item.reward_gold }} {{ t('Copper') }}<template v-for="(reward, rewardIndex) in item.reward_items" :key="rewardIndex"> · {{ rewardLabel(reward) }}</template></span>
                <button data-action="commission-accept" :data-commission-id="item.id" :disabled="commissionBusy || !isLive || !item.can_accept" :title="journeyText(item, 'reject_reason')" @click="accept(item)">
                  {{ item.can_accept ? t('Accept') : t('Locked') }}
                </button>
              </div>
              <p v-if="journeyText(item, 'reject_reason')" class="reject">{{ journeyText(item, 'reject_reason') }}</p>
            </article>
          </div>
        </template>
        <p v-else-if="!commissionError" class="desk-state">{{ t('Loading commissions…') }}</p>
      </div>

    </template>
    <ForgeProposalPanel v-if="backendModal === 'forge'" @close="backendModal = null" />
    <EcosystemScrollPanel v-if="backendModal === 'ecosystem'" @close="backendModal = null" />
    <ShadowArenaPanel v-if="backendModal === 'arena'" @close="backendModal = null" />
    <TianjiPavilionPanel v-if="backendModal === 'tianji'" @close="backendModal = null" />
    <HeartDemonMirrorPanel v-if="backendModal === 'mirror'" @close="backendModal = null" />
    <MentorshipPanel v-if="backendModal === 'mentor'" @close="backendModal = null" />
    <LegacyPanel v-if="backendModal === 'legacy'" @close="backendModal = null" />
    <CampaignHallPanel v-if="backendModal === 'campaign'" @close="backendModal = null" />
    <SpecialDungeonsPanel v-if="backendModal === 'special'" @close="backendModal = null" />
    <RebirthSubsidyPanel v-if="backendModal === 'rebirth'" @close="backendModal = null" />
    <BeastGardenPanel v-if="backendModal === 'beast'" @close="backendModal = null" />
    <GuildWarPanel v-if="backendModal === 'guild'" @close="backendModal = null" />
    <SectPanel v-if="backendModal === 'sect'" @close="backendModal = null" />
    <DyingRescueModal v-if="dyingOpen" @close="dyingOpen = false" />
  </aside>
</template>

<style scoped>
.adv-panel { position: absolute; top: 78px; right: 22px; bottom: 44px; width: min(460px, calc(100vw - 32px)); display: flex; flex-direction: column; padding: 18px; overflow: hidden; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5); }
.head { display: flex; justify-content: space-between; align-items: flex-start; flex: none; }
.head-tools { display: flex; align-items: center; gap: 7px; }
.proof-link { min-height: 32px; padding: 3px 8px; border: 1px solid rgba(216,171,90,.35); border-radius: 3px; background: rgba(216,171,90,.06); color: var(--ink-gold); font: inherit; font-size: 10px; white-space: nowrap; }
.proof-link:hover { border-color: var(--ink-gold); background: rgba(216,171,90,.13); }
.head h2 { margin: 0; font-size: 19px; font-weight: 500; letter-spacing: .08em; }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .18em; text-transform: uppercase; color: var(--ink-gold); }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 5px; }
.guest-note { padding: 24px 2px; font-size: 16px; line-height: 1.55; }
.guest-note h3 { margin: 8px 0; color: var(--ink-gold); font-size: 23px; font-weight: normal; }
.guest-note .wide-btn { min-height: 44px; margin-top: 10px; }
.guest-note .dim-note { margin-top: 22px; }
.desk-tabs { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 4px; margin: 12px 0 4px; flex: none; }
.desk-tab { grid-column: span 3; min-height: 38px; padding: 4px 2px; border: 1px solid #91b1a933; border-radius: 5px; background: #0a0f1380; color: #c5d1ce; font-size: 12px; overflow-wrap: anywhere; }
.desk-tab:nth-child(-n+3) { grid-column: span 4; color: #d6e1db; }
.desk-tab.on { border-color: rgba(216, 171, 90, .62); background: rgba(216, 171, 90, .12); color: var(--ink-gold); }
.guest-record { font-size: 14px; line-height: 1.65; }
.guest-record h3 { margin: 18px 0 8px; font-size: 20px; font-weight: 400; color: #f0d59d; }
.keepsake { color: #97ddc8; }
.story-record { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-bottom: 12px; border-left: 2px solid var(--ink-gold); background: #b0925312; padding: 10px; font-size: 13px; line-height: 1.45; }
.story-record .eyebrow { width: 100%; margin: 0; }
.story-record .inline-link { padding: 6px 0; }
.character-picker { display: grid; gap: 6px; margin: 0 0 12px; padding: 10px; border-left: 2px solid var(--ink-jade); background: #5fae9a10; }
.character-picker .eyebrow { margin: 0 0 6px; }
.character-choices { display: flex; flex-wrap: wrap; gap: 6px; }
.character-choice { padding: 6px 10px; border: 1px solid #91b1a933; border-radius: 6px; background: #0a0f1380; color: #c5d1ce; font-size: 12px; }
.character-choice.on { border-color: rgba(95, 175, 154, .7); background: rgba(95, 175, 154, .14); color: #b7e4d3; }
@media (max-width: 406px) { .desk-tab { font-size: 11.5px; } .desk-tab:nth-child(6) { grid-column: span 4; } .desk-tab:nth-child(5) { grid-column: span 2; } }
.desk-body { flex: 1; min-height: 0; overflow-y: auto; overflow-wrap: anywhere; padding: 10px 4px 2px 0; }
.desk-state { text-align: center; padding: 28px 6px; line-height: 1.7; color: rgba(232, 226, 212, .86); }
.desk-state h3 { margin: 0 0 10px; color: var(--ink-gold); font-size: 18px; font-weight: 500; }
.desk-state p { margin: 0 0 16px; font-size: 13px; }
.offline-note { margin: 10px 0 0; padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(216, 171, 90, .4); background: rgba(216, 171, 90, .08); font-size: 11px; color: var(--ink-gold); }
.hint { margin: 0 0 10px; font-size: 12px; line-height: 1.7; color: rgba(232, 226, 212, .82); }
.dim-note { margin: 0; font-size: 11px; color: var(--ink-muted); line-height: 1.6; }
.quiet-board { margin: 10px 0 8px; padding: 8px 10px; border-left: 1px solid rgba(216, 171, 90, .45); color: rgba(232, 226, 212, .76); font-size: 12px; line-height: 1.6; }
.error-line { margin: 8px 0; padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(192, 86, 63, .55); color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.ok-line { margin: 8px 0; padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(95, 174, 154, .45); color: var(--ink-jade); font-size: 12px; line-height: 1.55; }
.inline-link { padding: 0; border: 0; background: transparent; color: var(--ink-gold); text-decoration: underline; font-size: inherit; }
.meta-row { display: flex; justify-content: space-between; font-size: 11px; color: var(--ink-muted); margin: 8px 0 10px; }
.travelling-as { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 7px 0 11px; border-bottom: 1px solid rgba(216, 171, 90, .18); margin-bottom: 12px; }
.travelling-as strong { font-size: 16px; font-weight: 500; }
.small-pill { font-size: 10px; padding: 2px 8px; border: 1px solid rgba(143, 160, 168, .28); border-radius: 999px; color: var(--ink-muted); }
.desk-card { margin: 12px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .24); border-radius: 10px; background: rgba(10, 15, 19, .38); }
.desk-card h3 { margin: 0 0 7px; color: var(--ink-paper); font-size: 15px; font-weight: 500; letter-spacing: .03em; }
.mine-card { border-color: rgba(216, 171, 90, .48); }
.field-label { display: grid; gap: 6px; margin: 10px 0; font-size: 11px; color: var(--ink-muted); }
.field-label select { width: 100%; min-width: 0; min-height: 38px; padding: 6px 8px; border: 1px solid rgba(143, 160, 168, .3); border-radius: 6px; background: #111a1f; color: var(--ink-paper); font: inherit; font-size: 14px; }
.desk-actions { display: grid; gap: 8px; margin-top: 10px; }
.wide-btn { width: 100%; min-height: 38px; padding: 8px 9px; border: 1px solid rgba(216, 171, 90, .5); border-radius: 9px; background: rgba(216, 171, 90, .14); color: var(--ink-gold); font-size: 12.5px; letter-spacing: .04em; }
.wide-btn:disabled { opacity: .5; cursor: default; }
.route-info { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; margin: 8px 0; color: var(--ink-gold); font-size: 13px; }
.primary-action { min-height: 44px; font-size: 15px; color: #21190e; background: var(--ink-gold); }
.leave-queue { margin-top: 8px; border-color: transparent; color: var(--ink-muted); background: transparent; }
.tier h4 { display: flex; align-items: center; gap: 6px; margin: 12px 0 6px; font-size: 12px; letter-spacing: .1em; color: var(--ink-gold); font-weight: 500; }
.tier h4 i { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-gold); }
.tier h4 i.a { background: #9aa0a6; } .tier h4 i.b { background: #4f9de0; } .tier h4 i.c { background: #b06ee8; }
.card { padding: 10px 12px; margin-bottom: 8px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 10px; background: rgba(10, 15, 19, .5); }
.card-head { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
.cost { color: var(--ink-gold); font-size: 11px; white-space: nowrap; }
.req { margin: 6px 0 4px; font-size: 11.5px; line-height: 1.6; color: rgba(232, 226, 212, .8); }
.card-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; font-size: 11px; color: var(--ink-muted); }
.card-foot button { padding: 4px 12px; border: 1px solid rgba(216, 171, 90, .5); border-radius: 999px; background: rgba(216, 171, 90, .12); color: var(--ink-gold); font-size: 11px; }
.card-foot button:disabled { opacity: .45; }
.reject { margin: 6px 0 0; font-size: 10.5px; color: rgba(192, 86, 63, .9); }
@media (max-width: 720px) { .adv-panel { top: 62px; right: 12px; bottom: 20px; width: calc(100vw - 24px); padding: 14px; } }
.backend-entry-bar { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 10px; }
.backend-entry-btn { min-height: 36px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .4); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
</style>

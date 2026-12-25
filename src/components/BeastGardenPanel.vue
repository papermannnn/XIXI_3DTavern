<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t, tp } from '../data/i18n'
import {
  fetchBeastGeneration, fetchBeastGarden, fetchBeastPetLeaderboard, fetchMyBeastPets,
  moveBeastPet, nurtureBeastZone, releaseBeast, setBeastShowcase, startBeastCradle, wakeBeastCradle,
  type BeastGardenCradle, type BeastGardenPayload, type BeastGardenPet, type BeastGardenZone,
  type BeastGeneration, type BeastLeaderboardPayload, type BeastPetPavilionPayload,
} from '../api/beast-garden'
import type { Beast } from '../api/beasts'
import { fetchPlayerState, fetchPlayerWallet, type PlayerState } from '../api/player-state'
import { beastLook, type BeastLook } from '../data/beast-appearance'
import { ensureMainAdventurer, isLive, mainAdventurerId } from '../data/tavern-store'

const emit = defineEmits<{ close: []; summon: [beast: Beast, look: BeastLook] }>()

type BeastTab = 'pets' | 'garden' | 'codex' | 'ranking'
type Confirm =
  | { kind: 'nurture'; zoneKey: string; zoneName: string; visitorName: string }
  | { kind: 'cradle'; petName: string; advId: number }
  | { kind: 'wake'; cradleId: string; petName: string }
  | { kind: 'release'; petName: string }

const garden = ref<BeastGardenPayload | null>(null)
const pavilion = ref<BeastPetPavilionPayload | null>(null)
const board = ref<BeastLeaderboardPayload | null>(null)
const advId = ref<number | null>(null)
const tab = ref<BeastTab>('pets')
const loading = ref(true)
const busy = ref(false)
const boardLoading = ref(false)
const errorText = ref('')
const boardError = ref('')
const serverNotice = ref('')
const confirm = ref<Confirm | null>(null)
const releaseInput = ref('')
const generations = ref<Record<string, BeastGeneration>>({})
const player = ref<PlayerState | null>(null)
const wallet = ref<{ gold?: number; spirit_stone?: number } | null>(null)

const pendingKeys = new Map<string, string>()
let disposed = false
let loadToken = 0

const pets = computed(() => garden.value?.pets ?? [])
const zones = computed(() => garden.value?.zones ?? [])
const cradleList = computed(() => garden.value?.cradles ?? [])
const legacyList = computed(() => garden.value?.legacy ?? [])
const codex = computed(() => garden.value?.codex ?? [])
const showcaseNames = computed(() => pavilion.value?.showcase_names ?? [])
const pavilionCount = computed(() => pavilion.value?.count ?? pets.value.length)
const gardenState = computed(() => {
  if (loading.value) return 'loading'
  if (!isLive.value) return 'offline'
  if (errorText.value && !garden.value) return 'error'
  if (!garden.value) return 'no-adventurer'
  return 'ready'
})

const catalystCount = computed<number | null>(() => {
  const current = player.value
  if (!current) return null
  const rows = [...(current.equipment ?? []), ...(current.warehouse ?? [])]
  let total = 0
  for (const item of rows) if (item.name === '灵兽内丹') total += item.quantity ?? 1
  return total
})

const eventInfo = computed(() => {
  const event = garden.value?.event
  if (!event) return null
  const payload = event.payload ?? {}
  const tags = Array.isArray(payload.tags) ? payload.tags.filter((x): x is string => typeof x === 'string') : []
  const effects = payload.location_effects && typeof payload.location_effects === 'object' && !Array.isArray(payload.location_effects)
    ? Object.entries(payload.location_effects as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    : []
  return {
    title: typeof payload.title === 'string' ? payload.title : event.event_key,
    summary: typeof payload.summary === 'string' ? payload.summary : '',
    clue: typeof payload.clue === 'string' ? payload.clue : '',
    dialogue: typeof payload.npc_dialogue === 'string' ? payload.npc_dialogue : '',
    day: event.ecology_day ?? '',
    tags,
    effects,
  }
})

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function refreshWallet() {
  const id = advId.value
  if (id === null) return
  const nextPlayer = await fetchPlayerState(id).catch(() => null)
  if (disposed) return
  if (nextPlayer) {
    player.value = nextPlayer
    wallet.value = await fetchPlayerWallet(nextPlayer).catch(() => null)
  }
}

function fmtTime(value: string | null | undefined): string {
  if (!value) return '—'
  const raw = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
}

function rarityLabel(value: string): string {
  const map: Record<string, string> = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' }
  return map[value] ? t(map[value]) : value
}

function threatLabel(value: string): string {
  const map: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High' }
  return map[value] ? t(map[value]) : value
}

function cradleLabel(status: string): string {
  const map: Record<string, string> = { growing: 'Cradle growing', ready: 'Cradle ready', hatched: 'Cradle hatched', ended: 'Cradle ended' }
  return map[status] ? t(map[status]) : status
}

function generationLabel(status: string): string {
  const map: Record<string, string> = { pending: 'Generation pending', processing: 'Generation processing', completed: 'Generation completed', failed: 'Generation failed' }
  return map[status] ? t(map[status]) : status
}

function marksOf(pet: BeastGardenPet): { name: string; detail: string }[] {
  const raw = pet.life?.marks
  if (!Array.isArray(raw)) return []
  return raw.map((item) => {
    if (typeof item === 'string') return { name: item, detail: '' }
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>
      return {
        name: typeof record.name === 'string' ? record.name : '',
        detail: typeof record.detail === 'string' ? record.detail : '',
      }
    }
    return { name: '', detail: '' }
  }).filter(item => item.name || item.detail)
}

function visitorOf(zone: BeastGardenZone): { name: string; speciesKey: string; mood: string; status: string } | null {
  const raw = zone.state?.visitor
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  const name = typeof record.name === 'string' ? record.name : ''
  const speciesKey = typeof record.species_key === 'string' ? record.species_key : ''
  if (!name && !speciesKey) return null
  return {
    name,
    speciesKey,
    mood: typeof record.mood === 'string' ? record.mood : '',
    status: typeof record.status === 'string' ? record.status : '',
  }
}

function petNameForCradle(cradle: BeastGardenCradle): string {
  const matched = pets.value.find(pet => pet.life?.life_id === cradle.life_id)
  return matched?.name || cradle.pet_name || cradle.species_key || cradle.id
}

function generationOf(cradleId: string): BeastGeneration | null {
  const list = Object.values(generations.value).filter(gen => gen.cradle_id === cradleId)
  list.sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
  return list[0] ?? null
}

function generationScene(gen: BeastGeneration): string {
  const scene = gen.result && typeof gen.result.scene === 'string' ? gen.result.scene : ''
  return scene
}

function generationSceneOf(cradleId: string): string {
  const gen = generationOf(cradleId)
  return gen ? generationScene(gen) : ''
}

function generationErrorOf(cradleId: string): string {
  const gen = generationOf(cradleId)
  return gen?.error_code ?? ''
}

function refreshCradleGeneration(cradleId: string) {
  const gen = generationOf(cradleId)
  if (gen) void refreshGeneration(gen)
}

function isShowcased(pet: BeastGardenPet): boolean {
  return showcaseNames.value.includes(pet.name)
}

function canStartCradle(pet: BeastGardenPet): boolean {
  if (!pet.life || pet.life.status !== 'active') return false
  return pet.cradle_status !== 'growing' && pet.cradle_status !== 'ready'
}

function newIdempotencyKey(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return `bg-${c.randomUUID()}`.slice(0, 80)
  return `bg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`.slice(0, 80)
}

function keyFor(scope: string): string {
  let key = pendingKeys.get(scope)
  if (!key) {
    key = newIdempotencyKey()
    pendingKeys.set(scope, key)
  }
  return key
}

async function load(quiet = false) {
  if (disposed) return
  if (!isLive.value) {
    loading.value = false
    return
  }
  const token = ++loadToken
  if (!quiet) loading.value = true
  try {
    if (advId.value === null) advId.value = await ensureMainAdventurer()
    const id = advId.value
    if (id === null) {
      garden.value = null
      pavilion.value = null
      errorText.value = ''
      return
    }
    const [gardenResult, pavilionResult] = await Promise.allSettled([fetchBeastGarden(id), fetchMyBeastPets(id)])
    if (disposed || token !== loadToken || advId.value !== id) return
    if (gardenResult.status === 'fulfilled') garden.value = gardenResult.value
    if (pavilionResult.status === 'fulfilled') pavilion.value = pavilionResult.value
    const failure = gardenResult.status === 'rejected'
      ? gardenResult.reason
      : pavilionResult.status === 'rejected'
        ? pavilionResult.reason
        : null
    if (failure) {
      if (!quiet || !garden.value) errorText.value = msgOf(failure)
    } else if (!quiet) {
      errorText.value = ''
    }
    await refreshWallet()
  } catch (error) {
    if (!disposed && token === loadToken) {
      if (!quiet || !garden.value) errorText.value = msgOf(error)
    }
  } finally {
    if (!disposed && token === loadToken) loading.value = false
  }
}

async function loadBoard() {
  if (boardLoading.value) return
  boardLoading.value = true
  boardError.value = ''
  try {
    board.value = await fetchBeastPetLeaderboard(20)
  } catch (error) {
    boardError.value = msgOf(error)
  } finally {
    boardLoading.value = false
  }
}

function selectTab(next: BeastTab) {
  tab.value = next
  if (next === 'ranking' && !board.value && !boardLoading.value) void loadBoard()
}

async function runSimpleWrite(action: () => Promise<string>) {
  if (busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  let notice = ''
  try {
    notice = await action()
  } catch (error) {
    errorText.value = msgOf(error)
  } finally {
    await load(true).catch(() => {})
    if (notice) serverNotice.value = notice
    busy.value = false
  }
}

async function runConfirm() {
  const pending = confirm.value
  if (!pending || busy.value || advId.value === null) return
  if (pending.kind === 'release' && releaseInput.value.trim() !== pending.petName) return
  const id = advId.value
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  let notice = ''
  try {
    if (pending.kind === 'nurture') {
      const receipt = await nurtureBeastZone(id, pending.zoneKey)
      notice = receipt.serverMessage || t('Visitor cared for.')
    } else if (pending.kind === 'cradle') {
      const scope = `cradle:${id}:${pending.petName}`
      const receipt = await startBeastCradle(pending.petName, keyFor(scope))
      pendingKeys.delete(scope)
      notice = receipt.serverMessage || tp('A cradle has begun for {name}.', { name: receipt.receipt.pet_name })
    } else if (pending.kind === 'wake') {
      const scope = `wake:${id}:${pending.cradleId}`
      const receipt = await wakeBeastCradle(pending.cradleId, keyFor(scope))
      pendingKeys.delete(scope)
      generations.value = { ...generations.value, [receipt.generation.id]: receipt.generation }
      notice = receipt.serverMessage || t('The wake has been submitted.')
    } else if (pending.kind === 'release') {
      const receipt = await releaseBeast(pending.petName, releaseInput.value.trim())
      notice = receipt.serverMessage || t('It has returned to the mountains and seas.')
      board.value = null
    }
  } catch (error) {
    errorText.value = msgOf(error)
  } finally {
    confirm.value = null
    releaseInput.value = ''
    await load(true).catch(() => {})
    if (notice) serverNotice.value = notice
    busy.value = false
  }
}

function movePet(pet: BeastGardenPet) {
  const targetAdv = pet.adventurer_id ?? advId.value
  if (targetAdv === null || targetAdv === undefined || busy.value) return
  const to = pet.location === 'carry' ? 'warehouse' : 'carry'
  void runSimpleWrite(async () => {
    const receipt = await moveBeastPet(targetAdv, pet.equipment_id, to)
    return receipt.serverMessage || (to === 'carry' ? t('Now travelling with you.') : t('Sent to the spirit garden.'))
  })
}

function toggleShowcase(pet: BeastGardenPet) {
  const targetAdv = pet.adventurer_id ?? advId.value
  if (targetAdv === null || targetAdv === undefined || busy.value) return
  const clear = isShowcased(pet)
  void runSimpleWrite(async () => {
    const receipt = await setBeastShowcase(targetAdv, clear ? null : pet.name)
    return receipt.serverMessage || (clear ? t('Showcase removed.') : t('Put on showcase.'))
  })
}

async function summonPet(pet: BeastGardenPet) {
  const beast: Beast = {
    id: pet.equipment_id,
    life_id: pet.life?.life_id ?? null,
    name: pet.name,
    species: pet.species,
    rarity: pet.rarity,
    marks: marksOf(pet).map(mark => ({ name: mark.name })),
  }
  try {
    const look = await beastLook(beast)
    emit('summon', beast, look)
    serverNotice.value = tp('{name} has been summoned to the hearth.', { name: pet.name })
  } catch (error) {
    errorText.value = msgOf(error)
  }
}

function askNurture(zone: BeastGardenZone) {
  if (!zone.can_nurture || busy.value) return
  const visitor = visitorOf(zone)
  confirm.value = {
    kind: 'nurture',
    zoneKey: zone.key,
    zoneName: zone.name,
    visitorName: visitor?.name || t('the garden visitor'),
  }
}

function askCradle(pet: BeastGardenPet) {
  const owner = pet.adventurer_id ?? advId.value
  if (!canStartCradle(pet) || owner === null || busy.value) return
  confirm.value = { kind: 'cradle', petName: pet.name, advId: owner }
}

function askWake(cradle: BeastGardenCradle) {
  if (cradle.status !== 'ready' || busy.value) return
  confirm.value = { kind: 'wake', cradleId: cradle.id, petName: petNameForCradle(cradle) }
}

function askRelease(pet: BeastGardenPet) {
  if (busy.value) return
  releaseInput.value = ''
  confirm.value = { kind: 'release', petName: pet.name }
}

async function refreshGeneration(gen: BeastGeneration) {
  if (busy.value) return
  busy.value = true
  errorText.value = ''
  try {
    const next = await fetchBeastGeneration(gen.id)
    generations.value = { ...generations.value, [next.id]: next }
    if (next.status !== gen.status && (next.status === 'completed' || next.status === 'failed')) {
      await load(true)
    }
  } catch (error) {
    errorText.value = msgOf(error)
  } finally {
    busy.value = false
  }
}

function confirmDisabled(): boolean {
  const pending = confirm.value
  if (!pending || busy.value) return true
  if (pending.kind === 'release') return releaseInput.value.trim() !== pending.petName
  return false
}

function confirmTitle(): string {
  const pending = confirm.value
  if (!pending) return ''
  if (pending.kind === 'nurture') return t('Care for the garden visitor?')
  if (pending.kind === 'cradle') return tp('Begin a cradle for {name}?', { name: pending.petName })
  if (pending.kind === 'wake') return tp('Wake the cradle of {name}?', { name: pending.petName })
  return tp('Release {name} forever?', { name: pending.petName })
}

function confirmActionLabel(): string {
  const pending = confirm.value
  if (!pending) return t('Confirm')
  if (pending.kind === 'nurture') return t('Care for visitor')
  if (pending.kind === 'cradle') return t('Begin cradle')
  if (pending.kind === 'wake') return t('Submit wake')
  return t('Release forever')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (confirm.value) {
    confirm.value = null
    releaseInput.value = ''
  } else {
    emit('close')
  }
}

watch(mainAdventurerId, (next, prev) => {
  if (next === prev || next === null || next === advId.value) return
  advId.value = next
  garden.value = null
  pavilion.value = null
  board.value = null
  generations.value = {}
  pendingKeys.clear()
  confirm.value = null
  releaseInput.value = ''
  errorText.value = ''
  serverNotice.value = ''
  void load()
})

onMounted(() => {
  if (document.pointerLockElement) document.exitPointerLock()
  void load()
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="bg-overlay" @click.self="emit('close')">
      <section class="bg-dialog panel" data-beast-garden-panel :data-beast-garden-state="gardenState" role="dialog" aria-modal="true" :aria-label="t('Spirit Beast Garden')">
        <header class="bg-head">
          <div>
            <p class="eyebrow">{{ t('Beast bonds') }}</p>
            <h2>{{ t('Spirit Beast Garden') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-beast-garden" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>

        <div class="bg-body">
          <div v-if="loading" class="bg-state" data-beast-state="loading">{{ t('Reading the spirit beast garden…') }}</div>
          <div v-else-if="!isLive" class="bg-state" data-beast-state="offline">{{ t('Sign in with a live connection to view the spirit beast garden.') }}</div>
          <div v-else-if="errorText && !garden" class="bg-error" data-beast-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="bg-btn" data-action="beast-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <div v-else-if="!garden" class="bg-state" data-beast-state="no-adventurer">{{ t('No adventurer is available to enter the garden.') }}</div>
          <template v-else>
            <div class="toolbar">
              <button type="button" class="bg-btn" data-action="beast-refresh" :disabled="busy" @click="load()">{{ t('Refresh garden state') }}</button>
              <span class="micro">{{ t('Pets in pavilion') }} {{ pavilionCount }} · {{ t('Garden level') }} {{ garden.garden.garden_level }}<template v-if="garden.garden.tier_label"> · {{ garden.garden.tier_label }}</template><template v-if="wallet"> · {{ t('Spirit stones') }} {{ wallet.spirit_stone ?? '—' }}</template><template v-if="catalystCount !== null"> · {{ t('Spirit Beast Core') }} {{ catalystCount }}</template></span>
            </div>
            <p class="micro">{{ t('Manual refresh only · the server records daily care and cradle changes.') }}</p>

            <div v-if="errorText" class="bg-error compact" role="alert">{{ errorText }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>

            <div class="chips" role="tablist" :aria-label="t('Spirit Beast Garden')">
              <button type="button" role="tab" class="bg-tab" :class="{ on: tab === 'pets' }" data-action="beast-tab-pets" :aria-selected="tab === 'pets'" @click="selectTab('pets')">{{ t('Pets') }}</button>
              <button type="button" role="tab" class="bg-tab" :class="{ on: tab === 'garden' }" data-action="beast-tab-garden" :aria-selected="tab === 'garden'" @click="selectTab('garden')">{{ t('Garden') }}</button>
              <button type="button" role="tab" class="bg-tab" :class="{ on: tab === 'codex' }" data-action="beast-tab-codex" :aria-selected="tab === 'codex'" @click="selectTab('codex')">{{ t('Codex') }}</button>
              <button type="button" role="tab" class="bg-tab" :class="{ on: tab === 'ranking' }" data-action="beast-tab-ranking" :aria-selected="tab === 'ranking'" @click="selectTab('ranking')">{{ t('Leaderboard') }}</button>
            </div>

            <template v-if="tab === 'pets'">
              <section class="bg-card" data-section="beast-carry">
                <h3>{{ t('Carry slots') }}</h3>
                <p v-if="!garden.carry_states.length" class="hint">{{ t('No active adventurer carry state.') }}</p>
                <ul v-else class="mini-list">
                  <li v-for="state in garden.carry_states" :key="state.adventurer_id">
                    <strong>{{ state.adventurer_name }}</strong>
                    <span class="pill">{{ state.carried }} / {{ state.limit }} {{ t('Pet carried') }}</span>
                    <span class="micro">{{ t('In the garden') }} {{ state.warehoused }}</span>
                  </li>
                </ul>
              </section>

              <section class="bg-card" data-section="beast-pets">
                <h3>{{ t('Spirit pets') }}</h3>
                <p v-if="!pets.length" class="hint" data-empty="beast-pets">{{ t('No spirit pets yet. Tame spirit beasts in the wild and they will appear here.') }}</p>
                <ul v-else class="list">
                  <li v-for="pet in pets" :key="`${pet.adventurer_id ?? 'x'}-${pet.equipment_id}`" class="row-item pet-item" :data-pet-id="pet.equipment_id" :data-pet-name="pet.name" :data-pet-location="pet.location">
                    <div class="row-between">
                      <strong>{{ pet.name }}</strong>
                      <span class="pills">
                        <span class="pill">{{ pet.tier_label }}</span>
                        <span class="pill" :class="`rarity-${pet.rarity}`">{{ rarityLabel(pet.rarity) }}</span>
                        <span class="pill">{{ pet.location === 'carry' ? t('Pet carried') : t('In the garden') }}</span>
                      </span>
                    </div>
                    <p class="micro">
                      {{ pet.species }} · {{ pet.element_label || t('No element') }} · {{ threatLabel(pet.threat) }} · {{ t('Stage') }} {{ pet.evolution_stage }}
                      <template v-if="pet.adventurer_name"> · {{ pet.adventurer_name }}</template>
                    </p>
                    <p v-if="pet.carry_bonus_text" class="server-copy">{{ pet.carry_bonus_text }}</p>
                    <p v-if="pet.origin" class="micro">{{ t('Origin') }}: {{ pet.origin }}</p>
                    <p v-if="pet.desc" class="server-copy">{{ pet.desc }}</p>
                    <p v-if="pet.source_dungeons.length || pet.source_regions.length" class="micro">
                      <template v-if="pet.source_dungeons.length">{{ t('Dungeons') }}: {{ pet.source_dungeons.join('、') }}</template>
                      <template v-if="pet.source_dungeons.length && pet.source_regions.length"> · </template>
                      <template v-if="pet.source_regions.length">{{ t('Source regions') }}: {{ pet.source_regions.join('、') }}</template>
                    </p>

                    <div v-if="pet.life" class="life-box">
                      <p class="micro">
                        {{ t('Temperament') }}: {{ pet.life.temperament || '—' }} · {{ t('Bond') }}: {{ pet.life.bond || '—' }} · {{ t('Memories') }}: {{ pet.life.memory_count }}
                      </p>
                      <p v-if="pet.life.focus" class="server-copy">{{ t('Focus') }}: {{ pet.life.focus }}</p>
                      <p v-if="pet.cradle_status" class="pill-inline">{{ t('Cradle') }}: {{ cradleLabel(pet.cradle_status) }}</p>
                      <ul v-if="marksOf(pet).length" class="marks">
                        <li v-for="(mark, idx) in marksOf(pet)" :key="idx">
                          <strong>{{ mark.name }}</strong><span v-if="mark.detail"> — {{ mark.detail }}</span>
                        </li>
                      </ul>
                    </div>

                    <div class="actions">
                      <button type="button" class="bg-btn" data-action="beast-move" :data-pet-id="pet.equipment_id" :disabled="busy" @click="movePet(pet)">
                        {{ pet.location === 'carry' ? t('Send to garden') : t('Bring along') }}
                      </button>
                      <button v-if="pet.location === 'carry'" type="button" class="bg-btn" data-action="beast-showcase" :data-pet-id="pet.equipment_id" :disabled="busy" @click="toggleShowcase(pet)">
                        {{ isShowcased(pet) ? t('Remove showcase') : t('Put on showcase') }}
                      </button>
                      <button v-if="pet.life" type="button" class="bg-btn" data-action="beast-start-cradle" :data-pet-id="pet.equipment_id" :disabled="busy || !canStartCradle(pet)" @click="askCradle(pet)">
                        {{ t('Start a cradle') }}
                      </button>
                      <button type="button" class="bg-btn" data-action="beast-summon" :data-pet-id="pet.equipment_id" @click="summonPet(pet)">
                        {{ t('Summon pet to the hearth') }}
                      </button>
                      <button type="button" class="bg-btn danger" data-action="beast-release" :data-pet-id="pet.equipment_id" :disabled="busy" @click="askRelease(pet)">
                        {{ t('Release') }}
                      </button>
                    </div>
                  </li>
                </ul>
              </section>
            </template>

            <template v-else-if="tab === 'garden'">
              <section class="bg-card" data-section="beast-garden-event">
                <h3>{{ t('Garden round') }}</h3>
                <div class="stats-grid">
                  <div><span>{{ t('Garden level') }}</span><strong>{{ garden.garden.garden_level }}</strong><em>{{ garden.garden.tier_label || '—' }}</em></div>
                  <div><span>{{ t('Ecology day') }}</span><strong>{{ garden.round_day || '—' }}</strong><em>{{ t('Resets at') }} {{ fmtTime(garden.round_resets_at) }}</em></div>
                </div>
                <p class="micro">{{ t('Visitor care') }}: {{ garden.can_nurture_visitor ? t('Available') : t('Not available') }} · {{ t('You cared for') }}: {{ garden.my_nurtured_zone_key || t('none yet') }}</p>
                <div v-if="eventInfo" class="event-box">
                  <p class="row-between"><strong>{{ eventInfo.title }}</strong><span class="pill">{{ eventInfo.day || garden.event?.status }}</span></p>
                  <p v-if="eventInfo.summary" class="server-copy">{{ eventInfo.summary }}</p>
                  <p v-if="eventInfo.clue" class="micro">{{ t('Clue') }}: {{ eventInfo.clue }}</p>
                  <p v-if="eventInfo.dialogue" class="server-copy">{{ eventInfo.dialogue }}</p>
                  <ul v-if="eventInfo.effects.length" class="marks">
                    <li v-for="[key, text] in eventInfo.effects" :key="key">{{ key }} — {{ text }}</li>
                  </ul>
                </div>
              </section>

              <section class="bg-card" data-section="beast-zones">
                <h3>{{ t('Garden zones') }}</h3>
                <p v-if="!zones.length" class="hint" data-empty="beast-zones">{{ t('No garden zone has been opened yet.') }}</p>
                <ul v-else class="list">
                  <li v-for="zone in zones" :key="zone.key" class="row-item" :data-zone-key="zone.key">
                    <div class="row-between">
                      <strong>{{ zone.name }}</strong>
                      <span class="pills">
                        <span class="pill">{{ zone.effective_theme || zone.theme }}</span>
                        <span class="pill">{{ t('Care') }} {{ zone.care_count }}</span>
                      </span>
                    </div>
                    <p class="micro">{{ t('Attitude') }}: {{ zone.attitude.label || '—' }} ({{ zone.attitude.stage }}) · {{ zone.attitude.progress }}/{{ zone.attitude.next_at ?? '—' }}</p>
                    <p v-if="visitorOf(zone)" class="server-copy">
                      {{ t('Visitor') }}: {{ visitorOf(zone)?.name || visitorOf(zone)?.speciesKey }}
                      <template v-if="visitorOf(zone)?.mood"> · {{ visitorOf(zone)?.mood }}</template>
                      <template v-if="visitorOf(zone)?.status"> · {{ visitorOf(zone)?.status }}</template>
                    </p>
                    <p v-else class="micro">{{ t('No visitor in this zone right now.') }}</p>
                    <p v-if="zone.my_care" class="micro">{{ t('You cared for this zone today.') }}</p>
                    <div class="actions">
                      <button type="button" class="bg-btn" data-action="beast-nurture" :data-zone-key="zone.key" :disabled="busy || !zone.can_nurture" @click="askNurture(zone)">
                        {{ zone.my_care ? t('Cared today') : t('Care for visitor') }}
                      </button>
                    </div>
                  </li>
                </ul>
              </section>

              <section class="bg-card" data-section="beast-cradles">
                <h3>{{ t('Spirit cradles') }}</h3>
                <p v-if="!cradleList.length" class="hint" data-empty="beast-cradles">{{ t('No cradle yet. Choose a spirit pet with real shared memories to begin one.') }}</p>
                <ul v-else class="list">
                  <li v-for="cradle in cradleList" :key="cradle.id" class="row-item" :data-cradle-id="cradle.id" :data-cradle-status="cradle.status">
                    <div class="row-between">
                      <strong>{{ petNameForCradle(cradle) }}</strong>
                      <span class="pill">{{ cradleLabel(cradle.status) }}</span>
                    </div>
                    <p class="micro">{{ t('Expected at') }}: {{ fmtTime(cradle.hatch_at) }} · {{ cradle.species_key || '—' }}</p>
                    <div class="actions">
                      <button v-if="cradle.status === 'ready'" type="button" class="bg-btn primary" data-action="beast-wake" :data-cradle-id="cradle.id" :disabled="busy" @click="askWake(cradle)">
                        {{ t('Wake the newborn') }}
                      </button>
                    </div>
                    <div v-if="generationOf(cradle.id)" class="gen-box" :data-generation-id="generationOf(cradle.id)?.id">
                      <p class="micro">
                        {{ t('Wake receipt') }}: <strong>{{ generationLabel(generationOf(cradle.id)?.status ?? '') }}</strong>
                        · {{ fmtTime(generationOf(cradle.id)?.updated_at || generationOf(cradle.id)?.created_at) }}
                      </p>
                      <p v-if="generationSceneOf(cradle.id)" class="server-copy">{{ generationSceneOf(cradle.id) }}</p>
                      <p v-if="generationErrorOf(cradle.id)" class="warn-note">{{ generationErrorOf(cradle.id) }}</p>
                      <button type="button" class="bg-btn" data-action="beast-generation-refresh" :data-generation-id="generationOf(cradle.id)?.id" :disabled="busy" @click="refreshCradleGeneration(cradle.id)">
                        {{ t('Refresh wake receipt') }}
                      </button>
                    </div>
                  </li>
                </ul>
              </section>

              <section class="bg-card" data-section="beast-legacy">
                <h3>{{ t('Garden legacies') }}</h3>
                <p v-if="!legacyList.length" class="hint" data-empty="beast-legacy">{{ t('No old friend has returned to the mountains and seas yet.') }}</p>
                <ul v-else class="mini-list">
                  <li v-for="item in legacyList" :key="item.life_id">
                    <strong>{{ item.name }}</strong>
                    <span class="micro">{{ item.species_key || '—' }} · {{ item.memory_count }} {{ t('Memories') }}</span>
                  </li>
                </ul>
              </section>
            </template>

            <template v-else-if="tab === 'codex'">
              <section class="bg-card" data-section="beast-codex">
                <h3>{{ t('Spirit beast codex') }}</h3>
                <p v-if="!codex.length" class="hint" data-empty="beast-codex">{{ t('The codex is empty.') }}</p>
                <ul v-else class="list">
                  <li v-for="entry in codex" :key="entry.key" class="row-item" :data-codex-key="entry.key" :data-codex-locked="entry.locked">
                    <div class="row-between">
                      <strong>{{ entry.name }}</strong>
                      <span class="pills">
                        <span class="pill">{{ entry.tier_label }}</span>
                        <span class="pill">{{ entry.element_label }}</span>
                        <span class="pill" :class="entry.locked ? 'locked' : ''">{{ entry.locked ? t('Locked') : t('Unlocked') }}</span>
                      </span>
                    </div>
                    <p class="micro">{{ t('Rarity') }}: {{ rarityLabel(entry.rarity) }} · {{ t('Threat') }}: {{ threatLabel(entry.threat) }} · {{ t('Carry bonus') }} +{{ entry.carry_bonus_pct }}%</p>
                    <p class="micro">{{ t('Affinity') }}: {{ entry.affinity.label }} (+{{ entry.affinity.modifier }}) · {{ entry.affinity.root_label || '—' }} / {{ entry.affinity.beast_element_label || '—' }}</p>
                    <p v-if="entry.locked" class="warn-note">{{ tp('Requires tier {tier}.', { tier: entry.required_tier }) }}</p>
                    <p v-if="entry.dungeons.length || entry.regions.length" class="micro">
                      <template v-if="entry.dungeons.length">{{ t('Dungeons') }}: {{ entry.dungeons.join('、') }}</template>
                      <template v-if="entry.dungeons.length && entry.regions.length"> · </template>
                      <template v-if="entry.regions.length">{{ t('Source regions') }}: {{ entry.regions.join('、') }}</template>
                    </p>
                  </li>
                </ul>
              </section>
            </template>

            <template v-else>
              <section class="bg-card" data-section="beast-leaderboard">
                <div class="row-between">
                  <h3>{{ t('Spirit pet leaderboard') }}</h3>
                  <button type="button" class="bg-btn" data-action="beast-board-refresh" :disabled="boardLoading" @click="loadBoard()">{{ t('Refresh leaderboard') }}</button>
                </div>
                <div v-if="boardLoading" class="small-state">{{ t('Reading the leaderboard…') }}</div>
                <div v-else-if="boardError" class="bg-error compact" role="alert">
                  <p class="server-text">{{ boardError }}</p>
                </div>
                <template v-else-if="board">
                  <p class="micro">{{ t('All spirit pets across the realm') }}: {{ board.count }} · {{ t('Showing top') }} {{ board.pets.length }}</p>
                  <p v-if="!board.pets.length" class="hint" data-empty="beast-leaderboard">{{ t('No spirit pet is on the leaderboard yet.') }}</p>
                  <ol v-else class="board">
                    <li v-for="(row, index) in board.pets" :key="`${row.owner_id}-${row.equipment_id}`" class="row-item" data-action="beast-board-row">
                      <div class="row-between">
                        <strong>{{ index + 1 }}. {{ row.name }}</strong>
                        <span class="pills">
                          <span class="pill">{{ row.tier_label }}</span>
                          <span class="pill">{{ rarityLabel(row.rarity) }}</span>
                          <span class="pill">{{ t('Stage') }} {{ row.evolution_stage }}</span>
                        </span>
                      </div>
                      <p class="micro">{{ row.species }} · {{ row.owner_name || '—' }} · {{ row.origin || '—' }}</p>
                    </li>
                  </ol>
                </template>
              </section>
            </template>

            <div v-if="confirm" class="confirm-overlay" data-action="beast-confirm-dialog" :data-confirm-kind="confirm.kind">
              <div class="confirm-box panel" role="alertdialog" aria-modal="true">
                <h3>{{ confirmTitle() }}</h3>
                <p v-if="confirm.kind === 'nurture'" class="server-copy">{{ confirm.zoneName }} · {{ confirm.visitorName }}</p>
                <p v-if="confirm.kind === 'nurture'" class="micro">{{ t('Each account may care for only one zone each ecology day; the choice cannot be changed today.') }}</p>
                <p v-else-if="confirm.kind === 'cradle'" class="micro">{{ t('This consumes 1 Spirit Beast Core and requires real shared memories and garden level. The source cannot carry two cradles at once, and the cradle cannot be undone once started.') }}</p>
                <p v-else-if="confirm.kind === 'wake'" class="micro">{{ t('Waking submits an asynchronous AI generation; the newborn will not open its eyes immediately. Refresh the wake receipt below to see the result.') }}</p>
                <template v-else>
                  <p class="micro">{{ t('Releasing ends this life permanently: its carried or warehoused asset is removed and it leaves your pavilion. Its memories stay in the garden legacy.') }}</p>
                  <input v-model="releaseInput" type="text" class="bg-input" data-action="beast-release-input" :placeholder="t('Type the pet name exactly to confirm')" :aria-label="t('Type the pet name exactly to confirm')" maxlength="60" autocomplete="off" />
                  <p class="micro">{{ t('Type exactly') }}: <strong>{{ confirm.petName }}</strong></p>
                </template>
                <div class="confirm-actions">
                  <button type="button" class="bg-btn" data-action="beast-cancel-confirm" @click="confirm = null; releaseInput = ''">{{ t('Cancel') }}</button>
                  <button type="button" class="bg-btn primary" data-action="beast-confirm" :disabled="confirmDisabled()" @click="runConfirm">{{ confirmActionLabel() }}</button>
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
.bg-overlay { position: fixed; inset: 0; z-index: 1667; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.bg-dialog { position: relative; width: min(760px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.bg-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.bg-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.bg-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.bg-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.small-state { padding: 12px 0; color: var(--ink-muted); font-size: 12px; }
.bg-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.bg-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 8px; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0 2px; }
.bg-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; cursor: pointer; }
.bg-btn:disabled { opacity: .45; cursor: not-allowed; }
.bg-btn.primary { background: var(--ink-gold); color: #21190e; font-weight: 600; }
.bg-btn.danger { border-color: rgba(192, 86, 63, .55); color: #e79b88; background: rgba(192, 86, 63, .08); }
.bg-tab { min-height: 32px; padding: 6px 12px; border: 1px solid rgba(143, 160, 168, .24); border-radius: 999px; background: transparent; color: var(--ink-muted); font-size: 12px; cursor: pointer; }
.bg-tab.on { border-color: rgba(216, 171, 90, .6); color: var(--ink-gold); background: rgba(216, 171, 90, .12); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
.bg-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.bg-card h3 { margin: 0 0 7px; font-size: 13.5px; font-weight: 500; color: var(--ink-gold); }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pills { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.pill.locked { color: var(--ink-muted); border-color: rgba(143, 160, 168, .3); }
.pill.rarity-rare { color: #7bb8ec; border-color: rgba(79, 157, 224, .5); }
.pill.rarity-epic { color: #c69ceb; border-color: rgba(176, 110, 232, .5); }
.pill.rarity-legendary { color: #e9bf6f; border-color: rgba(224, 166, 58, .6); }
.pill-inline { display: inline-block; font-size: 10.5px; color: var(--ink-gold); margin: 3px 0; }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.hint { font-size: 11.5px; }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.warn-note { margin: 5px 0; font-size: 11px; color: #e79b88; }
.stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin-bottom: 7px; }
.stats-grid > div { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; display: grid; gap: 2px; font-size: 11.5px; }
.stats-grid span { font-size: 10.5px; color: var(--ink-muted); }
.stats-grid strong { font-weight: 500; color: var(--ink-paper); }
.stats-grid em { font-style: normal; font-size: 10.5px; color: var(--ink-muted); }
.list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 8px; }
.mini-list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 5px; font-size: 11.5px; }
.mini-list li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.row-item { padding: 10px 11px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 9px; background: rgba(10, 15, 19, .45); }
.life-box, .event-box, .gen-box { margin-top: 7px; padding: 7px 9px; border-left: 2px solid rgba(216, 171, 90, .35); background: rgba(216, 171, 90, .05); border-radius: 0 6px 6px 0; }
.marks { margin: 5px 0 0; padding-left: 16px; font-size: 11px; color: var(--ink-muted); line-height: 1.6; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.board { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 6px; }
.confirm-overlay { position: absolute; inset: 0; z-index: 3; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .72); }
.confirm-box { width: min(400px, 100%); padding: 16px; display: grid; gap: 8px; }
.confirm-box h3 { margin: 0; font-size: 15px; font-weight: 500; color: var(--ink-gold); }
.confirm-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.bg-input { width: 100%; min-height: 34px; padding: 6px 9px; border: 1px solid rgba(143, 160, 168, .35); border-radius: 7px; background: rgba(4, 8, 11, .6); color: var(--ink-paper); font-size: 12px; box-sizing: border-box; }
.bg-btn:focus-visible, .bg-tab:focus-visible, .icon-btn:focus-visible, .bg-input:focus-visible { outline: 2px solid var(--ink-gold); outline-offset: 2px; }
@media (max-width: 480px) {
  .bg-overlay { padding: 8px; }
  .bg-dialog { max-height: calc(100vh - 16px); }
  .stats-grid { grid-template-columns: 1fr; }
  .bg-head, .bg-body { padding-left: 12px; padding-right: 12px; }
}
</style>

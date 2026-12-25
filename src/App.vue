<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { TavernEngine, CameraMode, HallStats, PickResult } from './scene/engine'
import {
  activeScene,
  isLive,
  mainAdventurerId,
  refreshMainAdventurer,
  layout,
  loadMenu,
  mode,
  modeLabel,
  refreshSeats,
  seats,
  seatedCount,
  serverTime,
  startPolling,
  statusMessage,
  stopPolling,
  switchScene,
} from './data/tavern-store'
import type { SceneId } from './data/placement'
import { PRESET_LABELS, type EnvPresetName } from './scene/world/presets'
import { auctionAvailable, auctionBuilding, buildingError, buildings, loadBuildings, marketBuilding, marketAvailable } from './data/town-store'
import { AMBIENCE_ANCHORS, AMBIENT_CATS } from './data/anchors'
import SeatPanel from './components/SeatPanel.vue'
import AnchorPanel from './components/AnchorPanel.vue'
import CatPanel from './components/CatPanel.vue'
import AdventurePanel from './components/AdventurePanel.vue'
import BuildingPanel from './components/BuildingPanel.vue'
// Heavy panels and the three.js scene are split into their own chunks: the poster/login path
// and the first character gate should not download the WebGL world or the market UI.
const MarketPanel = defineAsyncComponent(async () => (await import('./components/MarketPanel.vue')).default)
const AuctionPanel = defineAsyncComponent(async () => (await import('./components/AuctionPanel.vue')).default)
const EvidenceAtlas = defineAsyncComponent(async () => (await import('./components/EvidenceAtlas.vue')).default)
const Enrollment = defineAsyncComponent(async () => (await import('./components/Enrollment.vue')).default)
import BeastPanel from './components/BeastPanel.vue'
import HallHud from './components/HallHud.vue'
import AuthGate from './components/AuthGate.vue'
import FirstNight from './components/FirstNight.vue'
import SecondNight from './components/SecondNight.vue'
import JourneyLamp from './components/JourneyLamp.vue'
import WayfarerDialogue from './components/WayfarerDialogue.vue'
import SocialFolio from './components/SocialFolio.vue'
import CranePost from './components/CranePost.vue'
import { validId } from './api/journal'
import { socialSimulator } from './api/social'
import { setSocialScope, socialReady, socialUnread } from './data/social-store'
import { setPartyScope, partyInvitationCount } from './data/party-store'
import { folio, closeFolio, openPost, openProfile } from './data/folio'
import { invalidateRoster } from './data/tavern-store'
import { journey, useJourney } from './data/journey'
import { displayName, guest, isSignedIn, session, signOut } from './data/auth-store'
import { beginFirstNight, cancelFirstNightTimers, firstNight, goToHearing, replayFirstNight } from './data/first-night'
import { beginSecondNight, secondNight, secondNightLabel, secondNightUnlocked, teaNotes } from './data/second-night'
import { mountAudio } from './data/audio'
import SoundSettings from './components/SoundSettings.vue'
import LanguageSwitch from './components/LanguageSwitch.vue'
import { t, tp } from './data/i18n'
import { setEvidenceScope } from './data/evidence'

// Check the roster on restored sessions as well as fresh sign-ins.
const gateOpen = ref(!isSignedIn.value && !guest.value)
const enrolling = ref(isSignedIn.value)
const trading = ref(false)
const auctionOpen = ref(false)
const marketLogin = ref(false)
const auctionLogin = ref(false)
const menuOpen = ref(false)
const showHud = ref(false)
const debugUi = new URLSearchParams(window.location.search).has('debug')
const noticeNudge = ref(firstNight.seen)
const teaNoteOpen = ref(false)
const nextChapter = computed(() => secondNightUnlocked.value &&
  (!secondNight.completed || secondNight.sourceChoice !== firstNight.keepsake))
const teaNote = computed(() => firstNight.keepsake ? teaNotes[firstNight.keepsake] : '')
const canvasHost = ref<HTMLElement | null>(null)
const engine = shallowRef<TavernEngine | null>(null)
const hoverLabel = ref<string | null>(null)
const activeSeatKey = ref<string | null>(null)
const activeAnchorKey = ref<string | null>(null)
const activeCatKey = ref<string | null>(null)
const loading = ref(true)
const loadError = ref<string | null>(null)
const hallStats = ref<HallStats | null>(null)
const fpsStats = ref<{ frames: number; avg: number; min: number; p50: number; p95: number; ms: number } | null>(null)
const cameraMode = ref<CameraMode>('fps')
const sceneFade = ref(false)
const adventureOpen = ref(false)
const evidenceOpen = ref(false)
const evidenceInitialAct = ref<'forge' | 'portrait' | 'atlas'>('forge')
let pendingEvidenceAct = new URLSearchParams(window.location.search).get('evidence')
const keeperOpen = ref(false)
const keeperLogin = ref(false)
const requestedEntry = ref<{ adventurerId: number; logId: number }>()
// The last verified character, kept so a fallen main can still open its letter.
const lastAdventurerId = ref<number | null>(null)
const letterReady = computed(() => journey.value?.phase === 'completed' || journey.value?.phase === 'failed')
let visitKeeperOnArrival = false
type AdventureDeskTab = 'status' | 'inventory' | 'journal' | 'adventure' | 'commissions' | 'characters' | 'party'
const adventureInitialTab = ref<AdventureDeskTab>('adventure')
const activePlotId = ref<number | null>(null)
const beastOpen = ref(false)
const isDev = import.meta.env.DEV
const pointerLocked = ref(false)
const atmosphere = ref<EnvPresetName>('afternoon')
const autoAtmosphere = ref(false)
const isTouch = ref(false)
const joy = ref({ x: 0, y: 0 })
const joyOrigin = { x: 0, y: 0 }
const lookDrag = { active: false, x: 0, y: 0, startX: 0, startY: 0 }

const activeSeat = computed(() => seats.find((s) => s.seat_key === activeSeatKey.value) ?? null)
const activeAnchor = computed(() => {
  const key = activeAnchorKey.value
  if (!key) return null
  const known = AMBIENCE_ANCHORS.find((a) => a.key === key)
  if (known) return known
  // 洞府的 12 个 room_* 是独立可点的门牌锚点；给它们一个只读说明面板。
  if (key.startsWith('room_')) {
    const room = layout.value.tables.find((t) => t.key === key)
    return {
      key,
      label: room?.label ?? key,
      surface: 'dormitory',
      hint: 'A private cave dwelling. Bed occupancy follows the server snapshot; this client only displays it.',
    }
  }
  if (key === 'pool') {
    return { key, label: 'Spirit Spring', surface: 'hot-spring', hint: 'Three spring pools: one broad moonlit pool and two smaller steaming pools.' }
  }
  if (key === 'tea') {
    return { key, label: 'Tea Counter', surface: 'tea-house', hint: 'The tea master\'s counter: copper kettle, jars and cups under a warm paper lamp.' }
  }
  return null
})
const activeCat = computed(() => AMBIENT_CATS.find((c) => c.key === activeCatKey.value) ?? null)

function closeAll() {
  closeFolio()
  keeperOpen.value = false
  activeSeatKey.value = null
  activeAnchorKey.value = null
  activeCatKey.value = null
  adventureOpen.value = false
  evidenceOpen.value = false
  activePlotId.value = null
  trading.value = false
  auctionOpen.value = false
  beastOpen.value = false
}

function onPick(result: PickResult | null) {
  if (gateOpen.value || enrolling.value || sceneFade.value || secondNight.stage !== 'closed') return
  menuOpen.value = false
  if (!result) {
    closeAll()
    return
  }
  if (result.kind === 'story') {
    if (result.action === 'mara' && firstNight.stage === 'arrival') {
      goToHearing()
    }
    return
  }
  if (result.kind === 'seat') {
    activeAnchorKey.value = null
    activeCatKey.value = null
    closeAll()
    activeSeatKey.value = result.seatKey
    engine.value?.focusSeat(result.seatKey)
    const occupant = activeSeat.value?.adventurer
    if (activeScene.value === 'tavern_hall' && occupant && !occupant.is_mine) openProfile(occupant.id)
    return
  }
  if (result.kind === 'anchor') {
    activeSeatKey.value = null
    activeCatKey.value = null
    if (result.anchorKey === 'wayfarers' && activeScene.value === 'town') return visitKeeper()
    if (activeScene.value === 'tavern_hall') {
      if (result.anchorKey === 'door') return guest.value ? visitKeeper() : openAdventureDesk()
      if (result.anchorKey === 'window' && isSignedIn.value) return openAdventureDesk('journal')
    }
    if (result.anchorKey.startsWith('plot:')) {
      const id = Number(result.anchorKey.slice(5))
      if (id === marketBuilding.value?.id && marketAvailable.value && isSignedIn.value) return openMarket()
      if (id === auctionBuilding.value?.id && auctionAvailable.value && isSignedIn.value) return openAuction()
      closeAll()
      activePlotId.value = id
      return
    }
    if (result.anchorKey === 'board') {
      void readHallNotice()
      return
    }
    activeAnchorKey.value = result.anchorKey
    return
  }
  activeSeatKey.value = null
  activeAnchorKey.value = null
  activeCatKey.value = result.catKey
}

function syncSceneSeats() {
  engine.value?.syncSeats()
}

function toggleCameraMode() {
  const next: CameraMode = cameraMode.value === 'fps' ? 'orbit' : 'fps'
  cameraMode.value = next
  engine.value?.setCameraMode(next)
}

function summonBeast(beast: { name: string; species?: string | null }, look: { hue: number; pattern: number; motifs: string[]; rarityColor: number; source: 'server' | 'derived' }) {
  engine.value?.summonBeast(beast, look)
}

function playCue(kind: 'breakthrough' | 'alchemy' | 'alchemy-fail' | 'portal') {
  engine.value?.playCue(kind)
}

function lockPointer() {
  cameraMode.value = 'fps'
  engine.value?.lockPointer()
  pointerLocked.value = engine.value?.isPointerLocked() ?? false
}

function onJoyDown(event: PointerEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  joyOrigin.x = rect.left + rect.width / 2
  joyOrigin.y = rect.top + rect.height / 2
  updateJoy(event)
}

function updateJoy(event: PointerEvent) {
  const dx = (event.clientX - joyOrigin.x) / 54
  const dy = (event.clientY - joyOrigin.y) / 54
  const len = Math.hypot(dx, dy)
  const k = len > 1 ? 1 / len : 1
  joy.value = { x: dx * k, y: -dy * k }
  engine.value?.moveInput(joy.value.x, joy.value.y)
}

function onJoyUp() {
  joy.value = { x: 0, y: 0 }
  engine.value?.moveInput(0, 0)
}

function onLookDown(event: PointerEvent) {
  lookDrag.startX = event.clientX
  lookDrag.startY = event.clientY
  lookDrag.active = true
  lookDrag.x = event.clientX
  lookDrag.y = event.clientY
}

function onLookMove(event: PointerEvent) {
  if (!lookDrag.active) return
  engine.value?.lookInput(event.clientX - lookDrag.x, event.clientY - lookDrag.y)
  lookDrag.x = event.clientX
  lookDrag.y = event.clientY
}

function onLookUp() {
  lookDrag.active = false
}

// The touch look zone covers the right half of the market. Forward taps, not drags.
function finishLook(event: PointerEvent) {
  if (!lookDrag.active) return
  onLookUp()
  if (Math.hypot(event.clientX - lookDrag.startX, event.clientY - lookDrag.startY) > 6) return
  const hit = engine.value?.pickAt(event.clientX, event.clientY)
  if (activeScene.value === 'tavern_hall' && hit?.result?.kind === 'seat') onPick(hit.result)
  if (hit?.result?.kind === 'anchor' && (hit.result.anchorKey === 'wayfarers' || hit.result.anchorKey.startsWith('plot:'))) onPick(hit.result)
}

function pickAtmosphere(name: EnvPresetName) {
  atmosphere.value = name
  autoAtmosphere.value = false
  engine.value?.setAtmosphere(name)
}

// 坊市保留原有五档+自动；五景只暴露真正接通的日光/夜灯两档，绝不留假控件。
const atmosphereOptions = computed<{ value: string; label: string }[]>(() => {
  if (activeScene.value === 'town') {
    return [
      { value: 'auto', label: t('Auto') },
      ...(Object.keys(PRESET_LABELS) as EnvPresetName[]).map((value) => {
        const label = PRESET_LABELS[value]
        return { value, label: t(label) }
      }),
    ]
  }
  return [
    { value: 'afternoon', label: t('Daylight') },
    { value: 'night', label: t('Lantern night') },
  ]
})

function onAtmosphereChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (value === 'auto') {
    autoAtmosphere.value = true
    engine.value?.setAtmosphereAuto(true)
    atmosphere.value = engine.value?.atmosphereNow() ?? atmosphere.value
  } else if (Object.hasOwn(PRESET_LABELS, value)) {
    pickAtmosphere(value as EnvPresetName)
  }
}

function resetView() {
  closeAll()
  engine.value?.resetView()
}

function openAnchorFromHud(anchorKey: string) {
  onPick({ kind: 'anchor', anchorKey })
}

function focusSeatFromHud(seatKey: string) {
  activeAnchorKey.value = null
  activeCatKey.value = null
  activeSeatKey.value = seatKey
  engine.value?.focusSeat(seatKey)
}

function openGateAfterSignOut() {
  stopPolling()
  menuOpen.value = false
  closeAll()
  if (isSignedIn.value) {
    signOut()
    // Drop all account-scoped scene instances and pending responses together.
    window.location.reload()
    return
  }
  if (activeScene.value !== 'tavern_hall') void switchScene('tavern_hall')
  gateOpen.value = true
}

function followMaraNote() {
  closeAll()
  void switchScene('tea_house')
}

function openSecondNight() {
  if (!secondNightUnlocked.value || sceneFade.value || secondNight.stage !== 'closed') return
  menuOpen.value = false
  closeAll()
  onJoyUp()
  onLookUp()
  beginSecondNight()
  if (activeScene.value !== 'tea_house') void switchScene('tea_house', { localStory: true })
}

// Wait for the new venue before lighting the counter; restore the player’s light on exit.
const readingSecondNight = computed(() => secondNight.stage !== 'closed' && activeScene.value === 'tea_house' && !sceneFade.value)
watch(readingSecondNight, (reading, _, onCleanup) => {
  if (!reading || !engine.value) return
  const venue = engine.value
  const previous = venue.atmosphereNow()
  venue.setAtmosphere('night')
  venue.walkToAnchor('tea')
  teaNoteOpen.value = false
  cameraMode.value = 'fps'
  onCleanup(() => venue.setAtmosphere(previous))
}, { flush: 'post' })

watch(
  () => [readingSecondNight.value, secondNight.stage, secondNight.keepsake, secondNight.response] as const,
  ([reading, stage, source, ending]) => {
    if (!engine.value) return
    if (!reading) engine.value.setSecondNight('closed', null, null)
    else engine.value.setSecondNight(stage, source, ending)
  },
  { flush: 'post' },
)


function maybeBeginFirstNight() {
  if (!loading.value && !loadError.value && !gateOpen.value && !enrolling.value && !firstNight.seen && firstNight.stage === 'closed') beginFirstNight()
}

function onGateEntered() {
  gateOpen.value = false
  menuOpen.value = false
  if (isSignedIn.value) enrolling.value = true
  else enterAfterRoster()
}

function enterAfterRoster() {
  enrolling.value = false
  if (marketLogin.value) {
    marketLogin.value = false
    if (isSignedIn.value) void renderScene('town', 'trade')
    else if (marketBuilding.value) activePlotId.value = marketBuilding.value.id
    return
  }
  if (auctionLogin.value) {
    auctionLogin.value = false
    if (isSignedIn.value) void renderScene('town').then(() => openAuction())
    else if (auctionBuilding.value) activePlotId.value = auctionBuilding.value.id
    return
  }
  if (keeperLogin.value) {
    keeperLogin.value = false
    // The guest market uses a sample. Rebuild it with the current account’s buildings.
    if (isSignedIn.value) void renderScene('town', 'desk')
    else meetKeeper()
    return
  }
  maybeBeginFirstNight()
}

function showStoryStatus() {
  // Finishing the local chapter also closes scene panels in its stage watcher.
  void nextTick(() => openAdventureDesk('status'))
}

async function replayOpening() {
  if (activeScene.value !== 'tavern_hall') {
    await switchScene('tavern_hall')
  }
  menuOpen.value = false
  closeAll()
  replayFirstNight()
}

function faceKeeper() {
  onJoyUp()
  onLookUp()
  if (document.pointerLockElement) document.exitPointerLock()
  engine.value?.walkToAnchor('wayfarers')
  cameraMode.value = 'fps'
}

function meetKeeper() {
  closeAll()
  faceKeeper()
  keeperOpen.value = true
}

function visitKeeper() {
  if (sceneFade.value) return
  menuOpen.value = false
  noticeNudge.value = false
  if (activeScene.value === 'town') return meetKeeper()
  visitKeeperOnArrival = true
  void switchScene('town')
}

function askForPassage() {
  if (guest.value) {
    closeAll()
    keeperLogin.value = true
    gateOpen.value = true
    return
  }
  openJourney()
}

function openJourney() {
  if (journey.value?.phase === 'forming') return openAdventureDesk('party')
  const progress = journey.value
  if (progress?.logId) return openAdventureDesk('journal', progress.logId)
  if (progress?.phase === 'checking') return openAdventureDesk('journal')
  openAdventureDesk()
}

function followLamp() {
  if (!journey.value && (guest.value || activeScene.value === 'town')) return visitKeeper()
  openJourney()
}

function openAdventureDesk(tab: AdventureDeskTab = 'adventure', logId?: number) {
  closeAll()
  if (document.pointerLockElement) document.exitPointerLock()
  noticeNudge.value = false
  menuOpen.value = false
  if (activeScene.value === 'tavern_hall' && tab === 'commissions') engine.value?.walkToAnchor('board')
  // Opening a letter clears the unread flag. Keep the requested entry stable.
  // A fallen character is no longer the main, but the letter still names it.
  // AdventurePanel verifies this id against the account's own roster before using it.
  const adventurerId = mainAdventurerId.value ?? lastAdventurerId.value
  requestedEntry.value = logId && adventurerId ? { adventurerId, logId } : undefined
  adventureInitialTab.value = tab
  adventureOpen.value = true
}

function openEvidence(act: 'forge' | 'portrait' | 'atlas' = 'forge') {
  closeAll()
  if (document.pointerLockElement) document.exitPointerLock()
  onJoyUp()
  onLookUp()
  menuOpen.value = false
  noticeNudge.value = false
  evidenceInitialAct.value = act
  evidenceOpen.value = true
}

function openMarket() {
  if (activeScene.value !== 'town' || !marketBuilding.value) return
  closeAll()
  menuOpen.value = false
  onJoyUp()
  onLookUp()
  if (document.pointerLockElement) document.exitPointerLock()
  if (!marketAvailable.value) {
    activePlotId.value = marketBuilding.value.id
  } else if (!isSignedIn.value) {
    marketLogin.value = true
    gateOpen.value = true
  } else if (!mainAdventurerId.value) {
    openAdventureDesk('characters')
  } else {
    trading.value = true
  }
}

function openAuction() {
  if (activeScene.value !== 'town' || !auctionBuilding.value) return
  closeAll()
  menuOpen.value = false
  onJoyUp()
  onLookUp()
  if (document.pointerLockElement) document.exitPointerLock()
  if (!auctionAvailable.value) {
    activePlotId.value = auctionBuilding.value.id
  } else if (!isSignedIn.value) {
    auctionLogin.value = true
    gateOpen.value = true
  } else if (!mainAdventurerId.value) {
    openAdventureDesk('characters')
  } else {
    auctionOpen.value = true
  }
}

let sceneRequest = 0
async function renderScene(id: SceneId, arrival?: 'keeper' | 'desk' | 'trade') {
  const instance = engine.value
  if (!instance) return
  const request = ++sceneRequest
  const isCurrent = () => request === sceneRequest && activeScene.value === id && engine.value === instance
  sceneFade.value = true
  menuOpen.value = false
  hoverLabel.value = null
  teaNoteOpen.value = id === 'tea_house'
  closeAll()
  try {
    if (id === 'town') await loadBuildings()
    if (!isCurrent()) return
    const stats = id === 'town' ? await instance.loadTown(buildings.value) : await instance.loadScene(id)
    if (!isCurrent()) return
    hallStats.value = stats
    if (firstNight.stage !== 'closed') instance.setFirstNight(firstNight.stage, firstNight.choice)
    atmosphere.value = instance.atmosphereNow()
    autoAtmosphere.value = id === 'town' && instance.atmosphereAuto()
    if (arrival === 'keeper') meetKeeper()
    if (arrival === 'trade') openMarket()
    if (arrival === 'desk') {
      faceKeeper()
      openAdventureDesk()
    }
  } catch (error) {
    if (!isCurrent() || (error instanceof DOMException && error.name === 'AbortError' && error.message === 'Superseded scene')) return
    loadError.value = error instanceof Error ? error.message : String(error)
  } finally {
    window.setTimeout(() => { if (isCurrent()) sceneFade.value = false }, 220)
  }
}

function readHallNotice() {
  if (activeScene.value !== 'tavern_hall' || sceneFade.value) return
  openAdventureDesk('commissions')
}

let starting = false
async function startApp() {
  if (engine.value || starting || !canvasHost.value) return
  starting = true
  try {
    // Keep three.js and every world/venue builder out of the initial bundle.
    const { TavernEngine } = await import('./scene/engine')
    if (engine.value || !canvasHost.value) return
    const instance = new TavernEngine(canvasHost.value, {
      onPick,
      onHover: (label) => {
        hoverLabel.value = label
      },
      onReady: (stats) => {
        hallStats.value = stats
        loading.value = false
        if (debugUi) void instance.measureFps(300).then((result) => {
          fpsStats.value = result
          console.log(`[perf] 300 frames: avg ${result.avg}fps, min ${result.min}, median ${result.p50}, p95 ${result.p95}, avg frame ${result.ms}ms`)
        })
      },
    })
    engine.value = instance
    if (import.meta.env.DEV) {
      ;(window as unknown as { __tavern?: TavernEngine }).__tavern = instance
    }
    // The hallUi watcher controls the lifetime of seat polling.
    watch(
      seats,
      () => {
        instance.syncSeats()
      },
      { deep: true },
    )
    // 场景切换（C5）：先淡出，再重建，再淡入，避免白屏
    watch(activeScene, (id) => {
      const guided = id === 'town' && visitKeeperOnArrival
      visitKeeperOnArrival = false
      void renderScene(id, guided ? 'keeper' : undefined)
    })
    void instance.load().then(() => {
      atmosphere.value = instance.atmosphereNow()
      autoAtmosphere.value = false
      if (gateOpen.value && !firstNight.seen) instance.setFirstNight('arrival', null)
      instance.setFirstNightKeepsake(firstNight.completed ? firstNight.keepsake : null)
      maybeBeginFirstNight()
    }).catch((error: unknown) => {
      loading.value = false
      loadError.value = error instanceof Error ? error.message : String(error)
      console.error('[assets] hall .glb load failed', error)
    })
  } catch (error) {
    loading.value = false
    loadError.value = error instanceof Error ? error.message : String(error)
    console.error('[assets] scene engine import failed', error)
  } finally {
    starting = false
  }
}

let unmountAudio: (() => void) | undefined
onMounted(() => {
  isTouch.value = window.matchMedia('(pointer: coarse)').matches
  unmountAudio = mountAudio()
  void nextTick().then(startApp)
})

watch(
  () => [firstNight.stage, firstNight.choice] as const,
  ([stage, choice]) => {
    closeAll()
    menuOpen.value = false
    if (!engine.value) return
    engine.value.setFirstNight(stage, choice)
    if (stage === 'closed') {
      engine.value.setFirstNightKeepsake(firstNight.completed ? firstNight.keepsake : null)
      if (firstNight.seen) noticeNudge.value = true
    }
  },
)

onBeforeUnmount(() => {
  setSocialScope(null)
  setPartyScope(null)
  unmountAudio?.()
  cancelFirstNightTimers()
  stopPolling()
  engine.value?.dispose()
  engine.value = null
})

const hallUi = computed(() => !gateOpen.value && !enrolling.value && !loading.value && !loadError.value && firstNight.seen && firstNight.stage === 'closed' && secondNight.stage === 'closed')
const liveTravel = computed(() => hallUi.value && isLive.value && !guest.value)
const owner = computed(() => session.value ? String(session.value.user.id) : '')
watch(session, invalidateRoster, { flush: 'sync' })
watch(session, (account) => setEvidenceScope(account?.user.id ?? null), { immediate: true, flush: 'sync' })
watch([session, mainAdventurerId], ([account, id]) => {
  if (!account) {
    lastAdventurerId.value = null
    return
  }
  if (validId(id)) lastAdventurerId.value = id
}, { flush: 'sync', immediate: true })
watch([liveTravel, session, mainAdventurerId], ([live, account, id]) => {
  closeFolio()
  const scope = live && validId(account?.user.id) && validId(id)
    ? { accountId: account.user.id, adventurerId: id, enabled: true } : null
  setSocialScope(socialSimulator ? scope : null)
  setPartyScope(scope)
}, { immediate: true, flush: 'sync' })
watch(folio, page => {
  if (!page) return
  onJoyUp()
  onLookUp()
  if (document.pointerLockElement) document.exitPointerLock()
})
useJourney(liveTravel, mainAdventurerId, owner)
watch(liveTravel, enabled => {
  if (enabled && mainAdventurerId.value === null && !adventureOpen.value) void refreshMainAdventurer()
}, { immediate: true })
const clearView = computed(() => !folio.value && !trading.value && !auctionOpen.value && !sceneFade.value && !adventureOpen.value && !evidenceOpen.value && !keeperOpen.value && !menuOpen.value &&
  !activeSeat.value && !activeAnchor.value && !activeCat.value && !beastOpen.value && activePlotId.value === null)
const showHallPrompt = computed(() => activeScene.value === 'tavern_hall' && noticeNudge.value && !journey.value)

watch(hallUi, (visible) => {
  if (!visible) return stopPolling()
  startPolling()
  void loadMenu()
  if (pendingEvidenceAct === 'forge' || pendingEvidenceAct === 'portrait' || pendingEvidenceAct === 'atlas') {
    const act = pendingEvidenceAct
    pendingEvidenceAct = null
    openEvidence(act)
  }
})

const clockText = computed(() => {
  const d = new Date(serverTime.value)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
})
</script>

<template>
  <div class="stage">
    <div ref="canvasHost" class="canvas-host" />

    <div v-if="loading && !gateOpen && !enrolling" class="loading-card">
      <div class="loading-mark">{{ t('Lighting the lamps') }}</div>
      <div class="loading-bar"><span /></div>
      <small>{{ t('Preparing the hall') }}</small>
    </div>
    <div v-else-if="loadError" class="loading-card error">
      <div class="loading-mark">{{ t('Asset load failed') }}</div>
      <small>{{ loadError }}</small>
    </div>

    <div class="vignette" />
    <div class="scene-fade" :class="{ on: sceneFade }" />

    <template v-if="hallUi">
      <header class="topbar quiet-topbar">
        <nav v-if="clearView" class="fieldbook" :aria-label="t('My adventurer')">
          <button type="button" data-action="open-status" @click="openAdventureDesk('status')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M3 21c0-10 18-10 18 0M8 14l5 7 3-7"/></svg>
            {{ t('My status') }}
          </button>
          <button type="button" data-action="open-inventory" @click="openAdventureDesk('inventory')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 6 2q6 3 12 0l-3 5c9 7 8 15-3 15S0 14 9 7ZM7 7h10m-7 8h4"/></svg>
            {{ t('Items') }}
          </button>
          <button type="button" data-action="open-journal" :class="{ unread: letterReady }" @click="openAdventureDesk('journal')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18a2 2 0 0 0 2 2h14V3H5a2 2 0 0 0-2 2v13Zm0 0a2 2 0 0 1 2-2h14M7 3v13m4-9h5m-5 4h4"/></svg>
            {{ t('Adventure log') }}
          </button>
          <button type="button" data-action="open-evidence" @click="openEvidence('forge')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4V3Zm3 6h6m-6 3h6"/></svg>
            {{ t('Proof') }}
          </button>
          <button v-if="activeScene === 'town' && marketAvailable" type="button" data-action="open-market" @click="openMarket">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10h18M5 10v10h14V10M8 10V6l2-3h4l2 3v4M9 15h2m2 0h2"/></svg>
            {{ t('Trade') }}
          </button>
        </nav>
        <div class="topbar-right">
          <LanguageSwitch />
          <div class="top-select-wrap">
            <select
              class="top-select"
              :aria-label="t('Light')"
              :value="autoAtmosphere ? 'auto' : atmosphere"
              @change="onAtmosphereChange"
            >
              <option v-for="option in atmosphereOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <span class="top-select-caret" aria-hidden="true" />
          </div>
          <button class="ghost-btn" data-action="toggle-hall-menu" @click="menuOpen = !menuOpen">{{ menuOpen ? t('Close') : t('Hall menu') }}</button>
        </div>
      </header>

      <Transition name="slide">
        <aside v-if="menuOpen" class="hall-menu panel" :aria-label="t('Hall menu')">
          <header class="menu-head">
            <div>
            <p class="menu-eyebrow">{{ tp('Xianxia Tavern · {name}', { name: displayName || t('Guest') }) }}</p>
              <h2>{{ layout.label }}</h2>
            </div>
            <button class="menu-close" :aria-label="t('Close hall menu')" @click="menuOpen = false">×</button>
          </header>

          <section class="menu-section">
            <p class="menu-label">{{ t('Places') }}</p>
            <div class="menu-grid">
              <button
                v-for="s in ([['tavern_hall', 'Hall'], ['tea_house', 'Tea House'], ['hot_spring', 'Spring'], ['dorm', 'Dormitory'], ['skill_school', 'Artisans'], ['town', 'Market']] as [SceneId, string][])"
                :key="s[0]"
              :data-scene="s[0]"
                class="menu-item"
                :class="{ on: activeScene === s[0] }"
                @click="menuOpen = false; closeAll(); switchScene(s[0])"
              >{{ t(s[1]) }}</button>
            </div>
          </section>
          <section v-if="secondNightUnlocked" class="menu-section">
            <p class="menu-label">{{ t('Local story · Tea house') }}</p>
            <button class="menu-chip" data-action="open-second-night-hall" @click="openSecondNight">{{ t(secondNightLabel) }} →</button>
          </section>

          <section class="menu-section">
            <p class="menu-label">{{ t('Explore') }}</p>
            <div class="menu-chips">
              <button class="menu-chip" data-action="visit-wayfarers" @click="visitKeeper">{{ t('Wayfarers · Market') }}</button>
              <button class="menu-chip" @click="toggleCameraMode">{{ cameraMode === 'fps' ? t('Orbit view') : t('Walk mode') }}</button>
              <button v-if="cameraMode === 'fps'" class="menu-chip" @click="lockPointer">{{ t('Lock mouse') }}</button>
              <button v-if="isSignedIn" class="menu-chip" @click="menuOpen = false; beastOpen = true">{{ t('Beasts') }}</button>
              <button v-if="isSignedIn" class="menu-chip" data-action="open-adventure-desk" @click="openAdventureDesk('adventure')">{{ t('Adventure desk') }}</button>
              <button v-if="isSignedIn" class="menu-chip" data-action="open-status-menu" @click="openAdventureDesk('status')">{{ t('My status') }}</button>
              <button v-if="isSignedIn" class="menu-chip" data-action="open-inventory-menu" @click="openAdventureDesk('inventory')">{{ t('Items') }}</button>
              <button v-if="isSignedIn && activeScene === 'town' && marketAvailable" class="menu-chip" data-action="open-market-menu" @click="openMarket">{{ t('Trade at the market') }}</button>
              <button v-if="isSignedIn && activeScene === 'town' && auctionAvailable" class="menu-chip" data-action="open-auction-menu" @click="openAuction">{{ t('Hidden auction') }}</button>
              <button v-if="isSignedIn" class="menu-chip" data-action="open-adventure-log" @click="openAdventureDesk('journal')">{{ t('Adventure log') }}</button>
              <button class="menu-chip" data-action="open-evidence-menu" @click="openEvidence('forge')">{{ t('Ledger of proof · local demonstration') }}</button>
              <button v-if="isSignedIn" class="menu-chip" data-action="open-parties" @click="openAdventureDesk('party')">{{ t('Parties & invitations') }}</button>
              <button v-if="socialReady" class="menu-chip" data-action="open-mail" @click="menuOpen = false; openPost()">{{ tp('Paper cranes · {n}', { n: socialUnread || t('Letters') }) }}</button>
              <button v-if="activeScene === 'tavern_hall'" class="menu-chip" @click="readHallNotice">{{ t('Notice board') }}</button>
              <button class="menu-chip" @click="resetView">{{ t('To the door') }}</button>
              <button class="menu-chip" @click="showHud = !showHud">{{ showHud ? t('Hide seat HUD') : t('Show seat HUD') }}</button>
            </div>
          </section>

          <section class="menu-section">
            <p class="menu-label">{{ t('Sound') }}</p>
            <label class="compact-light">{{ t('Light') }}
              <select :value="autoAtmosphere ? 'auto' : atmosphere" @change="onAtmosphereChange">
                <option v-for="option in atmosphereOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <SoundSettings inline />
          </section>

          <section class="menu-section menu-account">
            <p class="menu-label">{{ t('Account') }}</p>
            <div class="menu-account-row">
              <span>{{ displayName || t('Guest') }}</span>
              <button class="menu-link" @click="openGateAfterSignOut">{{ guest ? t('Sign in') : t('Sign out') }}</button>
            </div>
            <p v-if="guest" class="menu-note">{{ t('Guest hall: stories are local. Sign in to keep a tavern of your own.') }}</p>
          </section>

          <section v-if="firstNight.seen" class="menu-section">
            <button class="menu-link" data-action="replay-night" @click="replayOpening">{{ t('Replay the first night') }}</button>
          </section>
        </aside>
      </Transition>

      <HallHud v-if="showHud" @open-anchor="openAnchorFromHud" @focus-seat="focusSeatFromHud" />

      <!-- D2 演出预演：只有 ?debug 时出现；普通玩家看不到调试栏 -->
      <div v-if="isDev && debugUi" class="cue-bar">
        <span>{{ t('Preview cues') }}</span>
        <button @click="playCue('breakthrough')">{{ t('Breakthrough') }}</button>
        <button @click="playCue('alchemy')">{{ t('Alchemy ✓') }}</button>
        <button @click="playCue('alchemy-fail')">{{ t('Alchemy ✗') }}</button>
        <button @click="playCue('portal')">{{ t('Secret realm') }}</button>
      </div>

      <div v-if="activeScene === 'town' && buildingError && !menuOpen" class="data-banner auth-error">
        <strong>{{ t('Market unavailable') }}</strong>
        <span>{{ buildingError }}</span>
        <button class="ghost-btn" @click="renderScene('town')">{{ t('Retry') }}</button>
      </div>

      <div v-else-if="!guest && mode !== 'live' && !loading && !menuOpen" class="data-banner" :class="mode">
        <strong>{{ t(modeLabel) }}</strong>
        <span>{{ statusMessage ? t(statusMessage) : t('Connecting to the backend…') }}</span>
        <button class="ghost-btn" @click="refreshSeats">{{ t('Retry') }}</button>
      </div>

      <div v-if="hoverLabel" class="hover-tip">{{ hoverLabel }}</div>
      <div v-else-if="!menuOpen && !noticeNudge" class="hover-tip muted">{{ t('WASD to walk · drag to look · click a seat or fixture') }}</div>

      <JourneyLamp v-if="clearView && !showHallPrompt && (!(teaNoteOpen && nextChapter) || !!journey)" @open="followLamp" />
      <CranePost v-if="clearView && liveTravel" :letters="socialUnread" :invitations="partyInvitationCount"
        @mail="openPost()" @invite="openAdventureDesk('party')" />
      <SocialFolio v-if="folio && liveTravel && mainAdventurerId" :first="folio" :me="mainAdventurerId"
        @close="closeFolio" @party="openAdventureDesk('party')" />

      <div v-if="clearView && showHallPrompt" class="hall-prompt">
        <div class="prompt-copy">
          <span class="prompt-eyebrow">{{ nextChapter ? t('The second night') : t('Wayfarers · Market') }}</span>
          <strong v-if="nextChapter">{{ t('Mara is waiting at the tea house.') }}</strong>
          <strong v-else>{{ t('The keeper by the tea house can find you company.') }}</strong>
        </div>
        <button v-if="nextChapter" class="prompt-go" data-action="continue-second-night" @click="openSecondNight">{{ t('Join Mara →') }}</button>
        <button class="prompt-go" data-action="find-companions" @click="visitKeeper">{{ t('Find companions →') }}</button>
        <button class="prompt-go secondary" data-action="read-hall-notice" @click="readHallNotice">{{ guest ? t('Mara’s note') : t('Commissions') }}</button>
        <button class="prompt-dismiss" :aria-label="t('Dismiss prompt')" @click="noticeNudge = false">×</button>
      </div>

      <div v-if="clearView && teaNoteOpen && secondNightUnlocked && nextChapter && !journey" class="hall-prompt tea-followup" data-tea-note>
        <div class="prompt-copy"><span class="prompt-eyebrow">{{ t('The tea master') }}</span><strong>{{ t(teaNote) }}</strong></div>
        <button class="prompt-go" data-action="open-second-night-tea" @click="openSecondNight">{{ t(secondNightLabel) }} →</button>
        <button class="prompt-dismiss" :aria-label="t('Close note')" @click="teaNoteOpen = false">×</button>
      </div>
      <div v-if="isTouch" class="touch-layer">
        <div
          class="joy"
          @pointerdown="onJoyDown"
          @pointermove="onJoyDown"
          @pointerup="onJoyUp"
          @pointercancel="onJoyUp"
        >
          <span class="joy-knob" :style="{ transform: `translate(${joy.x * 30}px, ${-joy.y * 30}px)` }" />
        </div>
        <div
          class="look-zone"
          @pointerdown="onLookDown"
          @pointermove="onLookMove"
          @pointerup="finishLook"
          @pointercancel="onLookUp"
        />
      </div>

      <Transition name="slide">
        <SeatPanel
          v-if="activeSeat"
          :seat="activeSeat"
          @close="activeSeatKey = null"
          @changed="syncSceneSeats"
        />
      </Transition>

      <Transition name="slide">
        <AnchorPanel
          v-if="activeAnchor"
          :anchor="activeAnchor"
          @close="activeAnchorKey = null"
        />
      </Transition>

      <Transition name="slide">
        <AdventurePanel v-if="adventureOpen" :key="adventureInitialTab" :initial-tab="adventureInitialTab"
          :initial-adventurer-id="requestedEntry?.adventurerId" :initial-log-id="requestedEntry?.logId"
          @close="adventureOpen = false" @tea="followMaraNote" @second-night="openSecondNight"
          @replay="replayOpening" @signin="openGateAfterSignOut" @evidence="openEvidence('forge')" />
      </Transition>

      <Transition name="slide">
        <BuildingPanel v-if="activePlotId !== null" :key="activePlotId" :building-id="activePlotId" @market="openMarket" @auction="openAuction" @close="activePlotId = null" />
      </Transition>

      <EvidenceAtlas v-if="evidenceOpen" :initial-act="evidenceInitialAct" @close="evidenceOpen = false" />

      <Transition name="slide">
        <MarketPanel v-if="trading" @close="trading = false" @inventory="openAdventureDesk('inventory')" />
      </Transition>

      <Transition name="slide">
        <AuctionPanel v-if="auctionOpen" @close="auctionOpen = false" />
      </Transition>

      <Transition name="slide">
        <BeastPanel v-if="beastOpen" @close="beastOpen = false" @summon="summonBeast" />
      </Transition>

      <Transition name="slide">
        <CatPanel
          v-if="activeCat"
          :cat="activeCat"
          @close="activeCatKey = null"
        />
      </Transition>

      <footer v-if="debugUi" class="footnote">
        <span>{{ hallStats ? tp('Scene: Blender GLB · {n}', { n: tp('{assets} assets / {tris} tris', { assets: hallStats.assets, tris: hallStats.triangles.toLocaleString() }) }) : tp('Scene: Blender GLB · {n}', { n: t('preparing') }) }}</span>
        <span v-if="fpsStats">{{ tp('Measured {avg}fps (300 frames)', { avg: fpsStats.avg }) }}</span>
        <span v-else>{{ t('Sampling fps…') }}</span>
        <span>{{ tp('Data: {mode}', { mode: t(modeLabel) }) }}</span>
      </footer>
    </template>
    <LanguageSwitch v-if="!hallUi && !readingSecondNight && !enrolling" fixed />

    <FirstNight @continue-story="openSecondNight" @status="showStoryStatus" />
    <SoundSettings v-if="gateOpen" class="gate-sound" />
    <SecondNight v-if="readingSecondNight" @market="visitKeeper" @status="showStoryStatus" />
    <WayfarerDialogue v-if="keeperOpen && !sceneFade" :guest="guest" :has-party="!!journey" :has-letter="letterReady"
      @close="keeperOpen = false" @status="openAdventureDesk('status')" @register="askForPassage" @parties="openAdventureDesk('party')" @journal="openAdventureDesk('journal', journey?.logId)" />
    <AuthGate v-if="gateOpen" :wayfarer="keeperLogin" @entered="onGateEntered" />
    <Enrollment v-else-if="enrolling" @done="enterAfterRoster" @signout="openGateAfterSignOut" />
  </div>
</template>

<style scoped>
.stage {
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}

.canvas-host {
  position: absolute;
  inset: 0;
}

.canvas-host :deep(canvas) {
  display: block;
  touch-action: none;
}

.loading-card {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 4;
  width: min(360px, calc(100vw - 40px));
  transform: translate(-50%, -50%);
  padding: 22px 24px 20px;
  border: 1px solid rgba(216, 171, 90, 0.34);
  border-radius: 14px;
  background: rgba(10, 15, 19, 0.88);
  box-shadow: 0 18px 60px rgba(0, 0, 0, 0.45);
  text-align: center;
  pointer-events: none;
}

.loading-card.error { border-color: rgba(210, 84, 74, 0.62); }

.loading-mark {
  color: var(--ink-gold);
  font-size: 16px;
  letter-spacing: 0.15em;
}

.loading-card small {
  display: block;
  margin-top: 12px;
  color: var(--ink-muted);
  font-size: 11px;
  line-height: 1.6;
}

.loading-bar {
  height: 3px;
  margin-top: 18px;
  overflow: hidden;
  border-radius: 99px;
  background: rgba(143, 160, 168, 0.18);
}

.loading-bar span {
  display: block;
  width: 42%;
  height: 100%;
  border-radius: inherit;
  background: var(--ink-gold);
  animation: loading-sweep 1.1s ease-in-out infinite;
}

@keyframes loading-sweep {
  0% { transform: translateX(-120%); }
  100% { transform: translateX(260%); }
}

.cue-bar {
  position: absolute;
  left: 22px;
  bottom: 18px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid rgba(143, 160, 168, 0.22);
  border-radius: 999px;
  background: rgba(10, 15, 19, 0.78);
  font-size: 11px;
  color: var(--ink-muted);
}

.cue-bar button {
  padding: 3px 9px;
  border: 1px solid rgba(216, 171, 90, 0.35);
  border-radius: 999px;
  background: transparent;
  color: var(--ink-gold);
  font-size: 11px;
}

.cue-bar button:hover {
  background: rgba(216, 171, 90, 0.14);
}

.mood-switch .scene-btn {
  padding: 4px 9px;
  font-size: 11.5px;
}

.mood-switch .auto-btn {
  border-left: 1px solid rgba(216, 171, 90, 0.22);
}

.scene-switch {
  display: flex;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ink-line);
  border-radius: 999px;
  background: rgba(12, 18, 22, 0.66);
}

.scene-btn {
  padding: 4px 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-muted);
  font-size: 12px;
  letter-spacing: 0.06em;
}

.scene-btn.on {
  background: rgba(216, 171, 90, 0.18);
  color: var(--ink-gold);
}

.scene-fade {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: #06090b;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.28s ease;
}

.scene-fade.on {
  opacity: 1;
}

.data-chip.live { color: var(--ink-jade); border-color: rgba(95, 174, 154, 0.45); }
.data-chip.offline { color: var(--ink-gold); border-color: rgba(216, 171, 90, 0.55); }
.data-chip.auth-error { color: var(--ink-blood); border-color: rgba(192, 86, 63, 0.6); }

.data-banner {
  position: absolute;
  left: 50%;
  top: 74px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 12px;
  transform: translateX(-50%);
  padding: 8px 10px 8px 16px;
  border: 1px solid rgba(216, 171, 90, 0.45);
  border-radius: 999px;
  background: rgba(14, 20, 24, 0.9);
  font-size: 12px;
  color: var(--ink-paper);
  pointer-events: auto;
}

.data-banner.offline { border-color: rgba(216, 171, 90, 0.55); }
.data-banner.auth-error { border-color: rgba(192, 86, 63, 0.7); }
.data-banner strong { color: var(--ink-gold); font-weight: 500; letter-spacing: 0.08em; }
.data-banner span { color: var(--ink-muted); }

.touch-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.joy {
  position: absolute;
  left: 22px;
  bottom: 72px;
  width: 108px;
  height: 108px;
  border: 1px solid var(--ink-line);
  border-radius: 50%;
  background: rgba(12, 18, 22, 0.42);
  pointer-events: auto;
  touch-action: none;
}

.joy-knob {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 44px;
  height: 44px;
  margin: -22px 0 0 -22px;
  border-radius: 50%;
  background: rgba(216, 171, 90, 0.62);
  box-shadow: 0 0 18px rgba(216, 171, 90, 0.35);
}

.look-zone {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 58%;
  height: 72%;
  pointer-events: auto;
  touch-action: none;
}

.vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(ellipse at 50% 45%, transparent 52%, rgba(5, 8, 10, 0.42) 100%),
    linear-gradient(to bottom, rgba(5, 8, 10, 0.28), transparent 18%, transparent 82%, rgba(5, 8, 10, 0.4));
}

.topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 22px;
  pointer-events: none;
}

.brand {
  display: flex;
  align-items: center;
  gap: 12px;
  pointer-events: auto;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 1px solid var(--ink-line);
  border-radius: 10px;
  color: var(--ink-gold);
  font-size: 20px;
  background: rgba(12, 18, 22, 0.7);
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.brand-text strong {
  font-size: 16px;
  letter-spacing: 0.08em;
}

.brand-text small {
  color: var(--ink-muted);
  font-size: 11px;
  letter-spacing: 0.06em;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
  pointer-events: auto;
}

.chip {
  padding: 6px 12px;
  border: 1px solid var(--ink-line);
  border-radius: 999px;
  font-size: 12px;
  color: var(--ink-paper);
  background: rgba(12, 18, 22, 0.66);
  letter-spacing: 0.04em;
}

.ghost-btn {
  padding: 6px 14px;
  border: 1px solid var(--ink-line);
  border-radius: 999px;
  background: rgba(12, 18, 22, 0.66);
  color: var(--ink-gold);
  font-size: 12px;
  letter-spacing: 0.06em;
  transition: background 0.2s, border-color 0.2s;
}

.ghost-btn:hover {
  background: rgba(216, 171, 90, 0.14);
  border-color: rgba(216, 171, 90, 0.55);
}

.top-select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.top-select {
  appearance: none;
  padding: 6px 28px 6px 14px;
  border: 1px solid var(--ink-line);
  border-radius: 999px;
  background: rgba(12, 18, 22, 0.66);
  color: var(--ink-gold);
  font-family: inherit;
  font-size: 12px;
  letter-spacing: 0.06em;
  cursor: pointer;
  color-scheme: dark;
}

.top-select:hover {
  background: rgba(216, 171, 90, 0.14);
  border-color: rgba(216, 171, 90, 0.55);
}

.top-select option {
  background: #111a1c;
  color: var(--ink-paper);
}

.top-select-caret {
  position: absolute;
  right: 12px;
  top: 50%;
  width: 5px;
  height: 5px;
  border-right: 1px solid var(--ink-gold);
  border-bottom: 1px solid var(--ink-gold);
  transform: translateY(-70%) rotate(45deg);
  pointer-events: none;
}

.hover-tip {
  position: absolute;
  left: 50%;
  bottom: 54px;
  transform: translateX(-50%);
  padding: 7px 16px;
  border-radius: 999px;
  border: 1px solid var(--ink-line);
  background: rgba(12, 18, 22, 0.78);
  font-size: 12px;
  letter-spacing: 0.05em;
  white-space: nowrap;
  pointer-events: none;
}

.hover-tip.muted {
  color: var(--ink-muted);
  border-color: rgba(143, 160, 168, 0.22);
}

.footnote {
  position: absolute;
  right: 22px;
  bottom: 16px;
  display: flex;
  gap: 18px;
  font-size: 10px;
  color: rgba(143, 160, 168, 0.72);
  letter-spacing: 0.06em;
  pointer-events: none;
}

.slide-enter-active,
.slide-leave-active {
  transition: transform 0.28s ease, opacity 0.28s ease;
}

.slide-enter-from,
.slide-leave-to {
  transform: translateX(28px);
  opacity: 0;
}

@media (max-width: 720px) {
  .topbar {
    padding: 12px 14px;
  }
  .brand-text small,
  .footnote {
    display: none;
  }
  .hover-tip {
    bottom: 40px;
    font-size: 11px;
  }
}

.quiet-topbar { padding: 18px 24px; }
.quiet-topbar .brand { pointer-events: none; }
.quiet-topbar .brand-text strong { font-size: 14px; letter-spacing: 0.15em; text-transform: uppercase; color: var(--ink-paper); }
.quiet-topbar .brand-text small { letter-spacing: 0.08em; }

.hall-menu {
  position: absolute;
  top: 78px;
  right: 22px;
  z-index: 9;
  width: min(345px, calc(100vw - 32px));
  max-height: calc(100vh - 100px);
  overflow-y: auto;
  padding: 18px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
  pointer-events: auto;
}
.menu-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.menu-eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; color: var(--ink-gold); }
.menu-head h2 { margin: 0; font-size: 18px; font-weight: 500; letter-spacing: 0.06em; }
.menu-close { width: 28px; height: 28px; border: 1px solid var(--ink-line); border-radius: 6px; background: transparent; color: var(--ink-muted); font-size: 17px; line-height: 1; }
.menu-section { margin-top: 18px; padding-top: 15px; border-top: 1px solid rgba(216, 171, 90, 0.14); }
.menu-label { margin: 0 0 8px; font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; color: var(--ink-gold); }
.menu-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.menu-item, .menu-chip { padding: 6px 9px; border: 1px solid rgba(143, 160, 168, 0.2); border-radius: 4px; background: rgba(9, 14, 17, 0.45); color: rgba(232, 226, 212, 0.8); font-family: inherit; font-size: 11.5px; text-align: center; }
.menu-item:hover, .menu-chip:hover, .menu-item.on, .menu-chip.on { border-color: rgba(216, 171, 90, 0.55); background: rgba(216, 171, 90, 0.1); color: var(--ink-gold); }
.menu-chips { display: flex; flex-wrap: wrap; gap: 6px; }
 .gate-sound { position: fixed; top: max(10px, env(safe-area-inset-top)); right: calc(max(12px, 5vw) + 92px); z-index: 31; }
/* Narrow screens: the language switch is wider than its desktop reserve, so the sound chip moves further left. */
@media (max-width: 720px) { .gate-sound { right: calc(max(12px, 5vw) + 130px); } }
.menu-account-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 12px; color: var(--ink-paper); }
.menu-link { padding: 0; border: 0; background: transparent; color: var(--ink-jade); font-family: inherit; font-size: 12px; text-decoration: underline; text-decoration-color: rgba(95, 174, 154, 0.35); text-underline-offset: 4px; }
.menu-note { margin: 10px 0 0; font-size: 11px; line-height: 1.6; color: var(--ink-muted); }

.hall-prompt {
  position: absolute;
  left: 50%;
  bottom: 58px;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 16px;
  width: max-content;
  max-width: calc(100vw - 32px);
  padding: 11px 12px 11px 18px;
  border: 1px solid rgba(216, 171, 90, 0.32);
  border-radius: 3px;
  background: rgba(10, 15, 19, 0.88);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.35);
  transform: translateX(-50%);
  backdrop-filter: blur(12px);
  pointer-events: auto;
}
.prompt-copy { display: grid; gap: 3px; min-width: 0; }
.prompt-eyebrow { font-size: 9px; letter-spacing: 0.2em; text-transform: uppercase; color: var(--ink-gold); white-space: nowrap; }
.prompt-copy strong { font-size: 12.5px; font-weight: 400; color: rgba(232, 226, 212, 0.9); white-space: nowrap; }
.tea-followup .prompt-copy strong { white-space: normal; line-height: 1.6; max-width: 54ch; }
.guest-flag { color: var(--ink-gold); font-size: 11px; }
.scene-fade.on { pointer-events: auto; }
.prompt-go { padding: 5px 0; border: 0; border-bottom: 1px solid rgba(216, 171, 90, 0.5); background: transparent; color: #f0d9a7; font-family: inherit; font-size: 12px; letter-spacing: 0.04em; white-space: nowrap; }
.prompt-go.secondary { color: #b9c5c4; border-color: #8fa0a852; }
.prompt-dismiss { padding: 5px 3px; border: 0; background: transparent; color: rgba(143, 160, 168, 0.6); font-size: 18px; line-height: 1; }

@media (max-width: 720px) {
  .quiet-topbar { padding: 12px 14px; }
  .hall-menu { top: 62px; right: 12px; max-height: calc(100vh - 76px); }
  .hall-prompt { left: 12px; right: 12px; bottom: 165px; max-width: none; transform: none; flex-wrap: wrap; gap: 8px 12px; padding: 10px 12px 10px 14px; }
  .prompt-copy strong { white-space: normal; line-height: 1.5; }
  .hall-prompt { width: auto; }
  .prompt-copy { width: 100%; }
  .hall-prompt button { min-height: 40px; }
  .quiet-topbar .brand-text { display: none; }
  .prompt-go { margin-left: auto; }
}

/* The fieldbook is always in reach without leaving the current scene. */
.fieldbook {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ink-line);
  border-radius: 999px;
  background: rgba(10, 17, 21, 0.84);
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.24);
  backdrop-filter: blur(12px);
  pointer-events: auto;
}
.fieldbook-mark { padding: 0 7px 0 10px; color: var(--ink-gold); font-size: 17px; }
.fieldbook button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 5px 11px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: rgba(232, 226, 212, 0.84);
  font-size: 12px;
  letter-spacing: 0.02em;
  white-space: nowrap;
}
.fieldbook button:hover, .fieldbook button:focus-visible { background: rgba(216, 171, 90, 0.14); color: var(--ink-gold); outline: none; }
.fieldbook button:focus-visible { box-shadow: inset 0 0 0 1px var(--ink-gold); }
.fieldbook button.unread { color: var(--ink-gold); }
.fieldbook svg { width: 17px; height: 17px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.compact-light { display: none; }
.topbar-right { margin-left: auto; }
@media (max-width: 720px) {
  .quiet-topbar .fieldbook {
    position: fixed;
    top: auto;
    left: 50%;
    bottom: max(10px, env(safe-area-inset-bottom));
    z-index: 8;
    max-width: calc(100vw - 16px);
    transform: translateX(-50%);
  }
  .fieldbook-mark { display: none; }
  .fieldbook button { min-height: 40px; gap: 4px; padding: 6px 8px; font-size: 11px; }
  /* Phones: keep the language switch pinned to the top-right corner of the hall bar. */
  .topbar-right .language-switch { order: 3; }
  .fieldbook svg { width: 15px; height: 15px; }
  .hover-tip { bottom: 68px; }
  .hover-tip.muted { bottom: 68px; }
}

</style>

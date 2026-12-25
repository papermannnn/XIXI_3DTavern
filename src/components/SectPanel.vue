<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type ComponentPublicInstance } from 'vue'
import { t } from '../data/i18n'
import {
  donateSectBuilding, exchangeSectEntry, fetchSectBreakthroughGifts, fetchSectBulletin,
  fetchSectBulletinPost, fetchSectBuildings, fetchSectContributions, fetchSectExchange,
  fetchSectRankings, fetchSectState, fetchSectTitles, flowerSectPost, helpSectBuilding,
  joinSect, promoteSect, replySectPost,
  type SectBreakthroughGift, type SectBreakthroughGifts, type SectBuilding,
  type SectBuildingsPayload, type SectBulletinList, type SectBulletinPost,
  type SectBulletinPostDetail, type SectContributions, type SectExchangeCatalog,
  type SectExchangeEntry, type SectExchangeReceipt, type SectLadderRank, type SectRankings,
  type SectState, type SectTitlesPayload,
} from '../api/sect'
import { isRecord } from '../api/envelope'
import { fetchPlayerState, fetchPlayerWallet, type PlayerState } from '../api/player-state'
import { ensureMainAdventurer, isLive, mainAdventurerId } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()

const RESOURCES = ['state', 'contributions', 'rankings', 'buildings', 'bulletin', 'exchange', 'titles', 'gifts'] as const
type ResourceKey = (typeof RESOURCES)[number]
const REPLY_MAX = 300
const POST_PREVIEW = 3

const tabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'cobuild', label: 'Co-build' },
  { key: 'rankings', label: 'Rankings' },
  { key: 'bulletin', label: 'Bulletin' },
  { key: 'exchange', label: 'Exchange' },
  { key: 'honors', label: 'Honors' },
] as const
type SectTab = (typeof tabs)[number]['key']

const kindOptions = [
  { key: '', label: 'All' },
  { key: 'technique', label: 'Technique' },
  { key: 'item', label: 'Item' },
] as const

const emptyErrors = (): Record<ResourceKey, string> => ({
  state: '', contributions: '', rankings: '', buildings: '',
  bulletin: '', exchange: '', titles: '', gifts: '',
})

const advId = ref<number | null>(null)
const state = ref<SectState | null>(null)
const contributions = ref<SectContributions | null>(null)
const rankings = ref<SectRankings | null>(null)
const buildings = ref<SectBuildingsPayload | null>(null)
const bulletin = ref<SectBulletinList | null>(null)
const exchange = ref<SectExchangeCatalog | null>(null)
const titles = ref<SectTitlesPayload | null>(null)
const gifts = ref<SectBreakthroughGifts | null>(null)
const player = ref<PlayerState | null>(null)
const wallet = ref<{ gold?: number; spirit_stone?: number } | null>(null)

const loading = ref(true)
const refreshing = ref(false)
const busy = ref(false)
const resourceErrors = ref<Record<ResourceKey, string>>(emptyErrors())
const actionError = ref('')
const serverNotice = ref('')

const activeTab = ref<SectTab>('overview')
const confirmExchange = ref<SectExchangeEntry | null>(null)
const lastExchange = ref<SectExchangeReceipt | null>(null)

const bulletinCategory = ref('')
const bulletinExpanded = ref(false)
const expandedPostId = ref<number | null>(null)
const postDetail = ref<SectBulletinPostDetail | null>(null)
const detailLoadingId = ref<number | null>(null)
const detailError = ref('')
const replyText = ref('')
const replyBox = ref<HTMLTextAreaElement | null>(null)

const exchangeKind = ref('')
const exchangeCurrency = ref('')
const donateMaterial = reactive<Record<string, string>>({})
const donateAmount = reactive<Record<string, string | number>>({})

let disposed = false

const noAdventurer = computed(() => !loading.value && advId.value === null && !state.value)

const combinedError = computed(() => {
  const lines: string[] = []
  for (const key of RESOURCES) {
    const message = resourceErrors.value[key]
    if (message && !lines.includes(message)) lines.push(message)
  }
  return lines.join(' · ')
})

const canPromote = computed(() => Boolean(
  state.value?.joined && state.value.next_rank && state.value.next_rank.implemented
  && state.value.next_eligibility?.eligible && !busy.value && !refreshing.value,
))

const joinedForBuildings = computed(() => Boolean(state.value?.joined && buildings.value?.joined))

const weeklyRankText = computed(() => {
  const pos = contributions.value?.weekly_position
  return pos === null || pos === undefined ? t('Not ranked') : `#${pos}`
})
const totalRankText = computed(() => {
  const pos = contributions.value?.total_position
  return pos === null || pos === undefined ? t('Not ranked') : `#${pos}`
})

const currencyOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const entry of exchange.value?.entries ?? []) {
    if (!seen.has(entry.currency)) seen.set(entry.currency, entry.currency_label)
  }
  return [...seen.entries()].map(([key, label]) => ({ key, label }))
})

const visibleExchangeEntries = computed(() => {
  const entries = exchange.value?.entries ?? []
  const filtered = entries.filter(entry =>
    (exchangeKind.value === '' || entry.kind === exchangeKind.value)
    && (exchangeCurrency.value === '' || entry.currency === exchangeCurrency.value))
  return [...filtered].sort((a, b) => Number(b.entitlement.available) - Number(a.entitlement.available))
})

const visiblePosts = computed(() => {
  const posts = bulletin.value?.posts ?? []
  return bulletinExpanded.value ? posts : posts.slice(0, POST_PREVIEW)
})

const grantedSummary = computed(() => (lastExchange.value ? grantedText(lastExchange.value) : ''))

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function setReplyBox(el: Element | ComponentPublicInstance | null) {
  replyBox.value = el instanceof HTMLTextAreaElement ? el : null
}

function setResourceError(key: ResourceKey, message: string) {
  resourceErrors.value = { ...resourceErrors.value, [key]: message }
}

function clearRecords() {
  for (const record of [donateMaterial, donateAmount]) {
    for (const key of Object.keys(record)) delete record[key]
  }
}

function ladderStatus(row: SectLadderRank): string {
  if (row.current) return t('Current')
  if (row.reached) return t('Reached')
  if (!row.implemented) return t('Not open yet')
  if (row.eligibility?.eligible) return t('Eligible')
  return t('Requirements not met')
}

function unlockRows(unlocks: Record<string, string[]>) {
  return Object.keys(unlocks).filter(key => unlocks[key].length).map(key => ({ key, values: unlocks[key] }))
}

function materialKeys(building: SectBuilding): string[] {
  return Object.keys(building.material_values)
}

function parsedAmount(buildingKey: string): number | null {
  const current = donateAmount[buildingKey]
  const raw = typeof current === 'number' ? String(current) : (current ?? '').trim()
  if (!/^\d+$/.test(raw)) return null
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

function amountInvalid(buildingKey: string): boolean {
  const current = donateAmount[buildingKey]
  const raw = typeof current === 'number' ? String(current) : (current ?? '').trim()
  return raw.length > 0 && parsedAmount(buildingKey) === null
}

function helpDisabled(building: SectBuilding): boolean {
  return busy.value || refreshing.value || !joinedForBuildings.value || building.progress.at_max_level
}

function donateDisabled(building: SectBuilding): boolean {
  return helpDisabled(building) || materialKeys(building).length === 0
}

function grantedText(receipt: SectExchangeReceipt): string {
  const granted = receipt.granted
  if (!granted) return ''
  const items = granted.items
  if (Array.isArray(items) && items.every(item => typeof item === 'string')) return items.join(' / ')
  const skill = granted.skill
  if (isRecord(skill) && typeof skill.name === 'string' && skill.name) return skill.name
  return ''
}

function giftRewardLine(gift: SectBreakthroughGift): string {
  const reward = gift.reward
  if (!reward) return ''
  const parts: string[] = []
  if (typeof reward.spirit_stone === 'number') parts.push(`${t('Spirit stones')} +${reward.spirit_stone}`)
  if (typeof reward.spirit_stone_balance === 'number') parts.push(`${t('Spirit stone balance')} ${reward.spirit_stone_balance}`)
  if (typeof reward.announced === 'boolean') parts.push(reward.announced ? t('Announced') : t('Not announced'))
  const skill = reward.primary_skill
  if (isRecord(skill) && typeof skill.skill_name === 'string' && skill.skill_name) {
    const bits = [skill.skill_name]
    if (typeof skill.tier_label === 'string' && skill.tier_label) bits.push(skill.tier_label)
    if (typeof skill.affinity_label === 'string' && skill.affinity_label) bits.push(skill.affinity_label)
    parts.push(`${t('Primary skill')} ${bits.join(' ')}`)
  }
  return parts.join(' · ')
}

function ensureDonateDefaults(source: SectBuildingsPayload | null) {
  if (!source) return
  for (const building of source.buildings) {
    const keys = materialKeys(building)
    const current = donateMaterial[building.key]
    if (!current || !keys.includes(current)) donateMaterial[building.key] = keys[0] ?? ''
  }
}

async function refreshWallet() {
  const id = advId.value
  if (id === null) return
  try {
    const nextPlayer = await fetchPlayerState(id)
    if (disposed || advId.value !== id) return
    player.value = nextPlayer
    const nextWallet = await fetchPlayerWallet(nextPlayer).catch(() => null)
    if (!disposed && advId.value === id && nextWallet) wallet.value = nextWallet
  } catch {
    // Wallet display is optional; never block the sect panel on it.
  }
}

async function loadResource(key: ResourceKey): Promise<boolean> {
  const id = advId.value
  if (disposed || id === null) return false
  try {
    if (key === 'state') {
      const next = await fetchSectState(id)
      if (disposed || advId.value !== id) return false
      state.value = next
    } else if (key === 'contributions') {
      const next = await fetchSectContributions(id)
      if (disposed || advId.value !== id) return false
      contributions.value = next
    } else if (key === 'rankings') {
      const next = await fetchSectRankings(50)
      if (disposed || advId.value !== id) return false
      rankings.value = next
    } else if (key === 'buildings') {
      const next = await fetchSectBuildings(id)
      if (disposed || advId.value !== id) return false
      buildings.value = next
      ensureDonateDefaults(next)
    } else if (key === 'bulletin') {
      const next = await fetchSectBulletin(bulletinCategory.value || undefined)
      if (disposed || advId.value !== id) return false
      bulletin.value = next
    } else if (key === 'exchange') {
      const next = await fetchSectExchange(id)
      if (disposed || advId.value !== id) return false
      exchange.value = next
    } else if (key === 'titles') {
      const next = await fetchSectTitles(id)
      if (disposed || advId.value !== id) return false
      titles.value = next
    } else if (key === 'gifts') {
      const next = await fetchSectBreakthroughGifts(id)
      if (disposed || advId.value !== id) return false
      gifts.value = next
    }
    if (disposed || advId.value !== id) return false
    setResourceError(key, '')
    return true
  } catch (error) {
    if (!disposed && advId.value === id) setResourceError(key, msgOf(error))
    return false
  }
}

async function loadAll() {
  if (disposed) return
  if (!isLive.value) {
    loading.value = false
    return
  }
  if (refreshing.value) return
  refreshing.value = true
  try {
    if (advId.value === null) {
      const id = await ensureMainAdventurer()
      if (disposed) return
      advId.value = id
    }
    if (advId.value === null) return
    // Settled independently: one failing endpoint degrades its own section, never the whole panel.
    await Promise.all(RESOURCES.map(key => loadResource(key)))
    if (!disposed) await refreshWallet()
  } finally {
    if (!disposed) {
      refreshing.value = false
      loading.value = false
    }
  }
}

async function reloadAfter(keys: ResourceKey[], withWallet = false) {
  if (disposed || advId.value === null) return
  await Promise.all(keys.map(key => loadResource(key)))
  if (withWallet && !disposed) await refreshWallet()
}

async function refreshAll() {
  if (refreshing.value || busy.value) return
  actionError.value = ''
  await loadAll()
}

async function retryAll() {
  if (refreshing.value || busy.value) return
  actionError.value = ''
  await loadAll()
}

async function retryResource(key: ResourceKey) {
  if (refreshing.value || busy.value) return
  refreshing.value = true
  try {
    await loadResource(key)
  } finally {
    if (!disposed) refreshing.value = false
  }
}

function resetForAdventurer() {
  state.value = null
  contributions.value = null
  rankings.value = null
  buildings.value = null
  bulletin.value = null
  exchange.value = null
  titles.value = null
  gifts.value = null
  player.value = null
  wallet.value = null
  resourceErrors.value = emptyErrors()
  bulletinCategory.value = ''
  bulletinExpanded.value = false
  expandedPostId.value = null
  postDetail.value = null
  detailError.value = ''
  replyText.value = ''
  confirmExchange.value = null
  lastExchange.value = null
  clearRecords()
}

async function runJoin() {
  const id = advId.value
  if (id === null || busy.value || refreshing.value || state.value?.joined) return
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  try {
    const receipt = await joinSect(id)
    if (disposed || advId.value !== id) return
    state.value = receipt.state
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    await reloadAfter(['state', 'buildings', 'rankings', 'contributions', 'exchange', 'titles'])
    busy.value = false
  }
}

async function runPromote() {
  const id = advId.value
  const current = state.value
  if (id === null || !current || busy.value || refreshing.value) return
  if (!current.joined || !current.next_rank || !current.next_rank.implemented || !current.next_eligibility?.eligible) return
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  try {
    const receipt = await promoteSect(id, current.next_rank.key)
    if (disposed || advId.value !== id) return
    state.value = receipt.state
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    await reloadAfter(['state', 'buildings', 'rankings', 'contributions', 'exchange', 'titles'])
    busy.value = false
  }
}

async function runHelp(building: SectBuilding) {
  const id = advId.value
  if (id === null || helpDisabled(building)) return
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  try {
    const receipt = await helpSectBuilding(id, building.key)
    if (disposed || advId.value !== id) return
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    await reloadAfter(['state', 'buildings', 'contributions', 'rankings'])
    busy.value = false
  }
}

async function runDonate(building: SectBuilding) {
  const id = advId.value
  if (id === null || donateDisabled(building)) return
  const material = donateMaterial[building.key] ?? ''
  const amount = parsedAmount(building.key)

  if (!material) {
    actionError.value = t('Select a material first.')
    return
  }
  if (amount === null) {
    actionError.value = t('Enter a whole number greater than zero.')
    return
  }
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  try {
    const receipt = await donateSectBuilding(id, building.key, material, amount)
    if (disposed || advId.value !== id) return
    serverNotice.value = receipt.serverMessage
    donateAmount[building.key] = ''
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    await reloadAfter(['state', 'buildings', 'contributions', 'rankings'])
    busy.value = false
  }
}

async function runExchange() {
  const entry = confirmExchange.value
  const id = advId.value
  if (!entry || id === null || busy.value || refreshing.value) return
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  lastExchange.value = null
  try {
    const receipt = await exchangeSectEntry(id, entry.key)
    if (disposed || advId.value !== id) return
    lastExchange.value = receipt
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    confirmExchange.value = null
    await reloadAfter(['state', 'exchange'], true)
    busy.value = false
  }
}

async function loadPostDetail(postId: number) {
  if (disposed) return
  detailLoadingId.value = postId
  detailError.value = ''
  try {
    const next = await fetchSectBulletinPost(postId)
    if (disposed) return
    if (expandedPostId.value === postId) postDetail.value = next
  } catch (error) {
    if (!disposed) detailError.value = msgOf(error)
  } finally {
    if (!disposed && detailLoadingId.value === postId) detailLoadingId.value = null
  }
}

async function togglePost(post: SectBulletinPost) {
  if (busy.value || refreshing.value) return
  if (expandedPostId.value === post.id) {
    expandedPostId.value = null
    postDetail.value = null
    detailError.value = ''
    replyText.value = ''
    return
  }
  expandedPostId.value = post.id
  postDetail.value = null
  detailError.value = ''
  replyText.value = ''
  await loadPostDetail(post.id)
}

async function openReply(post: SectBulletinPost) {
  if (busy.value || refreshing.value || !state.value?.joined) return
  if (expandedPostId.value !== post.id) {
    expandedPostId.value = post.id
    postDetail.value = null
    detailError.value = ''
    replyText.value = ''
    await loadPostDetail(post.id)
  }
  await nextTick()
  if (!disposed && expandedPostId.value === post.id) replyBox.value?.focus()
}

async function switchCategory(key: string) {
  if (refreshing.value || busy.value || bulletinCategory.value === key) return
  bulletinCategory.value = key
  bulletinExpanded.value = false
  expandedPostId.value = null
  postDetail.value = null
  detailError.value = ''
  replyText.value = ''
  refreshing.value = true
  try {
    await loadResource('bulletin')
  } finally {
    if (!disposed) refreshing.value = false
  }
}

async function runFlower(postId: number) {
  const id = advId.value
  if (id === null || busy.value || refreshing.value) return
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  try {
    const receipt = await flowerSectPost(postId)
    if (disposed || advId.value !== id) return
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    await reloadAfter(['bulletin'])
    if (!disposed && expandedPostId.value === postId) await loadPostDetail(postId)
    busy.value = false
  }
}

async function runReply(postId: number) {
  const id = advId.value
  if (id === null || busy.value || refreshing.value) return
  const text = replyText.value.trim()
  if (!text) {
    actionError.value = t('Write a reply first.')
    return
  }
  if (text.length > REPLY_MAX) {
    actionError.value = t('Replies are limited to 300 characters.')
    return
  }
  busy.value = true
  actionError.value = ''
  serverNotice.value = ''
  try {
    const receipt = await replySectPost(postId, text, id)
    if (disposed || advId.value !== id) return
    postDetail.value = receipt.post
    replyText.value = ''
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    actionError.value = msgOf(error)
  } finally {
    await reloadAfter(['bulletin'])
    if (!disposed && expandedPostId.value === postId) await loadPostDetail(postId)
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (confirmExchange.value) {
    confirmExchange.value = null
    return
  }
  emit('close')
}

watch(mainAdventurerId, (next) => {
  if (disposed || !isLive.value || next === null || next === advId.value) return
  advId.value = next
  resetForAdventurer()
  loading.value = true
  void loadAll()
})

onMounted(() => {
  if (document.pointerLockElement) document.exitPointerLock()
  if (!isLive.value) loading.value = false
  else void loadAll()
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="sp-overlay" @click.self="emit('close')">
      <section
        class="sp-dialog panel"
        data-sect-panel
        :data-active-tab="activeTab"
        :data-joined="state ? String(state.joined) : 'loading'"
        role="dialog"
        aria-modal="true"
        :aria-label="state?.faction.name || t('Sect')"
      >
        <header class="sp-head">
          <div>
            <p class="eyebrow">{{ state?.faction.world_name || t('Sect affairs') }}</p>
            <h2>{{ state?.faction.name || t('Sect') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-sect" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>

        <div class="sp-body">
          <div v-if="loading" class="sp-state" data-sect-state="loading">{{ t('Reading the sect records…') }}</div>
          <div v-else-if="!isLive" class="sp-state" data-sect-state="offline">{{ t('Sign in with a live connection to view the sect.') }}</div>
          <div v-else-if="noAdventurer" class="sp-state" data-sect-state="no-adventurer">{{ t('No adventurer is available for this account yet.') }}</div>
          <div v-else-if="!state" class="sp-error" data-sect-state="error" role="alert">
            <p class="server-text">{{ combinedError || t('The sect records could not be read.') }}</p>
            <button type="button" class="sp-btn" data-action="sect-retry" :disabled="refreshing" @click="retryAll">{{ t('Retry') }}</button>
          </div>
          <template v-else>
            <div class="toolbar">
              <button type="button" class="sp-btn" data-action="sect-refresh" :disabled="refreshing || busy" @click="refreshAll">{{ t('Refresh sect records') }}</button>
              <span class="micro">{{ t('Copper') }} {{ wallet?.gold ?? player?.gold ?? '—' }} · {{ t('Spirit stones') }} {{ wallet?.spirit_stone ?? '—' }}</span>
            </div>
            <div v-if="resourceErrors.state" class="sp-error compact" role="alert" data-sect-refresh-error>{{ resourceErrors.state }}</div>
            <div v-if="actionError" class="sp-error compact" role="alert" data-sect-action-error>{{ actionError }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>

            <nav class="sp-tabs" :aria-label="t('Sect sections')">
              <button
                v-for="item in tabs"
                :key="item.key"
                type="button"
                class="sp-tab"
                :class="{ on: activeTab === item.key }"
                :aria-current="activeTab === item.key ? 'page' : undefined"
                :data-action="'sect-tab-' + item.key"
                @click="activeTab = item.key"
              >{{ t(item.label) }}</button>
            </nav>

            <!-- Overview -->
            <div v-if="activeTab === 'overview'" class="sp-tab-body" data-section="sect-overview">
              <section class="sp-card" data-section="sect-status">
                <div class="row-between">
                  <h3>{{ state.faction.name }}</h3>
                  <span class="pill">{{ state.joined ? t('Joined') : t('Not joined yet') }}</span>
                </div>
                <div class="stats-grid">
                  <div>
                    <span>{{ state.contribution.label }}</span>
                    <strong>{{ state.contribution.balance }}</strong>
                    <em>{{ t('This week') }} {{ state.contribution.weekly }} · {{ t('Total') }} {{ state.contribution.total }}</em>
                  </div>
                  <div>
                    <span>{{ t('Current rank') }}</span>
                    <strong>{{ state.rank?.name || '—' }}</strong>
                    <em>{{ t('Lv.') }} {{ state.level }} · {{ t('Sect stamina') }} {{ state.stamina.current }}/{{ state.stamina.max }}</em>
                  </div>
                  <div>
                    <span>{{ t('Sect total') }}</span>
                    <strong>{{ state.contribution.sect_total }}</strong>
                    <em>{{ t('Week') }} {{ state.contribution.week_key }}</em>
                  </div>
                  <div>
                    <span>{{ t('Weekly rank') }}</span>
                    <strong>{{ weeklyRankText }}</strong>
                    <em>{{ t('Total rank') }} {{ totalRankText }}</em>
                  </div>
                </div>
                <p v-if="state.rank_frozen" class="warn-note" data-field="rank-frozen">{{ t('Current rank is frozen: your level is below the rank requirement.') }}</p>
                <p v-if="state.membership" class="micro">{{ t('Joined at') }} {{ state.membership.joined_at || '—' }}<template v-if="state.membership.last_promoted_at"> · {{ t('Last promoted') }} {{ state.membership.last_promoted_at }}</template></p>
              </section>

              <section v-if="!state.joined" class="sp-card" data-section="sect-join">
                <h3>{{ t('Join the sect') }}</h3>
                <p class="micro">{{ state.join.ritual_name }} · {{ t('Join requires Lv.') }} {{ state.join.min_level }}</p>
                <p class="server-copy">{{ state.join.ritual_text }}</p>
                <button type="button" class="sp-btn primary" data-action="sect-join" :disabled="busy || refreshing" @click="runJoin">{{ t('Join now') }}</button>
              </section>

              <section class="sp-card" data-section="sect-rank">
                <h3>{{ t('Rank & promotion') }}</h3>
                <p class="micro">
                  {{ t('Current rank') }}: <strong>{{ state.rank?.name || '—' }}</strong>
                  <template v-if="state.next_rank"> · {{ t('Next rank') }}: {{ state.next_rank.name }}</template>
                </p>
                <template v-if="state.joined">
                  <p v-if="!state.next_rank" class="micro">{{ t('Already at the highest rank.') }}</p>
                  <template v-else>
                    <ul v-if="state.next_eligibility" class="check-list">
                      <li>
                        <span>{{ t('Level requirement') }}</span>
                        <em :class="{ ok: state.next_eligibility.level_ok }">{{ state.next_eligibility.level_ok ? t('Requirement met') : t('Requirement not met') }}</em>
                      </li>
                      <li>
                        <span>{{ t('Realm requirement') }}</span>
                        <em :class="{ ok: state.next_eligibility.realm_ok }">{{ state.next_eligibility.realm_ok ? t('Requirement met') : t('Requirement not met') }}</em>
                      </li>
                      <li>
                        <span>{{ t('Contribution requirement') }}</span>
                        <em :class="{ ok: state.next_eligibility.contribution_ok }">{{ state.next_eligibility.contribution_ok ? t('Requirement met') : t('Requirement not met') }}</em>
                      </li>
                    </ul>
                    <ul v-if="state.next_eligibility?.reasons.length" class="reason-list" data-field="next-eligibility-reasons">
                      <li v-for="(reason, idx) in state.next_eligibility?.reasons ?? []" :key="idx" class="warn-note">{{ reason }}</li>
                    </ul>
                    <p v-if="state.next_rank?.capability.name" class="micro">{{ state.next_rank?.capability.name }} · {{ state.next_rank?.capability.description }}</p>
                    <p v-if="state.next_rank?.implemented === false" class="hint">{{ t('This rank is not open for promotion yet.') }}</p>
                    <button type="button" class="sp-btn primary" data-action="sect-promote" :disabled="!canPromote" @click="runPromote">{{ t('Promote') }}</button>
                  </template>
                </template>
                <p v-else class="hint">{{ t('Join the sect to unlock ranks and promotion.') }}</p>
              </section>

              <section class="sp-card" data-section="sect-rank-ladder">
                <h3>{{ t('Rank ladder') }}</h3>
                <ol class="list">
                  <li
                    v-for="row in state.rank_ladder"
                    :key="row.key"
                    class="row-item"
                    :class="{ on: row.current }"
                    :data-rank-key="row.key"
                    :data-current="String(row.current)"
                  >
                    <div class="row-between">
                      <strong>{{ row.order }}. {{ row.name }}</strong>
                      <span class="pill">{{ ladderStatus(row) }}</span>
                    </div>
                    <p class="micro">{{ t('Min level') }} {{ row.min_level }} · {{ t('Min stage') }} {{ row.min_stage }} · {{ t('Min contribution') }} {{ row.min_contribution }} · {{ row.realm_key }}</p>
                    <p v-if="row.privileges.length" class="micro">{{ t('Privileges') }}: {{ row.privileges.join(' / ') }}</p>
                    <p v-if="row.capability.name" class="micro">{{ row.capability.name }} · {{ row.capability.description }}</p>
                    <p v-if="row.planned && !row.implemented" class="hint">{{ t('Planned for a later stage.') }}</p>
                  </li>
                </ol>
              </section>

              <section class="sp-card" data-section="sect-privileges">
                <h3>{{ t('Rank privileges & capability') }}</h3>
                <p class="micro">{{ t('Privileges') }}: <span v-if="state.privileges.length">{{ state.privileges.join(' / ') }}</span><span v-else>{{ t('None') }}</span></p>
                <p v-if="state.rank_capability.name || state.rank_capability.description" class="server-copy">{{ state.rank_capability.name }}<template v-if="state.rank_capability.description"> · {{ state.rank_capability.description }}</template></p>
                <p class="micro">{{ t('Rank stipend') }}: {{ state.rank_stipend.daily }} · {{ state.rank_stipend.note }}</p>
                <p class="micro">{{ state.rank_capability.note }}</p>
                <div class="authority" data-section="sect-authority">
                  <p class="micro">{{ t('Authority') }}: {{ state.authority.implemented ? t('Implemented') : t('Not implemented yet') }}</p>
                  <p class="server-copy">{{ state.authority.note }}</p>
                  <p v-if="state.authority.declared_privileges.length" class="micro">{{ t('Declared privileges') }}: {{ state.authority.declared_privileges.join(' / ') }}</p>
                  <p v-if="state.authority.available_actions.length" class="micro">{{ t('Available actions') }}: {{ state.authority.available_actions.join(' / ') }}</p>
                  <p class="micro">{{ t('Planned actions') }}: {{ state.authority.planned_actions.length ? state.authority.planned_actions.join(' / ') : t('None') }}</p>
                </div>
              </section>

              <section class="sp-card" data-section="sect-contribution-sources">
                <h3>{{ t('Weekly contribution sources') }}</h3>
                <div v-if="!contributions" class="sp-block">
                  <div v-if="resourceErrors.contributions" class="sp-error" role="alert">
                    <p class="server-text">{{ resourceErrors.contributions }}</p>
                    <button type="button" class="sp-btn" data-action="sect-retry-resource" data-resource="contributions" :disabled="refreshing || busy" @click="retryResource('contributions')">{{ t('Retry') }}</button>
                  </div>
                  <p v-else class="hint">{{ t('The contribution records could not be read.') }}</p>
                </div>
                <template v-else>
                  <div v-if="resourceErrors.contributions" class="sp-error compact" role="alert">{{ resourceErrors.contributions }}</div>
                  <p v-if="!contributions.weekly_sources.length" class="hint">{{ t('No contribution sources this week.') }}</p>
                  <ul v-else class="list">
                    <li v-for="source in contributions.weekly_sources" :key="source.key" class="row-item" :data-source-key="source.key">
                      <div class="row-between">
                        <strong>{{ source.label }}</strong>
                        <span class="pill">+{{ source.amount }}</span>
                      </div>
                      <p v-if="source.unmapped" class="warn-note">{{ t('Unmapped source') }}</p>
                    </li>
                  </ul>
                </template>
              </section>
            </div>

            <!-- Co-build -->
            <div v-if="activeTab === 'cobuild'" class="sp-tab-body" data-section="sect-cobuild">
              <div v-if="!buildings" class="sp-block">
                <div v-if="resourceErrors.buildings" class="sp-error" role="alert">
                  <p class="server-text">{{ resourceErrors.buildings }}</p>
                  <button type="button" class="sp-btn" data-action="sect-retry-resource" data-resource="buildings" :disabled="refreshing || busy" @click="retryResource('buildings')">{{ t('Retry') }}</button>
                </div>
                <p v-else class="hint">{{ t('The co-build records could not be read.') }}</p>
              </div>
              <template v-else>
                <div v-if="resourceErrors.buildings" class="sp-error compact" role="alert">{{ resourceErrors.buildings }}</div>
                <section class="sp-card" data-section="sect-labor">
                  <h3>{{ t('Co-build') }}</h3>
                  <p class="micro">{{ t('Stamina per help') }} {{ buildings.labor.stamina_per_help }} · {{ t('Points per help') }} {{ buildings.labor.points_per_help }} · {{ t('Sect stamina') }} {{ state.stamina.current }}/{{ state.stamina.max }}</p>
                  <p v-if="!buildings.joined" class="hint">{{ t('Join the sect before helping with construction.') }}</p>
                  <p v-if="!buildings.buildings.length" class="hint">{{ t('No sect buildings are open yet.') }}</p>
                </section>

                <section v-for="building in buildings.buildings" :key="building.key" class="sp-card" data-section="sect-building" :data-building-key="building.key">
                  <div class="row-between">
                    <h3>{{ building.name }}</h3>
                    <span class="pill">{{ building.level_label }} · {{ t('Lv.') }} {{ building.level }}/{{ building.max_level }}</span>
                  </div>
                  <p class="server-copy">{{ building.description }}</p>
                  <div class="progress">
                    <div class="progress-bar"><span :style="{ width: Math.max(0, Math.min(100, building.progress.percent)) + '%' }"></span></div>
                    <p class="micro">{{ t('Progress') }} {{ building.progress.points }}/{{ building.progress.required }} · {{ building.progress.percent }}%<template v-if="building.progress.at_max_level"> · {{ t('Max level reached') }}</template></p>
                  </div>
                  <div v-if="unlockRows(building.unlocks).length" class="unlock-block">
                    <p class="micro">{{ t('Unlocks') }}</p>
                    <p v-for="group in unlockRows(building.unlocks)" :key="group.key" class="micro">{{ group.key }}: {{ group.values.join(' / ') }}</p>
                  </div>
                  <div v-if="building.next_level" class="next-block">
                    <p class="micro">{{ t('Next level') }}: {{ building.next_level.label }} · {{ t('Required points') }} {{ building.next_level.required_points }}<template v-if="building.next_level.beast_tier_cap !== undefined"> · {{ t('Beast tier cap') }} {{ building.next_level.beast_tier_cap }}</template></p>
                    <p v-for="group in unlockRows(building.next_level.unlocks)" :key="group.key" class="micro">{{ t('Next unlocks') }} · {{ group.key }}: {{ group.values.join(' / ') }}</p>
                  </div>
                  <p v-if="building.beast_tier_cap !== undefined" class="micro">{{ t('Beast tier cap') }}: {{ building.beast_tier_cap }}</p>
                  <p v-if="building.last_upgraded_at" class="micro">{{ t('Last upgraded') }}: {{ building.last_upgraded_at }}</p>

                  <div class="sp-actions">
                    <div class="action-line">
                      <button type="button" class="sp-btn" :data-action="'sect-help-' + building.key" :disabled="helpDisabled(building)" @click="runHelp(building)">{{ t('Help out') }}</button>
                      <span class="micro">{{ t('Help stamina cost') }} {{ building.help.stamina_per_help }} · {{ t('Points') }} {{ building.help.points_per_help }}</span>
                    </div>
                    <div class="action-line donate-line">
                      <label class="field">
                        <span class="micro">{{ t('Material') }}</span>
                        <select v-model="donateMaterial[building.key]" :disabled="donateDisabled(building)" :aria-label="t('Material')">
                          <option v-for="material in materialKeys(building)" :key="material" :value="material">{{ material }} · {{ building.material_values[material] }}</option>
                        </select>
                      </label>
                      <label class="field">
                        <span class="micro">{{ t('Amount') }}</span>
                        <input v-model="donateAmount[building.key]" type="number" min="1" step="1" inputmode="numeric" :disabled="donateDisabled(building)" :aria-label="t('Amount')" :placeholder="t('Amount')">
                      </label>
                      <button type="button" class="sp-btn" :data-action="'sect-donate-' + building.key" :disabled="donateDisabled(building) || parsedAmount(building.key) === null" @click="runDonate(building)">{{ t('Donate') }}</button>
                    </div>
                    <p v-if="amountInvalid(building.key)" class="warn-note">{{ t('Enter a whole number greater than zero.') }}</p>
                  </div>
                </section>
              </template>
            </div>

            <!-- Rankings -->
            <div v-if="activeTab === 'rankings'" class="sp-tab-body" data-section="sect-rankings">
              <div v-if="!rankings" class="sp-block">
                <div v-if="resourceErrors.rankings" class="sp-error" role="alert">
                  <p class="server-text">{{ resourceErrors.rankings }}</p>
                  <button type="button" class="sp-btn" data-action="sect-retry-resource" data-resource="rankings" :disabled="refreshing || busy" @click="retryResource('rankings')">{{ t('Retry') }}</button>
                </div>
                <p v-else class="hint">{{ t('The rankings could not be read.') }}</p>
              </div>
              <template v-else>
                <div v-if="resourceErrors.rankings" class="sp-error compact" role="alert">{{ resourceErrors.rankings }}</div>
                <section class="sp-card" data-section="sect-rankings-weekly">
                  <div class="row-between">
                    <h3>{{ t('Weekly ranking') }}</h3>
                    <span class="pill">{{ rankings.week_key }}</span>
                  </div>
                  <p v-if="!rankings.weekly.length" class="hint">{{ t('No contribution on this week’s ranking yet.') }}</p>
                  <ul v-else class="list">
                    <li v-for="row in rankings.weekly" :key="'w' + row.adventurer_id" class="row-item" :class="{ on: row.adventurer_id === advId }" :data-adventurer-id="row.adventurer_id">
                      <div class="row-between"><strong>#{{ row.position }} {{ row.name }}</strong><span class="pill">{{ row.contribution }}</span></div>
                      <p class="micro">{{ row.rank_name }} · {{ t('Total contribution') }} {{ row.total_contribution }}</p>
                    </li>
                  </ul>
                </section>
                <section class="sp-card" data-section="sect-rankings-total">
                  <h3>{{ t('Total ranking') }}</h3>
                  <p v-if="!rankings.total.length" class="hint">{{ t('No total ranking yet.') }}</p>
                  <ul v-else class="list">
                    <li v-for="row in rankings.total" :key="'t' + row.adventurer_id" class="row-item" :class="{ on: row.adventurer_id === advId }" :data-adventurer-id="row.adventurer_id">
                      <div class="row-between"><strong>#{{ row.position }} {{ row.name }}</strong><span class="pill">{{ row.contribution }}</span></div>
                      <p class="micro">{{ row.rank_name }} · {{ t('Total contribution') }} {{ row.total_contribution }}</p>
                    </li>
                  </ul>
                </section>
                <section class="sp-card" data-section="sect-rankings-last-week">
                  <div class="row-between">
                    <h3>{{ t('Last week ranking') }}</h3>
                    <span v-if="rankings.last_week_key" class="pill">{{ rankings.last_week_key }}</span>
                  </div>
                  <p v-if="!rankings.last_week.length" class="hint">{{ t('No closed weekly ranking yet.') }}</p>
                  <ul v-else class="list">
                    <li v-for="row in rankings.last_week" :key="'l' + row.adventurer_id" class="row-item" :class="{ on: row.adventurer_id === advId }" :data-adventurer-id="row.adventurer_id">
                      <div class="row-between"><strong>#{{ row.position }} {{ row.name }}</strong><span class="pill">{{ t('Spirit stone reward') }} {{ row.spirit_stone_reward }}</span></div>
                      <p class="micro">{{ t('Contribution') }} {{ row.contribution }}</p>
                    </li>
                  </ul>
                </section>
              </template>
            </div>

            <!-- Bulletin -->
            <div v-if="activeTab === 'bulletin'" class="sp-tab-body" data-section="sect-bulletin">
              <div v-if="!bulletin" class="sp-block">
                <div v-if="resourceErrors.bulletin" class="sp-error" role="alert">
                  <p class="server-text">{{ resourceErrors.bulletin }}</p>
                  <button type="button" class="sp-btn" data-action="sect-retry-resource" data-resource="bulletin" :disabled="refreshing || busy" @click="retryResource('bulletin')">{{ t('Retry') }}</button>
                </div>
                <p v-else class="hint">{{ t('The bulletin could not be read.') }}</p>
              </div>
              <template v-else>
                <div v-if="resourceErrors.bulletin" class="sp-error compact" role="alert">{{ resourceErrors.bulletin }}</div>
                <div class="filter-bar">
                  <button type="button" class="seg-btn" :class="{ on: bulletinCategory === '' }" data-action="sect-bulletin-category" data-category-key="" :disabled="refreshing || busy" @click="switchCategory('')">{{ t('All categories') }}</button>
                  <button
                    v-for="cat in bulletin.categories"
                    :key="cat.key"
                    type="button"
                    class="seg-btn"
                    :class="{ on: bulletinCategory === cat.key }"
                    data-action="sect-bulletin-category"
                    :data-category-key="cat.key"
                    :disabled="refreshing || busy"
                    @click="switchCategory(cat.key)"
                  >{{ cat.name }}</button>
                </div>
                <p v-if="!bulletin.posts.length" class="hint">{{ t('No bulletin posts yet.') }}</p>
                <ul v-else class="list">
                  <li v-for="post in visiblePosts" :key="post.id" class="row-item" :data-post-id="post.id">
                    <div class="row-between">
                      <strong>{{ post.title }}</strong>
                      <span class="pill">{{ post.category_name }}<template v-if="post.is_pinned"> · {{ t('Pinned') }}</template></span>
                    </div>
                    <p class="micro">{{ post.author_name }} · {{ post.created_at || '—' }} · {{ t('Replies') }} {{ post.reply_count }} · {{ t('Flowers') }} {{ post.flower_count }}</p>
                    <div class="post-actions">
                      <button type="button" class="sp-btn" :data-action="'sect-post-toggle-' + post.id" :disabled="busy || refreshing" @click="togglePost(post)">{{ expandedPostId === post.id ? t('Collapse') : t('Details') }}</button>
                      <button type="button" class="sp-btn" :data-action="'sect-post-flower-' + post.id" :disabled="post.flowered || busy || refreshing" @click="runFlower(post.id)">{{ post.flowered ? t('Flowered') : t('Offer flower') }}</button>
                      <button type="button" class="sp-btn" :data-action="'sect-post-reply-' + post.id" :disabled="busy || refreshing || !state.joined" @click="openReply(post)">{{ t('Reply') }}</button>
                    </div>
                    <div v-if="expandedPostId === post.id" class="post-detail" :data-post-detail="post.id">
                      <p v-if="detailLoadingId === post.id" class="micro">{{ t('Reading the post…') }}</p>
                      <div v-if="detailError" class="sp-error compact" role="alert">
                        <p class="server-text">{{ detailError }}</p>
                        <button type="button" class="sp-btn" data-action="sect-retry-post" :disabled="detailLoadingId !== null || busy" @click="loadPostDetail(post.id)">{{ t('Retry') }}</button>
                      </div>
                      <template v-if="postDetail && postDetail.id === post.id">
                        <p class="server-copy" data-server-content="post.body">{{ postDetail.body }}</p>
                        <p v-if="!postDetail.replies.length" class="hint">{{ t('No replies yet.') }}</p>
                        <ul v-else class="reply-list">
                          <li v-for="reply in postDetail.replies" :key="reply.id" class="reply-item" :data-reply-id="reply.id">
                            <p class="micro"><strong>{{ reply.adventurer_name || t('Sect member') }}</strong> · {{ reply.created_at || '—' }}</p>
                            <p class="server-copy">{{ reply.content }}</p>
                          </li>
                        </ul>
                        <p v-if="!state.joined" class="hint">{{ t('Join the sect before replying to bulletin posts.') }}</p>
                        <label class="field reply-field">
                          <span class="micro">{{ t('Write a reply') }} ({{ replyText.length }}/{{ REPLY_MAX }})</span>
                          <textarea :ref="setReplyBox" v-model="replyText" rows="2" :maxlength="REPLY_MAX" :disabled="busy || !state.joined" :aria-label="t('Write a reply')"></textarea>
                        </label>
                        <button type="button" class="sp-btn primary" data-action="sect-reply-submit" :disabled="busy || refreshing || !state.joined || !replyText.trim()" @click="runReply(post.id)">{{ t('Submit reply') }}</button>
                      </template>
                    </div>
                  </li>
                </ul>
                <button v-if="bulletin.posts.length > POST_PREVIEW" type="button" class="sp-btn" data-action="sect-bulletin-more" @click="bulletinExpanded = !bulletinExpanded">{{ bulletinExpanded ? t('Show fewer posts') : t('Show all posts') }}</button>
              </template>
            </div>

            <!-- Exchange -->
            <div v-if="activeTab === 'exchange'" class="sp-tab-body" data-section="sect-exchange">
              <div v-if="!exchange" class="sp-block">
                <div v-if="resourceErrors.exchange" class="sp-error" role="alert">
                  <p class="server-text">{{ resourceErrors.exchange }}</p>
                  <button type="button" class="sp-btn" data-action="sect-retry-resource" data-resource="exchange" :disabled="refreshing || busy" @click="retryResource('exchange')">{{ t('Retry') }}</button>
                </div>
                <p v-else class="hint">{{ t('The exchange catalog could not be read.') }}</p>
              </div>
              <template v-else>
                <div v-if="resourceErrors.exchange" class="sp-error compact" role="alert">{{ resourceErrors.exchange }}</div>
                <div class="filter-bar">
                  <button
                    v-for="option in kindOptions"
                    :key="option.key"
                    type="button"
                    class="seg-btn"
                    :class="{ on: exchangeKind === option.key }"
                    data-action="sect-exchange-kind"
                    :data-kind="option.key"
                    @click="exchangeKind = option.key"
                  >{{ t(option.label) }}</button>
                </div>
                <div class="filter-bar">
                  <button type="button" class="seg-btn" :class="{ on: exchangeCurrency === '' }" data-action="sect-exchange-currency" data-currency="" @click="exchangeCurrency = ''">{{ t('All currencies') }}</button>
                  <button
                    v-for="option in currencyOptions"
                    :key="option.key"
                    type="button"
                    class="seg-btn"
                    :class="{ on: exchangeCurrency === option.key }"
                    data-action="sect-exchange-currency"
                    :data-currency="option.key"
                    @click="exchangeCurrency = option.key"
                  >{{ option.label }}</button>
                </div>
                <div v-if="lastExchange" class="ok-note" data-action="sect-exchange-receipt">
                  {{ lastExchange.name }} · {{ t('Cost') }} {{ lastExchange.cost }}<template v-if="lastExchange.discount_pct > 0"> (-{{ lastExchange.discount_pct }}%)</template> · {{ t('Contribution balance') }} {{ lastExchange.contribution_balance }} · {{ t('Spirit stones') }} {{ lastExchange.spirit_stone_balance }}<template v-if="grantedSummary"> · {{ grantedSummary }}</template>
                </div>
                <p v-if="!exchange.entries.length" class="hint">{{ t('No exchange entries yet.') }}</p>
                <p v-else-if="!visibleExchangeEntries.length" class="hint">{{ t('No exchange entries match these filters.') }}</p>
                <ul v-else class="list">
                  <li
                    v-for="entry in visibleExchangeEntries"
                    :key="entry.key"
                    class="row-item"
                    :class="{ on: entry.entitlement.available }"
                    :data-exchange-key="entry.key"
                    :data-available="String(entry.entitlement.available)"
                  >
                    <div class="row-between">
                      <strong>{{ entry.name }}<template v-if="entry.quantity > 1"> ×{{ entry.quantity }}</template></strong>
                      <span class="pill">{{ entry.cost }} {{ entry.currency_label }}<template v-if="entry.discount_pct > 0"> · -{{ entry.discount_pct }}%</template></span>
                    </div>
                    <p class="micro">{{ entry.kind === 'technique' ? t('Technique') : entry.kind === 'item' ? t('Item') : entry.kind }} · {{ entry.currency_label }}<template v-if="entry.discount_pct > 0"> · {{ t('Base cost') }} {{ entry.base_cost }}</template></p>
                    <p class="server-copy">{{ entry.description }}</p>
                    <p v-if="entry.daily_limit > 0 || entry.weekly_limit > 0" class="micro">
                      <template v-if="entry.daily_limit > 0">{{ t('Daily limit') }} {{ entry.daily_purchased ?? 0 }}/{{ entry.daily_limit }}</template>
                      <template v-if="entry.daily_limit > 0 && entry.weekly_limit > 0"> · </template>
                      <template v-if="entry.weekly_limit > 0">{{ t('Weekly limit') }} {{ entry.weekly_purchased ?? 0 }}/{{ entry.weekly_limit }}</template>
                    </p>
                    <p class="micro">{{ t('Required rank') }}: {{ entry.min_rank_key }} · {{ t('Building') }}: {{ entry.building_key }} Lv.{{ entry.building_level }} · {{ t('Owned balances') }}: {{ t('Contribution balance') }} {{ entry.entitlement.contribution_balance }} · {{ t('Spirit stones') }} {{ entry.entitlement.spirit_stone_balance }}</p>
                    <ul v-if="!entry.entitlement.available && entry.entitlement.reasons.length" class="reason-list">
                      <li v-for="(reason, idx) in entry.entitlement.reasons" :key="idx" class="warn-note">{{ reason }}</li>
                    </ul>
                    <button type="button" class="sp-btn" :data-action="'sect-exchange-' + entry.key" :disabled="busy || refreshing || !entry.entitlement.available" @click="confirmExchange = entry">{{ t('Exchange') }}</button>
                  </li>
                </ul>
              </template>
            </div>

            <!-- Honors -->
            <div v-if="activeTab === 'honors'" class="sp-tab-body" data-section="sect-honors">
              <section class="sp-card" data-section="sect-gifts">
                <h3>{{ t('Breakthrough gifts') }}</h3>
                <div v-if="!gifts" class="sp-block">
                  <div v-if="resourceErrors.gifts" class="sp-error" role="alert">
                    <p class="server-text">{{ resourceErrors.gifts }}</p>
                    <button type="button" class="sp-btn" data-action="sect-retry-resource" data-resource="gifts" :disabled="refreshing || busy" @click="retryResource('gifts')">{{ t('Retry') }}</button>
                  </div>
                  <p v-else class="hint">{{ t('The breakthrough gift records could not be read.') }}</p>
                </div>
                <template v-else>
                  <div v-if="resourceErrors.gifts" class="sp-error compact" role="alert">{{ resourceErrors.gifts }}</div>
                  <p v-if="!gifts.gifts.length" class="hint">{{ t('No breakthrough gifts recorded yet.') }}</p>
                  <ul v-else class="list">
                    <li v-for="(gift, idx) in gifts.gifts" :key="gift.realm_key + ':' + idx" class="row-item" :data-realm-key="gift.realm_key">
                      <div class="row-between">
                        <strong>{{ gift.crossed_realm_label || gift.realm_key }}<template v-if="gift.entered_realm_label"> · {{ gift.entered_realm_label }}</template></strong>
                        <span v-if="gift.at" class="pill">{{ gift.at }}</span>
                      </div>
                      <p v-if="gift.narrative" class="server-copy">{{ gift.narrative }}</p>
                      <p v-if="giftRewardLine(gift)" class="micro">{{ giftRewardLine(gift) }}</p>
                      <p v-if="gift.title_name || gift.title_code" class="micro">{{ t('Gift title') }}: {{ gift.title_name || gift.title_code }} · {{ gift.title_worn ? t('Title worn') : t('Title not worn') }}</p>
                    </li>
                  </ul>
                </template>
              </section>
              <section class="sp-card" data-section="sect-titles">
                <h3>{{ t('Sect titles') }}</h3>
                <div v-if="!titles" class="sp-block">
                  <div v-if="resourceErrors.titles" class="sp-error" role="alert">
                    <p class="server-text">{{ resourceErrors.titles }}</p>
                    <button type="button" class="sp-btn" data-action="sect-retry-resource" data-resource="titles" :disabled="refreshing || busy" @click="retryResource('titles')">{{ t('Retry') }}</button>
                  </div>
                  <p v-else class="hint">{{ t('The sect titles could not be read.') }}</p>
                </div>
                <template v-else>
                  <div v-if="resourceErrors.titles" class="sp-error compact" role="alert">{{ resourceErrors.titles }}</div>
                  <p v-if="!titles.titles.length" class="hint">{{ t('No sect titles yet.') }}</p>
                  <ul v-else class="list">
                    <li
                      v-for="title in titles.titles"
                      :key="title.code"
                      class="row-item"
                      :class="{ on: title.active }"
                      :data-title-code="title.code"
                      :data-available="String(title.is_available)"
                    >
                      <div class="row-between">
                        <strong>{{ title.name }}</strong>
                        <span class="pill">{{ title.active ? t('Worn') : title.is_available ? t('Earned') : t('Not yet earned') }}</span>
                      </div>
                      <p class="server-copy">{{ title.description }}</p>
                      <p class="micro">{{ title.condition }}<template v-if="title.progress_required > 0"> · {{ title.progress_current }}/{{ title.progress_required }}</template></p>
                    </li>
                  </ul>
                </template>
              </section>
            </div>
          </template>
        </div>

        <div v-if="confirmExchange" class="confirm-overlay" data-action="sect-confirm-dialog">
          <div class="confirm-box panel">
            <h3>{{ t('Confirm exchange') }}</h3>
            <p>{{ confirmExchange.name }} · {{ confirmExchange.cost }} {{ confirmExchange.currency_label }}<template v-if="confirmExchange.discount_pct > 0"> ({{ t('Base cost') }} {{ confirmExchange.base_cost }}, -{{ confirmExchange.discount_pct }}%)</template></p>
            <p class="micro">{{ t('Confirm exchange of this entry? The server deducts the listed cost and grants it once. This cannot be undone.') }}</p>
            <p class="micro">{{ t('Contribution balance') }} {{ confirmExchange.entitlement.contribution_balance }} · {{ t('Spirit stones') }} {{ confirmExchange.entitlement.spirit_stone_balance }}</p>
            <div class="confirm-actions">
              <button type="button" class="sp-btn" data-action="sect-cancel-exchange" :disabled="busy" @click="confirmExchange = null">{{ t('Cancel') }}</button>
              <button type="button" class="sp-btn primary" data-action="sect-confirm-exchange" :disabled="busy || refreshing || !confirmExchange.entitlement.available" @click="runExchange">{{ t('Confirm') }}</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.sp-overlay { position: fixed; inset: 0; z-index: 1685; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.sp-dialog { position: relative; width: min(660px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.sp-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.sp-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); letter-spacing: .04em; overflow-wrap: anywhere; }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.sp-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.sp-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; line-height: 1.6; }
.sp-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.sp-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 10px; overflow-wrap: anywhere; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.sp-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 11.5px; max-width: 100%; overflow-wrap: anywhere; }
.sp-btn:disabled { opacity: .45; cursor: default; }
.sp-btn.primary { background: var(--ink-gold); color: #21190e; border-color: var(--ink-gold); font-weight: 600; }
.sp-tabs { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 4px; margin: 8px 0 4px; }
.sp-tab { min-height: 34px; padding: 4px 3px; border: 1px solid rgba(145, 177, 169, .22); border-radius: 6px; background: rgba(10, 15, 19, .5); color: #c5d1ce; font-size: 11.5px; overflow-wrap: anywhere; }
.sp-tab.on { border-color: rgba(216, 171, 90, .62); background: rgba(216, 171, 90, .12); color: var(--ink-gold); }
.sp-tab-body { display: grid; gap: 0; }
.sp-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); min-width: 0; }
.sp-card h3 { margin: 0 0 7px; font-size: 13.5px; font-weight: 500; color: var(--ink-gold); overflow-wrap: anywhere; }
.sp-block { margin: 10px 0; }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: normal; overflow-wrap: anywhere; }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; overflow-wrap: anywhere; }
.hint { font-size: 11.5px; }
.server-copy { margin: 6px 0; font-size: 12px; color: rgba(232, 226, 212, .88); line-height: 1.65; overflow-wrap: anywhere; }
.warn-note { margin: 5px 0; font-size: 11px; color: #e79b88; line-height: 1.55; overflow-wrap: anywhere; }
.stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin: 7px 0; }
.stats-grid > div { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 2px; font-size: 11.5px; min-width: 0; }
.stats-grid span { font-size: 10.5px; color: var(--ink-muted); }
.stats-grid strong { font-weight: 500; color: var(--ink-paper); overflow-wrap: anywhere; }
.stats-grid em { font-style: normal; font-size: 10.5px; color: var(--ink-muted); overflow-wrap: anywhere; }
.list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 7px; }
.row-item { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 5px; font-size: 12px; min-width: 0; overflow-wrap: anywhere; }
.row-item.on { border-color: rgba(216, 171, 90, .62); }
.row-item strong { font-weight: 500; color: var(--ink-paper); overflow-wrap: anywhere; }
.reason-list { list-style: none; margin: 5px 0 7px; padding: 0; display: grid; gap: 3px; }
.check-list { list-style: none; margin: 6px 0; padding: 0; display: grid; gap: 3px; font-size: 11px; }
.check-list li { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px; color: var(--ink-muted); }
.check-list em { font-style: normal; color: #e79b88; }
.check-list em.ok { color: var(--ink-jade); }
.authority { margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(216, 171, 90, .14); }
.progress { margin: 7px 0; }
.progress-bar { height: 6px; border-radius: 999px; background: rgba(143, 160, 168, .18); overflow: hidden; }
.progress-bar span { display: block; height: 100%; background: var(--ink-gold); }
.unlock-block, .next-block { margin: 6px 0; padding-left: 8px; border-left: 2px solid rgba(216, 171, 90, .22); }
.sp-actions { margin-top: 9px; display: grid; gap: 8px; }
.action-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.donate-line { align-items: flex-end; }
.field { display: grid; gap: 3px; flex: 1 1 110px; min-width: 0; }
.field select, .field input, .field textarea { width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; min-height: 32px; padding: 5px 8px; border: 1px solid rgba(143, 160, 168, .28); border-radius: 6px; background: rgba(6, 10, 13, .7); color: var(--ink-paper); font-size: 12px; font-family: inherit; }
.reply-field { margin: 8px 0 6px; }
.filter-bar { display: flex; flex-wrap: wrap; gap: 5px; margin: 6px 0; }
.seg-btn { min-height: 30px; padding: 3px 9px; border: 1px solid rgba(143, 160, 168, .22); border-radius: 999px; background: transparent; color: var(--ink-muted); font-size: 10.5px; max-width: 100%; overflow-wrap: anywhere; }
.seg-btn.on { border-color: var(--ink-gold); color: var(--ink-gold); background: rgba(216, 171, 90, .12); }
.seg-btn:disabled { opacity: .5; }
.post-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.post-detail { margin-top: 6px; padding-top: 7px; border-top: 1px solid rgba(216, 171, 90, .14); display: grid; gap: 4px; }
.reply-list { list-style: none; margin: 4px 0; padding: 0; display: grid; gap: 6px; }
.reply-item { padding: 6px 8px; border-left: 2px solid rgba(143, 160, 168, .25); background: rgba(10, 15, 19, .3); }
.reply-item p { margin: 2px 0; }
.confirm-overlay { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .75); }
.confirm-box { width: min(420px, 100%); padding: 16px; overflow-wrap: anywhere; }
.confirm-box h3 { margin: 0 0 8px; font-size: 15px; font-weight: 500; color: var(--ink-gold); }
.confirm-box p { margin: 0 0 10px; font-size: 12px; line-height: 1.6; color: var(--ink-paper); }
.confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
@media (max-width: 720px) {
  .sp-overlay { padding: 8px; align-items: stretch; }
  .sp-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .sp-head { padding: 12px 13px 8px; }
  .sp-head h2 { font-size: 17px; }
  .sp-body { padding: 2px 12px 14px; }
  .sp-tabs { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .stats-grid, .confirm-actions { grid-template-columns: 1fr; }
}
</style>

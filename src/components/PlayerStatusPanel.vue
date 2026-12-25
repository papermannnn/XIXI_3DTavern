<script setup lang="ts">
import { t, locale } from '../data/i18n'
import { computed, ref, shallowRef, watch } from 'vue'
import { fetchPlayerState, fetchPlayerWallet, type PlayerItem, type PlayerState } from '../api/player-state'
import { guest, session } from '../data/auth-store'
import { exploreFor } from '../data/explore-store'
import { journey, refreshJourney, type JourneyPhase } from '../data/journey'
import { isLive, mainAdventurerId, serverOffsetMs } from '../data/tavern-store'

const props = defineProps<{ adventurerId: number; section: 'status' | 'inventory' }>()
const emit = defineEmits<{ journal: []; inventory: []; explore: []; characters: [] }>()

const player = shallowRef<PlayerState>()
const wallet = shallowRef<Awaited<ReturnType<typeof fetchPlayerWallet>>>()
const loading = ref(false)
const error = ref('')
const walletError = ref('')
const checkedAt = ref(0)
const refreshCount = ref(0)
const available = computed(() => isLive.value && !guest.value && mainAdventurerId.value === props.adventurerId)
const travel = computed(() => exploreFor.value === props.adventurerId ? journey.value : null)
const settlementId = computed(() => {
  const trip = travel.value
  return trip?.phase === 'completed' || trip?.phase === 'failed' ? trip.logId : undefined
})
const phases: Record<JourneyPhase, string> = {
  queued: 'Looking for companions', forming: 'Gathering the party', matched: 'Party formed · awaiting departure',
  checking: 'Checking for news', generating: 'Preparing the expedition', in_progress: 'Expedition underway',
  completed: 'Expedition complete · Journal updated', failed: 'Couldn’t save the entry · check your Journal',
}

// Only label known status codes. Keep player names verbatim.
const statusLabels = new Map([
  ['idle', 'Idle'], ['resting', 'Resting'], ['exploring', 'Exploring'], ['in_party', 'In a party'],
  ['activity', 'Tavern activity'], ['working', 'Working'], ['building', 'At a facility'],
  ['skill_school_queue', 'Waiting for a mentor'], ['building_queue', 'Waiting for a facility'],
  ['dying', 'Fighting for life'], ['dead', 'Fallen'], ['archived', 'Archived'],
])

function refresh() {
  refreshCount.value++
  if (exploreFor.value === props.adventurerId) void refreshJourney()
}

// A new settlement is a reason to re-read the character, never a source of items or balances.
watch([session, available, () => props.adventurerId, () => props.section, refreshCount, settlementId],
  async (_, __, onCleanup) => {
    player.value = undefined
    wallet.value = undefined
    error.value = walletError.value = ''
    loading.value = available.value
    if (!available.value) return

    const request = new AbortController()
    const { signal } = request
    function failed(message: string) {
      if (player.value) walletError.value = message
      else error.value = message
    }
    const timeout = setTimeout(() => {
      request.abort()
      failed('The request timed out. Please refresh.')
      loading.value = false
    }, 15_000)
    onCleanup(() => {
      clearTimeout(timeout)
      request.abort()
    })
    try {
      const detail = await fetchPlayerState(props.adventurerId, signal)
      if (signal.aborted) return
      checkedAt.value = Date.now() + serverOffsetMs.value
      player.value = detail
      const balances = await fetchPlayerWallet(detail, signal)
      if (!signal.aborted) wallet.value = balances
    } catch (cause) {
      if (!signal.aborted) failed(cause instanceof Error ? cause.message : 'Could not load your character.')
    } finally {
      clearTimeout(timeout)
      if (!signal.aborted) loading.value = false
    }
  }, { immediate: true })

const copper = computed(() => wallet.value?.gold ?? player.value?.gold)
const profile = computed(() => {
  const p = player.value
  if (!p) return ''
  return [p.level != null && `${t('Lv.')} ${p.level}`, p.realm_label, p.spirit_root_display, p.character_class].filter(Boolean).map(label => t(String(label))).join(' · ')
})

// Server recovery uses live anchors only. The *_updated_at timestamps are not recovery anchors.
function elapsedSeconds(anchor?: string) {
  const start = anchor && Date.parse(anchor)
  return typeof start === 'number' && Number.isFinite(start) ? Math.max(0, Math.floor((checkedAt.value - start) / 1000)) : 0
}
const hp = computed(() => {
  const p = player.value
  if (p?.hp == null || p.max_hp == null || !p.hp_recovery_minutes_per_point || p.hp_recovery_minutes_per_point <= 0) return p?.hp
  const gained = Math.floor(elapsedSeconds(p.hp_live_at) / (p.hp_recovery_minutes_per_point * 60))
  return Math.min(p.max_hp, p.hp + gained)
})
const stamina = computed(() => {
  const p = player.value
  if (p?.stamina == null || p.max_stamina == null || !p.stamina_recovery_per_minute || p.stamina_recovery_per_minute <= 0) return p?.stamina
  const minutes = Math.floor(elapsedSeconds(p.stamina_live_at) / 60)
  return Math.min(p.max_stamina, Math.floor(p.stamina + minutes * p.stamina_recovery_per_minute))
})

const collections = computed(() => [
  { key: 'carried', label: 'Carried', items: player.value?.equipment, empty: 'You’re carrying nothing.' },
  { key: 'warehouse', label: 'Warehouse', items: player.value?.warehouse, empty: 'Your warehouse is empty.',
    limit: player.value?.warehouse_capacity_limit },
])
function itemNotes(item: PlayerItem) {
  return [item.type && t(item.type), item.rarity && t(item.rarity), item.condition_label && t(item.condition_label), item.uses_left != null && 'Uses left: {n}',
    item.is_player_locked && 'Protected', item.recovering && 'Recovering'].filter(Boolean).map(label => t(String(label))).join(' · ')
}
</script>

<template>
  <div class="player" :data-player-status="section === 'status' ? '' : undefined"
    :data-inventory="section === 'inventory' ? '' : undefined" :data-player-id="player?.id" :aria-busy="loading">
    <header class="row">
      <div v-if="player">
        <h3 data-player-name>{{ player.name }}</h3>
        <p v-if="profile" class="muted">{{ t(profile) }}</p>
      </div>
      <h3 v-else>{{ section === 'status' ? t('Character') : t('Belongings') }}</h3>
      <button type="button" data-action="refresh-player" :disabled="loading || !available" @click="refresh">
        {{ loading ? t('Refreshing…') : t('Refresh') }}
      </button>
    </header>
    <p v-if="!available" class="notice" role="status">{{ t('Connect with your active character to see your current records.') }}</p>
    <p v-else-if="error" class="notice warning" role="alert">{{ t(error) }}</p>
    <p v-else-if="!player" class="notice" role="status">{{ t('Checking your records…') }}</p>
    <template v-else>
      <div v-if="section === 'status'" class="identity">
        <p>{{ t('Status') }} · <strong :data-player-condition="player.status ?? ''">{{ player.status ? t(statusLabels.get(player.status) ?? player.status) : t('Unavailable') }}</strong></p>
        <div class="pair">
          <div>
            <span class="muted">{{ t('HP') }}</span> <strong :data-player-hp="hp ?? ''">{{ hp ?? t('Unavailable') }}<template v-if="hp != null && player.max_hp != null"> / {{ player.max_hp }}</template></strong>
            <progress v-if="hp != null && player.max_hp && player.max_hp > 0" :aria-label="t('Health')" :max="player.max_hp" :value="hp" />
          </div>
          <div>
            <span class="muted">{{ t('Stamina') }}</span> <strong>{{ stamina ?? t('Unavailable') }}<template v-if="stamina != null && player.max_stamina != null"> / {{ player.max_stamina }}</template></strong>
            <progress v-if="stamina != null && player.max_stamina && player.max_stamina > 0" :aria-label="t('Stamina')" :max="player.max_stamina" :value="stamina" />
          </div>
        </div>
      </div>

      <dl class="pair wallet" :aria-label="t('Current wallet')">
        <div><dt>{{ t('Copper') }}</dt><dd :data-player-gold="copper ?? ''">{{ copper ?? t('Unavailable') }}</dd></div>
        <div><dt>{{ t('Spirit stones') }}</dt><dd :data-player-stones="wallet?.spirit_stone ?? ''">{{ wallet?.spirit_stone ?? (loading ? t('Loading…') : t('Unavailable')) }}</dd></div>
      </dl>
      <p v-if="walletError" role="alert" class="warning">{{ t('Wallet update failed:') }} {{ t(walletError) }}</p>
      <p class="muted">{{ t('Last checked') }} {{ new Date(checkedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) }}</p>

      <template v-if="section === 'status'">
        <section data-player-journey :data-phase="travel?.phase">
          <h4>{{ t('Expedition') }}</h4>
          <p aria-live="polite">
            {{ travel ? t(phases[travel.phase]) : t('No new expedition updates.') }}
            <strong v-if="travel?.destination"> · {{ t(travel.destination) }}</strong>
          </p>
          <div class="actions">
            <button type="button" data-action="status-explore" @click="emit('explore')">{{ travel && !settlementId ? t('View expedition') : t('Set out') }}</button>
            <button type="button" data-action="status-journal" @click="emit('journal')">{{ t('Journal') }}</button>
            <button type="button" data-action="status-inventory" @click="emit('inventory')">{{ t('View items') }}</button>
          </div>
        </section>
        <section>
          <h4>{{ t('Equipped skills') }}</h4>
          <p v-if="!player.skills" class="muted">{{ t('Skills unavailable.') }}</p>
          <p v-else-if="!player.skills.length" class="muted">{{ t('No skills equipped.') }}</p>
          <article v-for="skill in player.skills" :key="skill.id" :data-player-skill="skill.id">
            <strong>{{ t(skill.name) }}</strong>
            <p class="muted">{{ [skill.is_primary && 'Primary', skill.rarity_label, skill.tier_label, skill.recovering && 'Recovering'].filter(Boolean).map(label => t(String(label))).join(' · ') }}</p>
            <p v-if="skill.effect_summary" class="description">{{ t(skill.effect_summary) }}</p>
            <p v-if="skill.description && skill.description !== skill.effect_summary" class="description">{{ t(skill.description) }}</p>
          </article>
        </section>
      </template>

      <template v-else>
        <div class="row notice">
          <p>{{ t('Check the Journal to see what you gained or lost on each expedition.') }}</p>
          <button type="button" data-action="inventory-journal" @click="emit('journal')">{{ t('Journal') }}</button>
        </div>
        <section v-for="group in collections" :key="group.key" :data-inventory-section="group.key">
          <div class="row">
            <h4>{{ t(group.label) }}</h4>
            <span v-if="group.items" class="muted">
              <template v-if="group.limit != null">{{ group.items.length }} / {{ group.limit }} {{ t('slots') }}</template>
              <template v-else>{{ group.items.length }} {{ group.items.length === 1 ? t('stack') : t('stacks') }}</template>
            </span>
          </div>
          <p v-if="!group.items" class="muted">{{ t('Could not load items.') }}</p>
          <p v-else-if="!group.items.length" class="muted">{{ t(group.empty) }}</p>
          <details v-for="item in group.items" :key="item.id" data-inventory-item
            :data-item-id="item.id" :data-item-name="item.name" :data-quantity="item.quantity">
            <summary>
              <strong>{{ t(item.name) }}</strong> <span class="count">×{{ item.quantity }}</span>
              <span class="muted notes">{{ t(itemNotes(item)).replace('{n}', String(item.uses_left ?? '')) }}</span>
            </summary>
            <p class="description">{{ item.desc ? t(item.desc) : t('No description available.') }}</p>
          </details>
        </section>
      </template>
    </template>
    <button v-if="section === 'status' && !loading" type="button" class="manage" data-action="status-characters" @click="emit('characters')">{{ t('Manage characters →') }}</button>
  </div>
</template>

<style scoped>
.player { min-width: 0; overflow-wrap: anywhere; font-size: 14px; line-height: 1.6; color: var(--ink-paper); font-variant-numeric: tabular-nums; }
h3, h4, dl, dd, p { margin: 0; }
h3, h4, strong { font-weight: 500; }
h3 { font-size: 20px; }
h4 { color: var(--ink-gold); font-size: 12px; text-transform: uppercase; letter-spacing: .12em; margin-bottom: 4px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.row button { flex: none; }
.muted, dt, .notice { color: #b2c1c5; font-size: 13px; }
.muted:empty { display: none; }
.notice { margin: 12px 0 0; }
.warning { color: #ffb39d; white-space: pre-wrap; }
.identity { margin-top: 10px; }
.pair { display: grid; gap: 14px; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 7px; }
progress { display: block; width: 100%; height: 6px; accent-color: var(--ink-jade); margin-top: 3px; }
.wallet { background: rgba(216,171,90,.06); padding: 7px 10px; margin: 12px 0 4px; }
dd { color: var(--ink-gold); font-size: 17px; }
section { border-top: 1px solid var(--ink-line); margin-top: 12px; padding-top: 10px; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
button { min-height: 40px; padding: 6px 11px; border: 1px solid var(--ink-line); border-radius: 8px; color: var(--ink-gold); background: rgba(216,171,90,.07); font-size: 13px; }
button:disabled { opacity: .55; cursor: default; }
button:enabled:hover, summary:hover { background: rgba(216,171,90,.13); }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--ink-gold); outline-offset: -2px; }
.actions button { flex: 1 0 auto; }
.manage { width: 100%; margin-top: 14px; }
article, summary { padding: 8px 2px; }
article + article, details + details { border-top: 1px solid rgba(143,160,168,.2); }
summary { cursor: pointer; }
summary::marker, .count { color: var(--ink-gold); }
.count { white-space: nowrap; }
.notes { display: block; padding-left: 16px; }
.description { white-space: pre-wrap; line-height: 1.75; margin-top: 4px; }
details .description { border-left: 2px solid var(--ink-jade); padding-left: 10px; margin: 0 0 12px 5px; }
@media (max-width: 390px) { .row.notice { align-items: start; flex-direction: column; } }
</style>

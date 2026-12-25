<script setup lang="ts">
import { t } from '../data/i18n'
import { computed, ref, watch } from 'vue'
import { validId } from '../api/journal'
import { fetchPublicProfile, followProfile, unfollowProfile, type PublicProfile } from '../api/profile'
import { fetchSharedExpeditions, socialSimulator } from '../api/social'
import { guest, session } from '../data/auth-store'
import { socialBlocked, socialReady } from '../data/social-store'
import { isLive, mainAdventurerId } from '../data/tavern-store'
import { GENDER_CODE, PERSONALITY_LABEL, STATUS_LABEL } from '../data/backendZh'
import FellowPortrait from './FellowPortrait.vue'

const props = defineProps<{
  adventurerId: number
  source?: string
  logId?: number | null
  sharedTitle?: string
  canInvite?: boolean
}>()
const emit = defineEmits<{ write: [id: number, phrase?: string]; invite: [id: number] }>()
const profile = ref<PublicProfile>()
const retry = ref(0)
const loading = ref(false)
const changingFollow = ref(false)
const followFailed = ref(false)
const sharedCount = ref<number>()
const me = computed(() => isLive.value && !guest.value ? mainAdventurerId.value : null)

watch([() => props.adventurerId, me, session, retry], async ([id, viewer], _, onCleanup) => {
  profile.value = undefined
  changingFollow.value = followFailed.value = loading.value = false
  if (!validId(viewer) || !validId(id) || viewer === id) return
  const request = new AbortController()
  onCleanup(() => { request.abort(); profile.value = undefined })
  loading.value = true
  try {
    const card = await fetchPublicProfile(id, request.signal)
    if (!request.signal.aborted) profile.value = card
  } catch {
    // Never substitute a local seat or a namesake for a missing profile.
  } finally {
    if (!request.signal.aborted) loading.value = false
  }
}, { immediate: true })

const blocked = computed(() => socialBlocked.value.some(peer => peer.id === props.adventurerId))
const peer = computed(() => {
  const card = profile.value
  return card && card.id === props.adventurerId && card.id !== me.value && validId(me.value) && card.is_mine === false
    ? card : undefined
})
const canFollow = computed(() => typeof peer.value?.is_followed === 'boolean' && (!blocked.value || peer.value.is_followed))
const canContact = computed(() => peer.value?.is_player_created === true && !blocked.value &&
  peer.value.status !== 'dead' && peer.value.status !== 'archived')
const canWrite = computed(() => canContact.value && socialReady.value)
const mayInvite = computed(() => canContact.value && props.canInvite === true)
const journalTitle = computed(() => props.source === 'journal' && validId(props.logId)
  ? props.sharedTitle?.trim() || t('Journal entry') + ' #' + props.logId : undefined)

watch([me, () => peer.value?.id, canWrite], async ([viewer, id, ready], _, onCleanup) => {
  sharedCount.value = undefined
  if (!socialSimulator || !ready || !validId(viewer) || !validId(id) || document.hidden || !navigator.onLine) return
  const request = new AbortController()
  onCleanup(() => request.abort())
  try {
    const { items } = await fetchSharedExpeditions(viewer, id, request.signal)
    if (!request.signal.aborted && Array.isArray(items) && items.every(item => validId(item?.id))) {
      sharedCount.value = new Set(items.map(item => item.id)).size
    }
  } catch {
    // History is optional. The current journal entry is still evidence of a shared trip.
  }
}, { immediate: true })

async function toggleFollow() {
  const card = peer.value
  if (!card || !canFollow.value || changingFollow.value) return
  changingFollow.value = true
  followFailed.value = false
  try {
    const result = await (card.is_followed ? unfollowProfile : followProfile)(card.id)
    if (profile.value === card) card.is_followed = result.is_followed
  } catch {
    if (profile.value === card) followFailed.value = true
  } finally {
    if (profile.value === card) changingFollow.value = false
  }
}

function write(phrase?: string) {
  if (!canWrite.value || !peer.value) return
  if (phrase) emit('write', peer.value.id, phrase)
  else emit('write', peer.value.id)
}

function invite() {
  if (mayInvite.value && peer.value) emit('invite', peer.value.id)
}

const label = (value: string) => {
  const gender = GENDER_CODE[value]
  if (gender) return t(gender === 'female' ? 'Female' : 'Male')
  return t(PERSONALITY_LABEL[value] ?? STATUS_LABEL[value] ?? value)
}
const details = computed(() => {
  const card = profile.value
  if (!card) return
  return [card.gender && label(card.gender), card.realm_label && t(card.realm_label), card.level != null && t('Level') + ' ' + card.level]
    .filter(Boolean).join(' · ')
})
</script>

<template>
  <section class="card" data-action="fellow-card" :data-adventurer-id="adventurerId" :aria-busy="loading">
    <p v-if="loading" role="status">{{ t('Reading the calling card…') }}</p>
    <template v-else-if="profile">
      <div class="identity">
        <figure>
          <FellowPortrait :key="profile.id" :name="profile.name" />
          <figcaption v-if="!profile.has_appearance">{{ t('Portrait generated on this device') }}</figcaption>
        </figure>
        <div>
          <h2>{{ profile.name }}</h2>
          <p v-if="profile.active_title" class="title">{{ profile.active_title }}</p>
          <p v-if="details">{{ details }}</p>
          <p v-if="profile.spirit_root_label || profile.character_class">{{ [profile.spirit_root_label, profile.character_class].filter(Boolean).map(v => t(v!)).join(' · ') }}</p>
          <p v-if="profile.personality">{{ profile.personality.map(label).join(' · ') }}</p>
          <p v-if="profile.status" class="status">{{ label(profile.status) }}</p>
        </div>
      </div>
      <div v-if="journalTitle || sharedCount != null" class="shared">
        <p v-if="sharedCount != null">{{ t('Shared adventures ·') }} {{ sharedCount }}</p>
        <p v-if="journalTitle">{{ t('Together in your Journal ·') }} {{ journalTitle }}</p>
      </div>
      <p v-if="profile.is_mine">{{ t('One of your adventurers') }}</p>
      <p v-else-if="blocked">{{ t('You blocked this traveller.') }}</p>
      <div class="actions">
        <button v-if="canFollow" data-action="fellow-follow" :aria-pressed="profile.is_followed" :disabled="changingFollow" @click="toggleFollow">
          {{ changingFollow ? t('Updating…') : profile.is_followed ? t('Unfollow') : t('Follow') }}
        </button>
        <button v-if="mayInvite" class="invite" data-action="fellow-invite" @click="invite">{{ t('Invite to travel') }}</button>
      </div>
      <p v-if="followFailed" role="alert">{{ t('Could not confirm the change. Please try again.') }}</p>
      <div v-if="canWrite" class="letters">
        <button data-action="fellow-write" @click="write()">{{ t('Write a letter') }}</button>
        <button data-action="fellow-wave" @click="write(t('I bow in greeting, fellow traveller.'))">{{ t('Bow') }}</button>
        <button data-action="fellow-thank" @click="write(t('Thank you, fellow traveller!'))">{{ t('Thank') }}</button>
      </div>
    </template>
    <template v-else>
      <p role="alert">{{ t('This calling card is unavailable.') }}</p>
      <button data-action="fellow-retry" @click="retry++">{{ t('Try again') }}</button>
    </template>
  </section>
</template>

<style scoped>
.card { min-width: 0; overflow-wrap: anywhere; color: #dddcd1; }
.identity { display: grid; grid-template-columns: min(34%, 116px) minmax(0, 1fr); gap: 15px; align-items: center; margin-bottom: 12px; }
figure { margin: 0; text-align: center; background: radial-gradient(ellipse at 50% 42%, #72b79938, transparent 70%); }
figure :deep(.fellow-portrait), figure :deep(img) { width: 100%; height: auto; aspect-ratio: 116/144; }
figcaption { color: #b1bdb9; font-size: 11px; line-height: 1.3; }
h2 { margin: 0; font-size: clamp(22px, 6vw, 28px); font-weight: 400; line-height: 1.2; color: #efd196; }
p { margin: 4px 0; font-size: 14px; }
.title { font-style: italic; color: #dcb577; }
.status, .shared { color: #a8deca; }
.shared { border-top: 1px solid var(--ink-line); padding: 6px 0; }
.actions, .letters { display: flex; gap: 7px; flex-wrap: wrap; }
.letters { margin-top: 7px; }
button { flex: 1 1 auto; min-width: 0; min-height: 44px; padding: 6px 10px; border: 1px solid #b4956280; font-size: 15px; color: #eed195; background: #112124; }
.invite, .letters button:first-child { color: #c3eddb; background: #193a34; border-color: #6eaf9480; }
button:enabled:hover { background: #30423d; }
button:focus-visible { outline: 2px solid #f0c276; outline-offset: 1px; }
button:disabled { opacity: .65; cursor: wait; }
[role=alert] { color: #ffc2a6; }
@media (max-width: 380px) { .identity { gap: 10px; } button { font-size: 14px; padding-inline: 6px; } }
</style>

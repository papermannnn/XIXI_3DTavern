<script setup lang="ts">
import { isZh, t } from '../data/i18n'
import { GENDER_CODE, PERSONALITY_LABEL } from '../data/backendZh'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { WireMainAdventurer } from '../types'
import { isSignedIn, session } from '../data/auth-store'
import { isLive, selectMainAdventurer } from '../data/tavern-store'
import {
  cancelReservation,
  createCharacter,
  fetchCreationOptions,
  fetchReservationStatus,
  reserveCharacter,
  updateReservation,
  type CharacterDraft,
  type CreationOptions,
  type Reservation,
} from '../api/character'
import CharacterPreview3D from './CharacterPreview3D.vue'
import LegacyChoiceStrip from './LegacyChoiceStrip.vue'

const props = defineProps<{ roster: WireMainAdventurer; onboarding?: boolean }>()
const emit = defineEmits<{ changed: [advId?: number]; explore: []; pending: [boolean] }>()

type Action = 'load' | 'create' | 'reserve' | 'save' | 'cancel' | 'main'
const action = ref<Action | null>(null)
const options = ref<CreationOptions | null>(null)
const reservation = ref<Reservation | null>(null)
const errorText = ref('')
const successText = ref('')
const selectedName = ref('')
const feedback = ref<HTMLElement>()
const confirmCancel = ref(false)
const createdCharacter = ref<{ id: number; name: string } | null>(null)
const confirmedMainId = ref<number | null>(null)

const name = ref('')
const gender = ref('')
const personality = ref('')
const skillTemplateId = ref<number | ''>('')
const itemOneId = ref<number | ''>('')
const itemTwoId = ref<number | ''>('')

// Before the first visit to the hall, there is no seat snapshot to mark the session live.
const canAccess = computed(() => props.onboarding ? isSignedIn.value : isLive.value)
const canWrite = computed(() => canAccess.value && action.value === null)
const activeMainId = computed(() => confirmedMainId.value ?? props.roster.main_adventurer_id)
const currentMain = computed(() => props.roster.candidates.find((candidate) => candidate.id === activeMainId.value) ?? null)
const fallbackMain = computed(() => currentMain.value ?? props.roster.candidates[0] ?? null)
const inQueue = computed(() => Boolean(reservation.value))
const reservationLocked = computed(() => reservation.value?.is_unarchive_restore || reservation.value?.restore_adventurer_id != null)
const fieldsLocked = computed(() => !canWrite.value || reservationLocked.value)
const atCharacterLimit = computed(() => Boolean(options.value && props.roster.candidates.length >= options.value.max_per_player))
const directAllowed = computed(() => options.value?.direct_creation_enabled === true)
const skill = computed(() => options.value?.skills.find(s => s.id === skillTemplateId.value))
const itemOne = computed(() => options.value?.items.find(i => i.id === itemOneId.value))
const itemTwo = computed(() => options.value?.items.find(i => i.id === itemTwoId.value))
// Server enums stay Chinese in the request payload; only the visible label flips for English.
// Skills, items and their descriptions remain server content (no *_en fields exist yet).
const genderLabel = (value: string) => {
  if (isZh.value) return t(value)
  const code = GENDER_CODE[value] ?? value.trim().toLowerCase()
  return code === 'female' ? 'Female' : code === 'male' ? 'Male' : t(value)
}
const personalityLabel = (value: string) => isZh.value ? t(value) : (PERSONALITY_LABEL[value] ?? t(value))

const validName = /^[\p{Script=Han}A-Za-z][\p{Script=Han}A-Za-z' -]*$/u
const invalidName = computed(() => !!name.value.trim() && !validName.test(name.value.trim()))

const draft = computed<CharacterDraft | null>(() => {
  const opts = options.value
  const trimmed = name.value.trim()
  if (!opts || trimmed.length < 2 || invalidName.value || trimmed.length > opts.name_max_length) return null
  if (!gender.value || !opts.genders.includes(gender.value) || !personality.value || !opts.personalities.includes(personality.value)) return null
  if (!skill.value || !itemOne.value || !itemTwo.value || itemOne.value.id === itemTwo.value.id) return null
  return {
    name: trimmed,
    gender: gender.value,
    personality: personality.value,
    skill_template_id: skill.value.id,
    item_ids: [itemOne.value.id, itemTwo.value.id],
  }
})

function fillForm(saved: Reservation | null) {
  name.value = saved?.name ?? ''
  gender.value = saved?.gender ?? ''
  personality.value = saved?.personality ?? ''
  skillTemplateId.value = saved?.skill_template_id ?? ''
  itemOneId.value = saved?.item_ids?.[0] ?? ''
  itemTwoId.value = saved?.item_ids?.[1] ?? ''
}

function showReservation(saved: Reservation | null) {
  reservation.value = saved
  confirmCancel.value = false
  if (saved) fillForm(saved)
  emit('pending', !!saved)
}

// The account can change while a read or write is still in flight.
let generation = 0
async function runRequest<T>(nextAction: Action, request: () => Promise<T>, apply: (result: T) => void) {
  if (!canWrite.value) return
  const owner = session.value
  const current = ++generation
  action.value = nextAction
  errorText.value = ''
  successText.value = ''
  try {
    const result = await request()
    if (current === generation && owner === session.value) apply(result)
  } catch (error) {
    if (current === generation && owner === session.value) {
      errorText.value = error instanceof Error ? error.message : String(error)
    }
  } finally {
    if (current === generation) action.value = null
  }
}

function load(notify = false) {
  return runRequest('load', () => Promise.all([fetchCreationOptions(), fetchReservationStatus()]), ([nextOptions, saved]) => {
    options.value = nextOptions
    showReservation(saved)
    if (notify) emit('changed')
  })
}

function submit(kind: 'create' | 'reserve' | 'save') {
  const payload = draft.value
  if (!payload || fieldsLocked.value || (kind === 'save') !== inQueue.value) return
  if (!inQueue.value && atCharacterLimit.value) return
  if (kind === 'create') {
    if (!directAllowed.value || (props.onboarding && createdCharacter.value)) return
    return runRequest(kind, () => createCharacter(payload), result => {
      createdCharacter.value = { id: result.id, name: result.name }
      fillForm(null)
      showReservation(null)
      emit('changed', result.id)
    })
  }
  const send = kind === 'save' ? updateReservation : reserveCharacter
  return runRequest(kind, () => send(payload), saved => {
    showReservation(saved)
    successText.value = kind === 'save' ? 'Reservation updated.' : 'Reservation submitted. Waiting for the draw.'
    emit('changed')
  })
}

function onFormSubmit() {
  return submit(inQueue.value ? 'save' : directAllowed.value ? 'create' : 'reserve')
}

function cancelPendingReservation() {
  if (!canWrite.value || !inQueue.value) return
  if (!confirmCancel.value) {
    confirmCancel.value = true
    return
  }
  return runRequest('cancel', cancelReservation, result => {
    if (!result.cancelled) throw new Error('Cancellation could not be confirmed. Refresh to check the reservation.')
    if (reservationLocked.value) fillForm(null)
    showReservation(null)
    successText.value = 'Reservation cancelled.'
    emit('changed')
  })
}

function makeMain(id: number) {
  if (id === activeMainId.value) return
  return runRequest('main', () => selectMainAdventurer(id), result => {
    confirmedMainId.value = result.main_adventurer_id
    successText.value = '{name} is now your main character. Refreshing the roster…'
    selectedName.value = result.name
    emit('changed', result.main_adventurer_id)
  })
}

watch([session, canAccess], ([owner, enabled], [previous]) => {
  generation++
  action.value = null
  if (owner !== previous) {
    options.value = null
    reservation.value = null
    createdCharacter.value = null
    confirmedMainId.value = null
    confirmCancel.value = false
    successText.value = errorText.value = ''
    fillForm(null)
  }
  if (enabled) void load()
}, { immediate: true })
onBeforeUnmount(() => { generation++ })
watch(() => props.roster.main_adventurer_id, () => {
  confirmedMainId.value = null
})
watch(feedback, el => el?.scrollIntoView({ block: 'nearest' }), { flush: 'post' })
</script>

<template>
  <div class="character-content" :class="{ onboarding }" data-character-panel>
    <header class="character-head">
      <h2 v-if="onboarding">{{ inQueue ? t('Waiting for the draw') : t('Your first cultivator') }}</h2>
      <div v-else>
        <p class="eyebrow">{{ t('Character management') }}</p>
        <h2>{{ t('Cultivators') }}</h2>
      </div>
      <button class="refresh-btn" type="button" data-action="character-refresh" :disabled="!canWrite" @click="load(true)">
        {{ action === 'load' ? t('Refreshing…') : t('Refresh') }}
      </button>
    </header>

    <p v-if="!canAccess" class="notice">{{ onboarding ? t('Sign in to create a cultivator.') : t('Offline demo. Changes are disabled.') }}</p>
    <p v-if="errorText" ref="feedback" class="error-line" role="alert">{{ t(errorText) }}</p>
    <p v-else-if="successText" ref="feedback" class="success-line" role="status">{{ t(successText).replace('{name}', selectedName) }}</p>

    <section v-if="!onboarding || roster.candidates.length" class="roster-block" data-section="character-roster">
      <div class="section-head">
        <div>
          <p class="eyebrow">{{ t('Main character') }}</p>
          <h3>{{ currentMain?.name ?? fallbackMain?.name ?? t('No cultivators yet') }}</h3>
        </div>
        <span v-if="currentMain" class="current-tag">{{ t('Current') }}</span>
      </div>
      <p v-if="!currentMain && fallbackMain" class="dim-note">{{ t('Until you choose a main character, the first cultivator on the list will stand in.') }}</p>
      <p v-if="!props.roster.candidates.length" class="dim-note">{{ t('Create or reserve your first cultivator to begin.') }}</p>
      <ul v-else class="candidate-list">
        <li v-for="candidate in props.roster.candidates" :key="candidate.id" class="candidate-row" :class="{ selected: candidate.id === activeMainId }">
          <div class="candidate-copy">
            <strong>{{ candidate.name }}</strong>
            <small>ID {{ candidate.id }} · {{ t('Lv.') }} {{ candidate.level ?? '?' }} · {{ candidate.status ? t(candidate.status) : '—' }}</small>
          </div>
          <button class="small-btn" type="button" data-action="character-main" :data-adv-id="candidate.id" :disabled="!canWrite || candidate.id === activeMainId" @click="makeMain(candidate.id)">
            {{ candidate.id === activeMainId ? t('Main') : action === 'main' ? t('Saving…') : t('Set as main') }}
          </button>
        </li>
      </ul>
      <button class="wide-btn explore-btn" type="button" data-action="character-explore" :disabled="!props.roster.candidates.length || action !== null" @click="emit('explore')">
        {{ t('Set out with {name} →').replace('{name}', currentMain?.name ?? fallbackMain?.name ?? t('a cultivator')) }}
      </button>
    </section>

    <section v-if="createdCharacter" class="created-note" data-section="character-created" role="status">
      <strong>{{ t('{name} has joined your roster.').replace('{name}', createdCharacter.name) }}</strong>
      <p v-if="onboarding">{{ t('If your journey hasn’t started yet, refresh to check your roster.') }}</p>
      <ol v-else class="next-steps">
        <li>{{ t('Once the roster updates, select “Set as main” beside your chosen cultivator.') }}</li>
        <li>{{ t('Check your main character above, then set out on an expedition.') }}</li>
      </ol>
      <small>{{ t('Character ID') }} {{ createdCharacter.id }}</small>
    </section>

    <section v-if="options && (inQueue || (!atCharacterLimit && !(onboarding && createdCharacter)))" class="character-block" :data-section="inQueue ? 'character-reservation' : 'character-creation'">
      <div v-if="inQueue || !onboarding" class="section-head">
        <h3 v-if="reservation">{{ t('Reservation for {name}').replace('{name}', reservation.name) }}</h3>
        <h3 v-else>{{ t('New cultivator') }}</h3>
        <span v-if="reservation" class="status-tag">{{ t(reservation.status ?? '') }}</span>
        <span v-else class="limit-tag">{{ roster.candidates.length }} / {{ options.max_per_player }}</span>
      </div>
      <div v-if="inQueue" class="queue-note" data-character-waiting>
        <p>{{ t('The innkeeper draws names from the reservation list. Refresh to check the results, or sign in again later.') }}</p>
        <p v-if="reservationLocked">{{ t('This reservation restores an archived cultivator. You can cancel it, but you can’t edit it.') }}</p>
        <p v-else>{{ t('You can change or cancel your reservation while you wait.') }}</p>
      </div>
      <p v-else class="intro">{{ t('Name your cultivator and choose a personality, one skill and two different items for the journey.') }}</p>
      <form class="character-form" data-action="character-form" @submit.prevent="onFormSubmit">
        <CharacterPreview3D :name="name.trim()" :gender="gender" />
        <LegacyChoiceStrip />
        <div class="fields">
          <label>{{ t('Display name') }}
            <input data-action="character-name" v-model="name" :maxlength="options.name_max_length" :disabled="fieldsLocked" :aria-invalid="invalidName" autocomplete="off" required />
            <small :class="{ invalid: invalidName }">{{ t('Use 2–{n} characters. Start with a Chinese character or an English letter. Spaces, apostrophes and hyphens are also allowed after the first character.').replace('{n}', String(options.name_max_length)) }}</small>
          </label>
          <div class="field-grid">
            <label>{{ t('Gender') }}
              <select data-action="character-gender" v-model="gender" :disabled="fieldsLocked" required>
                <option disabled value="">{{ t('Choose a gender') }}</option>
                <option v-for="value in options.genders" :key="value" :value="value">{{ genderLabel(value) }}</option>
              </select>
            </label>
            <label>{{ t('Personality') }}
              <select data-action="character-personality" v-model="personality" :disabled="fieldsLocked" required>
                <option disabled value="">{{ t('Choose a personality') }}</option>
                <option v-for="value in options.personalities" :key="value" :value="value">{{ personalityLabel(value) }}</option>
              </select>
            </label>
          </div>
          <label>{{ t('Starting skill') }}
            <select data-action="character-skill" v-model="skillTemplateId" :disabled="fieldsLocked" required>
              <option disabled value="">{{ t('Choose a skill') }}</option>
              <option v-for="s in options.skills" :key="s.id" :value="s.id">{{ t(s.name) }}</option>
            </select>
            <small v-if="skill?.description" data-skill-description>{{ t(skill.description) }}</small>
          </label>
          <div class="field-grid">
            <label>{{ t('Starting item 1') }}
              <select data-action="character-item-1" v-model="itemOneId" :disabled="fieldsLocked" required>
                <option disabled value="">{{ t('Choose an item') }}</option>
                <option v-for="it in options.items" :key="it.id" :value="it.id" :disabled="it.id === itemTwoId">{{ t(it.name) }}</option>
              </select>
              <small v-if="itemOne?.description" data-item-description="1">{{ t(itemOne.description) }}</small>
            </label>
            <label>{{ t('Starting item 2') }}
              <select data-action="character-item-2" v-model="itemTwoId" :disabled="fieldsLocked" required>
                <option disabled value="">{{ t('Choose a different item') }}</option>
                <option v-for="it in options.items" :key="it.id" :value="it.id" :disabled="it.id === itemOneId">{{ t(it.name) }}</option>
              </select>
              <small v-if="itemTwo?.description" data-item-description="2">{{ t(itemTwo.description) }}</small>
            </label>
          </div>
        </div>
        <div class="form-actions">
          <template v-if="inQueue">
            <button class="wide-btn" type="submit" data-action="character-edit-save" :disabled="fieldsLocked || !draft">{{ action === 'save' ? t('Saving…') : t('Save reservation') }}</button>
            <button v-if="!confirmCancel" class="text-btn danger" type="button" data-action="character-cancel" :disabled="!canWrite" @click="cancelPendingReservation">{{ t('Cancel reservation') }}</button>
            <template v-else>
              <p class="dim-note">{{ t('Remove {name} from the draw?').replace('{name}', reservation?.name ?? '') }}</p>
              <button class="text-btn danger" type="button" data-action="character-cancel-confirm" :disabled="!canWrite" @click="cancelPendingReservation">{{ t('Confirm cancellation') }}</button>
              <button class="text-btn" type="button" data-action="character-cancel-dismiss" :disabled="action !== null" @click="confirmCancel = false">{{ t('Keep reservation') }}</button>
            </template>
          </template>
          <template v-else>
            <button v-if="directAllowed" class="wide-btn primary-btn" type="submit" data-action="character-create" :disabled="!canWrite || !draft">{{ action === 'create' ? t('Creating…') : t('Create now') }}</button>
            <p class="dim-note">
              <template v-if="directAllowed">{{ t('Prefer to wait?') }} </template>
              <template v-else>{{ t('Instant creation is unavailable.') }} </template>
              {{ t('The innkeeper draws names from the reservation list. If yours is drawn, your cultivator joins the roster.') }}
            </p>
            <button class="wide-btn" :type="directAllowed ? 'button' : 'submit'" data-action="character-reserve" :disabled="!canWrite || !draft" @click.prevent="submit('reserve')">{{ action === 'reserve' ? t('Submitting…') : t('Submit reservation') }}</button>
          </template>
        </div>
      </form>
    </section>
    <section v-else-if="options && atCharacterLimit && !(onboarding && createdCharacter)" class="limit-note" data-section="character-limit">
      <p class="eyebrow">{{ t('Roster full') }}</p>
      <h3>{{ t('No slots available') }}</h3>
      <p>{{ t('You’ve reached the limit of {n} active cultivators and can’t make another reservation.').replace('{n}', String(options.max_per_player)) }}</p>
    </section>
    <p v-else-if="!options && canAccess" class="dim-note" role="status">
      {{ action === 'load' ? t('Checking your reservation and starting options…') : t('Select Refresh to try again.') }}
    </p>
  </div>
</template>

<style scoped>
.character-content { display: grid; gap: 16px; min-width: 0; padding: 2px 1px 24px; overflow-wrap: anywhere; container-type: inline-size; }
.character-content.onboarding { padding-bottom: 2px; gap: 12px; }
.character-head, .section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.eyebrow { margin: 0 0 4px; color: var(--ink-gold); font-size: 10px; letter-spacing: .18em; text-transform: uppercase; }
h2, h3 { margin: 0; letter-spacing: .05em; }
h2 { font-size: 19px; }
h3 { font-size: 15px; }
.refresh-btn, .small-btn, .wide-btn, .text-btn { font: inherit; }
.refresh-btn, .small-btn { border: 1px solid var(--ink-line); border-radius: 8px; background: rgba(216, 171, 90, .08); color: var(--ink-gold); }
.refresh-btn { padding: 6px 10px; font-size: 11px; }
.small-btn { padding: 6px 9px; font-size: 10px; white-space: nowrap; }
.wide-btn { width: 100%; padding: 9px 11px; border: 1px solid rgba(216, 171, 90, .45); border-radius: 8px; background: rgba(216, 171, 90, .12); color: var(--ink-gold); font-size: 12px; }
.primary-btn { background: rgba(95, 174, 154, .16); border-color: rgba(95, 174, 154, .55); color: #8fd8c2; }
.explore-btn { margin-top: 12px; }
.roster-block, .character-block, .limit-note, .created-note { display: grid; gap: 11px; padding: 13px; border: 1px solid rgba(216, 171, 90, .18); border-radius: 11px; background: rgba(10, 15, 19, .26); }
.candidate-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.candidate-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 10px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 9px; background: rgba(10, 15, 19, .42); }
.candidate-row.selected { border-color: rgba(95, 174, 154, .55); background: rgba(95, 174, 154, .08); }
.candidate-copy { display: grid; gap: 3px; min-width: 0; }
.candidate-copy strong { overflow: hidden; text-overflow: ellipsis; }
.candidate-copy small, .dim-note, .created-note p, .limit-note p { margin: 0; color: var(--ink-muted); font-size: 11px; line-height: 1.6; }
.current-tag, .status-tag, .limit-tag { flex: none; padding: 2px 7px; border: 1px solid rgba(95, 174, 154, .55); border-radius: 999px; color: var(--ink-jade); font-size: 10px; }
.status-tag { border-color: rgba(216, 171, 90, .5); color: var(--ink-gold); text-transform: capitalize; }
.limit-tag { border-color: rgba(143, 160, 168, .35); color: var(--ink-muted); }
.character-head { align-items: center; }
.onboarding h2 { font-size: clamp(21px, 4cqi, 27px); font-weight: 500; letter-spacing: .02em; }
.onboarding .character-block { border: none; background: none; padding: 0; }
.onboarding .refresh-btn { min-height: 36px; flex: none; font-size: 13px; }
.intro, .queue-note { margin: 0; color: #c7d0cc; font-size: 13px; line-height: 1.5; }
.queue-note { display: grid; gap: 3px; border-left: 2px solid var(--ink-gold); padding-left: 12px; }
.queue-note p { margin: 0; }
.character-form, .fields { display: grid; gap: 12px; min-width: 0; }
.fields { align-content: start; }
label { display: grid; align-content: start; gap: 5px; min-width: 0; color: #d7dcd3; font-size: 13px; }
label small { color: #a9bbbe; line-height: 1.5; font-size: 12px; }
label .invalid { color: #f0b8a8; }
input, select { width: 100%; min-width: 0; min-height: 38px; padding: 7px 9px; border: 1px solid rgba(143, 160, 168, .38); border-radius: 7px; background: #10191e; color: var(--ink-paper); font: inherit; font-size: 14px; text-overflow: ellipsis; }
select:invalid { color: #a9bbbe; }
input:focus, select:focus { outline: none; border-color: var(--ink-gold); }
.field-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.form-actions { display: grid; gap: 8px; margin-top: 2px; }
.text-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 11px; text-align: left; }
.text-btn.danger { color: #e08a74; }
.notice, .error-line, .success-line { margin: 0; padding: 8px 10px; border-radius: 8px; font-size: 11px; line-height: 1.55; }
.notice { border: 1px solid rgba(143, 160, 168, .22); color: var(--ink-muted); }
.error-line { border: 1px solid rgba(192, 86, 63, .5); color: #f0b8a8; }
.success-line, .created-note { border-color: rgba(95, 174, 154, .42); color: #b7e4d3; }
.created-note strong { color: #b7e4d3; }
.created-note small { color: var(--ink-muted); font-size: 10px; }
.next-steps { display: grid; gap: 4px; margin: 0; padding-left: 18px; color: var(--ink-muted); font-size: 11px; line-height: 1.55; }
.next-steps b { color: #b7e4d3; }
.limit-note { border-color: rgba(143, 160, 168, .25); }
button:disabled, input:disabled, select:disabled { cursor: not-allowed; opacity: .5; }
.form-actions .dim-note { font-size: 12px; color: #a9bbbe; }
.form-actions button { min-height: 38px; font-size: 13px; }
.onboarding .notice, .onboarding .error-line, .onboarding .success-line { font-size: 13px; }
.onboarding .primary-btn { font-size: 15px; min-height: 42px; }
@container (min-width: 565px) {
  .character-form { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); column-gap: 20px; }
  .form-actions { grid-column: 1 / -1; }
}
@container (max-width: 350px) {
  .candidate-row { align-items: flex-start; }
  .field-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>

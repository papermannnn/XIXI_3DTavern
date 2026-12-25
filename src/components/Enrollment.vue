<script setup lang="ts">
import { t } from '../data/i18n'
import LanguageSwitch from './LanguageSwitch.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { WireMainAdventurer } from '../types'
import { displayName, session } from '../data/auth-store'
import { refreshMainAdventurer } from '../data/tavern-store'
import { ApiError } from '../api/client'
import { fetchOwnedCharacters, isHistorical, type OwnedCharacter } from '../api/journal-characters'
import CharacterPanel from './CharacterPanel.vue'

const emit = defineEmits<{ done: []; signout: [] }>()
const roster = ref<WireMainAdventurer>()
const history = ref<OwnedCharacter[] | null>(null)
const checking = ref(false)
const error = ref('')
const historyError = ref('')
const problem = computed(() => error.value || historyError.value)
const pending = ref(false)
let revision = 0
let timer: number | undefined

// Only a verified living candidate unlocks the hall. A reservation is not a character.
// A fallen or archived character still owns a journal, so the account's full /list
// roster is checked before a returning player is forced to create someone new.
async function checkRoster() {
  const account = session.value
  const request = ++revision
  checking.value = true
  error.value = ''
  historyError.value = ''
  const next = await refreshMainAdventurer()
  if (request !== revision || account !== session.value) return
  if (!next) {
    checking.value = false
    error.value = 'We couldn’t check your roster. Try again, or sign out and back in.'
    return
  }
  if (next.candidates.length) {
    checking.value = false
    emit('done')
    return
  }
  history.value = null
  try {
    const rows = await fetchOwnedCharacters()
    if (request !== revision || account !== session.value) return
    checking.value = false
    history.value = rows
    if (rows.some(isHistorical)) emit('done')
  } catch (cause) {
    if (request !== revision || account !== session.value) return
    checking.value = false
    // Older runtime builds have no owner roster. Fall back to the verified living roster
    // instead of blocking the form behind a missing endpoint.
    if (cause instanceof ApiError && cause.status === 404) {
      roster.value = next
      return
    }
    // An unread roster is not an empty account: keep the retry path instead of the form.
    historyError.value = cause instanceof Error ? cause.message : String(cause)
    return
  }
  if (!history.value?.some(isHistorical)) roster.value = next
}

function checkDraw() {
  if (pending.value && !checking.value && !document.hidden && navigator.onLine !== false) void checkRoster()
}

onMounted(() => {
  void checkRoster()
  timer = window.setInterval(checkDraw, 15_000)
  document.addEventListener('visibilitychange', checkDraw)
  window.addEventListener('online', checkDraw)
})
onBeforeUnmount(() => {
  revision++
  clearInterval(timer)
  document.removeEventListener('visibilitychange', checkDraw)
  window.removeEventListener('online', checkDraw)
})
</script>

<template>
  <section class="enrollment" data-onboarding :aria-label="t('Cultivator registration')" @keydown.stop>
    <div class="enroll-card">
      <header>
        <span>{{ displayName }} · {{ roster ? t('Step 2 of 2 · Cultivator') : t('Xianxia Tavern') }}</span>
        <div class="enroll-actions">
          <LanguageSwitch />
          <button type="button" data-action="onboarding-signout" @click="emit('signout')">{{ t('Sign out') }}</button>
        </div>
      </header>
      <div v-if="problem" class="problem" role="alert">
        {{ t(problem) }}
        <button type="button" data-action="onboarding-retry" :disabled="checking" @click="checkRoster">{{ t('Retry') }}</button>
      </div>
      <p v-else-if="!roster" role="status">{{ t('Checking your roster…') }}</p>
      <CharacterPanel v-if="roster" :roster="roster" onboarding @pending="pending = $event" @changed="checkRoster" />
      <p v-if="pending" data-draw-waiting role="status">{{ t('We’ll check the draw automatically while you’re here.') }}</p>
    </div>
  </section>
</template>

<style scoped>
.enrollment { position: fixed; inset: 0; z-index: 35; display: flex; overflow: auto; padding: clamp(10px, 3vw, 32px); background: linear-gradient(115deg, #06101388, #080f16ca); }
.enroll-card { width: min(740px, 100%); margin: auto; padding: clamp(16px, 3vw, 26px); border: 1px solid var(--ink-line); border-top: 2px solid var(--ink-gold); background: linear-gradient(145deg, #142729f7, #0b1317fa); box-shadow: 0 20px 70px #0008; }
header, .problem { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px 12px; margin-bottom: 12px; font-size: 13px; overflow-wrap: anywhere; }
header span { flex: 1 1 160px; min-width: 0; color: #e5c58c; letter-spacing: .1em; font-size: 11px; text-transform: uppercase; }
.enroll-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
button { flex: none; padding: 6px; min-height: 38px; color: #cad5d0; background: transparent; border: 0; text-decoration: underline; text-underline-offset: 4px; }
button:hover { color: var(--ink-gold); }
.problem { padding: 8px; color: #ffc4a0; border-left: 2px solid var(--ink-blood); }
p { margin: 12px 0; font-size: 14px; line-height: 1.6; color: #bed5cd; }
</style>
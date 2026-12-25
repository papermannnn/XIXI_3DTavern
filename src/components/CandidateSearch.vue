<script setup lang="ts">
import { t } from '../data/i18n'
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { fetchCandidates, type InviteCandidate } from '../api/party'
import { validId } from '../api/journal'
import { partyTicket, partyFor } from '../data/party-store'
import { socialBlocked } from '../data/social-store'

const props = defineProps<{ ticketId: number; disabled: boolean }>()
const emit = defineEmits<{ profile: [id: number] }>()
const search = ref('')
const entries = shallowRef<InviteCandidate[]>()
const error = ref('')
const busy = ref(false)
let reading: AbortController | undefined
function reset() {
  reading?.abort()
  reading = undefined
  entries.value = undefined
  busy.value = false
  error.value = ''
}
onBeforeUnmount(reset)
async function find() {
  const id = props.ticketId, me = partyFor.value
  if (props.disabled || busy.value || !validId(me) || document.hidden || !navigator.onLine) return
  reset()
  const controller = reading = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  busy.value = true
  try {
    const list = await fetchCandidates(id, search.value, controller.signal)
    const team = partyTicket.value
    if (reading !== controller || partyFor.value !== me || team?.id !== id || !team.is_owner || team.status !== 'forming') return
    entries.value = list.filter(row => validId(row?.adventurer_id) && typeof row.name === 'string' && row.name.trim()
      && !team.members.some(m => m.adventurer_id === row.adventurer_id)
      && !socialBlocked.value.some(p => p.id === row.adventurer_id))
  } catch {
    if (reading === controller) error.value = 'The register is unavailable. Try again.'
  } finally {
    clearTimeout(timeout)
    if (reading === controller) { reading = undefined; busy.value = false }
  }
}
</script>

<template>
  <details @toggle="reset">
    <summary>{{ t('Look up a companion') }}</summary>
    <form @submit.prevent="find">
      <input v-model="search" type="search" :aria-label="t('Adventurer’s name')" :placeholder="t('Name · optional')" maxlength="40" @input="reset" />
      <button class="candidate-find" :disabled="disabled || busy">{{ busy ? t('Checking…') : t('Search') }}</button>
    </form>
    <p v-if="error" role="alert">{{ t(error) }}</p>
    <p v-if="entries && !entries.length">{{ t('No eligible companions found.') }}</p>
    <div class="people">
      <button v-for="person in entries" :key="person.adventurer_id" class="candidate" :data-adventurer-id="person.adventurer_id"
        :disabled="disabled" @click="emit('profile', person.adventurer_id)">
        {{ person.name }}<span v-if="person.level != null"> {{ t('· Lv.') }} {{ person.level }}</span>{{ person.is_followed ? ' · ' + t('Following') : '' }} ↗
      </button>
    </div>
  </details>
</template>

<style scoped>
summary { cursor: pointer; color: var(--ink-gold); padding: 10px 0; }
form { display: flex; gap: 8px; }
input, button { border: 1px solid var(--ink-line); min-height: 44px; padding: 6px 10px; background: #0b1a20; color: #e8d4ad; font: inherit; }
input { flex: 1; min-width: 0; font-size: 16px; }
.people { display: grid; max-height: 210px; overflow: auto; }
.candidate { text-align: left; color: #a6dcc7; }
button:disabled { opacity: .55; }
</style>

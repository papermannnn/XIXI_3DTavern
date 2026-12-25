<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../data/i18n'
import { chooseLegacy, fetchLegacyState, type LegacyChoice, type LegacyState } from '../api/legacy'
import { guest, isSignedIn } from '../data/auth-store'

/** Starting legacy selection shown on the character creation path; applied by the server on creation. */
const state = ref<LegacyState | null>(null)
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
const notice = ref('')
const confirmChoice = ref<LegacyChoice | null>(null)
let disposed = false

const choices = computed(() => state.value?.legacy?.unlocked_choices ?? [])

async function load() {
  if (!isSignedIn.value || guest.value) { loading.value = false; return }
  loading.value = true
  try {
    state.value = await fetchLegacyState()
    errorText.value = ''
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : String(error)
  } finally {
    loading.value = false
  }
}

async function runChoose() {
  const choice = confirmChoice.value
  if (!choice || busy.value) return
  busy.value = true
  errorText.value = ''
  notice.value = ''
  try {
    const receipt = await chooseLegacy(choice.key)
    state.value = receipt.state
    notice.value = receipt.serverMessage
    confirmChoice.value = null
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : String(error)
    confirmChoice.value = null
  } finally {
    busy.value = false
  }
}

onMounted(() => { void load() })
onBeforeUnmount(() => { disposed = true })
</script>

<template>
  <section v-if="state?.enabled && choices.length" class="legacy-strip" data-section="starting-legacy" data-legacy-panel>
    <p class="eyebrow">{{ t('Starting legacy') }} · {{ state.legacy?.tier_label }}</p>
    <p class="micro">{{ t('Choose a next-life legacy before creating this cultivator; the server applies your choice on creation.') }}</p>
    <p v-if="errorText" class="err" role="alert">{{ errorText }}</p>
    <p v-if="notice" class="ok" data-server-message="true">{{ notice }}</p>
    <div class="choice-list">
      <button v-for="c in choices" :key="c.key" type="button" class="choice-btn" :class="{ on: c.selected }"
        :data-action="c.selected ? undefined : 'starting-legacy-select'" :data-choice-key="c.key"
        :disabled="!c.available || c.selected || busy || loading" @click="confirmChoice = c">
        <strong>{{ c.name }}</strong>
        <small>{{ t('Cost') }} {{ c.cost }}<template v-if="c.blocked_reason"> · {{ c.blocked_reason }}</template></small>
      </button>
    </div>
    <p v-if="confirmChoice" class="confirm-row" data-action="starting-legacy-confirm">
      <span>{{ confirmChoice.name }} · {{ t('Cost') }} {{ confirmChoice.cost }} {{ t('Legacy points') }}</span>
      <button type="button" class="mini-btn" data-action="starting-legacy-cancel" @click="confirmChoice = null">{{ t('Cancel') }}</button>
      <button type="button" class="mini-btn primary" data-action="starting-legacy-choose" :disabled="busy" @click="runChoose">{{ t('Confirm') }}</button>
    </p>
  </section>
</template>

<style scoped>
.legacy-strip { grid-column: 1 / -1; padding: 9px 10px; border: 1px solid rgba(216, 171, 90, .28); border-radius: 8px; background: rgba(216, 171, 90, .05); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-gold); text-transform: uppercase; }
.micro { margin: 0 0 6px; font-size: 10.5px; line-height: 1.5; color: var(--ink-muted); }
.err { margin: 5px 0; font-size: 11px; color: #f0b8a8; overflow-wrap: anywhere; }
.ok { margin: 5px 0; font-size: 11px; color: var(--ink-jade); overflow-wrap: anywhere; }
.choice-list { display: flex; flex-wrap: wrap; gap: 6px; }
.choice-btn { padding: 5px 9px; border: 1px solid rgba(143, 160, 168, .26); border-radius: 7px; background: rgba(10, 15, 19, .4); color: var(--ink-paper); display: grid; gap: 2px; text-align: left; font-size: 11.5px; }
.choice-btn strong { font-weight: 500; }
.choice-btn small { font-size: 9.5px; color: var(--ink-muted); }
.choice-btn.on { border-color: var(--ink-jade); color: var(--ink-jade); }
.choice-btn:disabled { opacity: .5; }
.confirm-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 7px 0 0; font-size: 11px; color: var(--ink-gold); }
.mini-btn { min-height: 28px; padding: 3px 9px; border: 1px solid rgba(216, 171, 90, .4); border-radius: 6px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 11px; }
.mini-btn.primary { background: var(--ink-gold); color: #21190e; font-weight: 600; }
</style>

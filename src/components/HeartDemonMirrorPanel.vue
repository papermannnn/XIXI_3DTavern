<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { t } from '../data/i18n'
import {
  fetchHeartDemonArchive, fetchMirrorState, submitMirrorAnswers,
  type HeartDemonArchiveState, type MirrorState,
} from '../api/heart-demon'
import { ensureMainAdventurer, isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const advId = ref<number | null>(null)
const mirror = ref<MirrorState | null>(null)
const archive = ref<HeartDemonArchiveState | null>(null)
const draft = reactive<Record<string, string>>({})
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
const serverNotice = ref('')

const unavailableLabels: Record<string, string> = {
  disabled: 'Mirror disabled',
  realm_unimplemented: 'Realm not implemented',
  gate_locked: 'Fate gate locked',
  dead: 'Adventurer fallen',
  not_started: 'Journey not started',
  journey_completed: 'Journey completed',
  answered: 'Mirror already answered',
  not_unlocked: 'Mirror not yet unlocked',
}

const answered = computed(() => Boolean(mirror.value?.answered || mirror.value?.demon_form || archive.value?.archive.answered))
const allAnswered = computed(() => {
  const m = mirror.value
  if (!m || !m.questions.length) return false
  return m.questions.every(q => typeof draft[q.id] === 'string' && draft[q.id].length > 0)
})

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function loadArchive() {
  if (advId.value === null) return
  try {
    archive.value = await fetchHeartDemonArchive(advId.value)
  } catch (error) {
    // Heart-demon archive can be absent if no settlement happened; keep mirror result authoritative.
    if (error instanceof Error && error.message !== '这位修士尚未在照心镜前留下痕迹') errorText.value = error.message
  }
}

async function load(quiet = false) {
  if (disposed || !isLive.value) return
  busy.value = true
  try {
    if (advId.value === null) advId.value = await ensureMainAdventurer()
    if (disposed || advId.value === null) return
    const next = await fetchMirrorState(advId.value)
    if (disposed) return
    mirror.value = next
    for (const key of Object.keys(draft)) delete draft[key]
    if (next.answered || next.demon_form) await loadArchive()
    if (!quiet) errorText.value = ''
  } catch (error) {
    if (!disposed && (!quiet || !mirror.value)) errorText.value = msgOf(error)
  } finally {
    busy.value = false
    if (!disposed) loading.value = false
  }
}

async function submit() {
  const m = mirror.value
  if (!m || !allAnswered.value || busy.value || m.answered || advId.value === null) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const answers = m.questions.map(q => ({ question_id: q.id, option_id: draft[q.id] }))
    const receipt = await submitMirrorAnswers(advId.value, answers)
    mirror.value = receipt.state
    serverNotice.value = receipt.serverMessage
    // Write-then-refetch authoritative archive.
    await loadArchive()
  } catch (error) {
    errorText.value = msgOf(error)
    await load(true).catch(() => {})
  } finally {
    busy.value = false
  }
}

let disposed = false
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close')
}
watch(() => advId.value, () => { if (!disposed) void load() })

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
    <div class="hd-overlay" @click.self="emit('close')">
      <section class="hd-dialog panel" data-mirror-panel :data-enabled="mirror ? String(mirror.enabled) : 'loading'" :data-answered="String(answered)" role="dialog" aria-modal="true" :aria-label="t('Heart Demon Mirror')">
        <header class="hd-head">
          <div>
            <p class="eyebrow">{{ t('Heart demon trial') }}</p>
            <h2>{{ t('Heart Demon Mirror') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-mirror" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>
        <div class="hd-body">
          <div v-if="loading" class="hd-state" data-mirror-state="loading">{{ t('Holding the mirror up…') }}</div>
          <div v-else-if="!isLive" class="hd-state" data-mirror-state="offline">{{ t('Sign in with a live connection to use the mirror.') }}</div>
          <div v-else-if="errorText && !mirror" class="hd-error" data-mirror-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="hd-btn" data-action="mirror-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="mirror">
            <div class="toolbar">
              <button type="button" class="hd-btn" data-action="mirror-refresh" :disabled="busy" @click="load()">{{ t('Refresh') }}</button>
              <span class="micro">{{ t('Key events') }} {{ mirror.key_event_count }} / {{ mirror.threshold }} · {{ mirror.realm_key || '—' }}</span>
            </div>
            <div v-if="errorText" class="hd-error compact" role="alert">{{ errorText }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>

            <div v-if="!mirror.enabled" class="hd-banner" data-mirror-state="disabled">{{ t('Not open yet') }}</div>
            <div v-else-if="answered" class="hd-card" data-mirror-state="answered">
              <h3>{{ t('Mirror archive') }}</h3>
              <template v-if="archive?.archive.demon_form || mirror.demon_form">
                <p class="eyebrow">{{ (archive?.archive.demon_form || mirror.demon_form)?.label }}</p>
                <h4>{{ (archive?.archive.demon_form || mirror.demon_form)?.title }}</h4>
                <p class="server-copy">{{ (archive?.archive.demon_form || mirror.demon_form)?.description }}</p>
                <p class="micro">{{ t('Temptation') }}: {{ (archive?.archive.demon_form || mirror.demon_form)?.temptation }}</p>
                <p class="micro">{{ t('Weakness') }}: {{ (archive?.archive.demon_form || mirror.demon_form)?.weakness }}</p>
                <p class="micro">{{ t('Omen') }}: {{ (archive?.archive.demon_form || mirror.demon_form)?.omen }}</p>
              </template>
              <div v-if="archive?.archive.outcome || mirror.outcome" class="outcome" :data-outcome="(archive?.archive.outcome || mirror.outcome)?.key">
                <strong>{{ (archive?.archive.outcome || mirror.outcome)?.label }} · {{ (archive?.archive.outcome || mirror.outcome)?.title }}</strong>
                <p class="server-copy">{{ (archive?.archive.outcome || mirror.outcome)?.description }}</p>
              </div>
              <ul v-if="(archive?.archive.answers || mirror.answers).length" class="list">
                <li v-for="(a, idx) in (archive?.archive.answers || mirror.answers)" :key="idx" class="row-item">
                  <p class="server-copy">{{ a.question_prompt || a.question_id }}</p>
                  <p class="micro">→ {{ a.option_text || a.option_id }}</p>
                </li>
              </ul>
              <p v-if="(archive?.archive.final_trait || mirror.final_trait)?.name" class="hint">{{ t('Final trait') }}: {{ (archive?.archive.final_trait || mirror.final_trait)?.name }}</p>
            </div>
            <div v-else-if="!mirror.unlocked" class="hd-banner" data-mirror-state="locked">
              {{ t('Mirror not yet unlocked') }} · {{ mirror.key_event_count }} / {{ mirror.threshold }}
            </div>
            <div v-else-if="!mirror.available" class="hd-banner" data-mirror-state="unavailable">
              {{ mirror.unavailable_reason ? t(unavailableLabels[mirror.unavailable_reason] ?? mirror.unavailable_reason) : t('Mirror unavailable') }}
            </div>
            <div v-else class="hd-card" data-mirror-state="questions">
              <h3>{{ t('Look into the mirror') }}</h3>
              <p class="hint">{{ t('The mirror is asked once; answers cannot be changed afterwards.') }}</p>
              <div v-for="q in mirror.questions" :key="q.id" class="question" :data-question-id="q.id">
                <p class="q-prompt">{{ q.prompt }}</p>
                <label v-for="opt in q.options" :key="opt.id" class="option" :data-option-id="opt.id">
                  <input type="radio" :name="q.id" :value="opt.id" v-model="draft[q.id]" :disabled="busy">
                  <span>{{ opt.text }}</span>
                </label>
              </div>
              <button type="button" class="hd-btn primary" data-action="mirror-submit" :disabled="busy || !allAnswered" @click="submit">{{ busy ? t('Submitting…') : t('Submit mirror answers') }}</button>
            </div>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.hd-overlay { position: fixed; inset: 0; z-index: 1660; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.hd-dialog { width: min(600px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.hd-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.hd-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.hd-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.hd-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.hd-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.hd-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 10px; overflow-wrap: anywhere; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; }
.hd-banner { margin: 10px 0; padding: 10px 12px; border-left: 2px solid var(--ink-muted); background: rgba(143, 160, 168, .08); color: var(--ink-muted); font-size: 12px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.hd-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
.hd-btn:disabled { opacity: .45; }
.hd-btn.primary { background: var(--ink-gold); color: #21190e; font-weight: 600; }
.hd-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.hd-card h3 { margin: 0 0 7px; font-size: 14px; font-weight: 500; color: var(--ink-gold); }
.hd-card h4 { margin: 0 0 6px; font-size: 15px; font-weight: 500; color: var(--ink-paper); }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.hint { font-size: 11.5px; }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.outcome { margin-top: 10px; padding: 8px 10px; border-left: 2px solid var(--ink-jade); background: rgba(95, 174, 154, .08); }
.outcome strong { color: var(--ink-jade); font-size: 13px; }
.list { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
.row-item { padding: 7px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); }
.question { margin: 12px 0; padding: 9px 10px; border: 1px solid rgba(143, 160, 168, .18); border-radius: 8px; background: rgba(10, 15, 19, .35); }
.q-prompt { margin: 0 0 7px; font-size: 12.5px; color: var(--ink-paper); }
.option { display: flex; align-items: flex-start; gap: 7px; padding: 5px 4px; font-size: 12px; color: rgba(232, 226, 212, .86); cursor: pointer; }
.option input { margin-top: 2px; accent-color: var(--ink-gold); }
@media (max-width: 720px) {
  .hd-overlay { padding: 8px; align-items: stretch; }
  .hd-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .hd-head { padding: 12px 13px 8px; }
  .hd-body { padding: 2px 12px 14px; }
}
</style>

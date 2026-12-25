<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../data/i18n'
import {
  acceptMentor, claimMentorCourse, fetchMentorState, graduateMentor,
  type MentorCandidate, type MentorCourse, type MentorState,
} from '../api/mentor'
import { ensureMainAdventurer, isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const state = ref<MentorState | null>(null)
const advId = ref<number | null>(null)
const loading = ref(true)
const busy = ref(false)
const errorText = ref('')
const serverNotice = ref('')
const confirmMaster = ref<MentorCandidate | null>(null)
const confirmGraduate = ref(false)
let disposed = false
let pollInFlight = false
let pollTimer: number | undefined

const readyCourses = computed(() => {
  const courses = state.value?.courses
  return courses ? [courses.daily, courses.weekly].filter(c => c.ready && !c.claimed) : []
})

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function load(quiet = false, force = false) {
  if (disposed || !isLive.value) return
  if (pollInFlight && quiet && !force) return
  pollInFlight = true
  busy.value = true
  try {
    if (advId.value === null) advId.value = await ensureMainAdventurer()
    if (disposed) return
    const next = await fetchMentorState(advId.value)
    if (disposed) return
    state.value = next
    if (!quiet) errorText.value = ''
  } catch (error) {
    if (!disposed && (!quiet || !state.value)) errorText.value = msgOf(error)
  } finally {
    pollInFlight = false
    busy.value = false
    if (!disposed) loading.value = false
  }
}

async function runAccept() {
  const target = confirmMaster.value
  if (!target || advId.value === null || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const receipt = await acceptMentor(advId.value, target.adventurer_id)
    serverNotice.value = receipt.serverMessage
    confirmMaster.value = null
  } catch (error) {
    errorText.value = msgOf(error)
    confirmMaster.value = null
  } finally {
    await load(true, true).catch(() => {})
    busy.value = false
  }
}

async function runGraduate() {
  if (advId.value === null || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const receipt = await graduateMentor(advId.value)
    serverNotice.value = receipt.serverMessage
    confirmGraduate.value = false
  } catch (error) {
    errorText.value = msgOf(error)
    confirmGraduate.value = false
  } finally {
    await load(true, true).catch(() => {})
    busy.value = false
  }
}

async function runClaim(course: MentorCourse) {
  if (advId.value === null || busy.value) return
  busy.value = true
  errorText.value = ''
  serverNotice.value = ''
  try {
    const receipt = await claimMentorCourse(advId.value, course.task_key === 'weekly' ? 'weekly' : 'daily')
    serverNotice.value = receipt.serverMessage
  } catch (error) {
    errorText.value = msgOf(error)
  } finally {
    await load(true, true).catch(() => {})
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (confirmMaster.value || confirmGraduate.value) { confirmMaster.value = null; confirmGraduate.value = false }
    else emit('close')
  }
}
function onVisibility() {
  if (document.visibilityState === 'visible' && isLive.value) void load(true)
}

watch([confirmMaster, confirmGraduate], () => {})

onMounted(() => {
  if (document.pointerLockElement) document.exitPointerLock()
  void load()
  pollTimer = window.setInterval(() => {
    if (document.visibilityState !== 'hidden' && isLive.value) void load(true)
  }, 15_000)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  disposed = true
  if (pollTimer !== undefined) window.clearInterval(pollTimer)
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="mt-overlay" @click.self="emit('close')">
      <section class="mt-dialog panel" data-mentor-panel :data-enabled="state ? String(state.enabled) : 'loading'" role="dialog" aria-modal="true" :aria-label="t('Mentorship')">
        <header class="mt-head">
          <div>
            <p class="eyebrow">{{ t('Master & apprentice') }}</p>
            <h2>{{ t('Mentorship') }}</h2>
          </div>
          <button type="button" class="icon-btn" data-action="close-mentor" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>
        <div class="mt-body">
          <div v-if="loading" class="mt-state" data-mentor-state="loading">{{ t('Reading the mentorship state…') }}</div>
          <div v-else-if="!isLive" class="mt-state" data-mentor-state="offline">{{ t('Sign in with a live connection to view mentorship.') }}</div>
          <div v-else-if="errorText && !state" class="mt-error" data-mentor-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="mt-btn" data-action="mentor-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="state">
            <div class="toolbar">
              <button type="button" class="mt-btn" data-action="mentor-refresh" :disabled="busy" @click="load()">{{ t('Refresh state') }}</button>
              <span class="micro">{{ t('Auto-refresh every 15s from server') }}</span>
            </div>
            <div v-if="errorText" class="mt-error compact" role="alert">{{ errorText }}</div>
            <div v-if="serverNotice" class="ok-note" data-server-message="true">{{ serverNotice }}</div>

            <div v-if="!state.enabled" class="mt-banner" data-mentor-state="disabled">
              {{ t('Not open yet') }}<template v-if="state.disabled_reason"> · {{ state.disabled_reason }}</template>
            </div>
            <template v-else>
              <section class="mt-card" data-section="mentor-overview">
                <div class="row-between"><h3>{{ state.adventurer.name }}</h3><span class="pill">{{ state.adventurer.realm_label }} · {{ t('Lv.') }} {{ state.adventurer.level }}</span></div>
                <p class="micro">{{ t('Master min level') }} {{ state.rules.master_min_level }} · {{ t('Max apprentices') }} {{ state.rules.max_apprentices }} · {{ t('Virtue') }} {{ state.virtue.total }}</p>
                <div v-if="state.as_apprentice" class="sub-box" data-section="mentor-as-apprentice">
                  <strong>{{ t('My master') }}: {{ state.as_apprentice.master?.name || '—' }}</strong>
                  <p class="micro">{{ t('Daily ready') }} {{ state.as_apprentice.daily_ready }} · {{ t('Weekly ready') }} {{ state.as_apprentice.weekly_ready }}</p>
                </div>
                <div v-if="state.as_master.apprentices.length" class="sub-box" data-section="mentor-apprentices">
                  <strong>{{ t('My apprentices') }} ({{ state.as_master.mentorship_count }})</strong>
                  <p v-for="a in state.as_master.apprentices" :key="a.mentorship_id" class="micro">{{ a.name }} · {{ a.realm_label }} · {{ t('Lv.') }} {{ a.level }} · {{ a.status }} · {{ t('Virtue') }} {{ a.virtue }}</p>
                </div>
                <button v-if="state.permissions.can_graduate" type="button" class="mt-btn" data-action="mentor-graduate" :disabled="busy" @click="confirmGraduate = true">{{ t('Graduate') }}</button>
                <p v-else-if="state.permissions.graduate_blocked_reason" class="micro">{{ state.permissions.graduate_blocked_reason }}</p>
              </section>

              <section class="mt-card" data-section="mentor-courses">
                <h3>{{ t('Mentorship courses') }}</h3>
                <p v-for="course in [state.courses.daily, state.courses.weekly]" :key="course.task_key" class="course-row" :data-course="course.task_key">
                  <div class="row-between"><strong>{{ course.label }}</strong><span class="pill">{{ course.ready ? t('Ready') : t('Not ready') }} · {{ t('Virtue') }} +{{ course.virtue_award }}</span></div>
                  <p class="micro">{{ course.description }}</p>
                  <button type="button" class="mt-btn" :data-action="'mentor-claim-' + course.task_key" :disabled="!course.ready || course.claimed || busy || !state.enabled" @click="runClaim(course)">{{ course.claimed ? t('Claimed') : t('Claim course') }}</button>
                </p>
              </section>

              <section class="mt-card" data-section="mentor-candidates">
                <h3>{{ t('Find a master') }}</h3>
                <p v-if="!state.candidates.masters.length" class="hint">{{ t('No candidate masters available.') }}</p>
                <ul v-else class="list">
                  <li v-for="m in state.candidates.masters" :key="m.adventurer_id" class="row-item" :data-master-id="m.adventurer_id">
                    <div class="row-between"><strong>{{ m.name }}</strong><span class="pill">{{ m.realm_label }} · {{ t('Lv.') }} {{ m.level }}</span></div>
                    <p class="micro">{{ t('Virtue') }} {{ m.virtue ?? '—' }} · {{ t('Apprentices') }} {{ m.apprentice_count ?? '—' }}<template v-if="m.blocked_reason"> · {{ m.blocked_reason }}</template></p>
                    <button type="button" class="mt-btn" data-action="mentor-select-master" :data-master-id="m.adventurer_id" :disabled="!m.can_accept || busy" @click="confirmMaster = m">{{ t('Choose master') }}</button>
                  </li>
                </ul>
              </section>

              <section class="mt-card" data-section="mentor-virtue">
                <h3>{{ t('Virtue milestones') }}</h3>
                <div class="segment-bar">
                  <span v-for="m in state.virtue.milestones" :key="m.key" class="pill" :class="{ on: m.reached }">{{ m.label }} · {{ m.threshold }}</span>
                </div>
                <h3>{{ t('Virtue leaderboard') }}</h3>
                <p v-if="!state.leaderboard.rows.length" class="hint">{{ t('No virtue records yet.') }}</p>
                <ul v-else class="list">
                  <li v-for="r in state.leaderboard.rows" :key="r.adventurer_id" class="row-item"><strong>#{{ r.position }} {{ r.name }}</strong><span class="pill">{{ r.virtue }} {{ t('Virtue') }}</span></li>
                </ul>
              </section>
            </template>

            <div v-if="confirmMaster || confirmGraduate" class="confirm-overlay" data-action="mentor-confirm-dialog">
              <div class="confirm-box panel">
                <h3>{{ confirmMaster ? t('Confirm mentorship') : t('Confirm graduation') }}</h3>
                <p v-if="confirmMaster">{{ t('Choose this master now? Mentorship is bound for this life.') }}</p>
                <p v-else>{{ t('Graduate from your current mentorship?') }}</p>
                <div class="confirm-actions">
                  <button type="button" class="mt-btn" data-action="mentor-cancel-confirm" @click="confirmMaster = null; confirmGraduate = false">{{ t('Cancel') }}</button>
                  <button v-if="confirmMaster" type="button" class="mt-btn primary" data-action="mentor-confirm-accept" :disabled="busy" @click="runAccept">{{ t('Confirm') }}</button>
                  <button v-else type="button" class="mt-btn primary" data-action="mentor-confirm-graduate" :disabled="busy" @click="runGraduate">{{ t('Confirm') }}</button>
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
.mt-overlay { position: fixed; inset: 0; z-index: 1665; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.mt-dialog { position: relative; width: min(620px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.mt-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.mt-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: var(--ink-muted); text-transform: uppercase; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.mt-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.mt-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.mt-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.mt-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 8px; }
.ok-note { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--ink-jade); color: var(--ink-jade); font-size: 12px; }
.mt-banner { margin: 10px 0; padding: 10px 12px; border-left: 2px solid var(--ink-muted); background: rgba(143, 160, 168, .08); color: var(--ink-muted); font-size: 12px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
.mt-btn { min-height: 34px; padding: 6px 11px; border: 1px solid rgba(216, 171, 90, .42); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
.mt-btn:disabled { opacity: .45; }
.mt-btn.primary { background: var(--ink-gold); color: #21190e; font-weight: 600; }
.mt-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.mt-card h3 { margin: 0 0 7px; font-size: 13.5px; font-weight: 500; color: var(--ink-gold); }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.pill.on { border-color: var(--ink-jade); color: var(--ink-jade); }
.micro, .hint { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.hint { font-size: 11.5px; }
.sub-box { margin-top: 8px; padding: 8px 9px; border-left: 2px solid var(--ink-jade); background: rgba(95, 174, 154, .06); font-size: 12px; }
.course-row { margin: 8px 0; padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; }
.list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 6px; }
.row-item { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); display: grid; gap: 5px; font-size: 12px; }
.segment-bar { display: flex; flex-wrap: wrap; gap: 5px; margin: 6px 0 10px; }
.confirm-overlay { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .75); }
.confirm-box { width: min(400px, 100%); padding: 16px; }
.confirm-box h3 { margin: 0 0 8px; font-size: 15px; color: var(--ink-gold); }
.confirm-box p { margin: 0 0 12px; font-size: 12px; }
.confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
@media (max-width: 720px) {
  .mt-overlay { padding: 8px; align-items: stretch; }
  .mt-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .mt-head { padding: 12px 13px 8px; }
  .mt-body { padding: 2px 12px 14px; }
  .confirm-actions { grid-template-columns: 1fr; }
}
</style>

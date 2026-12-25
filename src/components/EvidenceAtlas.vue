<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { locale, t, tp } from '../data/i18n'
import {
  EVIDENCE_PARTY, EVIDENCE_RECIPES, EVIDENCE_WORLD_CHANGES, changedPlaces, ledger,
  recipeFor, evidenceText, selectRecipe, forge, toggleGear, toggleVow, keepPhoto,
  depart, settle, resetEvidenceLedger, canDepart,
} from '../data/evidence'
import type { EvidenceAct } from '../data/evidence'
import type { PortraitMember } from '../scene/evidence-artifacts'
import ForgeStage from './ForgeStage.vue'
import TravelPortrait from './TravelPortrait.vue'
import MountainScroll from './MountainScroll.vue'

const props = defineProps<{ initialAct?: EvidenceAct }>()
const emit = defineEmits<{ close: [] }>()
const root = ref<HTMLElement>()
const act = ref<EvidenceAct>(props.initialAct ?? 'forge')
const selectedChangeId = ref(changedPlaces.value[0] ?? EVIDENCE_WORLD_CHANGES[0].id)
const message = ref('')
const photoError = ref('')
const portraitRef = ref<{ capture: (title: string, subtitle: string) => string } | null>(null)
const phase = ref<'idle' | 'forming' | 'failed' | 'complete'>(ledger.value.forged.includes(ledger.value.selected) ? 'complete' : 'idle')
const progress = ref(phase.value === 'complete' ? 1 : 0)
const FORGE_DURATION = 8500
let alive = true
let forgeRaf = 0
let forgeStart = 0
let phaseTimer = 0

const recipe = computed(() => recipeFor(ledger.value.selected))
const forged = computed(() => ledger.value.forged.includes(recipe.value.id))
const worn = computed(() => ledger.value.away ? ledger.value.away.gear : ledger.value.worn)
const forgedCount = computed(() => ledger.value.forged.length)
const wornRecipes = computed(() => EVIDENCE_RECIPES.filter(item => worn.value.includes(item.id)))
const party = computed(() => EVIDENCE_PARTY.filter(member => worn.value.includes(member.recipeId)))
const nextUnforged = computed(() => EVIDENCE_RECIPES.find(item => !ledger.value.forged.includes(item.id)))
const changedNow = computed(() => EVIDENCE_WORLD_CHANGES.filter(change => changedPlaces.value.includes(change.id)))
const selectedChange = computed(() => EVIDENCE_WORLD_CHANGES.find(change => change.id === selectedChangeId.value) ?? EVIDENCE_WORLD_CHANGES[0])
const selectedRevealed = computed(() => changedPlaces.value.includes(selectedChangeId.value))
const latestTrip = computed(() => ledger.value.history[0] ?? null)
const latestTripChanges = computed(() => latestTrip.value ? EVIDENCE_WORLD_CHANGES.filter(change => latestTrip.value!.gear.includes(change.recipeId)) : [])
const latestTripParty = computed(() => latestTrip.value ? EVIDENCE_PARTY.filter(member => latestTrip.value!.vows.includes(member.recipeId)) : [])
const forgedNames = computed(() => EVIDENCE_RECIPES.filter(item => ledger.value.forged.includes(item.id)).map(item => evidenceText(item.name)).join(' · '))
const forgeMessage = computed(() => {
  if (phase.value === 'failed') return t('The fire did not take. The materials return to the table, and the next firing may still succeed.')
  if (forged.value) return evidenceText(recipe.value.quote)
  return evidenceText(recipe.value.description)
})
const kindLabel = computed(() => recipe.value.kind === 'sword' ? t('Sword') : recipe.value.kind === 'lantern' ? t('Lantern') : t('Pendant'))
const journeyState = computed(() => ledger.value.away
  ? t('The party has left the tavern. The return record is still sealed.')
  : changedPlaces.value.length === EVIDENCE_WORLD_CHANGES.length
    ? t('All three marks are now part of the mountain and river scroll.')
    : changedNow.value.length
      ? tp('The scroll now remembers {n} changed places.', { n: changedNow.value.length })
      : t('The scroll is still blank. Forge an artifact, keep a portrait, and let the party set out.'))
const portraitMembers = computed<PortraitMember[]>(() => party.value.map(member => {
  const gear = recipeFor(member.recipeId)
  return { name: member.name, look: member.look, gear: { id: gear.id, kind: gear.kind, cue: gear.cue }, armor: true }
}))
const historyEntries = computed(() => ledger.value.history.slice(0, 5).map((trip, index) => ({
  key: trip.at,
  number: ledger.value.history.length - index,
  names: EVIDENCE_PARTY.filter(member => trip.gear.includes(member.recipeId)).map(member => member.name).join(' · '),
  gear: trip.gear.map(id => evidenceText(recipeFor(id).name)).join(' · '),
  changes: EVIDENCE_WORLD_CHANGES.filter(change => trip.gear.includes(change.recipeId)).map(change => evidenceText(change.title)),
  photo: trip.photo,
})))

function stopForgeTimers() {
  cancelAnimationFrame(forgeRaf)
  window.clearTimeout(phaseTimer)
  forgeRaf = 0
}
function forgeStep(now: number) {
  if (!alive || phase.value !== 'forming') return
  const p = Math.min(1, (now - forgeStart) / FORGE_DURATION)
  progress.value = p
  if (p >= 1) finishForge()
  else forgeRaf = requestAnimationFrame(forgeStep)
}
function beginForge() {
  if (phase.value === 'forming' || ledger.value.away) return
  stopForgeTimers()
  message.value = ''
  phase.value = 'forming'
  progress.value = 0
  forgeStart = performance.now()
  forgeRaf = requestAnimationFrame(forgeStep)
}
function finishForge() {
  stopForgeTimers()
  phase.value = 'complete'
  progress.value = 1
  const wasForged = forged.value
  forge(recipe.value.id)
  message.value = wasForged ? t('The forming has been replayed. The artifact is unchanged.') : t('The artifact is forged and has been placed among the party’s equipment.')
}
function skipForge() { if (phase.value === 'forming') finishForge() }
function rehearseFailure() {
  if (phase.value === 'forming' || ledger.value.away) return
  stopForgeTimers()
  phase.value = 'failed'
  progress.value = 1
  message.value = ''
  phaseTimer = window.setTimeout(() => {
    if (!alive || phase.value !== 'failed') return
    phase.value = forged.value ? 'complete' : 'idle'
    progress.value = forged.value ? 1 : 0
  }, 2200)
}
function chooseRecipe(id: string) {
  if (phase.value === 'forming' || ledger.value.away) return
  selectRecipe(id)
  message.value = ''
}
function chooseNextForge() { if (nextUnforged.value) chooseRecipe(nextUnforged.value.id) }
function toggleWear(id: string) {
  if (ledger.value.away) return
  toggleGear(id)
  message.value = worn.value.includes(id) ? t('Carried by its maker’s companion. It will appear in the travel portrait.') : t('Left in the tavern. It will not appear in the next travel portrait.')
}
function togglePact(id: string) {
  if (ledger.value.away) return
  toggleVow(id)
}
function selectChange(id: string) { selectedChangeId.value = id }
function capturePortrait(): string {
  const stage = portraitRef.value
  if (!stage) return ''
  const zh = locale.value === 'zh'
  const data = stage.capture(
    zh ? '青芜渡 · 听潮之约' : 'QINGWU CROSSING · COVENANT OF THE TIDE',
    zh ? '同行者与法器 · 本地演示行照' : 'Travelers and artifacts · a local demonstration portrait',
  )
  if (data && keepPhoto(data)) {
    photoError.value = ''
    message.value = t('The travel portrait is kept on this device and in this local ledger.')
  } else {
    photoError.value = t('The 3D travel portrait could not be kept. The names and promises remain below.')
  }
  return data
}
function departFromPortrait() {
  if (ledger.value.away) { act.value = 'atlas'; return }
  if (!canDepart.value) return
  if (!ledger.value.photo) capturePortrait()
  depart()
  selectedChangeId.value = changedNow.value[0]?.id ?? EVIDENCE_WORLD_CHANGES[0].id
  message.value = t('The party has left the tavern. Their portrait and promises stay here until they return.')
  act.value = 'atlas'
}
function returnFromTrip() {
  if (!ledger.value.away) return
  const tripChanges = EVIDENCE_WORLD_CHANGES.filter(change => ledger.value.away!.gear.includes(change.recipeId))
  settle()
  if (tripChanges.length) selectedChangeId.value = tripChanges[0].id
  message.value = tripChanges.length
    ? tp('They are back. The scroll now remembers what {items} changed.', { items: tripChanges.map(change => evidenceText(change.title)).join('；') })
    : t('They are back. No new place changed on this journey, but the road remembers them.')
}
function resetAll() {
  stopForgeTimers()
  resetEvidenceLedger()
  phase.value = 'idle'
  progress.value = 0
  selectedChangeId.value = EVIDENCE_WORLD_CHANGES[0].id
  message.value = t('The local demonstration ledger has been reset.')
  photoError.value = ''
  act.value = 'forge'
}
function close() { emit('close') }
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); close(); return }
  if (['w', 'a', 's', 'd', 'f', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) event.stopPropagation()
}
watch(() => recipe.value.id, () => {
  if (phase.value === 'forming') stopForgeTimers()
  phase.value = forged.value ? 'complete' : 'idle'
  progress.value = forged.value ? 1 : 0
  photoError.value = ''
})
watch(act, value => {
  if (value !== 'forge' && phase.value === 'forming') finishForge()
  if (value === 'portrait' && portraitMembers.value.length === 0) message.value = t('Forge an artifact first. A portrait needs someone who carries something made here.')
  if (value === 'atlas' && !changedPlaces.value.includes(selectedChangeId.value)) {
    selectedChangeId.value = changedPlaces.value[0] ?? EVIDENCE_WORLD_CHANGES[0].id
  }
})
onMounted(() => {
  window.addEventListener('keydown', keydown, true)
  void nextTick(() => root.value?.focus())
})
onBeforeUnmount(() => {
  alive = false
  stopForgeTimers()
  window.removeEventListener('keydown', keydown, true)
})
</script>

<template>
  <section ref="root" class="evidence-atlas" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="evidence-title" data-evidence-atlas @click.self="close">
    <div class="evidence-shell">
      <header class="evidence-header">
        <div>
          <p class="evidence-eyebrow">{{ t('A tavern with proof') }} · <span>{{ t('Local demonstration ledger') }}</span></p>
          <h1 id="evidence-title">{{ t('The Ledger of Proof') }}</h1>
        </div>
        <button type="button" class="evidence-close" data-action="close-evidence-ledger" :aria-label="t('Close')" @click="close">×</button>
      </header>

      <nav class="evidence-tabs" :aria-label="t('Ledger sections')">
        <button type="button" data-action="evidence-tab-forge" :class="{ active: act === 'forge' }" :aria-pressed="act === 'forge'" @click="act = 'forge'"><b>一器</b><span>{{ t('The making') }}</span></button>
        <button type="button" data-action="evidence-tab-portrait" :class="{ active: act === 'portrait' }" :aria-pressed="act === 'portrait'" @click="act = 'portrait'"><b>一照</b><span>{{ t('The departure portrait') }}</span></button>
        <button type="button" data-action="evidence-tab-atlas" :class="{ active: act === 'atlas' }" :aria-pressed="act === 'atlas'" @click="act = 'atlas'"><b>一卷</b><span>{{ t('The living atlas') }}</span></button>
      </nav>

      <div class="evidence-body">
        <main class="evidence-stage-column">
          <div class="stage-viewport">
            <ForgeStage v-if="act === 'forge'" class="stage-fill" :recipe="recipe" :phase="phase" :progress="progress" />
            <TravelPortrait v-else-if="act === 'portrait'" ref="portraitRef" class="stage-fill" :members="portraitMembers" :departing="!!ledger.away" />
            <MountainScroll v-else class="stage-fill" :revealed="changedPlaces" :selected="selectedChangeId" @select="selectChange" />
          </div>

          <div v-if="act === 'forge'" class="stage-toolbar">
            <button v-if="phase === 'forming'" type="button" class="btn primary" data-action="skip-evidence-forge" @click="skipForge">{{ t('Bank the fire · finish now') }}</button>
            <button v-else type="button" class="btn" data-action="begin-evidence-forge" :disabled="!!ledger.away" @click="beginForge">{{ forged ? t('Replay the making') : t('Ask the mentor to open the forge') }}</button>
            <button v-if="phase === 'idle' || phase === 'complete'" type="button" class="btn ghost" data-action="evidence-failed-forge" :disabled="!!ledger.away" @click="rehearseFailure">{{ t('Preview a failed firing') }}</button>
            <button v-if="phase === 'complete' && nextUnforged" type="button" class="btn primary" data-action="evidence-next-forge" @click="chooseNextForge">{{ tp('Next forge: {name} →', { name: evidenceText(nextUnforged.name) }) }}</button>
            <button v-if="phase === 'complete' && !nextUnforged" type="button" class="btn primary" data-action="evidence-go-portrait" @click="act = 'portrait'">{{ t('Carry the artifacts into the travel portrait →') }}</button>
            <button v-if="phase === 'complete' && !ledger.worn.includes(recipe.id)" type="button" class="btn" data-action="evidence-wear-artifact" @click="toggleWear(recipe.id)">{{ t('Carry this artifact') }}</button>
          </div>

          <div v-else-if="act === 'portrait'" class="stage-toolbar">
            <button type="button" class="btn" data-action="capture-evidence-portrait" :disabled="!!ledger.away || !portraitMembers.length" @click="capturePortrait">{{ t('Keep this travel portrait') }}</button>
            <a v-if="ledger.photo" class="btn" :href="ledger.photo" download="qingwu-tide-travel-portrait.jpg">{{ t('Download the portrait') }}</a>
            <button type="button" class="btn primary" data-action="depart-evidence-journey" :disabled="!canDepart" @click="departFromPortrait">{{ ledger.away ? t('Open the mountain scroll →') : t('Set out with this portrait →') }}</button>
            <button v-if="!ledger.away && !ledger.forged.length" type="button" class="btn ghost" data-action="evidence-back-to-forge" @click="act = 'forge'">{{ t('Go to the forge →') }}</button>
          </div>

          <div v-else class="stage-toolbar">
            <button v-if="ledger.away" type="button" class="btn primary" data-action="return-evidence-journey" @click="returnFromTrip">{{ t('Return with the journal') }}</button>
            <button v-else-if="!canDepart" type="button" class="btn primary" data-action="evidence-go-forge-from-atlas" @click="act = 'forge'">{{ t('Forge an artifact first →') }}</button>
            <button v-else type="button" class="btn primary" data-action="evidence-back-portrait" @click="act = 'portrait'">{{ t('Prepare the next departure →') }}</button>
          </div>

          <p v-if="message" class="evidence-message" role="status" aria-live="polite">{{ message }}</p>
        </main>

        <aside class="evidence-dossier">
          <template v-if="act === 'forge'">
            <p class="dossier-kicker">{{ t('One artifact') }} · {{ t('A mentor changes one thing in front of you') }}</p>
            <div class="title-row"><h2>{{ evidenceText(recipe.name) }}</h2><span class="pill">{{ t(recipe.rarity) }} · {{ kindLabel }}</span></div>
            <p class="dossier-copy">{{ forgeMessage }}</p>
            <div class="recipe-list" role="group" :aria-label="t('Choose a material recipe')">
              <button v-for="(item, index) in EVIDENCE_RECIPES" :key="item.id" type="button" :disabled="phase === 'forming' || !!ledger.away" :class="{ selected: item.id === recipe.id, forged: ledger.forged.includes(item.id), worn: ledger.worn.includes(item.id) }" :aria-pressed="item.id === recipe.id" @click="chooseRecipe(item.id)">
                <span class="recipe-index">0{{ index + 1 }}</span>
                <span class="recipe-main"><strong>{{ evidenceText(item.name) }}</strong><small>{{ evidenceText(item.mentor) }} · {{ item.carriedBy }}</small></span>
                <em>{{ ledger.forged.includes(item.id) ? (ledger.worn.includes(item.id) ? t('Carried') : t('Forged')) : t('Unforged') }}</em>
              </button>
            </div>
            <p class="forge-tally">{{ tp('{done} of {total} artifacts forged · {worn} carried', { done: forgedCount, total: EVIDENCE_RECIPES.length, worn: ledger.worn.length }) }}</p>
            <dl class="dossier-facts">
              <div><dt>{{ t('Materials') }}</dt><dd>{{ recipe.materials.map(evidenceText).join(' · ') }}</dd></div>
              <div><dt>{{ t('Signature') }}</dt><dd>{{ evidenceText(recipe.signature) }}</dd></div>
              <div><dt>{{ t('Carried by') }}</dt><dd>{{ recipe.carriedBy }}</dd></div>
            </dl>
            <div v-if="forged" class="forge-actions">
              <button type="button" class="text-action" data-action="evidence-toggle-wear" :disabled="!!ledger.away" @click="toggleWear(recipe.id)">{{ ledger.worn.includes(recipe.id) ? t('Leave this artifact behind') : t('Carry this artifact') }}</button>
            </div>
            <p class="dossier-note">{{ t('The AI chooses the facts; this scene gives them a body. This local demonstration does not write to the formal backend.') }}</p>
          </template>

          <template v-else-if="act === 'portrait'">
            <p class="dossier-kicker">{{ t('One portrait') }} · {{ t('Three people, three promises') }}</p>
            <h2>{{ t('Together is a fact') }}</h2>
            <p class="dossier-copy">{{ t('A party is not only a matching result. Each traveller leaves one sentence behind, and the return record can answer it. The portrait is a local visual record, not a server avatar.') }}</p>
            <div v-if="party.length" class="pact-list">
              <article v-for="member in party" :key="member.id">
                <strong>{{ member.name }}</strong><span>{{ evidenceText(member.role) }}</span><button type="button" class="vow" :class="{ chosen: ledger.vows.includes(member.recipeId) }" :disabled="!!ledger.away" :aria-pressed="ledger.vows.includes(member.recipeId)" @click="togglePact(member.recipeId)">{{ evidenceText(member.pact) }}</button>
              </article>
            </div>
            <p v-else class="photo-error">{{ t('No one carries an artifact yet. Forge one and carry it before keeping a portrait.') }}</p>
            <p class="dossier-note">{{ t('Tap a line to take that promise on this journey. Promises are local demonstration choices; they do not write account state.') }}</p>
            <p v-if="photoError" class="photo-error" role="alert">{{ photoError }}</p>
            <div v-if="ledger.photo" class="saved-portrait"><img :src="ledger.photo" :alt="t('The saved travel portrait')" /><div><strong>{{ t('The portrait is kept in your local ledger.') }}</strong><a :href="ledger.photo" download="qingwu-tide-travel-portrait.jpg">{{ t('Download the portrait') }} ↓</a></div></div>
            <p v-if="ledger.away" class="journey-state">{{ t('The party has set out. Their portrait and promises are sealed into this journey until they return.') }}</p>
          </template>

          <template v-else>
            <p class="dossier-kicker">{{ t('One scroll') }} · {{ t('The result is no longer only a paragraph') }}</p>
            <h2>{{ t('A world that remembers') }}</h2>
            <p class="dossier-copy">{{ t('The scroll paints only settled changes. It never infers a world state from a free paragraph.') }}</p>
            <p class="journey-state">{{ journeyState }}</p>
            <div class="change-picker" role="group" :aria-label="t('Changes written into the scroll')">
              <button v-for="item in EVIDENCE_WORLD_CHANGES" :key="item.id" type="button" :class="{ selected: item.id === selectedChangeId, revealed: changedPlaces.includes(item.id) }" :aria-pressed="item.id === selectedChangeId" :data-change-id="item.id" :data-revealed="changedPlaces.includes(item.id)" @click="selectChange(item.id)">
                <span class="change-seal" :class="'seal-' + item.id" /><span><strong>{{ evidenceText(item.title) }}</strong><small>{{ changedPlaces.includes(item.id) ? t('Changed') : t('Awaiting return') }}</small></span>
              </button>
            </div>
            <section class="change-detail" :data-revealed="selectedRevealed">
              <p class="change-source">{{ evidenceText(selectedChange.source) }}</p>
              <p class="change-state"><span>{{ t('Before') }}</span>{{ evidenceText(selectedChange.before) }}</p>
              <p class="change-state after" :class="{ sealed: !selectedRevealed }"><span>{{ t('After') }}</span>{{ selectedRevealed ? evidenceText(selectedChange.after) : t('The return record is still sealed.') }}</p>
              <blockquote v-if="selectedRevealed">{{ evidenceText(selectedChange.excerpt) }}</blockquote>
              <p v-else class="sealed-copy">{{ t('No result is shown until the party returns.') }}</p>
            </section>
            <template v-if="latestTrip">
              <section class="return-note">
                <h3>{{ t('The last return') }}</h3>
                <p>{{ latestTrip.gear.map(id => evidenceText(recipeFor(id).signature)).join('；') }}</p>
                <img v-if="latestTrip.photo" class="return-photo" :src="latestTrip.photo" :alt="t('The travel portrait kept with the last journey')" />
              </section>
              <section v-if="latestTripParty.length" class="pact-outcomes">
                <h3>{{ t('What became of their promises') }}</h3>
                <article v-for="member in latestTripParty" :key="member.id"><strong>{{ member.name }}</strong><p>{{ evidenceText(member.pactOutcome) }}</p></article>
              </section>
            </template>
            <section v-if="historyEntries.length > 1" class="history-list">
              <h3>{{ t('Earlier journeys') }}</h3>
              <ol><li v-for="entry in historyEntries.slice(1)" :key="entry.key"><span>#{{ entry.number }}</span><p><strong>{{ entry.names }}</strong> · {{ entry.gear }}</p></li></ol>
            </section>
          </template>
        </aside>
      </div>

      <footer class="evidence-footer">
        <span>{{ tp('Forged {done}/{total} · {items}', { done: forgedCount, total: EVIDENCE_RECIPES.length, items: forgedNames || t('No item has been made yet.') }) }}</span>
        <span>{{ t('Local demonstration only · no formal backend writes') }}</span>
        <button type="button" class="footer-reset" data-action="reset-evidence-ledger" @click="resetAll">{{ t('Reset local demonstration') }}</button>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.evidence-atlas { position: absolute; inset: 0; z-index: 12; display: grid; place-items: center; padding: 26px; background: rgba(5,8,10,.77); backdrop-filter: blur(9px); }
.evidence-atlas:focus { outline: none; }
.evidence-shell { width: min(1180px, calc(100vw - 52px)); height: min(850px, calc(100vh - 52px)); display: flex; flex-direction: column; padding: 18px 20px 12px; border: 1px solid rgba(216,171,90,.42); background: linear-gradient(145deg, rgba(17,26,30,.97), rgba(10,15,19,.97)); box-shadow: 0 30px 90px rgba(0,0,0,.55); }
.evidence-header { display: flex; justify-content: space-between; gap: 18px; align-items: flex-start; flex: none; }
.evidence-eyebrow, .dossier-kicker { margin: 0; color: var(--ink-gold); font-size: 10px; letter-spacing: .18em; text-transform: uppercase; }
.evidence-eyebrow span { color: var(--ink-muted); }
h1 { margin: 5px 0 0; font-size: 24px; font-weight: 500; letter-spacing: .04em; }
.evidence-close { min-width: 40px; min-height: 40px; border: 1px solid var(--ink-line); background: transparent; color: var(--ink-muted); font: inherit; font-size: 24px; }
.evidence-tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 13px 0 11px; border-bottom: 1px solid var(--ink-line); flex: none; }
.evidence-tabs button { display: flex; align-items: baseline; gap: 8px; min-height: 44px; padding: 6px 12px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--ink-muted); font: inherit; text-align: left; }
.evidence-tabs button.active { border-bottom-color: var(--ink-gold); color: var(--ink-gold); background: rgba(216,171,90,.06); }
.evidence-tabs b { font-size: 17px; font-weight: 500; } .evidence-tabs span { font-size: 11px; }
.evidence-body { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(300px, .8fr); gap: 16px; min-height: 0; flex: 1; }
.evidence-stage-column { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.stage-viewport { position: relative; flex: 1; min-height: 260px; overflow: hidden; border: 1px solid rgba(216,171,90,.28); background: #081114; }
.stage-fill { position: absolute; inset: 0; width: 100%; height: 100%; }
.stage-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 54px; padding-top: 10px; flex: none; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 42px; padding: 7px 13px; border: 1px solid rgba(216,171,90,.45); border-radius: 2px; background: rgba(216,171,90,.09); color: var(--ink-gold); font: inherit; font-size: 12px; text-decoration: none; cursor: pointer; }
.btn:hover:not(:disabled) { border-color: var(--ink-gold); background: rgba(216,171,90,.17); }
.btn:disabled { opacity: .45; cursor: default; }
.btn.primary { border-color: rgba(216,171,90,.75); background: rgba(216,171,90,.17); }
.btn.ghost { border-color: rgba(143,160,168,.26); background: transparent; color: var(--ink-muted); }
.evidence-message { margin: 0; min-height: 18px; color: var(--ink-jade); font-size: 11px; line-height: 1.55; }
.evidence-dossier { min-width: 0; overflow: auto; padding: 12px 3px 8px 18px; border-left: 1px solid rgba(216,171,90,.22); }
.evidence-dossier h2 { margin: 5px 0 8px; font-size: 23px; font-weight: 500; }
.title-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.title-row h2 { margin-bottom: 8px; }
.pill { flex: none; padding: 3px 7px; border: 1px solid var(--ink-line); color: var(--ink-gold); font-size: 9px; letter-spacing: .06em; text-transform: uppercase; }
.dossier-copy { margin: 0 0 13px; color: rgba(232,226,212,.86); font-size: 12.5px; line-height: 1.75; }
.recipe-list { display: grid; gap: 5px; }
.recipe-list button { display: grid; grid-template-columns: 24px minmax(0, 1fr) auto; align-items: center; gap: 9px; width: 100%; padding: 7px 8px; border: 1px solid transparent; border-bottom-color: var(--ink-line); background: transparent; color: var(--ink-paper); font: inherit; text-align: left; }
.recipe-list button:hover:not(:disabled) { background: rgba(216,171,90,.06); }
.recipe-list button.selected { border-color: var(--ink-line); background: rgba(216,171,90,.08); }
.recipe-list button.forged .recipe-index { color: var(--ink-jade); }
.recipe-list button:disabled { opacity: .55; }
.recipe-index { color: var(--ink-gold); font-size: 10px; letter-spacing: .08em; }
.recipe-main { display: grid; gap: 2px; min-width: 0; }
.recipe-main strong { font-size: 14px; font-weight: 500; }
.recipe-main small { overflow: hidden; color: var(--ink-muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.recipe-list em { color: var(--ink-muted); font-size: 9px; font-style: normal; }
.recipe-list button.forged em { color: var(--ink-jade); } .recipe-list button.worn em { color: var(--ink-gold); }
.forge-tally { margin: 9px 0 0; color: var(--ink-muted); font-size: 10px; letter-spacing: .05em; }
.dossier-facts { display: grid; gap: 7px; margin: 13px 0; border-top: 1px solid var(--ink-line); padding-top: 10px; }
.dossier-facts div { display: grid; grid-template-columns: 64px 1fr; gap: 8px; } .dossier-facts dt { color: var(--ink-gold); font-size: 10px; text-transform: uppercase; } .dossier-facts dd { margin: 0; color: var(--ink-muted); font-size: 11px; line-height: 1.5; }
.forge-actions { margin: 0 0 11px; } .text-action { min-height: 34px; padding: 4px 0; border: 0; border-bottom: 1px solid rgba(216,171,90,.45); background: transparent; color: var(--ink-gold); font: inherit; font-size: 11px; }
.dossier-note { padding-left: 10px; border-left: 1px solid var(--ink-jade); color: var(--ink-muted); font-size: 10.5px; line-height: 1.65; }
.pact-list { display: grid; gap: 9px; }
.pact-list article { padding-bottom: 8px; border-bottom: 1px solid rgba(143,160,168,.18); }
.pact-list strong { display: block; font-size: 14px; } .pact-list span { display: block; color: var(--ink-muted); font-size: 10px; } .pact-list .vow { display: block; width: 100%; margin-top: 4px; padding: 2px 0; border: 0; border-left: 1px solid rgba(143,160,168,.25); background: transparent; color: #c9b68e; font: inherit; font-size: 12px; line-height: 1.55; text-align: left; } .pact-list .vow.chosen { border-left-color: var(--ink-gold); color: var(--ink-gold); } .pact-list .vow:disabled { cursor: default; }
.saved-portrait { display: grid; grid-template-columns: 118px minmax(0,1fr); align-items: center; gap: 10px; margin: 12px 0; border-top: 1px solid var(--ink-line); border-bottom: 1px solid var(--ink-line); padding: 9px 0; }
.saved-portrait img, .return-photo { display: block; width: 118px; height: 75px; object-fit: cover; border: 1px solid var(--ink-line); }
.saved-portrait div { display: grid; gap: 5px; } .saved-portrait strong { font-size: 11px; font-weight: 400; color: var(--ink-jade); line-height: 1.5; } .saved-portrait a { color: var(--ink-gold); font-size: 11px; }
.photo-error { margin: 10px 0; padding-left: 10px; border-left: 1px solid var(--ink-blood); color: #ffb39d; font-size: 11px; line-height: 1.5; }
.journey-state { margin: 0 0 11px; padding: 8px 10px; border-left: 1px solid var(--ink-jade); background: rgba(95,174,154,.07); color: #b8dcd3; font-size: 11px; line-height: 1.55; }
.change-picker { display: grid; gap: 5px; }
.change-picker button { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 8px; border: 1px solid transparent; border-bottom-color: var(--ink-line); background: transparent; color: var(--ink-paper); font: inherit; text-align: left; }
.change-picker button.selected { border-color: var(--ink-line); background: rgba(216,171,90,.08); color: var(--ink-gold); }
.change-picker button span:last-child { display: grid; gap: 2px; min-width: 0; } .change-picker strong { font-size: 12px; font-weight: 500; } .change-picker small { color: var(--ink-muted); font-size: 9px; }
.change-seal { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.seal-bridge { background: #589bd7; } .seal-shrine { background: #e09a46; } .seal-mist { background: #72bfa9; }
.change-detail { margin-top: 11px; border-top: 1px solid var(--ink-line); padding-top: 9px; }
.change-source { margin: 0 0 7px; color: var(--ink-gold); font-size: 9px; letter-spacing: .08em; }
.change-state { display: grid; grid-template-columns: 38px 1fr; gap: 7px; margin: 5px 0; color: var(--ink-muted); font-size: 11px; line-height: 1.55; } .change-state span { color: var(--ink-paper); } .change-state.after { color: var(--ink-jade); } .change-state.sealed { color: var(--ink-muted); font-style: italic; }
.change-detail blockquote { margin: 9px 0 0; padding-left: 10px; border-left: 1px solid var(--ink-gold); color: rgba(232,226,212,.86); font-size: 11.5px; line-height: 1.7; }
.sealed-copy { margin: 8px 0 0; color: var(--ink-muted); font-size: 10px; font-style: italic; }
.return-note, .pact-outcomes, .history-list { margin-top: 13px; border-top: 1px solid var(--ink-line); padding-top: 10px; }
.return-note h3, .pact-outcomes h3, .history-list h3 { margin: 0 0 5px; color: var(--ink-gold); font-size: 12px; font-weight: 500; letter-spacing: .08em; } .return-note p { margin: 0 0 8px; color: rgba(232,226,212,.86); font-size: 11.5px; line-height: 1.8; }
.return-photo { width: 160px; height: 100px; }
.pact-outcomes article { display: grid; grid-template-columns: 54px 1fr; gap: 8px; padding: 5px 0; border-bottom: 1px solid rgba(143,160,168,.15); } .pact-outcomes strong { color: var(--ink-paper); font-size: 11px; font-weight: 500; } .pact-outcomes p { margin: 0; color: var(--ink-muted); font-size: 10.5px; line-height: 1.55; }
.history-list ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; } .history-list li { display: grid; grid-template-columns: 28px 1fr; gap: 6px; color: var(--ink-muted); font-size: 10px; } .history-list li p { margin: 0; } .history-list li strong { color: var(--ink-paper); font-weight: 500; }
.evidence-footer { display: flex; align-items: center; gap: 14px; padding-top: 9px; color: var(--ink-muted); font-size: 10px; border-top: 1px solid rgba(216,171,90,.18); flex: none; }
.evidence-footer > span:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.footer-reset { flex: none; min-height: 32px; padding: 3px 8px; border: 1px solid var(--ink-line); background: transparent; color: var(--ink-muted); font: inherit; font-size: 10px; }
@media (max-width: 900px) {
  .evidence-atlas { padding: 8px; } .evidence-shell { width: calc(100vw - 16px); height: calc(100vh - 16px); padding: 14px; }
  .evidence-body { grid-template-columns: 1fr; grid-template-rows: minmax(235px, 1fr) auto; gap: 7px; }
  .stage-viewport { min-height: 185px; } .stage-toolbar { min-height: 48px; padding-top: 7px; gap: 6px; } .btn { min-height: 38px; padding: 6px 9px; font-size: 11px; }
  .evidence-dossier { border-left: 0; border-top: 1px solid rgba(216,171,90,.22); padding: 9px 2px 0; max-height: 35vh; }
  .evidence-dossier h2 { font-size: 19px; } .dossier-copy { font-size: 11.5px; line-height: 1.6; margin-bottom: 8px; }
  .recipe-list, .change-picker { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
  .recipe-list button { grid-template-columns: 1fr; gap: 2px; padding: 6px; } .recipe-index, .recipe-main small, .recipe-list em { display: none; } .recipe-main strong { font-size: 11px; }
  .forge-tally { margin-top: 5px; } .dossier-facts { display: none; } .dossier-note { margin-bottom: 2px; font-size: 10px; }
  .pact-list { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; } .pact-list article { padding: 4px; border-bottom: 0; } .pact-list strong { font-size: 12px; } .pact-list .vow { font-size: 10px; }
  .change-picker button { padding: 5px; align-items: flex-start; } .change-picker strong { font-size: 10px; } .change-seal { display: none; }
  .change-detail { margin-top: 7px; padding-top: 6px; } .return-note, .pact-outcomes, .history-list { margin-top: 8px; } .evidence-footer { display: flex; justify-content: flex-end; padding-top: 7px; }
  .evidence-footer > span { display: none; }
  .footer-reset { min-height: 34px; }
}
@media (max-width: 520px) {
  h1 { font-size: 20px; } .evidence-tabs { margin: 8px 0 6px; } .evidence-tabs button { min-height: 38px; padding: 4px 5px; display: grid; gap: 0; } .evidence-tabs b { font-size: 15px; } .evidence-tabs span { font-size: 9px; }
  .evidence-body { grid-template-rows: minmax(235px, 1fr) auto; } .evidence-dossier { max-height: 39vh; } .pact-list { grid-template-columns: 1fr; }
}
</style>

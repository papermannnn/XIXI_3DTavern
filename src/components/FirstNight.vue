<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  FIRST_NIGHT_SCRIPT,
  FIRST_NIGHT_OUTCOMES,
  chooseFirstNight,
  finishFirstNight,
  firstNight,
  firstNightOutcome,
  goToChoice,
  goToHearing,
  skipFirstNight,
  waitForFirstNightReturn,
} from '../data/first-night'
import { useStoryVoice } from '../data/audio'
import { t } from '../data/i18n'
import SoundSettings from './SoundSettings.vue'

const emit = defineEmits<{ continueStory: []; status: [] }>()
function continueToTea() {
  finishFirstNight()
  emit('continueStory')
}

function openStatus() {
  finishFirstNight()
  emit('status')
}

const lineIndex = ref(0)
const outcome = computed(() => firstNightOutcome())
const options = Object.values(FIRST_NIGHT_OUTCOMES)
const line = computed(() => FIRST_NIGHT_SCRIPT[Math.min(lineIndex.value, FIRST_NIGHT_SCRIPT.length - 1)])
const lastLine = computed(() => lineIndex.value >= FIRST_NIGHT_SCRIPT.length - 1)

watch(() => firstNight.stage, stage => {
  if (stage === 'hearing') lineIndex.value = 0
})

useStoryVoice(() => {
  if (firstNight.stage === 'hearing') return [line.value.voice]
  if (firstNight.stage === 'report' && outcome.value) return [outcome.value.voice]
  return []
})

function advance() {
  if (lastLine.value) goToChoice()
  else lineIndex.value++
}

function lendLamp(name: string) {
  return t('Lend {name} your lamp').replace('{name}', t(name))
}
</script>

<template>
  <Transition name="night-fade">
    <section
      v-if="firstNight.stage !== 'closed'"
      class="night"
      :class="`night--${firstNight.stage}`"
      :data-first-night-stage="firstNight.stage"
      :aria-label="t('The First Night — opening story')"
    >
      <div class="night-shade" />

      <header class="chapter">
        <span class="chapter-label">{{ t('First night') }}</span>
        <span class="chapter-rule" />
        <span class="chapter-name">{{ t('The bell beneath Pine Hollow') }}</span>
        <SoundSettings class="chapter-sound" />
        <button class="skip" data-action="skip-first-night" @click="skipFirstNight">{{ t('Skip prologue') }}</button>
      </header>

      <div v-if="firstNight.stage === 'arrival'" class="arrival">
        <p class="eyebrow">{{ t('Pine Hollow · Mountain tavern') }}</p>
        <h1>{{ t('The First') }}<br /><em>{{ t('Night') }}</em></h1>
        <p class="arrival-copy">{{ t('You’re a cultivator, new to this world of mountain sects and hidden realms. Rain drives you into the tavern at Pine Hollow. A woman waits at the corner table, watching your lamp. Her tea has gone cold.') }}</p>
        <button class="cta" data-action="sit-with-mara" @click="goToHearing">{{ t('Sit with her') }} <span aria-hidden="true">→</span></button>
      </div>

      <div v-else-if="firstNight.stage === 'hearing'" class="dialogue" aria-live="polite">
        <p class="speaker">{{ t('Mara Voss') }}</p>
        <p class="line">“{{ t(line.text) }}”</p>
        <div class="dialogue-foot">
          <span class="line-count">{{ lineIndex + 1 }} / {{ FIRST_NIGHT_SCRIPT.length }}</span>
          <button class="text-cta" data-action="hear-mara" @click="advance">
            {{ lastLine ? t('Who could go?') : t('Let her go on') }} <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      <div v-else-if="firstNight.stage === 'choice'" class="choice">
        <p class="ask">{{ t('Who will you lend your lamp to?') }}</p>
        <p class="choice-note">{{ t('Tonight you’ll stay with Mara while one of them searches for her brother.') }}</p>
        <div class="options">
          <button
            v-for="item in options"
            :key="item.id"
            class="option"
            :data-action="`choose-${item.id}`"
            @click="chooseFirstNight(item.id)"
          >
            <span class="option-name">{{ t(item.name) }}</span>
            <span class="option-role">{{ t(item.role) }}</span>
            <span class="option-promise">{{ t(item.promise) }}</span>
            <span class="option-go">{{ lendLamp(item.name) }} <span aria-hidden="true">→</span></span>
          </button>
        </div>
      </div>

      <div v-else-if="firstNight.stage === 'departing'" class="interlude" aria-live="polite">
        <p>{{ t(outcome?.sendOff ?? '') }}</p>
      </div>

      <div v-else-if="firstNight.stage === 'away'" class="interlude interlude--away" aria-live="polite">
        <p>{{ t('You watch the light disappear into the pines.') }}</p>
        <p class="interlude-soft">{{ t('Next time, the road is yours. Choose where it leads.') }}</p>
        <button class="cta" data-action="wait-for-return" @click="waitForFirstNightReturn">{{ t('Wait with Mara') }} <span aria-hidden="true">→</span></button>
      </div>

      <div v-else-if="firstNight.stage === 'returning'" class="interlude" aria-live="polite">
        <p>{{ t('The latch lifts.') }}</p>
      </div>

      <article v-else-if="firstNight.stage === 'report' && outcome" class="report" aria-live="polite">
        <p class="report-kicker">{{ t('What came back') }}</p>
        <h2>{{ t(outcome.reportTitle) }}</h2>
        <p class="report-lead">{{ t(outcome.reportLead) }}</p>
        <p class="report-body">{{ t(outcome.reportBody) }}</p>
        <p class="report-closing">{{ t(outcome.closing) }}</p>
        <div class="keepsake">
          <span>{{ t('Story keepsake · This device only') }}</span>
          <strong>{{ t(outcome.keepsake) }}</strong>
          <p class="disclaimer">{{ t('This story awards no items or coins.') }}</p>
          <button class="status-cta" data-action="first-night-status" @click="openStatus">{{ t('View keepsake in My status →') }}</button>
        </div>
        <p class="onward">{{ t('Open Expedition to choose a route. The keeper will find companions for you. No commission required. Once your party sets out, watch for a letter by your lamp. Open Expedition results in your Journal to review your gains and losses. Check Items to see what you carry.') }}</p>
        <div class="report-foot">
          <button class="text-cta" data-action="continue-to-tea" @click="continueToTea">{{ t('Second night · Join Mara for tea →') }}</button>
          <button class="text-cta return-hall" data-action="finish-first-night" @click="finishFirstNight">{{ t('Return to the hall') }}</button>
        </div>
      </article>
    </section>
  </Transition>
</template>

<style scoped>
.night-fade-leave-active, .night-fade-leave-active * { pointer-events: none !important; }

.night {
  position: fixed;
  inset: 0;
  z-index: 20;
  pointer-events: none;
  font-family: 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, 'Songti SC', serif;
  color: var(--ink-paper);
}

.night-shade {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(90deg, rgba(5, 8, 10, 0.88) 0%, rgba(5, 8, 10, 0.58) 27%, rgba(5, 8, 10, 0) 56%),
    linear-gradient(0deg, rgba(5, 8, 10, 0.82) 0%, rgba(5, 8, 10, 0.18) 32%, transparent 52%);
}

.chapter {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  /* Right reserve keeps the fixed language switch clear of Sound and Skip prologue. */
  padding: 28px max(148px, 5vw) 0 5vw;
  pointer-events: none;
}

.chapter-label {
  font-size: 10px;
  letter-spacing: 0.32em;
  text-transform: uppercase;
  color: var(--ink-gold);
}

.chapter-rule { width: 30px; height: 1px; background: rgba(216, 171, 90, 0.45); }
.chapter-name { font-size: 11px; letter-spacing: 0.12em; color: rgba(232, 226, 212, 0.55); }

.chapter-sound { margin-left: auto; }
.skip {
  padding: 6px 0;
  border: 0;
  background: transparent;
  color: rgba(232, 226, 212, 0.5);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0.08em;
  pointer-events: auto;
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 4px;
}
.skip:hover { color: var(--ink-paper); text-decoration-color: rgba(216, 171, 90, 0.6); }

.arrival {
  position: absolute;
  left: 8vw;
  top: 50%;
  width: min(530px, 46vw);
  transform: translateY(-47%);
  pointer-events: auto;
  animation: night-rise 0.9s ease both;
}
.eyebrow { margin: 0 0 12px; font-size: 10px; letter-spacing: 0.3em; text-transform: uppercase; color: var(--ink-gold); }
.arrival h1 { margin: 0; font-size: clamp(3.8rem, 8.2vw, 8.6rem); font-weight: 400; line-height: 0.86; letter-spacing: 0.02em; text-shadow: 0 20px 60px rgba(0, 0, 0, 0.55); }
.arrival h1 em { color: var(--ink-gold); font-weight: 400; }
.arrival-copy { max-width: 37ch; margin: 26px 0 30px; font-size: clamp(15px, 1.25vw, 19px); line-height: 1.75; color: rgba(232, 226, 212, 0.84); text-shadow: 0 4px 20px rgba(0, 0, 0, 0.6); }

.cta {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 11px 0;
  border: 0;
  border-bottom: 1px solid rgba(216, 171, 90, 0.6);
  background: transparent;
  color: #f0d9a7;
  font-family: inherit;
  font-size: 14px;
  letter-spacing: 0.08em;
  text-align: left;
  pointer-events: auto;
}
.cta span { transition: transform 0.25s ease; }
.cta:hover span { transform: translateX(5px); }

.dialogue {
  position: absolute;
  left: 6vw;
  bottom: 8vh;
  width: min(560px, 46vw);
  padding-left: 22px;
  border-left: 1px solid rgba(216, 171, 90, 0.55);
  pointer-events: auto;
  animation: night-rise 0.5s ease both;
}
.speaker { margin: 0 0 10px; font-size: 11px; letter-spacing: 0.24em; text-transform: uppercase; color: var(--ink-gold); }
.line { margin: 0; font-size: clamp(19px, 1.75vw, 26px); line-height: 1.55; text-shadow: 0 4px 24px rgba(0, 0, 0, 0.85); }
.dialogue-foot { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-top: 22px; }
.line-count { font-family: Georgia, serif; font-size: 11px; color: rgba(232, 226, 212, 0.42); letter-spacing: 0.15em; }

.text-cta {
  padding: 8px 0;
  border: 0;
  border-bottom: 1px solid rgba(216, 171, 90, 0.46);
  background: transparent;
  color: #f0d9a7;
  font-family: inherit;
  font-size: 13px;
  letter-spacing: 0.06em;
  pointer-events: auto;
}
.text-cta span { display: inline-block; margin-left: 5px; transition: transform 0.25s ease; }
.text-cta:hover span { transform: translateX(4px); }

.choice {
  position: absolute;
  left: 5vw;
  right: 5vw;
  bottom: 6vh;
  pointer-events: auto;
  animation: night-rise 0.55s ease both;
}
.ask { margin: 0 0 16px; font-size: clamp(20px, 2vw, 30px); text-shadow: 0 4px 24px rgba(0, 0, 0, 0.85); }
.choice-note { margin: -7px 0 16px; color: #d9d1bf; font-size: 15px; line-height: 1.5; text-shadow: 0 2px 6px #000; }
.options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; max-width: 900px; }
.option { display: grid; gap: 5px; padding: 18px 20px 16px; border: 1px solid rgba(216, 171, 90, 0.25); border-radius: 2px; background: rgba(8, 12, 15, 0.8); color: inherit; font-family: inherit; text-align: left; transition: border-color 0.2s ease, background 0.2s ease, transform 0.2s ease; }
.option:hover, .option:focus-visible { border-color: rgba(216, 171, 90, 0.78); background: rgba(31, 27, 20, 0.9); transform: translateY(-2px); outline: none; }
.option-name { font-size: 21px; letter-spacing: 0.04em; }
.option-role { font-size: 10px; letter-spacing: 0.16em; text-transform: uppercase; color: var(--ink-gold); }
.option-promise { margin-top: 7px; font-size: 13px; line-height: 1.65; color: rgba(232, 226, 212, 0.76); }
.option-go { margin-top: 9px; font-size: 11px; color: var(--ink-jade); }

.interlude { position: absolute; left: 6vw; bottom: 10vh; max-width: min(590px, 60vw); pointer-events: auto; animation: night-rise 0.6s ease both; }
.interlude p { margin: 0 0 10px; font-size: clamp(19px, 1.9vw, 28px); line-height: 1.55; text-shadow: 0 4px 24px rgba(0, 0, 0, 0.9); }
.interlude .interlude-soft { font-size: clamp(15px, 1.3vw, 19px); color: #d9d1bf; }
.onward strong { color: #f0d9a7; font-weight: 600; }
.interlude--away .cta { margin-top: 12px; }

.report {
  position: absolute;
  top: 15vh;
  right: 4vw;
  width: min(490px, 39vw);
  max-height: 80dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px 12px 6px 26px;
  border-left: 1px solid rgba(216, 171, 90, 0.55);
  pointer-events: auto;
  animation: night-rise 0.75s ease both;
}
.report-kicker { margin: 0 0 12px; font-size: 10px; letter-spacing: 0.3em; text-transform: uppercase; color: var(--ink-gold); }
.report h2 { margin: 0 0 12px; font-size: clamp(28px, 2.8vw, 43px); font-weight: 400; line-height: 1.12; letter-spacing: 0.01em; }
.report-lead { margin: 0 0 12px; font-size: 18px; line-height: 1.5; color: #f2dfb6; }
.report-body { margin: 0; font-size: 15.5px; line-height: 1.72; color: rgba(232, 226, 212, 0.86); text-shadow: 0 4px 24px rgba(0, 0, 0, 0.8); }
.keepsake { display: grid; gap: 5px; margin: 14px 0; padding: 12px 0; border-block: 1px solid var(--ink-line); }
.keepsake span { font-size: 10px; letter-spacing: 0.22em; text-transform: uppercase; color: var(--ink-muted); }
.keepsake strong { font-size: 15px; font-weight: 400; color: var(--ink-gold); }
.report-closing { margin: 7px 0 0; font-size: 15px; line-height: 1.5; color: rgba(232, 226, 212, 0.76); font-style: italic; }
.disclaimer { margin: 0; font-size: 13px; line-height: 1.45; color: #c0cbc9; }
.status-cta { min-height: 44px; margin-top: 5px; padding: 9px 12px; border: 1px solid var(--ink-gold); border-radius: 3px; background: #e4c082; color: #142125; font: 600 15px Georgia, serif; }
.status-cta:hover, .status-cta:focus-visible { background: #f8d995; }
.onward { margin: 0; font-size: 14px; line-height: 1.55; color: #d9dede; }
.report-foot { display: flex; align-items: center; justify-content: space-between; gap: 0 12px; flex-wrap: wrap; margin-top: 5px; }
.report-foot button { min-height: 44px; text-align: left; }
.report-foot .return-hall { color: var(--ink-paper); border-color: transparent; }

.night-fade-enter-active, .night-fade-leave-active { transition: opacity 0.45s ease; }
.night-fade-enter-from, .night-fade-leave-to { opacity: 0; }

@keyframes night-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
.arrival { animation-name: arrival-rise; }
@keyframes arrival-rise { from { opacity: 0; transform: translateY(-44%); } to { opacity: 1; transform: translateY(-47%); } }

@media (max-width: 760px) {
  /* Phones: the fixed language switch owns the top-right corner, so the chapter starts below it. */
  .chapter { padding: 58px 20px 0; gap: 8px; flex-wrap: wrap; }
  .chapter-name, .chapter-rule { display: none; }
  .chapter-label { letter-spacing: 0.18em; }
  .arrival { left: 24px; right: 24px; top: auto; bottom: 10vh; width: auto; transform: none; animation-name: night-rise; }
  .arrival h1 { font-size: clamp(3rem, 16vw, 5rem); }
  .arrival-copy { margin: 18px 0 17px; font-size: 15px; }
  .cta, .text-cta, .skip { min-height: 44px; }
  .dialogue { left: 22px; right: 22px; bottom: 7vh; width: auto; padding-left: 16px; }
  .line { font-size: 20px; }
  .choice { left: 18px; right: 18px; bottom: 4vh; }
  .ask { font-size: 20px; }
  .choice-note { font-size: 14px; }
  .options { grid-template-columns: 1fr; gap: 9px; }
  .option { padding: 12px 14px; gap: 3px; }
  .option-name { font-size: 18px; }
  .option-promise { margin-top: 3px; font-size: 12px; }
  .option-go { margin-top: 3px; }
  .interlude { left: 24px; right: 24px; bottom: 10vh; max-width: none; }
  .report { top: auto; bottom: 0; left: 16px; right: 16px; width: auto; max-height: 68dvh; padding: 14px 10px max(12px, env(safe-area-inset-bottom)) 14px; background: linear-gradient(180deg, #05080abd, #05080aea 25%); }
  .report h2 { font-size: 28px; }
  .report-kicker, .report h2, .report-lead { margin-bottom: 7px; }
  .report-body, .report-closing { font-size: 14px; line-height: 1.5; }
  .keepsake { margin: 10px 0; padding: 10px 0; }
  .report-foot button { letter-spacing: normal; }
}

@media (max-height: 560px) {
  .chapter { padding-top: 8px; padding-right: max(148px, 5vw); }
  .arrival, .dialogue, .choice, .interlude, .report { top: auto; bottom: 4dvh; max-height: calc(96dvh - 62px); overflow-y: auto; transform: none; animation-name: night-rise; }
  .arrival h1 { font-size: 44px; }
  .arrival-copy { margin: 12px 0; line-height: 1.5; }
}

@media (prefers-reduced-motion: reduce) {
  .arrival, .dialogue, .choice, .interlude, .report { animation: none; }
  .night-fade-enter-active, .night-fade-leave-active { transition: none; }
}
</style>

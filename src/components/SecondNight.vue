<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  advanceSecondNight, answerSecondNight, closeSecondNight, clues, endings, secondNight, secondNightVoiceCues,
} from '../data/second-night'
import { useStoryVoice } from '../data/audio'
import { t } from '../data/i18n'
import LanguageSwitch from './LanguageSwitch.vue'
import SoundSettings from './SoundSettings.vue'

const emit = defineEmits<{ market: []; status: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)

function followTheLamp() {
  closeSecondNight()
  emit('market')
}

function openStatus() {
  closeSecondNight()
  emit('status')
}

const clue = computed(() => secondNight.keepsake && clues[secondNight.keepsake])
const ending = computed(() => secondNight.response && endings[secondNight.response])

useStoryVoice(() => secondNightVoiceCues(secondNight.stage, secondNight.response))

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog" data-second-night :data-stage="secondNight.stage" :data-second-night-stage="secondNight.stage"
    :data-source-choice="secondNight.keepsake" :data-ending="secondNight.response"
    aria-labelledby="second-night-title" @keydown.stop @cancel.prevent="closeSecondNight"
  >
    <header>
      <span>{{ t('The second night') }}</span>
      <LanguageSwitch class="dialog-switch" />
      <SoundSettings />
      <button v-if="secondNight.stage !== 'report'" class="skip" data-action="second-night-skip" @click="closeSecondNight">{{ t('Skip story') }}</button>
    </header>
    <article aria-live="polite">
      <template v-if="secondNight.stage === 'arrival'">
        <h2 id="second-night-title">{{ t('After the last cup') }}</h2>
        <p>{{ t('The lamp you lent last night burns between you and Mara. She sets down her cup. “When we were children, my brother would knock twice on the wall to see if I was still awake.”') }}</p>
        <button data-action="second-night-advance" @click="advanceSecondNight">{{ t('Look closer →') }}</button>
      </template>
      <template v-else-if="secondNight.stage === 'clue' && clue">
        <h2 id="second-night-title">{{ t(clue.title) }}</h2>
        <p>{{ t(clue.text) }}</p>
        <button data-action="second-night-advance" @click="advanceSecondNight">{{ t('Turn to Mara →') }}</button>
      </template>
      <template v-else-if="secondNight.stage === 'choice'">
        <h2 id="second-night-title">{{ t('Two taps in the dark') }}</h2>
        <p>{{ t('“I’d knock once to answer,” Mara says. “But if I kept very still, he’d sing me to sleep.”') }}</p>
        <button data-action="second-night-knock" @click="answerSecondNight('knock')">{{ t('Tap the teacup in reply') }}</button>
        <button data-action="second-night-listen" @click="answerSecondNight('listen')">{{ t('Leave the lamp lit and listen') }}</button>
      </template>
      <template v-else-if="secondNight.stage === 'answering' && ending">
        <h2 id="second-night-title">{{ secondNight.response === 'knock' ? t('One clear note') : t('A familiar tune') }}</h2>
        <p>{{ t(ending.answer) }}</p>
        <button data-action="second-night-finish" @click="advanceSecondNight">{{ t('Listen a little longer →') }}</button>
      </template>
      <template v-else-if="secondNight.stage === 'report' && ending">
        <h2 id="second-night-title">{{ t(ending.title) }}</h2>
        <p>{{ t(ending.text) }}</p>
        <p class="handoff">{{ t('Mara slides the lamp back to you. “Last night you sent someone else. If you’d like to go yourself, the keeper by the tea house can find you company.”') }}</p>
        <p class="onward">{{ t('No commission is needed to set out. Pick a route and let the keeper find your companions.') }}</p>
        <div class="last-choice">
          <button data-action="second-night-market" @click="followTheLamp">{{ t('Find companions at the market →') }}</button>
          <button data-action="second-night-status" @click="openStatus">{{ t('My status →') }}</button>
          <button class="skip" data-action="second-night-close" @click="closeSecondNight">{{ t('Stay for tea') }}</button>
        </div>
      </template>
    </article>
    <footer>{{ t('Local story · No items or coins awarded') }}</footer>
  </dialog>
</template>

<style scoped>
dialog {
  position: fixed;
  inset: auto 0 max(6vh, env(safe-area-inset-bottom)) 0;
  width: min(36rem, 100% - 28px);
  max-height: 88dvh;
  margin: 0 auto;
  padding: 10px clamp(18px, 4vw, 36px) 22px;
  overflow-y: auto;
  background: linear-gradient(115deg, #102325f5, #0c1317f5);
  border: 1px solid var(--ink-line);
  border-top-color: var(--ink-gold);
  box-shadow: 0 12px 60px #0008;
  color: var(--ink-paper);
  font-family: 'Palatino Linotype', Palatino, Georgia, serif;
}
dialog::backdrop { background: linear-gradient(#0611191a, #061119a6); }
header { display: flex; min-height: 44px; justify-content: space-between; align-items: center; gap: 4px 8px; flex-wrap: wrap; }
header span { margin-right: auto; color: var(--ink-gold); font-size: 11px; letter-spacing: .16em; text-transform: uppercase; }
h2 { margin: 8px 0; font-size: clamp(24px, 5vw, 34px); font-weight: normal; }
p { margin: 12px 0 20px; line-height: 1.6; font-size: clamp(16px, 2vw, 18px); }
button { min-height: 44px; border: 1px solid var(--ink-line); color: #efd7aa; background: #d8ab5a12; padding: 10px 14px; font-size: 16px; }
button:hover, button:focus-visible { border-color: var(--ink-gold); background: #d8ab5a25; }
button + button { margin: 8px 0 0 8px; }
.skip, footer { color: #afbfbe; font-size: 13px; }
.skip { background: transparent; border-color: transparent; padding: 6px; }
footer { margin-top: 16px; }
.handoff { padding-top: 12px; border-top: 1px solid var(--ink-line); color: #efd7aa; font-size: 16px; }
.onward { margin: 0 0 14px; color: #c9d5d2; font-size: 14px; }
.last-choice { display: flex; flex-wrap: wrap; gap: 6px; }
.last-choice button + button { margin: 0; }
.last-choice button:first-child { border-color: var(--ink-gold); background: #d8ab5a25; }
@media (max-width: 600px) {
  dialog { bottom: max(14px, env(safe-area-inset-bottom)); }
  article button { width: 100%; margin-left: 0; }
}
</style>

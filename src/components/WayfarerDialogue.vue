<script setup lang="ts">
import { t } from '../data/i18n'
import { onMounted, ref } from 'vue'

defineProps<{ guest: boolean; hasParty: boolean; hasLetter: boolean }>()
const emit = defineEmits<{ close: []; register: []; journal: []; parties: []; status: [] }>()
const dialogue = ref<HTMLDialogElement | null>(null)
const replies = {
  solo: '“Come on your own. Pick a road and leave your name. I’ll look for others bound the same way. No commission or contribution needed.”',
  waiting: '“Once your party sets out, feel free to browse the Market or sign off. When a letter appears by your lamp, open it to read the latest entry. You can also find it under Journal in your Fieldbook.”',
}
const question = ref<keyof typeof replies>()
onMounted(() => dialogue.value?.showModal())
</script>

<template>
  <dialog ref="dialogue" aria-labelledby="keeper-title" data-wayfarer-dialogue @keydown.stop @cancel.prevent="emit('close')">
    <header>
      <span>{{ t('Foothill Market · Wayfarers') }}</span>
      <button type="button" :aria-label="t('Leave the keeper')" data-action="keeper-close" @click="emit('close')">×</button>
    </header>
    <h2 id="keeper-title">{{ t('The register keeper') }}</h2>
    <div class="reply" aria-live="polite">
      <p v-if="question">{{ t(replies[question]) }}</p>
      <p v-else-if="hasLetter">{{ t('“A letter came for you. Here, the seal is still intact.”') }}</p>
      <p v-else-if="hasParty">{{ t('“Your name’s already in the book. Shall we check on your party?”') }}</p>
      <p v-else>{{ t('“Travelling alone? Set your lamp here. Tell me where you’re headed and I’ll find you company.”') }}</p>
    </div>
    <button v-if="hasLetter" class="primary" data-action="keeper-letter" @click="emit('journal')">{{ t('Open my letter →') }}</button>
    <button v-else class="primary" data-action="keeper-register" @click="emit('register')">
      {{ guest ? t('Sign in or register to travel') : hasParty ? t('Check on my party') : t('Find companions') }} →
    </button>
    <nav :aria-label="t('Ask the keeper')">
      <button data-action="keeper-solo" :aria-pressed="question === 'solo'" @click="question = 'solo'">{{ t('Can I come alone?') }}</button>
      <button data-action="keeper-wait" :aria-pressed="question === 'waiting'" @click="question = 'waiting'">{{ t('What happens after we leave?') }}</button>
      <button v-if="!guest" data-action="keeper-parties" @click="emit('parties')">{{ t('Recruitment and invitations') }}</button>
      <button data-action="keeper-status" @click="emit('status')">{{ t('My status') }}</button>
      <button v-if="!guest && !hasLetter" data-action="keeper-journal" @click="emit('journal')">{{ t('Journal') }}</button>
    </nav>
  </dialog>
</template>

<style scoped>
dialog {
  position: fixed; inset: auto 0 max(5dvh, env(safe-area-inset-bottom)) 0;
  width: min(34rem, calc(100vw - 28px)); max-height: 90dvh; margin: 0 auto; overflow: auto;
  padding: 8px clamp(18px, 4vw, 32px) 18px; color: var(--ink-paper);
  background: linear-gradient(115deg, #102325f7, #0c1317f7);
  border: 1px solid var(--ink-line); border-top-color: var(--ink-gold); box-shadow: 0 12px 60px #0008;
  font-family: Georgia, serif;
}
dialog::backdrop { background: linear-gradient(transparent 15%, #05101285); }
header, nav { display: flex; justify-content: space-between; align-items: center; }
header { font-size: 11px; text-transform: uppercase; letter-spacing: .16em; color: var(--ink-gold); }
h2 { font-weight: normal; font-size: clamp(23px, 4vw, 30px); margin: 0; }
.reply { min-height: 5em; margin: 10px 0; font-size: clamp(16px, 2vw, 18px); line-height: 1.55; }
p { margin: 0; }
button { min-height: 44px; color: #d7ded7; background: none; border: none; padding: 4px; font: inherit; }
header button { width: 44px; font-size: 24px; margin-right: -10px; }
.primary { border: 1px solid #ba995c99; width: 100%; color: #f1d8aa; background: #d8ab5a12; }
nav { gap: 0 12px; flex-wrap: wrap; font-size: 14px; margin-top: 6px; }
button:is(:hover, :focus-visible, [aria-pressed=true]) { color: #ffdc91; text-decoration: underline; text-underline-offset: 4px; }
@media (max-width: 480px) { nav { display: grid; justify-items: start; justify-content: stretch; } nav button { width: 100%; text-align: left; border-bottom: 1px solid var(--ink-line); } dialog { bottom: max(12px, env(safe-area-inset-bottom)); } }
</style>

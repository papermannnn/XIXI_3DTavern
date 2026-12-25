<script setup lang="ts">
import { t } from '../data/i18n'
defineProps<{ letters: number; invitations: number }>()
defineEmits<{ mail: []; invite: [] }>()
</script>

<template>
  <aside v-if="letters || invitations" class="crane" :aria-label="t('News from fellow travellers')" aria-live="polite">
    <svg viewBox="0 0 80 68" aria-hidden="true">
      <path fill="#ecdbb7" d="M5 39 19 25 38 39 29 3 58 31 79 16 58 48 42 57 20 33Z" />
      <path fill="#b99b66" d="M19 25 42 57 38 39ZM42 57 58 31 58 48Z" />
      <path fill="#fff2d8" d="M38 39 69 1 52 43 42 57Z" /><path fill="#cc6845" d="M5 39 19 25 20 33Z" />
    </svg>
    <div>
      <button v-if="letters" data-action="mail-alert" @click="$emit('mail')">{{ t('Letters ·') }} {{ letters }} →</button>
      <button v-if="invitations" data-action="invite-alert" @click="$emit('invite')">{{ t('Invitations ·') }} {{ invitations }} →</button>
    </div>
  </aside>
</template>

<style scoped>
.crane { position: absolute; top: 83px; right: 22px; z-index: 4; display: flex; align-items: center; padding: 1px 12px 1px 5px; border-bottom: 1px solid #d7b87899; background: linear-gradient(90deg,#132429c4,#0e1e20f7); color: #ffe2a1; }
.crane svg { width: 49px; filter: drop-shadow(0 2px 5px #d7a96a52); }
button { display: block; background: none; border: 0; padding: 6px; min-height: 44px; width: 100%; text-align: start; font-size: 15px; }
button:is(:hover,:focus-visible) { color: white; text-decoration: underline; }
@media (max-width: 720px) { .crane { top: 133px; right: auto; left: 14px; } }
@media (prefers-reduced-motion: no-preference) { .crane svg { animation: glide .9s ease-out both; } @keyframes glide { from { transform: translate(72px,-36px) rotate(18deg); opacity: .1; } } }
</style>

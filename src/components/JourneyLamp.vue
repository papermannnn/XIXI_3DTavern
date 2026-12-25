<script setup lang="ts">
import { t } from '../data/i18n'
import { computed } from 'vue'
import { journey } from '../data/journey'

defineEmits<{ open: [] }>()
const signs = {
  queued: 'Finding companions', forming: 'Gathering the party', matched: 'Party formed · awaiting departure',
  checking: 'Checking for news', generating: 'Writing your journal entry', in_progress: 'On the road · waiting for news',
  completed: 'A letter has arrived', failed: 'New journal entry · Read now',
}
const phase = computed(() => journey.value?.phase)
const sealed = computed(() => phase.value === 'completed' || phase.value === 'failed')
</script>

<template>
  <button class="lamp" :class="{ sealed }" data-action="journey-lamp" :data-phase="phase || 'idle'"
    :data-log-id="journey?.logId" type="button" @click="$emit('open')">
    <svg viewBox="0 0 36 40" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <g v-if="sealed" class="letter">
        <path d="M2 12 18 3l16 9v20H2z" fill="#3a3024" />
        <path d="m2 12 16 11 16-11M2 32l12-12m8 0 12 12" />
        <circle cx="18" cy="22" r="3.2" fill="#a64b31" />
      </g>
      <g v-else>
        <path d="M12 8h12L21 5h-6zM18 1v4m-6 25h12m-8 3h4m-2 0v5" />
        <path d="M12 10Q1 18 12 28h12q11-10 0-18z" fill="currentColor" fill-opacity=".14" />
        <path class="flame" d="M18 25q-6-3-1-7l2-5q6 9-1 12Z" fill="currentColor" />
      </g>
    </svg>
    <span aria-live="polite" aria-atomic="true">
      <small v-if="journey?.destination">{{ journey.destination }}</small>
      <strong>{{ phase ? t(signs[phase]) : t('Find companions') }} →</strong>
    </span>
  </button>
</template>

<style scoped>
.lamp { position: absolute; top: 82px; left: 24px; z-index: 3; display: flex; align-items: center; gap: 10px;
  max-width: min(330px, calc(100vw - 32px)); min-height: 48px; padding: 6px 16px 6px 10px; text-align: left;
  color: #efcc86; background: #101d20eb; border: 1px solid #be965453; border-left: 2px solid currentColor; }
.lamp:hover, .lamp:focus-visible { border-color: currentColor; }
svg { width: 30px; flex: none; filter: drop-shadow(0 0 5px #e6a54a66); }
span { min-width: 0; display: grid; gap: 4px; }
small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #c2cfcc; font-size: 12px; }
strong { font-size: 14px; font-weight: normal; }
.sealed { background: #302319f5; border-color: #d8ab5a; }
@media (prefers-reduced-motion: no-preference) {
  .letter { animation: land .65s ease-out; }
  .lamp:not([data-phase=idle]) .flame { animation: breathe 2s ease-in-out infinite alternate; }
  @keyframes land { from { opacity: .1; transform: translate(10px,-12px) rotate(15deg); } }
  @keyframes breathe { from { opacity: .45; } to { opacity: 1; } }
}
@media (max-width: 720px) { .lamp { left: 14px; top: 66px; } }
</style>

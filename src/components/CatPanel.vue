<script setup lang="ts">
import type { AmbientCat } from '../types'
import { t } from '../data/i18n'

defineProps<{ cat: AmbientCat }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <aside class="cat-panel panel">
    <header class="head">
      <div>
        <p class="eyebrow">{{ t('Tavern cat · a chance meeting') }}</p>
        <h2>{{ t(cat.name) }}</h2>
      </div>
      <button class="icon-btn" @click="emit('close')" aria-label="Close">✕</button>
    </header>
    <p class="breed">{{ t(cat.breed) }}</p>
    <p class="intro">{{ t(cat.short_intro) }}</p>
    <p class="note">
      {{ t('In the live system, cats are scheduled server-side by a time-window hash: you cannot choose where they appear, and they never follow you. The pack ships with the feature off — here it is an easter egg.') }}
    </p>
  </aside>
</template>

<style scoped>
.cat-panel {
  position: absolute;
  top: 78px;
  right: 22px;
  width: min(320px, calc(100vw - 32px));
  padding: 18px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
}

.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.eyebrow {
  margin: 0 0 4px;
  font-size: 10px;
  letter-spacing: 0.2em;
  color: var(--ink-gold);
}

.head h2 {
  margin: 0;
  font-size: 19px;
  letter-spacing: 0.06em;
}

.icon-btn {
  width: 28px;
  height: 28px;
  border: 1px solid var(--ink-line);
  border-radius: 8px;
  background: transparent;
  color: var(--ink-muted);
  font-size: 12px;
}

.breed {
  margin: 10px 0 8px;
  font-size: 11px;
  color: var(--ink-jade);
  letter-spacing: 0.06em;
}

.intro {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.9;
  color: rgba(232, 226, 212, 0.9);
}

.note {
  margin: 0;
  padding-top: 12px;
  border-top: 1px solid rgba(216, 171, 90, 0.14);
  font-size: 10.5px;
  line-height: 1.8;
  color: rgba(143, 160, 168, 0.82);
}

@media (max-width: 720px) {
  .cat-panel {
    top: auto;
    left: 10px;
    right: 10px;
    bottom: 10px;
    width: auto;
  }
}
</style>
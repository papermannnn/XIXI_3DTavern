<script setup lang="ts">
import { locale, setLocale, t } from '../data/i18n'

defineProps<{ fixed?: boolean }>()
const emit = defineEmits<{ change: [next: 'zh' | 'en'] }>()

function choose(next: 'zh' | 'en') {
  setLocale(next)
  emit('change', next)
}
</script>

<template>
  <div class="language-switch" :class="{ fixed }" role="group" :aria-label="t('Language')">
    <button
      type="button"
      data-action="lang-zh"
      :class="{ on: locale === 'zh' }"
      :aria-pressed="locale === 'zh'"
      :aria-label="t('Switch to Chinese')"
      @click="choose('zh')"
    >中文</button>
    <button
      type="button"
      data-action="lang-en"
      :class="{ on: locale === 'en' }"
      :aria-pressed="locale === 'en'"
      :aria-label="t('Switch to English')"
      @click="choose('en')"
    >English</button>
  </div>
</template>

<style scoped>
.language-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ink-line);
  border-radius: 999px;
  background: rgba(10, 17, 21, 0.84);
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.24);
  backdrop-filter: blur(12px);
  pointer-events: auto;
}
.language-switch.fixed {
  position: fixed;
  top: max(10px, env(safe-area-inset-top));
  right: max(12px, env(safe-area-inset-right));
  z-index: 32;
}
.language-switch button {
  min-height: 28px;
  padding: 3px 9px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-muted);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0.03em;
  white-space: nowrap;
  cursor: pointer;
}
.language-switch button:hover, .language-switch button:focus-visible { color: var(--ink-gold); outline: none; }
.language-switch button:focus-visible { box-shadow: inset 0 0 0 1px var(--ink-gold); }
.language-switch button.on { background: rgba(216, 171, 90, 0.16); color: var(--ink-gold); }
</style>

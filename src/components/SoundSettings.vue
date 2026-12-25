<script setup lang="ts">
import { ref } from 'vue'
import { audio } from '../data/audio'
import { t } from '../data/i18n'
defineProps<{ inline?: boolean }>()
const panel = ref<HTMLDialogElement>()
const channels = [
  { key: 'music', label: 'Music', volume: 'musicVolume' },
  { key: 'voice', label: 'Voice', volume: 'voiceVolume' },
] as const
</script>

<template>
  <div class="sound" @keydown.stop @pointerdown.stop>
    <button v-if="!inline" class="sound-open" aria-haspopup="dialog" data-action="sound-settings" @click="panel?.showModal()">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
        <path d="M3 9h4l5-4v14l-5-4H3z" stroke-linejoin="round" />
        <path v-if="(audio.music && audio.musicVolume) || (audio.voice && audio.voiceVolume)" d="M16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12" />
        <path v-else d="m16 10 5 5m0-5-5 5" />
      </svg>{{ t('Sound') }}
    </button>
    <component :is="inline ? 'div' : 'dialog'" ref="panel" class="mix" :aria-label="t('Sound settings')" @cancel.stop>
      <div v-if="!inline" class="mix-head">{{ t('Sound settings') }}
        <button :aria-label="t('Close sound settings')" data-action="close-sound" @click="panel?.close()">{{ t('Done') }}</button>
      </div>
      <div v-for="c in channels" :key="c.key" class="channel">
        <button :data-action="`toggle-${c.key}`" :aria-pressed="audio[c.key]" @click="audio[c.key] = !audio[c.key]">
          {{ t(c.label) }} <small>{{ audio[c.key] ? t('On') : t('Off') }}</small>
        </button>
        <input v-model.number="audio[c.volume]" type="range" min="0" max="1" step="0.05"
          :aria-label="t('{label} volume').replace('{label}', t(c.label))" :data-action="`${c.key}-volume`" :aria-valuetext="`${Math.round(audio[c.volume] * 100)}%`" />
        <output>{{ Math.round(audio[c.volume] * 100) }}%</output>
      </div>
    </component>
  </div>
</template>

<style scoped>
.sound { pointer-events: auto; font: 14px Georgia, serif; color: var(--ink-paper); }
button { min-height: 38px; border: none; background: transparent; color: var(--ink-gold); }
.sound-open { display: flex; align-items: center; gap: 6px; padding: 0 10px; font-size: 13px; text-shadow: 0 1px 4px #000; }
.sound-open:hover, .mix-head button:hover { color: var(--ink-paper); }
dialog.mix { width: min(340px, 94vw); padding: 16px 20px 20px; background: #101e20; color: inherit; border: 1px solid var(--ink-line); border-top-color: var(--ink-gold); }
dialog.mix::backdrop { background: #060b0f80; }
.mix-head { display: flex; align-items: center; justify-content: space-between; padding-bottom: 10px; margin-bottom: 12px; border-bottom: 1px solid var(--ink-line); font-size: 19px; }
.channel { display: grid; grid-template-columns: 84px minmax(50px,1fr) 38px; align-items: center; gap: 10px; }
.channel + .channel { margin-top: 6px; }
.channel button { border: 1px solid var(--ink-line); border-radius: 4px; font-size: 14px; }
small { font-size: 12px; margin-left: 3px; }
[aria-pressed="true"] { background: #d8ab5a14; }
[aria-pressed="false"] { color: #acb9b9; border-color: #8fa0a83a; }
input { width: 100%; min-width: 0; height: 36px; margin: 0; accent-color: var(--ink-gold); cursor: pointer; }
output { font-variant-numeric: tabular-nums; text-align: right; font-size: 13px; }
</style>

<script setup lang="ts">
import { t } from '../data/i18n'
import { ref, watchPostEffect } from 'vue'

const props = defineProps<{ name: string }>()
const portrait = ref<string>()

watchPostEffect(async onCleanup => {
  const name = props.name
  const request = new AbortController()
  onCleanup(() => request.abort())
  portrait.value = undefined
  try {
    // three.js portrait rendering is a deferred chunk: social cards should not force it into the shell.
    const { fellowPortrait } = await import('../scene/fellow-portrait')
    const png = await fellowPortrait(name, request.signal)
    if (!request.signal.aborted) portrait.value = png
  } catch {
    if (!request.signal.aborted) portrait.value = ''
  }
})
</script>

<template>
  <span class="fellow-portrait" role="img" :aria-label="t('Portrait of {name}').replace('{name}', () => name)">
    <img v-if="portrait" :src="portrait" alt="" draggable="false" width="116" height="144" />
    <span v-else-if="portrait === ''">{{ Array.from(name.trim())[0] }}</span>
  </span>
</template>

<style scoped>
.fellow-portrait {
  display: grid; place-items: center; flex: none; width: 116px; height: 144px;
  background: transparent; color: var(--ink-gold); font: 40px Georgia, serif;
  pointer-events: none; user-select: none;
}
</style>

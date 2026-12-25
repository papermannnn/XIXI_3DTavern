<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import type { Beast } from '../api/beasts'
import type { BeastLook } from '../data/beast-appearance'

const BeastGardenPanel = defineAsyncComponent(async () => (await import('./BeastGardenPanel.vue')).default)

const emit = defineEmits<{ close: []; summon: [beast: Beast, look: BeastLook] }>()

function forwardSummon(beast: Beast, look: BeastLook) {
  emit('summon', beast, look)
}
</script>

<template>
  <BeastGardenPanel @close="emit('close')" @summon="forwardSummon" />
</template>

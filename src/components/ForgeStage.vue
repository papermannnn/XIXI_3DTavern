<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { EvidenceRecipe } from '../data/evidence'
import { locale } from '../data/i18n'
import { createForgeStage } from '../scene/forge-stage'

const props = defineProps<{ recipe: EvidenceRecipe; phase: 'idle' | 'forming' | 'failed' | 'complete'; progress: number }>()
const canvas = ref<HTMLCanvasElement>()
const unavailable = ref(false)
const reduced = ref(false)
const description = computed(() => {
  const lang = locale.value
  const state = lang === 'zh'
    ? { idle: '原料就绪', forming: '炼制中', failed: '器胚化灰', complete: '炼制成功' }
    : { idle: 'Materials ready', forming: 'Forging', failed: 'Billet reduced to ash', complete: 'Forged' }
  return `${props.recipe.mentor[lang]} · ${props.recipe.name[lang]} · ${state[props.phase]}`
})

let stage: ReturnType<typeof createForgeStage>
let lost = false
let motion: MediaQueryList | undefined
let resize: ResizeObserver | undefined
let intersection: IntersectionObserver | undefined
let frame = 0, inView = true, angle = 0
let drag: { id: number; x: number; angle: number } | undefined

// Reduced motion keeps representative poses instead of playing back every hammer stroke.
const progress = computed(() => {
  const p = Math.max(0, Math.min(1, props.progress || 0))
  return reduced.value ? Math.floor(p * 5) / 5 : p
})
function invalidate() {
  if (stage && !lost && !frame && !document.hidden && inView) frame = requestAnimationFrame(draw)
}
function draw(now: number) {
  frame = 0
  const el = canvas.value
  if (!stage || !el?.clientWidth || !el.clientHeight) return
  stage.draw(props.recipe, props.phase, progress.value, reduced.value ? 0 : now / 1000, angle)
  if (!reduced.value) invalidate()
}
function refresh() {
  cancelAnimationFrame(frame)
  frame = 0
  reduced.value = motion?.matches ?? false
  invalidate()
}
function startDrag(event: PointerEvent) {
  if (props.phase !== 'complete' || event.button !== 0 || !event.isPrimary) return
  canvas.value?.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, x: event.clientX, angle }
}
function turn(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  angle = drag.angle + (event.clientX - drag.x) * Math.PI * 2 / canvas.value!.clientWidth
  invalidate()
}
function endDrag() { drag = undefined }
function contextLost(event: Event) {
  event.preventDefault()
  lost = true
  cancelAnimationFrame(frame)
  frame = 0
}
function contextRestored() {
  lost = false
  refresh()
}

watch([() => props.recipe.id, () => props.phase], () => { endDrag(); angle = 0; invalidate() })
watch(progress, invalidate)
onMounted(() => {
  const el = canvas.value!
  try { stage = createForgeStage(el) } catch (error) {
    console.warn('Forge canvas unavailable; showing recipe text instead.', error)
  }
  unavailable.value = !stage
  if (!stage) return
  el.addEventListener('webglcontextlost', contextLost)
  el.addEventListener('webglcontextrestored', contextRestored)
  motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  motion.addEventListener('change', refresh)
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('resize', refresh)
  resize = new ResizeObserver(refresh)
  resize.observe(el)
  if ('IntersectionObserver' in window) {
    intersection = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; refresh() })
    intersection.observe(el)
  }
  refresh()
})
onBeforeUnmount(() => {
  lost = true
  canvas.value?.removeEventListener('webglcontextlost', contextLost)
  canvas.value?.removeEventListener('webglcontextrestored', contextRestored)
  resize?.disconnect()
  intersection?.disconnect()
  document.removeEventListener('visibilitychange', refresh)
  window.removeEventListener('resize', refresh)
  motion?.removeEventListener('change', refresh)
  cancelAnimationFrame(frame)
  stage?.dispose()
  stage = undefined
})
</script>

<template>
  <div class="forge-stage" data-evidence-stage="forge">
    <canvas ref="canvas" v-show="!unavailable" role="img" :aria-label="description"
      :class="{ rotatable: !unavailable && phase === 'complete' }"
      @pointerdown="startDrag" @pointermove="turn" @lostpointercapture="endDrag" />
    <span v-if="unavailable" data-evidence-stage-fallback>{{ description }}</span>
  </div>
</template>

<style scoped>
.forge-stage, canvas { width: 100%; height: 100%; min-height: 0; min-width: 0; }
.forge-stage { display: grid; place-items: center; overflow: hidden; background: #17171a; color: #e8cea3; text-align: center; }
canvas { display: block; }
.rotatable { cursor: grab; touch-action: pan-y; }
.rotatable:active { cursor: grabbing; }
</style>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { locale } from '../data/i18n'
import { createQingwuMap, landmarks, type Landmark, type QingwuMap } from '../scene/qingwu-map'

const props = defineProps<{ revealed: string[]; selected: string }>()
const emit = defineEmits<{ select: [id: string] }>()
const uid = 'qingwu-' + Math.random().toString(36).slice(2, 9)
const u = (name: string) => `url(#${uid}-${name})`
const hash = (name: string) => '#' + uid + '-' + name
const root = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const mode = ref<'loading' | 'webgl' | 'fallback'>('loading')
const ready = ref(false), reduced = ref(false), pageVisible = ref(true), onScreen = ref(true), hoverId = ref<Landmark | null>(null)
const labelBox = reactive<Record<Landmark, { x: number; y: number }>>({ bridge: { x: 0, y: 0 }, shrine: { x: 0, y: 0 }, mist: { x: 0, y: 0 } })
const labelSize: Record<Landmark, { w: number; h: number }> = { bridge: { w: 76, h: 28 }, shrine: { w: 76, h: 28 }, mist: { w: 76, h: 28 } }
const fallbackAnchors: Record<Landmark, { x: number; y: number }> = { bridge: { x: .475, y: .60 }, shrine: { x: .71, y: .345 }, mist: { x: .18, y: .56 } }
let map: QingwuMap | null = null
let resizeObserver: ResizeObserver | null = null
let intersectionObserver: IntersectionObserver | null = null
let motionQuery: MediaQueryList | null = null
let frameRequest = 0, lastTime = 0, disposed = false
const fallbackPines = [
  'translate(67 289) scale(.9)', 'translate(98 275) scale(1.06)', 'translate(131 288) scale(.9)',
  'translate(157 277) scale(1.14)', 'translate(189 289) scale(.76)', 'translate(176 308) scale(.58)',
  'translate(44 310) scale(.68)', 'translate(59 230) scale(.45)', 'translate(408 242) scale(.6)',
  'translate(583 219) scale(.48)', 'translate(618 238) scale(.75)', 'translate(647 278) scale(.57)',
  'translate(34 254) scale(.48)', 'translate(657 304) scale(.48)', 'translate(36 283) scale(.55)',
]

const copy = computed(() => locale.value === 'zh' ? {
  atlas: '青芜渡 · 可交互山河沙盘', title: '青芜渡', small: '听潮之约 · 山河卷',
  names: { bridge: '青芜桥', shrine: '青芜祠', mist: '松岚林' },
  states: { bridge: '断桥', shrine: '灯灭', mist: '雾锁' },
  ready: { bridge: '已通桥', shrine: '灯已明', mist: '雾已开' },
  fallback: '3D 暂不可用，已切换为可点选的平面山河绘卷。',
} : {
  atlas: 'Qingwu Crossing · interactive relief atlas', title: 'Qingwu Crossing', small: 'COVENANT OF THE TIDE',
  names: { bridge: 'Qingwu Bridge', shrine: 'Qingwu Shrine', mist: 'Pine-Mist Grove' },
  states: { bridge: 'Broken crossing', shrine: 'Dark lantern', mist: 'Lost in mist' },
  ready: { bridge: 'Crossing restored', shrine: 'Lantern relit', mist: 'Road revealed' },
  fallback: '3D is unavailable. The interactive painted atlas remains available.',
})

const isRevealed = (id: Landmark) => props.revealed.includes(id)
const ariaFor = (id: Landmark) => `${copy.value.names[id]}, ${isRevealed(id) ? copy.value.ready[id] : copy.value.states[id]}`
const styleFor = (id: Landmark) => ({ left: `${labelBox[id].x}px`, top: `${labelBox[id].y}px` })
const shouldAnimate = () => mode.value === 'webgl' && !reduced.value && !document.hidden && pageVisible.value && onScreen.value

function measureLabels() {
  const host = root.value; if (!host) return
  host.querySelectorAll<HTMLButtonElement>('[data-landmark]').forEach(button => {
    const id = button.dataset.landmark
    if (id !== 'bridge' && id !== 'shrine' && id !== 'mist') return
    labelSize[id] = { w: button.offsetWidth || labelSize[id].w, h: button.offsetHeight || labelSize[id].h }
  })
}

function updateLabels() {
  const host = root.value; if (!host) return
  const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight), gap = 6
  const boxes = landmarks.map(id => {
    const anchor = map && mode.value === 'webgl' ? map.project(id) : { x: fallbackAnchors[id].x * width, y: fallbackAnchors[id].y * height }
    const size = labelSize[id]
    return { id, w: size.w, h: size.h,
      x: Math.min(Math.max(anchor.x - size.w / 2, gap), Math.max(gap, width - size.w - gap)),
      y: Math.min(Math.max(anchor.y - size.h - 13, gap), Math.max(gap, height - size.h - gap)) }
  })
  const sorted = [...boxes].sort((a, b) => a.x - b.x)
  for (let i = 1; i < sorted.length; i++) {
    const box = sorted[i]
    for (let j = 0; j < i; j++) {
      const other = sorted[j]
      if (box.x < other.x + other.w + 4 && other.x < box.x + box.w + 4 && box.y < other.y + other.h + 4 && other.y < box.y + box.h + 4) {
        const above = other.y - box.h - 5
        box.y = above >= gap ? above : Math.min(height - box.h - gap, other.y + other.h + 5)
      }
    }
  }
  for (const box of boxes) { labelBox[box.id].x = box.x; labelBox[box.id].y = box.y }
}

function stopLoop() {
  if (frameRequest) cancelAnimationFrame(frameRequest)
  frameRequest = 0; lastTime = 0
}

function tick(now: number) {
  frameRequest = 0
  if (!map || !shouldAnimate()) return
  const delta = lastTime ? Math.min((now - lastTime) / 1000, .05) : 0
  lastTime = now
  map.frame(now / 1000, delta)
  updateLabels()
  frameRequest = requestAnimationFrame(tick)
}

function startLoop() {
  if (frameRequest || !shouldAnimate() || !map) return
  lastTime = 0; frameRequest = requestAnimationFrame(tick)
}

function releaseMap() {
  stopLoop()
  if (map) { const target = map; map = null; target.dispose() }
}

function dropToFallback() {
  if (disposed) return
  releaseMap(); mode.value = 'fallback'
  nextTick(() => { measureLabels(); updateLabels() })
}

function buildMap() {
  const host = root.value, target = canvas.value
  if (!host || !target || disposed) return
  try {
    map = createQingwuMap(target, dropToFallback)
    mode.value = 'webgl'
    map.resize(host.clientWidth, host.clientHeight)
    map.setState(props.revealed, props.selected, !shouldAnimate())
    map.frame(0, 0)
    measureLabels(); updateLabels(); startLoop()
  } catch {
    releaseMap(); mode.value = 'fallback'
    nextTick(() => { measureLabels(); updateLabels() })
  }
}

function select(id: Landmark) { emit('select', id) }

function pickCanvas(event: MouseEvent) {
  if (!map || mode.value !== 'webgl' || !canvas.value) return
  const rect = canvas.value.getBoundingClientRect()
  const id = map.pick(event.clientX - rect.left, event.clientY - rect.top)
  if (id) emit('select', id)
}

function hoverCanvas(event: PointerEvent) {
  if (!map || mode.value !== 'webgl' || !canvas.value) return
  if (event.pointerType === 'touch') return
  const rect = canvas.value.getBoundingClientRect()
  hoverId.value = map.pick(event.clientX - rect.left, event.clientY - rect.top)
}

function onResize() {
  const host = root.value; if (!host) return
  if (map) {
    map.resize(host.clientWidth, host.clientHeight)
    if (!shouldAnimate()) { map.setState(props.revealed, props.selected, true); map.frame(0, 0) }
  }
  measureLabels(); updateLabels()
}

function onVisibility() {
  pageVisible.value = !document.hidden
  if (pageVisible.value) startLoop(); else stopLoop()
}

function onMotionChange() {
  if (!motionQuery) return
  reduced.value = motionQuery.matches
  if (reduced.value && map) {
    stopLoop(); map.setState(props.revealed, props.selected, true); map.frame(0, 0); updateLabels()
  } else startLoop()
}

watch(() => [props.selected, props.revealed.join('|')] as const, () => {
  if (!map) { updateLabels(); return }
  const animate = shouldAnimate()
  map.setState(props.revealed, props.selected, !animate)
  if (animate) startLoop()
  else { map.frame(0, 0); updateLabels() }
})

watch(locale, async () => { await nextTick(); measureLabels(); updateLabels() })

onMounted(() => {
  const host = root.value; if (!host) return
  pageVisible.value = !document.hidden
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  reduced.value = motionQuery.matches
  motionQuery.addEventListener('change', onMotionChange)
  document.addEventListener('visibilitychange', onVisibility)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(onResize); resizeObserver.observe(host)
  } else window.addEventListener('resize', onResize)
  if (typeof IntersectionObserver !== 'undefined') {
    intersectionObserver = new IntersectionObserver(entries => {
      const entry = entries[0]; if (!entry) return
      onScreen.value = entry.isIntersecting
      if (onScreen.value) startLoop(); else stopLoop()
    }, { threshold: .01 }); intersectionObserver.observe(host)
  }
  buildMap()
  nextTick(() => { measureLabels(); updateLabels(); ready.value = true })
  document.fonts?.ready.then(() => { if (!disposed) { measureLabels(); updateLabels() } })
})

onBeforeUnmount(() => {
  disposed = true; ready.value = false
  resizeObserver?.disconnect(); intersectionObserver?.disconnect()
  motionQuery?.removeEventListener('change', onMotionChange)
  document.removeEventListener('visibilitychange', onVisibility)
  if (typeof ResizeObserver === 'undefined') window.removeEventListener('resize', onResize)
  releaseMap()
})
</script>

<template>
  <div ref="root" class="qingwu-map" :class="{ 'is-ready': ready, 'is-webgl': mode === 'webgl', 'is-fallback': mode !== 'webgl', 'has-target': hoverId !== null, 'is-bridge': isRevealed('bridge'), 'is-shrine': isRevealed('shrine'), 'is-mist': isRevealed('mist') }" data-evidence-stage="atlas" role="group" :aria-label="copy.atlas" :data-render-mode="mode">
    <canvas ref="canvas" class="qingwu-canvas" v-show="mode === 'webgl'" aria-hidden="true" @click="pickCanvas" @pointermove="hoverCanvas" @pointerleave="hoverId = null" />
    <div v-show="mode !== 'webgl'" class="qingwu-flat" aria-hidden="true">
      <svg class="flat-scroll" viewBox="0 0 700 480" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <radialGradient :id="uid + '-sky'" cx="72%" cy="22%" r="88%">
            <stop offset="0" stop-color="#dfc58c" /><stop offset=".19" stop-color="#9da681" /><stop offset=".43" stop-color="#4e7971" /><stop offset=".76" stop-color="#203e41" /><stop offset="1" stop-color="#122b31" />
          </radialGradient>
          <radialGradient :id="uid + '-sun'" cx=".5" cy=".5" r=".5">
            <stop offset="0" stop-color="#faedc1" stop-opacity=".95" /><stop offset=".2" stop-color="#f1d799" stop-opacity=".64" /><stop offset=".58" stop-color="#e7bf76" stop-opacity=".19" /><stop offset="1" stop-color="#e7bf76" stop-opacity="0" />
          </radialGradient>
          <linearGradient :id="uid + '-land'" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#416853" /><stop offset=".32" stop-color="#2b5146" /><stop offset="1" stop-color="#112d2c" />
          </linearGradient>
          <linearGradient :id="uid + '-river'" x1="0" y1="0" x2=".25" y2="1">
            <stop offset="0" stop-color="#8aa993" /><stop offset=".26" stop-color="#518b82" /><stop offset=".58" stop-color="#28616a" /><stop offset="1" stop-color="#133942" />
          </linearGradient>
          <radialGradient :id="uid + '-glow'" cx=".5" cy=".5" r=".5">
            <stop offset="0" stop-color="#ffeec4" stop-opacity=".95" /><stop offset=".2" stop-color="#ffca7b" stop-opacity=".67" /><stop offset=".49" stop-color="#ffad54" stop-opacity=".2" /><stop offset="1" stop-color="#ffab54" stop-opacity="0" />
          </radialGradient>
          <linearGradient :id="uid + '-warm'" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#ffd18e" /><stop offset="1" stop-color="#c67a40" />
          </linearGradient>
          <filter :id="uid + '-blur'" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="7" /></filter>
          <filter :id="uid + '-soft'" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="2.5" /></filter>
          <g :id="uid + '-pine'">
            <path d="M0 2 C-3 -10 -1 -27 0 -40 M0 -16 Q-12 -18 -24 -27 M0 -23 Q13 -25 26 -39 M0 -29 Q-10 -32 -14 -41" fill="none" stroke="#253a2e" stroke-width="2.6" stroke-linecap="round" />
            <path d="M-23 -27 Q-5 -27 0 -39 Q9 -29 26 -39 Q11 -30 7 -22 Q-1 -27 -15 -22 Z" fill="#183e36" />
            <path d="M-26 -15 Q-9 -17 -2 -24 Q6 -17 19 -19 Q8 -12 4 -7 Q-4 -11 -14 -7 Z" fill="#285745" />
            <path d="M-20 -2 Q-4 -5 2 -11 Q8 -4 22 -3 Q9 2 5 7 Q-4 2 -15 5 Z" fill="#35674b" />
          </g>
        </defs>
        <rect width="700" height="480" :fill="u('sky')" />
        <circle cx="498" cy="93" r="71" :fill="u('sun')" />
        <circle cx="498" cy="93" r="18" fill="#f7e3af" opacity=".8" />
        <path d="M0 234 L55 178 Q86 145 116 183 Q150 114 198 190 Q227 158 262 196 Q295 140 323 187 Q351 167 381 196 Q421 117 457 182 Q496 129 535 175 Q570 137 612 203 Q645 173 700 203 L700 330 L0 330 Z" fill="#5a817a" opacity=".58" />
        <path d="M0 260 L34 233 Q67 179 113 218 Q149 187 189 229 Q225 163 262 221 Q282 200 311 217 Q353 141 394 216 Q438 171 468 223 Q504 189 543 232 Q582 149 625 221 Q662 193 700 234 L700 355 L0 355 Z" fill="#315b57" />
        <path d="M0 260 L34 233 Q67 179 113 218 Q149 187 189 229 Q225 163 262 221 Q282 200 311 217 Q353 141 394 216 Q438 171 468 223 Q504 189 543 232 Q582 149 625 221 Q662 193 700 234" fill="none" stroke="#c4c5a1" stroke-width="2" opacity=".22" />
        <path d="M0 297 Q124 285 245 319 Q405 281 543 294 Q631 270 700 291 L700 480 L0 480 Z" :fill="u('land')" />
        <path d="M0 299 Q126 297 238 319 Q142 330 0 356 Z" fill="#68815b" opacity=".19" />
        <path d="M390 299 Q523 272 700 296 L700 373 Q570 336 398 366 Z" fill="#517157" opacity=".31" />
        <path d="M0 357 Q124 319 207 352 Q152 398 17 432 L0 437 Z" fill="#1a3e36" opacity=".56" />
        <path d="M700 329 Q551 300 439 370 Q567 381 700 438 Z" fill="#173832" opacity=".45" />
        <path d="M374 263 C366 286 330 296 311 310 C288 327 276 343 286 361 C296 382 333 388 330 411 C328 438 290 453 278 480 L356 480 C369 452 393 434 374 406 C354 378 317 370 321 348 C325 326 357 318 370 300 C382 284 384 273 382 263 Z" :fill="u('river')" />
        <path d="M374 263 C366 286 330 296 311 310 C288 327 276 343 286 361 C296 382 333 388 330 411 C328 438 290 453 278 480 M382 263 C384 273 382 284 370 300 C357 318 325 326 321 348 C317 370 354 378 374 406 C393 434 369 452 356 480" fill="none" stroke="#c8ddc7" stroke-width="1.7" opacity=".25" />
        <path d="M348 287 Q324 303 308 323 M310 392 Q331 398 344 418 M303 426 Q311 442 305 465" fill="none" stroke="#c1d8c1" stroke-width="1.1" opacity=".22" stroke-linecap="round" />
        <path d="M425 305 C449 301 459 278 478 270 C490 264 495 261 505 253" fill="none" stroke="#b09a74" stroke-width="2.2" stroke-dasharray="1 6" stroke-linecap="round" opacity=".8" />
        <g class="grove-road" fill="none" stroke="#e6cd89" stroke-linecap="round">
          <path d="M13 356 C51 338 76 321 112 303 C151 283 195 306 239 327" stroke-width="3" stroke-dasharray="1 9" opacity=".84" />
          <path d="M39 333 Q72 318 98 307 M143 298 Q177 302 206 315" stroke-width="1" opacity=".48" />
        </g>
        <g class="grove-mist" :filter="u('blur')" fill="#d7e7d8">
          <ellipse cx="62" cy="281" rx="58" ry="25" opacity=".49" />
          <ellipse cx="129" cy="279" rx="73" ry="33" opacity=".57" />
          <ellipse cx="110" cy="311" rx="77" ry="24" opacity=".55" />
          <ellipse cx="164" cy="306" rx="54" ry="19" opacity=".5" />
          <ellipse cx="177" cy="266" rx="36" ry="17" opacity=".4" />
          <ellipse cx="43" cy="314" rx="34" ry="15" opacity=".38" />
        </g>
        <use v-for="(transform, index) in fallbackPines" :key="index" :href="hash('pine')" :transform="transform" />
        <g fill="none" stroke="#81a577" stroke-width="1.35" stroke-linecap="round" opacity=".74">
          <path d="M552 267 Q555 239 546 217 M561 267 Q560 244 570 226 M569 268 Q573 247 578 231 M544 267 Q540 250 533 237" />
        </g>
        <g fill="#496e52" opacity=".84">
          <path d="M548 233 Q534 229 528 224 Q540 226 548 233 Z M552 225 Q565 220 571 220 Q561 227 552 225 Z M574 244 Q586 238 591 240 Q581 247 574 244 Z M541 246 Q530 245 525 247 Q533 250 541 246 Z" />
        </g>
        <g transform="translate(334 315)" class="flat-bridge">
          <path d="M-107 16 L-98 16 L-97 31 L-108 34 Z M109 16 L99 16 L99 32 L111 34 Z" fill="#707764" />
          <g class="bridge-broken">
            <path d="M-98 19 Q-78 1 -54 -8 L-44 -4 L-48 4 L-58 2 Q-72 8 -89 29 Z" fill="#805a38" stroke="#36281f" stroke-width="1.5" />
            <path d="M98 19 Q78 1 54 -8 L44 -4 L48 4 L58 2 Q72 8 89 29 Z" fill="#805a38" stroke="#36281f" stroke-width="1.5" />
            <path d="M-98 13 Q-77 -4 -54 -12 M98 13 Q77 -4 54 -12" fill="none" stroke="#32251d" stroke-width="2" />
            <path d="M-49 -2 L-27 1 M45 -4 L29 -1" stroke="#b68b55" stroke-width="1.4" stroke-linecap="round" />
            <path d="M-43 1 C-29 -13 -18 14 0 -10 C13 -29 24 3 37 -5 C45 -12 49 -20 55 -24 M-30 7 C-9 -8 7 16 22 -12 C36 -35 50 -5 72 -16 M-12 -6 C8 -1 12 10 30 13 C43 15 57 12 73 20" fill="none" stroke="#15291f" stroke-width="4.5" stroke-linecap="round" />
            <path d="M-24 -5 Q-32 -15 -24 -14 Q-17 -12 -24 -5 M22 5 Q33 -5 29 -11 Q20 -9 22 5 M50 -18 Q46 -27 54 -29 Q56 -22 50 -18" fill="#1a3023" stroke="#0f211a" stroke-width="1.4" />
          </g>
          <g class="bridge-restored">
            <path d="M-98 19 Q-56 -11 0 -12 Q56 -11 98 19 L88 28 Q45 0 0 0 Q-45 0 -88 28 Z" fill="#c1925c" stroke="#563a27" stroke-width="1.6" />
            <path d="M-92 26 Q-48 -1 0 -1 Q48 -1 92 26 M-84 19 Q-45 -7 0 -7 Q45 -7 84 19 M-92 10 Q-50 -18 0 -18 Q50 -18 92 10" fill="none" stroke="#8d603d" stroke-width="1" opacity=".86" />
            <path d="M-91 4 Q-48 -23 0 -24 Q48 -23 91 4 M-91 4 V-11 M-61 -10 V-20 M-30 -19 V-28 M0 -24 V-34 M30 -19 V-28 M61 -10 V-20 M91 4 V-11" fill="none" stroke="#d0aa6e" stroke-width="2.2" stroke-linecap="round" />
            <path d="M-91 4 Q-48 -23 0 -24 Q48 -23 91 4 M-61 -17 Q-31 -31 0 -31 Q31 -31 61 -17" fill="none" stroke="#edd29a" stroke-width="1.2" />
          </g>
          <g class="bridge-lantern">
            <circle cx="76" cy="-28" r="25" :fill="u('glow')" />
            <path d="M78 -9 V-19 M70 -18 H84" fill="none" stroke="#5e3d22" stroke-width="2.4" />
            <ellipse cx="78" cy="-28" rx="6.6" ry="8.8" fill="#ffcf7c" stroke="#8a4a21" stroke-width="1.3" />
            <path d="M78 -20 V-12" stroke="#9f4130" stroke-width="1.6" />
          </g>
        </g>
        <g transform="translate(464 170)" class="flat-shrine">
          <ellipse class="shrine-aura" cx="47" cy="68" rx="79" ry="71" :fill="u('glow')" />
          <path d="M10 107 H89 L80 114 H18 Z" fill="#a39d7f" opacity=".8" />
          <path d="M20 98 H76 V56 H20 Z" fill="#463e32" stroke="#302b25" stroke-width="1.3" />
          <rect x="28" y="63" width="38" height="33" fill="#222722" stroke="#6d4a32" stroke-width="1.4" />
          <rect class="shrine-lit" x="28" y="63" width="38" height="33" :fill="u('warm')" />
          <path d="M31 63 V96 M39 63 V96 M47 63 V96 M55 63 V96 M63 63 V96 M28 73 H66 M28 83 H66" fill="none" stroke="#573b29" stroke-width="2.3" opacity=".9" />
          <path d="M18 55 H26 V97 H18 Z M70 55 H78 V97 H70 Z M23 56 H71 V61 H23 Z" fill="#805033" stroke="#443025" stroke-width="1" />
          <path d="M0 55 Q25 50 45 20 Q57 49 91 55 L86 61 Q66 62 45 62 Q22 62 7 61 Z" fill="#406761" stroke="#b6b086" stroke-width="1.2" />
          <path d="M8 55 Q28 42 45 26 M82 55 Q63 42 45 26 M12 58 H80 M24 54 H70 M35 44 H58 M42 35 H51" fill="none" stroke="#9aab97" stroke-width="1" opacity=".57" />
          <path d="M0 55 Q-5 49 -3 41 M91 55 Q98 48 97 41 M45 20 V12" fill="none" stroke="#c9ac71" stroke-width="2.4" stroke-linecap="round" />
          <circle cx="45" cy="10" r="3.2" fill="#d7b672" />
          <g class="shrine-lamp-halo" :fill="u('glow')"><circle cx="27" cy="70" r="21" /><circle cx="68" cy="70" r="18" /></g>
          <g fill="none" stroke="#a48756" stroke-width="1.1"><path d="M27 62 V67 M68 62 V67" /></g>
          <g class="shrine-lamps" stroke="#bd9c5a" stroke-width="1.2">
            <ellipse cx="27" cy="71.5" rx="4.8" ry="6" fill="#473126" /><ellipse cx="68" cy="71.5" rx="4.2" ry="5.4" fill="#473126" />
          </g>
          <path d="M90 89 C100 88 103 81 107 82 L107 97 C101 99 98 105 90 107 Z" fill="#8d8c74" opacity=".86" />
          <ellipse cx="97" cy="92" rx="10" ry="3.8" fill="#1e3938" stroke="#b0a98a" stroke-width="1.8" />
        </g>
        <g fill="#ffe1a0" class="flat-motes">
          <circle cx="97" cy="281" r="1.6" /><circle cx="148" cy="296" r="1.1" /><circle cx="188" cy="276" r="1.25" /><circle cx="58" cy="312" r="1.15" /><circle cx="292" cy="382" r="1.2" /><circle cx="365" cy="426" r="1.35" /><circle cx="605" cy="280" r="1" /><circle cx="237" cy="218" r=".85" />
        </g>
        <g class="grove-fireflies" fill="#d2f8c9"><circle cx="45" cy="320" r="1.6" /><circle cx="83" cy="306" r="1.25" /><circle cx="134" cy="283" r="1.7" /><circle cx="163" cy="311" r="1.15" /><circle cx="203" cy="300" r="1.3" /><circle cx="219" cy="318" r="1.1" /></g>
        <rect width="700" height="480" fill="#bfc7a5" opacity=".035" />
      </svg>
    </div>
    <div class="atlas-shade" aria-hidden="true"></div>
    <div class="atlas-grain" aria-hidden="true"></div>
    <div class="atlas-cartouche" aria-hidden="true">
      <span class="cartouche-rule"></span>
      <div><span class="cartouche-name">{{ copy.title }}</span><span class="cartouche-sub">{{ copy.small }}</span></div>
    </div>
    <button v-for="id in landmarks" :key="id" type="button" class="landmark-button" :class="{ selected: props.selected === id }" :data-landmark="id" :data-revealed="isRevealed(id)" :aria-pressed="props.selected === id" :aria-label="ariaFor(id)" :style="styleFor(id)" @click="select(id)">
      <span class="landmark-bead" aria-hidden="true"></span><span>{{ copy.names[id] }}</span>
    </button>
    <p class="sr-only" role="status">{{ mode === 'fallback' ? copy.fallback : '' }}</p>
  </div>
</template>

<style scoped>
.qingwu-map {
  container-type: size; position: relative; display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden; isolation: isolate;
  color: #f2e8d0; background: radial-gradient(ellipse 72% 56% at 72% 21%, rgba(223, 192, 128, .38), transparent 64%), radial-gradient(ellipse 120% 88% at 50% 90%, #1c4341 0%, #102a2d 52%, #0a191e 100%);
  font-family: 'Noto Serif SC', 'Songti SC', 'SimSun', Georgia, serif; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
.qingwu-canvas { position: absolute; inset: 0; z-index: 1; display: block; width: 100%; height: 100%; outline: none; cursor: default; }
.has-target .qingwu-canvas { cursor: pointer; }
.qingwu-flat { position: absolute; inset: 0; z-index: 1; overflow: hidden; }
.flat-scroll { display: block; width: 100%; height: 100%; }
.atlas-shade { position: absolute; inset: 0; z-index: 2; pointer-events: none; background: radial-gradient(ellipse 68% 66% at 52% 56%, transparent 58%, rgba(4, 13, 17, .35) 100%), linear-gradient(180deg, rgba(5, 15, 19, .22), transparent 20%, transparent 81%, rgba(4, 13, 16, .3)); }
.atlas-grain { position: absolute; inset: 0; z-index: 3; pointer-events: none; opacity: .22; mix-blend-mode: soft-light; background-image: radial-gradient(rgba(255, 241, 209, .3) .5px, transparent .75px), radial-gradient(rgba(0, 0, 0, .3) .45px, transparent .75px); background-size: 7px 7px, 11px 11px; background-position: 0 0, 3px 5px; }
.atlas-cartouche { position: absolute; left: clamp(13px, 2.3cqw, 22px); top: clamp(11px, 2.1cqw, 20px); z-index: 4; display: flex; align-items: flex-start; gap: .57em; pointer-events: none; text-shadow: 0 2px 10px rgba(2, 12, 15, .88), 0 0 22px rgba(3, 14, 17, .62); }
.cartouche-rule { display: block; flex: none; width: 1px; height: 2.85em; background: linear-gradient(to bottom, #f3d590, rgba(243, 213, 144, .12)); box-shadow: 0 0 6px rgba(240, 195, 111, .3); }
.cartouche-name { display: block; font-size: 19px; font-size: clamp(16px, 3.15cqw, 23px); font-weight: 600; letter-spacing: .18em; line-height: 1.1; color: #f2e8c9; }
.cartouche-sub { display: block; margin-top: .42em; font-family: Georgia, 'Times New Roman', serif; font-size: 8px; font-size: clamp(7px, 1.05cqw, 9px); letter-spacing: .19em; line-height: 1.2; color: #d8c69c; opacity: .8; }
.landmark-button { position: absolute; z-index: 5; display: inline-flex; align-items: center; gap: .5em; margin: 0; padding: .39em .72em .41em .64em; border: 1px solid rgba(186, 198, 174, .4); border-radius: 2px; background: linear-gradient(180deg, rgba(19, 39, 38, .92), rgba(7, 24, 26, .9)); color: #d5dccb; font: inherit; font-size: 12px; font-size: clamp(11px, 1.8cqw, 13.5px); line-height: 1.1; letter-spacing: .065em; white-space: nowrap; cursor: pointer; opacity: 0; transition: opacity .2s ease, border-color .25s ease, background .25s ease, box-shadow .25s ease, color .25s ease; -webkit-backdrop-filter: blur(5px); backdrop-filter: blur(5px); box-shadow: 0 5px 16px rgba(2, 12, 15, .38), inset 0 0 0 1px rgba(255, 235, 186, .035); }
.is-ready .landmark-button { opacity: 1; }
.landmark-button[data-revealed='true'] { color: #fff0ca; border-color: rgba(234, 198, 124, .76); background: linear-gradient(180deg, rgba(32, 52, 41, .95), rgba(11, 31, 30, .93)); box-shadow: 0 5px 16px rgba(2, 12, 15, .38), 0 0 18px rgba(232, 185, 100, .12), inset 0 0 0 1px rgba(255, 230, 163, .065); }
.landmark-button.selected { color: #fff7df; border-color: #f1d394; background: linear-gradient(180deg, rgba(77, 78, 52, .97), rgba(26, 44, 34, .96)); box-shadow: 0 0 0 1px rgba(242, 208, 144, .28), 0 0 27px rgba(245, 193, 98, .28), 0 6px 20px rgba(0, 0, 0, .4); }
.landmark-button:focus-visible { outline: 2px solid #ffe5ad; outline-offset: 3px; }
.landmark-button::after { content: ''; position: absolute; left: 50%; top: 100%; width: 1px; height: 9px; pointer-events: none; background: linear-gradient(to bottom, rgba(202, 193, 162, .72), rgba(202, 193, 162, 0)); }
.landmark-button[data-revealed='true']::after { background: linear-gradient(to bottom, rgba(255, 222, 157, .92), rgba(255, 222, 157, 0)); }
.landmark-button.selected::after { background: linear-gradient(to bottom, #ffe5ad, rgba(255, 229, 173, 0)); }
.landmark-bead { display: block; flex: none; width: .5em; height: .5em; border: 1px solid rgba(240, 209, 151, .7); transform: rotate(45deg); background: transparent; box-shadow: inset 0 0 0 1px rgba(6, 17, 18, .3); transition: background .35s ease, border-color .35s ease, box-shadow .35s ease; }
.landmark-button[data-revealed='true'] .landmark-bead { background: #f3ce8b; border-color: #ffe5b0; box-shadow: 0 0 8px rgba(255, 205, 126, .7); }
.landmark-button.selected .landmark-bead { background: #fff2cd; border-color: #fff2cd; box-shadow: 0 0 11px rgba(255, 222, 151, .9); }
@media (hover: hover) { .landmark-button:hover { border-color: rgba(244, 220, 164, .93); color: #fff4d5; } .landmark-button.selected:hover { border-color: #ffe2a4; } }
.bridge-restored, .bridge-broken, .bridge-lantern, .grove-road, .grove-fireflies, .grove-mist, .shrine-lit, .shrine-aura, .shrine-lamp-halo { transition: opacity .62s ease; }
.bridge-restored { opacity: 0; } .is-bridge .bridge-restored { opacity: 1; } .is-bridge .bridge-broken { opacity: 0; }
.bridge-lantern { opacity: 0; } .is-bridge .bridge-lantern { opacity: 1; }
.shrine-lit { opacity: .03; } .is-shrine .shrine-lit { opacity: .95; }
.shrine-aura { opacity: .04; } .is-shrine .shrine-aura { opacity: .88; }
.shrine-lamp-halo { opacity: .04; } .is-shrine .shrine-lamp-halo { opacity: .88; }
.shrine-lamps ellipse { fill: #473126; transition: fill .62s ease; } .is-shrine .shrine-lamps ellipse { fill: #ffd17c; }
.grove-mist { opacity: 1; } .is-mist .grove-mist { opacity: .055; }
.grove-road { opacity: 0; } .is-mist .grove-road { opacity: 1; }
.grove-fireflies { opacity: 0; } .is-mist .grove-fireflies { opacity: .95; }
.sr-only { position: absolute !important; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 420px) { .landmark-button { letter-spacing: .035em; padding: .4em .58em .42em .52em; gap: .43em; } .cartouche-name { letter-spacing: .13em; } .cartouche-sub { letter-spacing: .12em; } }
@media (prefers-reduced-motion: reduce) { .landmark-button, .landmark-bead, .bridge-restored, .bridge-broken, .bridge-lantern, .grove-road, .grove-fireflies, .grove-mist, .shrine-lit, .shrine-aura, .shrine-lamp-halo, .shrine-lamps ellipse { transition: none !important; } }
</style>

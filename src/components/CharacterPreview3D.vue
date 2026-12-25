<script setup lang="ts">
import { t } from '../data/i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { appearanceOf } from '../data/appearance'
import { dressActor } from '../scene/actor-rig'
import { GENDER_CODE } from '../data/backendZh'

const props = defineProps<{ name: string; gender: string }>()
const host = ref<HTMLElement>()
const available = ref(false)
const failed = ref(false)
const ready = computed(() => !!props.name && !!props.gender)

// This is a local illustration. It does not predict spirit roots, equipment or stats.
const look = computed(() => {
  const result = appearanceOf(props.name)
  const raw = props.gender.trim()
  const gender = GENDER_CODE[raw] ?? raw.toLowerCase()
  const female = ['female', 'woman'].includes(gender)
  const male = ['male', 'man'].includes(gender)
  return {
    ...result,
    gender: (female ? 'Female' : male ? 'Male' : result.gender) as 'Female' | 'Male',
    hairBun: female || (!male && result.hairBun),
  }
})

let renderer: THREE.WebGLRenderer | undefined
let observer: ResizeObserver | undefined
let scene: THREE.Scene | undefined
let camera: THREE.PerspectiveCamera | undefined
let actor: THREE.Group | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let disposed = false

function removeActor() {
  if (!actor) return
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  actor.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return
    geometries.add(node.geometry)
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) materials.add(m)
  })
  actor.removeFromParent()
  // dressActor creates all of these meshes and materials for this preview.
  for (const g of geometries) if (!g.userData.shared) g.dispose()
  for (const m of materials) if (!m.userData.shared) m.dispose()
  actor = undefined
}

function draw() {
  const el = host.value
  if (!renderer || !scene || !camera || !el || disposed || !ready.value) return
  const width = Math.max(1, el.clientWidth)
  const height = Math.max(1, el.clientHeight)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  // Keep the whole figure in view in either a narrow side column or a wide mobile card.
  const aspect = Math.min(camera.aspect, 0.72)
  const distance = 1.05 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.72 / aspect
  camera.position.set(distance * 0.16, 1.03, distance)
  camera.lookAt(0, 0.94, 0)
  camera.updateProjectionMatrix()
  renderer.render(scene, camera)
  available.value = true
}

function init() {
  if (renderer || !host.value) return
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.setClearColor(0, 0)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  renderer.domElement.setAttribute('aria-hidden', 'true')
  renderer.domElement.addEventListener('webglcontextlost', contextLost)
  renderer.domElement.addEventListener('webglcontextrestored', contextRestored)
  host.value.appendChild(renderer.domElement)
  scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xd6edff, 0x5a4b3a, 2))
  for (const [color, strength, x, y, z] of [
    [0xffe5ce, 3.4, 1.5, 2.7, 3],
    [0xb1dbff, 1.3, -2, 1.5, 1.5],
    [0xffbc6b, 4, 1, 2.3, -2],
  ]) {
    const light = new THREE.DirectionalLight(color, strength)
    light.position.set(x, y, z)
    scene.add(light)
  }
  camera = new THREE.PerspectiveCamera(28, 1, 0.1, 25)
}

function rebuild() {
  if (disposed || !host.value) return
  available.value = false
  removeActor()
  if (!ready.value) return
  try {
    init()
    // The same procedural figure used in the hall. It needs no downloaded model.
    const source = new THREE.Group()
    source.name = 'creation-preview'
    const figure = dressActor(source, props.name, look.value)
    actor = figure.group
    actor.rotation.y = Math.PI + 0.18
    figure.update(0)
    const eyes = actor.getObjectByName('M_eyes')
    if (eyes) eyes.scale.y = 1
    scene!.add(actor)
    failed.value = false
    draw()
  } catch {
    failed.value = true
    removeActor()
  }
}

function contextLost(event: Event) {
  event.preventDefault()
  available.value = false
  failed.value = true
}
function contextRestored() { rebuild() }

watch(() => [props.name, props.gender], () => {
  available.value = false
  clearTimeout(timer)
  // Render only when the choices or size change, with no extra animation loop.
  timer = setTimeout(rebuild, 120)
})
onMounted(() => {
  observer = new ResizeObserver(() => {
    if (!ready.value || failed.value) return
    try { draw() } catch { available.value = false; failed.value = true }
  })
  if (host.value) observer.observe(host.value)
  rebuild()
})
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(timer)
  observer?.disconnect()
  removeActor()
  renderer?.domElement.removeEventListener('webglcontextlost', contextLost)
  renderer?.domElement.removeEventListener('webglcontextrestored', contextRestored)
  renderer?.dispose()
  renderer?.forceContextLoss()
  renderer?.domElement.remove()
  scene?.clear()
})
</script>

<template>
  <figure class="preview" data-character-preview :data-preview-state="failed ? 'unavailable' : !ready ? 'empty' : available ? 'ready' : 'loading'">
    <div class="preview-stage">
      <div ref="host" class="canvas-host" :class="{ visible: available && ready && !failed }" role="img" :aria-label="t('Appearance preview for {name}').replace('{name}', name || t('your cultivator'))" />
      <p v-if="!ready" class="placeholder">{{ t('Enter a name and choose a gender to see your cultivator.') }}</p>
      <p v-else-if="failed" class="placeholder">{{ t('The 3D preview is unavailable. You can still submit your choices.') }}</p>
      <p v-else-if="!available" class="placeholder">{{ t('Preparing preview…') }}</p>
    </div>
    <figcaption>
      <strong>{{ name || t('Your cultivator') }}</strong>
      <span>{{ t('This device generates the preview from your name and gender. It doesn’t show your actual gear or abilities.') }}</span>
    </figcaption>
  </figure>
</template>

<style scoped>
.preview { display: grid; grid-template-columns: minmax(105px, .6fr) minmax(0, 1fr); align-items: center; gap: 12px; margin: 0; border: 1px solid rgba(143, 160, 168, .17); border-radius: 10px; overflow: hidden; min-width: 0; background: radial-gradient(ellipse at 35% 60%, rgba(83, 126, 112, .15), transparent 70%); }
.preview-stage { position: relative; height: 192px; min-width: 0; background: radial-gradient(ellipse at 50% 90%, rgba(216, 171, 90, .1), transparent 55%); }
.canvas-host { width: 100%; height: 100%; opacity: 0; }
.canvas-host.visible { opacity: 1; }
.canvas-host :deep(canvas) { display: block; width: 100%; height: 100%; }
.placeholder { position: absolute; inset: 0; display: grid; place-content: center; margin: 0; padding: 12px; color: #9cafb1; text-align: center; font-size: 12px; line-height: 1.5; }
figcaption { display: grid; gap: 7px; padding: 12px 12px 12px 0; overflow-wrap: anywhere; }
figcaption strong { color: var(--ink-paper); font-size: 15px; font-weight: 500; }
figcaption span { color: #9cafb1; font-size: 11px; line-height: 1.5; }
@container (min-width: 565px) {
  .preview { display: flex; flex-direction: column; gap: 0; justify-content: center; align-items: stretch; }
  .preview-stage { height: 300px; }
  figcaption { padding: 0 12px 12px; text-align: center; }
}
@media (max-width: 380px) {
  .preview { gap: 3px; grid-template-columns: minmax(95px, .8fr) minmax(0, 1fr); }
}
</style>
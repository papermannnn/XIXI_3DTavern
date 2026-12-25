<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../data/i18n'
import { fetchEcosystemFeatured, fetchEcosystemPage, type EcosystemPage } from '../api/ecosystem'
import { isLive } from '../data/tavern-store'

const emit = defineEmits<{ close: [] }>()
const page = ref<EcosystemPage | null>(null)
const featuredFallback = ref<Awaited<ReturnType<typeof fetchEcosystemFeatured>> | null>(null)
const errorText = ref('')
const loading = ref(true)
const refreshing = ref(false)
let disposed = false
let pollInFlight = false
let pollTimer: number | undefined

const featuredRows = computed(() => page.value?.featured.length ? page.value.featured : (featuredFallback.value ?? []))
const stateKind = computed(() => {
  if (!page.value) return 'loading'
  if (!page.value.enabled) return 'disabled'
  if (page.value.degraded) return 'degraded'
  return 'ready'
})
const copy = computed(() => page.value?.copy ?? null)
const empty = computed(() => page.value?.empty ?? null)

const sectionLabels = {
  generation: 'Generation archive',
  regions: 'Regions',
  bosses: 'Boss & world figures',
  traces: 'Returning traces',
  featured: 'Featured rotation',
  featuredRegion: 'Featured region',
  refresh: 'Refresh archive',
}

function msgOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function load(quiet = false) {
  if (disposed || !isLive.value) return
  if (pollInFlight && quiet) return
  pollInFlight = true
  refreshing.value = true
  try {
    const next = await fetchEcosystemPage()
    if (disposed) return
    page.value = next
    featuredFallback.value = null
    errorText.value = ''
    if (next.enabled && !next.degraded && !next.featured.length) {
      try {
        const rows = await fetchEcosystemFeatured()
        if (!disposed) featuredFallback.value = rows
      } catch {
        // Keep the page's own empty.featured copy when the optional fallback fails.
      }
    }
  } catch (error) {
    if (!disposed && (!quiet || !page.value)) errorText.value = msgOf(error)
  } finally {
    pollInFlight = false
    if (!disposed) {
      refreshing.value = false
      loading.value = false
    }
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close')
}
function onVisibility() {
  if (document.visibilityState === 'visible' && isLive.value) void load(true)
}

onMounted(() => {
  if (document.pointerLockElement) document.exitPointerLock()
  void load()
  pollTimer = window.setInterval(() => {
    if (document.visibilityState !== 'hidden' && isLive.value) void load(true)
  }, 15_000)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  disposed = true
  if (pollTimer !== undefined) window.clearInterval(pollTimer)
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="eco-overlay" @click.self="emit('close')">
      <section class="eco-dialog panel" data-ecosystem-panel :data-state="stateKind" role="dialog" aria-modal="true" :aria-label="copy?.title ?? t('Generation archive')">
        <header class="eco-head">
          <div>
            <p class="eyebrow">{{ t('Read-only archive') }}</p>
            <h2>{{ copy?.title ?? t('Generation archive') }}</h2>
            <p v-if="copy?.subtitle" class="eco-subtitle" data-server-content="subtitle">{{ copy.subtitle }}</p>
          </div>
          <button type="button" class="icon-btn" data-action="close-ecosystem" :aria-label="t('Close')" @click="emit('close')">✕</button>
        </header>

        <div class="eco-body">
          <div v-if="loading" class="eco-state" data-eco-state="loading">{{ t('Reading the generation archive…') }}</div>
          <div v-else-if="!isLive" class="eco-state" data-eco-state="offline">{{ t('Sign in with a live connection to read the archive.') }}</div>
          <div v-else-if="errorText && !page" class="eco-error" data-eco-state="error" role="alert">
            <p class="server-text">{{ errorText }}</p>
            <button type="button" class="eco-btn" data-action="ecosystem-retry" @click="load()">{{ t('Retry') }}</button>
          </div>
          <template v-else-if="page && copy && empty">
            <div class="toolbar">
              <button type="button" class="eco-btn" data-action="ecosystem-refresh" :disabled="refreshing" @click="load()">{{ t(sectionLabels.refresh) }}</button>
              <span v-if="copy.rotation_label" class="micro">{{ copy.rotation_label }}: {{ page.rotation.next_rotation_at }} · {{ page.rotation.period }}</span>
            </div>

            <div v-if="errorText" class="eco-error compact" role="status">{{ errorText }}</div>
            <div v-if="stateKind === 'disabled'" class="eco-banner" data-server-content="disabled_hint">{{ copy.disabled_hint }}</div>
            <div v-else-if="stateKind === 'degraded'" class="eco-banner degraded" data-server-content="unavailable_hint">{{ copy.unavailable_hint }}</div>

            <template v-else>
              <section class="eco-card" data-section="ecosystem-generation">
                <h3>{{ t(sectionLabels.generation) }}</h3>
                <p v-if="!page.generation" class="server-copy" data-server-empty="generation">{{ empty.generation }}</p>
                <template v-else>
                  <p class="eco-title-line"><strong>{{ page.generation.label }}</strong><span v-if="page.generation.stage" class="pill">{{ page.generation.stage }}</span></p>
                  <p class="server-copy" data-server-content="generation.theme">{{ page.generation.theme }}</p>
                  <p v-if="page.generation.stage_progress" class="micro">{{ page.generation.stage_progress.completed }} / {{ page.generation.stage_progress.total }} · {{ page.generation.stage_progress.percent }}%</p>
                  <p v-if="page.generation.status_summary" class="server-copy" data-server-content="generation.status_summary">{{ page.generation.status_summary }}</p>
                  <ul v-if="page.generation.impacts.length" class="eco-list">
                    <li v-for="impact in page.generation.impacts" :key="impact.key" class="eco-row" :data-impact-tone="impact.tone">
                      <span class="pill">{{ impact.tone_label }}</span>
                      <strong>{{ impact.label }}</strong>
                      <p class="server-copy">{{ impact.description }}</p>
                    </li>
                  </ul>
                </template>
              </section>

              <section class="eco-card" data-section="ecosystem-regions">
                <h3>{{ t(sectionLabels.regions) }}</h3>
                <p v-if="!page.regions.length" class="server-copy" data-server-empty="regions">{{ empty.regions }}</p>
                <ul v-else class="eco-list">
                  <li v-for="region in page.regions" :key="region.key" class="eco-row" :data-region-key="region.key">
                    <div class="row-between"><strong>{{ region.name }}</strong><span class="pill">{{ region.risk_label }}</span></div>
                    <p class="server-copy">{{ region.identity_line }}</p>
                    <p class="micro">{{ t('Recent visits') }}: {{ region.activity_count }}<span v-if="region.featured"> · {{ t(sectionLabels.featuredRegion) }}</span></p>
                  </li>
                </ul>
              </section>

              <section class="eco-card" data-section="ecosystem-bosses">
                <h3>{{ t(sectionLabels.bosses) }}</h3>
                <p v-if="!page.bosses.length" class="server-copy" data-server-empty="bosses">{{ empty.bosses }}</p>
                <ul v-else class="eco-list">
                  <li v-for="boss in page.bosses" :key="boss.key" class="eco-row" :data-actor-key="boss.key">
                    <div class="row-between"><strong>{{ boss.name }}</strong><span class="pill">{{ boss.state_label }}</span></div>
                    <p class="server-copy">{{ boss.visible_note }}</p>
                    <p v-if="boss.last_interaction" class="micro">{{ boss.last_interaction }}</p>
                  </li>
                </ul>
              </section>

              <section class="eco-card" data-section="ecosystem-traces">
                <h3>{{ t(sectionLabels.traces) }}</h3>
                <p class="micro">{{ t('Only completed public journeys are recorded; private encounters are not shown.') }}</p>
                <p v-if="!page.traces.length" class="server-copy" data-server-empty="traces">{{ empty.traces }}</p>
                <ul v-else class="eco-list">
                  <li v-for="(trace, index) in page.traces" :key="index" class="eco-row">
                    <div class="row-between"><strong>{{ trace.adventurer_name || '—' }}</strong><span v-if="trace.outcome_label" class="pill">{{ trace.outcome_label }}</span></div>
                    <p v-if="trace.target_dungeon" class="server-copy">{{ trace.target_dungeon }}</p>
                    <p v-if="trace.created_at" class="micro">{{ trace.created_at }}</p>
                  </li>
                </ul>
              </section>

              <section class="eco-card" data-section="ecosystem-featured">
                <h3>{{ t(sectionLabels.featured) }}</h3>
                <p v-if="!featuredRows.length" class="server-copy" data-server-empty="featured">{{ empty.featured }}</p>
                <ul v-else class="eco-list">
                  <li v-for="item in featuredRows" :key="item.key" class="eco-row">
                    <div class="row-between"><span class="pill">{{ item.category_label }}</span><strong>{{ item.label }}</strong></div>
                    <p class="server-copy">{{ item.reason }}</p>
                  </li>
                </ul>
              </section>
            </template>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.eco-overlay { position: fixed; inset: 0; z-index: 1690; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4, 8, 11, .68); }
.eco-dialog { width: min(620px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 80px rgba(0, 0, 0, .65); }
.eco-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 16px 18px 8px; flex: none; }
.eco-head h2 { margin: 0; font-size: 19px; font-weight: 500; color: var(--ink-gold); letter-spacing: .04em; overflow-wrap: anywhere; }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: .14em; color: var(--ink-muted); text-transform: uppercase; }
.eco-subtitle { margin: 5px 0 0; font-size: 12px; color: var(--ink-paper); line-height: 1.55; overflow-wrap: anywhere; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 16px; padding: 4px 6px; }
.eco-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 2px 18px 18px; overflow-wrap: anywhere; }
.eco-state { padding: 28px 8px; text-align: center; color: var(--ink-muted); font-size: 13px; }
.eco-error { padding: 10px 12px; border: 1px solid rgba(192, 86, 63, .55); border-radius: 8px; color: #f0b8a8; font-size: 12px; line-height: 1.55; }
.eco-error.compact { margin: 8px 0; }
.server-text { margin: 0 0 10px; overflow-wrap: anywhere; }
.eco-banner { margin: 10px 0; padding: 12px; border-left: 2px solid var(--ink-gold); background: rgba(216, 171, 90, .08); color: var(--ink-paper); font-size: 13px; line-height: 1.65; }
.eco-banner.degraded { border-left-color: var(--ink-blood); background: rgba(192, 86, 63, .1); }
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0 10px; }
.eco-btn { min-height: 36px; padding: 6px 12px; border: 1px solid rgba(216, 171, 90, .4); border-radius: 7px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 12px; }
.eco-btn:disabled { opacity: .5; }
.micro { font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; }
.eco-card { margin: 10px 0; padding: 12px; border: 1px solid rgba(216, 171, 90, .22); border-radius: 10px; background: rgba(10, 15, 19, .42); }
.eco-card h3 { margin: 0 0 7px; font-size: 13px; font-weight: 500; color: var(--ink-gold); letter-spacing: .06em; }
.eco-title-line { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; margin: 0 0 5px; font-size: 15px; color: var(--ink-paper); }
.server-copy { margin: 5px 0; font-size: 12px; line-height: 1.65; color: rgba(232, 226, 212, .88); overflow-wrap: anywhere; }
.pill { font-size: 10px; color: var(--ink-gold); border: 1px solid rgba(216, 171, 90, .3); border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.eco-list { list-style: none; margin: 7px 0 0; padding: 0; display: grid; gap: 7px; }
.eco-row { padding: 8px 9px; border: 1px solid rgba(143, 160, 168, .16); border-radius: 8px; background: rgba(10, 15, 19, .35); font-size: 12px; }
.eco-row strong { font-weight: 500; color: var(--ink-paper); overflow-wrap: anywhere; }
.row-between { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
@media (max-width: 720px) {
  .eco-overlay { padding: 8px; align-items: stretch; }
  .eco-dialog { max-height: calc(100vh - 16px); border-radius: 12px; }
  .eco-head { padding: 12px 13px 8px; }
  .eco-head h2 { font-size: 17px; }
  .eco-body { padding: 2px 12px 14px; }
}
</style>

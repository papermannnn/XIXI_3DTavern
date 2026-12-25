<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../data/i18n'
import type { AmbienceAnchor } from '../types'
import { AMBIENCE_ANCHORS, AMBIENT_CATS } from '../data/anchors'
import { seats } from '../data/tavern-store'

const props = defineProps<{ anchor: AmbienceAnchor }>()
const emit = defineEmits<{ close: [] }>()

const relatedSeats = computed(() => {
  if (props.anchor.key === 'bar') return seats.filter((s) => s.zone === 'bar')
  if (props.anchor.key === 'tables') return seats.filter((s) => s.zone === 'table')
  return []
})

const catsHere = computed(() => AMBIENT_CATS.filter((c) => c.surface === props.anchor.surface))

const NOTES: Record<string, string[]> = {
  bar: [
    'Ordering a drink is pure flavour — no stat effects — but it really costs coins through the currency service.',
    'The drinking flavour text is drawn from a static pool; no AI call, zero tokens.',
  ],
  hearth: ['The fire and lanterns are 3D-only dressing; the backend has no lighting or weather state.'],
  tables: ['Two pair tables and two round tables: 12 seats, grouped by table_key.'],
  door: ['The doorway. The backend has no "player zone" field; position is implied by status and the seat table.'],
  board: ['Commissions live in a separate 2D panel in the real system; 3D only moves the entrance into the scene.'],
  stairs: ['A cord across the first step keeps guests downstairs. Warm light spills through the shutters above.'],
  window: ['Expedition logs are a paged list in the real system; here it is just a clickable corner.'],
}

const note = computed(() => NOTES[props.anchor.key] ?? [])
const index = computed(() => AMBIENCE_ANCHORS.findIndex((a) => a.key === props.anchor.key) + 1)
const eyebrow = computed(() => index.value > 0 ? t('Anchor {i} / {total}').replace('{i}', String(index.value)).replace('{total}', String(AMBIENCE_ANCHORS.length)) : t('Dormitory room'))
</script>

<template>
  <aside class="anchor-panel panel">
    <header class="head">
      <div>
        <p class="eyebrow">{{ eyebrow }}</p>
        <h2>{{ t(anchor.label) }}</h2>
      </div>
      <button class="icon-btn" @click="emit('close')" aria-label="Close">✕</button>
    </header>

    <p class="hint">{{ t(anchor.hint) }}</p>

    <div class="meta">
      <span>{{ t('Surface') }}</span>
      <code>{{ anchor.surface }}</code>
    </div>

    <div v-if="relatedSeats.length" class="stat">
      <span>{{ t('Related seats') }}</span>
      <strong>{{ relatedSeats.filter((s) => s.adventurer).length }} / {{ relatedSeats.length }}</strong>
    </div>

    <div v-if="catsHere.length" class="cats">
      <p class="sub-title">{{ t('May appear here') }}</p>
      <div v-for="c in catsHere" :key="c.key" class="cat-line">
        <span>🐈</span>
        <div>
          <strong>{{ t(c.name) }} · {{ t(c.breed) }}</strong>
          <small>{{ t(c.short_intro) }}</small>
        </div>
      </div>
    </div>

    <ul class="notes">
      <li v-for="n in note" :key="n">{{ t(n) }}</li>
    </ul>
  </aside>
</template>

<style scoped>
.anchor-panel {
  position: absolute;
  top: 78px;
  right: 22px;
  width: min(340px, calc(100vw - 32px));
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

.hint {
  margin: 14px 0 12px;
  font-size: 12.5px;
  line-height: 1.8;
  color: rgba(232, 226, 212, 0.88);
}

.meta,
.stat {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 7px 0;
  border-top: 1px solid rgba(216, 171, 90, 0.14);
  font-size: 11.5px;
  color: var(--ink-muted);
}

.meta code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: var(--ink-jade);
}

.stat strong {
  color: var(--ink-paper);
  font-weight: 500;
}

.sub-title {
  margin: 14px 0 8px;
  font-size: 10px;
  letter-spacing: 0.18em;
  color: var(--ink-gold);
}

.cat-line {
  display: flex;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 9px;
  background: rgba(216, 171, 90, 0.08);
  border: 1px solid rgba(216, 171, 90, 0.16);
}

.cat-line strong {
  display: block;
  font-size: 12px;
}

.cat-line small {
  display: block;
  margin-top: 3px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-muted);
}

.notes {
  margin: 14px 0 0;
  padding: 12px 0 0 16px;
  border-top: 1px solid rgba(216, 171, 90, 0.14);
  font-size: 11px;
  line-height: 1.8;
  color: rgba(143, 160, 168, 0.88);
}

@media (max-width: 720px) {
  .anchor-panel {
    top: auto;
    left: 10px;
    right: 10px;
    bottom: 10px;
    width: auto;
  }
}
</style>
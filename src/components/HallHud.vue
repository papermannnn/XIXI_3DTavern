<script setup lang="ts">
import { computed } from 'vue'
import { AMBIENCE_ANCHORS } from '../data/anchors'
import { t } from '../data/i18n'
import { barSeats, seats, seatedCount, tableSeats } from '../data/tavern-store'

const emit = defineEmits<{ openAnchor: [key: string]; focusSeat: [seatKey: string] }>()

const barTaken = computed(() => barSeats.value.filter((s) => s.adventurer).length)
const tableTaken = computed(() => tableSeats.value.filter((s) => s.adventurer).length)

const tableGroups = computed(() => {
  const map = new Map<string, { label: string; total: number; taken: number }>()
  for (const seat of tableSeats.value) {
    const key = seat.table_key ?? 'unknown'
    const entry = map.get(key) ?? { label: seat.table_label ?? key, total: 0, taken: 0 }
    entry.total += 1
    if (seat.adventurer) entry.taken += 1
    map.set(key, entry)
  }
  return [...map.entries()].map(([key, v]) => ({ key, ...v }))
})

function tableSeatKeys(tableKey: string): string[] {
  return seats.filter((s) => s.table_key === tableKey).map((s) => s.seat_key)
}

function firstFreeTable(tableKey: string): string | undefined {
  return seats.find((s) => s.table_key === tableKey && !s.adventurer)?.seat_key
}

function focusTable(tableKey: string) {
  const target = firstFreeTable(tableKey) ?? tableSeatKeys(tableKey)[0]
  if (!target) return
  emit('focusSeat', target)
}
</script>

<template>
  <div class="hud">
    <section class="hud-card panel">
      <header>
        <h3>{{ t('Seats') }}</h3>
        <span class="count">{{ seatedCount }} / {{ seats.length }}</span>
      </header>
      <div class="row">
        <span>{{ t('Bar') }}</span>
        <div class="pips">
          <i v-for="i in 6" :key="i" :class="{ on: i <= barTaken }" />
        </div>
        <small>{{ barTaken }}/6</small>
      </div>
      <div class="row">
        <span>{{ t('Tables') }}</span>
        <div class="pips">
          <i v-for="i in 12" :key="i" :class="{ on: i <= tableTaken }" />
        </div>
        <small>{{ tableTaken }}/12</small>
      </div>
      <ul class="tables">
        <li v-for="group in tableGroups" :key="group.key">
          <button data-anchor="table-group" @click="focusTable(group.key)">
            <span>{{ t(group.label) }}</span>
            <em :class="{ full: group.taken === group.total }">{{ group.taken }}/{{ group.total }}</em>
          </button>
        </li>
      </ul>
    </section>

    <section class="hud-card panel anchors">
      <header>
        <h3>{{ t('Anchors') }}</h3>
        <span class="count">{{ AMBIENCE_ANCHORS.length }}</span>
      </header>
      <ul>
        <li v-for="a in AMBIENCE_ANCHORS" :key="a.key">
          <button @click="emit('openAnchor', a.key)">
            <strong>{{ t(a.label) }}</strong>
            <small>{{ a.surface }}</small>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.hud {
  position: absolute;
  left: 22px;
  top: 78px;
  width: 210px;
  display: grid;
  gap: 10px;
  pointer-events: none;
}

.hud-card {
  padding: 12px 14px;
  pointer-events: auto;
}

.hud-card header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 8px;
}

.hud-card h3 {
  margin: 0;
  font-size: 12px;
  letter-spacing: 0.16em;
  color: var(--ink-gold);
  font-weight: 500;
}

.count {
  font-size: 10px;
  color: var(--ink-muted);
}

.row {
  display: grid;
  grid-template-columns: 34px 1fr 28px;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  font-size: 11px;
  color: var(--ink-muted);
}

.pips {
  display: flex;
  gap: 3px;
}

.pips i {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: rgba(143, 160, 168, 0.22);
}

.pips i.on {
  background: var(--ink-gold);
  box-shadow: 0 0 6px rgba(216, 171, 90, 0.6);
}

.row small {
  font-size: 9.5px;
  text-align: right;
  color: rgba(232, 226, 212, 0.6);
}

.tables {
  list-style: none;
  margin: 8px 0 0;
  padding: 8px 0 0;
  border-top: 1px solid rgba(216, 171, 90, 0.14);
  display: grid;
  gap: 4px;
}

.tables button {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: rgba(232, 226, 212, 0.86);
  font-size: 11px;
}

.tables button:hover {
  border-color: rgba(216, 171, 90, 0.35);
  background: rgba(216, 171, 90, 0.08);
}

.tables em {
  font-style: normal;
  font-size: 10px;
  color: var(--ink-jade);
}

.tables em.full {
  color: var(--ink-muted);
}

.anchors ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
}

.anchors button {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: rgba(232, 226, 212, 0.9);
  font-size: 11.5px;
}

.anchors button:hover {
  border-color: rgba(216, 171, 90, 0.35);
  background: rgba(216, 171, 90, 0.08);
}

.anchors small {
  font-size: 9px;
  color: rgba(143, 160, 168, 0.7);
  letter-spacing: 0.04em;
}

@media (max-width: 900px) {
  .hud {
    display: none;
  }
}
</style>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../data/i18n'
import type { SeatSnapshot } from '../types'
import { openProfile } from '../data/folio'
import { validId } from '../api/journal'
import { mainAdventurerId } from '../data/tavern-store'
import {
  activeScene,
  foods,
  isLive,
  leaveSeat,
  menu,
  menuLabel,
  mode,
  orderFood,
  orderItem,
  sitSeat,
  statusMessage,
} from '../data/tavern-store'

const props = defineProps<{ seat: SeatSnapshot }>()
const emit = defineEmits<{ close: []; changed: [] }>()

const tab = ref<'drink' | 'food' | 'card'>('card')
const toast = ref<string | null>(null)
const toastKind = ref<'ok' | 'error'>('ok')
const pending = ref<string | null>(null)

const adv = computed(() => props.seat.adventurer)
const canMeet = computed(() => !readOnlyScene.value && isLive.value && validId(mainAdventurerId.value) && validId(adv.value?.id) && !adv.value?.is_mine)
const hasVitals = computed(() => typeof adv.value?.hp === 'number' && typeof adv.value?.max_hp === 'number')
// Dormitory beds and Artisans' workstations are read-only in this build (no write authorization).
const readOnlyScene = computed(() => activeScene.value !== 'tavern_hall')
const BED_STATUS: Record<string, string> = { resting: 'Resting', idle: 'Idle', exploring: 'Exploring', building: 'Lending a hand' }

function flash(message: string, kind: 'ok' | 'error' = 'ok') {
  toast.value = message
  toastKind.value = kind
  window.setTimeout(() => {
    if (toast.value === message) toast.value = null
  }, 3200)
}

async function run(key: string, action: () => Promise<{ ok: boolean; message: string }>) {
  if (pending.value) return
  pending.value = key
  try {
    const result = await action()
    flash(result.message, result.ok ? 'ok' : 'error')
    if (result.ok) emit('changed')
  } finally {
    pending.value = null
  }
}

function sit() {
  void run('sit', () => sitSeat(props.seat.seat_key))
}

function pickDrink(key: string) {
  void run(`drink:${key}`, () => orderItem(props.seat.seat_key, key))
}

function pickFood(key: string) {
  void run(`food:${key}`, () => orderFood(props.seat.seat_key, key))
}

function leave() {
  void run('leave', async () => {
    const result = await leaveSeat(props.seat.seat_key)
    if (result.ok) emit('close')
    return result
  })
}

const statusLabel: Record<string, string> = {
  resting: 'Resting',
  idle: 'Idle',
  exploring: 'Exploring',
  building: 'Crafting',
}
</script>
<template>
  <aside class="seat-panel panel">
    <header class="head">
      <div>
        <p class="eyebrow">{{ seat.zone === 'bar' ? t('Bar seat') : seat.table_label }}</p>
        <h2>{{ seat.label }}</h2>
      </div>
      <button class="icon-btn" @click="emit('close')" aria-label="Close">✕</button>
    </header>

    <div v-if="!adv" class="empty">
      <div class="empty-glyph">∅</div>
      <p>{{ t('This seat is empty.') }}</p>
      <small v-if="readOnlyScene">{{ t('Bed occupancy is decided by the server; this client only displays it.') }}</small>
      <small v-else-if="isLive">{{ t('Sitting restores stamina; the settlement is decided by the server.') }}</small>
      <small v-else>{{ t('Offline demo data — taking a seat will not be submitted.') }}</small>
      <button v-if="!readOnlyScene" class="wide-btn" :disabled="!!pending" @click="sit">
        {{ pending === 'sit' ? t('Taking a seat…') : t('Take a seat') }}
      </button>
    </div>

    <template v-else>
      <div class="who">
        <div class="avatar" :class="{ mine: adv.is_mine }">{{ adv.name.slice(0, 1) }}</div>
        <div class="who-text">
          <div class="who-name">
            {{ adv.name }}
            <span v-if="adv.is_mine" class="tag mine">{{ t('Mine') }}</span>
          </div>
          <button v-if="canMeet" class="wide-btn" data-action="seat-profile" @click="openProfile(adv.id)">{{ t('Read calling card →') }}</button>
          <div v-if="adv.status" class="who-meta dim">
            <span>{{ t(statusLabel[adv.status] ?? adv.status) }}</span>
          </div>
          <div class="who-meta dim">
            <span>{{ t('Portrait colours are locally inspired.') }}</span>
          </div>
        </div>
      </div>

      <div v-if="hasVitals" class="bars">
        <div class="bar-row">
          <label>{{ t('HP') }}</label>
          <div class="bar"><i class="hp" :style="{ width: `${Math.round(((adv.hp ?? 0) / (adv.max_hp || 1)) * 100)}%` }" /></div>
          <span class="num">{{ adv.hp }}/{{ adv.max_hp }}</span>
        </div>
        <div class="bar-row">
          <label>{{ t('Stamina') }}</label>
          <div class="bar"><i class="stam" :style="{ width: `${Math.min(100, adv.stamina ?? 0)}%` }" /></div>
          <span class="num">{{ adv.stamina }}</span>
        </div>
      </div>

      <div class="current">
        <div v-if="seat.drink" class="current-item">
          <span class="icon">{{ seat.drink.icon }}</span>
          <div>
            <strong>{{ t(seat.drink.name) }}</strong>
            <p>{{ t(seat.drink.text ?? 'Sipping slowly.') }}</p>
          </div>
        </div>
        <div v-if="seat.food" class="current-item">
          <span class="icon">{{ seat.food.icon }}</span>
          <div>
            <strong>{{ t(seat.food.name) }}</strong>
            <p>{{ t('Eating — the server settles it when time is up.') }}</p>
          </div>
        </div>
        <p v-if="!seat.drink && !seat.food && !readOnlyScene" class="dim-note">{{ t('Nothing ordered yet.') }}</p>
        <p v-if="readOnlyScene" class="dim-note">{{ t('Bed occupancy is decided by the server; this client only displays it.') }}</p>
        <p v-if="seat.chatter" class="chatter">{{ BED_STATUS[seat.chatter] ? t('Bed status: {status}').replace('{status}', t(BED_STATUS[seat.chatter])) : `“${seat.chatter}”` }}</p>
      </div>

      <nav v-if="!readOnlyScene && adv.is_mine" class="tabs">
        <button :class="{ on: tab === 'card' }" @click="tab = 'card'">{{ t('Character') }}</button>
        <button :class="{ on: tab === 'drink' }" @click="tab = 'drink'">{{ t(menuLabel) }}</button>
        <button v-if="activeScene === 'tavern_hall'" :class="{ on: tab === 'food' }" @click="tab = 'food'">{{ t('Food') }}</button>
      </nav>

      <div v-if="!readOnlyScene && adv.is_mine" class="tab-body">
        <div v-if="tab === 'card'" class="card-body">
          <p>{{ t('Spirit root only shifts technique affinity, not cultivation speed. Realm gates Sanctums and mastery multipliers.') }}</p>
          <p class="dim-note">{{ t('Realms: Qi Refining Lv1–15 / Foundation Lv16–30 / Golden Core Lv31–45. Nascent Soul and Spirit Transformation are not yet implemented.') }}</p>
          <p v-if="!isLive" class="dim-note">{{ t(statusMessage || 'Offline demo data — write actions are disabled.') }}</p>
          <button v-if="!readOnlyScene" class="wide-btn" :disabled="!!pending" @click="leave">
            {{ pending === 'leave' ? t('Leaving…') : t('Ask to leave') }}
          </button>
        </div>

        <ul v-else-if="tab === 'drink'" class="menu">
          <li v-for="d in menu" :key="d.key" :class="{ active: seat.drink?.key === d.key }">
            <button class="menu-btn" :disabled="!!pending" @click="pickDrink(d.key)">
              <span class="icon">{{ d.icon }}</span>
              <span class="menu-main">
                <strong>{{ t(d.name) }}</strong>
                <small>{{ t(d.desc) }}</small>
              </span>
              <span class="price">{{ pending === `drink:${d.key}` ? t('Ordering…') : t('{n} Copper').replace('{n}', String(d.price)) }}</span>
            </button>
          </li>
        </ul>

        <ul v-else class="menu">
          <li v-for="f in foods" :key="f.key" :class="{ active: seat.food?.key === f.key }">
            <button class="menu-btn" :disabled="!!pending" @click="pickFood(f.key)">
              <span class="icon">{{ f.icon }}</span>
              <span class="menu-main">
                <strong>{{ t(f.name) }}</strong>
                <small>{{ t(f.desc) }}</small>
              </span>
              <span class="price">{{ pending === `food:${f.key}` ? t('Ordering…') : t('{n} Copper').replace('{n}', String(f.price)) }}</span>
            </button>
          </li>
        </ul>
      </div>

      <Transition name="fade">
        <div v-if="toast" class="toast" :class="toastKind">{{ t(toast) }}</div>
      </Transition>
    </template>
  </aside>
</template>

<style scoped>

.seat-panel {
  position: absolute;
  top: 78px;
  right: 22px;
  bottom: 44px;
  width: min(376px, calc(100vw - 32px));
  display: flex;
  flex-direction: column;
  padding: 18px;
  overflow: hidden;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.eyebrow {
  margin: 0 0 4px;
  font-size: 10px;
  letter-spacing: 0.22em;
  color: var(--ink-gold);
  text-transform: uppercase;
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

.icon-btn:hover {
  color: var(--ink-paper);
  border-color: rgba(216, 171, 90, 0.55);
}

.empty {
  margin-top: 28px;
  text-align: center;
  color: var(--ink-muted);
}

.empty-glyph {
  width: 72px;
  height: 72px;
  margin: 0 auto 16px;
  display: grid;
  place-items: center;
  border: 1px dashed rgba(143, 160, 168, 0.4);
  border-radius: 50%;
  font-size: 24px;
  color: rgba(216, 171, 90, 0.7);
}

.empty p {
  margin: 0 0 8px;
  color: var(--ink-paper);
}

.empty small {
  font-size: 11px;
  line-height: 1.7;
}

.who {
  display: flex;
  gap: 12px;
  margin-top: 16px;
  padding-bottom: 14px;
  border-bottom: 1px solid rgba(216, 171, 90, 0.16);
}

.avatar {
  width: 48px;
  height: 48px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 12px;
  border: 1px solid rgba(216, 171, 90, 0.4);
  background: linear-gradient(160deg, rgba(216, 171, 90, 0.22), rgba(18, 26, 30, 0.4));
  font-size: 20px;
}

.avatar.mine {
  border-color: rgba(95, 174, 154, 0.7);
  background: linear-gradient(160deg, rgba(95, 174, 154, 0.3), rgba(18, 26, 30, 0.4));
}

.who-name {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  letter-spacing: 0.05em;
}

.tag {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  border: 1px solid rgba(95, 174, 154, 0.6);
  color: var(--ink-jade);
}

.who-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 4px;
  font-size: 11px;
  color: var(--ink-muted);
}

.who-meta.dim {
  color: rgba(143, 160, 168, 0.66);
}

.bars {
  margin-top: 14px;
  display: grid;
  gap: 8px;
}

.bar-row {
  display: grid;
  grid-template-columns: 32px 1fr 62px;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--ink-muted);
}

.bar {
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.bar i {
  display: block;
  height: 100%;
  border-radius: 999px;
}

.bar i.hp {
  background: linear-gradient(90deg, #c0563f, #e08a5c);
}

.bar i.stam {
  background: linear-gradient(90deg, #5fae9a, #8fd8c2);
}

.num {
  text-align: right;
  font-size: 10px;
  color: rgba(232, 226, 212, 0.7);
}

.current {
  margin-top: 12px;
  display: grid;
  gap: 8px;
  min-height: 24px;
}

.current-item {
  display: flex;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(216, 171, 90, 0.08);
  border: 1px solid rgba(216, 171, 90, 0.18);
}

.current-item .icon {
  font-size: 18px;
  line-height: 1.2;
}

.current-item strong {
  font-size: 13px;
}

.current-item p {
  margin: 3px 0 0;
  font-size: 11px;
  color: var(--ink-muted);
  line-height: 1.6;
}

.dim-note {
  margin: 0;
  font-size: 11px;
  color: rgba(143, 160, 168, 0.7);
  line-height: 1.7;
}

.tabs {
  display: flex;
  gap: 6px;
  margin: 14px 0 10px;
}

.tabs button {
  flex: 1;
  padding: 7px 0;
  border: 1px solid rgba(216, 171, 90, 0.2);
  border-radius: 8px;
  background: transparent;
  color: var(--ink-muted);
  font-size: 12px;
  letter-spacing: 0.08em;
  transition: all 0.2s;
}

.tabs button.on {
  color: var(--ink-gold);
  border-color: rgba(216, 171, 90, 0.6);
  background: rgba(216, 171, 90, 0.12);
}

.tab-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
}

.tab-body::-webkit-scrollbar {
  width: 4px;
}

.tab-body::-webkit-scrollbar-thumb {
  background: rgba(216, 171, 90, 0.35);
  border-radius: 999px;
}

.card-body p {
  margin: 0 0 10px;
  font-size: 12px;
  line-height: 1.8;
  color: rgba(232, 226, 212, 0.86);
}

.wide-btn {
  width: 100%;
  margin-top: 10px;
  padding: 9px 0;
  border-radius: 9px;
  border: 1px solid rgba(192, 86, 63, 0.5);
  background: rgba(192, 86, 63, 0.12);
  color: #e59b86;
  font-size: 12px;
  letter-spacing: 0.1em;
}

.wide-btn:hover {
  background: rgba(192, 86, 63, 0.22);
}

.menu {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
}

.menu-btn {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid rgba(216, 171, 90, 0.14);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.02);
  text-align: left;
  transition: all 0.18s;
}

.menu-btn:hover {
  border-color: rgba(216, 171, 90, 0.5);
  background: rgba(216, 171, 90, 0.1);
}

.menu li.active .menu-btn {
  border-color: rgba(95, 174, 154, 0.65);
  background: rgba(95, 174, 154, 0.12);
}

.menu .icon {
  font-size: 17px;
  width: 22px;
  text-align: center;
  flex: none;
}

.menu-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.menu-main strong {
  font-size: 12.5px;
  letter-spacing: 0.04em;
}

.menu-main small {
  margin-top: 2px;
  font-size: 10px;
  color: rgba(143, 160, 168, 0.82);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.price {
  margin-left: auto;
  flex: none;
  font-size: 11px;
  color: var(--ink-gold);
}

.toast {
  position: absolute;
  left: 18px;
  right: 18px;
  bottom: 14px;
  padding: 8px 12px;
  border-radius: 9px;
  background: rgba(95, 174, 154, 0.18);
  border: 1px solid rgba(95, 174, 154, 0.5);
  font-size: 11.5px;
  color: #a8e3d2;
  text-align: center;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.24s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 720px) {
  .seat-panel {
    top: auto;
    left: 10px;
    right: 10px;
    bottom: 10px;
    width: auto;
    max-height: 62vh;
  }
}

.wide-btn:disabled,
.menu-btn:disabled {
  opacity: 0.55;
  cursor: progress;
}

.chatter {
  margin: 10px 0 0;
  padding: 8px 10px;
  border-left: 2px solid rgba(216, 171, 90, 0.45);
  color: rgba(232, 226, 212, 0.82);
  font-size: 11.5px;
  line-height: 1.6;
}

.toast.error {
  border-color: rgba(192, 86, 63, 0.6);
  color: #f0b8a8;
}
</style>
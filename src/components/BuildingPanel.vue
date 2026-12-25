<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../data/i18n'
import { buildings } from '../data/town-store'
import { isAuctionBuilding, isMarketBuilding, isAuctionOpen, isMarketTradable } from '../data/market-availability'
import { isDormitoryTemplate, PLACE_BY_CODE, slotCodeForTemplate } from '../scene/world/district'
import { isSignedIn } from '../data/auth-store'

const props = defineProps<{ buildingId: number }>()
const emit = defineEmits<{ close: []; market: []; auction: [] }>()

const building = computed(() => buildings.value.find((b) => b.id === props.buildingId) ?? null)
const isDormitory = computed(() => isDormitoryTemplate(building.value?.template))
const code = computed(() => slotCodeForTemplate(building.value?.template))
const unregistered = computed(() => !!building.value && !PLACE_BY_CODE.has(code.value))
const isMarket = computed(() => !unregistered.value && isMarketBuilding(building.value))
const isAuction = computed(() => !unregistered.value && isAuctionBuilding(building.value))
const canTradeHere = computed(() => isMarket.value && isMarketTradable(building.value))
const canAuctionHere = computed(() => isAuction.value && isAuctionOpen(building.value))

const CATEGORY_LABEL: Record<string, string> = {
  equipment: 'Artifacts',
  leisure: 'Leisure',
  work: 'Labor',
  gathering: 'Spirit gathering',
  medical: 'Healing',
  memorial: 'Memorial',
  training: 'Training',
  task: 'Tasks & sect hall',
  market: 'Personal market',
  auction: 'Hidden auction',
  general: 'Tavern hall',
}

const STATUS_LABEL: Record<string, string> = {
  built: 'Built',
  locked: 'Locked',
  building: 'Under construction',
  upgrading: 'Upgrading',
}
</script>

<template>
  <aside v-if="isDormitory" class="plot-notice panel" role="status">
    <span>{{ t('Manage dormitories on the Dormitory page.') }}</span>
    <button class="icon-btn" data-action="close-building" :aria-label="t('Close building details')" @click="emit('close')">✕</button>
  </aside>
  <aside v-else class="plot-panel panel">
    <header class="head">
      <div>
        <p v-if="unregistered" class="eyebrow">{{ t('Unregistered building') }}</p>
        <p v-else class="eyebrow">{{ t('Plot') }} · {{ t((building?.template?.category && CATEGORY_LABEL[building.template.category]) || 'Unknown zone') }}</p>
        <h2>{{ building?.custom_name || t(building?.template?.name || 'Unknown building') }}</h2>
      </div>
      <button class="icon-btn" data-action="close-building" :aria-label="t('Close building details')" @click="emit('close')">✕</button>
    </header>

    <div v-if="building" class="body">
      <div class="status-row">
        <span class="badge" :class="building.status">{{ t(STATUS_LABEL[building.status] ?? building.status) }}</span>
        <span class="dim">{{ t('Plot') }} #{{ building.id }}</span>
      </div>

      <div v-if="building.status !== 'locked'" class="progress">
        <div class="bar"><i :style="{ width: `${building.progress_percent}%` }" /></div>
        <span>{{ building.progress_percent }}%</span>
      </div>

      <p v-if="unregistered" class="desc">{{ t('This building has no registered location in the 3D market.') }}</p>
      <p v-else-if="building.template?.description" class="desc">{{ t(building.template.description) }}</p>

      <template v-if="canTradeHere">
        <p class="desc">{{ t('Browse the stalls, buy a full stack or just a few items, or sell goods from your warehouse.') }}</p>
        <button type="button" class="market-cta" data-action="open-market-from-plot" @click="emit('market')">{{ isSignedIn ? t('Enter the market →') : t('Sign in to trade →') }}</button>
      </template>
      <template v-else-if="canAuctionHere">
        <p class="desc">{{ t('Sealed bidding is open. Your Copper is held until the auction ends. Only the bidder count is public.') }}</p>
        <button type="button" class="market-cta" data-action="open-auction-from-plot" @click="emit('auction')">{{ isSignedIn ? t('Enter the hidden auction →') : t('Sign in to bid →') }}</button>
      </template>
      <p v-else-if="isMarket" class="dim-note">{{ t('Trading opens once the market is built and enabled.') }}</p>
      <p v-else-if="isAuction" class="dim-note">{{ t('Bidding opens once the auction house is built and enabled.') }}</p>
      <p v-else class="dim-note">
        {{ t('This building is not interactive in 3D yet.') }}
        {{ t('Construction and upgrades are handled outside this 3D market.') }}
      </p>
    </div>
    <p v-else class="dim-note">{{ t('This plot is empty.') }}</p>
  </aside>
</template>

<style scoped>
.plot-panel, .plot-notice {
  position: absolute;
  top: 78px;
  right: 22px;
  width: min(360px, calc(100vw - 32px));
  max-height: calc(100vh - 140px);
  display: flex;
  flex-direction: column;
  padding: 18px;
  overflow: hidden;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
}
.plot-notice { flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; }

.head { display: flex; justify-content: space-between; align-items: flex-start; }
.eyebrow { margin: 0 0 4px; font-size: 10px; letter-spacing: 0.18em; color: var(--ink-muted); }
.head h2 { margin: 0; font-size: 17px; letter-spacing: 0.08em; }
.icon-btn { border: 0; background: transparent; color: var(--ink-muted); font-size: 14px; }

.body { margin-top: 12px; overflow-y: auto; }
.status-row { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.badge { padding: 3px 10px; border-radius: 999px; font-size: 11px; border: 1px solid rgba(143, 160, 168, 0.3); color: var(--ink-muted); }
.badge.built { border-color: rgba(95, 174, 154, 0.6); color: var(--ink-jade); }
.badge.building, .badge.upgrading { border-color: rgba(216, 171, 90, 0.6); color: var(--ink-gold); }
.dim { font-size: 11px; color: var(--ink-muted); }

.progress { display: flex; align-items: center; gap: 8px; margin: 10px 0; }
.bar { flex: 1; height: 4px; border-radius: 99px; background: rgba(143, 160, 168, 0.2); overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--ink-gold); }
.progress span { font-size: 10.5px; color: var(--ink-muted); }

.desc { margin: 10px 0; font-size: 12px; line-height: 1.75; color: rgba(232, 226, 212, 0.84); }
.dim-note { margin: 0; font-size: 11px; color: var(--ink-muted); line-height: 1.7; }
.market-cta { width: 100%; min-height: 42px; margin-top: 12px; border: 1px solid rgba(216, 171, 90, .58); border-radius: 8px; background: rgba(216, 171, 90, .14); color: var(--ink-gold); font-size: 13px; }
.market-cta:hover, .market-cta:focus-visible { border-color: var(--ink-gold); background: rgba(216, 171, 90, .24); }
</style>

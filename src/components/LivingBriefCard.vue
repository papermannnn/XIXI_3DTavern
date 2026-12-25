<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t, tp } from '../data/i18n'
import type { Commission } from '../api/adventure'
import { livingBriefErrors, livingBriefLoading, livingBriefs, loadLivingBrief } from '../data/living-brief-store'
import { deriveLivingTarget } from '../data/living-status'

const props = withDefaults(defineProps<{
  contextKey: string
  commission?: Commission | null
  adventurerId?: number | null
  initialExpanded?: boolean
}>(), { commission: null, adventurerId: null, initialExpanded: false })

const expanded = ref(props.initialExpanded)
watch(() => props.initialExpanded, value => { if (value) expanded.value = true })

const brief = computed(() => livingBriefs[props.contextKey] ?? null)
const loading = computed(() => Boolean(livingBriefLoading[props.contextKey]) && !brief.value)
const errorText = computed(() => livingBriefErrors[props.contextKey] ?? '')
const snapshot = computed(() => props.commission ? deriveLivingTarget(props.commission, brief.value) : null)

const bossStatusLabels: Record<string, string> = {
  active: 'Boss active', roaming: 'Boss roaming', defeated: 'Boss defeated', devoured: 'Boss devoured', retired: 'Boss retired',
}
const vitalityLabels: Record<string, string> = {
  steady: 'Vitality steady', strained: 'Vitality strained', wounded: 'Vitality wounded', critical: 'Vitality critical', defeated: 'Boss defeated',
}
const zoneStatusLabels: Record<string, string> = { open: 'Zone open', ended: 'Zone ended' }
const visibilityLabels: Record<string, string> = { unknown: 'Unexplored', scouted: 'Scouted', rumored: 'Rumored', outer_intel: 'Rumored' }
const severityLabels: Record<string, string> = { notice: 'Minor', elevated: 'Notable', severe: 'Severe', critical: 'Critical' }
const invalidReasonLabels: Record<string, string> = {
  generation_missing: 'Generation missing', generation_inactive: 'Generation ended', generation_map_mismatch: 'Map context changed',
  target_missing: 'Target missing', boss_missing: 'Target boss missing', boss_inactive: 'Target boss inactive',
  boss_stage_locked: 'Stage not unlocked', zone_missing: 'Target zone missing', zone_ended: 'Target zone ended',
  target_invalid: 'Target invalidated', accept_timeout: 'Acceptance window timed out',
}

const codeLabel = (map: Record<string, string>, value: string | null | undefined) =>
  value ? t(map[value] ?? value) : ''

const impacts = computed(() => {
  const current = brief.value
  if (!current) return []
  return (current.world_impacts ?? current.generation?.world_impacts ?? []).filter(item => item.summary).slice(0, 3)
})
const mapRisk = computed(() => brief.value?.map_risk ?? brief.value?.generation?.map_risk ?? null)

function refresh() {
  void loadLivingBrief(props.contextKey, props.adventurerId, true)
}

watch(() => [props.contextKey, props.adventurerId], () => {
  void loadLivingBrief(props.contextKey, props.adventurerId)
}, { immediate: true })
</script>

<template>
  <div v-if="contextKey" class="living-wrap" :data-context-key="contextKey">
    <div v-if="commission && snapshot" class="living-status" data-field="living-status-rows">
      <p class="status-row" data-field="living-target-status" :data-boss-life="snapshot.bossLife" :data-boss-status="snapshot.bossStatus || ''">
        <span class="status-label">{{ t('Target status') }}:</span>
        <template v-if="snapshot.bossLife === 'alive'">
          <strong class="tone-live">{{ t('Target alive') }}</strong>
          <em v-if="snapshot.bossStatus" class="raw-code">{{ snapshot.bossStatus }}</em>
        </template>
        <template v-else-if="snapshot.bossLife === 'not-alive'">
          <strong class="tone-gone">{{ t('Target not alive') }}</strong>
          <em v-if="snapshot.bossStatus" class="raw-code">{{ snapshot.bossStatus }} · {{ codeLabel(bossStatusLabels, snapshot.bossStatus) }}</em>
        </template>
        <template v-else-if="snapshot.bossLife === 'unknown'">
          <strong class="tone-unknown">{{ t('Boss survival unreported') }}</strong>
        </template>
        <template v-else>
          <strong class="tone-unknown">{{ snapshot.zoneStatus ? codeLabel(zoneStatusLabels, snapshot.zoneStatus) : t('Non-boss target') }}</strong>
        </template>
        <span v-if="snapshot.bossVitality" class="sub-tag">{{ t('Vitality') }}: {{ codeLabel(vitalityLabels, snapshot.bossVitality) }}</span>
        <span v-if="snapshot.bossBountyLocked" class="sub-tag">{{ t('Bounty party engaged') }}</span>
        <span v-if="snapshot.bossLife !== 'no-boss-target' && snapshot.zoneStatus" class="sub-tag">{{ t('Zone') }}: {{ codeLabel(zoneStatusLabels, snapshot.zoneStatus) }}</span>
      </p>
      <p class="status-row" data-field="living-bounty-validity" :data-invalid="snapshot.bountyInvalid === null ? 'unreported' : String(snapshot.bountyInvalid)" :data-basis="snapshot.basis.invalid">
        <span class="status-label">{{ t('Bounty validity') }}:</span>
        <strong v-if="snapshot.bountyInvalid === true" class="tone-gone">{{ t('Invalidated') }}</strong>
        <strong v-else-if="snapshot.bountyInvalid === false" class="tone-live">{{ t('Valid per server flag') }}</strong>
        <strong v-else class="tone-unknown">{{ t('No server invalid flag') }}</strong>
        <span v-if="snapshot.invalidReason" class="sub-tag">{{ codeLabel(invalidReasonLabels, snapshot.invalidReason) }}</span>
      </p>
      <p v-if="snapshot.bountyInvalid === null && snapshot.bossLife === 'not-alive'" class="micro-note">{{ t('Server marks expiry on settlement; check refreshed status.') }}</p>
      <p v-if="snapshot.refundReason" class="server-refund" data-server-content="refund">
        {{ t('Server refund record') }}: <span>{{ snapshot.refundReason }}</span>
      </p>
      <button type="button" class="brief-toggle" data-action="toggle-living-brief" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? t('Hide pre-departure brief') : t('View pre-departure brief') }}
      </button>
    </div>

    <section v-if="expanded || !commission" class="desk-card living-brief" data-action="living-brief-card" :data-enabled="brief ? String(brief.enabled) : 'loading'" :data-map-key="contextKey">
      <div v-if="loading" class="brief-state" data-brief-state="loading">{{ t('Reading living dungeon brief…') }}</div>
      <div v-else-if="errorText && !brief" class="brief-error" data-brief-state="error" role="alert">
        <p class="server-message">{{ errorText }}</p>
        <button type="button" class="brief-btn" data-action="living-brief-retry" @click="refresh">{{ t('Retry') }}</button>
      </div>
      <template v-else-if="brief">
        <header class="brief-head">
          <div>
            <h4>{{ brief.dungeon_name }} · {{ t('Living dungeon brief') }}</h4>
            <p class="micro-note">
              <template v-if="brief.generation">{{ tp('Generation {n} · Stage {stage}', { n: brief.generation.generation_no, stage: brief.generation.stage_index }) }}</template>
              <template v-else>{{ t('Not yet scouted · first party reveals the land') }}</template>
            </p>
          </div>
          <button type="button" class="brief-refresh" data-action="living-brief-refresh" :disabled="Boolean(livingBriefLoading[contextKey])" @click="refresh">{{ t('Refresh') }}</button>
        </header>

        <div v-if="!brief.enabled" class="brief-disabled" data-brief-state="disabled">
          <strong>{{ t('Not open yet') }}</strong>
        </div>
        <template v-else>
          <div v-if="errorText" class="brief-warn" role="status">{{ errorText }}</div>
          <div v-if="mapRisk" class="risk-banner" :data-risk-status="mapRisk.status">
            <strong>{{ mapRisk.status === 'timed_ban' ? t('Timed seal') : t('High risk') }}</strong>
            <span>{{ mapRisk.summary }}</span>
          </div>
          <template v-if="brief.generation">
            <p v-if="brief.generation.global_summary" class="brief-summary">{{ brief.generation.global_summary }}</p>
            <div class="chip-row">
              <span v-if="brief.generation.alert_level && brief.generation.alert_level !== 'calm'" class="sub-tag">{{ t('Alert level') }}: {{ brief.generation.alert_level }}</span>
              <span v-if="brief.generation.used_fallback" class="sub-tag">{{ t('Base ecology layout') }}</span>
            </div>
            <p v-for="(effect, index) in (brief.generation.global_effects ?? []).slice(0, 3)" :key="index" class="brief-line">· {{ effect.desc }}</p>
            <div v-if="impacts.length" class="brief-sub">
              <p class="sub-title">{{ t('Recent world impacts') }}</p>
              <p v-for="(impact, index) in impacts" :key="index" class="brief-line">
                <span class="sub-tag">{{ codeLabel(severityLabels, impact.severity) || t('World impact') }}</span> {{ impact.summary }}
              </p>
            </div>
          </template>
          <p v-else class="brief-summary">{{ t('The generation has not unfolded yet. The first party to depart reveals its regions and bosses.') }}</p>

          <div class="brief-sub" data-brief-section="zones">
            <p class="sub-title">{{ t('Region status') }} <span v-if="brief.locked_zone_count">· {{ tp('{n} deeper regions locked', { n: brief.locked_zone_count }) }}</span></p>
            <p v-if="!brief.zones.length" class="micro-note">{{ t('No public region reports yet.') }}</p>
            <div v-for="zone in brief.zones" :key="zone.zone_key" class="zone-row" :data-zone-key="zone.zone_key" :data-zone-status="zone.status">
              <div class="zone-head">
                <strong>{{ zone.name }}</strong>
                <span class="sub-tag">{{ codeLabel(zoneStatusLabels, zone.status) }} · {{ codeLabel(visibilityLabels, zone.visibility) }}</span>
              </div>
              <p class="brief-line">
                <template v-if="zone.status === 'ended'">{{ zone.end_reason === 'max_explores_reached' ? t('Exploration limit reached') : (zone.end_reason || zone.summary || t('No further report')) }}</template>
                <template v-else>{{ zone.summary || t('No further report') }}</template>
              </p>
            </div>
          </div>

          <div v-if="brief.known_bosses.length" class="brief-sub" data-brief-section="bosses">
            <p class="sub-title">{{ t('Known boss movements') }}</p>
            <div v-for="boss in brief.known_bosses" :key="boss.boss_key" class="boss-row" :data-boss-key="boss.boss_key" :data-boss-status="boss.status">
              <div class="zone-head">
                <strong>{{ t('Boss') }} · {{ boss.name }}</strong>
                <span class="sub-tag">{{ codeLabel(bossStatusLabels, boss.status) }}</span>
              </div>
              <p class="brief-line">
                {{ t('Vitality') }}: {{ codeLabel(vitalityLabels, boss.vitality) }}
                <template v-if="boss.is_bounty_locked"> · {{ t('Bounty party engaged') }}</template>
              </p>
              <p v-if="boss.known_traits.length" class="micro-note">{{ boss.known_traits.slice(0, 4).join(' · ') }}</p>
            </div>
          </div>
        </template>
      </template>
      <div v-else class="brief-state" data-brief-state="empty">{{ t('Reading living dungeon brief…') }}</div>
    </section>
  </div>
</template>

<style scoped>
.living-wrap { min-width: 0; }
.living-status { margin-top: 8px; padding-top: 8px; border-top: 1px dashed rgba(216, 171, 90, .2); }
.status-row { margin: 4px 0; font-size: 11.5px; line-height: 1.55; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; overflow-wrap: anywhere; }
.status-label { color: var(--ink-muted); }
.tone-live { color: var(--ink-jade); font-weight: 500; }
.tone-gone { color: #e79b88; font-weight: 500; }
.tone-unknown { color: var(--ink-gold); font-weight: 500; }
.raw-code { font-style: normal; font-size: 10.5px; color: var(--ink-muted); }
.sub-tag { display: inline-block; font-size: 10px; padding: 1px 6px; border-radius: 999px; border: 1px solid rgba(143, 160, 168, .24); color: var(--ink-muted); }
.micro-note { margin: 4px 0 0; font-size: 10.5px; color: var(--ink-muted); line-height: 1.55; overflow-wrap: anywhere; }
.server-refund { margin: 5px 0 0; font-size: 11px; color: var(--ink-jade); line-height: 1.55; overflow-wrap: anywhere; }
.brief-toggle { margin-top: 7px; padding: 3px 0; border: 0; background: transparent; color: var(--ink-gold); font-size: 11px; text-decoration: underline; }
.desk-card { margin: 8px 0 2px; padding: 11px; border: 1px solid rgba(216, 171, 90, .24); border-radius: 10px; background: rgba(10, 15, 19, .38); }
.brief-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.brief-head h4 { margin: 0 0 4px; font-size: 12.5px; font-weight: 500; color: var(--ink-gold); overflow-wrap: anywhere; }
.brief-refresh, .brief-btn { flex: none; min-height: 30px; padding: 4px 9px; border: 1px solid rgba(216, 171, 90, .4); border-radius: 6px; background: rgba(216, 171, 90, .1); color: var(--ink-gold); font-size: 11px; }
.brief-refresh:disabled { opacity: .5; }
.brief-state { padding: 10px 0; font-size: 12px; color: var(--ink-muted); text-align: center; }
.brief-error { font-size: 12px; color: #f0b8a8; }
.server-message { margin: 0 0 8px; overflow-wrap: anywhere; }
.brief-disabled { margin-top: 8px; padding: 8px 10px; border-left: 2px solid var(--ink-muted); color: var(--ink-muted); font-size: 12px; }
.brief-warn { margin-top: 6px; font-size: 11px; color: #f0b8a8; overflow-wrap: anywhere; }
.risk-banner { margin-top: 8px; padding: 7px 9px; border-left: 2px solid #c0563f; background: rgba(192, 86, 63, .1); font-size: 11px; line-height: 1.55; display: grid; gap: 2px; overflow-wrap: anywhere; }
.risk-banner strong { color: #e79b88; }
.brief-summary { margin: 8px 0 4px; font-size: 11.5px; line-height: 1.6; color: rgba(232, 226, 212, .86); overflow-wrap: anywhere; }
.brief-line { margin: 4px 0 0; font-size: 11px; line-height: 1.55; color: rgba(232, 226, 212, .8); overflow-wrap: anywhere; }
.chip-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
.brief-sub { margin-top: 9px; padding-top: 7px; border-top: 1px solid rgba(216, 171, 90, .12); }
.sub-title { margin: 0 0 5px; font-size: 11px; color: var(--ink-gold); line-height: 1.5; }
.zone-row, .boss-row { padding: 5px 0; border-top: 1px dashed rgba(143, 160, 168, .12); }
.zone-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px; font-size: 11.5px; color: var(--ink-paper); }
.zone-head strong { font-weight: 500; overflow-wrap: anywhere; }
</style>

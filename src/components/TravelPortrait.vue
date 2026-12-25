<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { locale } from '../data/i18n'
import type { PortraitMember } from '../scene/evidence-artifacts'
import { createTravelStage, portraitStatus, type TravelStage } from '../scene/travel-stage'

const props = defineProps<{ members: PortraitMember[]; departing?: boolean }>()
const zh = computed(() => locale.value === 'zh')
const host = ref<HTMLElement>()
const state = ref<'loading' | 'ready' | 'fallback'>('loading')
let stage: TravelStage | undefined
let disposed = false

const signature = computed(() => JSON.stringify({
  departing: Boolean(props.departing),
  members: props.members.map(member => ({ name: member.name, look: member.look, gear: member.gear, armor: Boolean(member.armor), fallen: Boolean(member.fallen) })),
}))

function displayName(member: PortraitMember) {
  return member.name.trim() || (zh.value ? '无名旅人' : 'A quiet traveler')
}

function statusOf(member: PortraitMember) {
  return portraitStatus(member, Boolean(props.departing))
}

function statusText(member: PortraitMember) {
  const status = statusOf(member)
  if (status === 'fallen') return zh.value ? '留灯' : 'In memoriam'
  if (status === 'departed') return zh.value ? '远行' : 'On the road'
  return ''
}

const ariaLabel = computed(() => {
  const names = props.members.map(member => {
    const status = statusOf(member)
    if (status === 'fallen') return displayName(member) + (zh.value ? '，空位留灯' : ', an empty place and a lamp')
    if (status === 'departed') return displayName(member) + (zh.value ? '，已启程' : ', departed')
    return displayName(member)
  }).join(zh.value ? '、' : ', ')
  const scene = zh.value
    ? (props.departing ? '青芜酒馆门前，行旅已经启程，灯影渐远' : '青芜酒馆门前的行旅合影')
    : (props.departing ? 'At the Qingwu tavern gate, the travelers have set out' : 'A travel portrait at the Qingwu tavern gate')
  const text = names ? scene + '：' + names : scene + (zh.value ? '，门前清静' : '; the gate is quiet')
  return text + (state.value === 'fallback' ? (zh.value ? '。三维画面不可用，已显示文字留影。' : '. The 3D scene is unavailable; a flat keepsake is shown.') : '')
})

function teardown() {
  const current = stage
  stage = undefined
  if (!current) return
  try { current.dispose() } catch { /* unmount must not be interrupted by a lost GL context */ }
}

function onFallback() {
  if (disposed) return
  stage = undefined
  state.value = 'fallback'
}

function mountStage() {
  if (disposed || !host.value) return
  try {
    stage = createTravelStage({
      host: host.value,
      members: props.members,
      departing: Boolean(props.departing),
      onStateChange: next => { if (next === 'fallback') onFallback() },
    })
    state.value = 'ready'
  } catch {
    teardown()
    state.value = 'fallback'
  }
}

function capture(title: string, subtitle: string): string {
  if (state.value !== 'ready' || !stage) return ''
  let result = ''
  try { result = stage.capture(title, subtitle) } catch { result = '' }
  if (!result) {
    teardown()
    state.value = 'fallback'
    return ''
  }
  return result
}

watch(signature, () => {
  if (disposed || state.value !== 'ready' || !stage) return
  try { stage.setMembers(props.members, Boolean(props.departing)) } catch { teardown(); state.value = 'fallback' }
})

onMounted(mountStage)
onBeforeUnmount(() => { disposed = true; teardown() })
defineExpose({ capture })
</script>

<template>
  <figure class="travel-portrait" data-evidence-stage="portrait" :data-state="state" :data-departing="props.departing ? 'true' : 'false'" role="img" :aria-label="ariaLabel">
    <div v-show="state !== 'fallback'" ref="host" class="travel-host" aria-hidden="true" />

    <template v-if="state === 'ready'">
      <div class="travel-topline" aria-hidden="true">
        <span class="travel-seal"><span>青</span><span>芜</span></span>
        <span class="travel-masthead">
          <strong>{{ zh ? '青芜酒馆 · 仙途留影' : 'QINGWU TAVERN · A TRAVEL PORTRAIT' }}</strong>
          <small>{{ zh ? '门前灯下，同此一刻' : 'Beneath the lanterns, held for a moment' }}</small>
        </span>
      </div>
      <div class="travel-caption" aria-hidden="true">
        <span v-if="departing" class="depart-flag">{{ zh ? '已启程 · 灯影远行' : 'On the road · lanterns in the distance' }}</span>
        <ul v-if="members.length" class="travel-names">
          <li v-for="(member, index) in members" :key="index" :class="'is-' + statusOf(member)">
            <span>{{ displayName(member) }}</span>
            <em v-if="statusText(member)">{{ statusText(member) }}</em>
          </li>
        </ul>
        <span v-else class="travel-empty">{{ zh ? '门前清影，静候来客' : 'The gate is quiet tonight' }}</span>
      </div>
    </template>

    <div v-else-if="state === 'fallback'" class="travel-flat" aria-hidden="true">
      <span class="flat-moon" />
      <span class="flat-hill flat-hill-back" />
      <span class="flat-hill flat-hill-front" />
      <span class="flat-gate" />
      <span class="flat-lamp flat-lamp-left" />
      <span class="flat-lamp flat-lamp-right" />
      <div class="flat-copy">
        <span class="flat-seal">青芜</span>
        <small>{{ zh ? '三维留影暂不可用 · 文字留名' : '3D portrait is unavailable · names are kept here' }}</small>
        <h3>{{ zh ? '仙途留影' : 'A travel portrait' }}</h3>
        <p v-if="!members.length" class="flat-empty">{{ zh ? '门前清影，静候来客。' : 'The gate is quiet tonight.' }}</p>
        <ul v-else class="flat-names">
          <li v-for="(member, index) in members" :key="index" :class="'is-' + statusOf(member)">
            <span>{{ displayName(member) }}</span>
            <em v-if="statusText(member)">{{ statusText(member) }}</em>
          </li>
        </ul>
        <p v-if="departing" class="flat-state">{{ zh ? '已启程，灯影渐远。' : 'They have set out; only lanterns remain.' }}</p>
      </div>
    </div>

    <div v-else class="travel-wait" aria-hidden="true">{{ zh ? '点灯布景…' : 'Setting the lanterns…' }}</div>
  </figure>
</template>

<style scoped>
.travel-portrait { position: relative; display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; margin: 0; overflow: hidden; isolation: isolate; background: #0b1e29; container-type: inline-size; user-select: none; -webkit-user-select: none; }
.travel-host { position: absolute; inset: 0; }
.travel-host :deep(canvas) { display: block; width: 100%; height: 100%; }
.travel-topline { position: absolute; z-index: 2; top: clamp(8px, 2.2cqw, 21px); left: clamp(10px, 2.5cqw, 28px); display: flex; align-items: center; gap: clamp(6px, 1.2cqw, 12px); color: #f1e4ca; pointer-events: none; }
.travel-seal { display: grid; place-items: center; width: clamp(22px, 4.1cqw, 42px); aspect-ratio: 1; padding: 1px 0; box-sizing: border-box; border: 1px solid rgba(246, 210, 150, .72); background: #8f3d31; color: #f7e3bd; font-family: 'Noto Serif SC', 'Songti SC', SimSun, serif; font-size: clamp(8px, 1.45cqw, 14px); line-height: 1.04; text-align: center; }
.travel-masthead { display: grid; gap: 1px; text-shadow: 0 1px 6px rgba(0, 0, 0, .8); }
.travel-masthead strong { font-family: 'Noto Serif SC', 'Songti SC', SimSun, Georgia, serif; font-size: clamp(10px, 1.55cqw, 16px); font-weight: 600; letter-spacing: .08em; white-space: nowrap; }
.travel-masthead small { font-family: 'Noto Serif SC', 'Songti SC', SimSun, Georgia, serif; color: rgba(228, 194, 138, .92); font-size: clamp(7px, .87cqw, 10px); letter-spacing: .08em; white-space: nowrap; }
.travel-caption { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; padding: 24px clamp(10px, 2.8cqw, 32px) clamp(7px, 1.55cqw, 16px); background: linear-gradient(to bottom, rgba(4, 15, 23, 0), rgba(4, 15, 23, .64) 44%, rgba(4, 15, 23, .9)); text-align: center; pointer-events: none; }
.depart-flag { display: block; margin-bottom: clamp(3px, .6cqw, 7px); color: #d9b175; font-family: 'Noto Serif SC', 'Songti SC', SimSun, Georgia, serif; font-size: clamp(8px, 1.12cqw, 12px); letter-spacing: .09em; }
.travel-names, .flat-names { display: flex; flex-wrap: wrap; justify-content: center; gap: 2px clamp(8px, 1.7cqw, 20px); margin: 0; padding: 0; list-style: none; }
.travel-names li { color: #f3e9d8; font-family: 'Noto Serif SC', 'Songti SC', SimSun, Georgia, serif; font-size: clamp(9px, 1.42cqw, 15px); font-weight: 500; line-height: 1.45; white-space: nowrap; text-shadow: 0 1px 4px rgba(0, 0, 0, .8); }
.travel-names li em { margin-left: .36em; color: #d5af76; font-size: .82em; font-style: normal; }
.travel-empty { color: #d6c4a5; font-family: 'Noto Serif SC', 'Songti SC', SimSun, Georgia, serif; font-size: clamp(9px, 1.4cqw, 15px); }
.travel-wait { position: absolute; inset: 0; display: grid; place-items: center; background: radial-gradient(ellipse at 50% 60%, #1d3c45, #081722 72%); color: #d3bd96; font-family: 'Noto Serif SC', 'Songti SC', SimSun, Georgia, serif; font-size: clamp(11px, 1.5cqw, 16px); letter-spacing: .07em; }

.travel-flat { position: absolute; inset: 0; z-index: 3; overflow: hidden; background: linear-gradient(#081924 0%, #173747 47%, #315652 69%, #0b202a 100%); }
.flat-moon { position: absolute; z-index: 0; top: 8%; right: 11%; width: 11cqw; min-width: 30px; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle at 38% 34%, #fff6dd, #e4cfa4 59%, #b59b77); box-shadow: 0 0 5cqw rgba(255, 215, 158, .28); opacity: .85; }
.flat-hill { position: absolute; left: -12%; right: -12%; bottom: 16%; height: 39%; transform-origin: bottom; }
.flat-hill-back { z-index: 1; background: linear-gradient(#557c82, #173543 82%); clip-path: polygon(0 76%, 10% 43%, 18% 59%, 30% 18%, 38% 45%, 48% 63%, 58% 33%, 66% 56%, 76% 11%, 84% 42%, 92% 27%, 100% 61%, 100% 100%, 0 100%); opacity: .78; }
.flat-hill-front { z-index: 2; bottom: 9%; height: 32%; background: linear-gradient(#365d61, #0b202b 84%); clip-path: polygon(0 62%, 12% 51%, 23% 70%, 35% 32%, 43% 54%, 51% 67%, 61% 48%, 72% 66%, 83% 31%, 93% 52%, 100% 48%, 100% 100%, 0 100%); opacity: .94; }
.flat-gate { position: absolute; z-index: 3; left: 50%; bottom: 7%; width: 34%; height: 49%; transform: translateX(-50%); border-left: 1.5cqw solid #122831; border-right: 1.5cqw solid #122831; background: linear-gradient(to bottom, #0a1d25 0 10%, transparent 10%); opacity: .9; }
.flat-gate::before { content: ''; position: absolute; left: -18%; right: -18%; top: -12%; height: 22%; background: #102731; clip-path: polygon(15% 76%, 50% 0, 85% 76%, 100% 100%, 0 100%); box-shadow: 0 2px 0 #b58c59; }
.flat-gate::after { content: ''; position: absolute; left: -24%; right: -24%; top: 26%; height: 3.6%; background: linear-gradient(90deg, transparent, #173540 8%, #173540 92%, transparent); }
.flat-lamp { position: absolute; z-index: 4; top: 42%; width: clamp(18px, 4.2cqw, 42px); aspect-ratio: .86; border-radius: 45%; background: radial-gradient(ellipse at 50% 46%, #fff0bd, #efb15f 47%, #954e2e 86%); box-shadow: 0 0 3.8cqw 1.2cqw rgba(244, 169, 94, .28); }
.flat-lamp-left { left: 31%; } .flat-lamp-right { right: 31%; }
.flat-copy { position: absolute; z-index: 5; left: 50%; top: 51%; width: min(86%, 520px); transform: translate(-50%, -50%); box-sizing: border-box; padding: clamp(7px, 1.8cqw, 22px) clamp(8px, 2.4cqw, 30px); background: radial-gradient(ellipse at 50% 48%, rgba(3, 15, 23, .84) 0%, rgba(3, 15, 23, .62) 55%, rgba(3, 15, 23, 0) 100%); color: #f1e4cb; text-align: center; font-family: 'Noto Serif SC', 'Songti SC', SimSun, Georgia, serif; }
.flat-copy > small { display: block; color: #d8ba8a; font-size: clamp(7px, 1.02cqw, 11px); letter-spacing: .03em; }
.flat-copy h3 { margin: clamp(2px, .5cqw, 6px) 0 clamp(4px, .8cqw, 10px); color: #f4e5c8; font-size: clamp(15px, 2.7cqw, 28px); font-weight: 500; letter-spacing: .15em; }
.flat-seal { display: inline-block; margin-right: .45em; padding: .07em .16em; border: 1px solid rgba(238, 198, 135, .6); background: #873a30; color: #f6e0ba; font-size: clamp(8px, 1.1cqw, 12px); letter-spacing: .15em; vertical-align: .1em; }
.flat-names li { color: #f4ead8; font-size: clamp(10px, 1.55cqw, 16px); line-height: 1.6; white-space: nowrap; }
.flat-names li em { margin-left: .38em; color: #d9b074; font-size: .78em; font-style: normal; }
.flat-empty, .flat-state { margin: 0; color: #d2bf9e; font-size: clamp(9px, 1.25cqw, 13px); }
</style>

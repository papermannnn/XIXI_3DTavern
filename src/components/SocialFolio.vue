<script setup lang="ts">
import { t } from '../data/i18n'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { fetchAvailableDungeons, type DungeonOption } from '../api/explore'
import { validId } from '../api/journal'
import { likeJournalPeer } from '../api/profile'
import { socialSimulator } from '../api/social'
import { exploreTickets, refreshExploreMatches } from '../data/explore-store'
import type { Folio } from '../data/folio'
import { refreshJourney } from '../data/journey'
import { inviteFellow, partyBusy, partyError } from '../data/party-store'
import { socialReady, socialBlocked } from '../data/social-store'
import { mainAdventurerId, mainAdventurerName, isLive } from '../data/tavern-store'
import FellowCard from './FellowCard.vue'
import Letters from './Letters.vue'

const props = defineProps<{ first: Folio; me: number }>()
const emit = defineEmits<{ close: []; party: [] }>()
const dialog = ref<HTMLDialogElement>()
const history = shallowRef<Folio[]>([props.first])
const page = computed(() => history.value[history.value.length - 1])
const record = computed(() => page.value.kind === 'profile' ? page.value.record : undefined)
const praise = computed(() => record.value?.like_info)
const canPraise = computed(() => praise.value?.can_like && praise.value.from_adventurer_id === props.me &&
  praise.value.candidates?.some(candidate => candidate.id === page.value.id))
const inviting = ref(false)
const sent = ref(false)
const busy = ref(false)
const routes = ref<DungeonOption[]>([])
const route = ref('')
const error = ref('')
const group = computed(() => exploreTickets.value.find(ticket => ticket.members?.some(member => member.adventurer_id === props.me)))
const canInvite = computed(() => !socialBlocked.value.some(p => p.id === page.value.id) && (!group.value ||
  group.value.queue_type === 'group' && group.value.status === 'forming' && group.value.is_owner === true &&
  !group.value.members?.some(member => member.adventurer_id === page.value.id)))
const alive = new AbortController()
const current = () => !alive.signal.aborted && isLive.value && mainAdventurerId.value === props.me
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => { alive.abort(); dialog.value?.close() })
watch([page, inviting], () => { if (dialog.value) dialog.value.scrollTop = 0 }, { flush: 'post' })
function push(next: Folio) {
  if (!current() || busy.value || !validId(next.id) || (next.kind !== 'profile' && !socialReady.value)) return
  error.value = ''
  history.value = [...history.value.slice(-5), next]
}
function write(id: number, phrase?: string) { push({ kind: 'direct', id, phrase }) }
function back() {
  if (busy.value) return
  error.value = ''
  if (inviting.value) { inviting.value = false; sent.value = false }
  else if (history.value.length > 1) history.value = history.value.slice(0, -1)
  else emit('close')
}
async function run(action: () => Promise<void>) {
  if (!current() || busy.value) return
  busy.value = true
  error.value = ''
  try { await action() }
  catch (e) { if (current()) error.value = e instanceof Error ? e.message : 'Please try again.' }
  finally { busy.value = false }
}
function commend() {
  const entry = record.value, id = page.value.id
  if (!entry || !canPraise.value || !entry.like_info || !validId(entry.id)) return
  void run(async () => {
    await likeJournalPeer(entry.id, id)
    if (!current()) return
    entry.like_info = { ...entry.like_info!, can_like: false, liked_adventurer_id: id }
    history.value = [...history.value.slice(0, -1), { kind: 'profile', id, record: { ...entry } }]
  })
}
function prepare() {
  if (!canInvite.value) return
  inviting.value = true
  sent.value = false
  routes.value = []
  void run(async () => {
    await refreshExploreMatches()
    if (!current() || group.value) return
    const { items } = await fetchAvailableDungeons(alive.signal)
    routes.value = items.filter(item => item.name?.trim())
    route.value = routes.value[0]?.name ?? ''
    if (!route.value) error.value = 'No routes are available. Check with the register keeper.'
  })
}
function sendInvitation() {
  if (!inviting.value || sent.value || !canInvite.value || partyBusy.value || (!group.value && !route.value)) return
  const id = page.value.id
  void run(async () => {
    const ok = await inviteFellow(id, group.value ? undefined : route.value)
    if (!current()) return
    sent.value = ok
    if (!ok) error.value = partyError.value || 'Invitation not confirmed. Check your party before trying again.'
    await refreshJourney()
  })
}
</script>

<template>
  <dialog ref="dialog" :aria-label="t('Wayfarers’ correspondence')" data-social-folio @keydown.stop @cancel.prevent="back">
    <header>
      <button v-if="history.length > 1 || inviting" data-action="social-back" @click="back">{{ t('← Back') }}</button>
      <span v-else>{{ mainAdventurerName }} · {{ page.kind === 'profile' ? t('Calling card') : t('Paper cranes') }}</span>
      <small v-if="socialSimulator">{{ t('Local simulation') }}</small>
      <button class="close" data-action="social-close" :aria-label="t('Close correspondence')" @click="emit('close')">×</button>
    </header>
    <template v-if="page.kind === 'profile'">
      <section v-if="inviting" class="invite">
        <h2>{{ sent ? t('Invitation sent') : t('Travel together') }}</h2>
        <p v-if="sent" data-action="invitation-sent">{{ t('Wait for your companion to join before starting matchmaking. You can close the register in the meantime.') }}</p>
        <template v-else>
          <p v-if="busy">{{ t('Checking the register…') }}</p>
          <p v-else-if="!canInvite">{{ t('Your current party cannot invite this traveller.') }}</p>
          <template v-else>
            <p v-if="group">{{ t('Invite this traveller to your existing party ·') }} {{ group.preferred_dungeon || t('Any compatible route') }}</p>
            <template v-else-if="routes.length">
              <label>{{ t('Destination') }}<select v-model="route" data-action="fellow-route"><option v-for="r in routes" :key="r.name" :value="r.name">{{ [r.name, r.level_desc, r.rank != null ? t('Risk') + ' ' + r.rank : ''].filter(Boolean).join(' · ') }}</option></select></label>
              <p>{{ t('This creates an unlisted party with solo fill off. The keeper will confirm the minimum party size. Travellers risk injury or death.') }}</p>
            </template>
            <button v-if="group || route" class="action" data-action="fellow-confirm" :disabled="partyBusy" @click="sendInvitation">{{ t('Send invitation →') }}</button>
          </template>
        </template>
        <button v-if="sent || error || !canInvite" class="action" data-action="fellow-party" @click="emit('party')">{{ t('View my party →') }}</button>
      </section>
      <template v-else>
        <FellowCard :adventurer-id="page.id" :can-invite="canInvite" :log-id="record?.id" :source="record ? 'journal' : 'hall'"
          :shared-title="record?.temporary_location_name || record?.target_dungeon || record?.party_name || undefined" @invite="prepare" @write="write" />
        <button v-if="canPraise" class="action praise" data-action="fellow-like" :disabled="busy" @click="commend">{{ t('Give public thanks · once per expedition') }}</button>
        <p v-else-if="praise?.from_adventurer_id === me && praise.liked_adventurer_id === page.id" class="praised" data-action="fellow-liked">{{ t('You thanked this companion for the journey.') }}</p>
      </template>
    </template>
    <Letters v-else-if="socialReady" :key="page.kind + page.id" :kind="page.kind" :id="page.id" :phrase="page.phrase"
      @thread="(kind, id) => push({ kind, id })" @profile="push({kind: 'profile', id: $event})" />
    <p v-if="error" role="alert">{{ t(error) }}</p>
  </dialog>
</template>

<style scoped>
dialog { color: var(--ink-paper); font: 15px/1.55 Georgia, serif; width: min(480px, calc(100vw - 24px)); padding: 0 20px 18px; max-height: calc(100dvh - 32px); max-width: none; overflow: auto; overscroll-behavior: contain; overflow-wrap: anywhere; border: 1px solid #ae915888; border-top: 2px solid #dbaa5c; background: radial-gradient(ellipse at top left,#203a39,#101e22 58%,#0e171c); box-shadow: 0 22px 85px #000b; }
dialog::backdrop { background: #050e125c; backdrop-filter: blur(2px); }
header { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 8px; border-bottom: 1px solid var(--ink-line); margin: 0 0 13px; color: #e2c290; font-size: 12px; letter-spacing: .06em; background: #15282a; }
header small { margin-left: auto; text-transform: uppercase; font-size: 10px; color: #c3cec7; }
header button { border: 0; background: none; color: inherit; padding: 4px; min-height: 44px; }
.close { font-size: 22px; width: 40px; margin-left: auto; flex-shrink: 0; }
h2 { font-weight: normal; color: #e5c187; }
.invite p { color: #c0cecb; }
.action, select { display: block; width: 100%; min-height: 44px; padding: 7px 10px; border: 1px solid #b4956277; background: #142124; font: inherit; color: #f4d190; margin-top: 10px; }
.action:enabled:hover { background: #392f22; }
.praise, .praised { color: #9cd3bd; font-size: 14px; text-align: center; }
[role=alert] { color: #feb89a; }
@media(max-width: 480px) { dialog { padding-inline: 14px; } header { font-size: 11px; } }
</style>

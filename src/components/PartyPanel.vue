<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { t, locale } from '../data/i18n'
import { validId } from '../api/journal'
import CandidateSearch from './CandidateSearch.vue'
import type { PartyAccess, PartySummary } from '../api/party'
import { socialSimulator } from '../api/social'
import { socialControlsAvailable } from '../data/social-store'
import {
  answerInvitation, boardError, formParty, inboxError, joinPublicParty, manageParty, partyBusy, partyError,
  partyFor, partyInvites, partyLoading, partyNotice, partyPublic, partyReady, partyRevision, partyRoutes,
  partyTicket as team, protectedInbox, refreshParty, singlePartyMember,
} from '../data/party-store'

const props = defineProps<{ adventurerId: number; enabled: boolean }>()
const emit = defineEmits<{ profile: [id: number]; thread: [id: number]; changed: []; journal: [] }>()
const active = computed(() => props.enabled && props.adventurerId === partyFor.value)
const locked = computed(() => !active.value || partyBusy.value || !partyReady.value)
const thread = computed(() => socialSimulator && team.value?.queue_type === 'group' && validId(team.value.thread_id) ? team.value.thread_id : null)
const short = computed(() => !!team.value?.ready_member_threshold && team.value.members.length < team.value.ready_member_threshold)
const route = ref('')
const access = ref<PartyAccess>('invite')
const description = ref('')
const fill = ref(false)
const edit = ref<string | null>(null)
const status = { forming: 'Gathering companions', queued: 'In matchmaking', matched: 'Matched · awaiting departure' }
const destination = (p: PartySummary | null) => p?.preferred_dungeon || p?.preferred_dungeons?.join(', ') || t('Any compatible route')
function when(time?: string | null) {
  if (!time || !Number.isFinite(Date.parse(time))) return ''
  return new Date(time).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
}
function resetDraft() {
  description.value = route.value = ''
  access.value = 'invite'
  fill.value = false
  edit.value = null
}
async function create() {
  if (locked.value || team.value) return
  if (await formParty({ access_mode: access.value, preferred_dungeon: route.value || null, description: description.value.trim(), allow_solo_fill: fill.value })) resetDraft()
}
async function save(id: number) {
  if (edit.value != null && await manageParty(id, 'description', edit.value)) edit.value = null
}
function refresh() { if (active.value && !document.hidden) void refreshParty() }
let timer: number
watch([active, partyFor], () => { resetDraft(); refresh() })
watch(() => team.value?.id, () => { edit.value = null })
watch(partyRevision, () => { if (active.value) emit('changed') })
onMounted(() => {
  refresh()
  timer = window.setInterval(refresh, 8_000)
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('online', refresh)
})
onUnmounted(() => {
  window.clearInterval(timer)
  document.removeEventListener('visibilitychange', refresh)
  window.removeEventListener('online', refresh)
})
</script>

<template>
  <section class="party-panel" :aria-label="t('Party register')">
    <p v-if="!active" class="muted">{{ t('Choose your main adventurer and reconnect to gather companions.') }}</p>
    <template v-else>
      <header class="line">
        <span class="rubric">{{ t('Wayfarers’ register') }}</span>
        <button class="link party-refresh" :disabled="partyBusy || partyLoading" @click="refresh">{{ t('Refresh') }}</button>
      </header>
      <p v-if="partyError" class="warning" role="alert">{{ t(partyError) }}</p>
      <p v-else-if="partyNotice" class="notice" role="status">{{ t(partyNotice) }}</p>
      <p v-if="boardError" class="warning" role="alert">{{ boardError.split(' · ').map(t).join(' · ') }}</p>
      <p v-if="partyBusy" class="muted" role="status">{{ t('Checking with the keeper…') }}</p>
      <p v-else-if="!partyReady && partyLoading" class="muted">{{ t('Reading the register…') }}</p>

      <section class="letters" :aria-label="t('Party invitations')">
        <p v-if="inboxError" class="warning" role="alert">{{ t('Invitations unavailable:') }} {{ t(inboxError) }}</p>
        <p v-else-if="protectedInbox" class="warning">{{ t('Some invitations are sealed. The sender’s note doesn’t identify which of your adventurers was invited.') }}</p>
        <p v-else-if="!partyInvites.length && partyReady" class="muted">{{ t('No invitations for you just now.') }}</p>
        <article v-for="invite in partyInvites" :key="invite.id" class="party-invite" :data-invite-id="invite.id">
          <p class="rubric">{{ t('Invitation') }} <template v-if="socialSimulator && invite.target_adventurer_id">{{ t('· Simulator') }}</template></p>
          <button v-if="socialSimulator && invite.inviter_adventurer && validId(invite.inviter_adventurer.id)" class="link" @click="emit('profile', invite.inviter_adventurer.id)">{{ t('From') }} {{ invite.inviter_adventurer.name }} →</button>
          <p v-if="invite.target_adventurer_id == null" class="muted">{{ t('The invitation names no recipient. You have one eligible adventurer.') }}</p>
          <h3>{{ destination(invite.ticket) }}</h3>
          <p v-if="invite.ticket?.description" class="script">{{ invite.ticket.description }}</p>
          <p class="muted">{{ t('Gathered:') }} {{ invite.ticket?.member_count }}<template v-if="socialSimulator && when(invite.expires_at)"> {{ t('· Expires') }} {{ when(invite.expires_at) }}</template></p>
          <div class="actions">
            <button class="party-accept primary" :disabled="locked || !!team" @click="answerInvitation(invite.id, true)">{{ t('Accept') }}</button>
            <button class="party-decline" :disabled="locked" @click="answerInvitation(invite.id, false)">{{ t('Decline') }}</button>
          </div>
        </article>
      </section>

      <article v-if="team" class="party-mine leaf" :data-ticket-id="team.id" :data-status="team.status">
        <p class="rubric">{{ t(status[team.status]) }}</p>
        <h3>{{ team.matched_party_dungeon || destination(team) }}</h3>
        <p v-if="team.queue_type !== 'group'">{{ t('You already have a sign-up. Check its progress under Set out.') }}</p>
        <template v-else>
          <p class="muted">{{ team.is_owner ? t('You lead') : t('Your party') }} · {{ team.access_mode === 'public' ? t('Public') : t('Unlisted') }} · {{ team.members.length }} {{ t('gathered') }}<span v-if="team.member_limit"> {{ t('of') }} {{ team.member_limit }}</span></p>
          <p v-if="team.description && edit == null" class="script">{{ team.description }}</p>
          <template v-if="team.can_edit_description && team.is_owner">
            <button v-if="edit == null" class="link party-edit" :disabled="locked" @click="edit = team.description ?? ''">{{ t('Edit notice') }}</button>
            <div v-else>
              <label>{{ t('Party notice') }}<textarea v-model="edit" class="party-description" maxlength="500" rows="2" /></label>
              <div class="actions"><button class="party-save" :disabled="locked" @click="save(team.id)">{{ t('Save notice') }}</button><button @click="edit = null">{{ t('Keep original') }}</button></div>
            </div>
          </template>
          <div class="names">
            <button v-for="member in team.members" :key="member.adventurer_id" class="party-member" :data-adventurer-id="member.adventurer_id"
              :disabled="member.adventurer_id === adventurerId" @click="emit('profile', member.adventurer_id)">
              {{ member.name || t('Adventurer') }} <span v-if="member.adventurer_id === adventurerId">{{ t('(you)') }}</span><small>#{{ member.adventurer_id }}<template v-if="member.level != null"> {{ t('· Lv.') }} {{ member.level }}</template></small>
            </button>
          </div>
          <button v-if="thread" class="party-thread" :disabled="!socialControlsAvailable || !partyReady" @click="emit('thread', thread)">
            {{ socialControlsAvailable ? t('Party letters · Simulator →') : t('Party letters unavailable · Simulator') }}
          </button>
          <p v-if="team.match_error" class="warning">{{ t(team.match_error) }}</p>
          <p v-if="team.status === 'matched'">{{ when(team.matched_party_departure_time) ? t('Scheduled departure:') + ' ' + when(team.matched_party_departure_time) : t('Waiting for the server to set a departure time.') }}</p>
          <template v-else>
            <p v-if="team.ready_member_threshold">{{ t('Minimum party size:') }} {{ team.ready_member_threshold }}</p>
            <p v-if="short && team.allow_solo_fill === false" class="warning party-threshold" role="status">{{ t('This party cannot set out yet. Solo fill is off and there are too few travellers.') }} {{ team.status === 'queued' ? t('Stop matchmaking to recruit, or turn on solo fill.') : t('Invite more companions or turn on solo fill.') }}</p>
            <p v-if="team.allow_solo_fill" class="muted">{{ t('Solo travellers may join even after you reach the minimum.') }}</p>
            <p v-else-if="team.allow_solo_fill === false && !short" class="muted">{{ t('Solo fill is off.') }}</p>
            <p v-if="when(team.auto_queue_at)">{{ t('Automatic matchmaking:') }} {{ when(team.auto_queue_at) }}</p>
            <p v-if="team.pending_fate_risk_member_names?.length" class="warning">{{ t('Still to accept the risk:') }} {{ team.pending_fate_risk_member_names.join(', ') }}</p>
            <button v-if="team.fate_risk_confirmation_required && team.status === 'forming'" :disabled="locked || !singlePartyMember" @click="manageParty(team.id, 'risk')">{{ t('I accept the risk of injury or death') }}</button>
            <template v-if="team.is_owner === true">
              <button v-if="typeof team.allow_solo_fill === 'boolean'" class="link party-fill" :disabled="locked" @click="manageParty(team.id, 'fill', String(!team.allow_solo_fill))">{{ team.allow_solo_fill ? t('Disable solo fill') : t('Enable solo fill') }}</button>
              <template v-if="team.status === 'forming'">
                <CandidateSearch v-if="!team.member_limit || team.members.length < team.member_limit" :key="team.id"
                  :ticket-id="team.id" :disabled="locked" @profile="emit('profile', $event)" />
                <p>{{ t('Starting matchmaking withdraws unanswered invitations.') }}</p>
                <p class="muted">{{ t('Joining the queue does not guarantee immediate departure or a party of exactly two. Travellers may be injured or die.') }}</p>
                <div class="actions">
                  <button class="primary party-start" :disabled="locked || !!team.pending_fate_risk_member_names?.length || !!team.fate_risk_confirmation_required" @click="manageParty(team.id, 'start')">{{ t('Start matchmaking') }}</button>
                  <button class="party-cancel" :disabled="locked" @click="manageParty(team.id, 'cancel')">{{ t('Disband party') }}</button>
                </div>
              </template>
              <button v-else class="party-stop" :disabled="locked" @click="manageParty(team.id, 'stop')">{{ t('Stop matchmaking · keep party') }}</button>
            </template>
            <template v-else-if="team.is_owner === false">
              <p v-if="!singlePartyMember" class="warning">{{ t('The server cannot select which of your adventurers leaves.') }}</p>
              <p v-else class="muted">{{ team.status === 'queued' ? t('Leaving stops matchmaking for the party.') : t('The leader starts matchmaking.') }}</p>
              <button class="party-leave" :disabled="locked || !singlePartyMember" @click="manageParty(team.id, 'leave')">{{ t('Leave party') }}</button>
            </template>
            <p v-else class="muted">{{ t('The keeper could not verify your role in this party.') }}</p>
          </template>
        </template>
      </article>

      <form v-else-if="partyReady" class="leaf" @submit.prevent="create">
        <h3>{{ t('Gather a party') }}</h3>
        <label>{{ t('Route') }}
          <select v-model="route" class="party-route" :disabled="locked">
            <option value="">{{ t('Any compatible route') }}</option>
            <option v-for="d in partyRoutes" :key="d.name" :value="d.name">{{ [d.name, d.level_desc].filter(Boolean).join(' · ') }}</option>
          </select>
        </label>
        <label>{{ t('Recruitment') }}
          <select v-model="access" class="party-access" :disabled="locked">
            <option value="invite">{{ t('Unlisted · off the board') }}</option>
            <option value="public">{{ t('Public · post on the board') }}</option>
          </select>
        </label>
        <label>{{ t('Party notice') }} <span>{{ t('· optional') }}</span><textarea v-model="description" class="party-description" maxlength="500" rows="2" :disabled="locked" :placeholder="t('What kind of companions do you seek?')" /></label>
        <label class="check"><input v-model="fill" class="party-solo-fill" type="checkbox" :disabled="locked"> {{ t('Let solo travellers fill open places when matching') }}</label>
        <button class="primary party-create" type="submit" :disabled="locked || (!!route && !partyRoutes.some(d => d.name === route))">{{ access === 'invite' ? t('Create unlisted party') : t('Create public party') }}</button>
        <p class="muted">{{ t('You can invite companions from their profiles before starting matchmaking.') }}</p>
      </form>

      <section v-if="partyReady && !team" class="board">
        <h3>{{ t('Public notices') }}</h3>
        <p v-if="!partyPublic.length && !boardError" class="muted">{{ t('No parties are recruiting just now.') }}</p>
        <article v-for="party in partyPublic" :key="party.id" class="party-public" :data-ticket-id="party.id">
          <strong>{{ destination(party) }}</strong>
          <p v-if="party.description" class="script">{{ party.description }}</p>
          <p class="muted">{{ party.member_count }} {{ t('gathered') }} <template v-if="party.allow_solo_fill">{{ t('· Open to solo travellers') }}</template></p>
          <p v-if="party.preferred_dungeon_level_desc" class="muted">{{ party.preferred_dungeon_level_desc }}</p>
          <p v-if="partyRoutes.find(d => d.name === party.preferred_dungeon)?.rank != null" class="muted">
            {{ t('Risk rank') }} {{ partyRoutes.find(d => d.name === party.preferred_dungeon)?.rank }}
          </p>
          <p v-if="party.has_fate_dungeon_risk" class="warning">{{ t('This party faces a fate event. Injury or death is possible.') }}</p>
          <div class="names">
            <button v-for="member in party.members" :key="member.adventurer_id" class="party-member" :data-adventurer-id="member.adventurer_id" @click="emit('profile', member.adventurer_id)">{{ member.name || t('Adventurer') }} <small>#{{ member.adventurer_id }}</small></button>
          </div>
          <button class="party-join" :disabled="locked" @click="joinPublicParty(party.id)">{{ t('Join party') }}</button>
        </article>
      </section>
      <button class="link party-journal" @click="emit('journal')">{{ t('Open my Journal →') }}</button>
    </template>
  </section>
</template>

<style scoped>
.party-panel { font-size: 13px; color: var(--ink-paper); line-height: 1.55; overflow-wrap: anywhere; min-width: 0; }
.line, .names, .actions { display: flex; gap: 7px; flex-wrap: wrap; align-items: center; }
.line { justify-content: space-between; border-bottom: 1px solid var(--ink-line); }
.actions > button { flex: 1 1 auto; }
h3 { font-size: 17px; font-weight: 500; margin: 3px 0; letter-spacing: .03em; }
p { margin: 6px 0; }
.rubric { letter-spacing: .15em; font-size: 10px; text-transform: uppercase; color: var(--ink-gold); }
.muted, small, label span { color: #aab6b8; font-size: 12px; }
.leaf { padding: 13px; margin: 12px 0 18px; background: linear-gradient(130deg, rgba(216,171,90,.08), transparent 65%), rgba(10,15,19,.44); border-block: 1px solid var(--ink-line); }
.party-invite, .party-public { margin: 10px 0; padding: 7px 0 14px; border-bottom: 1px solid var(--ink-line); }
.party-invite { padding-left: 13px; border-left: 2px solid var(--ink-gold); }
.script { white-space: pre-wrap; color: #ebd5b1; font-style: italic; }
.warning, .notice { padding: 7px 10px; color: #ffc3ac; border-left: 2px solid var(--ink-blood); background: rgba(192,86,63,.09); }
.notice { border-color: var(--ink-jade); background: rgba(95,174,154,.09); color: #a3dcca; }
button, select, textarea { font: inherit; color: var(--ink-paper); padding: 7px 10px; border: 1px solid var(--ink-line); border-radius: 6px; max-width: 100%; min-height: 39px; }
button { background: rgba(216,171,90,.08); color: var(--ink-gold); }
button:hover:not(:disabled) { border-color: var(--ink-gold); }
button:disabled { cursor: default; opacity: .5; }
.primary { color: #21190e; background: var(--ink-gold); font-size: 14px; min-height: 42px; }
.link { border: none; background: none; padding-inline: 0; text-decoration: underline; text-underline-offset: 3px; }
.names { margin-block: 9px; }
.party-member { background: none; color: #edd6ac; text-align: left; }
.party-member small { margin-left: 4px; }
label { display: block; margin-top: 10px; color: #ccd0c9; font-size: 12px; }
select, textarea { display: block; width: 100%; background: #111a1f; font-size: 14px; margin-top: 4px; resize: vertical; }
textarea::placeholder { color: var(--ink-muted); }
.check { display: flex; align-items: center; gap: 6px; margin: 10px 0; }
input { width: 17px; height: 17px; flex-shrink: 0; accent-color: var(--ink-gold); }
.party-create { width: 100%; }
.party-journal { margin-top: 8px; }
@media (max-width: 500px) { button, select { min-height: 44px; } .leaf { padding: 10px; } }
</style>

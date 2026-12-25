import { computed, ref, shallowRef } from 'vue'
import * as api from '../api/party'
import type { PartyCreate, PartyInvite, PartyTicket, PublicParty } from '../api/party'
import type { DungeonOption } from '../api/explore'
import type { WireMainAdventurer } from '../types'
import { guest, session } from './auth-store'

// App owns this scope, including the live/guest gate. The desk only requests reads.
interface PartyScope { adventurerId: number | null; accountId: number | string | null; enabled: boolean }
type Scope = { id: number; account: typeof session.value }
const scope = shallowRef<Scope | null>(null)
export const partyFor = computed(() => scope.value?.id ?? null)
export const partyBusy = ref(false)
export const partyLoading = ref(false)
export const partyError = ref('')
export const partyNotice = ref('')
export const boardError = ref('')
export const inboxError = ref('')
export const protectedInbox = ref(false)
export const partyInvites = shallowRef<PartyInvite[]>([])
export const partyInvitationCount = computed(() => partyInvites.value.length)
export const partyTicket = shallowRef<PartyTicket | null>(null)
export const partyPublic = shallowRef<PublicParty[]>([])
export const partyRoutes = shallowRef<DungeonOption[]>([])
export const partyReady = ref(false)
export const partyRevision = ref(0)
const roster = shallowRef<WireMainAdventurer | null>(null)
let read: AbortController | undefined
let timer: number | undefined
const valid = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const visible = () => (typeof document === 'undefined' || !document.hidden) && (typeof navigator === 'undefined' || navigator.onLine !== false)
function current(s: Scope) { return s === scope.value && s.account === session.value && !guest.value }
function check(ok: unknown, reason = 'The server did not confirm this change. Refresh to check your party.'): asserts ok {
  if (!ok) throw new Error(reason)
}
function verifiedRoster(data: WireMainAdventurer, id: number) {
  check(Array.isArray(data?.candidates) && data.candidates.every(c => valid(c?.id)) &&
    (data.main_adventurer_id ?? data.candidates[0]?.id) === id && data.candidates.some(c => c.id === id),
  'Your main adventurer has changed. Reopen the desk before continuing.')
  return data
}
function validParty(t: PublicParty) {
  return valid(t?.id) && Array.isArray(t.members) && t.members.length > 0 && t.members.every(m => valid(m?.adventurer_id))
}
function belongs(t: PartyTicket, id: number) {
  return validParty(t) && ['forming', 'queued', 'matched'].includes(t.status) && t.members.some(m => m.adventurer_id === id)
}
function myTicket(rows: PartyTicket[], id: number) {
  const mine = rows.filter(t => belongs(t, id))
  check(mine.length <= 1 && rows.every(validParty), 'We couldn’t verify your registration. Refresh to try again.')
  return mine[0] ?? null
}
// The leave endpoint selects the first member owned by the account, not a supplied ID.
function oneOwned(t: PartyTicket, r: WireMainAdventurer) {
  return t.members.filter(m => r.candidates.some(c => c.id === m.adventurer_id)).length === 1
}
export const singlePartyMember = computed(() => !!partyTicket.value && !!roster.value && oneOwned(partyTicket.value, roster.value))

function cancelRead() {
  read?.abort()
  read = undefined
  partyLoading.value = false
}
function pollInbox() {
  if (!visible()) { cancelRead(); return }
  if (!partyBusy.value && !read && scope.value) void load(scope.value, false)
}
export function setPartyScope(next: PartyScope | null) {
  const account = session.value
  const id = next?.adventurerId
  const enabled = next?.enabled && valid(id) && account && !guest.value && String(next.accountId) === String(account.user.id)
  if (enabled && scope.value?.account === account && scope.value?.id === id) return
  cancelRead()
  if (typeof window !== 'undefined') {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', pollInbox)
    window.removeEventListener('online', pollInbox)
    window.removeEventListener('offline', pollInbox)
  }
  scope.value = enabled && valid(id) ? { id, account } : null
  partyInvites.value = []
  partyTicket.value = roster.value = null
  partyRoutes.value = []
  partyPublic.value = []
  partyNotice.value = partyError.value = boardError.value = inboxError.value = ''
  partyReady.value = protectedInbox.value = partyBusy.value = false
  if (scope.value && typeof window !== 'undefined') {
    timer = window.setInterval(pollInbox, 20_000)
    document.addEventListener('visibilitychange', pollInbox)
    window.addEventListener('online', pollInbox)
    window.addEventListener('offline', pollInbox)
    pollInbox()
  }
}
if (import.meta.hot) import.meta.hot.dispose(() => setPartyScope(null))

async function load(s: Scope, full: boolean) {
  if (!current(s) || !visible()) return
  cancelRead()
  const controller = read = new AbortController()
  const { signal } = controller
  const timeout = setTimeout(() => controller.abort(), 15_000)
  partyLoading.value = full
  const active = () => current(s) && read === controller
  // Share the roster read between ticket checks and legacy (targetless) invitations.
  let lookup: Promise<WireMainAdventurer> | undefined
  const account = () => lookup ??= api.fetchPartyRoster(signal).then(data => verifiedRoster(data, s.id))
  async function inbox() {
    try {
      const raw = await api.fetchPartyInvites(signal)
      if (!active()) return
      const r = raw.some(item => item && !('target_adventurer_id' in item)) ? await account() : null
      if (!active()) return
      const safe = api.resolvePartyInvites(raw, s.id, r)
      partyInvites.value = safe.items
      protectedInbox.value = safe.protectedInbox
      inboxError.value = ''
    } catch (error) {
      if (!active()) return
      partyInvites.value = []
      inboxError.value = message(error)
    }
  }
  async function board() {
    const [me, mine, pubs, routes] = await Promise.allSettled([account(), api.fetchPartyMine(signal), api.fetchPartyPublic(signal), api.fetchPartyRoutes(signal)])
    if (!active()) return
    const errors = [me, mine, pubs, routes].flatMap(result => result.status === 'rejected' ? [message(result.reason)] : [])
    partyReady.value = false
    partyPublic.value = pubs.status === 'fulfilled' ? pubs.value.filter(validParty) : []
    partyRoutes.value = routes.status === 'fulfilled' ? routes.value.filter(d => !!d?.name) : []
    if (me.status === 'fulfilled' && mine.status === 'fulfilled') {
      try {
        const next = myTicket(mine.value, s.id)
        const prior = partyTicket.value
        if (prior && !partyBusy.value) {
          if (!next) partyNotice.value = 'Your registration is no longer listed. Check your Journal for updates.'
          else if (prior.id !== next.id || prior.status !== next.status || prior.member_count !== next.member_count) partyNotice.value = ''
        }
        partyTicket.value = next
        roster.value = me.value
        partyReady.value = true
      } catch (error) { errors.push(message(error)) }
    }
    boardError.value = [...new Set(errors)].join(' · ')
  }
  try { await Promise.all([inbox(), full ? board() : undefined]) } finally {
    clearTimeout(timeout)
    if (active()) { read = undefined; partyLoading.value = false }
  }
}
export async function refreshParty() {
  if (scope.value && !partyBusy.value && !partyLoading.value) await load(scope.value, true)
}

type State = { s: Scope; me: WireMainAdventurer; ticket: PartyTicket | null; signal: AbortSignal }
// Every mutation re-checks current main and /my, including the name-card path with no desk open.
async function change(action: (state: State) => Promise<{ notice: string; joined?: number }>) {
  const s = scope.value
  if (!s || !current(s) || partyBusy.value) return false
  if (!visible()) { partyError.value = 'Reconnect before changing your party.'; return false }
  cancelRead()
  partyBusy.value = true
  partyNotice.value = partyError.value = ''
  const signal = AbortSignal.timeout(15_000)
  let result: Awaited<ReturnType<typeof action>> | undefined
  try {
    const [data, rows] = await Promise.all([api.fetchPartyRoster(signal), api.fetchPartyMine(signal)])
    if (!current(s) || !visible()) return false
    result = await action({ s, me: verifiedRoster(data, s.id), ticket: myTicket(rows, s.id), signal })
  } catch (error) {
    if (current(s)) partyError.value = message(error)
  } finally {
    if (current(s)) {
      partyReady.value = false
      await load(s, true)
      if (current(s)) partyBusy.value = false
    }
  }
  if (!current(s) || !result) return false
  partyRevision.value++
  if (result.joined && (!partyReady.value || partyTicket.value?.id !== result.joined)) {
    partyError.value = 'Your membership could not be verified in the party register. Refresh before trying again.'
    return false
  }
  partyNotice.value = result.notice
  return true
}
function group(t: PartyTicket, id: number, expected?: number) {
  check(belongs(t, id) && t.queue_type === 'group' && (expected == null || t.id === expected))
  return t
}
async function form(id: number, draft: PartyCreate) {
  check(['invite', 'public'].includes(draft.access_mode) && draft.description.length <= 500, 'Check the notice and visibility first.')
  const { ticket } = await api.createParty(draft)
  check(group(ticket, id).status === 'forming' && ticket.is_owner === true && ticket.access_mode === draft.access_mode)
  return ticket
}
export function formParty(draft: PartyCreate) {
  return change(async ({ s, ticket }) => {
    check(!ticket, 'You already have an active registration.')
    const created = await form(s.id, draft)
    return { notice: 'Your party is gathering companions.', joined: created.id }
  })
}
export function inviteFellow(targetId: number, preferredDungeon?: string) {
  return change(async ({ s, me, ticket }) => {
    check(valid(targetId) && !me.candidates.some(c => c.id === targetId), 'Choose an adventurer from another account.')
    const team = ticket ?? await form(s.id, { access_mode: 'invite', preferred_dungeon: preferredDungeon?.trim() || null, description: '', allow_solo_fill: false })
    check(current(s) && visible() && team.queue_type === 'group' && team.is_owner === true && team.status === 'forming', 'Only the leader of a gathering party can invite companions.')
    check(!team.members.some(m => m.adventurer_id === targetId), 'That adventurer is already in your party.')
    check(!team.member_limit || team.members.length < team.member_limit, 'Your party is full.')
    const { invite } = await api.invitePartyCandidate(team.id, targetId)
    check(valid(invite?.id) && (!('target_adventurer_id' in invite) || invite.target_adventurer_id === targetId) &&
      (invite.ticket_id == null || invite.ticket_id === team.id), 'The server did not confirm your invitation.')
    return { notice: 'Invitation sent. Wait for your companion to accept before starting matchmaking.' }
  })
}
export function answerInvitation(id: number, accept: boolean) {
  return change(async ({ s, me, signal, ticket }) => {
    check(valid(id) && partyInvites.value.some(i => i.id === id), 'That invitation is no longer available.')
    const invites = api.resolvePartyInvites(await api.fetchPartyInvites(signal), s.id, me)
    const invite = invites.items.find(i => i.id === id)
    check(current(s) && visible() && invite, 'That invitation is no longer available for this adventurer.')
    if (!accept) {
      const result = await api.declinePartyInvite(id)
      check(result.declined === true && result.invite_id === id)
      return { notice: 'Invitation declined.' }
    }
    check(!ticket, 'You already have an active registration.')
    const joined = group((await api.acceptPartyInvite(id)).ticket, s.id, invite.ticket_id)
    return { notice: 'Invitation accepted. You joined the party.', joined: joined.id }
  })
}
export function joinPublicParty(id: number) {
  return change(async ({ s, signal, ticket }) => {
    check(!ticket, 'You already have an active registration.')
    const listed = (await api.fetchPartyPublic(signal)).some(t => t.id === id && validParty(t))
    check(current(s) && visible() && listed, 'That notice is no longer on the board.')
    group((await api.joinParty(id)).ticket, s.id, id)
    return { notice: 'You joined the party.', joined: id }
  })
}
type Command = 'start' | 'stop' | 'cancel' | 'leave' | 'description' | 'fill' | 'risk'
export function manageParty(id: number, command: Command, value = '') {
  return change(async ({ s, me, ticket: t }) => {
    check(t && t.id === id && t.queue_type === 'group' && ['forming', 'queued'].includes(t.status), 'That party has changed. Check the register.')
    if (command === 'leave') {
      check(t.is_owner === false && oneOwned(t, me), 'The server cannot select which of your adventurers leaves this party.')
      const result = await api.leaveParty(id)
      check(result.left === true && result.ticket_id === id && result.adventurer_id === s.id)
      return { notice: 'You left the party.' }
    }
    if (command === 'risk') {
      check(t.status === 'forming' && t.fate_risk_confirmation_required && oneOwned(t, me))
      const result = group((await api.confirmPartyFateRisk(id)).ticket, s.id, id)
      check(result.fate_risk_confirmation_required === false)
      return { notice: 'You acknowledged the risk.' }
    }
    check(t.is_owner === true, 'Only the leader can do that.')
    if (command === 'description') {
      check(t.can_edit_description && value.length <= 500)
      const result = await api.updatePartyDescription(id, value.trim())
      check(result.ticket_id === id && result.description === value.trim())
      return { notice: 'Your party notice has been updated.' }
    }
    if (command === 'fill') {
      check(typeof t.allow_solo_fill === 'boolean' && String(!t.allow_solo_fill) === value, 'The fill setting has changed. Check it first.')
      const result = group((await api.setPartySoloFill(id, !t.allow_solo_fill)).ticket, s.id, id)
      check(result.allow_solo_fill === !t.allow_solo_fill)
      return { notice: result.allow_solo_fill ? 'Solo travellers may now fill open places.' : 'Solo fill is off.' }
    }
    if (command === 'stop') {
      check(t.status === 'queued' && group((await api.stopParty(id)).ticket, s.id, id).status === 'forming')
      return { notice: 'Matchmaking stopped. Your party is still together.' }
    }
    check(t.status === 'forming', 'The party has already started matchmaking.')
    if (command === 'cancel') {
      const result = await api.cancelParty(id)
      if (result.ticket) {
        check(group(result.ticket, s.id, id).status === 'forming')
        return { notice: 'Matchmaking stopped. Your party is still together.' }
      }
      check(result.cancelled === true && result.ticket_id === id)
      return { notice: 'Your party was disbanded.' }
    }
    check(command === 'start' && group((await api.startParty(id)).ticket, s.id, id).status === 'queued')
    return { notice: 'Your party is in the queue. Check your Journal for updates.' }
  })
}

import { ref } from 'vue'
import { cancelMatch, enqueueSolo, fetchAvailableDungeons, fetchMyMatches, type DungeonOption, type MatchTicket } from '../api/explore'
import { isLive } from './tavern-store'
import { guest, isSignedIn } from './auth-store'

/** Ordinary solo expeditions: server queues the ticket, forms the party, then writes a journal entry. */
export const exploreDungeons = ref<DungeonOption[]>([])
export const exploreTickets = ref<MatchTicket[]>([])
export const exploreChoice = ref('')
export const exploreLoading = ref(false)
export const exploreBusy = ref(false)
export const exploreError = ref('')
export const exploreNotice = ref('')
export const exploreFor = ref<number | null>(null)

type MatchEvent = 'updated' | 'submitted' | 'cancelled'
interface ExploreScope { id: number; available: () => boolean; changed: (event: MatchEvent) => void }
// Undefined keeps the desk usable by itself. Null explicitly suspends scene requests.
let scope: ExploreScope | null | undefined
let generation = 0
let loading: Promise<void> | undefined
let matching: Promise<void> | undefined
let mapRead: AbortController | undefined
let matchRead: AbortController | undefined

function canUse(id: number | null): id is number {
  return id !== null && Number.isSafeInteger(id) && id > 0 && (scope === undefined || (scope?.id === id && scope.available()))
    && isSignedIn.value && !guest.value && isLive.value
    && (typeof navigator === 'undefined' || navigator.onLine !== false)
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function stopMatchRead() {
  matchRead?.abort()
  matchRead = undefined
  matching = undefined
}

export function pauseExploreReads() {
  stopMatchRead()
  mapRead?.abort()
  mapRead = undefined
  loading = undefined
  exploreLoading.value = false
}

export function resetExplore() {
  generation++
  pauseExploreReads()
  exploreDungeons.value = []
  exploreTickets.value = []
  exploreChoice.value = ''
  exploreBusy.value = false
  exploreError.value = ''
  exploreNotice.value = ''
  exploreFor.value = null
}

/** The app binds one verified adventurer, independently of whether the desk is open. */
export function setExploreScope(next: ExploreScope | null | undefined) {
  scope = next
  resetExplore()
  exploreFor.value = next?.id ?? null
}

// /my is account-wide. An unscoped or empty member list is not proof of ownership.
function belongs(ticket: MatchTicket, id: number) {
  return Number.isSafeInteger(ticket?.id) && ticket.id > 0
    && ['queued', 'forming', 'matched'].includes(ticket.status)
    && Array.isArray(ticket.members) && ticket.members.some(member => member?.adventurer_id === id)
}

function readMatches(id: number) {
  if (matching) return matching
  const controller = new AbortController()
  matchRead = controller
  const timeout = setTimeout(() => controller.abort(), 15_000)
  matching = fetchMyMatches(controller.signal).then(({ items }) => {
    if (controller.signal.aborted || !canUse(id) || exploreFor.value !== id) return
    if (!Array.isArray(items)) throw new Error('Unable to read your queue.')
    const next = items.filter(ticket => belongs(ticket, id))
    if (exploreTickets.value.length && !next.length) exploreNotice.value = ''
    exploreTickets.value = next
    scope?.changed('updated')
  }).finally(() => {
    clearTimeout(timeout)
    if (matchRead === controller) {
      matching = undefined
      matchRead = undefined
    }
  })
  return matching
}

export async function loadExplore(advId: number) {
  if (!canUse(advId)) return
  if (exploreFor.value !== advId) {
    resetExplore()
    exploreFor.value = advId
  }
  if (loading || exploreBusy.value) return loading
  const controller = new AbortController()
  mapRead = controller
  exploreLoading.value = true
  exploreError.value = ''
  loading = Promise.all([fetchAvailableDungeons(controller.signal), readMatches(advId)])
    .then(([dungeons]) => {
      if (controller.signal.aborted || !canUse(advId)) return
      exploreDungeons.value = dungeons.items ?? []
      if (!exploreDungeons.value.some(item => item.name === exploreChoice.value)) {
        exploreChoice.value = exploreDungeons.value[0]?.name ?? ''
      }
    }).catch(error => {
      if (!controller.signal.aborted && canUse(advId)) exploreError.value = messageOf(error)
    }).finally(() => {
      if (mapRead === controller) {
        loading = undefined
        mapRead = undefined
        exploreLoading.value = false
      }
    })
  return loading
}

export async function refreshExploreMatches() {
  const id = exploreFor.value ?? scope?.id ?? null
  if (!canUse(id) || exploreBusy.value) return
  exploreFor.value = id
  try {
    await readMatches(id)
  } catch {
    // A transient failure is not an empty queue. Explicit reloads report the error.
  }
}

async function changeQueue(id: number, ticketId?: number) {
  const mine = generation
  // A pre-write GET must never overwrite a confirmed enqueue/cancellation.
  stopMatchRead()
  exploreBusy.value = true
  exploreError.value = ''
  exploreNotice.value = ''
  try {
    if (ticketId !== undefined) {
      await cancelMatch(ticketId)
      if (mine !== generation || !canUse(id)) return
      exploreTickets.value = exploreTickets.value.filter(item => item.id !== ticketId)
      exploreNotice.value = 'You left the queue.'
      scope?.changed('cancelled')
    } else {
      const { ticket } = await enqueueSolo(id, exploreChoice.value)
      if (mine !== generation || !canUse(id)) return
      exploreTickets.value = ticket && belongs(ticket, id) ? [ticket] : []
      exploreNotice.value = exploreTickets.value.length
        ? 'You’re in the queue. You can close the Fieldbook while you wait.'
        : 'Your request was accepted. Check your queue for updates.'
      scope?.changed('submitted')
    }
    // With an app scope, refreshJourney owns the follow-up GET, even if the desk closes.
    if (!scope) await readMatches(id).catch(() => {})
  } catch (error) {
    if (mine === generation && canUse(id)) exploreError.value = messageOf(error)
  } finally {
    if (mine === generation) exploreBusy.value = false
  }
}

export async function startSolo(advId: number) {
  if (!canUse(advId) || advId !== exploreFor.value || exploreBusy.value || exploreLoading.value
    || exploreTickets.value.length || !exploreChoice.value
    || !exploreDungeons.value.some(item => item.name === exploreChoice.value)) return
  await changeQueue(advId)
}

export async function leaveQueue(ticketId: number) {
  const id = exploreFor.value
  if (!canUse(id) || exploreBusy.value || exploreLoading.value) return
  const ticket = exploreTickets.value.find(item => item.id === ticketId && belongs(item, id))
  if (!ticket || ticket.queue_type === 'group' || (ticket.status !== 'queued' && ticket.status !== 'forming')) return
  await changeQueue(id, ticketId)
}

import { computed, ref } from 'vue'
import { acceptCommission, cancelCommission, claimCommission, fetchCommissions, type Commission, type CommissionBoard } from '../api/adventure'
import { ensureMainAdventurer, isLive } from './tavern-store'
import { isSignedIn } from './auth-store'

/** Commission board state. Ordinary expeditions live in explore-store and journal. */
export const board = ref<CommissionBoard | null>(null)
export const busy = ref(false)
export const errorText = ref('')
export const message = ref('')
export const serverNotice = ref('')
export const boardFor = ref<number | null>(null)
let quietInFlight = false

export const tiers = computed(() => {
  const b = board.value
  if (!b) return []
  return [
    { key: 'junior', label: 'Junior', items: b.open.junior ?? [] },
    { key: 'intermediate', label: 'Intermediate', items: b.open.intermediate ?? [] },
    { key: 'advanced', label: 'Advanced', items: b.open.advanced ?? [] },
  ] as const
})

export const mine = computed(() => board.value?.mine ?? null)

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function resetAdventure() {
  board.value = null
  boardFor.value = null
  busy.value = false
  errorText.value = ''
  message.value = ''
  serverNotice.value = ''
}

async function reloadBoard(advId: number | null) {
  board.value = await fetchCommissions(advId)
  boardFor.value = advId
}

/** Read the board. A character is required by the server before any commission can be accepted. */
export async function openBoard(advId: number | null = null) {
  if (!isSignedIn.value || !isLive.value || busy.value || advId === null) return
  if (boardFor.value === advId && board.value) return
  busy.value = true
  errorText.value = ''
  try {
    await reloadBoard(advId)
  } catch (error) {
    errorText.value = messageOf(error)
  } finally {
    busy.value = false
  }
}

export async function refreshBoard() {
  if (!isSignedIn.value || !isLive.value || busy.value) return
  busy.value = true
  errorText.value = ''
  try {
    await reloadBoard(boardFor.value)
  } catch (error) {
    errorText.value = messageOf(error)
  } finally {
    busy.value = false
  }
}

/** 15s board snapshot poll: never blanks the last verified board on a transient read failure. */
export async function pollBoard() {
  if (!isSignedIn.value || !isLive.value || busy.value || quietInFlight) return
  quietInFlight = true
  try {
    await reloadBoard(boardFor.value)
  } catch (error) {
    if (!board.value) errorText.value = messageOf(error)
  } finally {
    quietInFlight = false
  }
}

export async function takeCommission(commission: Commission) {
  if (!isLive.value || busy.value || !commission.can_accept) return
  busy.value = true
  errorText.value = ''
  message.value = ''
  serverNotice.value = ''
  try {
    const advId = await ensureMainAdventurer()
    if (advId === null) throw new Error('Create an adventurer before taking a commission.')
    const receipt = await acceptCommission(commission.id, advId)
    await reloadBoard(advId)
    serverNotice.value = receipt.serverMessage
    message.value = 'Commission accepted. See the requirements below.'
  } catch (error) {
    errorText.value = messageOf(error)
    // Accepting a target-invalidated commission flips it to expired on the server.
    await reloadBoard(boardFor.value).catch(() => {})
  } finally {
    busy.value = false
  }
}

export async function cancelMine() {
  if (!isLive.value || busy.value || !board.value?.mine) return
  const id = board.value.mine.id
  busy.value = true
  errorText.value = ''
  message.value = ''
  serverNotice.value = ''
  try {
    const receipt = await cancelCommission(id)
    await reloadBoard(boardFor.value)
    // Never compose refund prose: only pass through server-provided messages.
    serverNotice.value = receipt.serverMessage
    message.value = !receipt.serverMessage && receipt.commission?.status === 'open' ? 'Commission cancelled.' : ''
  } catch (error) {
    errorText.value = messageOf(error)
    await reloadBoard(boardFor.value).catch(() => {})
  } finally {
    busy.value = false
  }
}

export async function claimMine() {
  if (!isLive.value || busy.value || !board.value?.mine) return
  const id = board.value.mine.id
  busy.value = true
  errorText.value = ''
  message.value = ''
  serverNotice.value = ''
  try {
    const advId = await ensureMainAdventurer()
    if (advId === null) throw new Error('No adventurer is available to claim this reward.')
    const receipt = await claimCommission(id, advId)
    await reloadBoard(advId)
    serverNotice.value = receipt.serverMessage
    message.value = 'Commission reward claimed.'
  } catch (error) {
    errorText.value = messageOf(error)
    await reloadBoard(boardFor.value).catch(() => {})
  } finally {
    busy.value = false
  }
}

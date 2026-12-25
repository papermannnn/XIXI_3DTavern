import { computed, ref, shallowRef } from 'vue'
import { ApiError } from '../api/client'
import { validId } from '../api/journal'
import * as api from '../api/social'
import type { Peer, SocialConversation, SocialKind, SocialMessage, SocialThread } from '../api/social'
import { guest, session } from './auth-store'
import { isLive, mainAdventurerId } from './tavern-store'

type Scope = { accountId: number; adventurerId: number; enabled: boolean }
type Owner = { id: number; account: number; session: typeof session.value }
type Target = { kind: SocialKind; id: number }
let owner: Owner | undefined
let target: Target | undefined
let inboxRequest: AbortController | undefined
let operation: AbortController | undefined
let timer: ReturnType<typeof setInterval> | undefined
// An uncertain POST can be retried after a refresh or closing the folio. Never persist letter text.
const pending = new Map<string, { body: string; clientId: string }>()

export const socialReady = ref(false)
export const socialBusy = ref(false)
export const inboxBusy = ref(false)
export const socialPaused = ref(false)
export const socialError = ref('')
export const inboxError = ref('')
export const socialNotice = ref('')
export const socialThreads = shallowRef<SocialThread[]>([])
export const socialBlocked = ref<Peer[]>([])
export const socialConversation = shallowRef<SocialConversation>()
export const socialLimit = ref(400)
export const readThrough = ref<number>()
export const socialUnread = computed(() => socialThreads.value.reduce((sum, row) => sum + row.unread, 0))
export const socialControlsAvailable = computed(() => socialReady.value && !socialPaused.value && isLive.value && !guest.value)

function visible() {
  return (typeof document === 'undefined' || document.visibilityState !== 'hidden')
    && (typeof navigator === 'undefined' || navigator.onLine !== false)
}
function current(s: Owner) {
  return api.socialSimulator && owner === s && isLive.value && !guest.value && visible()
    && session.value === s.session && session.value?.user.id === s.account && mainAdventurerId.value === s.id
}
function errorText(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Too many letters. Wait a moment, then try again.'
    if (error.status === 403 || error.status === 404) return 'This correspondence is unavailable. Refresh to check access.'
    if (error.status === 401) return 'Please sign in again.'
  }
  return 'The post could not confirm your request. Please try again.'
}
const validPeer = (p: Peer) => validId(p?.id) && typeof p.name === 'string' && !!p.name.trim()
const validRow = (m: SocialMessage) => validId(m?.id) && validPeer(m.sender) && typeof m.body === 'string' && typeof m.created_at === 'string'

function stopRequests() {
  clearInterval(timer)
  inboxRequest?.abort()
  operation?.abort()
  inboxRequest = operation = undefined
  inboxBusy.value = socialBusy.value = false
}
export function clearConversation() {
  operation?.abort()
  operation = target = undefined
  socialConversation.value = readThrough.value = undefined
  socialBusy.value = false
  socialError.value = socialNotice.value = ''
}

export function setSocialScope(next: Scope | null) {
  const account = session.value
  const enabled = api.socialSimulator && next?.enabled && isLive.value && !guest.value && validId(next.accountId)
    && validId(next.adventurerId) && next.accountId === account?.user.id && next.adventurerId === mainAdventurerId.value
  if (enabled && owner?.session === account && owner.id === next.adventurerId && owner.account === next.accountId) return
  owner = undefined
  socialReady.value = false
  api.revokeSocialAccess()
  stopRequests()
  clearConversation()
  pending.clear()
  inboxError.value = ''
  socialThreads.value = []
  socialBlocked.value = []
  socialLimit.value = 400
  if (typeof window !== 'undefined') {
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('online', resume)
    window.removeEventListener('offline', resume)
  }
  if (!enabled) return
  owner = { account: next.accountId, id: next.adventurerId, session: account }
  if (typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('offline', resume)
  }
  resume()
}
if (import.meta.hot) import.meta.hot.dispose(() => setSocialScope(null))

function resume() {
  socialPaused.value = !visible()
  if (socialPaused.value) { stopRequests(); return }
  if (!owner || !current(owner)) return
  clearInterval(timer)
  void refreshInbox()
  if (target && !operation) void openConversation(target.kind, target.id)
  if (typeof window !== 'undefined') timer = setInterval(() => {
    if (!inboxRequest && !operation) void refreshInbox()
  }, 20_000)
}

export async function refreshInbox() {
  const s = owner
  if (!s || !current(s)) return
  inboxRequest?.abort()
  const request = inboxRequest = new AbortController()
  const active = () => current(s) && inboxRequest === request
  const timeout = setTimeout(() => request.abort(), 15_000)
  inboxBusy.value = true
  try {
    if (!socialReady.value) {
      const caps = await api.fetchCapabilities(me => me === s.id && current(s), s.id, request.signal)
      if (!active() || request.signal.aborted) return
      socialLimit.value = Math.min(400, caps.max_length)
      socialReady.value = true
    }
    const result = await api.fetchInbox(s.id, request.signal)
    if (!active() || request.signal.aborted) return
    if (result.adventurer_id !== s.id || !Array.isArray(result.threads) || !Array.isArray(result.blocked)
      || !result.blocked.every(validPeer) || !result.threads.every(t => validPeer(t) && (t.kind === 'direct' || t.kind === 'party')
        && Number.isSafeInteger(t.unread) && t.unread >= 0)) throw new Error('Invalid inbox')
    socialThreads.value = result.threads
    socialBlocked.value = result.blocked
    inboxError.value = ''
  } catch (error) {
    if (active()) inboxError.value = errorText(error)
  } finally {
    clearTimeout(timeout)
    if (inboxRequest === request) { inboxRequest = undefined; inboxBusy.value = false }
  }
}

// Only the current operation in the current view may publish an acknowledgement or clear busy.
type Action = (me: number, signal: AbortSignal, active: () => boolean) => Promise<void>
async function run(action: Action) {
  const s = owner
  if (!s || !current(s) || !socialReady.value || operation) return false
  const request = operation = new AbortController()
  const active = () => current(s) && operation === request && !request.signal.aborted
  const timeout = setTimeout(() => request.abort(), 15_000)
  socialBusy.value = true
  socialError.value = socialNotice.value = ''
  try {
    await action(s.id, request.signal, active)
    return active()
  } catch (error) {
    if (current(s) && operation === request) socialError.value = errorText(error)
    return false
  } finally {
    clearTimeout(timeout)
    if (operation === request) { operation = undefined; socialBusy.value = false }
  }
}

export async function openConversation(kind: SocialKind, id: number) {
  if (!validId(id) || (kind === 'direct' && id === owner?.id)) return false
  if (target?.kind !== kind || target.id !== id) clearConversation()
  target = { kind, id }
  return run(async (me, signal, active) => {
    let row: SocialConversation
    try {
      row = await api.fetchConversation(me, kind, id, signal)
      if (!active()) return
      if (row.adventurer_id !== me || row.kind !== kind || row.id !== id || !validPeer(row)
        || typeof row.can_send !== 'boolean' || typeof row.blocked !== 'boolean' || !Array.isArray(row.messages)
        || !row.messages.every(m => validRow(m) && (kind === 'party' || m.sender.id === me || m.sender.id === id))) {
        throw new Error('Invalid conversation')
      }
    } catch (error) {
      if (active()) socialConversation.value = undefined
      throw error
    }
    socialConversation.value = row
    const last = row.messages.at(-1)?.id
    if (last && last !== readThrough.value) {
      const ack = await api.readConversation(me, kind, id, last, signal)
      if (!active()) return
      if (ack?.ok !== true) throw new Error('Read not confirmed')
      readThrough.value = last
      await refreshInbox()
    }
  })
}

export async function sendMessage(body: string) {
  const row = socialConversation.value, content = body.trim()
  if (!row?.can_send || row.blocked || !content || [...content].length > socialLimit.value) return false
  return run(async (me, signal, active) => {
    const key = `${row.kind}:${row.id}`
    let retry = pending.get(key)
    if (!retry || retry.body !== content) {
      retry = { body: content, clientId: crypto.randomUUID?.() ?? `${me}-${Date.now()}-${Math.random()}` }
      pending.set(key, retry)
    }
    const { message } = await api.postMessage(me, row.kind, row.id, content, retry.clientId, signal)
    if (!active()) return
    if (!validRow(message) || message.sender.id !== me || message.body !== content) throw new Error('Invalid receipt')
    pending.delete(key)
    const messages = [...row.messages.filter(m => m.id !== message.id), message].sort((a, b) => a.id - b.id)
    socialConversation.value = { ...row, messages }
    socialNotice.value = 'Letter sent.'
    await refreshInbox()
  })
}

export async function blockPeer(id: number, blocked: boolean) {
  if (!validId(id) || id === owner?.id) return false
  const row = socialConversation.value
  const ok = await run(async (me, signal, active) => {
    const result = await api.setBlocked(me, id, blocked, signal)
    if (!active()) return
    if (result?.blocked !== blocked) throw new Error('Change not confirmed')
    if (row?.kind === 'direct' && row.id === id) socialConversation.value = { ...row, blocked, can_send: false }
    await refreshInbox()
  })
  if (ok && row && target?.id === row.id && target.kind === row.kind) await openConversation(row.kind, row.id)
  return ok
}
export async function reportPeerMessage(id: number, reason: string) {
  const message = socialConversation.value?.messages.find(m => m.id === id)
  if (!message || message.sender.id === owner?.id || !reason.trim() || [...reason.trim()].length > 400) return false
  return run(async (me, signal, active) => {
    const result = await api.reportMessage(me, id, reason.trim(), signal)
    if (!active()) return
    if (result?.reported !== true) throw new Error('Report not confirmed')
    socialNotice.value = 'Your report was received.'
  })
}

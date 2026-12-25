import { apiRequest } from './client'
import { validId } from './journal'

// Vite also limits the opt-in to a shared loopback game/auth simulator.
export const socialSimulator = import.meta.env.DEV && import.meta.env.VITE_SOCIAL_SIMULATOR === '1'

export interface Peer { id: number; name: string }
export type SocialKind = 'direct' | 'party'
export interface SocialThread extends Peer { kind: SocialKind; unread: number; updated_at: string; log_id?: number | null }
export interface SocialInbox { adventurer_id: number; threads: SocialThread[]; blocked: Peer[] }
export interface SocialMessage { id: number; sender: Peer; body: string; created_at: string }
export interface SocialConversation extends Peer {
  adventurer_id: number; kind: SocialKind; messages: SocialMessage[]
  blocked: boolean; can_send: boolean; log_id?: number | null
}
export interface SharedExpedition { id: number; target_dungeon: string; created_at: string }
export interface SocialCapabilities { simulator: boolean; direct: boolean; party: boolean; max_length: number }

// All access, including the calling card’s shared history, expires with the active scope.
let authorized: ((me: number) => boolean) | undefined
const unavailable = 'Private letters are unavailable on this service.'
export function revokeSocialAccess() { authorized = undefined }
export async function fetchCapabilities(current: (me: number) => boolean, me: number, signal: AbortSignal) {
  if (!socialSimulator || !current(me)) throw new Error(unavailable)
  const caps = await apiRequest<SocialCapabilities>('/social/capabilities', { signal, cache: 'no-store' })
  if (signal.aborted || !current(me) || caps?.simulator !== true || caps.direct !== true || caps.party !== true
    || !validId(caps.max_length)) throw new Error(unavailable)
  authorized = current
  return caps
}

function request<T>(me: number, path: string, signal?: AbortSignal, body?: object) {
  if (!socialSimulator || !validId(me) || !authorized?.(me) || signal?.aborted) throw new Error(unavailable)
  const init = body ? { method: 'POST', body: JSON.stringify(body) } : {}
  return apiRequest<T>(`/social/${me}/${path}`, { ...init, signal, cache: 'no-store' })
}
function threadPath(kind: SocialKind, id: number) {
  if (!validId(id) || (kind !== 'direct' && kind !== 'party')) throw new Error(unavailable)
  return `${kind}/${id}`
}
export function fetchInbox(me: number, signal?: AbortSignal) {
  return request<SocialInbox>(me, 'inbox', signal)
}
export function fetchConversation(me: number, kind: SocialKind, id: number, signal?: AbortSignal) {
  return request<SocialConversation>(me, threadPath(kind, id), signal)
}
export function postMessage(me: number, kind: SocialKind, id: number, body: string, clientId: string, signal?: AbortSignal) {
  return request<{ message: SocialMessage }>(me, threadPath(kind, id), signal, { body, client_id: clientId })
}
export function readConversation(me: number, kind: SocialKind, id: number, through: number, signal?: AbortSignal) {
  return request<{ ok: true }>(me, `${threadPath(kind, id)}/read`, signal, { through_id: through })
}
export function setBlocked(me: number, peer: number, blocked: boolean, signal?: AbortSignal) {
  return request<{ blocked: boolean }>(me, 'block', signal, { adventurer_id: peer, blocked })
}
export function reportMessage(me: number, message: number, reason: string, signal?: AbortSignal) {
  return request<{ reported: true }>(me, 'report', signal, { message_id: message, reason })
}
export async function fetchSharedExpeditions(me: number, peer: number, signal?: AbortSignal) {
  if (!validId(peer) || peer === me) throw new Error(unavailable)
  const access = authorized
  const result = await request<{ items: SharedExpedition[] }>(me, `history/${peer}`, signal)
  if (signal?.aborted || access !== authorized || !access?.(me)) throw new Error(unavailable)
  return result
}

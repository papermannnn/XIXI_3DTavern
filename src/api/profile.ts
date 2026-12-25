import { apiPost, apiRequest } from './client'
import { validId } from './journal'
import { guest, session } from '../data/auth-store'

export interface PublicProfile {
  id: number
  name: string
  gender?: string
  level?: number
  realm_label?: string
  spirit_root_label?: string
  character_class?: string
  status?: string
  personality?: string[]
  active_title?: string
  has_appearance: boolean
  is_player_created?: boolean
  is_followed?: boolean
  is_mine?: boolean
}

type ProfileResponse = Record<string, unknown> & {
  realm?: { label?: string; stage_label?: string } | null
  active_title?: { name?: string } | string | null
}
const unavailable = 'This profile is unavailable.'
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined
const flag = (value: unknown) => typeof value === 'boolean' ? value : undefined

export async function fetchPublicProfile(id: number, signal?: AbortSignal): Promise<PublicProfile> {
  const account = session.value
  const viewer = account?.user?.id
  if (!validId(id) || !validId(viewer) || guest.value) throw new Error(unavailable)
  const data = await apiRequest<ProfileResponse>(`/${id}`, { signal, cache: 'no-store' })
  signal?.throwIfAborted()
  const name = text(data.name)
  if (session.value !== account || guest.value || data.id !== id || !name) throw new Error(unavailable)

  // This route can return a full character sheet. Do not retain or spread the response.
  // The simulator supplies is_mine directly. Missing ownership is not proof of a peer.
  const mine = validId(data.owner_id) ? data.owner_id === viewer || data.is_mine === true : flag(data.is_mine)
  const realm = [text(data.realm?.label), text(data.realm?.stage_label)].filter(Boolean).join(' · ')
  const title = typeof data.active_title === 'string' ? data.active_title : data.active_title?.name
  const traits = Array.isArray(data.personality) ? data.personality : [data.personality]
  const personality = traits.map(text).filter((value): value is string => !!value)
  const look = data.appearance
  return {
    id, name, gender: text(data.gender), status: text(data.status),
    level: typeof data.level === 'number' && Number.isSafeInteger(data.level) && data.level >= 0 ? data.level : undefined,
    realm_label: text(data.realm_label) ?? text(realm), active_title: text(title),
    spirit_root_label: text(data.spirit_root_label), character_class: text(data.character_class),
    personality: personality.length ? personality : undefined,
    has_appearance: !!text(look) || (!!look && typeof look === 'object' && Object.keys(look).length > 0),
    is_mine: mine, is_player_created: flag(data.is_player_created), is_followed: flag(data.is_followed),
  }
}

async function setFollow(id: number, follow: boolean) {
  if (!validId(id)) throw new Error(unavailable)
  const result = await apiPost<{ adventurer_id: number; is_followed: boolean }>(`/${id}/${follow ? 'follow' : 'unfollow'}`)
  if (result.adventurer_id !== id || result.is_followed !== follow) throw new Error('Could not confirm the follow status.')
  return { adventurer_id: id, is_followed: result.is_followed }
}

export const followProfile = (id: number) => setFollow(id, true)
export const unfollowProfile = (id: number) => setFollow(id, false)

export function likeJournalPeer(logId: number, targetId: number) {
  if (!validId(logId) || !validId(targetId)) throw new Error('This acknowledgment is unavailable.')
  return apiPost<{ message: string }>(`/logs/${logId}/like`, { to_adventurer_id: targetId })
}

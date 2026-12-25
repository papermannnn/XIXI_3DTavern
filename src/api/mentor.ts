import { apiRequest } from './client'
import { isId, isInt, isNum, isRecord, isText, requestEnvelope } from './envelope'

/** Mentorship contracts from routes.py:4653-4737 and xianxia_mentorship_service.py. */
export interface MentorAdventurer {
  adventurer_id: number
  name: string
  level: number
  realm_key: string
  realm_label: string
}

export interface MentorRules {
  master_min_level: number
  max_apprentices: number
  daily_virtue: number
  weekly_virtue: number
  suppression_enabled: boolean
}

export interface MentorApprentice {
  mentorship_id: number
  adventurer_id: number
  name: string
  level: number
  realm_label: string
  joined_at: string | null
  daily_ready: boolean
  weekly_ready: boolean
  virtue: number
  status: string
}

export interface MentorCandidate {
  adventurer_id: number
  name: string
  level: number
  realm_label: string
  virtue?: number
  apprentice_count?: number
  can_accept: boolean
  blocked_reason: string | null
}

export interface MentorCourse {
  task_key: string
  label: string
  ready: boolean
  claimed: boolean
  virtue_award: number
  description: string
  ready_count: number
  claimed_count: number
}

export interface MentorState {
  enabled: boolean
  disabled_reason?: string
  adventurer: MentorAdventurer
  rules: MentorRules
  as_master: { mentorship_count: number; apprentices: MentorApprentice[] }
  as_apprentice: {
    mentorship_id: number
    master: MentorAdventurer | null
    joined_at: string | null
    daily_ready: boolean
    weekly_ready: boolean
  } | null
  candidates: { masters: MentorCandidate[]; apprentices: MentorCandidate[] }
  permissions: {
    can_recruit: boolean
    recruit_blocked_reason: string | null
    can_seek_master: boolean
    can_graduate: boolean
    graduate_blocked_reason: string | null
  }
  courses: { daily: MentorCourse; weekly: MentorCourse }
  virtue: { total: number; milestones: Array<{ key: string; label: string; threshold: number; reached: boolean }> }
  leaderboard: { rows: Array<{ position: number; adventurer_id: number; name: string; virtue: number; apprentice_count: number }>; limit?: number }
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const advOK = (value: unknown): value is MentorAdventurer =>
  isRecord(value) && isId(value.adventurer_id) && isText(value.name) && isNum(value.level)
  && isText(value.realm_key) && isText(value.realm_label)

const candidateOK = (value: unknown): value is MentorCandidate =>
  isRecord(value) && isId(value.adventurer_id) && isText(value.name) && isNum(value.level)
  && isText(value.realm_label) && typeof value.can_accept === 'boolean' && nullableText(value.blocked_reason)
  && (value.virtue === undefined || isNum(value.virtue))
  && (value.apprentice_count === undefined || isNum(value.apprentice_count))

const courseOK = (value: unknown): value is MentorCourse =>
  isRecord(value) && isText(value.task_key) && isText(value.label) && typeof value.ready === 'boolean'
  && typeof value.claimed === 'boolean' && isNum(value.virtue_award) && typeof value.description === 'string'
  && isNum(value.ready_count) && isNum(value.claimed_count)

export function isMentorState(value: unknown): value is MentorState {
  return isRecord(value) && typeof value.enabled === 'boolean' && advOK(value.adventurer)
    && isRecord(value.rules) && isNum(value.rules.master_min_level) && isNum(value.rules.max_apprentices)
    && isNum(value.rules.daily_virtue) && isNum(value.rules.weekly_virtue)
    && typeof value.rules.suppression_enabled === 'boolean'
    && isRecord(value.as_master) && isNum(value.as_master.mentorship_count)
    && Array.isArray(value.as_master.apprentices) && value.as_master.apprentices.every(a =>
      isRecord(a) && isId(a.mentorship_id) && isId(a.adventurer_id) && isText(a.name) && isNum(a.level)
      && isText(a.realm_label) && nullableText(a.joined_at) && typeof a.daily_ready === 'boolean'
      && typeof a.weekly_ready === 'boolean' && isNum(a.virtue) && isText(a.status))
    && (value.as_apprentice === null || (isRecord(value.as_apprentice)
      && isId(value.as_apprentice.mentorship_id)
      && (value.as_apprentice.master === null || advOK(value.as_apprentice.master))
      && nullableText(value.as_apprentice.joined_at)
      && typeof value.as_apprentice.daily_ready === 'boolean' && typeof value.as_apprentice.weekly_ready === 'boolean'))
    && isRecord(value.candidates) && Array.isArray(value.candidates.masters) && value.candidates.masters.every(candidateOK)
    && Array.isArray(value.candidates.apprentices) && value.candidates.apprentices.every(candidateOK)
    && isRecord(value.permissions) && typeof value.permissions.can_recruit === 'boolean'
    && nullableText(value.permissions.recruit_blocked_reason) && typeof value.permissions.can_seek_master === 'boolean'
    && typeof value.permissions.can_graduate === 'boolean' && nullableText(value.permissions.graduate_blocked_reason)
    && isRecord(value.courses) && courseOK(value.courses.daily) && courseOK(value.courses.weekly)
    && isRecord(value.virtue) && isNum(value.virtue.total)
    && Array.isArray(value.virtue.milestones) && value.virtue.milestones.every(m =>
      isRecord(m) && isText(m.key) && isText(m.label) && isNum(m.threshold) && typeof m.reached === 'boolean')
    && isRecord(value.leaderboard) && Array.isArray(value.leaderboard.rows)
    && value.leaderboard.rows.every(r => isRecord(r) && isInt(r.position) && isId(r.adventurer_id)
      && isText(r.name) && isNum(r.virtue) && isNum(r.apprentice_count))
}

export async function fetchMentorState(adventurerId?: number | null, signal?: AbortSignal): Promise<MentorState> {
  const query = adventurerId != null && isId(adventurerId) ? `?adventurer_id=${adventurerId}` : ''
  const data = await apiRequest<MentorState>(`/mentor/state${query}`, { signal, cache: 'no-store' })
  if (!isMentorState(data)) throw new Error('Unable to read the mentorship state.')
  return data
}

export async function acceptMentor(adventurerId: number, masterAdventurerId: number): Promise<{ result: Record<string, unknown>; serverMessage: string }> {
  const envelope = await requestEnvelope<unknown>('/mentor/accept', {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId, master_adventurer_id: masterAdventurerId }),
  })
  if (!isRecord(envelope.data)) throw new Error('The server did not return a valid mentorship receipt.')
  return { result: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function graduateMentor(adventurerId: number): Promise<{ result: Record<string, unknown>; serverMessage: string }> {
  const envelope = await requestEnvelope<unknown>('/mentor/graduate', {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId }),
  })
  if (!isRecord(envelope.data)) throw new Error('The server did not return a valid graduation receipt.')
  return { result: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function claimMentorCourse(
  adventurerId: number, taskKey: 'daily' | 'weekly',
): Promise<{ result: Record<string, unknown>; serverMessage: string }> {
  const envelope = await requestEnvelope<unknown>('/mentor/course/claim', {
    method: 'POST', body: JSON.stringify({ adventurer_id: adventurerId, task_key: taskKey }),
  })
  if (!isRecord(envelope.data)) throw new Error('The server did not return a valid course receipt.')
  return { result: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

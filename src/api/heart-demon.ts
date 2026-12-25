import { apiRequest } from './client'
import { hasOptional, isRecord, isText, requestEnvelope } from './envelope'

/** Heart demon mirror contracts from routes.py:3924-3969 and xianxia_heart_demon_service.py. */
export interface HeartDemonForm {
  key: string
  label: string
  title: string
  description: string
  temptation: string
  weakness: string
  omen: string
}

export interface HeartDemonOutcome {
  key: string
  label: string
  title: string
  description: string
  grade: string
  settled_at: string | null
}

export interface MirrorAnswer {
  question_id: string
  question_prompt?: string | null
  option_id: string
  option_text?: string | null
}

export interface MirrorQuestion {
  id: string
  prompt: string
  options: Array<{ id: string; text: string }>
}

export interface MirrorState {
  enabled: boolean
  realm_key: string
  journey_id: number | null
  journey_status: string | null
  key_event_count: number
  threshold: number
  unlocked: boolean
  available: boolean
  unavailable_reason: string | null
  questions: MirrorQuestion[]
  answered: boolean
  answers: MirrorAnswer[]
  answered_at: string | null
  demon_form: HeartDemonForm | null
  outcome: HeartDemonOutcome | null
  final_trait: { name: string | null; description: string | null } | null
}

export interface HeartDemonArchiveState {
  adventurer_id: number
  adventurer_name: string
  realm_key: string
  journey_id: number | null
  journey_status: string | null
  visible: true
  archive: {
    answered: boolean
    answered_at: string | null
    answers: MirrorAnswer[]
    demon_form: HeartDemonForm | null
    outcome: HeartDemonOutcome | null
    final_trait: { name: string | null; description: string | null } | null
  }
}

const nullableText = (value: unknown) => value === null || typeof value === 'string'
const nullableId = (value: unknown) => value === null || typeof value === 'number'

export const isHeartDemonForm = (value: unknown): value is HeartDemonForm =>
  isRecord(value) && isText(value.key) && isText(value.label) && isText(value.title)
  && typeof value.description === 'string' && typeof value.temptation === 'string'
  && typeof value.weakness === 'string' && typeof value.omen === 'string'

export const isHeartDemonOutcome = (value: unknown): value is HeartDemonOutcome =>
  isRecord(value) && isText(value.key) && isText(value.label) && isText(value.title)
  && typeof value.description === 'string' && isText(value.grade) && nullableText(value.settled_at)

const answerOK = (value: unknown): value is MirrorAnswer =>
  isRecord(value) && isText(value.question_id) && isText(value.option_id)
  && hasOptional(value, 'question_prompt', nullableText) && hasOptional(value, 'option_text', nullableText)

const finalTraitOK = (value: unknown) =>
  value === null || (isRecord(value) && nullableText(value.name) && nullableText(value.description))

export function isMirrorState(value: unknown): value is MirrorState {
  return isRecord(value) && typeof value.enabled === 'boolean' && typeof value.realm_key === 'string'
    && nullableId(value.journey_id) && nullableText(value.journey_status)
    && typeof value.key_event_count === 'number' && typeof value.threshold === 'number'
    && typeof value.unlocked === 'boolean' && typeof value.available === 'boolean'
    && nullableText(value.unavailable_reason)
    && Array.isArray(value.questions) && value.questions.every(q => isRecord(q) && isText(q.id)
      && typeof q.prompt === 'string' && Array.isArray(q.options)
      && q.options.every(o => isRecord(o) && isText(o.id) && typeof o.text === 'string'))
    && typeof value.answered === 'boolean' && Array.isArray(value.answers) && value.answers.every(answerOK)
    && nullableText(value.answered_at)
    && (value.demon_form === null || isHeartDemonForm(value.demon_form))
    && (value.outcome === null || isHeartDemonOutcome(value.outcome))
    && finalTraitOK(value.final_trait)
}

export function isHeartDemonArchiveState(value: unknown): value is HeartDemonArchiveState {
  return isRecord(value) && typeof value.adventurer_id === 'number' && isText(value.adventurer_name)
    && typeof value.realm_key === 'string' && nullableId(value.journey_id) && nullableText(value.journey_status)
    && value.visible === true && isRecord(value.archive)
    && typeof value.archive.answered === 'boolean' && nullableText(value.archive.answered_at)
    && Array.isArray(value.archive.answers) && value.archive.answers.every(answerOK)
    && (value.archive.demon_form === null || isHeartDemonForm(value.archive.demon_form))
    && (value.archive.outcome === null || isHeartDemonOutcome(value.archive.outcome))
    && finalTraitOK(value.archive.final_trait)
}

function querySuffix(realmKey?: string) {
  return realmKey ? `?realm_key=${encodeURIComponent(realmKey)}` : ''
}

export async function fetchMirrorState(advId: number, realmKey?: string, signal?: AbortSignal): Promise<MirrorState> {
  const data = await apiRequest<MirrorState>(`/fate/${advId}/mirror${querySuffix(realmKey)}`, { signal, cache: 'no-store' })
  if (!isMirrorState(data)) throw new Error('Unable to read the mirror state.')
  return data
}

export async function submitMirrorAnswers(
  advId: number,
  answers: Array<{ question_id: string; option_id: string }>,
  realmKey?: string,
): Promise<{ state: MirrorState; serverMessage: string }> {
  if (!answers.length) throw new Error('Select one answer for every mirror question.')
  const envelope = await requestEnvelope<unknown>(`/fate/${advId}/mirror`, {
    method: 'POST', body: JSON.stringify({ answers, ...(realmKey ? { realm_key: realmKey } : {}) }),
  })
  if (!isMirrorState(envelope.data)) throw new Error('The server did not return a valid mirror state.')
  return { state: envelope.data, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}

export async function fetchHeartDemonArchive(advId: number, realmKey?: string, signal?: AbortSignal): Promise<HeartDemonArchiveState> {
  const data = await apiRequest<HeartDemonArchiveState>(`/fate/${advId}/heart-demon${querySuffix(realmKey)}`, { signal, cache: 'no-store' })
  if (!isHeartDemonArchiveState(data)) throw new Error('Unable to read the heart demon archive.')
  return data
}

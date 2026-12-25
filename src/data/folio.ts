import { shallowRef } from 'vue'
import { journalParty, validId, type JournalDetail } from '../api/journal'
import { mainAdventurerId, isLive } from './tavern-store'
import { socialReady } from './social-store'
import { guest, session } from './auth-store'

export type Folio = { kind: 'profile'; id: number; record?: JournalDetail }
  | { kind: 'direct' | 'party' | 'inbox'; id: number; phrase?: string }

// The desk remains mounted below the modal. No mail or profile cache on disk.
export const folio = shallowRef<Folio>()
export function closeFolio() { folio.value = undefined }
export function openProfile(id: number, record?: JournalDetail) {
  const me = mainAdventurerId.value
  if (!validId(me) || !validId(id) || id === me || !isLive.value || guest.value || !session.value) return
  if (record && !journalParty(record, me).some(person => person.id === id)) return
  folio.value = { kind: 'profile', id, record }
}
export function openPost(kind: 'inbox' | 'direct' | 'party' = 'inbox', id = 0) {
  if (!socialReady.value || !isLive.value || guest.value || !validId(mainAdventurerId.value)) return
  if (kind !== 'inbox' && !validId(id)) return
  folio.value = { kind, id }
}

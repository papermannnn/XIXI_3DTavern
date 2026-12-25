import { getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue'
import { fetchJournalPage, type JournalStatus, type JournalSummary } from '../api/journal'
import { guest, isSignedIn } from './auth-store'
import { exploreTickets, pauseExploreReads, refreshExploreMatches, setExploreScope } from './explore-store'
import { isLive } from './tavern-store'
import { locale } from './i18n'

export function journeyText(value: unknown, key: string): string {
  if (!value || typeof value !== 'object') return ''
  const row = value as Record<string, unknown>
  const text = row[key + '_' + locale.value]
  if (typeof text === 'string' && text.trim()) return text
  const original = row[key]
  return typeof original === 'string' ? original : ''
}

export type JourneyPhase = 'queued' | 'forming' | 'matched' | 'checking' | JournalStatus
export interface JourneyState {
  phase: JourneyPhase
  destination?: string
  logId?: number
}

export const journey = ref<JourneyState | null>(null)

// Only IDs from an authenticated personal page are recorded. A stored ID alone never
// opens a detail or produces a letter: verify it against the current page on restore.
interface Ledger {
  known: number[] | null // null: no successful baseline yet; []: verified empty history
  newest: number
  active: number[]
  unread: number[]
  read: number[]
  waiting: boolean
  checkUntil: number
}

const CHECK_MS = 30_000
const validId = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0
const ongoing = (row: JournalSummary) => row.status === 'generating' || row.status === 'in_progress'
const terminal = (row: JournalSummary) => row.status === 'completed' || row.status === 'failed'
const created = (row: JournalSummary) => Date.parse(row.created_at || '') || 0

function restore(key: string): Ledger {
  const ids = (value: unknown) => Array.isArray(value) ? value.filter(validId).slice(0, 40) : []
  try {
    const data = JSON.parse(window.localStorage.getItem(key) || 'null') as Partial<Ledger> | null
    if (data) return {
      known: Array.isArray(data.known) ? ids(data.known) : null,
      newest: validId(data.newest) ? data.newest : 0,
      active: ids(data.active), unread: ids(data.unread), read: ids(data.read),
      waiting: data.waiting === true,
      checkUntil: validId(data.checkUntil) ? Math.min(data.checkUntil, Date.now() + CHECK_MS) : 0,
    }
  } catch { /* Private browsing or malformed local storage. */ }
  return { known: null, newest: 0, active: [], unread: [], read: [], waiting: false, checkUntil: 0 }
}

function reconcileJournal(book: Ledger, rows: JournalSummary[]) {
  // Personal history is newest-first. Ignore history entering the bottom of a page,
  // and track in-flight IDs separately so completion of an existing row still counts.
  const known = book.known
  const firstKnown = rows.findIndex(row => known?.includes(row.id))
  const isNew = (row: JournalSummary, i: number) => known !== null && (firstKnown < 0 || i < firstKnown)
    && (!created(row) || created(row) >= book.newest)
  const unread = new Set(book.unread)
  rows.forEach((row, i) => {
    const finished = terminal(row) && (book.active.includes(row.id) || isNew(row, i))
    if (ongoing(row) || finished) book.checkUntil = 0
    if (finished && !book.read.includes(row.id)) unread.add(row.id)
  })
  book.unread = rows.filter(row => terminal(row) && unread.has(row.id) && !book.read.includes(row.id)).map(row => row.id)
  book.active = rows.filter(row => ongoing(row) && !book.read.includes(row.id)).map(row => row.id)
  book.known = [...new Set([...rows.map(row => row.id), ...(known ?? [])])].slice(0, 40)
  book.newest = Math.max(book.newest, ...rows.map(created))
}

function track(id: number, owner: string, enabled: Ref<boolean>) {
  const key = `xianxia.journey.v1:${encodeURIComponent(owner)}:${id}`
  const book = restore(key)
  let rows: JournalSummary[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined
  let pending: Promise<void> | undefined
  let disposed = false
  const available = () => !disposed && enabled.value && isLive.value && navigator.onLine !== false
    && document.visibilityState !== 'hidden'

  function save() {
    try { window.localStorage.setItem(key, JSON.stringify(book)) }
    catch { /* Keep the same in-memory ledger through scene changes. */ }
  }

  function publish() {
    if (disposed) return
    const ticket = exploreTickets.value[0]
    const phase = ticket?.status
    if (phase === 'queued' || phase === 'forming' || phase === 'matched') {
      journey.value = {
        phase,
        get destination() {
          return journeyText(ticket, 'matched_party_dungeon') || journeyText(ticket, 'preferred_dungeon') || ticket.preferred_dungeons?.[0]
        },
      }
      return
    }
    const current = rows.find(row => book.active.includes(row.id))
    if (!current && book.checkUntil > Date.now()) {
      journey.value = { phase: 'checking' }
      return
    }
    const row = current ?? rows.find(item => book.unread.includes(item.id))
    journey.value = row ? {
      phase: row.status, logId: row.id,
      get destination() { return journeyText(row, 'temporary_location_name') || journeyText(row, 'target_dungeon') || undefined },
    } : null
  }

  function schedule(immediate = false) {
    clearTimeout(timer)
    if (!available() || pending) return
    const delay = exploreTickets.value.length ? 1_000
      : book.checkUntil > Date.now() ? 2_000 : book.active.length ? 4_000 : 60_000
    timer = setTimeout(() => void refresh(false), immediate ? 0 : delay)
  }

  function refresh(manual = true): Promise<void> {
    if (!available()) return Promise.resolve()
    if (pending) return pending
    clearTimeout(timer)
    const controller = new AbortController()
    request = controller
    const current = () => !controller.signal.aborted && available()
    const poll = async () => {
      // The desk and the lamp share the same in-flight queue read. While waiting,
      // only poll the queue; scan the journal immediately on an actual disappearance.
      if (manual || !book.active.length || exploreTickets.value.length) await refreshExploreMatches()
      if (!current() || (!manual && exploreTickets.value.length && book.known !== null)) return
      const timeout = setTimeout(() => controller.abort(), 15_000)
      try {
        const page = await fetchJournalPage(id, 1, controller.signal)
        if (!current() || page.adventurerId !== id) return
        rows = page.items
        reconcileJournal(book, rows)
        save()
      } catch {
        // Preserve the last verified page. Network failure is not a failed expedition.
      } finally {
        clearTimeout(timeout)
      }
    }
    pending = poll().finally(() => {
      if (request !== controller) return
      request = undefined
      pending = undefined
      publish()
      schedule()
    })
    return pending
  }

  setExploreScope({
    id, available,
    changed(event) {
      const waiting = exploreTickets.value.length > 0
      const previous = book.waiting
      const before = book.checkUntil
      if (waiting || event === 'cancelled') book.checkUntil = 0
      // Missing ticket could also mean cancellation or expiry. Never derive a log ID
      // from a party/ticket number and never lock enrollment while checking.
      else if (previous || event === 'submitted') book.checkUntil = Date.now() + CHECK_MS
      book.waiting = waiting
      if (previous !== waiting || before !== book.checkUntil) save()
      publish()
      schedule(event !== 'updated' || (previous && !waiting))
    },
  })

  function resume() {
    if (available()) {
      void refresh()
      return
    }
    clearTimeout(timer)
    request?.abort()
    request = undefined
    pending = undefined
    pauseExploreReads()
  }

  const stop = watch([enabled, isLive], resume, { immediate: true, flush: 'sync' })
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('offline', resume)
  window.addEventListener('online', resume)
  return {
    id, refresh,
    markRead(logId: number) {
      // The detail can already be terminal while a slower list response is still in flight.
      book.read = [logId, ...book.read.filter(item => item !== logId)].slice(0, 40)
      book.unread = book.unread.filter(item => item !== logId)
      book.active = book.active.filter(item => item !== logId)
      save()
      publish()
    },
    dispose() {
      disposed = true
      stop()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('offline', resume)
      window.removeEventListener('online', resume)
      resume()
      setExploreScope(null)
      journey.value = null
    },
  }
}

let active: ReturnType<typeof track> | undefined
let stopBinding: (() => void) | undefined

/** One root owner. Scene loading merely pauses reads; changing account or character
 * synchronously invalidates the old scope, including stale GETs and POST results. */
export function useJourney(enabled: Ref<boolean>, adventurerId: Ref<number | null>, owner: Ref<string>) {
  stopBinding?.()
  setExploreScope(null)
  const stop = watch([owner, adventurerId, isSignedIn, guest], ([name, id, signedIn, preview], _, cleanup) => {
    if (!signedIn || preview || !name.trim() || !validId(id) || typeof window === 'undefined') return
    const scope = track(id, name.trim(), enabled)
    active = scope
    cleanup(() => {
      scope.dispose()
      active = undefined
    })
  }, { immediate: true, flush: 'sync' })
  stopBinding = stop
  if (getCurrentScope()) onScopeDispose(() => {
    if (stopBinding !== stop) return
    stop()
    stopBinding = undefined
  })
}

export function refreshJourney(): Promise<void> {
  return active?.refresh() ?? Promise.resolve()
}

/** Call only after the verified personal detail reached completed or failed. */
export function markJourneyRead(adventurerId: number, logId: number) {
  if (active?.id === adventurerId && validId(logId)) active.markRead(logId)
}

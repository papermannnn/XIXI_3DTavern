import { ref } from 'vue'
import { fetchDyingPending, type DyingState } from '../api/dying'
import { isLive } from './tavern-store'
import { guest, isSignedIn } from './auth-store'

/** Global pending-rescue snapshot. No enabled flag on the API: pending items ARE the signal. */
export const dyingPending = ref<DyingState[]>([])
export const dyingError = ref('')
export const dyingLoading = ref(false)
let timer: number | undefined
let inflight = false

export async function refreshDyingPending() {
  if (!isSignedIn.value || guest.value || !isLive.value || inflight) return
  inflight = true
  dyingLoading.value = true
  try {
    const { items } = await fetchDyingPending()
    dyingPending.value = items.filter(item => item.dying === true)
    dyingError.value = ''
  } catch (error) {
    // Keep the last verified pending list; surface only when there is nothing to show.
    if (!dyingPending.value.length) dyingError.value = error instanceof Error ? error.message : String(error)
  } finally {
    inflight = false
    dyingLoading.value = false
  }
}

export function startDyingPolling() {
  if (timer !== undefined) return
  timer = window.setInterval(() => {
    if (document.visibilityState !== 'hidden') void refreshDyingPending()
  }, 15_000)
  document.addEventListener('visibilitychange', onVisibility)
  void refreshDyingPending()
}

function onVisibility() {
  if (document.visibilityState === 'visible') void refreshDyingPending()
}

export function stopDyingPolling() {
  if (timer !== undefined) window.clearInterval(timer)
  timer = undefined
  document.removeEventListener('visibilitychange', onVisibility)
}

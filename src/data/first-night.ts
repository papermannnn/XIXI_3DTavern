import { reactive } from 'vue'
import type { VoiceId } from './audio'

/**
 * The First Night — a self-contained, authored opening story.
 * It never writes to the live tavern: real commissions and their rewards still
 * belong to the server. This slice only exists to make the first minute mean something.
 */

export type FirstNightStage = 'closed' | 'arrival' | 'hearing' | 'choice' | 'departing' | 'away' | 'returning' | 'report'
export type FirstNightChoice = 'lin' | 'shen'

export interface FirstNightOutcome {
  id: FirstNightChoice
  voice: VoiceId
  name: string
  role: string
  promise: string
  sendOff: string
  reportTitle: string
  reportLead: string
  reportBody: string
  keepsake: string
  closing: string
}

// One subtitle line paired with the clip that speaks it: text and voice can never drift apart.
export interface FirstNightScriptLine {
  text: string
  voice: VoiceId
}

export const FIRST_NIGHT_SCRIPT: FirstNightScriptLine[] = [
  { text: 'You keep the lamp lit after midnight. Good.', voice: 'mara-lamp' },
  { text: 'At midnight, the bell beneath Pine Hollow rang. The shrine has been sealed for twenty years. My brother went up to see who rang it.', voice: 'mara-bell' },
  { text: "He hasn't come back.", voice: 'mara-brother' },
]

// Kept for existing call sites: the subtitle list is now derived from the script above.
export const FIRST_NIGHT_LINES = FIRST_NIGHT_SCRIPT.map(line => line.text)

export const FIRST_NIGHT_OUTCOMES: Record<FirstNightChoice, FirstNightOutcome> = {
  lin: {
    id: 'lin',
    voice: 'lin',
    name: 'Lin Qiao',
    role: 'A wandering sword',
    promise: 'She has walked the pine road before. She does not promise lightly.',
    sendOff: 'Lin Qiao takes the lamp without a word. The latch clicks shut behind her.',
    reportTitle: 'The lamp in the sealed shrine',
    reportLead: 'Lin Qiao comes back before dawn.',
    reportBody: 'Her sleeve is wet to the elbow. In her palm lies a brass bell-clapper, warm as a coal. “The shrine was empty,” she says. “But there was a lamp burning inside. Someone had just lit it.”',
    keepsake: 'A bell-clapper, still warm',
    closing: 'Mara does not touch her tea. She is looking at the door.',
  },
  shen: {
    id: 'shen',
    voice: 'shen',
    name: 'Shen An',
    role: "The apothecary's apprentice",
    promise: 'He knows every root in that forest. He has never gone alone.',
    sendOff: 'Shen An holds the lamp with both hands. The latch clicks shut behind him.',
    reportTitle: 'The bell answered',
    reportLead: 'Shen An comes back at first light.',
    reportBody: 'His boots are full of cold water. He sets a pine cone on the table—black as iron, rimed with frost. “It answered me,” he whispers. “The bell. It said my name. Twice.”',
    keepsake: 'A black pine cone, cold to the touch',
    closing: 'For a moment, the lamp gutters. Then the frost begins to melt.',
  },
}

const STORAGE_KEY = 'xianxia.first-night.v1'

interface StoredFirstNight {
  seen: boolean
  completed: boolean
  choice: FirstNightChoice | null
}

function readStored(): StoredFirstNight {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) throw new Error('empty')
    const parsed = JSON.parse(raw) as Partial<StoredFirstNight>
    const choice = parsed.choice === 'lin' || parsed.choice === 'shen' ? parsed.choice : null
    return { seen: Boolean(parsed.seen), completed: Boolean(parsed.completed && choice), choice }
  } catch {
    return { seen: false, completed: false, choice: null }
  }
}

const stored = readStored()

export const firstNight = reactive({
  stage: 'closed' as FirstNightStage,
  choice: stored.completed ? stored.choice : null,
  keepsake: stored.completed ? stored.choice : null,
  seen: stored.seen,
  completed: stored.completed,
})

let timer: number | null = null

function clearTimer() {
  if (timer !== null) window.clearTimeout(timer)
  timer = null
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ seen: firstNight.seen, completed: firstNight.completed, choice: firstNight.keepsake }))
  } catch {
    // Private browsing can reject storage; the opening still works for this session.
  }
}

export function beginFirstNight() {
  clearTimer()
  // A replay is a draft until the final page has been read.
  firstNight.choice = null
  firstNight.stage = 'arrival'
}

export function goToHearing() {
  if (firstNight.stage === 'arrival') firstNight.stage = 'hearing'
}

export function goToChoice() {
  if (firstNight.stage === 'hearing') firstNight.stage = 'choice'
}

export function chooseFirstNight(choice: FirstNightChoice) {
  if (firstNight.stage !== 'choice') return
  firstNight.choice = choice
  firstNight.stage = 'departing'
  clearTimer()
  timer = window.setTimeout(() => {
    if (firstNight.stage === 'departing') firstNight.stage = 'away'
    timer = null
  }, 3300)
}

export function waitForFirstNightReturn() {
  if (firstNight.stage !== 'away') return
  firstNight.stage = 'returning'
  clearTimer()
  timer = window.setTimeout(() => {
    if (firstNight.stage === 'returning') firstNight.stage = 'report'
    timer = null
  }, 2700)
}

export function finishFirstNight() {
  if (firstNight.stage !== 'report' || !firstNight.choice) return
  clearTimer()
  firstNight.keepsake = firstNight.choice
  firstNight.stage = 'closed'
  firstNight.seen = true
  firstNight.completed = true
  persist()
}

export function skipFirstNight() {
  clearTimer()
  firstNight.choice = firstNight.keepsake
  firstNight.stage = 'closed'
  firstNight.seen = true
  persist()
}

export function firstNightOutcome(): FirstNightOutcome | null {
  return firstNight.choice ? FIRST_NIGHT_OUTCOMES[firstNight.choice] : null
}

export function replayFirstNight() {
  beginFirstNight()
}

export function cancelFirstNightTimers() {
  clearTimer()
}

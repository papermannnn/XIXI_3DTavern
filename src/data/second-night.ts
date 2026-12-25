import { computed, reactive } from 'vue'
import { firstNight, type FirstNightChoice } from './first-night'
import type { VoiceId } from './audio'

export type SecondNightStage = 'closed' | 'arrival' | 'clue' | 'choice' | 'answering' | 'report'
export type SecondNightEnding = 'knock' | 'listen'
type Stage = SecondNightStage
type Ending = SecondNightEnding

// The clips the current page speaks, in order. Single source for the component and the probe.
export function secondNightVoiceCues(stage: SecondNightStage, ending: SecondNightEnding | null): VoiceId[] {
  if (stage === 'arrival') return ['mara-childhood']
  if (stage === 'choice') return ['mara-reply']
  if (stage !== 'report' || !ending) return []
  return ending === 'knock'
    ? ['brother', 'mara-bridge', 'mara-market']
    : ['mara-verse', 'mara-market']
}

interface SavedNight {
  seen: boolean
  completed: boolean
  sourceChoice: FirstNightChoice | null
  ending: Ending | null
}

const STORAGE_KEY = 'xianxia.second-night.v1'

function readSaved(): SavedNight {
  const empty = { seen: false, completed: false, sourceChoice: null, ending: null }
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SavedNight> | null
    if (saved?.completed === true && (saved.sourceChoice === 'lin' || saved.sourceChoice === 'shen')
      && (saved.ending === 'knock' || saved.ending === 'listen')) {
      return { seen: true, completed: true, sourceChoice: saved.sourceChoice, ending: saved.ending }
    }
    return { ...empty, seen: saved?.seen === true }
  } catch {
    return empty
  }
}

// Only the last finished reading survives a reload. The current branch is a draft.
export const secondNight = reactive({
  ...readSaved(),
  stage: 'closed' as Stage,
  keepsake: null as FirstNightChoice | null,
  response: null as Ending | null,
})

export const secondNightUnlocked = computed(() => firstNight.stage === 'closed' && firstNight.completed && !!firstNight.keepsake)
export const secondNightLabel = computed(() => secondNight.completed && secondNight.sourceChoice === firstNight.keepsake
  ? 'Replay the second night' : 'Read the second night')

export const teaNotes = {
  lin: 'The tea master has woven the thread into a new wick. The flame bends towards the mountain.',
  shen: 'The tea master has planted the seed in a cup. Two green needles are already poking through the soil.',
}

export const clues = {
  lin: {
    title: 'The thread in the wick',
    text: 'A strand from the brass bell-clapper burns in the lamp. Mara knows the knot. She tied it around her brother’s wrist the day he left. The flame bends uphill. Two taps sound inside the cup.',
  },
  shen: {
    title: 'Two green needles',
    text: 'The seed from the black pine cone has put down roots in a teacup. One green needle brushes the rim, then the other. Two taps. The tea freezes around them.',
  },
}

export const endings = {
  knock: {
    answer: 'You tap the rim once. A drop of rain jumps out of the cup. Then a voice comes through, so close that Mara leans back.',
    title: 'The low bridge',
    text: '“Tell my sister I took the low bridge.” Mara draws a line through the shrine on her map. “That bridge has been under water for twenty years.”',
  },
  listen: {
    answer: 'You leave the lamp lit. Between the taps you hear a man humming. Mara finishes the tune under her breath.',
    title: 'The last verse',
    text: '“Mother made that up for us,” Mara says. “He always forgot the last verse.” From the empty cup, her brother sings it back to her, word for word.',
  },
}

function persist() {
  const { seen, completed, sourceChoice, ending } = secondNight
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ seen, completed, sourceChoice, ending }))
  } catch {
    // A blocked store should not interrupt a reading.
  }
}

export function beginSecondNight() {
  if (!secondNightUnlocked.value || secondNight.stage !== 'closed') return
  secondNight.keepsake = firstNight.keepsake
  secondNight.stage = 'arrival'
}

export function advanceSecondNight() {
  if (secondNight.stage === 'arrival') secondNight.stage = 'clue'
  else if (secondNight.stage === 'clue') secondNight.stage = 'choice'
  else if (secondNight.stage === 'answering') secondNight.stage = 'report'
}

export function answerSecondNight(response: Ending) {
  if (secondNight.stage !== 'choice') return
  secondNight.response = response
  secondNight.stage = 'answering'
}

export function closeSecondNight() {
  if (secondNight.stage === 'closed') return
  if (secondNight.stage === 'report' && secondNight.response && secondNight.keepsake) {
    secondNight.sourceChoice = secondNight.keepsake
    secondNight.ending = secondNight.response
    secondNight.completed = true
  }
  secondNight.seen = true
  persist()
  secondNight.stage = 'closed'
  secondNight.keepsake = null
  secondNight.response = null
}

import { computed, ref } from 'vue'
import { locale } from './i18n'
import { appearanceOf, type Look } from './appearance'

export type EvidenceAct = 'forge' | 'portrait' | 'atlas'
export type ArtifactKind = 'sword' | 'lantern' | 'pendant'
export type ArtifactCue = 'tide' | 'ember' | 'mist'

export interface EvidenceText {
  zh: string
  en: string
}

export interface EvidenceRecipe {
  id: string
  name: EvidenceText
  kind: ArtifactKind
  cue: ArtifactCue
  rarity: 'rare' | 'epic' | 'legendary'
  mentor: EvidenceText
  materials: EvidenceText[]
  description: EvidenceText
  signature: EvidenceText
  quote: EvidenceText
  carriedBy: string
}

export interface EvidencePartyMember {
  id: number
  name: string
  role: EvidenceText
  pact: EvidenceText
  pactOutcome: EvidenceText
  recipeId: string
  look: Look
}

export interface EvidenceWorldChange {
  id: string
  recipeId: string
  title: EvidenceText
  before: EvidenceText
  after: EvidenceText
  excerpt: EvidenceText
  source: EvidenceText
}

export const EVIDENCE_RECIPES: EvidenceRecipe[] = [
  {
    id: 'tide-sword',
    name: { zh: '听潮', en: 'Tide Listener' },
    kind: 'sword',
    cue: 'tide',
    rarity: 'epic',
    mentor: { zh: '百艺阁 · 闻烛先生', en: 'Artisans’ Hall · Master Wenzhu' },
    materials: [
      { zh: '沉潮木', en: 'Tide-soaked wood' },
      { zh: '青鳞铁', en: 'Azure-scale iron' },
    ],
    description: {
      zh: '一柄会记住水声的短剑。剑脊上的潮纹只在真正的渡口附近亮起。',
      en: 'A short sword that remembers water. Its tide marks glow only near a true crossing.',
    },
    signature: { zh: '潮痕 · 破开缠桥的墨藤', en: 'Tide mark · cuts through bridge-binding inkvine' },
    quote: {
      zh: '青鳞铁性寒，沉潮木却肯吸水。成了，叫它「听潮」吧——剑上的这道潮痕别磨掉。',
      en: 'The iron is cold, but the tide wood still drinks. It lives. Call it Tide Listener—and do not polish away that mark.',
    },
    carriedBy: '苏问雪',
  },
  {
    id: 'night-lantern',
    name: { zh: '照夜', en: 'Night Beacon' },
    kind: 'lantern',
    cue: 'ember',
    rarity: 'rare',
    mentor: { zh: '器灵导师 · 衡舟', en: 'Spirit-forge mentor · Hengzhou' },
    materials: [
      { zh: '栖霞铜', en: 'Sunset copper' },
      { zh: '不灭火绒', en: 'Everflame tinder' },
    ],
    description: {
      zh: '灯芯不借风势，只照归路。带它的人总能在雾里找到最后一盏灯。',
      en: 'Its wick needs no wind. It lights the way home, even when the fog hides the last lantern.',
    },
    signature: { zh: '归火 · 让荒祠重新亮起', en: 'Returning ember · relights a forgotten shrine' },
    quote: {
      zh: '灯不是为了照亮前路，是为了让走散的人知道哪里还有人等。',
      en: 'A lantern is not only for the road ahead. It tells the lost where someone is still waiting.',
    },
    carriedBy: '陆小满',
  },
  {
    id: 'mountain-pendant',
    name: { zh: '归岚佩', en: 'Homeward Mist' },
    kind: 'pendant',
    cue: 'mist',
    rarity: 'legendary',
    mentor: { zh: '百艺阁 · 闻烛先生', en: 'Artisans’ Hall · Master Wenzhu' },
    materials: [
      { zh: '雾松子', en: 'Mist-pine seed' },
      { zh: '伏波青玉', en: 'Wave-resting jade' },
    ],
    description: {
      zh: '遇雾吐出一线松香，能把走过的路从山气里辨出来。',
      en: 'It releases a thread of pine scent in fog, distinguishing roads already travelled from mountain air.',
    },
    signature: { zh: '松香 · 为迷路者留下一条路', en: 'Pine trail · leaves a route for the lost' },
    quote: {
      zh: '别问它能挡多少劫。先把你想带回家的人记住，玉才知道该照向哪里。',
      en: 'Do not ask how many calamities it can stop. Tell the jade whom you mean to bring home, and it will know where to shine.',
    },
    carriedBy: '顾长风',
  },
]

function forcedLook(name: string, gender: 'Female' | 'Male'): Look {
  return { ...appearanceOf(name), gender }
}

export const EVIDENCE_PARTY: EvidencePartyMember[] = [
  {
    id: 1001,
    name: '苏问雪',
    role: { zh: '剑修 · 破局', en: 'Sword cultivator · opening the way' },
    pact: { zh: '桥通之前，不退。', en: 'I will not retreat before the bridge is open.' },
    pactOutcome: { zh: '桥已通。她以听潮劈开墨藤，没有后退一步。', en: 'The bridge is open. She split the inkvine with Tide Listener and did not take a step back.' },
    recipeId: 'tide-sword',
    look: forcedLook('苏问雪', 'Female'),
  },
  {
    id: 1003,
    name: '陆小满',
    role: { zh: '丹修 · 护行', en: 'Alchemist · keeping the party alive' },
    pact: { zh: '先救伤者，再问来处。', en: 'Save the wounded first; ask where they came from later.' },
    pactOutcome: { zh: '她先在荒祠里救起迷路的孩子，才问那盏灯为何熄灭。', en: 'She first led a lost child out of the shrine, then asked why its lantern had gone dark.' },
    recipeId: 'night-lantern',
    look: forcedLook('陆小满', 'Female'),
  },
  {
    id: 1004,
    name: '顾长风',
    role: { zh: '符修 · 认路', en: 'Talismanist · finding the way home' },
    pact: { zh: '把每一个人带回灯下。', en: 'Bring everyone back beneath the lanterns.' },
    pactOutcome: { zh: '雾退时他留在最后，点清了每一个人的名字。', en: 'When the mist lifted he stayed behind to call back every name.' },
    recipeId: 'mountain-pendant',
    look: forcedLook('顾长风', 'Male'),
  },
]

export const EVIDENCE_WORLD_CHANGES: EvidenceWorldChange[] = [
  {
    id: 'bridge',
    recipeId: 'tide-sword',
    title: { zh: '青芜渡 · 断桥重通', en: 'Qingwu Crossing · The bridge returns' },
    before: { zh: '桥心断在黑藤里，渡船不再靠岸。', en: 'The bridge is caught in black vine; no ferry comes close.' },
    after: { zh: '旧桥板被潮水托回，第一盏渡灯重新挂上了桥头。', en: 'The old planks rise with the tide, and the first crossing lantern is hung again.' },
    excerpt: {
      zh: '苏问雪以「听潮」剖开缠在桥心的墨藤，沉在渡底的旧桥板一块块浮了上来。',
      en: 'Su Wenxue used Tide Listener to split the inkvine at the bridge heart; old planks rose from the crossing, one by one.',
    },
    source: { zh: '来自「青芜渡 · 听潮之约」', en: 'From “Qingwu Crossing · Covenant of the Tide”' },
  },
  {
    id: 'shrine',
    recipeId: 'night-lantern',
    title: { zh: '荒祠 · 归火重明', en: 'The roadside shrine · A returning ember' },
    before: { zh: '荒祠只剩一口冷井，檐下的旧灯已经三年未亮。', en: 'Only a cold well remains; the old eave lantern has been dark for three years.' },
    after: { zh: '「照夜」点亮了祠檐，往来的人终于有了可以停步的地方。', en: 'Night Beacon relights the shrine, giving travellers a place to stop again.' },
    excerpt: {
      zh: '陆小满把「照夜」挂上檐角，火光没有惊动雾，反而把井沿那行旧字照了出来。',
      en: 'Lu Xiaoman hung Night Beacon beneath the eave. The flame did not disturb the fog; it revealed an old line carved beside the well.',
    },
    source: { zh: '来自「青芜渡 · 听潮之约」', en: 'From “Qingwu Crossing · Covenant of the Tide”' },
  },
  {
    id: 'mist',
    recipeId: 'mountain-pendant',
    title: { zh: '松岚林 · 雾开一线', en: 'Pine-mist grove · A road through the fog' },
    before: { zh: '山雾遮住旧路，猎户只能绕行三十里。', en: 'Mountain fog hides the old road, forcing hunters to take a thirty-li detour.' },
    after: { zh: '「归岚佩」留下松香路标，林子第一次露出通往渡口的路。', en: 'Homeward Mist leaves a pine-scented trail, revealing the road to the crossing for the first time.' },
    excerpt: {
      zh: '顾长风将「归岚佩」系在石碑上，松香顺着风散开。终日不散的雾，第一次让开了一条归路。',
      en: 'Gu Changfeng tied Homeward Mist to the stone marker. Pine scent travelled with the wind, and the fog finally opened a road home.',
    },
    source: { zh: '来自「青芜渡 · 听潮之约」', en: 'From “Qingwu Crossing · Covenant of the Tide”' },
  },
]

export const evidenceText = (text: EvidenceText) => text[locale.value]

// Local chapter only. Neither the IDs nor the equipment in this book describe an account.
type Journey = { gear: string[]; vows: string[]; photo: string; at: number }
interface Ledger {
  selected: string
  forged: string[]
  worn: string[]
  vows: string[]
  photo: string
  away: Journey | null
  history: Journey[]
}

const fresh = (): Ledger => ({ selected: EVIDENCE_RECIPES[0].id, forged: [], worn: [], vows: [], photo: '', away: null, history: [] })
const book = ref(fresh())
export const ledger = computed(() => book.value)
export const storageStatus = ref<'saved' | 'memory' | 'no-photo'>('saved')
export const selectedRecipe = computed(() => recipeFor(ledger.value.selected))
export const recipeFor = (id: string) => EVIDENCE_RECIPES.find(item => item.id === id) ?? EVIDENCE_RECIPES[0]
export const currentTrip = computed(() => ledger.value.away ?? ledger.value.history[0])
export const changedPlaces = computed(() => EVIDENCE_WORLD_CHANGES
  .filter(change => ledger.value.history.some(trip => trip.gear.includes(change.recipeId))).map(change => change.id))
export const nextAct = computed<EvidenceAct>(() => ledger.value.away ? 'atlas' : ledger.value.worn.length ? 'portrait' : 'forge')

// The first journey to use each artifact leaves a permanent mark; later journeys keep it.
export function originOf(recipeId: string) {
  return ledger.value.history.slice().reverse().find(trip => trip.gear.includes(recipeId))
}

let key = ''
const memory = new Map<string, Ledger>()
function filtered(ids: unknown, allow: string[]) {
  if (!Array.isArray(ids)) return []
  return allow.filter(id => ids.includes(id))
}
const readPhoto = (src: unknown) => typeof src === 'string' && src.length <= 650000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(src) ? src : ''
function restore(): Ledger {
  const recovered = fresh()
  try {
    const stored = JSON.parse(localStorage.getItem(key) || 'null')
    if (!stored || typeof stored !== 'object') return recovered
    const ids = EVIDENCE_RECIPES.map(recipe => recipe.id)
    recovered.selected = recipeFor(stored.selected).id
    recovered.forged = filtered(stored.forged, ids)
    recovered.worn = filtered(stored.worn, recovered.forged)
    recovered.vows = filtered(stored.vows, ids)
    recovered.photo = readPhoto(stored.photo)
    function voyage(record: Partial<Journey> | null): Journey | null {
      const gear = filtered(record?.gear, recovered.forged)
      if (!gear.length || !record || !Number.isSafeInteger(record.at) || !(record.at! > 0 && record.at! < 8640000000000000)) return null
      return { gear, vows: filtered(record.vows, ids), at: record.at!, photo: readPhoto(record.photo) }
    }
    if (Array.isArray(stored.history)) {
      for (const raw of stored.history.slice(0, ids.length)) {
        const trip = voyage(raw)
        if (trip) recovered.history.push(trip)
      }
    }
    recovered.away = voyage(stored.away)
    if (recovered.away) {
      recovered.worn = recovered.away.gear.slice()
      recovered.vows = recovered.away.vows.slice()
      recovered.photo = recovered.away.photo
    }
  } catch { /* Corrupt or unavailable storage never blocks opening the book. */ }
  return recovered
}

export function setEvidenceScope(account: number | null) {
  const next = 'xianxia.evidence.ledger.v2:' + (account ?? 'guest')
  if (next === key) return
  key = next
  storageStatus.value = 'saved'
  book.value = memory.get(key) ?? restore()
}

function persist() {
  const state = ledger.value
  try {
    localStorage.setItem(key, JSON.stringify(state))
    memory.delete(key)
    storageStatus.value = 'saved'
  } catch {
    // Keep progress even if images exhaust the quota. Never save to an account endpoint.
    memory.set(key, state)
    try {
      localStorage.setItem(key, JSON.stringify(state, (field, value) => field === 'photo' ? '' : value))
      storageStatus.value = 'no-photo'
    } catch { storageStatus.value = 'memory' }
  }
}

export function selectRecipe(id: string) {
  book.value.selected = recipeFor(id).id
  persist()
}

export function forge(id: string) {
  const state = book.value
  if (state.away || !EVIDENCE_RECIPES.some(recipe => recipe.id === id) || state.forged.includes(id)) return
  state.forged.push(id)
  if (!state.vows.includes(id)) state.vows.push(id)
  toggleGear(id)
}

export function toggleGear(id: string) {
  const state = book.value
  if (state.away || !state.forged.includes(id)) return
  state.worn = state.worn.includes(id) ? state.worn.filter(item => item !== id) : [...state.worn, id]
  state.photo = ''
  persist()
}

export function toggleVow(id: string) {
  const state = book.value
  if (state.away || !EVIDENCE_RECIPES.some(recipe => recipe.id === id)) return
  state.vows = state.vows.includes(id) ? state.vows.filter(item => item !== id) : [...state.vows, id]
  state.photo = ''
  persist()
}

export function keepPhoto(src: string) {
  if (book.value.away || !readPhoto(src)) return false
  book.value.photo = src
  persist()
  return true
}

export const canDepart = computed(() => !ledger.value.away && ledger.value.worn.length > 0)
export function depart() {
  if (!canDepart.value) return
  const state = book.value
  state.away = { gear: [...state.worn], vows: state.vows.filter(id => state.worn.includes(id)), at: Date.now(), photo: state.photo }
  persist()
}

export function settle() {
  const state = book.value
  if (!state.away) return
  state.history.unshift(state.away)
  if (state.history.length > 8) state.history.length = 8
  // Keep the ledger comfortably inside browser storage: only the newest three trips retain a photo.
  for (let index = 3; index < state.history.length; index++) {
    if (state.history[index].photo) state.history[index] = { ...state.history[index], photo: '' }
  }
  state.away = null
  state.photo = ''
  persist()
}

export function resetEvidenceLedger() {
  book.value = fresh()
  persist()
}

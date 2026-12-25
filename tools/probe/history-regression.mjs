/**
 * History-roster regression: fallen/archived characters keep a journal entry point.
 * Runs entirely in memory with the real Vue SFCs; no server, no network, no writes.
 * Run: node tools/probe/history-regression.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as Vue from 'vue'
import { parse, compileScript } from '@vue/compiler-sfc'
import ts from 'typescript'

const { ref, reactive, computed, h, nextTick, createRenderer } = Vue

// The probes mount real components, so give their lifecycle hooks inert browser globals.
globalThis.window ??= { setInterval: () => 0, clearInterval() {}, setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} }
globalThis.document ??= { hidden: false, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
try { Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true }) } catch { /* keep the runtime one */ }
const settle = async (rounds = 6) => { for (let i = 0; i < rounds; i += 1) { await new Promise(setImmediate); await nextTick() } }
const validId = id => typeof id === 'number' && Number.isSafeInteger(id) && id > 0

// ── module loader: real source text, stubbed dependency edges ──────────────
function loadSource(path, deps, sfc) {
  const source = sfc
    ? compileScript(parse(readFileSync(path, 'utf8'), { filename: path }).descriptor, { id: 'history', inlineTemplate: true }).content
    : readFileSync(path, 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  const tail = sfc ? 'export default exports.default' : 'export default exports'
  const wrapper = ['const exports = {};', 'const __deps = globalThis.__historyDeps;', 'const require = (p) => __deps[p] ?? {};', js, tail].join('\n')
  globalThis.__historyDeps = deps
  return import('data:text/javascript;base64,' + Buffer.from(wrapper).toString('base64'))
}

// ── host renderer ─────────────────────────────────────────────────────────
const host = (tag, props = {}) => ({ tag, props: { ...props }, children: [], text: '' })
const renderer = createRenderer({
  createElement: tag => host(tag),
  createText: text => host('#text', { text }),
  createComment: text => host('#comment', { text }),
  insert(node, parent, anchor) {
    node.parent = parent
    const index = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
  },
  remove(node) { if (node.parent) node.parent.children = node.parent.children.filter(child => child !== node) },
  setText(node, text) { node.text = text },
  setElementText(node, text) { node.text = text; node.children = [] },
  parentNode: node => node.parent,
  nextSibling: node => { const siblings = node.parent?.children ?? []; return siblings[siblings.indexOf(node) + 1] },
  patchProp(node, key, _previous, next) { node.props[key] = next },
  setScopeId() {},
  insertStaticContent(_content, parent) {
    // Hoisted content is re-inserted on every mount; a fresh host node keeps trees apart.
    const node = host('#static')
    node.parent = parent
    parent.children.push(node)
    return [node, node]
  },
})

function flatten(rootNode) {
  const out = []
  const stack = [rootNode]
  const seen = new Set()
  while (stack.length) {
    const node = stack.pop()
    if (seen.has(node)) throw new Error('cyclic host tree at ' + node.tag)
    seen.add(node)
    out.push(node)
    for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i])
  }
  return out
}
const nodes = root => flatten(root)
const byProp = (root, key, value) => nodes(root).find(node => node.props[key] === value)

function mount(component, props = {}) {
  const root = host('root')
  const app = renderer.createApp(component, props)
  app.mount(root)
  return { root, unmount: () => app.unmount() }
}

// ── 1. GET /list normalization ────────────────────────────────────────────
const clientApi = (await loadSource('src/api/client.ts', {})).default
const { ApiError } = clientApi
const client = { payload: [], calls: [], failure: null }
const characterApi = (await loadSource('src/api/journal-characters.ts', {
  './client': { apiRequest: async (path) => { client.calls.push(path); if (client.failure) throw client.failure; return client.payload } },
})).default
const { ownedCharacters, fetchOwnedCharacters, isHistorical } = characterApi

assert.deepEqual(ownedCharacters([]), [], 'verified empty roster stays empty')
const mixed = [
  { id: 42, name: ' Qingxuan ', status: 'dead', level: 3 },
  { id: 43, name: 'Archivist', status: 'archived' },
  { id: 44, name: 'Beacon', status: 'idle' },
]
assert.deepEqual(ownedCharacters(mixed), [
  { id: 42, name: 'Qingxuan', status: 'dead', level: 3 },
  { id: 43, name: 'Archivist', status: 'archived', level: undefined },
  { id: 44, name: 'Beacon', status: 'idle', level: undefined },
], 'dead and archived characters survive normalization')
assert.equal(isHistorical({ status: 'dead' }) && isHistorical({ status: 'archived' }), true)
assert.equal(isHistorical({ status: 'idle' }), false)
for (const [label, rows] of [
  ['duplicate ids', [{ id: 1, name: 'A' }, { id: 1, name: 'B' }]],
  ['missing name', [{ id: 1, name: '  ' }]],
  ['invalid id', [{ id: 0, name: 'A' }]],
  ['not an array', { items: [] }],
]) assert.equal(ownedCharacters(rows), undefined, label + ' is unavailable, never empty')

client.payload = mixed
assert.equal((await fetchOwnedCharacters()).length, 3)
assert.deepEqual(client.calls, ['/list'], 'reads the owner-only roster route')
client.payload = [{ id: 'x', name: 'A' }]
await assert.rejects(() => fetchOwnedCharacters(), /Unable to read your adventurers/)
client.payload = []
client.failure = new Error('service unreachable')
await assert.rejects(() => fetchOwnedCharacters(), /service unreachable/)
client.failure = null

// ── shared component stubs ────────────────────────────────────────────────
const Stub = name => ({ name, render: () => h('i', { 'data-stub': name }) })
const CharacterStub = { props: ['roster', 'onboarding'], render: () => h('b', { 'data-stub': 'character-panel' }) }
const JournalStub = {
  props: ['adventurerId', 'initialLogId'],
  render() { return h('i', { 'data-stub': 'journal', adventurerId: this.adventurerId, initialLogId: this.initialLogId }) },
}

// ── 2. Enrollment ─────────────────────────────────────────────────────────
const auth = { session: ref({ user: { id: 7 } }), displayName: ref('Tester'), guest: ref(false), isSignedIn: ref(true) }
const tavern = {
  isLive: ref(true),
  mainAdventurerId: ref(null),
  refreshCalls: 0,
  roster: { main_adventurer_id: null, candidates: [] },
  invalidateRoster() { tavern.mainAdventurerId.value = null },
  async refreshMainAdventurer() { tavern.refreshCalls += 1; return tavern.roster },
}
const enrollDeps = {
  'vue': Vue,
  '../api/client': clientApi,
  '../data/auth-store': auth,
  '../data/tavern-store': tavern,
  '../api/journal-characters': characterApi,
  './CharacterPanel.vue': { default: CharacterStub },
}
const enrollment = (await loadSource('src/components/Enrollment.vue', enrollDeps, true)).default

async function runEnrollment(listPayload, listFailure = null) {
  const events = []
  tavern.roster = { main_adventurer_id: null, candidates: [] }
  tavern.refreshCalls = 0
  client.payload = listPayload
  client.failure = listFailure
  const view = mount(enrollment, { onDone: () => events.push('done') })
  await settle()
  const snapshot = {
    events,
    panel: Boolean(byProp(view.root, 'data-stub', 'character-panel')),
    retry: Boolean(byProp(view.root, 'data-action', 'onboarding-retry')),
  }
  view.unmount()
  return snapshot
}

assert.deepEqual(await runEnrollment([]), { events: [], panel: true, retry: false }, 'a truly empty account still forms a character')
assert.deepEqual(await runEnrollment([{ id: 42, name: 'Qingxuan', status: 'dead' }]), { events: ['done'], panel: false, retry: false }, 'a fallen character lets the player back into the hall')
assert.deepEqual(await runEnrollment([{ id: 43, name: 'Archivist', status: 'archived' }]), { events: ['done'], panel: false, retry: false }, 'an archived character keeps the journal reachable')
assert.deepEqual(await runEnrollment([], new Error('service unreachable')), { events: [], panel: false, retry: true }, 'an unread roster offers retry instead of the creation form')
assert.deepEqual(await runEnrollment([], new ApiError('not found', { status: 404, code: 404, kind: 'http' })), { events: [], panel: true, retry: false }, 'a runtime without the owner roster keeps the creation form')

// ── 3. AdventurePanel ─────────────────────────────────────────────────────
const firstNight = reactive({ keepsake: 'lin', stage: 'closed', completed: true, seen: true })
const secondNight = reactive({ completed: false, stage: 'closed', ending: null, sourceChoice: null })
const adventureDeps = {
  'vue': Vue,
  '../api/client': clientApi,
  '../data/auth-store': { guest: ref(false) },
  '../data/first-night': { firstNight, FIRST_NIGHT_OUTCOMES: { lin: { id: 'lin', keepsake: 'k', reportTitle: 't', reportLead: 'l', reportBody: 'b' } } },
  '../data/second-night': { secondNight, endings: {}, secondNightLabel: computed(() => 'Read the second night'), secondNightUnlocked: ref(false) },
  '../data/tavern-store': tavern,
  './PartyPanel.vue': { default: Stub('PartyPanel') },
  '../data/folio': { openPost() {}, openProfile() {} },
  '../api/journal': { validId },
  '../data/party-store': { partyInvitationCount: ref(0) },
  '../data/adventure-store': { board: ref(null), busy: ref(false), errorText: ref(''), message: ref(''), mine: ref(null), tiers: ref([]), cancelMine() {}, claimMine() {}, openBoard: async () => {}, refreshBoard: async () => {}, resetAdventure() {}, takeCommission() {} },
  '../data/explore-store': { exploreBusy: ref(false), exploreChoice: ref(''), exploreDungeons: ref([]), exploreError: ref(''), exploreFor: ref(null), exploreLoading: ref(false), exploreNotice: ref(''), exploreTickets: ref([]), leaveQueue() {}, loadExplore: async () => {}, startSolo: async () => {} },
  '../data/journey': { journey: ref(null), refreshJourney: async () => {} },
  './CharacterPanel.vue': { default: CharacterStub },
  './JournalPanel.vue': { default: JournalStub },
  './PlayerStatusPanel.vue': { default: Stub('PlayerStatusPanel') },
  '../api/adventure': {},
  '../api/explore': {},
  '../api/journal-characters': characterApi,
}
const desk = (await loadSource('src/components/AdventurePanel.vue', adventureDeps, true)).default
const dead = { id: 42, name: 'Qingxuan', status: 'dead' }
const archived = { id: 43, name: 'Archivist', status: 'archived' }

async function openDesk(props, listPayload, roster = { main_adventurer_id: null, candidates: [] }, failure = null) {
  tavern.roster = roster
  tavern.mainAdventurerId.value = roster.main_adventurer_id ?? roster.candidates?.[0]?.id ?? null
  tavern.refreshCalls = 0
  client.payload = listPayload
  client.failure = failure
  const view = mount(desk, props)
  await settle()
  const journal = byProp(view.root, 'data-stub', 'journal')
  return {
    root: view.root,
    journal: journal ? { adventurerId: journal.props.adventurerId, initialLogId: journal.props.initialLogId } : null,
    picker: Boolean(byProp(view.root, 'data-journal-characters', '')),
    noCharacter: Boolean(byProp(view.root, 'data-desk-pane', 'no-character')),
    historyError: Boolean(byProp(view.root, 'data-journal-history-error', '')),
    missingLetter: Boolean(byProp(view.root, 'data-journal-missing-letter', '')),
    main: tavern.mainAdventurerId.value,
    unmount: view.unmount,
  }
}

// A letter from a fallen character: its journal opens, the hint survives, no main is set.
const letter = await openDesk({ initialTab: 'journal', initialAdventurerId: 42, initialLogId: 77 }, [dead])
assert.deepEqual(letter.journal, { adventurerId: 42, initialLogId: 77 }, 'the letter opens the fallen character’s journal')
assert.equal(letter.main, null, 'a historical character is never made the main adventurer')
assert.equal(letter.picker, true, 'the character picker marks historical records')
assert.equal(byProp(letter.root, 'data-character-id', 42).props['data-character-status'], 'dead')
letter.unmount()

// No letter at all: a single fallen character is still readable from Adventure log.
const bare = await openDesk({ initialTab: 'journal' }, [dead])
assert.deepEqual(bare.journal, { adventurerId: 42, initialLogId: undefined }, 'the only historical character is the default journal')
bare.unmount()

// Several historical characters: the player chooses; nothing is guessed.
const multiple = await openDesk({ initialTab: 'journal', initialAdventurerId: 43, initialLogId: 9 }, [dead, archived])
assert.deepEqual(multiple.journal, { adventurerId: 43, initialLogId: 9 }, 'the lettered archived character is selected explicitly')
assert.equal(Boolean(byProp(multiple.root, 'data-character-id', 42) && byProp(multiple.root, 'data-character-id', 43)), true)
multiple.unmount()

// A letter naming an adventurer this account does not list is reported, never guessed.
const foreign = await openDesk({ initialTab: 'journal', initialAdventurerId: 99, initialLogId: 5 }, [dead])
assert.equal(foreign.journal.adventurerId, 42, 'the foreign letter does not hijack the journal')
assert.equal(foreign.missingLetter, true, 'the stale letter is explained')
assert.equal(foreign.journal.initialLogId, undefined)
foreign.unmount()

// Travel tabs refuse a historical character instead of pretending it can set out.
const travels = await openDesk({ initialTab: 'adventure' }, [dead])
assert.equal(travels.noCharacter, true, 'Set out requires a living adventurer')
assert.equal(travels.journal, null)
assert.equal(byProp(travels.root, 'data-action', 'desk-open-old-journal')?.tag, 'button', 'the desk points back to the old journal')
travels.unmount()

// A roster read failure keeps the retry path and still shows the living character.
const livingRoster = { main_adventurer_id: 9, candidates: [{ id: 9, name: 'Beacon', status: 'idle' }] }
const failed = await openDesk({ initialTab: 'journal' }, [], livingRoster, new Error('service unreachable'))
assert.equal(failed.historyError, true, 'an unread history roster is surfaced')
assert.deepEqual(failed.journal, { adventurerId: 9, initialLogId: undefined }, 'the active character journal still opens from the main roster')
failed.unmount()

// A runtime build without the owner roster stays quiet: no history picker, no error banner.
const legacy = await openDesk({ initialTab: 'journal' }, [], livingRoster, new ApiError('not found', { status: 404, code: 404, kind: 'http' }))
assert.equal(legacy.historyError, false, 'the missing owner roster is not reported as a failure')
assert.equal(legacy.picker, false)
assert.deepEqual(legacy.journal, { adventurerId: 9, initialLogId: undefined })
legacy.unmount()

// The desk follows a main selected elsewhere even if the character panel unmounted.
const switched = await openDesk({ initialTab: 'inventory' }, [dead, { id: 9, name: 'Beacon', status: 'idle' }], livingRoster)
const before = tavern.refreshCalls
tavern.roster = { main_adventurer_id: 10, candidates: [{ id: 10, name: 'Ember', status: 'idle' }] }
tavern.mainAdventurerId.value = 10
await settle()
assert.ok(tavern.refreshCalls > before, 'a main-adventurer change refetches the local roster')
const text = nodes(switched.root).map(node => node.text).filter(Boolean).join(' ')
assert.match(text, /Ember/, 'the desk adopts the newly selected main')
switched.unmount()

console.log(JSON.stringify({
  ok: true,
  checks: ['list-filtering', 'dead-and-archived-roster', 'empty-account-form', 'history-account-hall', 'letter-journal', 'default-journal', 'picker', 'foreign-letter', 'travel-gate', 'roster-error', 'legacy-runtime-quiet', 'main-switch-refresh'],
  sample: letter.journal,
}, null, 2))

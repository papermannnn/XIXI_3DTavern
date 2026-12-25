import type { AmbienceAnchor, AmbientCat, RealmInfo } from '../types'

// Seven semantic anchors. `surface` mirrors the backend AMBIENT_NPC_SURFACES keys
// (s1_ambient_npc_service.py:51-59); `key` is our own 3D anchor id. The two never mix.
export const AMBIENCE_ANCHORS: AmbienceAnchor[] = [
  { key: 'bar', label: 'Bar', surface: 'tavern', hint: 'Order a drink, treat someone, catch the chatter' },
  { key: 'hearth', label: 'Hearth', surface: 'activity', hint: 'The tavern cat likes the darkest brick by the fire' },
  { key: 'tables', label: 'Tables', surface: 'my-adventurers', hint: 'Four tables, up to sixteen seats' },
  { key: 'door', label: 'Doorway · Find companions', surface: 'adventurers', hint: 'Sign up for a journey with other adventurers. No commission required.' },
  { key: 'board', label: 'Notice Board', surface: 'building', hint: 'Commissions and bounties are pinned here' },
  { key: 'stairs', label: 'Stairs', surface: 'party', hint: 'Upstairs guest rooms · Closed for now' },
  { key: 'window', label: 'Window', surface: 'logs', hint: 'A quiet corner to read old expedition logs' },
]

// Ambient cats: aligned with the 10 templates in s1_ambient_npc_cat_templates.py.
// The pack ships with this feature disabled, so we only place one easter egg.
export const AMBIENT_CATS: AmbientCat[] = [
  {
    key: 'tavern_cat_calico_bobtail_wick',
    name: 'Wick',
    breed: 'Calico bobtail',
    short_intro: 'A calico bobtail dozes by the hearth, amber eyes tracking every passing hand.',
    surface: 'activity',
  },
  {
    key: 'tavern_cat_black_bombay_inkmark',
    name: 'Inkmark',
    breed: 'Black Bombay',
    short_intro: 'A black cat sits high up; the light slides off its back and leaves two still gold points.',
    surface: 'building',
  },
  {
    key: 'tavern_cat_golden_shaded_british_shorthair_kabi',
    name: 'Kabi',
    breed: 'Golden shaded British Shorthair',
    short_intro: 'A round-faced golden kitten peeks out from cover, green-gold eyes darting.',
    surface: 'window',
  },
]

// Realms: only three tiers are implemented (Qi Refining / Foundation / Golden Core).
export const REALMS: RealmInfo[] = [
  { code: 'qi_refining', label: 'Qi Refining', stage: 'levels 1-15' },
  { code: 'foundation', label: 'Foundation', stage: 'levels 16-30' },
  { code: 'golden_core', label: 'Golden Core', stage: 'levels 31-45' },
]

export const REALM_LABEL: Record<string, string> = {
  qi_refining: 'Qi Refining',
  foundation: 'Foundation',
  golden_core: 'Golden Core',
}

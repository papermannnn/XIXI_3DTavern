import { computed, ref } from 'vue'

/** UI language for the 3D tavern. Chinese is the default; English is the polished source copy. */
export type Locale = 'zh' | 'en'

const STORAGE_KEY = 'xianxia.locale'

// Every src/locales/*.zh.json maps polished English source copy to Chinese. New modules only need
// to drop a file here; no wiring changes.
const modules = import.meta.glob<{ default: Record<string, string> }>('../locales/*.zh.json', { eager: true })

const ZH: Record<string, string> = {}
for (const file of Object.keys(modules).sort()) {
  const table = modules[file]?.default
  if (!table) continue
  for (const key of Object.keys(table)) {
    const value = table[key]
    if (typeof value === 'string' && value) ZH[key] = value
  }
}

function fromQuery(): Locale | null {
  if (typeof window === 'undefined') return null
  const raw = new URLSearchParams(window.location.search).get('lang')
  if (raw === 'zh' || raw === 'zh-CN' || raw === 'cn') return 'zh'
  if (raw === 'en' || raw === 'en-US') return 'en'
  return null
}

function readStored(): Locale {
  const fromUrl = fromQuery()
  if (fromUrl) return fromUrl
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'zh' || saved === 'en') return saved
  } catch {
    // Private mode can block storage; Chinese is a fine default either way.
  }
  return 'zh'
}

export const locale = ref<Locale>(readStored())
export const isZh = computed(() => locale.value === 'zh')
export const languageName = computed(() => (locale.value === 'zh' ? '中文' : 'English')
)

export function applyDocumentLang() {
  if (typeof document !== 'undefined') document.documentElement.lang = locale.value === 'zh' ? 'zh-CN' : 'en'
}

export function setLocale(next: Locale) {
  locale.value = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // Losing the preference is harmless; the session keeps its language.
  }
  applyDocumentLang()
}

export function toggleLocale() {
  setLocale(locale.value === 'zh' ? 'en' : 'zh')
}

applyDocumentLang()

/**
 * Translate a polished English UI string. Unknown keys（后端中文、UGC、业务键）pass through untouched,
 * so t() is always safe to wrap around dynamic values.
 */
export function t(english: string): string {
  if (locale.value === 'en') return english
  return ZH[english] ?? english
}

/** t() with {name} placeholders replaced, for lines that carry live numbers or names. */
export function tp(english: string, params: Record<string, string | number>): string {
  return t(english).replace(/\{(\w+)\}/g, (whole, key: string) => (key in params ? String(params[key]) : whole))
}

/** True when a Chinese translation exists, for call sites that must not fall back to English text. */
export function hasZh(english: string): boolean {
  return Object.prototype.hasOwnProperty.call(ZH, english)
}

/** Diagnostics used by the offline coverage probe. */
export function zhDictionary(): Record<string, string> {
  return ZH
}

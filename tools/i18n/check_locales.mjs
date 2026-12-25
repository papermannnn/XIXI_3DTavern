// Offline gate for the bilingual UI dictionary (src/locales/*.zh.json).
// Usage: node tools/i18n/check_locales.mjs [--json]
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = process.cwd()
const localesDir = join(root, 'src', 'locales')
const dict = new Map()
const owners = new Map()
const problems = []
let files = 0
for (const name of readdirSync(localesDir).filter((n) => n.endsWith('.zh.json')).sort()) {
  files++
  let table
  try { table = JSON.parse(readFileSync(join(localesDir, name), 'utf8')) } catch (error) { problems.push(name + ': invalid JSON: ' + error.message); continue }
  for (const [key, value] of Object.entries(table)) {
    if (typeof value !== 'string' || !value.trim()) { problems.push(name + ': empty translation for ' + JSON.stringify(key)); continue }
    if (dict.has(key) && dict.get(key) !== value) problems.push('conflict ' + JSON.stringify(key) + ': ' + owners.get(key) + ' vs ' + name)
    dict.set(key, value)
    if (!owners.has(key)) owners.set(key, name)
  }
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|vue)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(full)
  }
  return out
}

const literal = /\b(?:t|tp)\(\s*(['"])((?:\\.|(?!\1)[^\\])+)\1/g
const used = new Set()
for (const full of walk(join(root, 'src'))) {
  const text = readFileSync(full, 'utf8')
  for (const match of text.matchAll(literal)) {
    const key = match[2].replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\\"/g, '"').replace(/\\\\/g, '\\')
    used.add(key)
    if (!dict.has(key)) problems.push('missing translation: ' + JSON.stringify(key) + ' in ' + relative(root, full))
  }
}

const unused = [...dict.keys()].filter((key) => !used.has(key))
const report = { files, entries: dict.size, usedLiterals: used.size, missing: problems.filter((p) => p.startsWith('missing')), unused: unused.length, problems }
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2))
else {
  console.log('locale files: ' + files + ', entries: ' + dict.size + ', t() literals: ' + used.size)
  if (problems.length) { console.log('PROBLEMS (' + problems.length + '):'); for (const p of problems.slice(0, 80)) console.log('  - ' + p) }
  else console.log('OK: every t()/tp() literal has a Chinese entry and there are no conflicting duplicates')
  if (unused) console.log('note: ' + unused.length + ' dictionary entries are not referenced by a static t() literal')
}
process.exitCode = problems.length ? 1 : 0

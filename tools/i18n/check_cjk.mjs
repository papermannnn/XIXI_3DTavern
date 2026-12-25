#!/usr/bin/env node
/**
 * check_cjk.mjs —— 离线「源码非注释中文」扫描（英文实例门禁 G3 的骨架）。
 *
 * 只读源码，不启服务、不联网。默认扫 xianxia-tavern-3d/src：
 *   - .vue：<template> 文本节点 + 属性值 + <script> 字符串 + <style> 去注释
 *   - .ts/.js/.mjs：去注释后的字符串字面量（含模板串文本段）
 *   - .json：递归字符串值（默认不扫 fixtures/placement，需 --include-fixtures）
 *
 * 白名单：tools/i18n/cjk-allowlist.json
 *   { "paths": ["src/data/fixtures/**"], "texts": ["..."], "patterns": ["^..."] }
 *
 * 用法：
 *   node tools/i18n/check_cjk.mjs
 *   node tools/i18n/check_cjk.mjs --root ../the-backend --scope frontend-v2/src --exclude "<glob>"
 *   node tools/i18n/check_cjk.mjs --include-fixtures --json .tmp/i18n-eng/check_cjk.json
 *
 * 退出码：0 = 无非白名单 CJK；1 = 有违规；2 = 用法错误。
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'

const HAN = /[\u3400-\u9fff]/
const argv = process.argv.slice(2)
const opts = {
  root: process.cwd(),
  scope: 'src',
  json: '.tmp/i18n-eng/check_cjk.json',
  includeFixtures: false,
  allow: 'tools/i18n/cjk-allowlist.json',
  quiet: false,
  excludes: [],
  maxList: 200,
}

for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--root') opts.root = argv[++i]
  else if (a === '--scope') opts.scope = argv[++i]
  else if (a === '--json') opts.json = argv[++i]
  else if (a === '--include-fixtures') opts.includeFixtures = true
  else if (a === '--allow') opts.allow = argv[++i]
  else if (a === '--exclude') opts.excludes.push(argv[++i])
  else if (a === '--quiet') opts.quiet = true
  else if (a === '--max-list') opts.maxList = Number(argv[++i])
  else if (a === '--help' || a === '-h') { console.log('用法见文件头'); process.exit(0) }
  else { console.error('未知参数:', a); process.exit(2) }
}

const root = path.resolve(opts.root)
const scope = path.resolve(root, opts.scope)
const toPosix = (p) => p.split(path.sep).join('/')

function globToRe(glob) {
  const chars = '.+^$\u007b\u007d()|[]\\'
  let escaped = ''
  for (const ch of glob) escaped += chars.includes(ch) ? '\\' + ch : ch
  const body = escaped.split('**').join('\u0000').split('*').join('[^/]*').split('\u0000').join('.*')
  return new RegExp('^' + body + '$')
}

async function loadAllow() {
  try {
    const raw = JSON.parse(await fs.readFile(path.resolve(root, opts.allow), 'utf8'))
    return {
      paths: (raw.paths || []).map(globToRe),
      texts: new Set(raw.texts || []),
      patterns: (raw.patterns || []).map((p) => new RegExp(p)),
    }
  } catch {
    return { paths: [], texts: new Set(), patterns: [] }
  }
}

const allow = await loadAllow()
const defaultExcludes = [
  '**/node_modules/**', '**/.git/**', '**/dist/**', '**/.tmp/**',
  ...(opts.includeFixtures ? [] : ['**/data/fixtures/**', '**/data/placement/**', '**/*.mock.json', '**/*.real.json']),
  ...opts.excludes,
]
const excludeRes = defaultExcludes.map(globToRe)
const isExcluded = (rel) => excludeRes.some((re) => re.test(rel))
const isAllowedPath = (rel) => allow.paths.some((re) => re.test(rel))
const allowedText = (text) => {
  const t = text.trim()
  return allow.texts.has(t) || allow.patterns.some((re) => re.test(t))
}

async function walk(dir) {
  const out = []
  let entries
  try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return out }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name)
    const rel = toPosix(path.relative(root, abs))
    if (isExcluded(rel)) continue
    if (entry.isDirectory()) out.push(...(await walk(abs)))
    else out.push(abs)
  }
  return out
}

function lineAt(src, index) {
  let line = 1
  for (let i = 0; i < index; i++) if (src.charCodeAt(i) === 10) line++
  return line
}

function jsUnits(src, baseLine = 1) {
  const units = []
  const len = src.length
  let i = 0
  let line = baseLine
  const rawLines = new Set()
  const push = (text, atLine, kind) => {
    if (text && HAN.test(text)) units.push({ text: text.trim(), line: atLine, kind })
  }
  while (i < len) {
    const c = src[i]
    if (c === '\n') { line++; i++; continue }
    if (c === '/' && src[i + 1] === '/') { while (i < len && src[i] !== '\n') i++; continue }
    if (c === '/' && src[i + 1] === '*') {
      i += 2
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++ }
      i += 2
      continue
    }
    if (c === "'" || c === '"' || c === '\u0060') {
      const quote = c
      const startLine = line
      let out = ''
      i++
      while (i < len) {
        const d = src[i]
        if (d === '\\') { out += src[i + 1] || ''; if (src[i + 1] === '\n') line++; i += 2; continue }
        if (d === '\n') {
          line++
          if (quote !== '\u0060') { i++; break }
          out += ' '
          i++
          continue
        }
        if (d === quote) { i++; break }
        out += d
        i++
      }
      push(out, startLine, 'string')
      continue
    }
    if (HAN.test(c) && !rawLines.has(line)) {
      rawLines.add(line)
      const start = src.lastIndexOf('\n', i - 1) + 1
      const end = src.indexOf('\n', i)
      units.push({ text: src.slice(start, end < 0 ? len : end).trim(), line, kind: 'raw' })
    }
    i++
  }
  return units
}

function templateUnits(src, baseLine = 1) {
  const units = []
  const noComments = src.replace(/<!--[\s\S]*?-->/g, '')
  const lineShift = (index) => baseLine + (noComments.slice(0, index).match(/\n/g) || []).length
  const stripped = noComments.replace(/<[^>]*>/g, '\u0000')
  for (const part of stripped.split('\u0000')) {
    if (HAN.test(part) && part.trim()) units.push({ text: part.trim(), line: baseLine, kind: 'template_text' })
  }
  const attrRe = /([\w:@.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g
  let m
  while ((m = attrRe.exec(noComments))) {
    const value = m[3] ?? m[4] ?? ''
    if (HAN.test(value)) units.push({ text: value.trim(), line: lineShift(m.index), kind: 'template_attr' })
  }
  return units
}

function styleUnits(src, baseLine = 1) {
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '')
  const units = []
  for (const m of noComments.matchAll(/[^\n]*[\u3400-\u9fff][^\n]*/g)) {
    units.push({ text: m[0].trim(), line: baseLine + (noComments.slice(0, m.index).match(/\n/g) || []).length, kind: 'style' })
  }
  return units
}

function vueUnits(src) {
  const units = []
  const blocks = [
    { re: /<template[^>]*>([\s\S]*?)<\/template>/g, fn: templateUnits },
    { re: /<script[^>]*>([\s\S]*?)<\/script>/g, fn: jsUnits },
    { re: /<style[^>]*>([\s\S]*?)<\/style>/g, fn: styleUnits },
  ]
  for (const block of blocks) {
    let m
    while ((m = block.re.exec(src))) {
      units.push(...block.fn(m[1], lineAt(src, m.index + m[0].indexOf(m[1]))))
    }
  }
  return units
}

function jsonUnits(src) {
  const out = []
  try {
    const value = JSON.parse(src)
    const walkV = (node, p) => {
      if (typeof node === 'string') {
        if (HAN.test(node)) out.push({ text: node.trim(), line: null, kind: 'json:' + p })
      } else if (Array.isArray(node)) node.forEach((v, i) => walkV(v, p + '[' + i + ']'))
      else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walkV(v, p ? p + '.' + k : k)
    }
    walkV(value, '')
  } catch {
    out.push(...jsUnits(src))
  }
  return out
}

const files = (await walk(scope)).filter((f) => /\.(vue|ts|tsx|js|mjs|json)$/.test(f))
const violations = []
const internalLike = []
const shaderLike = []
const fileCounts = {}
const INTERNAL_RE = /^\[[a-z0-9-]+\]/i
const SHADER_RE = /\bvoid\s+main\s*\(/
let unitsTotal = 0
let allowedTotal = 0

for (const file of files) {
  const rel = toPosix(path.relative(root, file))
  const src = await fs.readFile(file, 'utf8')
  let units = []
  if (file.endsWith('.vue')) units = vueUnits(src)
  else if (file.endsWith('.json')) units = jsonUnits(src)
  else units = jsUnits(src)
  unitsTotal += units.length
  for (const unit of units) {
    if (isAllowedPath(rel) || allowedText(unit.text)) { allowedTotal++; continue }
    if (INTERNAL_RE.test(unit.text)) { internalLike.push({ file: rel, line: unit.line, kind: unit.kind, text: unit.text }); continue }
    if (SHADER_RE.test(unit.text)) { shaderLike.push({ file: rel, line: unit.line, kind: unit.kind, text: unit.text.slice(0, 120) }); continue }
    violations.push({ file: rel, line: unit.line, kind: unit.kind, text: unit.text })
    fileCounts[rel] = (fileCounts[rel] || 0) + 1
  }
}

const uniqueTexts = new Set(violations.map((v) => v.text))
const result = {
  meta: {
    generated_at: new Date().toISOString(),
    root, scope,
    include_fixtures: opts.includeFixtures,
    allow_file: opts.allow,
    files_scanned: files.length,
    units_with_cjk: unitsTotal,
    allowed_units: allowedTotal,
  },
  summary: {
    sites: violations.length,
    unique_texts: uniqueTexts.size,
    files_with_violations: Object.keys(fileCounts).length,
    internal_like: internalLike.length,
    shader_like: shaderLike.length,
  },
  internal_like: internalLike.slice(0, opts.maxList),
  shader_like: shaderLike.slice(0, opts.maxList),
  top_files: Object.entries(fileCounts).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([file, count]) => ({ file, count })),
  violations: violations.slice(0, opts.maxList),
  truncated: violations.length > opts.maxList,
}

const outPath = path.resolve(root, opts.json)
await fs.mkdir(path.dirname(outPath), { recursive: true })
await fs.writeFile(outPath, JSON.stringify(result, null, 2) + '\n', 'utf8')

if (!opts.quiet) {
  console.log('CJK 源码扫描')
  console.log('  root   =', root)
  console.log('  scope  =', scope)
  console.log('  files  =', files.length, ' units(CJK) =', unitsTotal, ' allowed =', allowedTotal)
  console.log('  违规   =', violations.length, 'site /', uniqueTexts.size, 'unique /', Object.keys(fileCounts).length, 'files')
  console.log('  内部日志样式（不计入违规）=', internalLike.length, ' GLSL 模板串（不计入）=', shaderLike.length)
  for (const row of result.top_files.slice(0, 10)) console.log('   ', row.count, row.file)
  for (const v of result.violations.slice(0, 30)) {
    console.log('   -', v.file + (v.line ? ':' + v.line : ''), '|', v.kind, '|', v.text.slice(0, 80))
  }
  if (result.truncated) console.log('   ...（完整清单见 JSON）')
  console.log('  json   =', outPath)
}

process.exit(violations.length ? 1 : 0)

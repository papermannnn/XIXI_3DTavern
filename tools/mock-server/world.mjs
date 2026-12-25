// 本地单进程模拟。只序列化领域数据，重启后必须重新登录。
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GameError, selected } from './characters.mjs'

export function openWorld(filename) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  let path
  if (filename != null) {
    const temp = join(root, '.tmp')
    path = resolve(root, filename)
    const parts = relative(temp, path).split(sep)
    if (!/^social-mock-[\w.-]+$/.test(parts[0]) || parts.some(p => !/^[\w.-]+$/.test(p) || p === '..')) {
      throw new Error('--state-file 必须使用项目内 .tmp/social-mock-* 独立路径')
    }
    let current = temp
    for (const part of ['', ...parts]) {
      current = join(current, part)
      if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw new Error('状态路径不允许符号链接')
    }
    mkdirSync(dirname(path), { recursive: true })
  }
  const world = path && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {
    version: 1, accounts: [], states: [], tickets: [], invites: [], logs: [],
    messages: [], reads: [], blocks: [], reports: [],
    next: { account: 2000, hero: 1002, reservation: 1, ticket: 6001, invite: 7001, party: 4001, log: 8001, thread: 5001, message: 1, dispatch: 9001 },
  }
  if (world.version !== 1 || !Array.isArray(world.states) || !world.next) throw new Error('模拟器状态文件格式错误')
  function commit() {
    if (!path) return
    const tmp = `${path}.${randomBytes(8).toString('hex')}.tmp`
    writeFileSync(tmp, JSON.stringify(world), { flag: 'wx', mode: 0o600 })
    renameSync(tmp, path)
  }
  return { world, commit }
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return { salt, hash: scryptSync(password, salt, 32).toString('hex') }
}

export function canLogin(account, password) {
  if (!account) return false
  if (account.user.id === 8) return true // 旧回归专用 demo，不参与多人玩法
  return typeof password === 'string' && timingSafeEqual(scryptSync(password, account.salt, 32), Buffer.from(account.hash, 'hex'))
}

export const owns = (state, id) => state.heroes.some(h => h.id === id)
export function player(world, id) {
  const state = world.states.find(s => owns(s, id))
  if (!state) throw new GameError('修士不存在', 404)
  return { state, hero: selected(state, id) }
}

export function active(state, id) {
  const hero = selected(state)
  if (!hero || hero.id !== id || ['dead', 'archived'].includes(hero.status)) throw new GameError('请切换到自己的主控角色', 403)
  return hero
}

export function peer(world, state, id) {
  const target = player(world, id)
  if (state.accountId === 8 || target.state.accountId === 8 || ['dead', 'archived'].includes(target.hero.status)) throw new GameError('目标修士不可用', 404)
  if (target.state === state) throw new GameError('不能选择自己账号的修士')
  return target.hero
}

export const identity = ({ id, name }) => ({ id, name })
export const blocked = (world, a, b) => world.blocks.some(row => (row.from === a && row.to === b) || (row.from === b && row.to === a))
export const iso = ms => new Date(ms).toISOString()

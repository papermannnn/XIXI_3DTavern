/**
 * 第一人称实走（纯离线测试数据）：A* 网格路径（按真实碰撞盒/半径）→ 页面内 moveInput 沿路点走，
 * 验证出生点、主锚点/房间路线、边界推挤；输出路径与终点到站结果。
 * 用法：node tools/probe/art-r2-walk.mjs --out=shots/art-r2-after/walk.json
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launchBrowser, enterGuest, switchTo, evaluate, consoleErrors, parseArgs } from './art-r2-visual.mjs'

const opts = parseArgs()
const outPath = opts.out ?? 'shots/art-r2-after/walk.json'

function blocked(x, z, colliders, bounds, r) {
  if (x < bounds.minX + r || x > bounds.maxX - r || z < bounds.minZ + r || z > bounds.maxZ - r) return true
  for (const c of colliders) {
    const cx = Math.max(c.minX, Math.min(c.maxX, x)); const cz = Math.max(c.minZ, Math.min(c.maxZ, z))
    const dx = x - cx, dz = z - cz
    if (dx * dx + dz * dz < (r + 0.01) ** 2) return true
  }
  return false
}
function lineClear(a, b, colliders, bounds, r) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.max(1, Math.ceil(d / 0.08))
  for (let i = 0; i <= n; i += 1) {
    const t = i / n; if (blocked(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, colliders, bounds, r)) return false
  }
  return true
}
function astar(start, goal, colliders, bounds, r) {
  const step = 0.2
  const key = (x, z) => x.toFixed(2) + ',' + z.toFixed(2)
  // 找最近可走网格（start 在真实运行里会被边界 clamp 到合法点）
  const nearest = (p) => {
    for (let ring = 0; ring < 8; ring += 1) for (let ix = -ring; ix <= ring; ix += 1) for (let iz = -ring; iz <= ring; iz += 1) {
      if (Math.max(Math.abs(ix), Math.abs(iz)) !== ring) continue
      const x = Math.round(p[0] / step) * step + ix * step, z = Math.round(p[1] / step) * step + iz * step
      if (!blocked(x, z, colliders, bounds, r)) return [x, z]
    }
    return null
  }
  const s = nearest(start), g = nearest(goal)
  if (!s || !g) return null
  const open = [{ x: s[0], z: s[1], g: 0, f: Math.hypot(s[0] - g[0], s[1] - g[1]), parent: null }]
  const seen = new Map(); const best = new Map([[key(s[0], s[1]), 0]]); let goalNode = null
  const dirs = [[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.4142],[1,-1,1.4142],[-1,1,1.4142],[-1,-1,1.4142]]
  let guard = 0
  while (open.length && guard < 90000) {
    guard += 1
    let bi = 0; for (let i = 1; i < open.length; i += 1) if (open[i].f < open[bi].f) bi = i
    const cur = open.splice(bi, 1)[0]
    const ck = key(cur.x, cur.z)
    if (seen.get(ck) !== undefined && seen.get(ck) < cur.g) continue
    seen.set(ck, cur.g)
    if (Math.hypot(cur.x - g[0], cur.z - g[1]) < 0.16) { goalNode = cur; break }
    for (const [dx, dz, cost] of dirs) {
      const nx = +(cur.x + dx * step).toFixed(3), nz = +(cur.z + dz * step).toFixed(3)
      if (blocked(nx, nz, colliders, bounds, r)) continue
      if (dx !== 0 && dz !== 0) { // 不允许从两个碰撞角之间斜穿
        if (blocked(cur.x + dx * step, cur.z, colliders, bounds, r) || blocked(cur.x, cur.z + dz * step, colliders, bounds, r)) continue
      }
      const ng = cur.g + cost * step; const nk = key(nx, nz)
      if (ng >= (best.get(nk) ?? 1e9)) continue
      best.set(nk, ng)
      open.push({ x: nx, z: nz, g: ng, f: ng + Math.hypot(nx - g[0], nz - g[1]), parent: cur })
    }
  }
  if (!goalNode) return null
  const raw = []; for (let n = goalNode; n; n = n.parent) raw.push([+n.x.toFixed(2), +n.z.toFixed(2)])
  raw.reverse()
  // 视线可达压缩
  const out = [raw[0]]; let i = 0
  while (i < raw.length - 1) {
    let j = raw.length - 1
    while (j > i + 1 && !lineClear(raw[i], raw[j], colliders, bounds, r)) j -= 1
    out.push(raw[j]); i = j
  }
  return out
}

const DEST = {
  tavern_hall: { key: 'bar', extra: null },
  tea_house: { key: 'window', extra: null },
  hot_spring: { key: 'tables', extra: null },
  dorm: { key: 'room_38', extra: [-5.2, -2.55, 'enter room_1 bed aisle'] },
  skill_school: { key: 'tables', extra: null },
}

const client = await launchBrowser(Number(opts.port ?? 9628), 1600, 900)
const report = { scenes: {}, consoleErrors: [] }
try {
  await enterGuest(client)
  for (const id of Object.keys(DEST)) {
    await switchTo(client, id)
    await evaluate(client, 'window.__tavern.resetView(); true')
    await sleep(180)
    const geo = await evaluate(client, "(() => { const t=window.__tavern; return { player:t.playerNow(), bounds:t.fps.bounds, radius:t.fps.radius, colliders:t.fps.colliders, anchorStand:t.layout.anchorStand, anchors:t.layout.anchors } })()")
    const start = [geo.player[0], geo.player[2]]
    const r = geo.radius + 0.035 // 路径留 3.5cm 余量
    const destInfo = DEST[id]
    const goal = geo.anchorStand[destInfo.key]
    const path = astar(start, goal, geo.colliders, geo.bounds, r)
    const routeResult = path ? await evaluate(client, "(async () => { const t=window.__tavern; const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const path=" + JSON.stringify(path) + "; const log=[]; for (let i=1;i<path.length;i++){ const wp=path[i]; t.fps.lookAt(wp[0],wp[1],1.2); t.moveInput(0,1); const st=performance.now(); let reached=false; while(performance.now()-st<5000){ await sleep(25); const p=t.playerNow(); if(Math.hypot(p[0]-wp[0],p[2]-wp[1])<0.22){reached=true;break} } t.moveInput(0,0); await sleep(30); log.push({wp,reached,pos:t.playerNow()}); if(!reached) break; } t.moveInput(0,0); return { log, final:t.playerNow(), reachedAll: log.length===path.length-1 && log.every(x=>x.reached) }; })()") : null
    // 边界推挤：面向最近的 x 边界外走 1.6s，确认不会越界/进碰撞盒
    const cur = routeResult?.final ?? geo.player
    const bx = cur[0] < (geo.bounds.minX + geo.bounds.maxX) / 2 ? geo.bounds.minX - 6 : geo.bounds.maxX + 6
    const bz = cur[2]
    await evaluate(client, 'window.__tavern.fps.lookAt(' + bx + ',' + bz + ',1.2); window.__tavern.moveInput(0,1); true')
    await sleep(1500)
    await evaluate(client, 'window.__tavern.moveInput(0,0); true')
    await sleep(80)
    const edge = await evaluate(client, 'window.__tavern.fps.positionNow().toArray()')
    const [ex, , ez] = edge
    const clearance = Math.min(ex - geo.bounds.minX, geo.bounds.maxX - ex, ez - geo.bounds.minZ, geo.bounds.maxZ - ez,
      ...geo.colliders.map(c => Math.hypot(Math.max(c.minX - ex, 0, ex - c.maxX), Math.max(c.minZ - ez, 0, ez - c.maxZ))))
    const edgeOk = clearance + 1e-7 >= geo.radius
    // 额外：洞府真正走进房间到床侧过道
    let extra = null
    if (destInfo.extra) {
      await evaluate(client, 'window.__tavern.resetView(); true'); await sleep(150)
      const exGoal = destInfo.extra
      const p2 = astar([geo.player[0], geo.player[2]], [exGoal[0], exGoal[1]], geo.colliders, geo.bounds, r)
      const rr = p2 ? await evaluate(client, "(async () => { const t=window.__tavern; const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const path=" + JSON.stringify(p2) + "; let ok=true; for(let i=1;i<path.length;i++){ const wp=path[i]; t.fps.lookAt(wp[0],wp[1],1.2); t.moveInput(0,1); const st=performance.now(); let hit=false; while(performance.now()-st<5000){ await sleep(25); const p=t.playerNow(); if(Math.hypot(p[0]-wp[0],p[2]-wp[1])<0.22){hit=true;break} } t.moveInput(0,0); await sleep(20); if(!hit){ok=false;break} } t.moveInput(0,0); return {ok, final:t.playerNow(), nodes:path.length, path}; })()") : null
      extra = { goal: exGoal, pathNodes: p2?.length ?? 0, result: rr }
    }
    const final = routeResult?.final ?? start
    report.scenes[id] = {
      start, goal, radius: geo.radius, pathNodes: path?.length ?? 0, path,
      reached: Boolean(routeResult?.reachedAll && Math.hypot(final[0] - goal[0], final[2] - goal[1]) < 0.45),
      final, logTail: routeResult?.log?.slice(-4) ?? [], boundary: { end: edge, clearance, ok: edgeOk }, extra,
    }
    console.log('[' + id + '] pathNodes=' + (path?.length ?? 0) + ' reached=' + report.scenes[id].reached + ' final=' + final + ' edge=' + edge + ' edgeOk=' + edgeOk + (extra ? ' extra=' + extra.result?.ok + ' final=' + extra.result?.final : ''))
  }
  report.consoleErrors = consoleErrors(client)
  console.log('consoleErrors=' + JSON.stringify(report.consoleErrors))
} finally { client.close() }
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify(report, null, 2))

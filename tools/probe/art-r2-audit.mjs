/**
 * 五景纯离线验收：座位/锚点 raycast、真实点击开面板、氛围控件、数量契约。
 * 拦截 /api/*，仅用本地离线快照；不触达后端/模拟器。
 * 用法：node tools/probe/art-r2-audit.mjs --out=shots/art-r2-after/audit.json
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launchBrowser, enterGuest, switchTo, evaluate, collectState, consoleErrors, parseArgs } from './art-r2-visual.mjs'

const opts = parseArgs()
const outPath = opts.out ?? 'shots/art-r2-after/audit.json'
const EXPECT = {
  tavern_hall: { seats: 18, tables: 4, anchors: ['bar','hearth','tables','door','board','stairs','window'] },
  tea_house: { seats: 24, tables: 6, anchors: ['tables','tea','door','window'] },
  hot_spring: { seats: 32, tables: 3, anchors: ['pool','tables','door'] },
  dorm: { seats: 32, tables: 12, anchors: ['room_38','room_56','room_1','room_2','room_3','room_4','room_5','room_6','room_7','room_8','room_9','room_10'] },
  skill_school: { seats: 8, tables: 1, anchors: ['tables','door'] },
}

async function clickAt(client, x, y) {
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

const client = await launchBrowser(Number(opts.port ?? 9620), 1600, 900)
const report = { scenes: {}, consoleErrors: [] }
try {
  await enterGuest(client)
  for (const id of Object.keys(EXPECT)) {
    await switchTo(client, id)
    const state = await collectState(client)
    const exp = EXPECT[id]
    const layoutInfo = await evaluate(client, "(() => { const l = window.__tavern.layout; return { seats: l.seats.map(s=>s.seatKey), anchors: Object.keys(l.anchors), tables: l.tables.map(t=>t.key), colliders: (l.colliders||[]).length, anchorStand: Object.keys(l.anchorStand||{}) } })()")
    const seatKeys = layoutInfo.seats
    const anchorKeys = layoutInfo.anchors

    const seatPickFails = await evaluate(client, "(() => { const t = window.__tavern; const out=[]; for (const k of " + JSON.stringify(seatKeys) + ") { t.walkToSeat(k); const s=t.screenOfSeat(k); const h=s?t.pickAt(s.x,s.y):null; if (!(h && h.result && h.result.kind==='seat' && h.result.seatKey===k)) out.push({k,h}); } return out })()")
    const anchorPickFails = []
    const anchorHits = {}
    for (const a of anchorKeys) {
      await evaluate(client, 'window.__tavern.walkToAnchor(' + JSON.stringify(a) + '); true')
      await sleep(40)
      const h = await evaluate(client, "(() => { const t=window.__tavern; const s=t.screenOfAnchor(" + JSON.stringify(a) + "); const h=s?t.pickAt(s.x,s.y):null; return {s,h} })()")
      anchorHits[a] = h.h?.result ?? null
      if (!(h.h && h.h.result && h.h.result.kind === 'anchor' && h.h.result.anchorKey === a)) anchorPickFails.push({ a, ...h })
    }

    // 实际点击：一个座位 + 一个锚点，验证面板真的打开
    const seatKey = seatKeys[Math.min(2, seatKeys.length - 1)]
    await evaluate(client, 'window.__tavern.walkToSeat(' + JSON.stringify(seatKey) + '); true')
    await sleep(120)
    const seatPoint = await evaluate(client, 'window.__tavern.screenOfSeat(' + JSON.stringify(seatKey) + ')')
    await clickAt(client, seatPoint.x, seatPoint.y)
    await sleep(260)
    const seatPanelText = await evaluate(client, "document.querySelector('.seat-panel')?.innerText.slice(0,260) ?? null")
    await evaluate(client, "document.querySelector('.seat-panel .icon-btn')?.click(); true")
    await sleep(180)

    const anchorKey = anchorKeys[0]
    await evaluate(client, 'window.__tavern.walkToAnchor(' + JSON.stringify(anchorKey) + '); true')
    await sleep(120)
    const anchorPoint = await evaluate(client, 'window.__tavern.screenOfAnchor(' + JSON.stringify(anchorKey) + ')')
    await clickAt(client, anchorPoint.x, anchorPoint.y)
    await sleep(260)
    const anchorPanelText = await evaluate(client, "document.querySelector('.anchor-panel')?.innerText.slice(0,260) ?? null")
    await evaluate(client, "document.querySelector('.anchor-panel .icon-btn')?.click(); true")
    await sleep(160)

    const atmosphere = await evaluate(client, "(() => { const sel=document.querySelector('select.top-select'); if(!sel) return {missing:true}; const opts=[...sel.options].map(o=>o.value+':'+o.textContent.trim()); const set=(v)=>{ sel.value=v; sel.dispatchEvent(new Event('change',{bubbles:true})); return window.__tavern.atmosphereNow() }; const n=set('night'); const a=set('afternoon'); return { options:opts, afterNight:n, afterAfternoon:a } })()")
    await sleep(120)

    report.scenes[id] = {
      state: { stats: state.stats, render: state.render, actors: state.actors.length, seatCount: state.seats, tables: state.tables, anchorsDeclared: state.anchorsDeclared, rootAnchors: state.anchorKeysInRoot },
      contract: {
        seatCountOk: seatKeys.length === exp.seats && state.seats === exp.seats,
        tableCountOk: layoutInfo.tables.length === exp.tables,
        anchorsOk: exp.anchors.every((a) => anchorKeys.includes(a)) && anchorKeys.length === exp.anchors.length,
        seatKeys, tables: layoutInfo.tables, anchors: anchorKeys, colliders: layoutInfo.colliders, anchorStand: layoutInfo.anchorStand,
      },
      seatPickFails, anchorPickFails, anchorHits,
      ui: { seatKey, seatPanelText, anchorKey, anchorPanelText, atmosphere },
    }
    console.log('[' + id + '] seats=' + seatKeys.length + '/' + exp.seats + ' seatFails=' + seatPickFails.length + ' anchorFails=' + anchorPickFails.length + ' seatPanel=' + Boolean(seatPanelText) + ' anchorPanel=' + Boolean(anchorPanelText) + ' atmo=' + JSON.stringify(atmosphere.options))
  }
  report.consoleErrors = consoleErrors(client)
  console.log('consoleErrors=' + JSON.stringify(report.consoleErrors))
} finally {
  client.close()
}
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify(report, null, 2))

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const port = 9566
const profile = mkdtempSync(join(tmpdir(), 'audit-'))
const chrome = spawn(CHROME, ['--headless=new','--remote-debugging-port='+port,'--window-size=1280,720','--use-angle=d3d11','--enable-unsafe-swiftshader','--user-data-dir='+profile,'about:blank'], { stdio: 'ignore' })
async function waitB(){for(let i=0;i<120;i++){try{const r=await fetch('http://127.0.0.1:'+port+'/json/version');if(r.ok)return r.json()}catch{}await sleep(120)}throw new Error('no chrome')}
function connect(u){const ws=new WebSocket(u);let seq=0;const p=new Map();const ready=new Promise((res,rej)=>{ws.addEventListener('open',()=>res());ws.addEventListener('error',e=>rej(e))});ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&p.has(m.id)){const{resolve,reject}=p.get(m.id);p.delete(m.id);m.error?reject(new Error(JSON.stringify(m.error))):resolve(m.result);return}});const send=async(method,params={})=>{await ready;seq+=1;const id=seq;const pr=new Promise((resolve,reject)=>p.set(id,{resolve,reject}));ws.send(JSON.stringify({id,method,params}));return pr};return {send,close:()=>ws.close()}}
await waitB()
const created = await fetch('http://127.0.0.1:'+port+'/json/new?'+encodeURIComponent('http://127.0.0.1:5310/'),{method:'PUT'})
const tg = await created.json()
const c = connect(tg.webSocketDebuggerUrl)
await c.send('Runtime.enable')
await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
await c.send('Page.navigate',{url:'http://127.0.0.1:5310/?debug=1'})
await sleep(2500)
// 入口流程（新）：Step inside → Skip prologue → Hall menu → Market
for (let i = 0; i < 160; i += 1) {
  const step = await c.send('Runtime.evaluate', { expression: "(() => { const a = document.querySelector('[data-action=step-inside]'); if (a) { a.click(); return 'step-inside' } const b = document.querySelector('[data-action=skip-first-night]'); if (b) { b.click(); return 'skip' } return document.querySelector('[data-action=toggle-hall-menu]') ? 'hall' : 'wait' })()", returnByValue: true })
  const s = step.result?.value
  if (s === 'hall') break
  await sleep(s === 'wait' ? 250 : 450)
}
await sleep(400)
await c.send('Runtime.evaluate', { expression: "document.querySelector('[data-action=toggle-hall-menu]')?.click()" })
await sleep(300)
await c.send('Runtime.evaluate', { expression: "[...document.querySelectorAll('.menu-item')].find(b=>b.textContent.trim()==='Market')?.click()" })
for (let i = 0; i < 180; i += 1) {
  const ready = await c.send('Runtime.evaluate', { expression: "(() => { const t = window.__tavern, m = window.__market, l = document.querySelector('.loading-card'), f = document.querySelector('.scene-fade'); const op = f ? Number(getComputedStyle(f).opacity) : 0; return Boolean(t && m && t.currentScene() === 'town' && t.stats()?.sceneId === 'town' && !l && !f?.classList.contains('on') && op < 0.02) })()", returnByValue: true })
  if (ready.result?.value) break
  await sleep(300)
}
await sleep(800)
const expr = `(() => {
  const { THREE, market } = window.__market
  const plots = []
  market.root.traverse(o => { if (o.name && o.name.startsWith('plot:')) plots.push(o) })
  const out = { count: plots.length, floating: [], sunken: [], onRiver: [], tiny: [] }
  for (const p of plots) {
    p.updateWorldMatrix(true, true)
    const b = new THREE.Box3().setFromObject(p)
    const c = b.getCenter(new THREE.Vector3())
    const g = market.groundAt(c.x, c.z)
    const id = p.userData.buildingId
    if (b.min.y - g > 0.45) out.floating.push([id, +(b.min.y - g).toFixed(2)])
    if (b.min.y - g < -0.6) out.sunken.push([id, +(b.min.y - g).toFixed(2)])
    if (Math.abs(c.x) < 6.4) out.onRiver.push([id, +c.x.toFixed(1)])
    const s = b.getSize(new THREE.Vector3())
    if (Math.max(s.x, s.z) < 1.2) out.tiny.push(id)
  }
  return JSON.stringify(out)
})()`
const r1 = await c.send('Runtime.evaluate',{expression:expr,returnByValue:true})
console.log('audit:', r1.result?.value, r1.exceptionDetails ? JSON.stringify(r1.exceptionDetails).slice(0,200) : '')
const fps = await c.send('Runtime.evaluate',{expression:'window.__tavern.measureFps(120).then(r => JSON.stringify(r))',awaitPromise:true,returnByValue:true})
console.log('fps:', fps.result?.value)
c.close(); chrome.kill()
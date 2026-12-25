import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const port = 9555
const profile = mkdtempSync(join(tmpdir(), 'final-'))
mkdirSync('shots/final', { recursive: true })
const chrome = spawn(CHROME, ['--headless=new','--remote-debugging-port='+port,'--window-size=1600,900','--use-angle=d3d11','--enable-unsafe-swiftshader','--user-data-dir='+profile,'about:blank'], { stdio: 'ignore' })
async function waitB(){for(let i=0;i<120;i++){try{const r=await fetch('http://127.0.0.1:'+port+'/json/version');if(r.ok)return r.json()}catch{}await sleep(120)}throw new Error('no chrome')}
function connect(u){const ws=new WebSocket(u);let seq=0;const p=new Map();const ev=[];const ready=new Promise((res,rej)=>{ws.addEventListener('open',()=>res());ws.addEventListener('error',e=>rej(e))});ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&p.has(m.id)){const{resolve,reject}=p.get(m.id);p.delete(m.id);m.error?reject(new Error(JSON.stringify(m.error))):resolve(m.result);return}if(m.method)ev.push(m)});const send=async(method,params={})=>{await ready;seq+=1;const id=seq;const pr=new Promise((resolve,reject)=>p.set(id,{resolve,reject}));ws.send(JSON.stringify({id,method,params}));return pr};return {send,ev,close:()=>ws.close()}}
await waitB()
const created = await fetch('http://127.0.0.1:'+port+'/json/new?'+encodeURIComponent('http://127.0.0.1:5310/'),{method:'PUT'})
const tg = await created.json()
const c = connect(tg.webSocketDebuggerUrl)
await c.send('Runtime.enable')
await c.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await c.send('Page.navigate',{url:'http://127.0.0.1:5310/'})
await sleep(2500)
const click = (txt) => c.send('Runtime.evaluate',{expression:"[...document.querySelectorAll('button')].find(b=>b.textContent.trim().toLowerCase().includes('" + txt + "')).click()",returnByValue:true})
await click('guest')
await sleep(2500)
await click('market')
await sleep(15000)
const shot = async (name) => { const d = await c.send('Page.captureScreenshot',{format:'png',fromSurface:true}); writeFileSync('shots/final/'+name+'.png', Buffer.from(d.data,'base64')) }
const cam = (p, t2) => c.send('Runtime.evaluate',{expression:'window.__tavern.setFreeCamera([' + p.join(',') + '],[' + t2.join(',') + '])',returnByValue:true})
await cam([3.4, 2.0, 30], [-2, 7.5, -8]); await sleep(2600); await shot('01-hero')
await cam([9.6, 1.8, 34], [-9, 5, 4]); await sleep(2600); await shot('02-street')
await cam([1.2, 3.6, 24], [0, 2.2, 4]); await sleep(2600); await shot('03-bridge')
await cam([8, 2.2, -6], [-21, 14, -78]); await sleep(2600); await shot('04-pagoda')
await c.send('Runtime.evaluate',{expression:"window.__tavern.setAtmosphere('dusk')",returnByValue:true}); await sleep(4500)
await cam([3.4, 2.0, 30], [-2, 7.5, -8]); await sleep(2600); await shot('05-dusk')
await c.send('Runtime.evaluate',{expression:"window.__tavern.setAtmosphere('night')",returnByValue:true}); await sleep(4500)
await cam([3.4, 2.0, 30], [-2, 7.5, -8]); await sleep(2600); await shot('06-night')
await c.send('Runtime.evaluate',{expression:"window.__tavern.setAtmosphere('bluehour')",returnByValue:true}); await sleep(4500)
await cam([1.2, 3.6, 24], [0, 2.2, 4]); await sleep(2600); await shot('07-bluehour')
// 场景切换回归：坊市 → 大堂 → 坊市
await click('hall'); await sleep(7000)
const r1 = await c.send('Runtime.evaluate',{expression:"JSON.stringify(window.__tavern.stats())",returnByValue:true})
await click('market'); await sleep(15000)
const r2 = await c.send('Runtime.evaluate',{expression:"JSON.stringify(window.__tavern.stats())",returnByValue:true})
await shot('08-back-to-market')
const errs = c.ev.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>JSON.stringify(e.params.exceptionDetails?.exception?.description||e.params).slice(0,300))
const logs = c.ev.filter(e=>e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>(e.params.args||[]).map(a=>a.value||a.description).join(' ').slice(0,200))
console.log('hall:', r1.result?.value)
console.log('market:', r2.result?.value)
console.log('exceptions:', JSON.stringify(errs))
console.log('console errors:', JSON.stringify(logs.slice(-6)))
c.close(); chrome.kill()
import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Trusted desktop placement, sorted/invalid drops and cancellation, synthetic offline library. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix

const btn=(page,name)=>page.getByRole('button',{name,exact:true})
const grid=page=>page.locator('#desktop #files')
async function create(page,name){
 await openDesktopActions(page);await page.getByRole('menuitem',{name:'New Folder',exact:true}).click()
 const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await btn(d,'Create').click();await d.waitFor({state:'hidden'});await page.locator('#desktop .finder-desktop[role="region"]').focus()
}
async function sort(page,value){
 await openDesktopActions(page);await page.getByRole('menuitem',{name:'Sort by',exact:true}).click()
 await page.getByRole('menu',{name:'Sort by',exact:true}).getByRole('menuitem',{name:value,exact:true}).click();await page.waitForFunction(value=>document.querySelector('.finder-desktop').dataset.sort===value,value);await page.locator('#desktop .finder-desktop[role="region"]').focus()
}
async function snapshot(page){
 return page.evaluate(async()=>{
  const raw=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=raw?.active.name||'study-desktop'
  const d=await new Promise((res,rej)=>{const r=indexedDB.open(name);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);r.onupgradeneeded=()=>{r.transaction.abort();rej(Error('Unexpected library'))}})
  try{const read=store=>new Promise((res,rej)=>{const r=d.transaction(store,'readonly').objectStore(store).getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});return {rows:(await read('entries')).filter(x=>['Hi A','Hi B'].includes(x.name)).sort((a,b)=>a.name.localeCompare(b.name)),sort:(await read('preferences'))[0]?.sort??'Manual'}}finally{d.close()}
 })
}
async function point(page,manual){
 const tile=btn(page,'Hi A — Folder');await tile.waitFor()
 return tile.evaluate((el,manual)=>{
  const g=el.closest('#files'),item=el.closest('[data-file-id]'),r=g.getBoundingClientRect(),t=el.getBoundingClientRect(),css=getComputedStyle(g)
  const widths=css.gridTemplateColumns.split(/\s+/).map(parseFloat).filter(n=>n>0),rowGap=parseFloat(css.rowGap)||0,row=parseFloat(css.gridTemplateRows)||parseFloat(css.gridAutoRows)
  const top=r.top+(parseFloat(css.paddingTop)||0)
  const col=manual?Number(item.style.gridColumnStart)-1:0,oldRow=manual?Number(item.style.gridRowStart)-1:0
  // Target the same actual rendered grid column. Assuming right-aligned
  // tracks gives the wrong physical drop point on a start-aligned Desktop.
  const cell=item.getBoundingClientRect()
  const x=cell.x+cell.width/2,y=manual?top+(oldRow+2)*(row+rowGap)+row/2:Math.min(r.bottom-25,innerHeight-110)
  const from={x:t.x+t.width/2,y:t.y+t.height/2},hit=document.elementFromPoint(x,y)
  return {from,to:{x,y},slot:manual?(oldRow+2)*widths.length+col:null,row:manual?oldRow+3:null,col:manual?col+1:null,valid:!!hit&&g.contains(hit)&&!hit.closest('[data-file-id]')&&y<innerHeight-60,grid:{x:r.x,y:r.y}}
 },manual)
}
async function trace(page){await page.evaluate(()=>{window.__placement=[];const g=document.querySelector('#files'),record=e=>{if(window.__placement.length<100)window.__placement.push({type:e.type,trusted:e.isTrusted})};for(const t of ['dragstart','dragover','drop','dragend','pointercancel','pointerup'])document.addEventListener(t,record,true);new MutationObserver(()=>{if(g.classList.contains('finder-drop-target'))window.__placement.push({type:'full-background'})}).observe(g,{attributes:true,attributeFilter:['class']})})}
async function assertClear(page){await page.waitForFunction(()=>!document.querySelector('.finder-drop-target,.finder-drop-background,.desktop-icon-drag-ghost'));const events=await page.evaluate(()=>window.__placement);assert.ok(!events.some(e=>e.type==='full-background'),'desktop must never show the full wallpaper drop fill');return events}
let browser;const contexts=[]
try{
 browser=await chromium.launch({headless:true})
 for(const phone of [false,true]){
  const c=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1280,height:800},isMobile:phone,hasTouch:phone,reducedMotion:'reduce'});contexts.push(c)
  const page=await c.newPage();page.setDefaultTimeout(45000);await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000});await c.setOffline(true)
  await create(page,'Hi A');await create(page,'Hi B');await trace(page)
  const perform=async(p,cancel=false)=>{
   await page.evaluate(()=>{window.__placement.length=0})
   assert.ok(p.valid,JSON.stringify(p))
   if(phone){const cdp=await c.newCDPSession(page);try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p.from]});await page.waitForTimeout(400);for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:p.from.x+(p.to.x-p.from.x)*i/8,y:p.from.y+(p.to.y-p.from.y)*i/8}]});await page.waitForTimeout(25)}await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]})}finally{await cdp.detach()}}
   else if(cancel){await page.mouse.move(p.from.x,p.from.y);await page.mouse.down();await page.mouse.move(p.to.x,p.to.y,{steps:12});await page.keyboard.press('Escape');await page.mouse.up()}
   else await btn(page,'Hi A — Folder').dragTo(grid(page),{targetPosition:{x:p.to.x-p.grid.x,y:p.to.y-p.grid.y}})
  }
  const before=await snapshot(page),normal=await point(page,true);await perform(normal);await page.waitForFunction(({row,col})=>{const e=document.querySelector('[data-file-id] .file-tile[aria-label="Hi A — Folder"]')?.closest('[data-file-id]');return Number(e?.style.gridRowStart)===row&&Number(e?.style.gridColumnStart)===col&&document.querySelector('#toast')?.textContent.includes('Icon moved')},{row:normal.row,col:normal.col})
  const after=await snapshot(page);assert.equal(after.rows[0].slot,normal.slot);assert.equal(after.rows[0].order,before.rows[0].order);assert.deepEqual(after.rows[1],before.rows[1]);await assertClear(page)
  await sort(page,'Name');const sorted=await snapshot(page);await perform(await point(page,false));await page.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('Sort by → Manual'));assert.deepEqual(await snapshot(page),sorted);assert.equal(sorted.sort,'Name');await assertClear(page)
  await sort(page,'Manual');const cancelBefore=await snapshot(page);await perform(await point(page,true),true);const events=await assertClear(page);assert.deepEqual(await snapshot(page),cancelBefore);assert.ok(events.some(e=>e.trusted&&e.type===(phone?'pointercancel':'dragend')),'trusted cancellation not observed '+JSON.stringify(events));assert.equal(await page.locator('.window.active:not([hidden])').count(),0)
  console.log('DESKTOP_PLACEMENT_NATIVE '+JSON.stringify({phone,manualSlot:normal.slot,sortedUnchanged:true,cancelledUnchanged:true,backgroundClear:true}))
  await c.close()
 }
}finally{await Promise.allSettled(contexts.map(c=>c.close()));await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

// Keyboard-only manual placement shares exactly the same release gate.
await import('./desktop-keyboard-placement.mjs')

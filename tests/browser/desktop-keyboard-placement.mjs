import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Keyboard placement and independent IndexedDB changes in a disposable library. */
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
async function sort(page,value){
 await openDesktopActions(page);await page.getByRole('menuitem',{name:'Sort by',exact:true}).click()
 await page.getByRole('menu',{name:'Sort by',exact:true}).getByRole('menuitem',{name:value,exact:true}).click();await page.waitForFunction(value=>document.querySelector('.finder-desktop').dataset.sort===value,value);await page.locator('#desktop .finder-desktop[role="region"]').focus()
}
async function snapshot(page){
 return page.evaluate(async()=>{
  const raw=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=raw?.active.name||'study-desktop'
  const d=await new Promise((res,rej)=>{const r=indexedDB.open(name);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);r.onupgradeneeded=()=>{r.transaction.abort();rej(Error('Unexpected library'))}})
  try{const read=store=>new Promise((res,rej)=>{const r=d.transaction(store,'readonly').objectStore(store).getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});return {rows:(await read('entries')).filter(x=>['Hi A','Hi B','Hi C','Hi D'].includes(x.name)).sort((a,b)=>a.name.localeCompare(b.name)),sort:(await read('preferences'))[0]?.sort??'Manual'}}finally{d.close()}
 })
}

const fixture=[['ka','Hi A',0],['kb','Hi B',1],['kc','Hi C',9]].map(([id,name,slot],i)=>({id,name,slot,type:'folder',parentId:'',order:i,updated:1700000000000+i}))
async function seed(page){await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor();await page.evaluate(async rows=>{const raw=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=raw?.active.name||'study-desktop';const d=await new Promise((res,rej)=>{const r=indexedDB.open(name);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});try{await new Promise((res,rej)=>{const tx=d.transaction('entries','readwrite'),st=tx.objectStore('entries');for(const x of rows)st.put(x);tx.oncomplete=res;tx.onerror=rej})}finally{d.close()}},fixture);await page.reload();await page.locator('#desktop .finder-desktop').waitFor();await sort(page,'Manual')}
const toast=page=>page.locator('#toast'),clearStatus=page=>page.evaluate(()=>{const t=document.querySelector('#toast');t.hidden=true;t.textContent=''}),status=async(page,t)=>page.waitForFunction(t=>{const e=document.querySelector('#toast');return !!e&&!e.hidden&&e.getAttribute('role')==='status'&&e.textContent.includes(t)},t,{timeout:4000})
const slotRows=x=>x.rows.map(r=>[r.name,r.slot])
function expected(before,changes){return {...before,rows:before.rows.map(r=>changes[r.id]===undefined?r:{...r,slot:changes[r.id]})}}
let browser,c;try{
 browser=await chromium.launch({headless:true});c=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});const page=await c.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);await seed(page);
 const a=btn(page,'Hi A — Folder'),b=btn(page,'Hi B — Folder');await a.focus();assert.ok(await a.evaluate(e=>document.activeElement===e));await page.evaluate(()=>{window.__keyTrace=[];document.addEventListener('keydown',e=>window.__keyTrace.push({trusted:e.isTrusted,key:e.key,ctrl:e.ctrlKey,shift:e.shiftKey}),true)});
 let before=await snapshot(page);assert.deepEqual(slotRows(before),[['Hi A',0],['Hi B',1],['Hi C',9]]);
 await clearStatus(page);await page.keyboard.press('Control+Shift+ArrowRight');
 try{await status(page,'Icon moved')}catch(e){console.log('KEYBOARD_SLOT_BASELINE '+JSON.stringify({before,after:await snapshot(page),trace:await page.evaluate(()=>window.__keyTrace),status:await toast(page).textContent()}));throw e}
 let after=await snapshot(page);assert.deepEqual(after,expected(before,{ka:1,kb:0}));assert.ok(await a.evaluate(e=>document.activeElement===e));console.log('KEYBOARD_SLOT_SWAP '+JSON.stringify({before,after}));
 before=after;await clearStatus(page);await page.keyboard.press('Control+Shift+ArrowRight');await status(page,'column 3');after=await snapshot(page);assert.deepEqual(after,expected(before,{ka:2}));console.log('KEYBOARD_SLOT_BLANK '+JSON.stringify({before,after}));
 before=after;await clearStatus(page);await page.keyboard.press('Control+Shift+ArrowUp');await status(page,'grid boundary');assert.deepEqual(await snapshot(page),before);await b.focus();await clearStatus(page);await page.keyboard.press('Control+Shift+ArrowLeft');await status(page,'grid boundary');assert.deepEqual(await snapshot(page),before);
 await b.focus();await page.keyboard.press('ArrowRight');assert.ok(await a.evaluate(e=>document.activeElement===e));assert.deepEqual(await snapshot(page),before);
 await sort(page,'Name');before=await snapshot(page);await a.focus();await clearStatus(page);await page.keyboard.press('Control+Shift+ArrowRight');await status(page,'Sort by');assert.deepEqual(await snapshot(page),before);
 await sort(page,'Manual');before=await snapshot(page);
 const editDurable=async(row,remove=false)=>page.evaluate(async({row,remove})=>{const raw=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=raw?.active.name||'study-desktop';const d=await new Promise((res,rej)=>{const r=indexedDB.open(name);r.onsuccess=()=>res(r.result);r.onerror=rej});try{await new Promise((res,rej)=>{const tx=d.transaction('entries','readwrite'),st=tx.objectStore('entries');if(remove)st.delete(row.id);else st.put(row);tx.oncomplete=res;tx.onerror=rej})}finally{d.close()}},{row,remove});
 const stale={...before.rows[1],star:true};
 await editDurable(stale);await a.focus();await clearStatus(page);await page.keyboard.press('Control+Shift+ArrowLeft');await status(page,'Nothing was moved');let staleActual=await snapshot(page);assert.deepEqual(staleActual,{...before,rows:before.rows.map(r=>r.id===stale.id?stale:r)});await editDurable(before.rows[1]);
 const extra={id:'kd',name:'Hi D',slot:5,type:'folder',parentId:'',order:3,updated:1700000000010};
 await editDurable(extra);await a.focus();await clearStatus(page);await page.keyboard.press('Control+Shift+ArrowLeft');await status(page,'Nothing was moved');assert.deepEqual(await snapshot(page),{...before,rows:[...before.rows,extra]});await editDurable(extra,true);
 const trusted=await page.evaluate(()=>window.__keyTrace);assert.ok(trusted.some(e=>e.trusted&&e.key==='ArrowRight'&&e.ctrl&&e.shift));console.log('KEYBOARD_SLOT_DURABLE_CONFLICTS '+JSON.stringify({staleActual,trusted,rowsUnchanged:true}));
 await page.reload();await page.locator('#desktop .finder-desktop').waitFor();assert.deepEqual(await snapshot(page),before);assert.equal(await page.locator('.window.active:not([hidden])').count(),0);
 assert.deepEqual(errors,[]);console.log('KEYBOARD_SLOT_PASS '+JSON.stringify({slots:slotRows(before),errors,physical:false}));
}finally{await c?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

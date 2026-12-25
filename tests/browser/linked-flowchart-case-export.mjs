import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(s,name)=>s.getByRole('button',{name,exact:true})
const stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
const oldSource='flowchart LR\n A[Original diagram தமிழ்] --> B[Done]'
const upper='<p>Uppercase note தமிழ்</p><FIGURE DATA-FLOWCHART="flow"></FIGURE>',mixed='<p>Mixed note தமிழ்</p><FiGuRe DaTa-FlOwChArT="flow"></FiGuRe>'
const fixture={version:2,entries:[row('notes','','notes','Linked Case Notes'),row('note-upper','notes','note','Uppercase note',{html:upper}),row('note-mixed','notes','note','Mixed note',{html:mixed}),row('flows','','flowcharts','Linked Case Flows'),row('flow','flows','flowchart','Saved diagram',{answer:oldSource})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
let browser,context
try{
 browser=await chromium.launch({headless:true})
 context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true,reducedMotion:'reduce'})
 // Test-only deterministic scheduling: hold an intact request after the
 // real prepared article reaches the actual PDF worker. No PDF, DOM,
 // save, validation, or worker response is fabricated or altered.
 await context.addInitScript(()=>{const Native=window.Worker;window.Worker=class extends Native{constructor(url,options){super(url,options);this.semantic=options?.name==='study-semantic-pdf'}postMessage(...args){if(this.semantic&&window.__holdPdf){window.__holdPdf=false;window.__releasePdf=()=>{window.__releasePdf=null;super.postMessage(...args)};return}return super.postMessage(...args)}}})
 const page=await context.newPage();page.setDefaultTimeout(45000);const errors=[],offOrigin=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())})
 await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000});await context.setOffline(true)
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'linked-case.dc'));await activateVerifiedFixture(page)
 const stored=()=>page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected database creation'))}});try{return await new Promise((ok,bad)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})}finally{db.close()}})
 const initial=await stored();assert.equal(initial.find(x=>x.id==='note-upper').html,upper);assert.equal(initial.find(x=>x.id==='note-mixed').html,mixed)
 const flowTile=btn(page,'Linked Case Flows.flowchart — Flowchart File');await flowTile.dblclick()
 const flow=page.locator('.window[data-entry-id="flows"]');await btn(flow,'Open Saved diagram').click();await btn(flow,'Edit flowchart').waitFor()
 await btn(page.locator('#dock-shell'),'Show desktop').click()
 const noteTile=btn(page,'Linked Case Notes.notes — Notes File');await noteTile.dblclick()
 const notes=page.locator('.window[data-entry-id="notes"]');await btn(notes,'Open note Uppercase note').click();const diagram=notes.locator('.linked-flowchart-preview img');await diagram.scrollIntoViewIfNeeded();await diagram.waitFor()
 const dock=page.locator('#dock')
 const show=async(win,label)=>{await btn(dock,'Show '+label).click();await page.waitForFunction(id=>document.querySelector('.window.active:not([hidden])')?.dataset.entryId===id,await win.getAttribute('data-entry-id'))}
 const downloads=[];page.on('download',d=>downloads.push(d))
 async function race(scope,marker){
  await page.evaluate(()=>{window.__holdPdf=true})
  if(scope==='note')await btn(notes,'Save as PDF').click();else await chooseNotesExport(page,notes,'book','pdf')
  await page.waitForFunction(()=>typeof window.__releasePdf==='function',undefined,{timeout:45000})
  await show(flow,'Linked Case Flows.flowchart');await btn(flow,'Edit flowchart').click()
  const field=flow.getByRole('textbox',{name:'Flowchart code'}),source='flowchart LR\n A['+marker+' தமிழ்] --> B[Done]'
  await field.fill(source);await field.blur();await btn(flow,'Save').waitFor();await page.waitForFunction(()=>!!document.querySelector('.window.active .collection-editor-actions button[type=submit]:not(:disabled)'))
  await btn(flow,'Save').click();await btn(flow,'Edit flowchart').waitFor()
  const saved=await stored();assert.equal(saved.find(x=>x.id==='flow').answer,source);assert.equal(saved.find(x=>x.id==='note-upper').html,upper);assert.equal(saved.find(x=>x.id==='note-mixed').html,mixed)
  const before=downloads.length;await page.evaluate(()=>window.__releasePdf())
  await show(notes,'Linked Case Notes.notes')
  await btn(notes,'Cancel export').waitFor({state:'hidden',timeout:45000});await page.waitForTimeout(200)
  if(downloads.length>before){const dl=downloads.at(-1),text=execFileSync('pdftotext',['-raw',await dl.path(),'-'],{encoding:'utf8'});console.log('STALE_LINK_DOWNLOAD',scope,JSON.stringify({text,marker,filename:dl.suggestedFilename()}))}
  assert.equal(downloads.length,before,scope+' must refuse stale linked diagram without downloading any bytes')
  assert.match(await notes.locator('.notes-export-status').innerText(),/changed|Nothing was exported/i)
  const event=page.waitForEvent('download',{timeout:45000});if(scope==='note')await btn(notes,'Save as PDF').click();else await chooseNotesExport(page,notes,'book','pdf')
  const retry=await event,result=execFileSync('pdftotext',['-raw',await retry.path(),'-'],{encoding:'utf8'});assert.ok(result.replace(/\s+/g,' ').includes(marker),result);assert.ok(!result.includes('Original diagram'));assert.equal(retry.suggestedFilename().endsWith('.pdf'),true)
  console.log('LINKED_CASE_EXPORT_RETRY',scope,marker)
 }
 await race('note','Updated individual link')
 await btn(notes,'All notes').click();await btn(notes,'Open note Mixed note').waitFor()
 await race('book','Updated full book link')
 const final=await stored();for(const record of initial.filter(x=>x.id!=='flow'))assert.deepEqual(final.find(x=>x.id===record.id),record)
 assert.deepEqual(errors,[]);assert.deepEqual(offOrigin,[]);console.log('LINKED_MIXED_CASE_SNAPSHOT_NATIVE_PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

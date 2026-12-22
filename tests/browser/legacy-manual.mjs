/** Actual Chromium legacy backup import, memory-only edits, manual Save/Cancel and offline restart. Synthetic data only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=p=>p.locator('.window.active:not([hidden])')
async function menu(page,name){const create=btn(page,'Create or manage desktop');await create.focus();await create.click();await page.getByRole('menuitem',{name,exact:true}).click();const d=page.locator('dialog[open]');await d.waitFor();return d}

const fixture={version:2,entries:[{id:'legacy-qa-note',parentId:'',type:'note',name:'Legacy QA note',html:'<p>Original தமிழ்</p>',updated:1700000000000,order:1700000000000}],prefs:{id:'prefs',theme:'Focus',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
async function row(page){return page.evaluate(()=>new Promise((ok,bad)=>{const q=indexedDB.open('study-desktop');q.onerror=()=>bad(q.error);q.onsuccess=()=>{const db=q.result;const tx=db.transaction('entries','readonly'),request=tx.objectStore('entries').get('legacy-qa-note');request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error);tx.oncomplete=()=>db.close()}}))}
async function assetCount(page){return page.evaluate(()=>new Promise((ok,bad)=>{const q=indexedDB.open('study-desktop');q.onerror=()=>bad(q.error);q.onsuccess=()=>{const db=q.result,tx=db.transaction('assets','readonly'),request=tx.objectStore('assets').count();request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error);tx.oncomplete=()=>db.close()}}))}
async function open(page,name){const tile=btn(page,name+' — Note');await tile.waitFor();await tile.tap();const win=page.locator('.window.active[data-entry-id="legacy-qa-note"]');await win.waitFor();return win}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,acceptDownloads:true,serviceWorkers:'allow'});const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await page.locator('#files').waitFor();assert.equal(await page.locator('#files [data-file-id]').count(),0,'Disposable browser unexpectedly has data')
 const backup=await menu(page,'Backup & Restore');const chooser=page.waitForEvent('filechooser');await btn(backup,'Import JSON backup').click();await (await chooser).setFiles({name:'synthetic-legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})
 const replace=page.locator('dialog[open]');await btn(replace,'Replace').waitFor();await btn(replace,'Replace').click()
 await btn(page,'Legacy QA note — Note').waitFor();assert.equal((await row(page)).html,fixture.entries[0].html);assert.equal(await assetCount(page),0)
 let win=await open(page,'Legacy QA note'),title=win.getByRole('textbox',{name:'Note title'});await title.fill('Not saved தமிழ்');await page.waitForFunction(()=>document.querySelector('.island-pill')?.textContent.includes('1 unsaved'))
 await page.waitForTimeout(850);assert.equal((await row(page)).name,'Legacy QA note','Legacy title must not autosave')
 const rejectClose=page.waitForEvent('dialog');const closeClick=btn(win,'Close window').click();const rejectDialog=await rejectClose;assert.equal(rejectDialog.type(),'confirm');assert.match(rejectDialog.message(),/Discard unsaved changes/);await rejectDialog.dismiss();await closeClick;await win.waitFor();assert.equal(await title.inputValue(),'Not saved தமிழ்');assert.equal((await row(page)).name,'Legacy QA note')
 const cancelConfirm=page.waitForEvent('dialog');const cancelClick=btn(win,'Cancel').click();const cancelDialog=await cancelConfirm;assert.equal(cancelDialog.type(),'confirm');assert.match(cancelDialog.message(),/Discard unsaved changes/);await cancelDialog.accept();await cancelClick;await page.waitForFunction(()=>document.querySelector('.window.active [aria-label="Note title"]')?.value==='Legacy QA note');assert.equal((await row(page)).name,'Legacy QA note')
 const cleanEditor=win.locator('.editor.tiptap[contenteditable=true]');await cleanEditor.waitFor()
 const invalid=page.waitForEvent('filechooser');await btn(win,'Insert image').click();await (await invalid).setFiles({name:'spoof.png',mimeType:'image/png',buffer:Buffer.from('%PDF-1.4 synthetic non-image')})
 await page.waitForFunction(()=>{const t=document.querySelector('#toast');return t&&!t.hidden&&t.textContent.includes('images can be uploaded')});await page.waitForFunction(()=>!document.querySelector('[data-attachment-busy]'));assert.equal((await row(page)).html,fixture.entries[0].html);assert.equal(await cleanEditor.locator('figure[data-asset]').count(),0);assert.equal(await assetCount(page),0)
 const damaged=page.waitForEvent('filechooser');await btn(win,'Insert image').click();await (await damaged).setFiles({name:'truncated.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])})
 await page.waitForFunction(()=>{const t=document.querySelector('#toast');return t&&!t.hidden&&t.textContent.includes('Invalid or damaged image')});await page.waitForFunction(()=>!document.querySelector('[data-attachment-busy]'));assert.equal(await assetCount(page),0);assert.equal((await row(page)).html,fixture.entries[0].html)
 await title.fill('Saved தமிழ்');const editor=win.locator('.editor.tiptap[contenteditable=true]');await editor.waitFor();await editor.fill('Exact தமிழ் manual content');await editor.blur()
 await page.waitForFunction(()=>document.querySelector('.island-pill')?.textContent.includes('1 unsaved'))
 await page.waitForTimeout(850);assert.equal((await row(page)).html,fixture.entries[0].html)
 const pill=page.locator('.island-pill');await pill.click();const panel=page.getByRole('region',{name:'Activity and focus timer'});await panel.waitFor();assert.match(await panel.getByRole('combobox',{name:'Choose unsaved file'}).locator('option:checked').innerText(),/Saved தமிழ்/)
 await btn(panel,'Save selected file').click();await page.waitForFunction(()=>document.querySelector('.island-unsaved')?.textContent.includes('No unsaved files'))
 const saved=await row(page);assert.equal(saved.id,'legacy-qa-note');assert.equal(saved.name,'Saved தமிழ்');assert.match(saved.html,/Exact தமிழ் manual content/)
 await pill.click();await btn(win,'Close window').click();await win.waitFor({state:'hidden'})
 await context.setOffline(true);const navigation=await page.reload({waitUntil:'domcontentloaded'});assert.ok(navigation?.fromServiceWorker(),'Offline reload was not served by worker');await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000});win=await open(page,'Saved தமிழ்');await win.locator('.editor.tiptap[contenteditable=true]').waitFor();assert.match(await win.locator('.editor.tiptap').innerText(),/Exact தமிழ் manual content/);assert.deepEqual(await row(page),saved);assert.equal(await assetCount(page),0)
 console.log('PASS_LEGACY_MANUAL_BROWSER '+JSON.stringify({imported:true,unchangedBeforeSave:true,cancel:true,savedByIsland:true,stableId:true,offlineReload:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

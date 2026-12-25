/** Native floating-window clipboard intent regression, synthetic data only.
 * Delayed clipboard responses model a real OS permission/clipboard delay. */
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(s,name)=>s.getByRole('button',{name,exact:true}),stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
const fixture={version:2,entries:[row('alpha','','flowcharts','Alpha Context'),row('a','alpha','flowchart','Alpha original',{answer:'flowchart LR\n A[Alpha] --> B[Done]'}),row('sticky','','stickies','Sticky Context'),row('s','sticky','note','Sticky original',{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>Alpha body தமிழ்</p>'}),row('beta','','concepts','Beta Context'),row('b','beta','concept','Beta original',{trick:'Beta trick',html:'<p>Beta body தமிழ்</p>'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
let browser,context
try{
 browser=await chromium.launch({headless:true})
 context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true,reducedMotion:'reduce'})
 await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(url).origin})
 await context.addInitScript(()=>{const cb=navigator.clipboard,read=cb.readText.bind(cb),write=cb.writeText.bind(cb);Object.defineProperty(cb,'readText',{value:()=>{if(!window.__holdClipboardRead)return read();window.__holdClipboardRead=false;return new Promise(resolve=>{window.__releaseClipboard=()=>{window.__releaseClipboard=null;resolve('SYNTHETIC PASTE')}})}});Object.defineProperty(cb,'writeText',{value:async text=>{await write(text);if(!window.__holdClipboardWrite)return;window.__holdClipboardWrite=false;await new Promise(resolve=>{window.__releaseClipboard=()=>{window.__releaseClipboard=null;resolve()}})}})})
 const page=await context.newPage();page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor()
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore');const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'context-race.dc'));await activateVerifiedFixture(page)
 const stored=()=>page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})}finally{db.close()}})
 const initial=await stored()
 await btn(page,'Alpha Context.flowchart — Flowchart File').dblclick()
 const a=page.locator('.window[data-entry-id="alpha"]');await btn(a,'Open Alpha original').click();await btn(a,'Edit flowchart').click();await a.getByRole('textbox',{name:'Flowchart title'}).waitFor()
 await btn(page.locator('#dock-shell'),'Show desktop').click()
 await btn(page,'Sticky Context.sticky — Sticky File').dblclick()
 const sw=page.locator('.window[data-entry-id="sticky"]');await btn(sw,'Edit sticky: Sticky original').click();await sw.locator('.editor.tiptap[contenteditable=true]').waitFor()
 await btn(page.locator('#dock-shell'),'Show desktop').click()
 await btn(page,'Beta Context.concept — Concept File').dblclick()
 const b=page.locator('.window[data-entry-id="beta"]');await btn(b,'Edit Beta original').click();await b.locator('.editor.tiptap[contenteditable=true]').waitFor()
 const show=async id=>{await btn(page.locator('#dock'),'Show '+({alpha:'Alpha Context.flowchart',beta:'Beta Context.concept',sticky:'Sticky Context.sticky'}[id])).click();await page.waitForFunction(id=>document.querySelector('.window.active:not([hidden])')?.dataset.entryId===id,id)}
 const af=a.getByRole('textbox',{name:'Flowchart title'}),bf=b.getByRole('textbox',{name:'Concept text'}),ar=sw.locator('.editor.tiptap[contenteditable=true]'),br=b.locator('.editor.tiptap[contenteditable=true]')
 const menu=page.locator('.app-context-menu[role=menu]')
 async function action(target,label,hold){
  await target.press('Shift+F10');await menu.waitFor();await page.evaluate(hold=>{window[hold]=true},hold);await menu.getByRole('menuitem',{name:label,exact:true}).click();await page.waitForFunction(()=>typeof window.__releaseClipboard==='function')
 }
 async function release(){await page.evaluate(()=>window.__releaseClipboard());await page.waitForTimeout(180)}
 const active=()=>page.evaluate(()=>document.querySelector('.window.active:not([hidden])')?.dataset.entryId)
 const selectField=async(field,start,end)=>{await field.focus();await field.evaluate((el,[start,end])=>el.setSelectionRange(start,end),[start,end])}
 // Existing input selection remains unchanged, but the user explicitly
 // moves to a distinct floating editor while the Clipboard permission waits.
 await show('alpha');await selectField(af,0,5);await action(af,'Paste','__holdClipboardRead');await show('beta');await bf.focus();await release()
 console.log('CONTEXT_DELAYED_FIELD_OBSERVED',JSON.stringify({alpha:await af.inputValue(),active:await active(),betaFocused:await bf.evaluate(el=>el===document.activeElement)}))
 assert.equal(await af.inputValue(),'Alpha original','Delayed Paste must not mutate the previous window');assert.equal(await active(),'beta');assert.ok(await bf.evaluate(el=>el===document.activeElement))
 // A caret move in the same unchanged input also invalidates a captured range.
 await show('alpha');await selectField(af,0,5);await action(af,'Paste','__holdClipboardRead');await af.press('End');await release();assert.equal(await af.inputValue(),'Alpha original');assert.equal(await af.evaluate(el=>el.selectionStart),'Alpha original'.length)
 // Rich editor clipboard result has the same exact-origin rule.
 await show('sticky');await ar.focus();await ar.press('End');await action(ar,'Paste','__holdClipboardRead');await show('beta');await br.focus();await release();assert.equal(await ar.innerText(),'Alpha body தமிழ்');assert.equal(await active(),'beta');assert.ok(await br.evaluate(el=>el===document.activeElement))
 // Cut may have already copied the explicit selection to clipboard, but
 // must never delete it after the user leaves that field or editor.
 await show('alpha');await selectField(af,0,5);await action(af,'Cut','__holdClipboardWrite');await show('beta');await bf.focus();await release();assert.equal(await af.inputValue(),'Alpha original');assert.equal(await active(),'beta')
 await show('sticky');await ar.focus();await ar.press('Home');await ar.press('Shift+End');await action(ar,'Cut','__holdClipboardWrite');await show('beta');await br.focus();await release();assert.equal(await ar.innerText(),'Alpha body தமிழ்');assert.equal(await active(),'beta')
 // A fresh explicit context Paste with unchanged focus/range still works,
 // and remains an unsaved manual draft until the user presses Save.
 await show('alpha');await selectField(af,0,5);await action(af,'Paste','__holdClipboardRead');await release();assert.equal(await af.inputValue(),'SYNTHETIC PASTE original');assert.deepEqual(await stored(),initial)
 await show('sticky');await ar.focus();await ar.press('End');await action(ar,'Paste','__holdClipboardRead');await release();assert.match(await ar.innerText(),/SYNTHETIC PASTE/);assert.deepEqual(await stored(),initial)
 page.once('dialog',dialog=>dialog.accept());await btn(sw,'Cancel sticky').click();await btn(sw,'Edit sticky: Sticky original').waitFor();await show('alpha');page.once('dialog',dialog=>dialog.accept());await btn(a,'Cancel flowchart edit').click();await btn(a,'Edit flowchart').waitFor()
 assert.deepEqual(await stored(),initial);assert.deepEqual(errors,[]);console.log('CONTEXT_CLIPBOARD_EXACT_WINDOW_RANGE_NATIVE_PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

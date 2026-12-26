import {chooseVisualFormat} from './visual-export-sheet-helper.mjs'
import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
/** Native disposable UI routes: HTML export is a separate read-only download,
 * reached from real collection/card/detail controls and both system entries. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',artifacts=process.env.STUDY_HTML_UI_ARTIFACTS
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream','.txt':'text/plain'}
await stat(join(dist,'index.html'));if(artifacts)await mkdir(artifacts,{recursive:true})
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
let browser,context
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
const cases=[
 {id:'terms',label:'HTML Terms.terms — Terms File',card:'Term Alpha',sibling:'Term Beta',locator:w=>w.locator('[data-card-id="term-a"]'),content:'Alpha term memory'},
 {id:'notes',label:'HTML Notes.notes — Notes File',card:'Note Alpha',sibling:'Note Beta',locator:w=>btn(w,'Open note Note Alpha'),content:'Alpha note தமிழ்'},
 {id:'concepts',label:'HTML Concepts.concept — Concept File',card:'Concept Alpha',sibling:'Concept Beta',locator:w=>w.locator('[data-card-id="concept-a"]'),content:'Alpha concept memory'},
 {id:'stickies',label:'HTML Sticky.sticky — Sticky File',card:'Sticky Alpha',sibling:'Sticky Beta',locator:w=>btn(w,'Edit sticky: Sticky Alpha'),content:'Alpha sticky body'},
 {id:'flows',label:'HTML Flow.flowchart — Flowchart File',card:'Flow Alpha',sibling:'Flow Beta',locator:w=>w.locator('article.collection-flow-card[aria-label="Flow Alpha"]'),content:'Flow Alpha'}
]
async function inspectDownload(page,download,required,forbidden,name){
 assert.equal(await download.failure(),null);assert.match(download.suggestedFilename(),/\.html$/i)
 const bytes=await readFile(await download.path()),html=bytes.toString('utf8');assert.match(html,/<!doctype html>/i)
 const proof=await page.evaluate(html=>{const doc=new DOMParser().parseFromString(html,'text/html');return {text:doc.body.textContent,scope:doc.documentElement.dataset.scopeMode??'',tabs:doc.querySelectorAll('.reader-tabs').length,search:doc.querySelectorAll('#reader-search').length,file:doc.querySelectorAll('#reader-file').length}},html);const text=proof.text;const workspace=name.includes('-workspace-');assert.equal(proof.scope==='',workspace);assert.deepEqual([proof.tabs,proof.search,proof.file],workspace?[1,1,1]:[0,0,0])
 for(const r of required)assert.ok(text.includes(r),name+' missing '+r)
 for(const f of forbidden)assert.ok(!text.includes(f),name+' leaked '+f)
 assert.ok(!/contenteditable\s*=\s*["']?true/i.test(html),'HTML must not be editable')
 if(artifacts)await writeFile(join(artifacts,name+'.html'),bytes)
 return bytes.length
}
async function openCardMenu(page,card,touch){
 const handle=card.locator('button[aria-label^="Edit "],button[aria-label^="Open "]').first();if(await handle.count())card=handle
 if(!touch){await card.click({button:'right'});return}
 await card.scrollIntoViewIfNeeded();const box=await card.boundingBox();assert.ok(box);const cdp=await page.context().newCDPSession(page)
 try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+Math.min(box.height/2,22)}]});await page.locator('.collection-card-context-menu[role=menu]').waitFor();await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}
}
async function entries(page){return page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null');const d=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected creation'))}});try{return await new Promise((ok,bad)=>{const q=d.transaction('entries','readonly').objectStore('entries').getAll();q.onsuccess=()=>ok(q.result);q.onerror=()=>bad(q.error)})}finally{d.close()}})}
try{
 browser=await chromium.launch({headless:true})
 for(const width of [1280,390]){
  const touch=width===390,results=[];context=await browser.newContext({viewport:{width,height:touch?844:800},hasTouch:touch,isMobile:touch,acceptDownloads:true,reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(45000)
  const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))external.push(r.url())})
  await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000});await context.setOffline(true);const reload=await page.reload();assert.ok(reload?.fromServiceWorker());await page.locator('#desktop .finder-desktop').waitFor()
  const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=16;c.getContext('2d').fillRect(0,0,16,16);return c.toDataURL('image/png').split(',')[1]})
  const fixture={version:2,entries:[
   row('terms','','deck','HTML Terms'),row('term-a','terms','card','Term Alpha',{answer:'Alpha term meaning',trick:'Alpha term memory',html:'<p>Term rich தமிழ்</p>'}),row('term-b','terms','card','Term Beta',{trick:'Beta term memory'}),
   row('notes','','notes','HTML Notes'),row('note-a','notes','note','Note Alpha',{html:'<p><strong>Alpha note தமிழ்</strong></p><figure data-asset="red" data-media="image" data-caption="QA image"></figure><figure data-flowchart="flow-a"></figure>'}),row('note-b','notes','note','Note Beta',{html:'<p>Beta note secret</p>'}),
   row('concepts','','concepts','HTML Concepts'),row('concept-a','concepts','concept','Concept Alpha',{trick:'Alpha concept memory',label:'Topic',html:'<p>Concept body</p>'}),row('concept-b','concepts','concept','Concept Beta',{trick:'Beta concept memory'}),
   row('stickies','','stickies','HTML Sticky'),row('sticky-a','stickies','note','Sticky Alpha',{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>Alpha sticky body</p>'}),row('sticky-b','stickies','note','Sticky Beta',{label:'Study Desktop Sticky Note v1',color:'blue',html:'<p>Beta sticky secret</p>'}),
   row('flows','','flowcharts','HTML Flow'),row('flow-a','flows','flowchart','Flow Alpha',{answer:'flowchart LR\n A[தமிழ்] --> B[Completion]'}),row('flow-b','flows','flowchart','Flow Beta',{answer:'flowchart LR\n X[Other] --> Y[Sibling]'})],
   prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'red',name:'test.png',mime:'image/png',data:red}]}
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore');const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'html-ui-fixture.json'));await activateVerifiedFixture(page);await btn(page,cases[0].label).waitFor();const before=await entries(page)
  for(const c of cases){
   const tile=btn(page,c.label);if(touch)await tile.tap();else await tile.dblclick();const win=page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(c.id)+']');await win.waitFor()
   let event=page.waitForEvent('download');if(c.id==='notes')await chooseNotesExport(page,win,'book','html');else{await btn(win,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'html')};const full=await inspectDownload(page,await event,[c.card,c.sibling,c.content],[],width+'-'+c.id+'-collection');await win.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor()
   const card=c.locator(win);await card.waitFor();await openCardMenu(page,card,touch);const menu=page.getByRole('menu',{name:'Actions for '+c.card,exact:true});await menu.waitFor();const action=menu.getByRole('menuitem',{name:'Save as HTML',exact:true});event=page.waitForEvent('download');if(touch)await action.tap();else await action.click()
   const htmlDialog=page.getByRole('dialog',{name:'Save as HTML',exact:true});await htmlDialog.waitFor();const selected=await inspectDownload(page,await event,[c.card,c.content],[c.sibling],width+'-'+c.id+'-item');await htmlDialog.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor();await btn(htmlDialog,'Close dialog').click();await htmlDialog.waitFor({state:'detached'})
   if(c.id==='notes'){await card.click();await btn(win,'Save as HTML').waitFor();event=page.waitForEvent('download');await chooseNotesExport(page,win,'note','html');await inspectDownload(page,await event,[c.card,c.content],[c.sibling],width+'-note-reader');await win.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor()}
   if(c.id==='flows'){await btn(win,'Open Flow Alpha').click();await btn(win,'Export flowchart').waitFor();event=page.waitForEvent('download');await btn(win,'Export flowchart').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Download diagram preview'}),'html');await inspectDownload(page,await event,[c.card,c.content],[c.sibling],width+'-flow-detail');await win.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor()}
   await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'detached'});results.push({id:c.id,full,selected})
  }
  // Dedicated system tile and separate Backup & storage option both use the
  // same read-only workspace exporter; closing these never changes .dc state.
  for(const from of ['settings','backup']){
   await openDesktopActions(page);await openSettingsTile(page,from==='settings'?'Export study content':'Backup & Restore')
   if(from==='backup'){const backup=page.getByRole('dialog',{name:'Backups & storage'});await btn(backup,'Export study content').click()}
   const dialog=page.getByRole('dialog',{name:'Export study content',exact:true});await dialog.waitFor();await dialog.getByRole('combobox',{name:'Export format'}).selectOption('html');const event=page.waitForEvent('download');await btn(dialog,'Save export').click();await inspectDownload(page,await event,cases.flatMap(c=>[c.card,c.sibling,c.content]),[],width+'-workspace-'+from);await dialog.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor();await btn(dialog,'Close dialog').click();await dialog.waitFor({state:'detached'})
   const settings=page.locator('.window[data-system-window="Settings"]');if(await settings.isVisible()){await settings.locator('header button[aria-label="Close window"]:visible').click();await settings.waitFor({state:'detached'})}
  }
  assert.deepEqual(await entries(page),before,'HTML downloads must not edit or save any data');assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('HTML_UI_NATIVE '+JSON.stringify({width,offline:true,results,workspaceRoutes:2,unchanged:true}));await context.close();context=null
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

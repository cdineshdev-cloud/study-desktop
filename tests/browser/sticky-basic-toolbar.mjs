/** Native compact learning toolbar and saved rich-content integrity gate. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
try{
 browser=await chromium.launch({headless:true})
 for(const width of [1280,390,320]){
  const touch=width<600
  context=await browser.newContext({viewport:touch?{width,height:width===320?780:844}:{width,height:800},...(touch?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{}),acceptDownloads:true})
  const page=await context.newPage();page.setDefaultTimeout(30000)
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields}),stickyLabel='Study Desktop Sticky Note v1'
  const richHtml='<h2>Legacy தமிழ் <strong>rich</strong></h2><p><em>italic</em> <mark>highlight</mark></p><figure data-asset="red" data-media="image" data-caption="Red fixture"></figure>'
  const rows=[row('sticky-file','','stickies','Basic sticky'),row('legacy-child','sticky-file','note','Saved rich sticky',{label:stickyLabel,color:'yellow',html:richHtml}),row('legacy-root','','note','Desktop rich sticky',{label:stickyLabel,color:'yellow',html:richHtml}),row('notes','','notes','Basic notes'),row('note','notes','note','Saved note',{html:'<p>Existing note content</p>'}),row('terms','','deck','Compact terms'),row('concepts','','concepts','Compact concepts'),row('concept','concepts','concept','Concept fixture',{trick:'Memory',html:'<p>Concept fixture extra</p>'})]
  await page.evaluate(async entries=>{
   const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
   const c=document.createElement('canvas');c.width=c.height=32;c.getContext('2d').fillRect(0,0,32,32);const blob=await new Promise(ok=>c.toBlob(ok,'image/png'))
   try{await new Promise((resolve,reject)=>{const tx=db.transaction(['entries','assets'],'readwrite');entries.forEach(x=>tx.objectStore('entries').put(x));tx.objectStore('assets').put({id:'red',name:'fixture-red.png',blob});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error)})}finally{db.close()}
  },rows)
  await page.reload();const desktop=page.locator('#desktop');await desktop.waitFor()
  const open=async name=>{const tile=btn(desktop,name);await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()}
  const marks=['Bold','Italic','Underline','Strikethrough','Quote','Checklist','Bullets','Numbered list'],palettes=['Text color palette','Highlight color palette'],clear=['Clear text color','Clear highlight']
  const assertBasic=async(scope,name='Formatting',tables=false)=>{const bar=scope.getByRole('toolbar',{name,exact:true});await bar.waitFor();const labels=await bar.getByRole('button').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label')));assert.deepEqual(labels.filter(label=>marks.includes(label)),marks);assert.deepEqual(labels.filter(label=>palettes.includes(label)),palettes);assert.ok(labels.every(label=>[...marks,...palettes,...clear,...(tables?['Table']:[])].includes(label)),'Compact toolbar contains an unrelated button: '+JSON.stringify(labels));assert.equal(await bar.locator('select,input').count(),3);assert.equal(await btn(bar,'Table').count(),tables?1:0);assert.equal(await scope.getByRole('group',{name:'Table actions',exact:true}).count(),0);const heading=bar.getByRole('combobox',{name:'Heading'});assert.ok(await heading.isVisible());if(touch){const rect=await heading.boundingBox();assert.ok(rect.width>=43.9&&rect.height>=43.9,'mobile Heading is touch sized: '+JSON.stringify(rect))}for(const label of ['Text color','Highlight color']){const color=bar.locator('input[aria-label="'+label+'"]');assert.ok(await color.isVisible());if(touch){const rect=await color.boundingBox();assert.ok(rect.width>=43.9&&rect.height>=43.9,'mobile color target '+label+' '+JSON.stringify(rect))}}assert.equal(await bar.getByRole('button',{name:'Insert image'}).count(),0);assert.equal(await scope.locator('.extra-tools').count(),0);assert.equal(await scope.getByRole('button',{name:'More formatting',exact:true}).count(),0);for(const mark of [...marks,...palettes]){const rect=await btn(bar,mark).boundingBox();assert.ok(rect.width>=32&&rect.height>=32);if(touch)assert.ok(rect.width>=43.9&&rect.height>=43.9,'mobile mark is touch sized')}return bar}
  const read=()=>page.evaluate(async()=>{
   const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   try{const getAll=table=>new Promise((resolve,reject)=>{const r=db.transaction(table,'readonly').objectStore(table).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}),[entries,assets]=await Promise.all([getAll('entries'),getAll('assets')]);return {entries,assets:await Promise.all(assets.map(async x=>({id:x.id,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await x.blob.arrayBuffer()))).join(',')})))}}
   finally{db.close()}
  })
  const before=await read()
  await open('Basic sticky.sticky — Sticky File');const win=page.locator('.window[data-entry-id="sticky-file"]');await btn(win,'Edit sticky: Saved rich sticky').click()
  const editor=win.getByRole('textbox',{name:'Sticky text',exact:true});await editor.waitFor();await assertBasic(win)
  assert.match(await editor.innerText(),/Legacy தமிழ் rich/);await editor.locator('figure img').waitFor()
  await btn(win,'mint sticky colour').click();await btn(win,'Save sticky').click();await btn(win,'Edit sticky: Saved rich sticky').waitFor()
  let snapshot=await read();assert.equal(snapshot.entries.find(x=>x.id==='legacy-child').name,'Saved rich sticky');assert.equal(snapshot.entries.find(x=>x.id==='legacy-child').html,richHtml,'metadata-only save must not normalize original rich HTML');assert.deepEqual(snapshot.assets,before.assets,'shared original image bytes unchanged')
  await btn(win,'Add sticky').click();await editor.waitFor();const bar=await assertBasic(win)
  assert.equal(await win.getByRole('textbox',{name:'Sticky title'}).count(),0,'no separate title input')
  await editor.fill('தமிழ் simple sticky');await bar.getByRole('combobox',{name:'Heading'}).selectOption('2');await page.keyboard.press('Control+a');await btn(bar,'Bold').click();assert.match(await editor.evaluate(el=>el.innerHTML),/<strong>தமிழ் simple sticky<\/strong>/)
  await page.keyboard.press('Control+z');await page.waitForFunction(()=>!document.querySelector('.window.active .sticky-collection-editor strong'));assert.match(await editor.innerText(),/தமிழ் simple sticky/)
  await btn(win,'Save sticky').click();await btn(win,'Edit sticky: தமிழ் simple sticky').waitFor()
  snapshot=await read();assert.ok(snapshot.entries.find(x=>x.parentId==='sticky-file'&&x.name==='தமிழ் simple sticky')?.html.includes('தமிழ் simple sticky'))
  await btn(win,'Close window').click();await win.waitFor({state:'detached'})
  await open('Basic notes.notes — Notes File');const notes=page.locator('.window[data-entry-id="notes"]');await btn(notes,'Open note Saved note').click();await btn(notes,'Add sticky (linked to this note)').click()
  const dialog=page.getByRole('dialog',{name:'Add linked sticky'});await dialog.waitFor();const quick=dialog.getByRole('textbox',{name:'Sticky text'});await quick.waitFor();await assertBasic(dialog,'Sticky formatting')
  assert.equal(await dialog.getByRole('textbox',{name:'Linked sticky title'}).count(),0);await quick.fill('தமிழ் linked sticky');await dialog.getByRole('combobox',{name:'Heading'}).selectOption('2');await btn(dialog,'Save sticky').click();await dialog.waitFor({state:'hidden'})
  snapshot=await read();assert.ok(snapshot.entries.some(x=>x.trick==='study-note-link:v1:note'&&x.html.includes('தமிழ் linked sticky')))
  await btn(notes,'Edit note').click();const full=notes.getByRole('toolbar',{name:'Formatting'});await full.waitFor();assert.ok(await btn(full,'More formatting').isVisible());assert.ok(await btn(full,'Insert image').isVisible());assert.ok(await full.getByRole('combobox',{name:'Text style'}).isVisible());await btn(notes,'Cancel note editing').click()
  await btn(notes,'Close window').click();await notes.waitFor({state:'detached'})
  const exercise=async(scope,body,bar)=>{
   await body.waitFor();await body.fill('தமிழ் compact format');await body.press('Control+a');await bar.locator('input[aria-label="Text color"]').fill('#dd2233');await bar.locator('input[aria-label="Highlight color"]').fill('#ffe090');
   assert.match(await body.evaluate(el=>el.innerHTML),/color: rgb\(221, 34, 51\)/);assert.match(await body.evaluate(el=>el.innerHTML),/data-color="#ffe090"/i);
   await btn(bar,'Quote').click();assert.equal(await body.locator('blockquote').count(),1);await btn(bar,'Quote').click();
   for(const [label,selector] of [['Bullets','ul:not([data-type])'],['Numbered list','ol'],['Checklist','ul[data-type="taskList"]']]){await btn(bar,label).click();assert.equal(await body.locator(selector).count(),1,label);await btn(bar,label).click()}
   assert.equal(await btn(scope,'Insert image').count(),0,'Terms and Concepts do not expose an explicit image insertion control');
   const preTable=await read()
   await body.press('End');await body.press('Enter');await btn(bar,'Table').click()
   const table=body.locator('table');await table.waitFor();assert.equal(await table.locator('tr').count(),3);assert.equal(await table.locator('tr').first().locator('th').count(),3)
   await table.locator('th').nth(0).click();await page.keyboard.insertText('English heading')
   await table.locator('th').nth(2).click();await page.keyboard.insertText('தமிழ் தலைப்பு')
   const actions=scope.getByRole('group',{name:'Table actions',exact:true});await actions.waitFor()
   for(const label of ['Add table row','Delete table row','Add column','Delete column','Delete table']){const r=await btn(actions,label).boundingBox();assert.ok(r&&(!touch||r.width>=43.9&&r.height>=43.9),label+' touch geometry')}
   await table.locator('th').first().click();await btn(actions,'Add table row').click();assert.equal(await table.locator('tr').count(),4)
   await table.locator('tr').nth(1).locator('td,th').first().click();await btn(actions,'Delete table row').click();assert.equal(await table.locator('tr').count(),3)
   await table.locator('th').first().click();await btn(actions,'Add column').click();assert.equal(await table.locator('tr').first().locator('td,th').count(),4)
   await table.locator('tr').first().locator('td,th').nth(1).click();await btn(actions,'Delete column').click();assert.equal(await table.locator('tr').first().locator('td,th').count(),3)
   assert.equal(await table.locator('tr').first().locator('th').first().innerText(),'English heading')
   assert.equal(await table.locator('tr').first().locator('th').nth(2).innerText(),'தமிழ் தலைப்பு')
   assert.deepEqual(await read(),preTable,'table draft must stay isolated until explicit Save')
   await body.locator('p').filter({hasText:'தமிழ் compact format'}).first().click();await actions.waitFor({state:'detached'})

  }
  await open('Compact terms.terms — Terms File');const terms=page.locator('.window[data-entry-id="terms"]');await btn(terms,'Add term').click();const term=page.getByRole('dialog',{name:'Add term'});await term.getByRole('textbox',{name:'Text',exact:true}).fill('Term fixture');await term.getByRole('textbox',{name:'Memory Trick',exact:true}).fill('Memory fixture');const termsBody=term.locator('.editor.tiptap');await exercise(term,termsBody,await assertBasic(term,'Formatting',true));await btn(term,'Save').click();await term.waitFor({state:'hidden'});await btn(terms,'Edit Term fixture').click();const reopened=page.getByRole('dialog',{name:'Edit term'});await reopened.locator('table').waitFor();assert.match(await reopened.locator('table').innerText(),/English heading.*தமிழ் தலைப்பு/s);await btn(reopened,'Close term editor').click();await reopened.waitFor({state:'hidden'});await btn(terms,'Close window').click();await terms.waitFor({state:'detached'});
  await open('Compact concepts.concept — Concept File');const concepts=page.locator('.window[data-entry-id="concepts"]');await btn(concepts,'Edit Concept fixture').click();const conceptsBody=concepts.locator('.editor.tiptap');await exercise(concepts,conceptsBody,await assertBasic(concepts,'Formatting',true));await btn(concepts,'Save').click();await btn(concepts,'Edit Concept fixture').click();await concepts.locator('table').waitFor();assert.match(await concepts.locator('table').innerText(),/English heading.*தமிழ் தலைப்பு/s);await btn(concepts,'Cancel concept edit').click();await btn(concepts,'Edit Concept fixture').waitFor();await btn(concepts,'Close window').click();await concepts.waitFor({state:'detached'});
  snapshot=await read();assert.ok(snapshot.entries.some(x=>x.parentId==='terms'&&x.html.includes('தமிழ் compact format')&&x.html.includes('rgb(221, 34, 51)')));assert.ok(snapshot.entries.some(x=>x.id==='concept'&&x.html.includes('தமிழ் compact format')));
  if(!touch){await btn(desktop,'Open full sticky note').click();const legacy=page.locator('.window[data-entry-id="legacy-root"]');await legacy.waitFor();await assertBasic(legacy);assert.match(await legacy.locator('.editor.tiptap').innerText(),/Legacy தமிழ் rich/);assert.equal(await legacy.getByRole('textbox',{name:'Note title'}).count(),0)}
  assert.deepEqual(errors,[])
  console.log('STICKY_BASIC_NATIVE_VERIFIED '+JSON.stringify({touch,viewport:page.viewportSize(),marks,heading:true,noSeparateTitle:true,linked:true,standalone:true,legacyRichExact:true,assetHashExact:true,undo:true,termsAndConcepts:true,notesFullToolbarRetained:true,extraTables:true,tableDraftIsolated:true,tableSaveReopen:true}))
  await context.close();context=null
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

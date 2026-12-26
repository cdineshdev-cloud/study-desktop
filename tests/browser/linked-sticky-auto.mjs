import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Focused actual Chromium collection touch layout; synthetic local-only fixture.
 * This does not repeat the full responsive matrix, persistence or backup suite.
 * Actual main 84b01c modern collection types only; no legacy behavior changes or future queue.
 * Coarse pointer/viewport emulation is not physical-device/native certification. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
const fixture={version:2,entries:[row('notes','','notes','தமிழ் Notes'),row('note','notes','note','QA note',{html:'<p>தமிழ் original</p>'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
let browser,context,page;const errors=[]
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'allow'})
 page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message))
 await page.goto(url);await page.locator('#files').waitFor()
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
 await btn(backup,'Import Study Desktop backup').click()
 await (await chooser).setFiles(await portableFixture(fixture,'fixture.json'))
 await activateVerifiedFixture(page);
 const tile=btn(page,'தமிழ் Notes.notes — Notes File');await tile.waitFor();await tile.tap()
 const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]');await btn(win,'Open note QA note').click()
 const dlg=page.getByRole('dialog',{name:'Add linked sticky'}),open=async()=>{await btn(win,'Add sticky (linked to this note)').click();await dlg.waitFor();await dlg.getByRole('textbox',{name:'Sticky text'}).waitFor()}
 const read=()=>page.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open(JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')?.active.name||'study-desktop');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('entries','readonly'),q=tx.objectStore('entries').getAll();q.onsuccess=()=>{db.close();resolve(q.result)};q.onerror=()=>reject(q.error)}}))
 await open();assert.equal(await dlg.locator('select:not([aria-label="Heading"])').count(),0);assert.equal(await dlg.getByRole('textbox',{name:'Linked sticky title'}).count(),0);const marks=dlg.getByRole('toolbar',{name:'Sticky formatting'});assert.deepEqual(await marks.getByRole('button').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label'))),['Bold','Italic','Underline','Strikethrough','Text color palette','Highlight color palette','Quote','Checklist','Bullets','Numbered list'])
 assert.deepEqual(await marks.locator('input[type=color]').evaluateAll(inputs=>inputs.map(x=>x.getAttribute('aria-label'))),['Text color','Highlight color']);for(const palette of ['Text color palette','Highlight color palette']){const box=await btn(marks,palette).boundingBox();assert.ok(box&&box.width>=43.9&&box.height>=43.9,JSON.stringify({palette,box}))}
 const close=await btn(dlg,'Close dialog').boundingBox();assert.ok(close.width>=43.9&&close.height>=43.9,JSON.stringify(close))
 await dlg.getByRole('textbox',{name:'Sticky text'}).fill('தமிழ் Cancel draft');await btn(dlg,'Cancel').click();await dlg.waitFor({state:'hidden'});assert.deepEqual((await read()).map(x=>x.id).sort(),['note','notes'])
 await open();assert.equal(await dlg.getByRole('textbox',{name:'Linked sticky title'}).count(),0)
 await dlg.getByRole('textbox',{name:'Sticky text'}).fill('தமிழ் first sticky')
 await btn(dlg,'Save sticky').click();await dlg.waitFor({state:'hidden'})
 const rows=await read(),companion=rows.find(x=>x.type==='stickies'),child=rows.find(x=>x.trick==='study-note-link:v1:note')
 assert.equal(rows.length,4);assert.equal(companion.name,'தமிழ் Notes.sticky');assert.equal(child.parentId,companion.id);assert.match(child.html,/தமிழ் first sticky/);assert.ok(['yellow','pink','mint','blue','lavender'].includes(child.color))
 await open();await dlg.getByRole('textbox',{name:'Sticky text'}).fill('Second sticky');await btn(dlg,'Save sticky').click();await dlg.waitFor({state:'hidden'})
 const again=await read();assert.equal(again.length,5);assert.equal(again.filter(x=>x.type==='stickies').length,1);assert.equal(again.filter(x=>x.parentId===companion.id).length,2)
 assert.equal(await win.locator('.notes-linked-paper').count(),2);assert.deepEqual(errors,[])
 console.log(JSON.stringify({nativeChromium:true,viewport:'390x844 touch emulation',close,companion:companion.name,childCount:2,passed:true}))
 // Standalone Add/Edit uses real saved-note folder tree, not a slash-path select.
 await context.close()
 for(const phone of [false,true]){
  context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1280,height:800},isMobile:phone,hasTouch:phone,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'allow'})
  page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#files').waitFor()
  const seed={...fixture,entries:[row('sticky-root','','stickies','Quick'),row('subject','','folder','Subject'),row('nested','subject','folder','தமிழ்'),row('nested-notes','nested','notes','Lesson'),row('target-note','nested-notes','note','Memory',{html:'<p>தமிழ் saved note</p>'}),row('other-notes','','notes','Other'),row('other-note','other-notes','note','Memory'),row('trashed-folder','','folder','Trash branch',{trash:ts}),row('hidden-notes','trashed-folder','notes','Hidden'),row('hidden-note','hidden-notes','note','Memory')]}
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore');const backupTree=page.getByRole('dialog',{name:'Backups & storage'}),pickerFile=page.waitForEvent('filechooser');await btn(backupTree,'Import Study Desktop backup').click();await (await pickerFile).setFiles(await portableFixture(seed,'tree-fixture.json'));await activateVerifiedFixture(page)
  const stickyTile=btn(page,'Quick.sticky — Sticky File');await stickyTile.waitFor();if(phone)await stickyTile.tap();else await stickyTile.dblclick()
  const sticky=page.locator('.window.active:not([hidden])[data-entry-id="sticky-root"]');await btn(sticky,'Add sticky').click();assert.equal(await sticky.getByRole('textbox',{name:'Sticky title'}).count(),0)
  const rich=sticky.locator('.sticky-collection-editor[contenteditable=true],.sticky-collection-editor .tiptap[contenteditable=true]').first();await rich.fill('Tree linked sticky');const toolbar=sticky.getByRole('toolbar',{name:'Formatting'});assert.deepEqual(await toolbar.getByRole('button').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label'))),['Bold','Italic','Underline','Strikethrough','Text color palette','Highlight color palette','Quote','Checklist','Bullets','Numbered list']);assert.deepEqual(await toolbar.locator('input[type=color]').evaluateAll(inputs=>inputs.map(x=>x.getAttribute('aria-label'))),['Text color','Highlight color']);if(phone)for(const palette of ['Text color palette','Highlight color palette']){const box=await btn(toolbar,palette).boundingBox();assert.ok(box&&box.width>=43.9&&box.height>=43.9,JSON.stringify({palette,box}))}assert.equal(await sticky.locator('.extra-tools').count(),0);await toolbar.getByRole('combobox',{name:'Heading'}).selectOption('2');await rich.press('End');await rich.press('Enter');await page.keyboard.insertText('தமிழ் standalone rich text')
  await btn(sticky,'Choose linked note').click()
  const picker=sticky.getByRole('region',{name:'Linked note picker'}),tree=picker.getByRole('tree',{name:'Saved note tree'})
  await tree.waitFor();assert.equal(await picker.locator('select').count(),0)
  const item=name=>tree.getByRole('treeitem',{name,exact:true}),visRow=name=>item(name).locator(':scope > .saved-note-tree-row')
  for(const name of ['Subject','தமிழ்','Lesson.notes']){if(phone)await visRow(name).tap();else{await item(name).focus();await item(name).press('ArrowRight')}assert.equal(await item(name).getAttribute('aria-expanded'),'true')}
  const target=tree.locator('[data-note-id="target-note"]');await target.waitFor();assert.equal(await target.getAttribute('aria-selected'),'false')
  const hit=await target.locator(':scope > .saved-note-tree-row').boundingBox();assert.ok(hit&&hit.height>=(phone?44:32),JSON.stringify(hit));assert.equal(await picker.getByRole('button',{name:'No linked note'}).getAttribute('aria-pressed'),'true')
  await picker.getByRole('button',{name:'Open find saved notes',exact:true}).click();const input=picker.getByRole('searchbox',{name:'Find saved notes'});await input.fill('Desktop / Subject › தமிழ் / Lesson.notes / Memory');await target.waitFor();assert.equal(await tree.locator('[data-note-id]').count(),1);assert.equal(await tree.locator('[data-note-id="hidden-note"]').count(),0);assert.equal(await target.getAttribute('aria-selected'),'false')
  const names=await target.evaluate(el=>{const result=[];while(el){result.unshift(el.getAttribute('aria-label'));el=el.parentElement?.closest('[role=treeitem]')}return result});assert.deepEqual(names,['Desktop','Subject','தமிழ்','Lesson.notes','Memory'])
  assert.equal((await read()).filter(x=>x.parentId==='sticky-root').length,0,'search does not persist draft')
  if(phone)await target.locator(':scope > .saved-note-tree-row').tap();else{await target.focus();await target.press('Enter')}
  assert.equal(await target.getAttribute('aria-selected'),'true');await btn(sticky,'Save sticky').click();await btn(sticky,'Edit sticky: Tree linked sticky').waitFor()
  const record=(await read()).find(x=>x.parentId==='sticky-root');assert.equal(record.trick,'study-note-link:v1:target-note');assert.match(record.html,/தமிழ் standalone rich text/)
  await btn(sticky,'Edit sticky: Tree linked sticky').click();await btn(sticky,'Choose linked note').click();await target.waitFor();assert.equal(await target.getAttribute('aria-selected'),'true');await btn(sticky,'No linked note').click();await btn(sticky,'Save sticky').click();await btn(sticky,'Edit sticky: Tree linked sticky').waitFor()
  const detached=(await read()).find(x=>x.id===record.id);assert.equal(detached.trick,undefined);assert.equal(detached.html,record.html);assert.deepEqual(errors,[])
  console.log('SAVED_NOTE_TREE_NATIVE '+JSON.stringify({phone,viewport:page.viewportSize(),rowHeight:hit.height,exactNoteId:'target-note',searchTamil:true,detached:true}))
  await context.close();context=undefined
 }

}finally{await context?.close();await browser?.close();server.close()}

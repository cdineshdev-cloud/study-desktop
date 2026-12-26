import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import assert from 'node:assert/strict'
import {verifyPngDensity} from './png-density-proof.mjs'
import {proveSemanticCollectionPdf} from './semantic-collection-pdf-proof.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(s,name)=>s.getByRole('button',{name,exact:true})
const menu=page=>page.locator('.collection-card-context-menu[role=menu]')
const source='flowchart LR\n A[தமிழ் Alpha flow] --> B[Unique diagram]'
const stickyHtml='<p><strong>தமிழ் Alpha sticky body</strong></p><figure data-asset="red" data-media="image" data-caption="Sticky original image" data-width="45"></figure>'
let browser,context
async function tapOrClick(l,touch){if(touch)await l.tap();else await l.click()}
async function openCardMenu(page,card,touch){
 await card.scrollIntoViewIfNeeded()
 // Flow headings/source are now genuine selectable reading text. Find a
 // visible card padding hit, not a text or preview/control hit, for its
 // distinct saved-card actions; Sticky's edit button stays unchanged.
 const padding=await card.evaluate(el=>{if(!el.classList.contains('collection-flow-card'))return null;const r=el.getBoundingClientRect();for(const y of [.5,.25,.75,.12,.88])for(const dx of [2,4,6,8])for(const x of [r.left+dx,r.right-dx]){const point={x,y:r.top+r.height*y};if(point.x>=0&&point.x<innerWidth&&point.y>=0&&point.y<innerHeight&&document.elementFromPoint(point.x,point.y)===el)return point}throw Error('No visible non-text Flow card padding for actual actions')})
 if(!padding){const handle=card.locator('button[aria-label^="Edit "],button[aria-label^="Open "]').first();if(await handle.count())card=handle}
 await card.scrollIntoViewIfNeeded();const box=await card.boundingBox();assert.ok(box)
 if(touch){
  const cdp=await page.context().newCDPSession(page)
  try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[padding??{x:box.x+box.width/2,y:box.y+Math.min(box.height/2,16)}]});await menu(page).waitFor({state:'visible'});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}
  await page.waitForTimeout(150);assert.ok(await menu(page).isVisible(),'Long press activated or dismissed item on release')
 }else{const before=await page.evaluate(()=>window.__cardContextEvents.length);if(padding)await page.mouse.click(padding.x,padding.y,{button:'right'});else await card.click({button:'right',position:{x:15,y:15}});await menu(page).waitFor({state:'visible'});await page.waitForFunction(before=>window.__cardContextEvents.slice(before).some(x=>x.trusted&&x.prevented),before)}
 return menu(page)
}
async function choose(page,name,touch){await tapOrClick(menu(page).getByRole('menuitem',{name,exact:true}),touch);await menu(page).waitFor({state:'detached'})}
async function database(page){
 return page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null');const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected database creation'))}})
 try{const results=await Promise.all(['entries','assets'].map(n=>new Promise((resolve,reject)=>{const req=db.transaction(n,'readonly').objectStore(n).getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})))
 return {entries:results[0],assets:results[1].map(a=>({id:a.id,bytes:a.blob.size}))}}finally{db.close()}})
}
async function waitForDatabase(page,fn){for(let n=0;n<120;n++){const data=await database(page);if(fn(data))return data;await page.waitForTimeout(100)}throw Error('Expected committed rows were not found')}
async function exportOne(page,touch,card,name,other){
 await openCardMenu(page,card,touch);await page.evaluate(()=>window.__cardPrint=null)
 const sticky=name.includes('sticky')
 const pdfEvent=page.waitForEvent('download');await choose(page,'Save PDF',touch)
 const pdfDownload=await pdfEvent;assert.ok(pdfDownload.suggestedFilename().endsWith('.pdf'))
 const proof=await proveSemanticCollectionPdf(await pdfDownload.path(),sticky?{
  required:['தமிழ் Alpha sticky body','Sticky original image'],forbidden:[other,'Other sticky secret','Linked note:','Updated:','saved entries'],image:true,paper:'rgb(255,214,229)',imageWidthRatio:[.36,.45]
 }:{
  required:['Alpha flow','தமிழ் Alpha flow','Unique diagram','Mermaid source',source],forbidden:[other,'Other Flow','Sibling','saved entries'],image:false,ink:'rgb(29,35,47)'
 })
 assert.equal(proof.pages,1);assert.equal(await page.evaluate(()=>window.__cardPrint),null)

 await openCardMenu(page,card,touch);const dl=page.waitForEvent('download');await choose(page,'Save PNG',touch)
 const download=await dl,png=await readFile(await download.path());assert.ok(download.suggestedFilename().endsWith('.png'));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(png)
 const ink=await page.evaluate(async(base64)=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'}));const canvas=new OffscreenCanvas(img.width,img.height),ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);const b=ctx.getImageData(0,0,img.width,img.height).data;let dark=0,red=0,pink=0;for(let i=0;i<b.length;i+=4){if(b[i]<80&&b[i+1]<80&&b[i+2]<80)dark++;if(b[i]>200&&b[i+1]<80&&b[i+2]<110)red++;if(b[i]===255&&b[i+1]===214&&b[i+2]===229)pink++}img.close();return {dark,red,pink}},png.toString('base64'))
 assert.ok(ink.dark>100);if(name.includes('sticky'))assert.ok(ink.red>1000&&ink.pink>1000,'Selected Sticky image and saved pastel paper must render')
 console.log('INDIVIDUAL_CARD_EXPORT '+JSON.stringify({name,bytes:png.length,proof,ink,touch}))
}
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 for(const width of [1280,390]){
  const touch=width<650
  context=await browser.newContext({viewport:{width,height:touch?844:800},hasTouch:touch,isMobile:touch,acceptDownloads:true,reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(60000)
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor()
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  await context.setOffline(true)
  const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
  const stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
  const fixture={version:2,entries:[row('notes','','notes','Notes target'),row('note','notes','note','Note target',{html:'<p>Target note</p>'}),row('stickies','','stickies','Sticky QA'),row('sticky-a','stickies','note','Alpha sticky',{label:'Study Desktop Sticky Note v1',trick:'study-note-link:v1:note',color:'pink',html:stickyHtml}),row('sticky-b','stickies','note','Beta sibling sticky',{label:'Study Desktop Sticky Note v1',color:'blue',html:'<p>Other sticky secret</p>'}),row('flows','','flowcharts','Flow QA'),row('flow-a','flows','flowchart','Alpha flow',{answer:source}),row('flow-b','flows','flowchart','Beta sibling flow',{answer:'flowchart LR\n A[Other Flow] --> B[Sibling]'} )],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'red',name:'legacy-red.png',mime:'image/png',data:red}]}
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'synthetic-cards.json'))
  await activateVerifiedFixture(page);await btn(page,'Sticky QA.sticky — Sticky File').waitFor()
  await page.evaluate(()=>{window.__cardContextEvents=[];document.addEventListener('contextmenu',event=>setTimeout(()=>window.__cardContextEvents.push({trusted:event.isTrusted,prevented:event.defaultPrevented,target:event.target.tagName}),0),true);new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('load',()=>{node.contentWindow.print=()=>{const d=node.contentDocument;window.__cardPrint={text:d.body.textContent,images:d.images.length,cards:[...d.querySelectorAll('.sticky-export-card')].map(c=>c.ownerDocument.defaultView.getComputedStyle(c).backgroundColor),headers:d.querySelectorAll('article>header,article>h1,article>.meta').length};node.contentWindow.dispatchEvent(new Event('afterprint'))}},true)}).observe(document.body,{childList:true})})
  const original=await database(page),sticky=original.entries.find(r=>r.id==='sticky-a'),flow=original.entries.find(r=>r.id==='flow-a')
  const open=async(label,id)=>{const tile=btn(page,label);if(touch)await tile.tap();else await tile.dblclick();const win=page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']');await win.waitFor();return win}
  const close=async(win)=>{await tapOrClick(win.locator('header button[aria-label="Close window"]:visible'),touch);await win.waitFor({state:'detached'})}
  // Sticky: long press/right-click must not enter editor; menu Edit is explicit.
  let win=await open('Sticky QA.sticky — Sticky File','stickies'),card=btn(win,'Edit sticky: Alpha sticky')
  await openCardMenu(page,card,touch);assert.equal(await win.getByRole('textbox',{name:'Sticky text'}).count(),0)
  assert.deepEqual(await menu(page).getByRole('menuitem').allTextContents(),['Edit','Duplicate','Save PDF','Save PNG','Save as HTML','Delete'])
  // The outside shield must swallow a tap on the underlying second card.
  const sibling=btn(win,'Edit sticky: Beta sibling sticky'),rect=await sibling.boundingBox(),menuRect=await menu(page).boundingBox();assert.ok(rect&&menuRect)
  const corners=[{x:rect.x+4,y:rect.y+4},{x:rect.x+rect.width-4,y:rect.y+4},{x:rect.x+4,y:rect.y+rect.height-4},{x:rect.x+rect.width-4,y:rect.y+rect.height-4}]
  const point=corners.find(p=>p.x<menuRect.x||p.x>menuRect.x+menuRect.width||p.y<menuRect.y||p.y>menuRect.y+menuRect.height)??{x:4,y:4}
  if(touch)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y)
  await menu(page).waitFor({state:'detached'});assert.equal(await win.getByRole('textbox',{name:'Sticky text'}).count(),0)
  if(!touch){
   // Simulate a delayed rendering frame between two real Escape/menu interactions.
   // The previous card must not steal keyboard focus from the newly opened menu.
   await btn(win,'Duplicate Alpha sticky').click({button:'right'});await menu(page).waitFor();
   await page.evaluate(()=>{const raf=window.requestAnimationFrame;const list=[];window.requestAnimationFrame=(fn)=>{list.push(fn);return -list.length};window.__releaseOldMenuFrame=()=>{window.requestAnimationFrame=raf;const n=list.length;return new Promise(resolve=>raf(t=>{list.forEach(fn=>fn(t));resolve(n)}))}})
   await menu(page).getByRole('menuitem',{name:'Edit',exact:true}).press('Escape');await menu(page).waitFor({state:'detached'});
   await card.focus();await card.press('Shift+F10');await menu(page).waitFor();
   const before=await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,180));
   const frames=await page.evaluate(()=>window.__releaseOldMenuFrame());
   const after=await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,180));
   console.log('FOCUS_DELAY_PROBE '+JSON.stringify({frames,before,after}));
   assert.ok(await page.evaluate(()=>!!document.activeElement?.closest('.collection-card-context-menu')),'Old deferred Escape steals the newly opened card menu keyboard focus');
   await page.keyboard.press('Escape');await menu(page).waitFor({state:'detached'});await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Edit sticky: Alpha sticky');
  }
  if(!touch){await btn(win,'Duplicate Alpha sticky').click({button:'right'});await menu(page).waitFor();assert.equal(await page.getByRole('dialog',{name:'Duplicate sticky',exact:true}).count(),0);await menu(page).getByRole('menuitem',{name:'Edit',exact:true}).press('Escape');await menu(page).waitFor({state:'detached'});await card.focus();await card.press('Shift+F10');await menu(page).waitFor();await menu(page).getByRole('menuitem',{name:'Edit',exact:true}).press('Escape');await menu(page).waitFor({state:'detached'});await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Edit sticky: Alpha sticky')}
  if(!touch){
   // A different Notes draft must remain uncommitted. Review/edit navigation
   // on this saved Sticky still works; operations needing the storage/export
   // adapter's global clean guard fail closed rather than auto-saving it.
   await btn(win,'Open linked note Note target').click()
   const noteWin=page.locator('.window.active:not([hidden])[data-entry-id="notes"]');await noteWin.waitFor()
   await btn(noteWin,'Edit note').click();const draftEditor=noteWin.locator('.editor.tiptap');await draftEditor.waitFor();await draftEditor.fill('Uncommitted unrelated தமிழ்')
   await btn(page.locator('#dock'),'Show Sticky QA.sticky').click();await win.waitFor()
   await openCardMenu(page,card,false);await choose(page,'Duplicate',false)
   await page.getByText('Save or cancel open work before changing or exporting a sticky.',{exact:true}).waitFor()
   assert.equal(await page.getByRole('dialog',{name:'Duplicate sticky',exact:true}).count(),0)
   assert.deepEqual((await database(page)).entries.find(r=>r.id==='note'),original.entries.find(r=>r.id==='note'))
   await openCardMenu(page,card,false);await choose(page,'Edit',false);await win.getByRole('textbox',{name:'Sticky text'}).waitFor()
   await btn(win,'Cancel sticky').click();await card.waitFor()
   await btn(page.locator('#dock'),'Show Notes target.notes').click();await draftEditor.waitFor();assert.equal((await draftEditor.innerText()).trim(),'Uncommitted unrelated தமிழ்')
   const confirm=page.waitForEvent('dialog'),cancel=btn(noteWin,'Cancel note editing').click();await (await confirm).accept();await cancel;await btn(noteWin,'Edit note').waitFor();await close(noteWin)
   await win.waitFor();assert.deepEqual((await database(page)).entries.find(r=>r.id==='note'),original.entries.find(r=>r.id==='note'))
   console.log('UNRELATED_DRAFT_GUARD_PASS')
  }
  await exportOne(page,touch,card,'Alpha sticky','Beta sibling sticky')
  await openCardMenu(page,card,touch);await choose(page,'Duplicate',touch);const dup=page.getByRole('dialog',{name:'Duplicate sticky',exact:true});await tapOrClick(btn(dup,'Duplicate'),touch);await dup.waitFor({state:'hidden'})
  let data=await waitForDatabase(page,d=>d.entries.some(r=>r.parentId==='stickies'&&r.id!==sticky.id&&r.name==='Alpha sticky copy'))
  const copy=data.entries.find(r=>r.name==='Alpha sticky copy');assert.equal(copy.html,sticky.html);assert.equal(copy.trick,sticky.trick);assert.equal(copy.color,sticky.color);assert.deepEqual(data.assets,original.assets);assert.deepEqual(data.entries.find(r=>r.id===sticky.id),sticky)
  let copyCard=btn(win,'Edit sticky: Alpha sticky copy');await openCardMenu(page,copyCard,touch);await choose(page,'Delete',touch);let remove=page.getByRole('dialog',{name:'Move sticky to Trash?',exact:true});await tapOrClick(btn(remove,'Cancel'),touch);await remove.waitFor({state:'hidden'});assert.ok(!(await database(page)).entries.find(r=>r.id===copy.id).trash)
  await openCardMenu(page,copyCard,touch);await choose(page,'Delete',touch);remove=page.getByRole('dialog',{name:'Move sticky to Trash?',exact:true});await tapOrClick(btn(remove,'Move to Trash'),touch);await remove.waitFor({state:'hidden'});data=await waitForDatabase(page,d=>d.entries.find(r=>r.id===copy.id)?.trash);assert.deepEqual(data.entries.find(r=>r.id===sticky.id),sticky)
  await openCardMenu(page,card,touch);await choose(page,'Edit',touch);await win.getByRole('textbox',{name:'Sticky text'}).waitFor();await tapOrClick(btn(win,'Cancel sticky'),touch);await card.waitFor();await close(win)
  // Flowchart: whole saved card menu with separate preview toggle, source,
  // visual export, exact copy and reversible Trash.
  win=await open('Flow QA.flowchart — Flowchart File','flows');card=win.locator('.collection-flow-card').filter({has:page.getByRole('heading',{name:'Alpha flow',exact:true})})
  if(!touch){const heading=card.getByRole('heading',{name:'Alpha flow',exact:true}),before=await page.evaluate(()=>window.__cardContextEvents.length);const oldHandle=card.locator('button[aria-label^="Edit "],button[aria-label^="Open "]').first(),oldTarget=await oldHandle.count()?oldHandle:card;console.log('OLD_FLOW_CONTEXT_HIT '+JSON.stringify(await oldTarget.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.left+15,r.top+15);return{label:el.getAttribute('aria-label'),hit:hit?.outerHTML.slice(0,180),userSelect:hit&&getComputedStyle(hit).userSelect}})));assert.equal(await heading.evaluate(el=>getComputedStyle(el).userSelect),'text');await heading.click({button:'right'});await page.waitForFunction(n=>window.__cardContextEvents.length>n,before);const native=await page.evaluate(()=>window.__cardContextEvents.at(-1));assert.ok(native.trusted&&native.prevented,'Unselected heading must suppress browser default options without opening a card/text menu');assert.equal(await menu(page).count(),0);assert.equal(await page.locator('.app-context-menu[role=menu]').count(),0);const wordPoint=await heading.evaluate(el=>{const node=el.firstChild,range=document.createRange();range.setStart(node,0);range.setEnd(node,5);const r=range.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}});await page.mouse.dblclick(wordPoint.x,wordPoint.y);assert.equal(await page.evaluate(()=>window.getSelection()?.toString()),'Alpha');const selectedBefore=await page.evaluate(()=>window.__cardContextEvents.length);await page.mouse.click(wordPoint.x,wordPoint.y,{button:'right'});const selectedMenu=page.locator('.app-context-menu[role=menu]');await selectedMenu.waitFor({state:'visible'});assert.deepEqual(await selectedMenu.getByRole('menuitem').allTextContents(),['Copy','Meaning / Dictionary']);assert.equal(await menu(page).count(),0);await page.waitForFunction(n=>window.__cardContextEvents.slice(n).some(e=>e.trusted&&e.prevented),selectedBefore);await page.keyboard.press('Escape');await selectedMenu.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.getSelection()?.toString()),'Alpha');console.log('FLOW_READ_TEXT_CONTEXT_PASS')}
  await openCardMenu(page,card,touch);assert.ok(await menu(page).getByRole('menuitem',{name:'Open details',exact:true}).isVisible())
  assert.ok(await menu(page).getByRole('menuitem',{name:'Copy Mermaid code',exact:true}).isVisible());assert.ok(await menu(page).getByRole('menuitem',{name:/^(Hide preview|Preview)$/}).isVisible())
  const preview=menu(page).getByRole('menuitem',{name:/^(Hide preview|Preview)$/}),previewName=await preview.innerText();await choose(page,previewName,touch)
  assert.equal(await card.locator('.collection-flow-preview').count(),previewName==='Hide preview'?0:1)
  await exportOne(page,touch,card,'Alpha flow','Beta sibling flow')
  await openCardMenu(page,card,touch);await choose(page,'Duplicate',touch);const dupFlow=page.getByRole('dialog',{name:'Duplicate flowchart',exact:true});await tapOrClick(btn(dupFlow,'Duplicate'),touch);await dupFlow.waitFor({state:'hidden'})
  data=await waitForDatabase(page,d=>d.entries.some(r=>r.name==='Alpha flow copy'));const flowCopy=data.entries.find(r=>r.name==='Alpha flow copy');assert.equal(flowCopy.answer,source);assert.equal(flowCopy.parentId,'flows');assert.deepEqual(data.entries.find(r=>r.id===flow.id),flow)
  copyCard=win.locator('.collection-flow-card').filter({has:page.getByRole('heading',{name:'Alpha flow copy',exact:true})});await openCardMenu(page,copyCard,touch);await choose(page,'Delete',touch);remove=page.getByRole('dialog',{name:'Move flowchart to Trash?',exact:true});await tapOrClick(btn(remove,'Move to Trash'),touch);await remove.waitFor({state:'hidden'});data=await waitForDatabase(page,d=>d.entries.find(r=>r.id===flowCopy.id)?.trash)
  assert.deepEqual(data.entries.find(r=>r.id===flow.id),flow)
  await openCardMenu(page,card,touch);await choose(page,'Open details',touch);await btn(win,'Edit flowchart').waitFor();await tapOrClick(btn(win,'Edit flowchart'),touch);const editor=win.getByRole('textbox',{name:'Flowchart code'});await editor.waitFor();await editor.fill(source);await editor.click({button:'right'});assert.equal(await menu(page).count(),0,'Editor normal context must not become card actions');const textMenu=page.locator('.app-context-menu[role=menu]');await textMenu.waitFor({state:'visible'});assert.equal(await textMenu.getByRole('menuitem',{name:'Select All',exact:false}).count(),1,'Editor must have its own text actions');await page.waitForFunction(()=>window.__cardContextEvents.some(x=>x.target==='TEXTAREA'&&x.trusted&&x.prevented));await page.keyboard.press('Escape');await textMenu.waitFor({state:'hidden'})
  await tapOrClick(btn(win,'Cancel flowchart edit'),touch);await btn(win,'All flowcharts').waitFor();await close(win)
  assert.deepEqual(errors,[]);console.log('STICKY_FLOW_CARD_MENU_PASS '+JSON.stringify({width,touch,selectedOnlyPdfPng:true,exactCopyAssetsLinks:true,cancelAndConfirmedTrash:true,existingEditorContext:true}))
  await context.close();context=null
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

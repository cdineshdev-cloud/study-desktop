/** Native Notes card action and separate saved-reader gate on synthetic data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {PDFDocument,PDFName,PDFRawStream} from 'pdf-lib'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
try{
 browser=await chromium.launch({headless:true})
 for(const touch of [false,true]){
  context=await browser.newContext({viewport:touch?{width:390,height:844}:{width:1366,height:900},...(touch?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{}),acceptDownloads:true})
  const page=await context.newPage();page.setDefaultTimeout(45000)
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
  const html='<h2>தமிழ் Alpha</h2><p><strong>Exact saved content</strong></p><figure data-asset="red" data-media="image" data-caption="Red fixture"></figure><figure data-flowchart="flow-one"></figure>'
  const rows=[row('notes','','notes','Context notes'),row('alpha','notes','note','Alpha',{html,label:'Topic'}),row('beta','notes','note','Beta',{html:'<p>Other note not exported</p>'}),row('flow-file','','flowcharts','Diagrams'),row('flow-one','flow-file','flowchart','Linked diagram',{answer:'flowchart LR\n A[Alpha] --> B[Beta]'}),row('sticky-file','','stickies','Sticky fixture'),row('sticky-one','sticky-file','note','Linked reminder',{label:'Study Desktop Sticky Note v1',trick:'study-note-link:v1:alpha',html:'<p>Sticky reminder</p>'})]
  await page.evaluate(async entries=>{
   const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
   const c=document.createElement('canvas');c.width=c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);const blob=await new Promise(ok=>c.toBlob(ok,'image/png'))
   try{await new Promise((resolve,reject)=>{const tx=db.transaction(['entries','assets'],'readwrite');entries.forEach(x=>tx.objectStore('entries').put(x));tx.objectStore('assets').put({id:'red',name:'fixture-red.png',blob});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error)})}finally{db.close()}
  },rows)
  await page.reload();const desktop=page.locator('#desktop');await desktop.waitFor()
  const tile=btn(desktop,'Context notes.notes — Notes File');if(touch)await tile.tap();else await tile.dblclick()
  const owner=page.locator('.window[data-entry-id="notes"]'),reader=page.locator('.window[data-entry-id="alpha"][data-standalone-note="true"]')
  const card=name=>btn(owner,'Open note '+name),menu=page.getByRole('menu',{name:'Actions for Alpha',exact:true})
  const actions=['Open in New Window','Duplicate','Save as PDF','Save as PNG','Save as HTML','Edit','Delete']
  await card('Alpha').waitFor()
  const openMenu=async(loc)=>{if(!touch){await loc.click({button:'right'});return}const b=await loc.boundingBox(),cdp=await context.newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y:b.y+Math.min(40,b.height/2)}]});await page.waitForTimeout(600);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach()}
  async function activate(name){const action=page.getByRole('menuitem',{name,exact:true});if(touch)await action.tap();else await action.click()}
  const showOwner=async()=>{const dock=page.locator('#dock');if(!await dock.isVisible())await btn(page.locator('#dock-shell'),'Show open windows').click();await btn(dock,'Show Context notes.notes').click();await owner.waitFor()}
  await openMenu(card('Alpha'));await menu.waitFor();assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),actions);assert.equal(await reader.count(),0);assert.ok(await card('Beta').isVisible(),'right-click/hold must not open a card')
  if(!touch){await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Open note Alpha');await card('Alpha').press('Shift+F10');await menu.waitFor();assert.equal(await menu.getByRole('menuitem').first().evaluate(el=>el===document.activeElement),true)}
  await activate('Open in New Window');await reader.waitFor();assert.equal(await owner.count(),1);assert.ok(await reader.evaluate(el=>document.activeElement===el.querySelector(':scope > header')),'reader focus commits with new window');await reader.evaluate(el=>el.querySelector(':scope > header '+(matchMedia('(max-width:650px)').matches?'button.phone[aria-label="Close window"]':'div.lights button[aria-label="Close window"]')).focus());await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Close window','no delayed header focus steals user focus');await reader.getByRole('heading',{name:'Alpha',exact:true}).waitFor();await reader.getByText('Sticky reminder',{exact:true}).waitFor();await reader.locator('.notes-reader-body .linked-flowchart').scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelectorAll('.window[data-standalone-note="true"] .notes-reader-body img').length===2);console.log('reader media ready',touch)
  await showOwner();await openMenu(card('Alpha'));await menu.waitFor();await activate('Open in New Window');await reader.waitFor();assert.equal(await reader.count(),1,'same saved note reader is deduplicated')
  await showOwner()
  if(touch){
   await openMenu(card('Alpha'));await menu.waitFor();const point=await page.evaluate(()=>{const card=document.querySelector('[aria-label="Open note Beta"]'),r=card?.getBoundingClientRect();if(r)for(let y=r.top+4;y<r.bottom-4;y+=8)for(let x=r.left+4;x<r.right-4;x+=8)if(document.elementFromPoint(x,y)?.classList.contains('collection-card-dismiss-shield'))return {x,y};for(let y=30;y<innerHeight;y+=40)for(let x=10;x<innerWidth;x+=40)if(document.elementFromPoint(x,y)?.classList.contains('collection-card-dismiss-shield'))return {x,y};return null});assert.ok(point);await page.touchscreen.tap(point.x,point.y);await menu.waitFor({state:'hidden'});assert.ok(await card('Beta').isVisible(),'outside touch dismiss must not activate second card')
   await openMenu(card('Alpha'));await menu.waitFor();await activate('Duplicate');await card('Alpha copy').waitFor()
  }else{
   await openMenu(card('Alpha'));await menu.waitFor();await activate('Duplicate');await card('Alpha copy').waitFor()
   // Actual card export must export Alpha only, with local image, linked
   // flowchart preview and linked sticky, not Beta/whole collection.
   await page.evaluate(()=>{window.__capture=[];new MutationObserver(records=>{for(const record of records)for(const n of record.addedNodes)if(n instanceof HTMLIFrameElement&&n.title==='Local note export')n.addEventListener('load',()=>{window.__capture.push({text:n.contentDocument.body.textContent,images:n.contentDocument.images.length})},true)}).observe(document.body,{childList:true})})
   await openMenu(card('Alpha'));const pdfEvent=page.waitForEvent('download');await activate('Save as PDF');const pdfDownload=await pdfEvent,pdfBytes=await readFile(await pdfDownload.path());assert.equal(pdfBytes.subarray(0,5).toString(),'%PDF-');const pdfDoc=await PDFDocument.load(pdfBytes),pageCount=pdfDoc.getPageCount();assert.ok(pageCount>=1);await page.waitForFunction(n=>window.__capture.length>=n,pageCount);const rendered=await page.evaluate(n=>window.__capture.slice(-n),pageCount),pdf={text:rendered.map(p=>p.text).join('\n'),images:rendered.reduce((sum,p)=>sum+p.images,0)};assert.match(rendered[0].text,/Exact saved content/);assert.match(pdf.text,/Exact saved content/);assert.match(pdf.text,/Sticky reminder/);if(pageCount>1)assert.ok(rendered.slice(1).some(p=>/Sticky reminder/.test(p.text)),'Linked sticky must appear on a subsequent rendered page');assert.doesNotMatch(pdf.text,/Other note not exported/);assert.equal(pdf.images,2);assert.ok(pdfDoc.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image').length>=pageCount,'Every actual PDF page must contain rendered visual output')
   await openMenu(card('Alpha'));const downloadEvent=page.waitForEvent('download');await activate('Save as PNG');const download=await downloadEvent,bytes=await readFile(await download.path());assert.match(download.suggestedFilename(),/^Alpha.png$/);assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
   const red=await page.evaluate(async base64=>{const im=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'})),c=new OffscreenCanvas(im.width,im.height),g=c.getContext('2d');g.drawImage(im,0,0);const a=g.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<a.length;i+=4)if(a[i]>200&&a[i+1]<80&&a[i+2]<110)n++;return n},bytes.toString('base64'));assert.ok(red>1000)
   // Context Edit targets exact saved note. A dirty different-note editor
   // must survive an unsuccessful standalone reader Edit route request.
   await openMenu(card('Beta'));await page.getByRole('menuitem',{name:'Edit',exact:true}).click();const titleInput=owner.getByRole('textbox',{name:'Note title',exact:true});await titleInput.waitFor();assert.equal(await titleInput.inputValue(),'Beta');await titleInput.fill('Unsaved Beta')
   const dock=page.locator('#dock');await btn(dock,'Show Alpha').click();await reader.waitFor();page.once('dialog',d=>d.dismiss());await btn(reader,'Edit note in Notes file').click();await owner.waitFor();assert.equal(await titleInput.inputValue(),'Unsaved Beta','standalone Edit must not overwrite other draft')
   page.once('dialog',d=>d.accept());await btn(owner,'Cancel note editing').click();await card('Beta').waitFor()
   await openMenu(card('Beta'));page.once('dialog',d=>d.dismiss());await page.getByRole('menuitem',{name:'Delete',exact:true}).click();await card('Beta').waitFor()
   await openMenu(card('Beta'));page.once('dialog',d=>d.accept());await page.getByRole('menuitem',{name:'Delete',exact:true}).click();await card('Beta').waitFor({state:'detached'})
  }
  const snapshot=await page.evaluate(async()=>{
   const p=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((resolve,reject)=>{const r=indexedDB.open(p?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   try{return await Promise.all(['entries','assets'].map(table=>new Promise((resolve,reject)=>{const r=db.transaction(table,'readonly').objectStore(table).getAll();r.onsuccess=()=>resolve(r.result.map(x=>table==='assets'?x.id:x));r.onerror=()=>reject(r.error)})))}finally{db.close()}
  })
  const clone=snapshot[0].find(x=>x.name==='Alpha copy');assert.ok(clone&&clone.id!=='alpha');assert.equal(clone.html,html);assert.deepEqual(snapshot[1],['red']);assert.equal(snapshot[0].filter(x=>x.label==='Study Desktop Sticky Note v1').length,1);assert.equal(snapshot[0].find(x=>x.id==='sticky-one').trick,'study-note-link:v1:alpha');assert.equal(!!snapshot[0].find(x=>x.id==='beta').trash,!touch)
  assert.deepEqual(errors,[]);console.log('NOTES_CARD_CONTEXT_NATIVE_VERIFIED '+JSON.stringify({touch,viewport:page.viewportSize(),openSeparate:true,deduplicated:true,duplicateExactHtml:true,sharedAssets:true,stickyOriginal:true,menu:actions,desktopExportsAndEdit:!touch}))
  await context.close();context=null
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

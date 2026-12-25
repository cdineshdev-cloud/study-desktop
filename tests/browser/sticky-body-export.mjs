import {chooseVisualFormat} from './visual-export-sheet-helper.mjs'
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import assert from 'node:assert/strict'
import {verifyPngDensity} from './png-density-proof.mjs'
import {proveSemanticCollectionPdf} from './semantic-collection-pdf-proof.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises'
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
 if(touch){
  await card.scrollIntoViewIfNeeded();const box=await card.boundingBox();assert.ok(box)
  const cdp=await page.context().newCDPSession(page)
  try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+Math.min(box.height/2,16)}]});await menu(page).waitFor({state:'visible'});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}
  await page.waitForTimeout(150);assert.ok(await menu(page).isVisible(),'Long press activated or dismissed item on release')
 }else{await card.click({button:'right',position:{x:15,y:15}});await menu(page).waitFor({state:'visible'});await page.waitForFunction(()=>window.__cardContextEvents.some(x=>x.trusted&&x.prevented))}
 return menu(page)
}
async function choose(page,name,touch){await tapOrClick(menu(page).getByRole('menuitem',{name,exact:true}),touch);await menu(page).waitFor({state:'detached'})}
async function database(page){
 return page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null');const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected database creation'))}})
 try{const results=await Promise.all(['entries','assets'].map(n=>new Promise((resolve,reject)=>{const req=db.transaction(n,'readonly').objectStore(n).getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})))
 return {entries:results[0],assets:results[1].map(a=>({id:a.id,bytes:a.blob.size}))}}finally{db.close()}})
}
async function waitForDatabase(page,fn){for(let n=0;n<120;n++){const data=await database(page);if(fn(data))return data;await page.waitForTimeout(100)}throw Error('Expected committed rows were not found')}
// Inspect actual decoded RGB pixels, not just export markup or file names.
function pixelProof(data,w,h,channels,full){
 assert.equal(w,800);assert.equal(data.length,w*h*channels)
 let dark=0,red=0,pink=0,blue=0,white=0
 for(let i=0;i<data.length;i+=channels){const [r,g,b]=[data[i],data[i+1],data[i+2]];if(r<80&&g<80&&b<80)dark++;if(r>200&&g<80&&b<110)red++;if(r===255&&g===214&&b===229)pink++;if(r===213&&g===233&&b===255)blue++;if(r===255&&g===255&&b===255)white++}
 assert.ok(dark>100&&red>1000&&white>1000&&pink>1000);assert.equal(blue>1000,full)
 const at=(x,y)=>Array.from(data.slice((y*w+x)*channels,(y*w+x)*channels+3))
 // Outside margin and rounded corner remain paper white; inside top edge
 // is the saved colour, independently of author's text or image.
 assert.deepEqual(at(4,4),[255,255,255])
 assert.deepEqual(at(12,12),[255,255,255])
 assert.deepEqual(at(100,15),[255,214,229])
 return {width:w,height:h,dark,red,pink,blue,white,roundedCorner:true}
}
async function proofDownload(page,download,format,full){
 const bytes=await readFile(await download.path())
 assert.ok(download.suggestedFilename().endsWith('.'+format))
 if(format==='pdf'){
  assert.equal(bytes.subarray(0,5).toString(),'%PDF-')
  const proof=await proveSemanticCollectionPdf(await download.path(),{required:['Own authored heading','தமிழ் Alpha sticky body','Sticky original image',...(full?['Second authored card body']:[])],forbidden:['NOT_FOR_EXPORT','Standalone','Linked note:','Colour:','Updated:','saved entries',...(!full?['Second authored card body']:[])],image:true,ink:'rgb(48,46,32)',paper:'rgb(255,214,229)',imageWidthRatio:[.36,.45],...(full?{hook:'rgb(213,233,255)'}:{})})
  assert.equal(proof.pages,1)

  if(process.env.STUDY_STICKY_EXPORT_SHOTS){await mkdir(process.env.STUDY_STICKY_EXPORT_SHOTS,{recursive:true});await writeFile(join(process.env.STUDY_STICKY_EXPORT_SHOTS,'sticky-'+page.viewportSize().width+'-'+(full?'full':'individual')+'.pdf'),bytes)}
  return proof
 }
 assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(bytes)
 if(process.env.STUDY_STICKY_EXPORT_SHOTS){await mkdir(process.env.STUDY_STICKY_EXPORT_SHOTS,{recursive:true});await writeFile(join(process.env.STUDY_STICKY_EXPORT_SHOTS,'sticky-'+page.viewportSize().width+'-'+(full?'full':'individual')+'.png'),bytes)}
 const pixels=await page.evaluate(async base64=>{const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(800,bitmap.height/(bitmap.width/800)),ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0,c.width,c.height);const data=ctx.getImageData(0,0,c.width,c.height).data;bitmap.close();return {width:c.width,height:c.height,data:Array.from(data)}},bytes.toString('base64'))
 return {bytes:bytes.length,...pixelProof(pixels.data,pixels.width,pixels.height,4,full)}
}
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 for(const width of [1280,390]){
  const theme=process.env.STUDY_STICKY_THEME||(width<650?'Dark':'Light')
  const touch=width<650;context=await browser.newContext({viewport:{width,height:touch?844:800},hasTouch:touch,isMobile:touch,acceptDownloads:true,reducedMotion:'reduce'})
  const page=await context.newPage();page.setDefaultTimeout(60000)
  await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor()
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  await context.setOffline(true)
  const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
  const stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
  const fixture={version:2,entries:[row('notes','','notes','Linked note file'),row('note','notes','note','NOT_FOR_EXPORT_LINK',{html:'<p>Target note</p>'}),row('stickies','','stickies','NOT_FOR_EXPORT_FILE'),row('sticky-a','stickies','note','NOT_FOR_EXPORT_TITLE_A',{label:'Study Desktop Sticky Note v1',trick:'study-note-link:v1:note',color:'pink',html:'<h2>Own authored heading</h2>'+stickyHtml,updated:stamp+1}),row('sticky-b','stickies','note','NOT_FOR_EXPORT_TITLE_B',{label:'Study Desktop Sticky Note v1',color:'blue',html:'<p>Second authored card body</p>'})],prefs:{id:'prefs',theme,wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'red',name:'legacy-red.png',mime:'image/png',data:red}]}
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'sticky-fixture.json'))
  await activateVerifiedFixture(page)
  await btn(page,'NOT_FOR_EXPORT_FILE.sticky — Sticky File').waitFor()
  await page.evaluate(()=>{window.__cardContextEvents=[];document.addEventListener('contextmenu',event=>setTimeout(()=>window.__cardContextEvents.push({trusted:event.isTrusted,prevented:event.defaultPrevented}),0),true);window.__stickyCaptures=[];window.__printed=0;new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{const d=node.contentDocument,a=d.querySelector('article.sticky-export');if(!a)return;node.contentWindow.print=()=>{window.__printed++};window.__stickyCaptures.push({text:a.textContent,rows:a.querySelectorAll(':scope>.sticky-export-card').length,styles:[...a.children].map(c=>{const s=c.ownerDocument.defaultView.getComputedStyle(c);return {bg:s.backgroundColor,ink:s.color,border:s.borderTopColor,radius:s.borderRadius}}),imageSrc:a.querySelector('img')?.src,metadata:a.querySelectorAll(':scope>header,:scope>h1,:scope>.meta,.collection-export-group,.collection-export-field').length,heading:a.querySelector('h2')?.textContent,images:a.querySelectorAll('img').length})},true)}).observe(document.body,{childList:true})})
  const tile=btn(page,'NOT_FOR_EXPORT_FILE.sticky — Sticky File');await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active:not([hidden])[data-entry-id="stickies"]');await win.waitFor()
  const original=await database(page),results=[]
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme)
  await win.locator("[data-sticky-id=sticky-a]").waitFor({state:"visible"});await win.locator("[data-sticky-id=sticky-b]").waitFor({state:"visible"})
  const actual=await win.locator('.sticky-collection-paper').evaluateAll(cards=>cards.map(c=>{const s=getComputedStyle(c);return {bg:s.backgroundColor,ink:s.color,border:s.borderTopColor,radius:s.borderRadius}}))
  assert.deepEqual(actual.map(x=>x.bg),['rgb(255, 214, 229)','rgb(213, 233, 255)']);assert.ok(actual.every(x=>x.ink==='rgb(48, 46, 32)'&&x.radius==='8px'))
  for(const full of [true,false])for(const format of ['pdf','png']){
   await page.evaluate(()=>window.__stickyCaptures=[])
   const event=page.waitForEvent('download')
   if(full){await btn(win,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),format)}
   else{const card=win.locator('[data-sticky-id="sticky-a"] .sticky-collection-hit');await openCardMenu(page,card,touch);await choose(page,format==='pdf'?'Save PDF':'Save PNG',touch)}
   const download=await event,proof=await proofDownload(page,download,format,full)
   const captures=await page.evaluate(()=>window.__stickyCaptures)
   assert.ok(captures.length);for(const c of captures){assert.equal(c.metadata,0);assert.equal(c.rows,full?2:1);assert.deepEqual(c.styles,actual.slice(0,full?2:1));assert.equal(c.imageSrc,'data:image/png;base64,'+red);assert.equal(c.heading,'Own authored heading');assert.equal(c.images,1);assert.match(c.text,/தமிழ் Alpha sticky body/);assert.doesNotMatch(c.text,/NOT_FOR_EXPORT|Standalone|Linked note:|Colour:|Updated:|saved entries/);assert.equal(c.text.includes('Second authored card body'),full)}
   assert.equal(await page.evaluate(()=>window.__printed),0);results.push({format,full,proof})
  }
  assert.deepEqual(await database(page),original);console.log('STICKY_BODY_EXPORT_NATIVE '+JSON.stringify({width,theme,touch,offline:true,actual,results,unchanged:true}))
  await context.close();context=undefined
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

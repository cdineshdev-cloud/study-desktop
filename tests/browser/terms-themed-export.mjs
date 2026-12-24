import {collectionSearch} from '../collection-search-helper.mjs'
import assert from 'node:assert/strict'
import {PDFDocument,PDFName,PDFRawStream,decodePDFRawStream} from 'pdf-lib'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(s,name)=>s.getByRole('button',{name,exact:true})
const menu=page=>page.locator('.collection-card-context-menu[role=menu]')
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
 return {entries:results[0],assets:await Promise.all(results[1].map(async a=>({id:a.id,bytes:a.blob.size,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')})))}}finally{db.close()}})
}
async function waitForDatabase(page,fn){for(let n=0;n<120;n++){const data=await database(page);if(fn(data))return data;await page.waitForTimeout(100)}throw Error('Expected committed rows were not found')}

const themeCases=process.env.STUDY_TERMS_THEMES?.split('|')??['Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards','System','Glassmorphism Light','Glassmorphism Dark','Bubble Glass']
const html='<p><strong>Definition:</strong> Definition detail தமிழ்</p><p><strong>Examples:</strong> Example sentence</p><h3>Synonyms</h3><p>alpha, beta</p><p><strong>Antonyms:</strong> gamma, delta</p><p>Original unlabelled free text</p><p><a href="https://example.com/term">Saved link</a></p><figure data-asset="red" data-media="image" data-caption="Original red fixture" data-width="35"></figure>'
async function preparePage(page,theme,large=false){
 await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await page.context().setOffline(true)
 const offline=await page.reload();assert.ok(offline?.ok()&&offline.fromServiceWorker())
 const stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
 const rows=[row('terms','','deck','DO NOT PRINT FILE'),row('term-a','terms','card','Term தமிழ் Title',{answer:'தமிழ் meaning',trick:'Memory unique hook',html,updated:stamp+2}),row('term-b','terms','card','Second saved title',{answer:'Second meaning',trick:'Second trick',html:'<p>Second Extra detail</p>'})]
 if(large){rows.push(row('long','','deck','Large Terms'));for(let i=0;i<32;i++)rows.push(row('long-'+i,'long','card','Long term '+i,{updated:stamp+i,answer:'Meaning '+i,trick:'Memory '+i,html:'<p><strong>Examples:</strong> '+i+'</p>'+Array.from({length:16},(_,j)=>'<p>தமிழ் long detail '+i+' / '+j+'</p>').join('')}))}
 await page.evaluate(async({theme,rows})=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected creation'))}}),c=document.createElement('canvas');c.width=c.height=32;c.getContext('2d').fillStyle='#f02040';c.getContext('2d').fillRect(0,0,32,32);const blob=await new Promise(ok=>c.toBlob(ok,'image/png'))
 try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets','preferences'],'readwrite'),pref=tx.objectStore('preferences');const r=pref.get('prefs');r.onsuccess=()=>pref.put({...r.result,theme});rows.forEach(x=>tx.objectStore('entries').put(x));tx.objectStore('assets').put({id:'red',name:'red.png',blob});tx.oncomplete=ok;tx.onabort=()=>bad(tx.error);tx.onerror=()=>bad(tx.error)})}finally{db.close()}},{theme,rows})
 await page.reload();await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
 await page.evaluate(()=>{window.__cardContextEvents=[];document.addEventListener('contextmenu',event=>setTimeout(()=>window.__cardContextEvents.push({trusted:event.isTrusted,prevented:event.defaultPrevented}),0),true);window.__termsCaptures=[];window.__printed=0;new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('load',()=>{const d=node.contentDocument,a=d.querySelector('article.term-export');if(!a)return;node.contentWindow.print=()=>{window.__printed++;node.contentWindow.dispatchEvent(new Event('afterprint'))};window.__termsCaptures.push({text:a.textContent,rows:[...a.querySelectorAll(':scope>.term-export-card')].map(c=>({name:c.querySelector('h3')?.textContent??null,text:c.textContent,bg:c.ownerDocument.defaultView.getComputedStyle(c).backgroundColor,gradient:c.ownerDocument.defaultView.getComputedStyle(c).backgroundImage,radius:c.ownerDocument.defaultView.getComputedStyle(c).borderTopLeftRadius,ink:c.ownerDocument.defaultView.getComputedStyle(c).color,groups:c.querySelectorAll('.term-study-group').length})),metadata:a.querySelectorAll(':scope>header,:scope>h1,:scope>.meta,.collection-export-group').length,images:a.querySelectorAll('img').length,links:[...a.querySelectorAll('a[href]')].map(x=>x.getAttribute('href')),height:a.getBoundingClientRect().height})},true)}).observe(document.body,{childList:true})})
}
async function checkCapture(page,full){const caps=await page.evaluate(()=>window.__termsCaptures),complete=caps.find(c=>c.rows.length===(full?2:1))??caps.at(-1)
 assert.ok(complete,JSON.stringify(caps));assert.equal(complete.metadata,0);assert.match(complete.text,/Term தமிழ் Title/);for(const v of ['Meaning','தமிழ் meaning','Memory Trick','Memory unique hook','Definition:','Examples:','Synonyms','Antonyms:','Original unlabelled free text','Saved link'])assert.ok(complete.text.includes(v),v)
 assert.doesNotMatch(complete.text,/Date:|Text:|DO NOT PRINT FILE|saved entries|Full file/)
 assert.equal(complete.text.includes('Second saved title'),full);assert.equal(complete.images,1);assert.deepEqual(complete.links,['https://example.com/term'])
 assert.ok(complete.rows.every(r=>parseFloat(r.radius)>=6));return complete
}
const rgb=s=>s.match(/\d+(?:\.\d+)?/g)?.slice(0,3).map(Number)
function pixelsProof(pixels,channels,card,requireRed=true){const bg=rgb(card.bg),ink=rgb(card.ink);assert.ok(bg?.length===3&&ink?.length===3,JSON.stringify(card))
 let inkCount=0,bgCount=0,red=0;for(let i=0;i<pixels.length;i+=channels){let r=pixels[i],g=pixels[i+1],b=pixels[i+2];if(Math.max(Math.abs(r-ink[0]),Math.abs(g-ink[1]),Math.abs(b-ink[2]))<=35)inkCount++;if(Math.max(Math.abs(r-bg[0]),Math.abs(g-bg[1]),Math.abs(b-bg[2]))<=25)bgCount++;if(r>200&&g<80&&b<110)red++}
 assert.ok(inkCount>100&&bgCount>500&&(!requireRed||red>300),JSON.stringify({inkCount,bgCount,red,card}));return {inkCount,bgCount,red}
}
async function pngPixels(page,bytes){return page.evaluate(async base64=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(img.width,img.height),g=c.getContext('2d');g.drawImage(img,0,0);const a=g.getImageData(0,0,c.width,c.height).data;const stride=4;let out=[];for(let i=0;i<a.length;i+=stride*4)out.push(a[i],a[i+1],a[i+2],a[i+3]);img.close();return {w:c.width,h:c.height,pixels:out}},bytes.toString('base64'))}
async function proof(page,download,format,card){
 const bytes=await readFile(await download.path());assert.ok(download.suggestedFilename().endsWith('.'+format))
 if(format==='png'){assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');const a=await pngPixels(page,bytes);assert.equal(a.w,800);return {bytes:bytes.length,width:a.w,height:a.h,...pixelsProof(a.pixels,4,card)}}
 assert.equal(bytes.subarray(0,5).toString(),'%PDF-');const pdf=await PDFDocument.load(bytes),images=pdf.context.enumerateIndirectObjects().map(([,v])=>v).filter(v=>v instanceof PDFRawStream&&v.dict.get(PDFName.of('Subtype'))?.toString()==='/Image'&&v.dict.get(PDFName.of('ColorSpace'))?.toString()==='/DeviceRGB')
 assert.ok(pdf.getPageCount()>=1&&images.length>=1);let total={inkCount:0,bgCount:0,red:0}
 for(const img of images){const w=Number(img.dict.get(PDFName.of('Width')).toString());assert.equal(w,800);const a=pixelsProof(decodePDFRawStream(img).decode(),3,card,false);for(const k of Object.keys(total))total[k]+=a[k]}
 assert.ok(total.red>300);assert.ok(pdf.getPages().some(p=>p.node.Annots()?.size()>0),'saved clickable link annotation absent')
 return {bytes:bytes.length,pages:pdf.getPageCount(),...total}
}
try{
 browser=await chromium.launch({headless:true})
 for(const [index,theme] of themeCases.entries()){
  const touch=index%2===1,large=index===0&&process.env.STUDY_TERMS_LONG==='1';context=await browser.newContext({viewport:{width:touch?390:1280,height:touch?844:800},hasTouch:touch,isMobile:touch,acceptDownloads:true,reducedMotion:'reduce'})
  const page=await context.newPage();page.setDefaultTimeout(120000);const errors=[];page.on('pageerror',e=>errors.push(e.message));console.log('TERMS_NATIVE_STAGE',theme,'prepare');await preparePage(page,theme,large);console.log('TERMS_NATIVE_STAGE',theme,'prepared')
  const tile=btn(page,'DO NOT PRINT FILE.terms — Terms File');await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active:not([hidden])[data-entry-id="terms"]'),card=win.locator('[data-card-id="term-a"]');await card.waitFor();await card.locator('.term-extra-details .term-study-group').first().waitFor();if(process.env.STUDY_TERMS_EXPORT_SHOTS){const dir=resolve(process.env.STUDY_TERMS_EXPORT_SHOTS);await mkdir(dir,{recursive:true});await card.screenshot({path:join(dir,theme.replaceAll(' ','-')+'-screen.png')})}assert.equal(await card.locator('.term-extra-details .term-study-group').count(),4);assert.ok(await card.locator('.term-extra-details .term-study-group').last().innerText().then(t=>t.includes('Original unlabelled free text')))
  const screen=await card.evaluate(el=>{const c=getComputedStyle(el);return {bg:c.backgroundColor,gradient:c.backgroundImage,radius:c.borderTopLeftRadius,ink:c.color}})
  const original=await database(page);const results=[]
  // Filter to one and flip card; full export must include all saved rows.
  await (await collectionSearch(win,'Search terms')).fill('Term தமிழ் Title');await win.getByRole('switch',{name:'Flashcard mode'}).check();await btn(win,'Tap here to flip Term தமிழ் Title').click()
  for(const full of [true,false])for(const format of ['pdf','png']){
   console.log('TERMS_NATIVE_STAGE',theme,full,format);await page.evaluate(()=>window.__termsCaptures=[]);const event=page.waitForEvent('download',{timeout:30000})
   if(full){await btn(win,'Export').click();await btn(page.getByRole('dialog',{name:'Export collection'}),format==='pdf'?'Export PDF':'Export PNG').click()}
   else{await openCardMenu(page,card.locator('.term-paper'),touch);await choose(page,format==='pdf'?'Save as PDF':'Save as PNG',touch)}
   const download=await event.catch(async e=>{console.log('EXPORT_DOWNLOAD_FAILED',await win.innerText(),await page.locator('#toast').innerText(),await page.evaluate(()=>window.__termsCaptures));throw e}),cap=await checkCapture(page,full),paint=cap.rows[0]
   assert.deepEqual(rgb(paint.ink),rgb(screen.ink));assert.equal(paint.radius,screen.radius);if(screen.gradient==='none')assert.deepEqual(rgb(paint.bg),rgb(screen.bg));else assert.equal(paint.gradient,screen.gradient);const actual=await proof(page,download,format,paint);if(process.env.STUDY_TERMS_EXPORT_SHOTS){const dir=resolve(process.env.STUDY_TERMS_EXPORT_SHOTS);await mkdir(dir,{recursive:true});await download.saveAs(join(dir,theme.replaceAll(' ','-')+'-'+(full?'full':'individual')+'.'+format))}assert.equal(await page.evaluate(()=>window.__printed),0);results.push({full,format,paint,actual})
  }
  await btn(win,'Export').click();await btn(page.getByRole('dialog',{name:'Export collection'}),'Print selectable PDF').click();await page.waitForFunction(()=>window.__printed===1)
  assert.deepEqual(await database(page),original);assert.deepEqual(errors,[])
  console.log('TERMS_THEME_EXPORT_NATIVE '+JSON.stringify({theme,touch,screen,results,unchanged:true,offline:true}))
  if(large){
   await btn(win,'Close window').click();await win.waitFor({state:'detached'});const long=btn(page,'Large Terms.terms — Terms File');await long.dblclick();const lw=page.locator('.window.active:not([hidden])[data-entry-id="long"]');await lw.waitFor()
   await page.evaluate(()=>window.__termsCaptures=[]);const event=page.waitForEvent('download');await btn(lw,'Export').click();await btn(page.getByRole('dialog',{name:'Export collection'}),'Export PNG').click()
   const dl=await event,bytes=await readFile(await dl.path());assert.ok(dl.suggestedFilename().endsWith('.zip'));let offset=0,count=0;const names=new Set()
   while(bytes.readUInt32LE(offset)===0x04034b50){const size=bytes.readUInt32LE(offset+18),n=bytes.readUInt16LE(offset+26),extra=bytes.readUInt16LE(offset+28),start=offset+30+n+extra;const name=bytes.subarray(offset+30,offset+30+n).toString('utf8');assert.ok(!names.has(name));names.add(name);const png=bytes.subarray(start,start+size);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),800);assert.ok(png.readUInt32BE(20)<=12000);count++;offset=start+size}
   const caps=await page.evaluate(()=>window.__termsCaptures),actual=caps.filter(c=>c.height<=12000&&c.rows.length>1)
   assert.ok(count>=2);const seen=new Set(actual.flatMap(c=>c.rows.map(r=>r.name).filter(Boolean)));for(let i=0;i<32;i++)assert.ok(seen.has('Long term '+i),'missing row '+i)
   console.log('TERMS_MULTISHEET_NATIVE '+JSON.stringify({count,bytes:bytes.length,rows:seen.size}))
  }
  await context.close();context=null
 }
 console.log('TERMS_THEME_EXPORT_NATIVE_PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

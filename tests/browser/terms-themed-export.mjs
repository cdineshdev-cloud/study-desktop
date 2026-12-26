import {printCollectionRenderer} from './collection-print-renderer-helper.mjs'
import {chooseVisualFormat} from './visual-export-sheet-helper.mjs'
import {collectionSearch} from '../collection-search-helper.mjs'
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
let browser,context
async function tapOrClick(l,touch){if(touch)await l.tap();else await l.click()}
async function openCardMenu(page,card,touch){
 const handle=card.locator('button[aria-label^="Edit "],button[aria-label^="Open "]').first();if(await handle.count())card=handle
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

const themeCases=process.env.STUDY_TERMS_THEMES?.split('|')??['Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards','System','Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia']
const html='<p><strong>Definition:</strong> Definition detail தமிழ்</p><p><strong>Examples:</strong> Example sentence</p><h3>Synonyms</h3><p>alpha, beta</p><p><strong>Antonyms:</strong> gamma, delta</p><p>Original unlabelled free text</p><p>தமிழ் + English ✓ ✔ ☑ ☐ ★ ⚠ ✗ ⚡</p><p>குறிப்பு → ← ↔ ⇒ ⇐ ⇔ ↗ ↘ ↕</p><p>கணிதம் ∞ ∑ ∫ √ ≠ ≥ ≤ ∈ ∉ × ÷ ±</p><p>Symbols: ● ○ • 🔒</p><p><strong>Bold தமிழ் ✓</strong> then English ⇒ confirmed</p><p>Code: <code>x ≥ 1 → true</code></p><p>Price ₹500</p><p>கெ கே கை கொ கோ கௌ க்ஷ ஸ்ரீ ங்க ண்டு</p><p><strong>திருக்குறள்:</strong> <em>அகர முதல</em> எழுத்தெல்லாம்</p><p>Code: <code>const count = 42;</code> தமிழில்</p><p>தமிழ் குறிப்புகள் <strong>பொறியியல் கல்வி</strong> 123</p><p><a href="https://example.com/term">Saved link</a></p><figure data-asset="red" data-media="image" data-caption="Original red fixture" data-width="35"></figure>'
async function preparePage(page,theme,large=false){
 await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await page.context().setOffline(true)
 const offline=await page.reload();assert.ok(offline?.ok()&&offline.fromServiceWorker())
 const stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
 const rows=[row('terms','','deck','DO NOT PRINT FILE'),row('term-a','terms','card','Term தமிழ் Title',{answer:'தமிழ் meaning',trick:'Memory unique hook',html,updated:stamp+2}),row('term-b','terms','card','Second saved title',{answer:'Second meaning',trick:'Second trick',html:'<p>Second Extra detail</p>'})]
 if(large){rows.push(row('single-long','','deck','Single Long Terms'),row('single-long-card','single-long','card','Very long Tamil card',{answer:'Exact long meaning',trick:'Exact long memory',html:'<h3>Examples</h3>'+Array.from({length:85},(_,i)=>'<p>குறிப்பு long card '+i+'</p>').join('')}));rows.push(row('long','','deck','Large Terms'));for(let i=0;i<32;i++)rows.push(row('long-'+i,'long','card','Long term '+i,{updated:stamp+i,answer:'Meaning '+i,trick:'Memory '+i,html:'<p><strong>Examples:</strong> '+i+'</p>'+Array.from({length:16},(_,j)=>'<p>தமிழ் long detail '+i+' / '+j+'</p>').join('')}))}
 await page.evaluate(async({theme,rows})=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected creation'))}}),c=document.createElement('canvas');c.width=c.height=32;c.getContext('2d').fillStyle='#f02040';c.getContext('2d').fillRect(0,0,32,32);const blob=await new Promise(ok=>c.toBlob(ok,'image/png'))
 try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets','preferences'],'readwrite'),pref=tx.objectStore('preferences');const r=pref.get('prefs');r.onsuccess=()=>pref.put({...r.result,theme});rows.forEach(x=>tx.objectStore('entries').put(x));tx.objectStore('assets').put({id:'red',name:'red.png',blob});tx.oncomplete=ok;tx.onabort=()=>bad(tx.error);tx.onerror=()=>bad(tx.error)})}finally{db.close()}},{theme,rows})
 await page.reload();await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
 await page.evaluate(()=>{window.__cardContextEvents=[];document.addEventListener('contextmenu',event=>setTimeout(()=>window.__cardContextEvents.push({trusted:event.isTrusted,prevented:event.defaultPrevented}),0),true);window.__termsCaptures=[];window.__printed=0;new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{const d=node.contentDocument,a=d.querySelector('article.term-export');if(!a)return;node.contentWindow.print=()=>{window.__printed++;node.contentWindow.dispatchEvent(new Event('afterprint'))};const glyphs=[],origin=a.getBoundingClientRect(),walk=d.createTreeWalker(a,NodeFilter.SHOW_TEXT);while(walk.nextNode()){const t=walk.currentNode;for(const ch of ['↗','↘']){const at=t.data.indexOf(ch);if(at<0)continue;const range=d.createRange();range.setStart(t,at);range.setEnd(t,at+1);const r=range.getBoundingClientRect();glyphs.push({ch,x:r.x-origin.x,y:r.y-origin.y,w:r.width,h:r.height,ink:d.defaultView.getComputedStyle(t.parentElement).color})}}window.__termsCaptures.push({glyphs,text:a.textContent,canvas:d.defaultView.getComputedStyle(a).backgroundColor,rows:[...a.querySelectorAll(':scope>.term-export-card')].map(c=>({name:c.querySelector('h3')?.textContent??null,pill:c.querySelector('.term-export-pill')?.textContent,pillBg:c.querySelector('.term-export-pill')?d.defaultView.getComputedStyle(c.querySelector('.term-export-pill')).backgroundColor:null,pillInk:c.querySelector('.term-export-pill')?d.defaultView.getComputedStyle(c.querySelector('.term-export-pill')).color:null,text:c.textContent,bg:c.ownerDocument.defaultView.getComputedStyle(c).backgroundColor,gradient:c.ownerDocument.defaultView.getComputedStyle(c).backgroundImage,radius:c.ownerDocument.defaultView.getComputedStyle(c).borderTopLeftRadius,memory:c.querySelector('.term-export-memory')?c.ownerDocument.defaultView.getComputedStyle(c.querySelector('.term-export-memory')).backgroundColor:null,ink:c.ownerDocument.defaultView.getComputedStyle(c).color,groups:c.querySelectorAll('.term-study-group').length})),metadata:a.querySelectorAll(':scope>header,:scope>h1,:scope>.meta,.collection-export-group').length,images:a.querySelectorAll('img').length,links:[...a.querySelectorAll('a[href]')].map(x=>x.getAttribute('href')),height:a.getBoundingClientRect().height})},true)}).observe(document.body,{childList:true})})
}
async function checkCapture(page,full){const caps=await page.evaluate(()=>window.__termsCaptures),complete=caps.find(c=>c.rows.length===(full?2:1))??caps.at(-1)
 assert.ok(complete,JSON.stringify(caps));assert.equal(complete.metadata,0);assert.match(complete.text,/Term தமிழ் Title/);for(const v of ['Meaning','தமிழ் meaning','Memory Trick','Memory unique hook','Definition:','Examples:','Synonyms','Antonyms:','Original unlabelled free text','Saved link'])assert.ok(complete.text.includes(v),v)
 assert.doesNotMatch(complete.text,/Date:|Text:|saved entries|Full file/);assert.ok(complete.rows.every(r=>r.pill==='DO NOT PRINT FILE · Term Card'),'Only genuine saved category/type badge')
 assert.equal((complete.text.match(/DO NOT PRINT FILE/g)||[]).length,complete.rows.length,'No duplicate filename metadata')
 assert.equal(complete.text.includes('Second saved title'),full);assert.equal(complete.images,1);assert.deepEqual(complete.links,['https://example.com/term'])
 assert.ok(complete.rows.every(r=>parseFloat(r.radius)>=6));return complete
}
const rgb=s=>s.match(/\d+(?:\.\d+)?/g)?.slice(0,3).map(Number)
function pixelsProof(pixels,channels,card,requireRed=true){const bg=rgb(card.bg),ink=rgb(card.ink);assert.ok(bg?.length===3&&ink?.length===3,JSON.stringify(card))
 let inkCount=0,bgCount=0,red=0;for(let i=0;i<pixels.length;i+=channels){let r=pixels[i],g=pixels[i+1],b=pixels[i+2];if(Math.max(Math.abs(r-ink[0]),Math.abs(g-ink[1]),Math.abs(b-ink[2]))<=35)inkCount++;if(Math.max(Math.abs(r-bg[0]),Math.abs(g-bg[1]),Math.abs(b-bg[2]))<=25)bgCount++;if(r>200&&g<80&&b<110)red++}
 assert.ok(inkCount>100&&bgCount>500&&(!requireRed||red>300),JSON.stringify({inkCount,bgCount,red,card}));return {inkCount,bgCount,red}
}
async function pngPixels(page,bytes){return page.evaluate(async base64=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(img.width,img.height),g=c.getContext('2d');g.drawImage(img,0,0);const a=g.getImageData(0,0,c.width,c.height).data;const stride=4;let out=[];for(let i=0;i<a.length;i+=stride*4*(c.width/800)**2)out.push(a[i],a[i+1],a[i+2],a[i+3]);img.close();return {w:c.width,h:c.height,pixels:out}},bytes.toString('base64'))}
/** Verify actual diagonal glyph strokes from the downloaded PNG. Bounds come
 * from the prepared layout, not fixed screen coordinates; rectangular tofu
 * has near-zero diagonal covariance, while ↗ and ↘ have opposite signs. */
async function provePngGlyphs(page,bytes,glyphs,card){
 assert.equal(glyphs.length,2,'Missing exact prepared arrow ranges')
 const result=await page.evaluate(async({encoded,glyphs,bg})=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))],{type:'image/png'})),c=new OffscreenCanvas(img.width,img.height),g=c.getContext('2d');g.drawImage(img,0,0);img.close();const rgb=value=>value.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number),background=rgb(bg)
 return glyphs.map(b=>{const fg=rgb(b.ink),s=c.width/800,x=Math.floor(b.x*s),y=Math.floor(b.y*s),w=Math.ceil((b.x+b.w)*s)-x,h=Math.ceil((b.y+b.h)*s)-y,a=g.getImageData(x,y,w,h).data,pts=[];for(let j=0;j<h;j++)for(let i=0;i<w;i++){const k=(j*w+i)*4,p=[a[k],a[k+1],a[k+2]],di=Math.hypot(...p.map((v,k)=>v-fg[k])),db=Math.hypot(...p.map((v,k)=>v-background[k]));if(di<db*.85)pts.push([i,j])}const avg=(i)=>pts.reduce((s,p)=>s+p[i],0)/pts.length,mx=avg(0),my=avg(1),xy=pts.reduce((s,p)=>s+(p[0]-mx)*(p[1]-my),0),xx=pts.reduce((s,p)=>s+(p[0]-mx)**2,0),yy=pts.reduce((s,p)=>s+(p[1]-my)**2,0);return {ch:b.ch,inkPixels:pts.length,correlation:xy/Math.sqrt(xx*yy),width:w,height:h}})
 },{encoded:bytes.toString('base64'),glyphs,bg:card.bg})
 for(const [i,r] of result.entries()){assert.ok(r.inkPixels>=5,'PNG arrow glyph missing: '+JSON.stringify(r));assert.ok(r.ch==='↗'?r.correlation<-.25:r.correlation>.25,'PNG diagonal arrow is tofu or wrong geometry: '+JSON.stringify(r))}
 return result
}
async function proof(page,download,format,card,full,glyphs){
 const bytes=await readFile(await download.path());assert.ok(download.suggestedFilename().endsWith('.'+format))
 if(format==='png'){assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');const a=await pngPixels(page,bytes);verifyPngDensity(bytes);return {bytes:bytes.length,width:a.w,height:a.h,...pixelsProof(a.pixels,4,card),glyphProof:await provePngGlyphs(page,bytes,glyphs,card)}}
 const required=['DO NOT PRINT FILE · Term Card','Term தமிழ் Title','Meaning','தமிழ் meaning','Memory Trick','Memory unique hook','Definition: Definition detail தமிழ்','Examples: Example sentence','Synonyms','alpha, beta','Antonyms: gamma, delta','Original unlabelled free text','Saved link','Original red fixture','கெ கே கை கொ கோ கௌ க்ஷ ஸ்ரீ ங்க ண்டு','திருக்குறள்: அகர முதல எழுத்தெல்லாம்','Code: const count = 42; தமிழில்','தமிழ் குறிப்புகள் பொறியியல் கல்வி 123','தமிழ் + English ✓ ✔ ☑ ☐ ★ ⚠ ✗ ⚡','குறிப்பு → ← ↔ ⇒ ⇐ ⇔ ↗ ↘ ↕','கணிதம் ∞ ∑ ∫ √ ≠ ≥ ≤ ∈ ∉ × ÷ ±','Symbols: ● ○ • 🔒','Bold தமிழ் ✓ then English ⇒ confirmed','Code: x ≥ 1 → true','Price ₹500']
 const forbidden=['Date:','Text:','saved entries','Full file']
 if(full)required.push('Second saved title','Second meaning','Second trick','Second Extra detail');else forbidden.push('Second saved title')
 return proveSemanticCollectionPdf(await download.path(),{required,forbidden,uri:'https://example.com/term',imageWidthRatio:[.25,.35],ink:card.ink,paper:card.bg,hook:card.memory,keepTogether:[['Term தமிழ் Title','தமிழ் meaning'],...(full?[['Second saved title','Second meaning','Second trick','Second Extra detail']]:[])],ordered:['Term தமிழ் Title','Meaning','தமிழ் meaning','Memory Trick','Memory unique hook','Definition: Definition detail தமிழ்','Examples: Example sentence','Synonyms','alpha, beta','Antonyms: gamma, delta',...(full?['Second saved title','Second meaning','Second trick','Second Extra detail']:[])]})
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
   if(full){await btn(win,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),format)}
   else{await openCardMenu(page,card.locator('.term-paper'),touch);await choose(page,format==='pdf'?'Save as PDF':'Save as PNG',touch)}
   const download=await event.catch(async e=>{console.log('EXPORT_DOWNLOAD_FAILED',await win.innerText(),await page.locator('#toast').innerText(),await page.evaluate(()=>window.__termsCaptures));throw e}),cap=await checkCapture(page,full),paint=cap.rows[0]
   assert.deepEqual(rgb(paint.ink),rgb(screen.ink));assert.ok(parseFloat(paint.radius)>=20,'Reference card rounded outer radius');assert.notEqual(paint.bg,cap.canvas,'Reference separate canvas');assert.ok(paint.pillBg&&paint.pillInk&&paint.memory);if(theme==='Light'){assert.equal(cap.canvas,'rgb(243, 246, 251)');assert.equal(paint.bg,'rgb(255, 255, 255)');assert.equal(paint.pillBg,'rgb(239, 246, 255)');assert.equal(paint.memory,'rgb(255, 251, 235)')} const actual=await proof(page,download,format,paint,full,cap.glyphs);if(process.env.STUDY_TERMS_EXPORT_SHOTS){const dir=resolve(process.env.STUDY_TERMS_EXPORT_SHOTS);await mkdir(dir,{recursive:true});await download.saveAs(join(dir,theme.replaceAll(' ','-')+'-'+(full?'full':'individual')+'.'+format))}assert.equal(await page.evaluate(()=>window.__printed),0);results.push({full,format,paint,actual})
  }
  // STUDY_TERMS_FORCE_PNG_FALLBACK=1 adds one representative native case
  // which independently forces both exact SVG
  // encodings to fail, proving the alternate DOM canvas uses the same local
  // fonts rather than silently substituting tofu for saved study symbols.
  if(index===0&&process.env.STUDY_TERMS_FORCE_PNG_FALLBACK==='1'){
   await page.evaluate(()=>{window.__symbolBothRejected=0;const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');window.__restoreSymbolSrc=()=>Object.defineProperty(HTMLImageElement.prototype,'src',d);Object.defineProperty(HTMLImageElement.prototype,'src',{...d,set(value){if(typeof value==='string'&&value.startsWith('data:image/svg+xml')){try{const data=value.slice(value.indexOf(',')+1),svg=value.includes(';base64,')?new TextDecoder().decode(Uint8Array.from(atob(data),x=>x.charCodeAt(0))):decodeURIComponent(data);if(svg.includes('<foreignObject')&&svg.includes('term-export')){window.__symbolBothRejected++;d.set.call(this,'data:image/svg+xml,%3Cinvalid');return}}catch{}}d.set.call(this,value)}})})
   try{for(const full of [true,false]){await page.evaluate(()=>window.__termsCaptures=[]);const event=page.waitForEvent('download',{timeout:60000});if(full){await btn(win,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'png')}else{await openCardMenu(page,card.locator('.term-paper'),touch);await choose(page,'Save as PNG',touch)}const download=await event,cap=await checkCapture(page,full),actual=await proof(page,download,'png',cap.rows[0],full,cap.glyphs);console.log('TERMS_SYMBOL_ALTERNATE_PNG '+JSON.stringify({full,actual}));if(process.env.STUDY_TERMS_EXPORT_SHOTS){const dir=resolve(process.env.STUDY_TERMS_EXPORT_SHOTS);await download.saveAs(join(dir,theme.replaceAll(' ','-')+'-alternate-'+(full?'full':'individual')+'.png'))}}}finally{await page.evaluate(()=>window.__restoreSymbolSrc())}
   assert.ok(await page.evaluate(()=>window.__symbolBothRejected)>=4,'Both foreignObject encodings were not rejected for each PNG')
  }
  await printCollectionRenderer(page,dist,'terms');await page.waitForFunction(()=>window.__printed===1)
  assert.deepEqual(await database(page),original);assert.deepEqual(errors,[])
  console.log('TERMS_THEME_EXPORT_NATIVE '+JSON.stringify({theme,touch,screen,results,unchanged:true,offline:true}))
  if(large){
   await btn(win,'Close window').click();await win.waitFor({state:'detached'});const long=btn(page,'Large Terms.terms — Terms File');await long.dblclick();const lw=page.locator('.window.active:not([hidden])[data-entry-id="long"]');await lw.waitFor()
   await page.evaluate(()=>window.__termsCaptures=[]);const event=page.waitForEvent('download');await btn(lw,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'png')
   const dl=await event,bytes=await readFile(await dl.path());assert.ok(dl.suggestedFilename().endsWith('.zip'));let offset=0,count=0;const names=new Set()
   while(bytes.readUInt32LE(offset)===0x04034b50){const size=bytes.readUInt32LE(offset+18),n=bytes.readUInt16LE(offset+26),extra=bytes.readUInt16LE(offset+28),start=offset+30+n+extra;const name=bytes.subarray(offset+30,offset+30+n).toString('utf8');assert.ok(!names.has(name));names.add(name);const png=bytes.subarray(start,start+size);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(png);assert.ok(png.readUInt32BE(20)<=12000);count++;offset=start+size}
   const caps=await page.evaluate(()=>window.__termsCaptures),actual=caps.filter(c=>c.height<=12000&&c.rows.length>1)
   assert.ok(count>=2);const seen=new Set(actual.flatMap(c=>c.rows.map(r=>r.name).filter(Boolean)));for(let i=0;i<32;i++)assert.ok(seen.has('Long term '+i),'missing row '+i)
   console.log('TERMS_MULTISHEET_NATIVE '+JSON.stringify({count,bytes:bytes.length,rows:seen.size}))
   const pdfEvent=page.waitForEvent('download',{timeout:120000});await btn(lw,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'pdf');const pdfDownload=await pdfEvent
   const longRequired=[];for(let i=0;i<32;i++){longRequired.push('Long term '+i,'Meaning '+i,'Memory '+i);for(let j=0;j<16;j++)longRequired.push('தமிழ் long detail '+i+' / '+j)}
   const semantic=await proveSemanticCollectionPdf(await pdfDownload.path(),{required:longRequired,forbidden:['saved entries','Full file'],image:false,minimumPages:2,exactSequence:{pattern:/தமிழ் long detail (\d+ \/ \d+)\b/g,expected:Array.from({length:32},(_,i)=>Array.from({length:16},(_,j)=>(31-i)+' / '+j)).flat()}});console.log('TERMS_LONG_SEMANTIC_PDF '+JSON.stringify(semantic))
   await btn(lw,'Close window').click();await lw.waitFor({state:'detached'});await btn(page,'Single Long Terms.terms — Terms File').dblclick();const sw=page.locator('.window.active:not([hidden])[data-entry-id="single-long"]');await sw.waitFor();const cardLong=sw.locator('[data-card-id="single-long-card"]');await cardLong.waitFor();await sw.getByRole('switch',{name:'Flashcard mode'}).check();await openCardMenu(page,cardLong.locator('.term-paper'),false);const individualEvent=page.waitForEvent('download',{timeout:120000});await choose(page,'Save as PDF',false);const individualDownload=await individualEvent
   const individual=await proveSemanticCollectionPdf(await individualDownload.path(),{required:['Very long Tamil card','Exact long meaning','Exact long memory','Examples',...Array.from({length:85},(_,i)=>'குறிப்பு long card '+i)],forbidden:['saved entries','Full file'],image:false,minimumPages:2,exactSequence:{pattern:/குறிப்பு long card (\d+)\b/g,expected:Array.from({length:85},(_,i)=>String(i))}});console.log('LONG_INDIVIDUAL_TERM_PASS '+JSON.stringify(individual))
   if(process.env.STUDY_TERMS_EXPORT_SHOTS){const dir=resolve(process.env.STUDY_TERMS_EXPORT_SHOTS);await pdfDownload.saveAs(join(dir,'long-full.pdf'));await individualDownload.saveAs(join(dir,'long-individual.pdf'))}
  }
  await context.close();context=null
 }
 console.log('TERMS_THEME_EXPORT_NATIVE_PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

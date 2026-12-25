import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
/** Actual offline linked Mermaid theme proof. The source is unchanged;
 * default connectors adapt to reading paper, explicit authored node/link
 * colors stay intact. Open direct PDF/Retina PNG/HTML, never raster pages. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,mkdtemp,rm} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {PDFDocument,PDFName,PDFRawStream} from 'pdf-lib'
import {vercelFixtureHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const out=process.env.STUDY_AUDIT_OUTPUT?resolve(process.env.STUDY_AUDIT_OUTPUT):await mkdtemp(join(tmpdir(),'study-linked-diagram-theme-'));await mkdir(out,{recursive:true})
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:0,...fields}),button=(s,n)=>s.getByRole('button',{name:n,exact:true})
const plain='flowchart LR\n A[தமிழ்] --> B[Completion]'
const custom='flowchart LR\n A[Custom node] --> B[Custom endpoint]\n style A fill:#d12f56,stroke:#18a558,color:#ffffff\n linkStyle 0 stroke:#f97316,stroke-width:3px'
const rows=[row('notes','','notes','Theme Notes'),row('note','notes','note','தமிழ் Study',{html:'<p>தமிழ்மொழி வாழ்க</p><figure data-flowchart="plain"></figure><p>Second diagram</p><figure data-flowchart="custom"></figure><p>End authored note</p>'}),row('flows','','flowcharts','Diagrams'),row('plain','flows','flowchart','Plain linked diagram',{answer:plain}),row('custom','flows','flowchart','Authored custom diagram',{answer:custom})]
const run=(bin,args)=>{const x=spawnSync(bin,args,{encoding:'utf8',maxBuffer:8*1024*1024});assert.equal(x.status,0,x.stderr||String(x.error));return x.stdout}
const rgb=h=>h.match(/[a-f\d]{2}/gi).map(x=>parseInt(x,16)),lum=h=>rgb(h).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0),contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)
let browser,context
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 for(const theme of (process.env.STUDY_LINKED_THEME?[process.env.STUDY_LINKED_THEME]:['Light','Dark','Sepia']))for(const mobile of (process.env.STUDY_LINKED_DESKTOP_ONLY==='1'?[false]:[false,true])){
  const device=mobile?'mobile':'desktop',name=theme+'-'+device
  context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900},...(mobile?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{}),acceptDownloads:true})
  const page=await context.newPage();page.setDefaultTimeout(60000);const offOrigin=[],errors=[];page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())});page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  await page.evaluate(async({rows,theme})=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','preferences'],'readwrite');for(const r of rows)tx.objectStore('entries').put(r);const prefs=tx.objectStore('preferences'),get=prefs.get('prefs');get.onsuccess=()=>prefs.put({...get.result,theme});tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})}finally{db.close()}},{rows,theme})
  await context.setOffline(true);assert.ok((await page.reload()).fromServiceWorker());await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
  await page.evaluate(()=>{window.__linkedSvgMap=new Map();const original=URL.createObjectURL;URL.createObjectURL=function(blob){const url=original.call(this,blob);if(blob.type.startsWith('image/svg+xml'))window.__linkedSvgMap.set(url,blob.text());return url}})
  const tile=button(page,'Theme Notes.notes — Notes File');if(mobile)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]'),card=button(win,'Open note தமிழ் Study');if(mobile)await card.tap();else await card.click()
  // Actual visible live linked previews (intersection-triggered rendering).
  const previews=win.locator('.linked-flowchart-preview img');await previews.first().waitFor()
  const live=[];
  for(let i=0;i<2;i++){const host=win.locator('.linked-flowchart-preview').nth(i);await host.scrollIntoViewIfNeeded();const image=host.locator('img');await image.waitFor();live.push(await image.evaluate(async img=>{await img.decode();return await window.__linkedSvgMap.get(img.src)}))}
  await page.evaluate(()=>{window.__diagramFrames=[];new MutationObserver(records=>{for(const rec of records)for(const node of rec.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{const article=node.contentDocument.querySelector('article');if(!article)return;const box=article.getBoundingClientRect(),images=[...article.querySelectorAll('img')].filter(i=>i.src.startsWith('data:image/svg+xml')).map(i=>{const r=i.getBoundingClientRect();return {src:i.src,x:r.x-box.x,y:r.y-box.y,w:r.width,h:r.height}});if(images.length===2)window.__diagramFrames.push({images,paper:article.style.getPropertyValue('--note-paper'),ink:article.style.getPropertyValue('--note-ink')})})}).observe(document.body,{childList:true})})
  async function download(label,ext,suffix=''){const event=page.waitForEvent('download',{timeout:120000});await chooseNotesExport(page,win,'note',ext);const d=await event,file=join(out,name+suffix+'.'+ext);await d.saveAs(file);return file}
  const pdf=await download('Download note PDF','pdf'),pdfBytes=await readFile(pdf),doc=await PDFDocument.load(pdfBytes)
  assert.equal(doc.getPageCount(),1);assert.equal(doc.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image').length,0,'Linked diagrams remain real vector/text, not raster')
  const extracted=run('pdftotext',['-enc','UTF-8',pdf,'-']).normalize('NFC').replace(/\s+/g,' ');for(const marker of ['தமிழ்மொழி வாழ்க','Completion','Custom node','Custom endpoint','End authored note'])assert.ok(extracted.includes(marker),marker);assert.doesNotMatch(extracted,/flowchart LR|linkStyle 0|\uFFFD/)
  const png=await download('Save note as PNG','png'),pngBytes=await readFile(png),width=pngBytes.readUInt32BE(16);assert.equal(width,2400)
  const frame=await page.evaluate(()=>window.__diagramFrames.at(-1));assert.ok(frame?.images.length===2)
  const sourceProof=await page.evaluate(({images,live})=>{const parse=s=>new DOMParser().parseFromString(s,'image/svg+xml'),svg=(src)=>parse(decodeURIComponent(src.slice(src.indexOf(',')+1))),marker=d=>d.querySelector('path.marker')?.getAttribute('fill'),position=d=>{const p=d.querySelector('path.marker'),n=[...p.getAttribute('d').matchAll(/[-+]?\d*\.?\d+/g)].map(x=>+x[0]),v=d.documentElement.getAttribute('viewBox').split(/\s+/).map(Number);return {x:(n[0]+n[2]+n[4])/3/v[2],y:(n[1]+n[3]+n[5])/3/v[3]}}
   const a=svg(images[0].src),b=svg(images[1].src),colors=(doc)=>[...doc.querySelectorAll('*')].flatMap(e=>['fill','stroke','style'].map(k=>e.getAttribute(k)||'')).join(' ').toLowerCase()
   return {marker:marker(a),liveMarker:marker(parse(live[0])),markerPosition:position(a),customColors:colors(b),liveCustomColors:colors(parse(live[1]))}
  },{images:frame.images,live})
  // The reference editorial card has its own typography palette, but the authored linked diagram retains the selected live theme.
  const expectedMarker={Light:'#17243a',Dark:'#f1f4fa',Sepia:'#382b20'}[theme];assert.equal(sourceProof.marker,expectedMarker);assert.equal(sourceProof.liveMarker,expectedMarker);assert.ok(contrast(sourceProof.marker,frame.paper)>=4.5)
  for(const color of ['#d12f56','#18a558','#ffffff','#f97316']){assert.ok(sourceProof.customColors.includes(color),'Saved custom color absent from export '+color);assert.ok(sourceProof.liveCustomColors.includes(color),'Saved custom color absent from live linked preview '+color)}
  // Compare actual Retina raster at the source marker's interior centroid.
  const markerPixels=bytes=>page.evaluate(async({b64,frame,markerPosition,expected})=>{const im=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type:'image/png'})),cv=new OffscreenCanvas(im.width,im.height),g=cv.getContext('2d');g.drawImage(im,0,0);const r=frame.images[0],scale=im.width/800,x=(r.x+r.w*markerPosition.x)*scale,y=(r.y+r.h*markerPosition.y)*scale,target=expected.match(/[a-f\d]{2}/gi).map(c=>parseInt(c,16));let hits=0;for(let a=-3;a<=3;a++)for(let b=-3;b<=3;b++){const p=g.getImageData(Math.round(x+a),Math.round(y+b),1,1).data;if(target.every((v,i)=>Math.abs(v-p[i])<20))hits++}im.close();return {hits,x,y}}, {b64:bytes.toString('base64'),frame,markerPosition:sourceProof.markerPosition,expected:expectedMarker});const px=await markerPixels(pngBytes);assert.ok(px.hits>=8,'Rendered PNG marker must contain actual contrast ink '+JSON.stringify(px))
  // Explicitly drop the actual linked SVG from outer foreignObject payload.
  // The unchanged visual gate must reject it and recover the original via
  // alternate encoding or independent DOM rendering (both FO attempts).
  if(theme==='Light'&&!mobile){
   await page.evaluate(()=>{window.__diagramDrop={mode:'',attempts:0,dropped:0};const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');Object.defineProperty(HTMLImageElement.prototype,'src',{...d,set(value){if(typeof value==='string'&&value.startsWith('data:image/svg+xml')&&window.__diagramDrop.mode){let xml='';try{const data=value.slice(value.indexOf(',')+1);xml=value.includes(';base64,')?new TextDecoder().decode(Uint8Array.from(atob(data),c=>c.charCodeAt(0))):decodeURIComponent(data)}catch{}if(xml.includes('<foreignObject')){const doc=new DOMParser().parseFromString(xml,'image/svg+xml'),images=[...doc.querySelectorAll('img')].filter(img=>img.getAttribute('src')?.startsWith('data:image/svg+xml'));if(images.length){const state=window.__diagramDrop;state.attempts++;if(state.mode==='both'||!state.dropped){state.dropped++;for(const img of images)img.removeAttribute('src');d.set.call(this,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(doc)));return}}}}d.set.call(this,value)}})})
   for(const mode of ['first','both']){await page.evaluate(mode=>window.__diagramDrop={mode,attempts:0,dropped:0},mode);const damaged=await download('Save note as PNG','png','-forced-'+mode),bytes=await readFile(damaged),state=await page.evaluate(()=>{const s={...window.__diagramDrop};window.__diagramDrop.mode='';return s});assert.ok(state.attempts>=2&&state.dropped===(mode==='both'?2:1),JSON.stringify(state));assert.equal(bytes.readUInt32BE(16),2400);const recovered=await markerPixels(bytes);assert.ok(recovered.hits>=8,'Damaged linked SVG must be rejected and recovered '+JSON.stringify(recovered));console.log('LINKED_SVG_DROPOUT_RECOVERED '+JSON.stringify({mode,state,markerPixels:recovered.hits}))}
  }
  const pdfOpened=join(out,name+'-pdf-opened');run('pdftoppm',['-f','1','-l','1','-r','72','-png','-singlefile',pdf,pdfOpened])
  const bbox=run('pdftotext',['-bbox',pdf,'-']),label=bbox.match(/<word[^>]*xMin="([^"]+)"[^>]*yMin="([^"]+)"[^>]*xMax="([^"]+)"[^>]*yMax="([^"]+)"[^>]*>Completion<\/word>/);assert.ok(label)
  const vectorPixels=await page.evaluate(async({b64,markerPosition,expected,label,width})=>{const im=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type:'image/png'})),cv=new OffscreenCanvas(im.width,im.height),g=cv.getContext('2d');g.drawImage(im,0,0);const scale=width/793.7,target=expected.match(/[a-f\d]{2}/gi).map(c=>parseInt(c,16)),x=(48+(793.7-96)*markerPosition.x)*scale,y=(+label[2]+ +label[4])/2;let hits=0;for(let a=-7;a<=7;a++)for(let b=-10;b<=10;b++){const p=g.getImageData(Math.round(x+a),Math.round(y+b),1,1).data;if(target.every((v,i)=>Math.abs(v-p[i])<35))hits++}im.close();return {hits,x,y}},{b64:(await readFile(pdfOpened+'.png')).toString('base64'),markerPosition:sourceProof.markerPosition,expected:expectedMarker,label:[...label],width:doc.getPage(0).getWidth()});assert.ok(vectorPixels.hits>=2,'Rendered vector PDF marker must contain contrast ink '+JSON.stringify(vectorPixels))
  const html=await download('Save as HTML','html'),view=await context.newPage(),htmlErrors=[],htmlRequests=[];view.on('pageerror',e=>htmlErrors.push(e.message));view.on('request',r=>{if(/^https?:/.test(r.url()))htmlRequests.push(r.url())});await view.goto(pathToFileURL(html).href);await view.waitForFunction(()=>document.documentElement.dataset.readerReady==='true');assert.equal(await view.locator('.reader-tabs').count(),0)
  const htmlProof=await view.evaluate(async()=>{const images=[...document.images],parse=src=>new DOMParser().parseFromString(decodeURIComponent(src.slice(src.indexOf(',')+1)),'image/svg+xml');for(const img of images){img.loading='eager';await img.decode()}const a=parse(images[0].src),b=parse(images[1].src),colors=[...b.querySelectorAll('*')].flatMap(e=>['fill','stroke','style'].map(k=>e.getAttribute(k)||'')).join(' ').toLowerCase();return {marker:a.querySelector('path.marker')?.getAttribute('fill'),colors,count:images.length,text:document.body.textContent}})
  assert.equal(htmlProof.marker,expectedMarker);assert.equal(htmlProof.count,2);for(const color of ['#d12f56','#18a558','#ffffff','#f97316'])assert.ok(htmlProof.colors.includes(color));assert.doesNotMatch(htmlProof.text,/flowchart LR|linkStyle 0/);assert.deepEqual(htmlErrors,[]);assert.deepEqual(htmlRequests,[]);await view.screenshot({path:join(out,name+'-html-opened.png')});await view.close()
  if(theme==='Light'&&!mobile){
   // Directly toggle the same root attributes the real theme UI applies.
   // Rapid palette changes must not leave a stale image generation visible.
   const before=await previews.first().getAttribute('src')
   await page.evaluate(()=>{const root=document.documentElement;root.dataset.theme='Dark';root.classList.add('dark');root.dataset.theme='Sepia';root.classList.remove('dark')})
   await page.waitForFunction(old=>{const img=document.querySelector('.linked-flowchart-preview img');return img?.src&&img.src!==old},before)
   const transitioned=await previews.first().evaluate(async img=>{await img.decode();const svg=await window.__linkedSvgMap.get(img.src);return new DOMParser().parseFromString(svg,'image/svg+xml').querySelector('path.marker')?.getAttribute('fill')})
   assert.equal(transitioned,'#382b20','Mounted linked preview must follow the final theme instead of a stale render')
   await page.evaluate(()=>{document.documentElement.dataset.theme='Light';document.documentElement.classList.remove('dark')})
   console.log('LINKED_DIAGRAM_RAPID_THEME_CHANGE_PASS '+JSON.stringify({final:'Sepia',marker:transitioned}))
  }
  assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[])
  const persisted=await page.evaluate(async()=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await Promise.all(['plain','custom'].map(id=>new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').get(id);r.onsuccess=()=>ok(r.result.answer);r.onerror=()=>bad(r.error)})))}finally{db.close()}});assert.deepEqual(persisted,[plain,custom])
  console.log('LINKED_DIAGRAM_THEME_NATIVE_PASS '+JSON.stringify({theme,device,paper:frame.paper,marker:sourceProof.marker,contrast:contrast(sourceProof.marker,frame.paper),liveMarker:sourceProof.liveMarker,customColorsPreserved:true,pngWidth:width,pngMarkerPixels:px.hits,pdfMarkerPixels:vectorPixels.hits,pdfSelectable:true,htmlLocal:true,noSourceLeak:true,storedSourceExact:true,offline:true}))
  await context.close();context=null
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));if(!process.env.STUDY_AUDIT_OUTPUT)await rm(out,{recursive:true,force:true})}

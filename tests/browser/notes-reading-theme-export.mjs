import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
/** Native offline Notes theme/URI/raster QA. Disposable synthetic storage only. */
import assert from 'node:assert/strict'
import {verifyPngDensity} from './png-density-proof.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {execFileSync,spawnSync} from 'node:child_process'
import {PDFDocument,PDFName,PDFDict,PDFArray,PDFHexString,PDFRawStream} from 'pdf-lib'
import {vercelFixtureHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const schemes=[['System','light'],['System','dark'],['Light','light'],['Dark','dark'],['Focus','dark'],['Retro','light'],['Sketch','light'],['Notebook','light'],['Index Cards','light'],['Glassmorphism Light','light'],['Glassmorphism Dark','dark'],['Bubble Glass','light'],['Sepia','light']].filter(([name])=>!process.env.STUDY_NOTES_THEMES||process.env.STUDY_NOTES_THEMES.split('|').includes(name))
const html='<h2>தமிழ் heading</h2><p>தமிழ்மொழி வாழ்க <strong>Bold wording</strong> <em>italic phrase</em></p><table><tbody><tr><th><p>Term</p></th><td><p>தமிழ் value</p></td></tr></tbody></table><p><a href="https://example.invalid/ref?q=study">Reference link</a> and <a href="mailto:study@example.invalid">Email note</a> <a href="javascript:alert(1)">Unsafe text</a></p><figure data-asset="red" data-media="image" data-width="45" data-caption="Authored image"></figure><figure data-flowchart="flow-one"></figure>'
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:0,...fields})
const rows=[row('notes','','notes','DO NOT SHOW FILE'),row('alpha','notes','note','தமிழ் Study',{html,label:'Networking தமிழ்'}),row('beta','notes','note','Second note',{html:'<p>Second saved note content</p>'}),row('flow-file','','flowcharts','Diagrams'),row('flow-one','flow-file','flowchart','Actual diagram',{answer:'flowchart LR\n A[தமிழ்] --> B[Completion]'}),row('sticky-file','','stickies','Sticky fixture'),row('sticky-one','sticky-file','note','Linked reminder',{label:'Study Desktop Sticky Note v1',color:'pink',trick:'study-note-link:v1:alpha',html:'<p>Sticky reminder exact</p>'})]
const rgb=x=>[parseInt(x.slice(1,3),16),parseInt(x.slice(3,5),16),parseInt(x.slice(5,7),16)]
const lum=v=>v.map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],0)
const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)
let browser,context;const temp=await mkdtemp(join(tmpdir(),'theme-note-native-')),results=[]
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 for(const touch of process.env.STUDY_NOTES_MOBILE_ONLY==='1'?[true]:[false,true]){
  context=await browser.newContext({viewport:touch?{width:390,height:844}:{width:1366,height:900},...(touch?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{}),acceptDownloads:true})
  const page=await context.newPage(),offOrigin=[],errors=[];page.setDefaultTimeout(45000);page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())});page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  const original=await page.evaluate(async entries=>{
   const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Fixture database absent'))}})
   const c=document.createElement('canvas');c.width=c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);const blob=await new Promise(ok=>c.toBlob(ok,'image/png'))
   const assetB64=btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
   try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets'],'readwrite');entries.forEach(x=>tx.objectStore('entries').put(x));tx.objectStore('assets').put({id:'red',name:'fixture-red.png',blob});tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)});return assetB64}finally{db.close()}
  },rows)
  await context.setOffline(true)
  for(const [theme,scheme] of schemes){
   // Set only synthetic fixture preference; reload the real app so it applies
   // exactly the selected persisted theme and real System colour preference.
   await page.emulateMedia({colorScheme:scheme})
   await page.evaluate(async theme=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{await new Promise((ok,bad)=>{const tx=db.transaction('preferences','readwrite'),s=tx.objectStore('preferences'),get=s.get('prefs');get.onsuccess=()=>s.put({...get.result,theme});tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})}finally{db.close()}},theme)
   const offline=await page.reload();assert.ok(offline?.fromServiceWorker())
   await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
   const desktop=page.locator('#desktop'),tile=btn(desktop,'DO NOT SHOW FILE.notes — Notes File');if(touch)await tile.tap();else await tile.dblclick()
   const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]'),card=btn(win,'Open note தமிழ் Study')
   await card.waitFor();if(touch)await card.tap();else await card.click()
   await btn(win,'Save as PDF').waitFor()
   await page.evaluate(()=>{window.__exportFrames=[];new MutationObserver(records=>{for(const rec of records)for(const node of rec.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export'){node.addEventListener('study-export-ready',async()=>{const doc=node.contentDocument,article=doc?.querySelector('article.note-export-themed');if(!article)return;try{await doc.fonts.ready;await Promise.all([...doc.images].map(i=>i.decode()))}catch{return}if(!article.isConnected)return;const box=article.getBoundingClientRect(),rect=el=>{const r=el.getBoundingClientRect();return {x:r.x-box.x,y:r.y-box.y,w:r.width,h:r.height}},style=doc.defaultView.getComputedStyle(article);window.__exportFrames.push({text:article.textContent,title:article.querySelector('h1')?.textContent,topic:article.querySelector('.note-export-book-pill')?.dataset.noteTopic??article.querySelector('.note-export-topic')?.textContent,meta:article.querySelectorAll('.meta,.collection-export-field').length,paper:article.style.getPropertyValue('--note-paper'),outer:article.style.getPropertyValue('--note-outer')||article.style.getPropertyValue('--note-paper'),ink:article.style.getPropertyValue('--note-ink'),link:article.style.getPropertyValue('--note-link'),bg:style.backgroundColor,links:[...article.querySelectorAll('a[href]')].map(a=>({href:a.getAttribute('href'),color:doc.defaultView.getComputedStyle(a).color,underline:doc.defaultView.getComputedStyle(a).textDecorationLine,rect:rect(a)})),images:[...article.querySelectorAll('img')].map(i=>({src:i.src,rect:rect(i),width:i.naturalWidth,height:i.naturalHeight})),linkedPaint:article.querySelector('.linked-paper')?doc.defaultView.getComputedStyle(article.querySelector('.linked-paper')).backgroundColor:null,bold:!!article.querySelector('strong'),table:!!article.querySelector('table')})})}}).observe(document.body,{childList:true})})
   async function download(label){const ev=page.waitForEvent('download');await chooseNotesExport(page,win,'note',label==='Save note as PNG'?'png':'pdf');const d=await ev;return {bytes:await readFile(await d.path()),name:d.suggestedFilename()}}
   const png=await download('Save note as PNG');assert.ok(png.name.endsWith('.png'));assert.equal(png.bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(png.bytes)
   const capture=await page.evaluate(()=>window.__exportFrames.at(-1));assert.ok(capture,'Missing actual mounted themed article')
   await page.evaluate(()=>window.__exportFrames=[])
   await btn(win,'Save as PDF').waitFor();const pdf=await download('Download note PDF');assert.ok(pdf.name.endsWith('.pdf'));assert.equal(pdf.bytes.subarray(0,5).toString(),'%PDF-')
   const pdfCaptures=await page.evaluate(()=>window.__exportFrames)
   assert.ok(pdfCaptures.some(c=>c.text.includes('தமிழ்மொழி வாழ்க'))&&pdfCaptures.some(c=>c.text.includes('Sticky reminder exact')&&c.images.some(i=>i.src.startsWith('data:image/svg+xml'))))
   assert.equal(capture.title,'தமிழ் Study');assert.equal(capture.topic,'Networking தமிழ்');assert.equal(capture.meta,0);assert.match(capture.text,/தமிழ்மொழி வாழ்க/);assert.match(capture.text,/Sticky reminder exact/);assert.match(capture.text,/Actual diagram/);assert.doesNotMatch(capture.text,/DO NOT SHOW FILE|Topic \/ tags|Updated:|2023|Linked flowchart:|flowchart LR|https:\/\/example.invalid/);assert.ok(capture.bold&&capture.table);assert.equal(capture.linkedPaint,'rgb(255, 214, 229)','Linked sticky retains its saved pastel colour')
   assert.equal(capture.images.length,2);assert.equal(capture.images.find(x=>x.src.startsWith('data:image/png')).src,'data:image/png;base64,'+original);assert.ok(capture.images.some(x=>x.src.startsWith('data:image/svg+xml')&&x.width>0&&x.height>0))
   assert.match(capture.text,/Unsafe text/);assert.doesNotMatch(capture.text,/Second saved note content/);assert.equal(capture.links.length,2);assert.ok(capture.links.every(x=>x.underline.includes('underline')))
   assert.ok(contrast(rgb(capture.paper),rgb(capture.ink))>=4.5);assert.ok(contrast(rgb(capture.paper),rgb(capture.link))>=4.5);assert.ok(rgb(capture.link)[2]>rgb(capture.link)[0],'Blue link tone')
   const doc=await PDFDocument.load(pdf.bytes),annotations=[],annotationRects=[]
   assert.ok(doc.getPageCount()>=1&&doc.getPages().every(p=>Math.abs(p.getWidth()-595.28)<1&&(doc.getPageCount()>1?Math.abs(p.getHeight()-841.89)<1:p.getHeight()>=239&&p.getHeight()<=843)))
   for(const [pageIndex,p] of doc.getPages().entries())for(const ref of p.node.Annots()?.asArray()??[]){const ann=doc.context.lookup(ref,PDFDict),action=ann.lookup(PDFName.of('A'),PDFDict),rect=ann.lookup(PDFName.of('Rect'),PDFArray).asArray().map(x=>Number(x.toString()));assert.equal(ann.lookup(PDFName.of('Subtype'),PDFName).toString(),'/Link');assert.equal(action.lookup(PDFName.of('S'),PDFName).toString(),'/URI');assert.ok(rect[0]>=0&&rect[1]>=0&&rect[2]>rect[0]&&rect[3]>rect[1]&&rect[2]<=p.getWidth()&&rect[3]<=p.getHeight());const uri=action.lookup(PDFName.of('URI'),PDFHexString).decodeText();annotations.push(uri);annotationRects.push({uri,pageIndex,x0:rect[0],x1:rect[2],y0:p.getHeight()-rect[3],y1:p.getHeight()-rect[1]})}
   assert.deepEqual(annotations,['https://example.invalid/ref?q=study','mailto:study@example.invalid'])
   const images=doc.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image')
   assert.ok(images.length&&images.every(([,o])=>Number(o.dict.get(PDFName.of('Width'))?.toString())===32&&Number(o.dict.get(PDFName.of('Height'))?.toString())===32),'Only the actual source raster can be embedded, no page/diagram rasterization')
   const direct=spawnSync('pdftotext',['-enc','UTF-8','-','-'],{input:pdf.bytes,encoding:'utf8',maxBuffer:4*1024*1024});assert.equal(direct.status,0,direct.stderr||String(direct.error))
   const extracted=direct.stdout.normalize('NFC').replace(/\s+/g,' ');for(const phrase of ['தமிழ் Study','Networking தமிழ்','தமிழ் heading','தமிழ்மொழி வாழ்க','Bold wording','italic phrase','தமிழ் value','Reference link','Email note','Unsafe text','Actual diagram','Completion','Sticky reminder exact'])assert.ok(extracted.includes(phrase),phrase)
   assert.doesNotMatch(extracted,/\uFFFD|DO NOT SHOW FILE|Topic \/ tags|Updated:|Linked flowchart:|flowchart LR|https:\/\/example.invalid/)
   const pngMetrics=await page.evaluate(async({data,cap})=>{const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'})),c=new OffscreenCanvas(bitmap.width,bitmap.height),g=c.getContext('2d');g.drawImage(bitmap,0,0);const a=g.getImageData(0,0,c.width,c.height).data,pixel=(x,y)=>Array.from(a.slice((Math.floor(y)*c.width+Math.floor(x))*4,(Math.floor(y)*c.width+Math.floor(x))*4+4)),paper=[parseInt(cap.paper.slice(1,3),16),parseInt(cap.paper.slice(3,5),16),parseInt(cap.paper.slice(5,7),16)];let red=0,ink=0,diagramInk=0,blue=0,pink=0,opaque=true;const diagram=cap.images.find(x=>x.src.startsWith('data:image/svg+xml')).rect
    for(let i=0;i<a.length;i+=4){const x=((i/4)%c.width)/(c.width/800),y=Math.floor((i/4)/c.width)/(c.width/800),diff=Math.max(...paper.map((n,j)=>Math.abs(n-a[i+j])));if(a[i+3]!==255)opaque=false;if(a[i]>200&&a[i+1]<80&&a[i+2]<110)red++;if(a[i]===255&&a[i+1]===214&&a[i+2]===229)pink++;if(diff>60)ink++;if(x>=diagram.x&&x<diagram.x+diagram.w&&y>=diagram.y&&y<diagram.y+diagram.h&&diff>45)diagramInk++;if(cap.links.some(l=>x>=l.rect.x&&x<l.rect.x+l.rect.w&&y>=l.rect.y&&y<l.rect.y+l.rect.h)&&a[i+2]-a[i]>35&&a[i+2]-a[i+1]>20)blue++}
    const corner=pixel(2,2);bitmap.close();return {red,ink,diagramInk,blue,pink,opaque,corner,height:c.height}
   },{data:png.bytes.toString('base64'),cap:capture})
   assert.ok(pngMetrics.opaque&&pngMetrics.red>1000&&pngMetrics.ink>100&&pngMetrics.diagramInk>100&&pngMetrics.blue>10&&pngMetrics.pink>1000,JSON.stringify(pngMetrics));assert.ok(rgb(capture.outer).every((n,i)=>Math.abs(n-pngMetrics.corner[i])<=5))
   // Render the actual downloaded PDF (not only source DOM) and verify retained
   // red raster, nonblank ink and theme paper on first representative page.
   let pdfPixels=null
   if(spawnSync('pdftoppm',['-v']).status===0){const file=join(temp,'note.pdf'),out=join(temp,'note');await writeFile(file,pdf.bytes);execFileSync('pdftoppm',['-f','1','-l','1','-r','72','-png','-singlefile',file,out])
    pdfPixels=await page.evaluate(async({data,paper})=>{const im=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'})),c=new OffscreenCanvas(im.width,im.height),g=c.getContext('2d');g.drawImage(im,0,0);const p=g.getImageData(0,0,c.width,c.height).data,corner=Array.from(g.getImageData(22,22,1,1).data);let red=0,ink=0,blue=0,redMinX=c.width,redMaxX=-1;for(let i=0;i<p.length;i+=4){if(p[i]>200&&p[i+1]<80&&p[i+2]<110){red++;const x=(i/4)%c.width;redMinX=Math.min(redMinX,x);redMaxX=Math.max(redMaxX,x)}if(p[i+2]-p[i]>35&&p[i+2]-p[i+1]>20)blue++;if(Math.max(...paper.map((n,j)=>Math.abs(n-p[i+j])))>60)ink++}im.close();return {red,ink,blue,corner,redWidth:redMaxX-redMinX+1}},{data:(await readFile(out+'.png')).toString('base64'),paper:rgb(capture.paper)})
    assert.ok(pdfPixels.red>300&&pdfPixels.ink>100&&pdfPixels.blue>10&&pdfPixels.redWidth>210&&pdfPixels.redWidth<255,JSON.stringify(pdfPixels));assert.ok(rgb(capture.outer).every((n,i)=>Math.abs(n-pdfPixels.corner[i])<=12))
    // Check real PDF text/action geometry (Poppler word boxes) rather than
    // old page-image capture rectangles. Actual SVG paths are painted and
    // its label is text; compare the visible diagram region to the source SVG.
    const bbox=execFileSync('pdftotext',['-bbox','-enc','UTF-8',file,'-'],{encoding:'utf8'}),wordPages=[...bbox.matchAll(/<page[^>]*>([\s\S]*?)<\/page>/g)].map(m=>[...m[1].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]+)<\/word>/g)].map(w=>({x0:Number(w[1]),y0:Number(w[2]),x1:Number(w[3]),y1:Number(w[4]),text:w[5]})))
    for(const annotation of annotationRects){const label=annotation.uri.startsWith('mailto:')?'Email note':'Reference link',words=wordPages[annotation.pageIndex],parts=label.split(' ');const grouped=words.find(w=>w.text.includes(label)),start=words.findIndex((w,i)=>w.text===parts[0]&&words[i+1]?.text===parts[1]);const boxes=grouped?[grouped]:start>=0?words.slice(start,start+2):[];assert.ok(boxes.length,'Missing linked text boxes');for(const w of boxes)assert.ok(w.x1>annotation.x0-2&&w.x0<annotation.x1+2&&w.y1>annotation.y0-2&&w.y0<annotation.y1+2,'URI annotation must cover the actual selectable link text')}
    const diagramPage=wordPages.findIndex(words=>words.some(w=>w.text==='Completion'));assert.ok(diagramPage>=0)
    const diagram=capture.images.find(x=>x.src.startsWith('data:image/svg+xml')),label=wordPages[diagramPage].find(w=>w.text==='Completion'),pageScale=doc.getPage(diagramPage).getWidth()/793.7
    execFileSync('pdftoppm',['-f',String(diagramPage+1),'-l',String(diagramPage+1),'-r','72','-png','-singlefile',file,out])
    const diagramMatch=await page.evaluate(async({data,diagram,scale,label})=>{
     const decode=async src=>{const image=new Image();image.src=src;await image.decode();return image},render=await decode('data:image/png;base64,'+data),source=await decode(diagram.src),a=new OffscreenCanvas(32,32),b=new OffscreenCanvas(32,32),g=a.getContext('2d'),h=b.getContext('2d')
     const width=(793.7-96)*scale,height=width*diagram.height/diagram.width,x=48*scale,center=(label.y0+label.y1)/2
     g.drawImage(source,0,0,32,32);const pixels=g.getImageData(0,0,32,32).data;let best=0,total=0
     // Label's glyph centre and the node/diagram visual centre can differ
     // slightly across native fonts; use a small bounded vertical alignment.
     for(let dy=-32;dy<=32;dy+=2){h.clearRect(0,0,32,32);h.drawImage(render,x,center-height/2+dy,width,height,0,0,32,32);const y=h.getImageData(0,0,32,32).data;let opaque=0,matched=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>=240){opaque++;if(Math.max(Math.abs(pixels[i]-y[i]),Math.abs(pixels[i+1]-y[i+1]),Math.abs(pixels[i+2]-y[i+2]))<=65)matched++}total=opaque;best=Math.max(best,matched)}
     return {opaque:total,matched:best}
    },{data:(await readFile(out+'.png')).toString('base64'),diagram,scale:pageScale,label})
    assert.ok(diagramMatch.opaque>8&&diagramMatch.matched/diagramMatch.opaque>=.6,'Actual selectable PDF diagram visual mismatch '+JSON.stringify(diagramMatch))
   }
   const record={touch,theme,scheme,paper:capture.paper,ink:capture.ink,link:capture.link,annotations,visual:PngSummary(pngMetrics),pdfPages:doc.getPageCount(),pdfRendered:!!pdfPixels}
   results.push(record);console.log('NOTES_THEME_VISUAL '+JSON.stringify(record))
   if(theme==='System'&&scheme==='light'){
    await page.evaluate(()=>window.__exportFrames=[])
    const fullPdfEvent=page.waitForEvent('download');await chooseNotesExport(page,win,'book','pdf')
    const fullPdf=await fullPdfEvent,fullDoc=await PDFDocument.load(await readFile(await fullPdf.path()))
    assert.ok(fullDoc.getPageCount()>=1);const fullText=spawnSync('pdftotext',['-enc','UTF-8','-','-'],{input:await readFile(await fullPdf.path()),encoding:'utf8'});assert.equal(fullText.status,0);const complete=fullText.stdout.normalize('NFC').replace(/\s+/g,' ');assert.match(complete,/Second saved note content/);assert.match(complete,/Sticky reminder exact/);assert.match(complete,/தமிழ்மொழி வாழ்க/);const fullCaptures=await page.evaluate(()=>window.__exportFrames)
    assert.ok(fullCaptures.some(c=>c.text.includes('Second saved note content'))&&fullCaptures.some(c=>c.text.includes('Sticky reminder exact')))
    await page.evaluate(()=>window.__exportFrames=[])
    const fullPngEvent=page.waitForEvent('download');await chooseNotesExport(page,win,'book','png')
    const fullPng=await fullPngEvent,fullBytes=await readFile(await fullPng.path());assert.ok(fullPng.suggestedFilename().endsWith('.png'));assert.equal(fullBytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    const full=await page.evaluate(()=>window.__exportFrames.at(-1));assert.match(full.text,/Second saved note content/);assert.match(full.text,/தமிழ்மொழி வாழ்க/);assert.match(full.text,/DO NOT SHOW FILE/);assert.match(full.text,/ALL NOTES BOOK/);assert.doesNotMatch(full.text,/Full file|saved entries|Topic \/ tags|Updated:/)
    console.log('NOTES_FULL_DIRECT_NATIVE '+JSON.stringify({touch,pdfPages:fullDoc.getPageCount(),pngBytes:fullBytes.length,bothNotes:true,noTechnicalMetadata:true}))
   }
  }
  assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[])
  const after=await page.evaluate(async()=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{const read=table=>new Promise((ok,bad)=>{const r=db.transaction(table,'readonly').objectStore(table).get(table==='assets'?'red':'alpha');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});const [entry,asset]=await Promise.all([read('entries'),read('assets')]);return {entry,bytes:btoa(String.fromCharCode(...new Uint8Array(await asset.blob.arrayBuffer())))}}finally{db.close()}})
  assert.equal(after.entry.html,html);assert.equal(after.entry.updated,ts);assert.equal(after.bytes,original)
  await context.close();context=null
 }
 console.log('NOTES_READING_THEME_NATIVE_PASS '+JSON.stringify({themes:results.length,desktop:results.filter(r=>!r.touch).length,mobile:results.filter(r=>r.touch).length,offline:true,noMetadata:true,exactStoredImage:true,clickablePdfLinks:true,linkedDiagramRendered:true,linkedStickyPreserved:true,selectableDirectPdf:true}))
}finally{await context?.close();await browser?.close();await rm(temp,{recursive:true,force:true});server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
function PngSummary({red,ink,diagramInk,blue,height}){return {red,ink,diagramInk,blue,height}}

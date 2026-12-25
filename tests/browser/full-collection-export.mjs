import {chooseVisualFormat} from './visual-export-sheet-helper.mjs'
import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {collectionSearch} from '../collection-search-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Synthetic actual Chromium full collection visual export gate. No user data. */
import assert from 'node:assert/strict'
import {verifyPngDensity} from './png-density-proof.mjs'
import {proveSemanticCollectionPdf} from './semantic-collection-pdf-proof.mjs'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})});context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true});const page=await context.newPage();page.setDefaultTimeout(45000)
 const offOrigin=[],errors=[];page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())});page.on('pageerror',e=>errors.push(e.message))
 const response=await page.goto(url);assert.ok(response?.ok());assertVercelFrameHeaders(response.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await context.setOffline(true)
 const offline=await page.reload();assert.ok(offline?.ok()&&offline.fromServiceWorker());assertVercelFrameHeaders(offline.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
 const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
 // Small deterministic text-only fixture: enough normal rich paragraphs to
 // exceed the 12,000px PNG sheet height, without large source data or images.
 const longTitle='தமிழ் Study '.repeat(14).slice(0,150),sheetRows=40
 assert.ok(longTitle.length>115&&longTitle.length<=160)
 const fixture={version:2,entries:[
 row('long-sheet-terms','','deck',longTitle),...Array.from({length:sheetRows},(_,i)=>row('long-sheet-term-'+i,'long-sheet-terms','card','Long sheet term '+i,{updated:ts+i,answer:'Meaning '+i,trick:'Memory '+i,html:Array.from({length:12},(_,j)=>'<p>தமிழ் study detail '+i+' / '+j+'</p>').join('')})),

 row('terms','','deck','Full Terms'),...Array.from({length:35},(_,i)=>row('term-'+i,'terms','card','Word '+i,{updated:ts+i,answer:'Meaning '+i,trick:'Memory '+i,html:'<p>Extra '+i+' தமிழ்</p>'+(i===0?'<figure data-asset="red" data-media="image" data-caption="Last term raster"></figure>':'')})),
 row('notes','','notes','Full Notes'),row('note-a','notes','note','Note Alpha',{html:'<p>Alpha தமிழ்</p>'}),row('note-b','notes','note','Note Beta',{html:'<p>Beta content</p><figure data-flowchart="flow-a"></figure>'}),
 row('stickies','','stickies','Full Stickies'),row('sticky-a','stickies','note','Linked Sticky',{label:'Study Desktop Sticky Note v1',trick:'study-note-link:v1:note-b',color:'yellow',html:'<p>Linked sticky Tamil reminder</p>'}),row('sticky-b','stickies','note','Standalone Sticky',{label:'Study Desktop Sticky Note v1',color:'blue',html:'<p>Standalone content</p>'}),
 row('concepts','','concepts','Full Concepts'),row('concept-a','concepts','concept','Concept Alpha',{label:'Topic',trick:'Concept Hook',html:'<p>Concept Extra</p>'}),
 row('flows','','flowcharts','Full Flows'),row('flow-a','flows','flowchart','Flow Alpha',{answer:'flowchart LR\n A[தமிழ்] --> B[Completion]'})],
 prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'red',name:'legacy-red.png',mime:'image/png',data:red}]}
 // Current legacy JSON format uses the exact existing exported asset shape.
 // Seed on a fresh disposable origin through the actual restore UI.
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'full-export.json'))
 await activateVerifiedFixture(page);await btn(page,'Full Terms.terms — Terms File').waitFor()
 await page.evaluate(()=>{window.__printCapture=null;window.__visualCaptures=[];new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export'){node.addEventListener('study-export-ready',()=>{const doc=node.contentDocument,article=doc?.querySelector('article');if(article){const rows=article.querySelectorAll(':scope>.term-export-card,:scope>.note-export-entry,:scope>.sticky-export-card,:scope>.collection-export-row');window.__visualCaptures.push({rows:rows.length,headings:[...article.querySelectorAll(':scope>.term-export-card>.term-export-head>h3')].map(h=>h.textContent),text:article.textContent,images:[...article.querySelectorAll('img')].map(i=>({src:i.src,naturalWidth:i.naturalWidth})),height:article.getBoundingClientRect().height,rawCode:article.querySelectorAll('pre').length,csp:doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content})}node.contentWindow.print=()=>{const doc=node.contentDocument;window.__printCapture={text:doc.body.textContent,rows:doc.querySelectorAll('article>:is(.collection-export-row,.note-export-entry,.term-export-card)').length,paper:[...doc.querySelectorAll('.sticky-export-card')].map(c=>({text:c.textContent,bg:c.ownerDocument.defaultView.getComputedStyle(c).backgroundColor})),headers:doc.querySelectorAll('article>header,article>h1,article>.meta').length,images:[...doc.images].map(i=>({src:i.src,naturalWidth:i.naturalWidth})),articleHeight:doc.querySelector('article')?.getBoundingClientRect().height,csp:doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content};node.contentWindow.dispatchEvent(new Event('afterprint'))}},true)}}).observe(document.body,{childList:true})})
 // The fallback must handle complete saved collections, including
 // local raster and linked previews, even with no SVG foreignObject support.
 if(process.env.STUDY_FORCE_PNG_DOM_FALLBACK==='1')await page.evaluate(()=>{
  window.__foRejections=0
  const descriptor=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
  Object.defineProperty(HTMLImageElement.prototype,'src',{...descriptor,set(value){
   if(typeof value==='string'&&value.startsWith('data:image/svg+xml')){let svg='';try{const data=value.slice(value.indexOf(',')+1);svg=value.includes(';base64,')?new TextDecoder().decode(Uint8Array.from(atob(data),x=>x.charCodeAt(0))):decodeURIComponent(data)}catch{}
    if(svg.includes('<foreignObject')&&(svg.includes('collection-export-row')||svg.includes('note-export-entry')||svg.includes('term-export-card')||svg.includes('sticky-export-card'))){window.__foRejections++;descriptor.set.call(this,'data:image/svg+xml,%3Cinvalid');return}
   }descriptor.set.call(this,value)
  }})
 })
 const cases=[['terms','Full Terms.terms — Terms File',35,['Word 0','Word 34','Meaning 0','Memory 34','Extra 0 தமிழ்']],['notes','Full Notes.notes — Notes File',2,['Note Alpha','Note Beta','Linked sticky Tamil reminder','Flow Alpha','Alpha தமிழ்']],['stickies','Full Stickies.sticky — Sticky File',2,['Linked sticky Tamil reminder','Standalone content']],['concepts','Full Concepts.concept — Concept File',1,['Concept Alpha','Concept Hook','Concept Extra']],['flows','Full Flows.flowchart — Flowchart File',1,['Flow Alpha']]]
 for(const [id,label,count,texts] of cases){
  const tile=btn(page,label);await tile.dblclick();const win=page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']');await win.waitFor()
  if(id==='terms'){await (await collectionSearch(win,'Search terms')).fill('Word 34');await win.getByRole('switch',{name:'Flashcard mode'}).check();await btn(win,'Tap here to flip Word 34').click()}
  await page.evaluate(()=>{window.__printCapture=null;window.__visualCaptures=[]})
  const exportButton=btn(win,'Export'),pdfEvent=page.waitForEvent('download');if(id==='notes')await chooseNotesExport(page,win,'book','pdf');else{await exportButton.click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'pdf')}
  const pdfDownload=await pdfEvent,pdfBytes=await readFile(await pdfDownload.path());assert.ok(pdfDownload.suggestedFilename().endsWith('.pdf'));assert.equal(pdfBytes.subarray(0,5).toString(),'%PDF-');const proof=await proveSemanticCollectionPdf(await pdfDownload.path(),{required:[...texts,...(['notes','flows'].includes(id)?['தமிழ்','Completion']:[])],image:id==='terms',minimumPages:1,ink:'rgb(25, 25, 25)',paper:id==='notes'?'rgb(252, 249, 241)':'rgb(255, 255, 255)',...(id==='terms'?{exactSequence:{pattern:/\bWord (\d+)\b/g,expected:Array.from({length:35},(_,i)=>String(34-i))}}:{})});assert.equal(await page.evaluate(()=>window.__printCapture),null,id+' direct PDF must not open Print')
  const captures=await page.evaluate(()=>window.__visualCaptures);assert.ok(captures.length,id+' missing mounted visual document');const whole=captures.find(c=>c.rows===count);assert.ok(whole,id+' missing all saved rows '+JSON.stringify(captures.map(c=>c.rows)));for(const text of texts)assert.ok(whole.text.includes(text),id+' missing '+text);assert.match(whole.csp,/default-src 'none'/);if(id==='flows'){assert.equal(whole.rawCode,1,'Standalone rendered diagram plus source');assert.ok(whole.text.includes('flowchart LR\n A[தமிழ்] --> B[Completion]'))}if(id==='notes')assert.ok(!whole.text.includes('flowchart LR'),'Linked note preview must never include source');if(id==='terms')assert.equal(whole.images.length,1)
  let printed={articleHeight:whole.height,rows:count};if(['notes','terms','concepts'].includes(id)){if(id==='notes')await chooseNotesExport(page,win,'book','print');else{await exportButton.click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'print')};await page.waitForFunction(()=>!!window.__printCapture);printed=await page.evaluate(()=>window.__printCapture);assert.equal(printed.rows,count,id+' selectable print row count');for(const text of texts)assert.ok(printed.text.includes(text),id+' print missing '+text)}
  console.log('DIRECT_COLLECTION_PDF '+JSON.stringify({id,rows:count,...proof}))
  await page.evaluate(()=>{window.__visualCaptures=[]});const dl=page.waitForEvent('download');if(id==='notes')await chooseNotesExport(page,win,'book','png');else{await btn(win,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'png')}
  const download=await dl,bytes=await readFile(await download.path());const prepared=await page.evaluate(()=>window.__visualCaptures),pngWhole=prepared.find(c=>c.rows===count);assert.ok(pngWhole,id+' missing complete staged PNG DOM');for(const value of texts)assert.ok(pngWhole.text.includes(value),id+' PNG preparation lost '+value)
  let sheets,staged
  if(download.suggestedFilename().endsWith('.zip')){
   assert.equal(id,'terms','Only the larger Terms fixture may require multiple PNG sheets here')
   const e=bytes.length-22;assert.equal(bytes.readUInt32LE(e),0x06054b50);const total=bytes.readUInt16LE(e+10);assert.ok(total>=2&&total<=5);let central=bytes.readUInt32LE(e+16),previous=-1;sheets=[]
   for(let i=0;i<total;i++){assert.equal(bytes.readUInt32LE(central),0x02014b50);const n=bytes.readUInt16LE(central+28),local=bytes.readUInt32LE(central+42),nameBytes=bytes.subarray(central+46,central+46+n),name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes)
    assert.ok(local>previous&&name.endsWith('-'+String(i+1).padStart(3,'0')+'.png')&&n<=240);previous=local;assert.equal(bytes.readUInt32LE(local),0x04034b50);assert.equal(bytes.readUInt16LE(local+6),0x800);assert.equal(bytes.readUInt16LE(local+26),n);assert.deepEqual(bytes.subarray(local+30,local+30+n),nameBytes);assert.equal(bytes.readUInt32LE(local+14),bytes.readUInt32LE(central+16));const len=bytes.readUInt32LE(local+18);assert.equal(len,bytes.readUInt32LE(central+20));const image=bytes.subarray(local+30+n,local+30+n+len);assert.equal(image.length,len);sheets.push(image);central+=46+n}
   assert.equal(central,e);staged=prepared.filter(c=>c.rows>0&&c.rows<count);assert.equal(staged.length,total,'Each downloaded sheet has one exact staged layout')
   assert.deepEqual(staged.flatMap(c=>c.headings),Array.from({length:35},(_,i)=>'Word '+(34-i)),'Every saved card appears exactly once, in order, across staged sheets')
   for(const [i,c] of staged.entries()){for(const heading of c.headings){const index=Number(heading.slice(5));for(const expected of ['Meaning '+index,'Memory '+index,'Extra '+index+' தமிழ்'])assert.ok(c.text.includes(expected),'Sheet '+i+' lost '+expected)}assert.match(c.csp,/default-src 'none'/)}
   assert.equal(staged.reduce((n,c)=>n+c.images.length,0),1);assert.equal(staged.at(-1).images.length,1,'Only final sheet contains the saved last-row image')
  }else{assert.ok(download.suggestedFilename().endsWith('.png'));sheets=[bytes];staged=[pngWhole]}
  const allPixels=[]
  for(const [i,sheet] of sheets.entries()){
   assert.equal(sheet.subarray(0,8).toString('hex'),'89504e470d0a1a0a');const scale=verifyPngDensity(sheet);assert.ok(sheet.readUInt32BE(20)/scale>=staged[i].height-2,id+' PNG sheet '+i+' cropped relative to its own prepared layout')
   const pixels=await page.evaluate(async base64=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));try{const c=new OffscreenCanvas(img.width,Math.min(512,img.height)),ctx=c.getContext('2d');let dark=0,lastRed=0,yellow=0,blue=0;for(let y=0;y<img.height;y+=c.height){const h=Math.min(c.height,img.height-y);ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(img,0,y,img.width,h,0,0,img.width,h);const data=ctx.getImageData(0,0,img.width,h).data;for(let i=0;i<data.length;i+=4){if(data[i]<80&&data[i+1]<80&&data[i+2]<80)dark++;if(data[i]===255&&data[i+1]===243&&data[i+2]===170)yellow++;if(data[i]===213&&data[i+1]===233&&data[i+2]===255)blue++;if(y+i/(4*img.width)>img.height/2&&data[i]>200&&data[i+1]<80&&data[i+2]<110)lastRed++}}return {dark,lastRed,yellow,blue}}finally{img.close()}},sheet.toString('base64'))
   assert.ok(pixels.dark>50,id+' blank PNG sheet '+i);allPixels.push(pixels)
  }
  if(id==='stickies')assert.ok(allPixels[0].yellow>1000&&allPixels[0].blue>1000,'Each saved Sticky paper colour must appear in full export');if(id==='terms')assert.ok(allPixels.at(-1).lastRed>1000,'last row raster missing from final PNG sheet')
  console.log('COLLECTION_EXPORT_VERIFIED '+JSON.stringify({id,rows:count,pngBytes:bytes.length,sheets:sheets.length,pixels:allPixels,offline:true,printPrepared:['notes','terms','concepts'].includes(id)}))
  await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 }
 // Actual multi-sheet ZIP download on a long Tamil title. Inspect each
 // real sheet iframe's direct row headings and all ZIP member headers, not just
 // a mock ZIP function or the number of downloaded bytes.
 await page.locator('[data-file-id="long-sheet-terms"] .file-tile').dblclick()
 const longWin=page.locator('.window.active:not([hidden])[data-entry-id="long-sheet-terms"]');await longWin.waitFor()
 await page.evaluate(()=>{window.__printCapture=null;window.__sheetCaptures=[];const capturedNodes=new WeakSet();new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{const article=node.contentDocument?.querySelector('article');if(!article)return;const rows=[...article.querySelectorAll(':scope>.term-export-card>.term-export-head>h3')].map(h=>h.textContent);if(article.classList.contains('term-export')&&rows.length>0&&rows.length<40&&!capturedNodes.has(node)){capturedNodes.add(node);window.__sheetCaptures.push({rows,metadata:article.querySelectorAll(':scope>header,:scope>h1,:scope>.meta').length})}})}).observe(document.body,{childList:true})})
 await btn(longWin,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'print')
 await page.waitForFunction(()=>!!window.__printCapture);const longPrint=await page.evaluate(()=>window.__printCapture)
 assert.equal(longPrint.rows,sheetRows);assert.ok(longPrint.articleHeight>12000,'Deterministic multi-sheet fixture must exceed single PNG height')
 assert.ok(longPrint.text.includes('Long sheet term 0')&&longPrint.text.includes('Long sheet term '+(sheetRows-1)))
 const longPdfEvent=page.waitForEvent('download');await btn(longWin,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'pdf')
 const longPdf=await longPdfEvent;assert.ok(longPdf.suggestedFilename().endsWith('.pdf'))
 const longProof=await proveSemanticCollectionPdf(await longPdf.path(),{required:['Long sheet term 39','Long sheet term 0','தமிழ் study detail 39 / 0','தமிழ் study detail 0 / 11'],image:false,ink:'rgb(25, 25, 25)',paper:'rgb(255, 255, 255)',minimumPages:2,exactSequence:{pattern:/தமிழ் study detail (\d+ *\/ *\d+)/gu,expected:Array.from({length:sheetRows},(_,i)=>Array.from({length:12},(_,j)=>(sheetRows-i-1)+' / '+j)).flat()}})
 console.log('LONG_COLLECTION_SELECTABLE_PDF '+JSON.stringify(longProof))
 const zipEvent=page.waitForEvent('download');await btn(longWin,'Export').click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'png')
 const zipDownload=await zipEvent,zip=await readFile(await zipDownload.path());assert.ok(zipDownload.suggestedFilename().endsWith('.zip'),'Long collection must download actual PNG ZIP')
 const end=zip.length-22;assert.equal(zip.readUInt32LE(end),0x06054b50);const sheetCount=zip.readUInt16LE(end+10);assert.ok(sheetCount>=2&&sheetCount<=4,'Small deterministic fixture should need only a few sheets')
 let central=zip.readUInt32LE(end+16),priorLocal=-1;const members=[]
 for(let i=0;i<sheetCount;i++){
  assert.equal(zip.readUInt32LE(central),0x02014b50);const n=zip.readUInt16LE(central+28),local=zip.readUInt32LE(central+42);assert.ok(local>priorLocal);priorLocal=local
  const nameBytes=zip.subarray(central+46,central+46+n),name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes);assert.ok(n<=240);assert.ok(name.endsWith('-'+String(i+1).padStart(3,'0')+'.png'))
  assert.equal(zip.readUInt32LE(local),0x04034b50);assert.equal(zip.readUInt16LE(local+6),0x800);const localN=zip.readUInt16LE(local+26),len=zip.readUInt32LE(local+18)
  assert.equal(localN,n);assert.deepEqual(zip.subarray(local+30,local+30+n),nameBytes);assert.equal(zip.readUInt32LE(local+14),zip.readUInt32LE(central+16))
  const image=zip.subarray(local+30+n,local+30+n+len);assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(image);assert.ok(image.readUInt32BE(20)>0&&image.readUInt32BE(20)<=12000)
  // Decode every actual member and sample a smaller canvas, avoiding a
  // second full-sized RGBA allocation for a ~12k-pixel-high sheet.
  const ink=await page.evaluate(async base64=>{const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));try{const c=new OffscreenCanvas(200,Math.ceil(bitmap.height/4)),ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0,c.width,c.height);const data=ctx.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<data.length;i+=4)if(data[i]<230&&data[i+1]<230&&data[i+2]<230)n++;return n}finally{bitmap.close()}},image.toString('base64'))
  assert.ok(ink>100,'A PNG sheet must contain visible study content')
  members.push({name,height:image.readUInt32BE(20),bytes:len,ink});central+=46+n
 }
 assert.equal(central,end);assert.equal(new Set(members.map(x=>x.name)).size,sheetCount)
 const captured=await page.evaluate(()=>window.__sheetCaptures);assert.equal(captured.length,sheetCount);assert.ok(captured.every(x=>x.metadata===0),'Headerless themed cards must not add sheet metadata')
 assert.deepEqual(captured.flatMap(x=>x.rows),Array.from({length:sheetRows},(_,i)=>'Long sheet term '+(sheetRows-i-1)))
 console.log('COLLECTION_MULTI_SHEET_ZIP_VERIFIED '+JSON.stringify({rows:sheetRows,sheets:members,zipBytes:zip.length,articleHeight:longPrint.articleHeight,offline:true}))
 await longWin.locator('header button[aria-label="Close window"]:visible').click();await longWin.waitFor({state:'hidden'})
 if(process.env.STUDY_FORCE_PNG_DOM_FALLBACK==='1')assert.ok(await page.evaluate(()=>window.__foRejections>=16),'all single and multisheet PNGs exercised alternate DOM renderer');assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[]);console.log('FULL_COLLECTION_EXPORTS_VERIFIED')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

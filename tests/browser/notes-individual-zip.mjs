import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {collectionSearch} from '../collection-search-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Synthetic actual Chromium full collection visual export gate. No user data. */
import assert from 'node:assert/strict'
import {verifyPngDensity} from './png-density-proof.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {execFileSync,spawnSync} from 'node:child_process'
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
 const offOrigin=[],errors=[],pdfWorkers=[];page.on('worker',worker=>{if(worker.url().endsWith('/semantic-pdf-worker.js')){const record={worker,closed:false};pdfWorkers.push(record);worker.on('close',()=>record.closed=true)}});page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())});page.on('pageerror',e=>errors.push(e.message))
 const response=await page.goto(url);assert.ok(response?.ok());assertVercelFrameHeaders(response.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await context.setOffline(true)
 const offline=await page.reload();assert.ok(offline?.ok()&&offline.fromServiceWorker());assertVercelFrameHeaders(offline.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
 const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})

 const noteTitle='தமிழ் Note',parts=420
 const fixture={version:2,entries:[
 row('notes','','notes','Export Notes'),
 row('note-a','notes','note',noteTitle,{updated:ts+3,label:'Networking தமிழ்',html:'<p><strong>Unique Alpha தமிழ்</strong></p><p><a href="https://example.invalid/alpha" rel="noopener noreferrer" target="_blank">Reference alpha</a></p><figure data-flowchart="flow-a"></figure>'}),
 row('note-b','notes','note',noteTitle,{updated:ts+2,html:'<p>Unique Beta தமிழ்</p>'}),
 row('note-long','notes','note','Long study',{updated:ts+1,html:Array.from({length:parts},(_,i)=>i===0||i===parts-1?'<p><a href="https://example.invalid/part-'+i+'" rel="noopener noreferrer" target="_blank">தமிழ் Study long segment '+i+'</a></p>':'<p>தமிழ் Study long segment '+i+'</p>').join('')}),
 row('single','','notes','Single Notes'),row('only','single','note','Only note',{html:'<p>One note தமிழ்</p>'}),
 row('stickies','','stickies','Linked Stickies'),row('sticky-a','stickies','note','Sticky Alpha',{label:'Study Desktop Sticky Note v1',trick:'study-note-link:v1:note-b',color:'yellow',html:'<p>Unique Sticky Tamil</p><figure data-asset="red" data-media="image" data-caption="Linked raster"></figure>'}),
 row('flows','','flowcharts','Linked Flows'),row('flow-a','flows','flowchart','Flow Alpha',{answer:'flowchart LR\n A[தமிழ்] --> B[Completion]'})],
 prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'red',name:'legacy-red.png',mime:'image/png',data:red}]}
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'notes-export.json'))
 await activateVerifiedFixture(page);
 const tile=btn(page,'Export Notes.notes — Notes File');await tile.waitFor();await tile.dblclick()
 const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]');await win.waitFor()
 await (await collectionSearch(win,'Search notes')).fill('Unique Alpha');await page.waitForFunction(()=>document.querySelectorAll('.window.active .notes-card').length===1)
 await page.evaluate(()=>{window.__notesExportCaptures=[];new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{const article=node.contentDocument?.querySelector('article');if(!article)return;window.__notesExportCaptures.push({title:article.querySelector(':scope>.note-export-card>h1,:scope>h1')?.textContent,meta:article.querySelector(':scope>.meta')?.textContent,topic:article.querySelector(':scope>.note-export-card>.note-export-topic')?.dataset.noteTopic??article.querySelector(':scope>.note-export-topic')?.textContent,text:article.textContent,paragraphs:[...article.querySelectorAll(':scope>.note-export-card>.note-export-body>p')].map(p=>p.textContent),images:[...article.querySelectorAll('img')].map(i=>({alt:i.alt,src:i.getAttribute('src')}))})})}).observe(document.body,{childList:true})})
 async function downloadZip(scope,action='Export PNG'){
  const event=page.waitForEvent('download',{timeout:120000})
  await chooseNotesExport(page,scope,'individual',action==='Export individual PDF ZIP'?'pdf':'png')
  const dl=await event,bytes=await readFile(await dl.path());assert.ok(dl.suggestedFilename().endsWith('.zip'));return bytes
 }
 async function members(zip){
  const e=zip.length-22;assert.equal(zip.readUInt32LE(e),0x06054b50);const count=zip.readUInt16LE(e+10),out=[];let c=zip.readUInt32LE(e+16)
  assert.ok(count>0)
  for(let i=0;i<count;i++){
   assert.equal(zip.readUInt32LE(c),0x02014b50);const n=zip.readUInt16LE(c+28),l=zip.readUInt32LE(c+42),name=new TextDecoder('utf-8',{fatal:true}).decode(zip.subarray(c+46,c+46+n))
   assert.equal(zip.readUInt32LE(l),0x04034b50);assert.equal(zip.readUInt16LE(l+6),0x800);assert.equal(zip.readUInt32LE(l+14),zip.readUInt32LE(c+16));const ln=zip.readUInt16LE(l+26),len=zip.readUInt32LE(l+18)
   assert.equal(n,ln);assert.deepEqual(zip.subarray(l+30,l+30+n),zip.subarray(c+46,c+46+n))
   const image=zip.subarray(l+30+n,l+30+n+len);assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(image);assert.ok(image.readUInt32BE(20)<=12000)
   const ink=await page.evaluate(async base64=>{const b=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));try{const c=new OffscreenCanvas(200,Math.ceil(b.height/4)),ctx=c.getContext('2d');ctx.drawImage(b,0,0,c.width,c.height);const data=ctx.getImageData(0,0,c.width,c.height).data;let dark=0,red=0;for(let i=0;i<data.length;i+=4){if(data[i]<210&&data[i+1]<210&&data[i+2]<210)dark++;if(data[i]>210&&data[i+1]<75&&data[i+2]<100)red++}return {dark,red}}finally{b.close()}},image.toString('base64'))
   assert.ok(ink.dark>30,name+' blank');out.push({name,ink,height:image.readUInt32BE(20)});c+=46+n
  }
  assert.equal(c,e);assert.equal(new Set(out.map(x=>x.name)).size,count);return out
 }
 const zip=await downloadZip(win),out=await members(zip)
 assert.deepEqual(out.slice(0,2).map(x=>x.name),[noteTitle+'.png',noteTitle+' (2).png'])
 assert.ok(out[1].ink.red>100,'Linked sticky raster absent')
 const long=out.slice(2);assert.ok(long.length>=2,'Long note must explicitly split into sheets')
 assert.ok(long.every((v,i)=>v.name==='Long study - Sheet '+String(i+1).padStart(3,'0')+' of '+String(long.length).padStart(3,'0')+'.png'))
 const captures=await page.evaluate(()=>window.__notesExportCaptures)
 assert.ok(captures.some(c=>c.title===noteTitle&&c.topic==='Networking தமிழ்'&&!c.meta&&c.text.includes('Unique Alpha தமிழ்')&&c.images.some(i=>i.src?.startsWith('data:image/svg+xml'))&&!c.text.includes('flowchart LR')))
 assert.ok(captures.some(c=>c.text.includes('Unique Sticky Tamil')&&c.images.some(i=>i.src==='data:image/png;base64,'+red)))
 const sheets=captures.filter(c=>c.title==='Long study'&&c.paragraphs.length>0&&c.paragraphs.length<parts)
 assert.deepEqual(sheets.flatMap(c=>c.paragraphs),Array.from({length:parts},(_,i)=>'தமிழ் Study long segment '+i),'every long note paragraph present once')
 // Every member is an actual selectable PDF produced separately by the
 // cancellable local worker. The PNG-member assertions above stay intact.
 await page.evaluate(()=>window.__notesExportCaptures=[])
 const pdfZip=await downloadZip(win,'Export individual PDF ZIP')
 for(let i=0;i<100&&pdfWorkers.some(w=>!w.closed);i++)await new Promise(ok=>setTimeout(ok,20))
 assert.equal(pdfWorkers.length,3,'One bounded actual same-origin semantic PDF worker per note')
 assert.ok(pdfWorkers.every(w=>w.closed),'Finished export must terminate every PDF worker')

 const endPdf=pdfZip.length-22;assert.equal(pdfZip.readUInt32LE(endPdf),0x06054b50);assert.equal(pdfZip.readUInt16LE(endPdf+10),3)
 const {PDFDocument,PDFName,PDFArray,PDFDict,PDFHexString,PDFRawStream}=require('pdf-lib');let central=pdfZip.readUInt32LE(endPdf+16)
 const pdfMembers=[],temp=await mkdtemp(join(tmpdir(),'study-individual-pdf-')),poppler=spawnSync('pdftoppm',['-v']).status===0
 try{
  for(let i=0;i<3;i++){
   assert.equal(pdfZip.readUInt32LE(central),0x02014b50);const n=pdfZip.readUInt16LE(central+28),l=pdfZip.readUInt32LE(central+42),name=new TextDecoder('utf-8',{fatal:true}).decode(pdfZip.subarray(central+46,central+46+n)),ln=pdfZip.readUInt16LE(l+26),len=pdfZip.readUInt32LE(l+18)
   assert.equal(pdfZip.readUInt32LE(l),0x04034b50);assert.equal(pdfZip.readUInt16LE(l+6),0x800);assert.equal(pdfZip.readUInt32LE(l+14),pdfZip.readUInt32LE(central+16));assert.equal(n,ln)
   const bytes=pdfZip.subarray(l+30+n,l+30+n+len);assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert.ok(bytes.subarray(-16).toString().includes('%%EOF'))
   const doc=await PDFDocument.load(bytes);const pages=doc.getPageCount();const links=doc.getPages().map(p=>p.node.Annots()?.asArray().map(ref=>{const ann=doc.context.lookup(ref,PDFDict),action=ann.lookup(PDFName.of('A'),PDFDict),rect=ann.lookup(PDFName.of('Rect'),PDFArray).asArray().map(x=>Number(x.toString()));assert.equal(ann.lookup(PDFName.of('Subtype'),PDFName).toString(),'/Link');assert.equal(action.lookup(PDFName.of('S'),PDFName).toString(),'/URI');assert.ok(rect[0]>=0&&rect[1]>=0&&rect[2]>rect[0]&&rect[3]>rect[1]&&rect[2]<=p.getWidth()&&rect[3]<=p.getHeight());return action.lookup(PDFName.of('URI'),PDFHexString).decodeText()})??[])
   if(i===0)assert.deepEqual(links.flat(),['https://example.invalid/alpha'])
   if(i===2){assert.deepEqual(links[0],['https://example.invalid/part-0']);assert.deepEqual(links.at(-1),['https://example.invalid/part-'+(parts-1)])}
   assert.ok(pages>=1);assert.ok(doc.getPages().every(p=>p.getWidth()>590&&p.getWidth()<600&&(pages>1?p.getHeight()>=840&&p.getHeight()<845:p.getHeight()>=239&&p.getHeight()<845)))
   const images=doc.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image');if(i===0||i===1)assert.ok(doc.getPage(0).getHeight()<650,'Short direct note should not retain a large blank A4 tail');if(i!==1)assert.equal(images.length,0,'No page raster or rasterized linked diagram');else assert.ok(images.length&&images.every(([,o])=>Number(o.dict.get(PDFName.of('Width'))?.toString())===32&&Number(o.dict.get(PDFName.of('Height'))?.toString())===32),'Only the linked authored raster may be embedded')
   let ink=null,lastInk=null
   if(poppler){
    const file=join(temp,'note-'+i+'.pdf'),outbase=join(temp,'render-'+i);await writeFile(file,bytes)
    const info=execFileSync('pdfinfo',[file],{encoding:'utf8'});assert.match(info,new RegExp('Pages:\\s+'+pages+'\\b'))
    const render=async(pageNo)=>{
     const base=outbase+'-'+pageNo;execFileSync('pdftoppm',['-f',String(pageNo),'-l',String(pageNo),'-r','72','-png','-singlefile',file,base])
     return page.evaluate(async b64=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],{type:'image/png'}));try{const c=new OffscreenCanvas(img.width,img.height),ctx=c.getContext('2d');ctx.drawImage(img,0,0,c.width,c.height);const data=ctx.getImageData(0,0,c.width,c.height).data;let dark=0,red=0;for(let j=0;j<data.length;j+=4){if(data[j]<210&&data[j+1]<210&&data[j+2]<210)dark++;if(data[j]>210&&data[j+1]<75&&data[j+2]<100)red++}return {dark,red}}finally{img.close()}},(await readFile(base+'.png')).toString('base64'))
    }
    ink=await render(1);assert.ok(ink.dark>30,name+' PDF blank')
    if(i===1)assert.ok(ink.red>100,'Linked sticky raster absent from real rendered PDF')
    if(pages>1){lastInk=await render(pages);assert.ok(lastInk.dark>30,name+' final PDF page blank')}
    const extracted=execFileSync('pdftotext',['-enc','UTF-8',file,'-'],{encoding:'utf8'}).normalize('NFC').replace(/\s+/g,' ').trim();assert.doesNotMatch(extracted,/\uFFFD|flowchart LR/)
    if(i===0)for(const phrase of [noteTitle,'Unique Alpha தமிழ்','Reference alpha','Flow Alpha','Completion'])assert.ok(extracted.includes(phrase),phrase)
    if(i===1)for(const phrase of [noteTitle,'Unique Beta தமிழ்','Unique Sticky Tamil','Linked raster'])assert.ok(extracted.includes(phrase),phrase)
    if(i===2){const tokens=[...extracted.matchAll(/தமிழ் Study long segment (\d+)/g)].map(x=>Number(x[1]));assert.deepEqual(tokens,Array.from({length:parts},(_,i)=>i),'Extracted PDF long rows exactly once in logical order')}
   }
   pdfMembers.push({name,pages,bytes:len,ink,lastInk});central+=46+n
  }
 }finally{await rm(temp,{recursive:true,force:true})}
 assert.equal(central,endPdf)
 assert.deepEqual(pdfMembers.map(p=>p.name),[noteTitle+'.pdf',noteTitle+' (2).pdf','Long study.pdf'])
 assert.ok(pdfMembers[2].pages>3,'Long note PDF must have readable multiple pages')
 const pdfCaptures=await page.evaluate(()=>window.__notesExportCaptures);assert.ok(pdfCaptures.some(c=>c.title==='Long study'&&Array.isArray(c.paragraphs)&&c.paragraphs.length===parts),'Complete note prepared once, not screenshot sheets')
 console.log('INDIVIDUAL_NOTES_PDF_ZIP_VERIFIED '+JSON.stringify({members:pdfMembers,zipBytes:pdfZip.length,popplerRendering:poppler,sourceParagraphs:parts,offline:true,selectable:true}))
 // Abort after the worker has already completed two notes; the pending
 // third note must not produce a partial archive and the worker must close.
 const extraDownloads=[];const recordDownload=d=>extraDownloads.push(d.suggestedFilename());page.on('download',recordDownload)
 await chooseNotesExport(page,win,'individual','pdf')
 await page.waitForFunction(()=>[...document.querySelectorAll('.window.active [role=status]')].some(e=>e.textContent==='Preparing note 3 of 3…'))
 assert.ok(pdfWorkers.length>=5&&pdfWorkers.length<=6,'Completed first two notes before cancelling third')
 await btn(win,'Cancel export').click();await page.waitForFunction(()=>[...document.querySelectorAll('.window.active [role=status]')].some(e=>e.textContent==='Export cancelled.'))
 for(let i=0;i<100&&pdfWorkers.some(w=>!w.closed);i++)await new Promise(ok=>setTimeout(ok,20))
 assert.ok(pdfWorkers.every(w=>w.closed),'Cancelled PDF export must terminate all workers')
 await page.waitForTimeout(500);assert.deepEqual(extraDownloads,[],'Cancelled work must never download a partial archive');page.off('download',recordDownload)
 assert.ok(await btn(win,'Export').isEnabled())
 console.log('PDF_WORKER_LIFECYCLE_VERIFIED per-note workers closed, cancellation no partial ZIP')
 assert.equal(await (await collectionSearch(win,'Search notes')).inputValue(),'Unique Alpha')
 await (await collectionSearch(win,'Search notes')).fill('');await page.waitForFunction(()=>document.querySelectorAll('.window.active .notes-card').length===3)
 await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 await btn(page,'Single Notes.notes — Notes File').dblclick();const single=page.locator('.window.active:not([hidden])[data-entry-id="single"]');await single.waitFor()
 const lone=await members(await downloadZip(single));assert.deepEqual(lone.map(x=>x.name),['Only note.png'])
 assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[])
 console.log('INDIVIDUAL_NOTES_ZIP_VERIFIED '+JSON.stringify({members:out,single:lone,offline:true,sourceParagraphs:parts,zipBytes:zip.length}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}

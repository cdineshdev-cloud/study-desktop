import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Opt-in synthetic practical backup benchmark; never run on a real profile. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,statfs,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir,cpus,totalmem,freemem} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const count=Number(process.env.STUDY_BENCH_IMAGES||8),perImage=Number(process.env.STUDY_BENCH_CARDS_PER_IMAGE||5)
assert.ok(Number.isSafeInteger(count)&&count>=1&&count<=1000,'Invalid image count')
assert.ok(Number.isSafeInteger(perImage)&&perImage>=1&&perImage<=20,'Invalid cards per image')
if(count>32&&process.env.STUDY_BENCH_ALLOW_LARGE!=='YES')throw Error('Large benchmark explicitly disabled. Set STUDY_BENCH_ALLOW_LARGE=YES only on disposable runner.')
const dist=resolve(process.argv[2]||'dist'),reportPath=resolve(process.env.STUDY_BENCH_REPORT||'practical-browser-report.json')
const prefix='/study-desktop/',scratch=await mkdtemp(join(tmpdir(),'study-practical-bench-'))
const pngSizeEstimate=1_005_000,estimatedMedia=count*pngSizeEstimate
const memory=()=>({processRss:process.memoryUsage().rss,totalRam:totalmem(),freeRam:freemem()})
const disk=async()=>{const s=await statfs(scratch);return s.bavail*s.bsize}
const required=estimatedMedia*7+3*1024**3 // source+stage+OPFS+download+temporary copies and 3GiB free reserve.
const traceEnabled=process.env.STUDY_BENCH_PHASE_TRACE!=='0'
const report={schemaVersion:2,status:'started',phaseTraceEnabled:traceEnabled,environment:{platform:process.platform,arch:process.arch,node:process.version,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,runner:process.env.RUNNER_OS||'local',memory:memory()},fixture:{requestedImages:count,cardsPerImage:perImage,dataset:'Deterministic pseudo-random RGB PNGs ~1MB each, Tamil/English structured notes; hard-to-compress synthetic stress, not representative photographic imagery'},requiredFreeDiskBytes:required,availableFreeDiskBytes:await disk(),measurements:{},limitations:['Disposable desktop Chromium profile, not a physical Android/iOS device','Seed bypasses CRUD to isolate bulk backup timing; actual production build UI/worker used for timed backup and restore','Timing excludes fixture generation and independent verification; stage + activation includes app verification and reload, not human typing delay','Single sample, not p50/p95 or guaranteed 10s/30s performance']}
let server,context,page
const ms=t=>Math.round((performance.now()-t)*100)/100,hashFile=async path=>{const h=createHash('sha256');for await(const c of createReadStream(path))h.update(c);return h.digest('hex')}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
const click=async(scope,name)=>button(scope,name).click({timeout:30000})
const active=p=>p.locator('.window.active:not([hidden])')
async function snapshotStorage(){return page.evaluate(async()=>({estimate:await navigator.storage.estimate(),heap:performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize,limit:performance.memory.jsHeapSizeLimit}:null}))}
async function openBackup(){await openDesktopActions(page);await page.getByRole('menuitem',{name:'Backup & Restore',exact:true}).click();const dlg=page.locator('dialog[open]').last();await dlg.getByRole('heading',{name:'Portable Study Desktop backup (.dc)',exact:true}).waitFor();return dlg}
async function usableNote(){
 await button(page,'QA Study Workspace — Folder').dblclick()
 await button(active(page),'QA Topic group 000 — Folder').dblclick()
 await button(active(page),'QA Topic 000 — Folder').dblclick()
 await button(active(page),'QA Note 0000 தமிழ் — Note').dblclick()
 const win=active(page)
 await win.locator('.editor.tiptap').getByText('தமிழ் குறிப்புகள் 0',{exact:false}).waitFor({state:'visible',timeout:60000})
 const image=win.locator('img[alt="qa-image-0000.png"]');await image.waitFor({state:'visible',timeout:60000});await image.evaluate(img=>img.decode());assert.equal(await image.evaluate(img=>img.naturalWidth),576)
}
try{
 if(report.availableFreeDiskBytes<required)throw Error('Insufficient free disk for safe fixture, backup and staged import (need '+required+' bytes)')
 const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.webmanifest':'application/manifest+json'}
 server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;if(req.method!=='GET'||!path.startsWith(prefix)){res.writeHead(404);res.end();return}const leaf=decodeURIComponent(path.slice(prefix.length))||'index.html';if(leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);res.end();return}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':types[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch(e){res.writeHead(e.code==='ENOENT'?404:500);res.end()}})
 await stat(join(dist,'index.html'));await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).once('error',j))
 const url='http://127.0.0.1:'+server.address().port+prefix
 context=await chromium.launchPersistentContext(join(scratch,'profile'),{headless:true,viewport:{width:1280,height:800},acceptDownloads:true,serviceWorkers:'allow',args:['--enable-precise-memory-info']})
 page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(45000)
 const errors=[],workers=[]
 page.on('pageerror',e=>errors.push(e.message));page.on('worker',w=>workers.push(w.url()))
 page.on('request',r=>{const u=new URL(r.url());if(/^https?:/.test(u.protocol)&&!r.url().startsWith(url))errors.push('Unexpected asset path '+r.url())})
 await page.goto(url,{waitUntil:'domcontentloaded'});await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 report.environment.userAgent=await page.evaluate(()=>navigator.userAgent)
 report.storageBefore=await snapshotStorage()
 assert.ok((report.storageBefore.estimate.quota-report.storageBefore.estimate.usage)>=estimatedMedia*5+256*1024**2,'Insufficient origin storage quota for safe staged benchmark')
 // Guard: only seed a newly initialized empty, isolated synthetic profile. Never modify existing user records.
 const seedStart=performance.now()
 const expected=await page.evaluate(async({count,perImage})=>{
  const open=name=>new Promise((resolve,reject)=>{const req=indexedDB.open(name);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onupgradeneeded=()=>{req.transaction.abort();reject(Error('Expected initialized app db missing'))}})
  const names=await indexedDB.databases();if(!names.some(d=>d.name==='study-desktop')||localStorage.getItem('study.desktop.active-library.v1'))throw Error('Unexpected existing library')
  const db=await open('study-desktop')
  const read=(table,method,...args)=>new Promise((resolve,reject)=>{const tx=db.transaction(table,'readonly'),r=tx.objectStore(table)[method](...args);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const write=(rows,assets)=>new Promise((resolve,reject)=>{const tx=db.transaction(['entries','assets'],'readwrite');for(const x of rows)tx.objectStore('entries').add(x);for(const a of assets)tx.objectStore('assets').add(a);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Fixture transaction aborted'))})
  const pad=(n,l=4)=>String(n).padStart(l,'0')
  const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('')
  const digest=async b=>hex(await crypto.subtle.digest('SHA-256',b))
  const crcTable=Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0})
  const chunk=(type,data)=>{const buffer=new Uint8Array(12+data.length),v=new DataView(buffer.buffer);v.setUint32(0,data.length);buffer.set(new TextEncoder().encode(type),4);buffer.set(data,8);let crc=0xffffffff;for(let i=4;i<buffer.length-4;i++)crc=(crc>>>8)^crcTable[(crc^buffer[i])&255];v.setUint32(buffer.length-4,(crc^0xffffffff)>>>0);return buffer}
  const png=async n=>{
   // Standard PNG RGB scanlines with filter=0. Unique, deterministic xorshift bytes.
   const width=576,height=576,raw=new Uint8Array(height*(1+width*3));let x=(0x9e3779b9^Math.imul(n+1,0x85ebca6b))>>>0
   for(let y=0;y<height;y++)for(let j=1;j<=width*3;j++){x^=x<<13;x^=x>>>17;x^=x<<5;raw[y*(width*3+1)+j]=x&255}
   const hdr=new Uint8Array(13),v=new DataView(hdr.buffer);v.setUint32(0,width);v.setUint32(4,height);hdr[8]=8;hdr[9]=2
   const packed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
   return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',packed),chunk('IEND',new Uint8Array())],{type:'image/png'})
  }
  let order=0;const timestamp=1700000000000,entry=(id,parentId,type,name,more={})=>({id,parentId,type,name,updated:timestamp+order,order:order++,...more})
  const topics=['ARP and Ethernet','TCP flow control','Linux permissions','Subnetting','Python functions','SQL transactions','Cryptography basics','Incident response','HTTP headers','Access control']
  const rows=[],hashes=[],entries=[]
  const track=x=>{entries.push(x);return x}
  let mediaBytes=0
  try{
   if(await read('entries','count')!==0||await read('assets','count')!==0)throw Error('Refuse to seed nonempty profile')
   rows.push(track(entry('qa-root','','folder','QA Study Workspace')))
   const groups=Math.ceil(count/50)
   for(let j=0;j<groups;j++){
    const group='qa-group-'+pad(j,3),folder='qa-topic-'+pad(j,3),deck='qa-deck-'+pad(j,3),theme=topics[j%topics.length]
    rows.push(track(entry(group,'qa-root','folder','QA Topic group '+pad(j,3))),track(entry(folder,group,'folder','QA Topic '+pad(j,3))),track(entry(deck,folder,'deck','QA Cards '+theme)),track(entry('qa-concept-'+j,folder,'concept','Concept '+theme,{label:theme,html:'<h2>'+theme+'</h2><p>அடிப்படை விளக்கம் · compare two examples.</p>'})),track(entry('qa-flow-'+j,folder,'flowchart','Flowchart '+theme,{answer:'flowchart TD\n A[Input] --> B{Check}\n B -->|Yes| C[Save]\n B -->|No| D[Review]'})),track(entry('qa-sticky-'+j,folder,'note','Sticky '+theme,{label:'Study Desktop Sticky Note v1',html:'<p>மறக்காதே · review tomorrow</p>',color:'yellow',symbol:'sticky:0:0'})))
   }
   await write(rows,[]);rows.length=0
   for(let start=0;start<count;start+=4){
    const batch=[],assets=[]
    for(let n=start;n<Math.min(start+4,count);n++){
     const i=pad(n),g=Math.floor(n/50),folder='qa-topic-'+pad(g,3),deck='qa-deck-'+pad(g,3),aid='qa-asset-'+i,name='qa-image-'+i+'.png',theme=topics[n%topics.length]
     const blob=await png(n)
     assertImageSize(blob.size)
     const hash=await digest(await blob.arrayBuffer());mediaBytes+=blob.size;hashes.push({id:aid,name,size:blob.size,mime:blob.type,hash})
     assets.push({id:aid,name,blob})
     const body='<h2>'+theme+' · '+n+'</h2><p>தமிழ் குறிப்புகள் '+n+' — Understand the purpose first. Why does the protocol matter?</p><ul><li>Example: observe a request and response.</li><li>பயிற்சி: explain it in your own words.</li></ul><p><strong>Memory trick:</strong> use spaced recall, distinguish cause versus effect.</p><pre><code>example_'+n+' = True</code></pre><figure data-asset="'+aid+'" data-media="image" data-caption="'+name+'"></figure>'
     batch.push(track(entry('qa-note-'+i,folder,'note','QA Note '+i+' தமிழ்',{html:body})))
     for(let k=0;k<perImage;k++)batch.push(track(entry('qa-card-'+i+'-'+k,deck,'card',theme+' கேள்வி '+n+'/'+k,{answer:'Meaning '+k+': '+theme+' · பொருள் சொல்லுங்கள்',trick:'Recall '+n+' and connect one example',html:'<p><strong>Extra:</strong> practice '+k+'; verify explanation.</p>'})))
    }
    await write(batch,assets)
   }
   function assertImageSize(n){if(n<950_000||n>1_050_000)throw Error('Unexpected image size '+n)}
   // One read-only sample decode confirms the generated PNG is a real raster; restore gate decodes again.
   const sample=(await read('assets','get','qa-asset-0000')).blob,bitmap=await createImageBitmap(sample);if(bitmap.width!==576||bitmap.height!==576)throw Error('Invalid PNG fixture');bitmap.close()
   const sorted=entries.sort((a,b)=>a.id.localeCompare(b.id))
   if(new Set(hashes.map(h=>h.hash)).size!==count)throw Error('Duplicate fixture image hash')
   return {entries:sorted,assets:hashes,mediaBytes,counts:{entries:sorted.length,assets:hashes.length,cards:sorted.filter(e=>e.type==='card').length,folders:sorted.filter(e=>e.type==='folder').length,concepts:sorted.filter(e=>e.type==='concept').length,flowcharts:sorted.filter(e=>e.type==='flowchart').length,stickyNotes:sorted.filter(e=>e.label==='Study Desktop Sticky Note v1').length}}
  }finally{db.close()}
 },{count,perImage})
 report.measurements.seedMs=ms(seedStart);report.fixture={...report.fixture,...expected.counts,mediaBytes:expected.mediaBytes,minImageBytes:Math.min(...expected.assets.map(a=>a.size)),maxImageBytes:Math.max(...expected.assets.map(a=>a.size)),uniqueHashes:expected.assets.length}
 assert.equal(expected.assets.length,count)
 if(await disk()<estimatedMedia*5+2*1024**3)throw Error('Disk guard after fixture seed: insufficient capacity for backup and restore')
 await page.reload({waitUntil:'domcontentloaded'});await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await context.setOffline(true)
 report.storageAfterSeed=await snapshotStorage()
 // Canonical logical baseline, not browser quota/indexedDB disk estimate. Read
 // all small record tables from actual isolated active library (no media blobs).
 const rawTables=await page.evaluate(async()=>{
  const dbName=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')?.active.name||'study-desktop'
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(dbName);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected schema creation'))}})
  try{
   const tables=['entries','progress','history','positions','preferences']
   const data=await Promise.all(tables.map(table=>new Promise((resolve,reject)=>{const t=db.transaction(table,'readonly'),r=t.objectStore(table).getAll();r.onsuccess=()=>resolve(r.result.sort((a,b)=>a.id.localeCompare(b.id)));r.onerror=()=>reject(r.error)})))
   return Object.fromEntries(tables.map((t,i)=>[t,data[i]]))
  }finally{db.close()}
 })
 assert.deepEqual(rawTables.entries,expected.entries,'Seeded record fields changed before export')
 const rawAssetMeta=expected.assets.map(({id,name,mime,size})=>({id,name,mime,size}))
 const structured=Buffer.byteLength(JSON.stringify({schema:'study-desktop-v2',tables:rawTables,assets:rawAssetMeta}),'utf8')
 report.rawBaseline={definition:'Raw original media bytes plus canonical UTF-8 JSON of record tables and asset metadata; logical payload, not IDB disk usage',structuredBytes:structured,mediaBytes:expected.mediaBytes,totalBytes:structured+expected.mediaBytes,tableCounts:Object.fromEntries(Object.entries(rawTables).map(([k,v])=>[k,v.length])),assetMetadataCount:rawAssetMeta.length}

 await page.evaluate(({enabled})=>{
  Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true})
  let active='',last=''
  const clock=()=>Math.round(performance.now()*100)/100
  const state={traceEnabled:enabled,operations:{},fallbacks:[],markerObservationIntervalMs:200}
  window.__studyBenchTrace=state
  window.__benchFallback=state.fallbacks
  const stamp=(event,more={})=>{
   const trace=state.operations[active];if(!trace||!enabled)return
   if(trace.events.length<80)trace.events.push({event,elapsedMs:Math.round((clock()-trace.start)*100)/100,...more})
  }
  let markerStopped=false
  async function pollMarker(){
   // Read directory metadata only, not archive contents, every 200ms. Completion
   // observation is bounded by polling/scheduling delay, not authoritative close time.
   while(!markerStopped&&active==='export'){
    try{
     const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('study-desktop-portable-downloads-v1')
     for await(const [name,handle] of dir.entries())if(name.endsWith('.ready.json')){
      let marker
      try{marker=JSON.parse(await (await handle.getFile()).text())}catch{continue}
      if(marker.status!=='complete'||!/^backup-[0-9a-f-]{36}$/.test(marker.id)||name!==marker.id+'.ready.json')continue
      const file=await (await dir.getFileHandle(marker.id+'.sdesk')).getFile()
      if(file.size!==marker.bytes)continue
      stamp('opfs-ready-marker-observed',{bytes:file.size,appMarkerCreatedAtEpochMs:marker.createdAt,appMarkerCreatedAtFromClickMs:marker.createdAt-state.operations.export.clickEpochMs})
      return
     }
    }catch{/* Directory does not exist until export starts; no write or cleanup. */}
    await new Promise(resolve=>setTimeout(resolve,state.markerObservationIntervalMs))
   }
  }
  document.addEventListener('click',event=>{
   const button=event.target instanceof Element?event.target.closest('button[aria-label]'):null
   const label=button?.getAttribute('aria-label')
   const operation={'Export Study Desktop backup':'export','Import Study Desktop backup':'import','Replace with verified backup':'activate'}[label]
   if(!operation)return
   active=operation;last='';state.operations[operation]={start:clock(),clickEpochMs:Date.now(),events:[]}
   stamp('trusted-ui-click',{trusted:event.isTrusted})
   if(operation==='export'&&enabled){markerStopped=false;void pollMarker()}
   else markerStopped=true
  },true)
  const check=()=>{
   for(const el of document.querySelectorAll('dialog[open] [role=status]')){
    const text=el.querySelector('p')?.textContent||el.textContent||''
    if(/Compatibility (compression|decompression)|Writing backup.*compatibility compression|Writing backup \(compatibility mode\)|Verifying and staging \(compatibility mode\)/i.test(text)&&state.fallbacks.length<20&&!state.fallbacks.includes(text))state.fallbacks.push(text)
    if(enabled&&/^(Preparing|Reading|Checking|Writing|Verifying|Sealing|Activating|Finalizing|Finishing|Offering|Temporary backup prepared|Backup prepared)/.test(text)&&text!==last){last=text;stamp('app-visible-phase',{phase:text.slice(0,300)})}
   }
   if(active==='import'&&enabled&&!state.operations.import.events.some(e=>e.event==='backup-verified-visible')&&[...document.querySelectorAll('dialog[open] strong')].some(el=>el.textContent==='Backup verified.'))stamp('backup-verified-visible')
  }
  new MutationObserver(check).observe(document.body,{subtree:true,childList:true,characterData:true})
  window.__studyBenchStopMarker=()=>{markerStopped=true}
 },{enabled:traceEnabled})
 const dlg=await openBackup()
 const workerStart=workers.length,exportStart=performance.now(),downloadWait=page.waitForEvent('download',{timeout:15*60_000}).then(download=>{report.measurements.downloadEventMs=ms(exportStart);return download})
 await click(dlg,'Export Study Desktop backup')
 const download=await downloadWait;assert.equal(await download.failure(),null)
 report.measurements.downloadCompletedMs=ms(exportStart)
 const downloadPath=await download.path()
 report.measurements.downloadPathAvailableMs=ms(exportStart)
 await dlg.getByText(/Temporary backup prepared\. Download offered/).waitFor({state:'visible',timeout:15*60_000})
 report.measurements.exportMs=ms(exportStart) // unchanged click-to-completed download + success UI gate
 report.measurements.downloadTransferAfterEventMs=Math.round((report.measurements.downloadCompletedMs-report.measurements.downloadEventMs)*100)/100
 const archive=await stat(downloadPath);report.archive={bytes:archive.size,sha256:await hashFile(downloadPath)}
 report.archive.rawBaselineSavingsBytes=report.rawBaseline.totalBytes-archive.size
 report.archive.rawBaselineSavingsPercent=Math.round((1-archive.size/report.rawBaseline.totalBytes)*1e6)/1e4

 assert.ok(workers.slice(workerStart).some(u=>u.endsWith('/backup-worker.js')),'No browser backup worker observed during export')
 const opfs=await page.evaluate(async()=>{const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('study-desktop-portable-downloads-v1'),matches=[];for await(const [n,h]of dir.entries())if(n.endsWith('.ready.json')){const marker=JSON.parse(await(await h.getFile()).text());if(!/^backup-[0-9a-f-]{36}$/.test(marker.id)||n!==marker.id+'.ready.json')throw Error('Unexpected OPFS marker identity');const f=await(await dir.getFileHandle(marker.id+'.sdesk')).getFile();matches.push({marker,bytes:f.size,observedFromExportClickMs:Math.round((performance.now()-window.__studyBenchTrace.operations.export.start)*100)/100})}return matches})
 assert.equal(opfs.length,1);assert.equal(opfs[0].marker.status,'complete');assert.equal(opfs[0].bytes,archive.size)
 report.phases=await page.evaluate(()=>window.__studyBenchTrace)
 assert.ok(report.phases.operations.export,'Export trusted click instrumentation missing')
 report.phases.exportMarker={appCreatedAtEpochMs:opfs[0].marker.createdAt,appCreatedAtFromClickMs:opfs[0].marker.createdAt-report.phases.operations.export.clickEpochMs,markerBytes:opfs[0].bytes,postGateReadElapsedMs:opfs[0].observedFromExportClickMs,firstPolledObservation:report.phases.operations.export.events.find(e=>e.event==='opfs-ready-marker-observed')||null,observation:'Marker timestamp is taken before final marker write/close; poll observes complete marker later, not exact application completion; post-gate read is always recorded and may occur after download/checksum verification.'}
 await page.evaluate(()=>window.__studyBenchStopMarker())
 report.storageAfterExport=await snapshotStorage()
 if(await disk()<estimatedMedia*3+2*1024**3)throw Error('Disk guard before import: insufficient capacity for named download copy and staged library')
 const namedPath=join(scratch,'benchmark.dc'),copyStart=performance.now()
 await download.saveAs(namedPath);report.measurements.namedDownloadCopyMs=ms(copyStart) // test harness only; not part of export/import timing.
 assert.equal((await stat(namedPath)).size,archive.size)
 if(await disk()<estimatedMedia*2+2*1024**3)throw Error('Disk guard after named download copy')
 // Actual file picker, worker decode, staged verification, explicit user confirmation and activation.
 const importStart=performance.now(),importWorkerStart=workers.length,picker=page.waitForEvent('filechooser').then(chooser=>{report.measurements.importFileChooserEventMs=ms(importStart);return chooser})
 await click(dlg,'Import Study Desktop backup');await(await picker).setFiles(namedPath)
 report.measurements.importFileSelectedMs=ms(importStart)
 await dlg.getByText('Backup verified.',{exact:true}).waitFor({state:'visible',timeout:15*60_000})
 report.measurements.importVerifyMs=ms(importStart)
 const importTrace=await page.evaluate(()=>window.__studyBenchTrace)
 assert.ok(importTrace.operations.import,'Import trusted click instrumentation missing')
 report.phases.operations.import=importTrace.operations.import;report.phases.fallbacks=importTrace.fallbacks
 assert.ok(workers.slice(importWorkerStart).some(u=>u.endsWith('/backup-worker.js')),'No browser backup worker observed during import')
 assert.deepEqual(await page.evaluate(()=>window.__benchFallback),[],'Backup worker switched to compatibility compression')
 const confirmation=dlg.getByRole('textbox',{name:'Confirm verified backup replacement',exact:true})
 assert.equal(await button(dlg,'Replace with verified backup').isEnabled(),false);await confirmation.fill('REPLACE')
 const activationStart=performance.now(),navigation=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame(),timeout:15*60_000}).then(frame=>{report.measurements.activationNavigationCommitMs=ms(activationStart);return frame})
 await click(dlg,'Replace with verified backup');await navigation;await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 report.measurements.activateAndReloadMs=ms(activationStart)
 report.phases.activation={navigationCommitMs:report.measurements.activationNavigationCommitMs,firstDesktopVisibleMs:report.measurements.activateAndReloadMs,clock:'Node monotonic elapsed from verified activation click'}
 report.measurements.importVerifyPlusReloadMs=Math.round((report.measurements.importVerifyMs+report.measurements.activateAndReloadMs)*100)/100
 await usableNote()
 report.measurements.firstRestoredNoteUsableMs=ms(activationStart)
 report.phases.activation.firstRestoredNoteAndImageUsableMs=report.measurements.firstRestoredNoteUsableMs
 report.measurements.importVerifyPlusFirstUsableMs=Math.round((report.measurements.importVerifyMs+report.measurements.firstRestoredNoteUsableMs)*100)/100
 report.storageAfterImport=await snapshotStorage()
 const integrityStart=performance.now()
 const actual=await page.evaluate(async({ids})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null');if(!pointer||pointer.active.name==='study-desktop')throw Error('No verified replacement active')
  if(!pointer.retained.some(r=>r.name==='study-desktop'))throw Error('Previous library missing from retained references')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer.active.name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected schema creation'))}})
  const read=(table,method,...args)=>new Promise((resolve,reject)=>{const tx=db.transaction(table,'readonly'),r=tx.objectStore(table)[method](...args);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('')
  try{
   const entries=(await read('entries','getAll')).sort((a,b)=>a.id.localeCompare(b.id)),assets=[]
   if(await read('assets','count')!==ids.length)throw Error('Restored asset count mismatch')
   // One blob at a time: never getAll assets or construct a giant archive buffer.
   for(const id of ids){const a=await read('assets','get',id);if(!a)throw Error('Missing restored asset '+id);assets.push({id:a.id,name:a.name,size:a.blob.size,mime:a.blob.type,hash:hex(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer()))})}
   const known=new Set(entries.map(e=>e.id)),assetIds=new Set(assets.map(a=>a.id))
   for(const e of entries){if(e.parentId&&!known.has(e.parentId))throw Error('Orphan entry '+e.id);if(e.html){const t=document.createElement('template');t.innerHTML=e.html;for(const f of t.content.querySelectorAll('figure[data-asset]'))if(!assetIds.has(f.dataset.asset))throw Error('Orphan attachment reference '+e.id)}}
   return {entries,assets}
  }finally{db.close()}
 },{ids:expected.assets.map(a=>a.id)})
 assert.deepEqual(actual.entries,expected.entries);assert.deepEqual(actual.assets,expected.assets);assert.deepEqual(errors,[])
 report.measurements.independentIntegrityMs=ms(integrityStart)
 report.integrity={allRecordFieldsExact:true,allImageHashesExact:true,allRelationshipsExact:true,previousLibraryRetained:true,firstRestoredNoteAndImageUsable:true}
 report.budget={export10s:report.measurements.exportMs<=10000,import30s:report.measurements.importVerifyPlusFirstUsableMs<=30000,full1000ImageTarget:count===1000,claim:'Only observed runner and dataset, not phone guarantee'}
 report.measurements.exportMBps=Math.round(expected.mediaBytes/(report.measurements.exportMs/1000)/1e6*100)/100
 report.measurements.importMBps=Math.round(expected.mediaBytes/(report.measurements.importVerifyPlusFirstUsableMs/1000)/1e6*100)/100
 report.status='completed';console.log('PRACTICAL_BENCH_RESULT '+JSON.stringify(report))
 if(count===1000&&(!report.budget.export10s||!report.budget.import30s))console.log('USER TARGET NOT MET in this run; do not claim pass')
}catch(e){if(page&&!page.isClosed())try{const trace=await page.evaluate(()=>window.__studyBenchTrace);if(trace)report.partialPhaseTrace=trace}catch{};report.status='failed';report.error=e.stack||String(e);console.error(report.error);process.exitCode=1}
finally{
 report.diskBeforeCleanup=await disk().catch(()=>null);report.memoryEnd=memory()
 if(context)await context.close().catch(()=>{})
 if(server?.listening)await new Promise(r=>server.close(r))
 await rm(scratch,{recursive:true,force:true});await writeFile(reportPath,JSON.stringify(report,null,2)+'\n')
 console.log('Report '+reportPath+'; synthetic profile and downloads removed')
}

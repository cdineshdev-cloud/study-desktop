import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Opt-in synthetic text-only backup benchmark; never run on a real profile. */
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
const count=10000,perGroup=100
assert.equal(count%perGroup,0)
const dist=resolve(process.argv[2]||'dist'),reportPath=resolve(process.env.STUDY_BENCH_REPORT||'text-heavy-browser-report.json')
const prefix='/study-desktop/',scratch=await mkdtemp(join(tmpdir(),'study-practical-bench-'))
const estimatedMedia=16*1024**2 // conservative logical text payload guard, not measured media
const memory=()=>({processRss:process.memoryUsage().rss,totalRam:totalmem(),freeRam:freemem()})
const disk=async()=>{const s=await statfs(scratch);return s.bavail*s.bsize}
const required=estimatedMedia*7+3*1024**3 // source+stage+OPFS+download+temporary copies and 3GiB free reserve.
const traceEnabled=process.env.STUDY_BENCH_PHASE_TRACE!=='0'
const report={schemaVersion:2,status:'started',phaseTraceEnabled:traceEnabled,environment:{platform:process.platform,arch:process.arch,node:process.version,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,runner:process.env.RUNNER_OS||'local',memory:memory()},fixture:{requestedTextItems:count,dataset:'Deterministic bilingual synthetic topic notes and terms with varied scenario values, formatting and distinct IDs; no images; not real study data or random padding'},requiredFreeDiskBytes:required,availableFreeDiskBytes:await disk(),measurements:{},limitations:['Disposable desktop Chromium profile, not a physical Android/iOS device','Seed bypasses CRUD to isolate bulk backup timing; actual production build UI/worker used for timed backup and restore','Timing excludes fixture generation and independent verification; stage + activation includes app verification and reload, not human typing delay','Single sample, not p50/p95 or guaranteed 10s/30s performance']}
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
 await button(active(page),'QA Note 0000 தமிழ் — Note').dblclick()
 const win=active(page)
 await win.locator('.editor.tiptap').getByText('தமிழ் பயிற்சி 0',{exact:false}).waitFor({state:'visible',timeout:60000})
 assert.ok(await win.locator('.editor.tiptap strong').count(),'Restored rich formatting missing')
 assert.ok(await win.locator('.editor.tiptap pre code').count(),'Restored code formatting missing')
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
 const expected=await page.evaluate(async({count,perGroup})=>{
  const names=await indexedDB.databases();if(!names.some(d=>d.name==='study-desktop')||localStorage.getItem('study.desktop.active-library.v1'))throw Error('Unexpected existing library')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Expected initialized app db missing'))}})
  const read=(table,method,...args)=>new Promise((resolve,reject)=>{const tx=db.transaction(table,'readonly'),r=tx.objectStore(table)[method](...args);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const write=rows=>new Promise((resolve,reject)=>{const tx=db.transaction('entries','readwrite');for(const x of rows)tx.objectStore('entries').add(x);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Fixture transaction aborted'))})
  const topics=[
   ['ARP','IP-to-MAC lookup','IP முகவரிக்கு MAC முகவரி தேடு','Switch lab','Check neighbor cache'],
   ['TCP','Reliable byte stream','நம்பகமான தரவு ஓட்டம்','Packet capture','Check sequence and acknowledgement'],
   ['DNS','Resolve names to records','பெயரை முகவரியாக மாற்று','Resolver lab','Compare A and AAAA records'],
   ['CIDR','Network prefix partition','வலையமைப்பைப் பிரி','Subnet exercise','Calculate host range'],
   ['Linux ACL','Granular permission rules','அணுகல் அனுமதிகள்','File access lab','Inspect user and group rights'],
   ['SQL','Atomic transaction','தரவுத்தள பரிவர்த்தனை','Rollback lab','Compare before and after rows'],
   ['Python','Function inputs and outputs','செயல்பாட்டின் உள்ளீடு வெளியீடு','Unit test lab','Test boundary values'],
   ['TLS','Authenticated encrypted channel','பாதுகாப்பான இணைப்பு','Certificate lab','Check hostname validity'],
   ['HTTP','Request and response semantics','கோரிக்கை மற்றும் பதில்','Web API lab','Compare response status'],
   ['Incident response','Evidence and containment','ஆதாரம் மற்றும் கட்டுப்பாடு','Incident exercise','Record facts before action'],
   ['Hashing','Fixed-length digest','நிலையான சுருக்க அடையாளம்','Integrity lab','Compare known digest'],
   ['Access control','Least privilege assignment','குறைந்தபட்ச அனுமதி','Role exercise','Compare allowed and denied actions'],
   ['Firewall','Traffic policy enforcement','போக்குவரத்து விதி','Network lab','Review allowed connections'],
   ['Logging','Structured event evidence','நிகழ்வு பதிவுகள்','Log analysis','Correlate timestamp and event'],
   ['Authentication','Verify identity','அடையாளத்தை உறுதி செய்','Login exercise','Distinguish identity and access'],
   ['Encryption','Protect readable data','தகவலை மறைகுறியாக்கு','Local file lab','Verify authorized decryption'],
   ['Memory','Manage process allocation','நினைவக ஒதுக்கீடு','Process lab','Observe allocation and cleanup'],
   ['Backups','Verified restoration','சரிபார்க்கப்பட்ட மீட்பு','Recovery exercise','Compare original and restored records'],
   ['Testing','Check expected behavior','எதிர்பார்த்த செயல்பாடு சோதனை','Regression lab','Compare expected and actual'],
   ['Accessibility','Reachable controls','அனைவரும் பயன்படுத்தக்கூடிய கட்டுப்பாடு','Keyboard exercise','Verify focus and logical order']
  ]
  const scenarios=['baseline','boundary','validation','comparison','recovery','inspection','diagnosis','review','verification','practice']
  const pad=(n,l=4)=>String(n).padStart(l,'0')
  let order=0;const timestamp=1700000000000,entry=(id,parentId,type,name,more={})=>({id,parentId,type,name,updated:timestamp+order,order:order++,...more})
  const entries=[],track=x=>(entries.push(x),x)
  try{
   if(await read('entries','count')!==0||await read('assets','count')!==0)throw Error('Refuse to seed nonempty profile')
   await write([track(entry('qa-root','','folder','QA Study Workspace'))])
   for(let g=0;g<count/perGroup;g++){
    const grp='qa-group-'+pad(g,3),deck='qa-deck-'+pad(g,3),notes='qa-notes-'+pad(g,3)
    const rows=[track(entry(grp,'qa-root','folder','QA Topic group '+pad(g,3))),track(entry(deck,grp,'deck','QA Terms '+pad(g,3))),track(entry(notes,grp,'notes','QA Notes '+pad(g,3)))]
    for(let k=0;k<perGroup/2;k++){
     const n=g*(perGroup/2)+k,i=pad(n),[topic,definition,tamil,lab,check]=topics[n%topics.length],scenario=scenarios[Math.floor(n/topics.length)%scenarios.length],first=10+(n%31),second=first+1+n%17
     const html='<h2>'+topic+' · '+scenario+'</h2><p>தமிழ் பயிற்சி '+n+' — '+tamil+'. '+definition+'.</p><ul><li>'+lab+': compare sample '+first+' and '+second+'.</li><li>'+check+'.</li></ul><p><strong>Memory cue:</strong> explain the difference before choosing a result.</p><pre><code>sample_a = '+first+'\nsample_b = '+second+'</code></pre><table><tbody><tr><th>Case</th><th>Value</th></tr><tr><td>A</td><td>'+first+'</td></tr><tr><td>B</td><td>'+second+'</td></tr></tbody></table>'
     rows.push(track(entry('qa-note-'+i,n===0?grp:notes,'note','QA Note '+i+' தமிழ்',{html})))
     rows.push(track(entry('qa-card-'+i,deck,'card',topic+' · '+scenario+' '+i,{answer:definition+' — '+tamil,trick:lab+': '+check,html:'<p><strong>Practice:</strong> compare sample '+first+' and '+second+'; '+check+'.</p>'})))
    }
    await write(rows)
   }
   const sorted=entries.sort((a,b)=>a.id.localeCompare(b.id))
   return {entries:sorted,assets:[],mediaBytes:0,counts:{entries:sorted.length,notes:sorted.filter(x=>x.type==='note').length,cards:sorted.filter(x=>x.type==='card').length,folders:sorted.filter(x=>x.type==='folder').length,collections:sorted.filter(x=>x.type==='deck'||x.type==='notes').length,assets:0}}
  }finally{db.close()}
 },{count,perGroup})
 report.measurements.seedMs=ms(seedStart);report.fixture={...report.fixture,...expected.counts,mediaBytes:0}
 assert.equal(expected.counts.notes+expected.counts.cards,count)
 assert.equal(expected.assets.length,0)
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
 const hashRows=rows=>createHash('sha256').update(JSON.stringify(rows),'utf8').digest('hex')
 report.fixture.entryManifestSha256=hashRows(expected.entries)
 report.rawBaseline={definition:'Canonical UTF-8 JSON of record tables, no media; logical text payload, not physical IndexedDB disk usage',structuredBytes:structured,mediaBytes:expected.mediaBytes,totalBytes:structured+expected.mediaBytes,tableCounts:Object.fromEntries(Object.entries(rawTables).map(([k,v])=>[k,v.length])),assetMetadataCount:rawAssetMeta.length}

 await page.evaluate(({enabled})=>{
  Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true})
  let active='',last=''
  const clock=()=>Math.round(performance.now()*100)/100
  const state={traceEnabled:enabled,operations:{},fallbacks:[],markerObservationIntervalMs:200,responsiveness:{supported:PerformanceObserver.supportedEntryTypes??[],operations:{},overflow:false}}
 // Synthetic timed UI diagnostics only; no geometry/layout reads.
 const perfObservers=[];const perfRecord=(type,entries)=>{for(const e of entries){const operation=Object.keys(state.operations).find(k=>{const x=state.operations[k];return e.startTime+e.duration>x.start&&e.startTime<(x.end??Infinity)});if(!operation)continue;const entry=state.responsiveness.operations[operation]??={longTasks:[],loafs:[]},list=type==='longtask'?entry.longTasks:entry.loafs;if(list.length>=500){state.responsiveness.overflow=true;continue}list.push({startMs:Math.round((e.startTime-state.operations[operation].start)*100)/100,durationMs:e.duration,blockingMs:e.blockingDuration??null})}}
 for(const type of ['longtask','long-animation-frame'])if(state.responsiveness.supported.includes(type)){const observer=new PerformanceObserver(list=>perfRecord(type,list.getEntries()));observer.observe({type,buffered:false});perfObservers.push({type,observer})}
 window.__studyBenchPerfEnd=operation=>{if(state.operations[operation]&&state.operations[operation].end===undefined)state.operations[operation].end=clock();for(const {type,observer} of perfObservers)perfRecord(type,observer.takeRecords())}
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
 report.measurements.exportMs=ms(exportStart)
 await page.evaluate(async()=>{window.__studyBenchPerfEnd('export');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));window.__studyBenchPerfEnd('export')})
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
 await page.evaluate(async()=>{window.__studyBenchPerfEnd('import');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));window.__studyBenchPerfEnd('import')})
 const importTrace=await page.evaluate(()=>window.__studyBenchTrace)
 assert.ok(importTrace.operations.import,'Import trusted click instrumentation missing')
 report.phases.operations.import=importTrace.operations.import;report.phases.fallbacks=importTrace.fallbacks
 report.responsiveness={...importTrace.responsiveness,scope:'Observed timed export/download and import verification document; activation new-document interval reported separately, no physical device or universal smoothness guarantee'}
 assert.ok(workers.slice(importWorkerStart).some(u=>u.endsWith('/backup-worker.js')),'No browser backup worker observed during import')
 assert.deepEqual(await page.evaluate(()=>window.__benchFallback),[],'Backup worker switched to compatibility compression')
 await context.addInitScript(()=>{const perf={supported:PerformanceObserver.supportedEntryTypes??[],longTasks:[],loafs:[],overflow:false};window.__studyActivationPerf=perf;const observers=[];const record=(type,entries)=>{const list=type==='longtask'?perf.longTasks:perf.loafs;for(const e of entries){if(list.length>=500){perf.overflow=true;break}list.push({startMs:e.startTime,durationMs:e.duration,blockingMs:e.blockingDuration??null})}};for(const type of ['longtask','long-animation-frame'])if(perf.supported.includes(type)){const observer=new PerformanceObserver(list=>record(type,list.getEntries()));observer.observe({type,buffered:true});observers.push({type,observer})}window.__studyActivationPerfEnd=()=>{for(const {type,observer} of observers){record(type,observer.takeRecords());observer.disconnect()}return perf}})
 const confirmation=dlg.getByRole('textbox',{name:'Confirm verified backup replacement',exact:true})
 assert.equal(await button(dlg,'Replace with verified backup').isEnabled(),false);await confirmation.fill('REPLACE')
 const activationStart=performance.now(),navigation=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame(),timeout:15*60_000}).then(frame=>{report.measurements.activationNavigationCommitMs=ms(activationStart);return frame})
 await click(dlg,'Replace with verified backup');await navigation;await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 report.measurements.activateAndReloadMs=ms(activationStart)
 report.phases.activation={navigationCommitMs:report.measurements.activationNavigationCommitMs,firstDesktopVisibleMs:report.measurements.activateAndReloadMs,clock:'Node monotonic elapsed from verified activation click'}
 report.measurements.importVerifyPlusReloadMs=Math.round((report.measurements.importVerifyMs+report.measurements.activateAndReloadMs)*100)/100
 await usableNote()
 report.measurements.firstRestoredNoteUsableMs=ms(activationStart)
 report.responsiveness.activationNewDocument=await page.evaluate(async()=>{const end=performance.now();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const perf=window.__studyActivationPerfEnd?.();if(!perf)return {supported:[],scope:'unavailable'};return {...perf,longTasks:perf.longTasks.filter(e=>e.startMs<end),loafs:perf.loafs.filter(e=>e.startMs<end),firstUsableDocumentMs:end,scope:'New document navigation through first restored usable note; excludes old document before navigation'}})
 report.phases.activation.firstRestoredNoteUsableMs=report.measurements.firstRestoredNoteUsableMs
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
 assert.equal(hashRows(actual.entries),report.fixture.entryManifestSha256)
 report.integrity={allRecordFieldsExact:true,noAssetsExpectedOrRestored:true,allRelationshipsExact:true,previousLibraryRetained:true,firstRestoredNoteUsable:true,recordManifestSha256:hashRows(actual.entries)}
 report.budget={export10s:report.measurements.exportMs<=10000,import30s:report.measurements.importVerifyPlusFirstUsableMs<=30000,full10000TextItemTarget:expected.counts.notes+expected.counts.cards===10000,claim:'Only observed runner and dataset, not phone guarantee'}
 report.measurements.exportMBps=Math.round(report.rawBaseline.totalBytes/(report.measurements.exportMs/1000)/1e6*100)/100
 report.measurements.importMBps=Math.round(report.rawBaseline.totalBytes/(report.measurements.importVerifyPlusFirstUsableMs/1000)/1e6*100)/100
 report.status='completed';console.log('TEXT_HEAVY_BENCH_RESULT '+JSON.stringify(report))
 if((!report.budget.export10s||!report.budget.import30s))console.log('USER TARGET NOT MET in this run; do not claim pass')
}catch(e){if(page&&!page.isClosed())try{const trace=await page.evaluate(()=>window.__studyBenchTrace);if(trace)report.partialPhaseTrace=trace}catch{};report.status='failed';report.error=e.stack||String(e);console.error(report.error);process.exitCode=1}
finally{
 report.diskBeforeCleanup=await disk().catch(()=>null);report.memoryEnd=memory()
 if(context)await context.close().catch(()=>{})
 if(server?.listening)await new Promise(r=>server.close(r))
 await rm(scratch,{recursive:true,force:true});await writeFile(reportPath,JSON.stringify(report,null,2)+'\n')
 console.log('Report '+reportPath+'; synthetic profile and downloads removed')
}

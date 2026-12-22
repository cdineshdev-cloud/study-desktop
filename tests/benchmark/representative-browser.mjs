/** Opt-in realistic synthetic smart-WebP ingestion + practical backup benchmark; never run on a real profile. */
import assert from 'node:assert/strict'
import {captureOwnedBrowser,closeOwnedCrashedBrowser} from './owned-browser-cleanup.mjs'
import {createServer} from 'node:http'
import {readFile,stat,statfs,mkdtemp,rm,writeFile,readdir} from 'node:fs/promises'
import {tmpdir,cpus,totalmem,freemem} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const count=Number(process.env.STUDY_BENCH_IMAGES||8),perImage=Number(process.env.STUDY_BENCH_CARDS_PER_IMAGE||5)
const intentionalCrashMode=process.env.STUDY_BENCH_INJECT_IMPORT_CRASH==='YES'
if(intentionalCrashMode&&count!==12)throw Error('Intentional renderer crash testing is allowed only on the disposable 12-image smoke fixture')
assert.ok(Number.isSafeInteger(count)&&count>=1&&count<=1000,'Invalid image count')
assert.ok(Number.isSafeInteger(perImage)&&perImage>=1&&perImage<=20,'Invalid cards per image')
if(count>32&&process.env.STUDY_BENCH_ALLOW_LARGE!=='YES')throw Error('Large benchmark explicitly disabled. Set STUDY_BENCH_ALLOW_LARGE=YES only on disposable runner.')
const dist=resolve(process.argv[2]||'dist'),reportPath=resolve(process.env.STUDY_BENCH_REPORT||'representative-webp-report.json')
const prefix='/study-desktop/',scratch=await mkdtemp(join(tmpdir(),'study-practical-bench-'))
const pngSizeEstimate=1_050_000,estimatedMedia=count*pngSizeEstimate
const memory=()=>({processRss:process.memoryUsage().rss,totalRam:totalmem(),freeRam:freemem()})
const disk=async()=>{const s=await statfs(scratch);return s.bavail*s.bsize}
const required=estimatedMedia*7+3*1024**3 // source+stage+OPFS+download+temporary copies and 3GiB free reserve.
const traceEnabled=process.env.STUDY_BENCH_PHASE_TRACE!=='0'
const restartAfterIngest=process.env.STUDY_BENCH_RESTART_AFTER_INGEST==='YES'
const report={schemaVersion:4,benchmarkPurpose:intentionalCrashMode?'intentional-pre-activation-renderer-crash-recovery-test':'ordinary-representative-performance-and-integrity',runMode:restartAfterIngest?'cold-process-restart-after-ingest':'continuous-ingest-and-backup',status:'started',phaseTraceEnabled:traceEnabled,environment:{platform:process.platform,arch:process.arch,node:process.version,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,runner:process.env.RUNNER_OS||'local',memory:memory()},fixture:{requestedImages:count,cardsPerImage:perImage,dataset:'Distinct deterministic structured learning screenshots/diagrams, textured scanned PNG study notes and JPEG whiteboards; original files up to ~1MB, actual pinned browser optimizer worker selects verified smaller output or retains original; synthetic realism not user photography'},requiredFreeDiskBytes:required,availableFreeDiskBytes:await disk(),measurements:{},limitations:['Disposable desktop Chromium profile, not a physical Android/iOS device','Seed bypasses CRUD to isolate bulk backup timing; actual production build UI/worker used for timed backup and restore','Timing excludes separate original generation, actual ingestion optimization and independent verification; stage + activation includes app verification and reload, not human typing delay','Single sample, not p50/p95 or guaranteed 10s/30s performance; only original vs selected stored media bytes, optimized PNG/JPEG no longer have original file hash']}
let server,context,page,cdp,timer,diagnosticPhase='initial',sampling=false,heapTimedOut=false
let benchmarkUrl,launchProfileFn,expectedFixture,originalBeforeImport,activationStarted=false,ownedBrowser
const profilePath=join(scratch,'profile'),diagnostics={samples:[],peakChromiumRssBytes:0,peakRendererRssBytes:0,peakV8BackingStorageBytes:0,crashes:[],visiblePhaseEvents:[],notes:'RSS sum can double-count shared pages; cgroup paths may be unavailable. Periodic sampling is diagnostic and included in wall-clock timings.'}
report.memoryDiagnostics=diagnostics
const textOrNull=async p=>{try{return (await readFile(p,'utf8')).trim()}catch{return null}}
async function procSnapshot(){
 if(process.platform!=='linux')return null
 const rows=[]
 for(const name of await readdir('/proc').catch(()=>[]))if(/^\d+$/.test(name)){
  const status=await textOrNull('/proc/'+name+'/status');if(!status)continue
  const field=k=>status.match(new RegExp('^'+k+':\\s*(\\d+)','m'))?.[1]
  const procName=status.match(/^Name:\s*(.*)$/m)?.[1]||''
  const cmd=/chrome|chromium|headless/i.test(procName)?await textOrNull('/proc/'+name+'/cmdline'):null
  const type=cmd?.match(/--type=([^\x00 ]+)/)?.[1]||'browser'
  rows.push({pid:Number(name),ppid:Number(field('PPid')),rssBytes:Number(field('VmRSS')||0)*1024,anonBytes:Number(field('RssAnon')||0)*1024,hwmBytes:Number(field('VmHWM')||0)*1024,type,root:!!cmd?.includes('--user-data-dir='+profilePath)})
 }
 const pids=new Set(rows.filter(r=>r.root).map(r=>r.pid))
 for(let changed=true;changed;){changed=false;for(const r of rows)if(pids.has(r.ppid)&&!pids.has(r.pid)){pids.add(r.pid);changed=true}}
 const children=rows.filter(r=>pids.has(r.pid)).map(({root,...r})=>r)
 return {processCount:children.length,chromiumRssBytes:children.reduce((n,r)=>n+r.rssBytes,0),rendererRssBytes:children.filter(r=>r.type==='renderer').reduce((n,r)=>n+r.rssBytes,0),children}
}
async function cgroupSnapshot(){
 const cg=await textOrNull('/proc/self/cgroup'),path=cg?.split('\n').find(s=>s.startsWith('0::'))?.slice(3)
 const candidates=path?['/sys/fs/cgroup'+path,'/sys/fs/cgroup']:['/sys/fs/cgroup']
 for(const base of candidates){
  const current=await textOrNull(base+'/memory.current');if(current!==null)return {currentBytes:Number(current),limit:await textOrNull(base+'/memory.max'),events:await textOrNull(base+'/memory.events')}
 }
 return null
}
async function sampleMemory(label,includeRenderer=true){
 if(sampling)return
 sampling=true
 try{
  const m={label,phase:diagnosticPhase,epochMs:Date.now(),host:memory(),chromium:await procSnapshot(),cgroup:await cgroupSnapshot()}
  if(includeRenderer&&page&&!page.isClosed()&&cdp&&!heapTimedOut)try{
   // V8 backingStorageSize includes external ArrayBuffer backing stores omitted
   // by performance.memory.usedJSHeapSize.
   m.v8=await Promise.race([cdp.send('Runtime.getHeapUsage'),new Promise(resolve=>setTimeout(()=>resolve(null),500))]);if(!m.v8)heapTimedOut=true
  }catch(e){m.v8Error=String(e.message||e).slice(0,180)}
  if(m.chromium){diagnostics.peakChromiumRssBytes=Math.max(diagnostics.peakChromiumRssBytes,m.chromium.chromiumRssBytes);diagnostics.peakRendererRssBytes=Math.max(diagnostics.peakRendererRssBytes,m.chromium.rendererRssBytes)}
  diagnostics.peakV8BackingStorageBytes=Math.max(diagnostics.peakV8BackingStorageBytes,m.v8?.backingStorageSize||0)
  // Preserve early fixture milestones and keep the most recent samples at bounded size.
  diagnostics.samples.push(m);if(diagnostics.samples.length>160)diagnostics.samples.splice(20,1)
 }catch(e){diagnostics.sampleError=String(e.message||e).slice(0,200)}finally{sampling=false}
}
function startSampling(phase){diagnosticPhase=phase;clearInterval(timer);timer=setInterval(()=>void sampleMemory('periodic'),1000);timer.unref?.()}
function stopSampling(){clearInterval(timer);timer=undefined}
/** Audit, never retry, a renderer crash in the synthetic pre-activation import. */
async function auditOriginalAfterImportCrash(){
 const started=performance.now(),deadline=started+120_000
 const recovery={attempted:true,status:'running',originalBenchmarkRemainsFailed:!intentionalCrashMode,interruptedImportRemainsUncompleted:true,intentionalCrashTest:intentionalCrashMode,noImportRetry:true,timeoutMs:120_000,expectedOriginalAssetCount:expectedFixture?.assets.length,expectedOriginalEntryCount:expectedFixture?.entries.length}
 report.crashRecoveryAudit=recovery
 const bounded=async(label,job,limit=120_000)=>{
  const remaining=Math.min(limit,deadline-performance.now())
  if(remaining<=0)throw Error('Recovery audit deadline exceeded before '+label)
  let t
  try{return await Promise.race([job(),new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('Recovery audit timeout: '+label)),remaining)})])}finally{clearTimeout(t)}
 }
 diagnosticPhase='crash-recovery-audit'
 try{
  assert.ok(expectedFixture&&originalBeforeImport&&launchProfileFn&&benchmarkUrl,'Recovery audit prerequisites missing')
  recovery.shutdown={}
  await bounded('close exact isolated crashed Chromium process',()=>closeOwnedCrashedBrowser({owned:ownedBrowser,context,cdp,record:recovery.shutdown}),30000)
  cdp=null;context=null;page=null
  assert.equal(recovery.shutdown.confirmedShutdown,true,'Cannot reopen until isolated browser shutdown confirmed')
  await bounded('launch persisted synthetic profile',()=>launchProfileFn(),30000)
  await bounded('enable offline mode',()=>context.setOffline(true),5000)
  const response=await bounded('offline cached application navigation',()=>page.goto(benchmarkUrl,{waitUntil:'domcontentloaded',timeout:25000}),25000)
  recovery.navigation={status:response?.status(),fromServiceWorker:response?.fromServiceWorker(),elapsedMs:ms(started)}
  recovery.offlineNavigationVerified=response?.status()===200&&response?.fromServiceWorker()===true
  assert.equal(new URL(page.url()).origin,new URL(benchmarkUrl).origin,'Recovery audit must stay on the exact synthetic origin')
  // If cached shell itself reports an error, original IDB data can still be
  // checked on this same origin; never call that an offline desktop pass.
  // A fail-closed recovery UI is meaningful evidence, not permission to select
  // a different library. Still audit the original database read-only if UI
  // does not show the normal desktop.
  try{await bounded('normal desktop ready',()=>button(page,'Create or manage desktop').waitFor({state:'visible',timeout:10000}),11000);recovery.desktopReady=recovery.offlineNavigationVerified;recovery.desktopReadyMs=ms(started)}
  catch(e){recovery.desktopReady=false;recovery.desktopReadyError=String(e.message||e).slice(0,500)}
  const audit=await bounded('read-only exact original assets and staging residue',()=>page.evaluate(async({expectedIds,originalName,priorDbNames,seconds})=>{
   const started=performance.now(),check=()=>{if(performance.now()-started>seconds*1000)throw Error('In-browser read-only audit exceeded deadline')}
   const pointerRaw=localStorage.getItem('study.desktop.active-library.v1'),active=JSON.parse(pointerRaw||'null')?.active.name||'study-desktop'
   const names=(await indexedDB.databases()).map(d=>d.name).filter(Boolean).sort()
   if(!names.includes(originalName))throw Error('Original benchmark database missing after crash')
   const openExisting=name=>new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Audit refuses to create a database'))}})
   const read=(db,table,method,...args)=>new Promise((resolve,reject)=>{const tx=db.transaction(table,'readonly'),r=tx.objectStore(table)[method](...args);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('')
   const original=await openExisting(originalName),assets=[],tableCounts={},staging=[]
   let entries
   try{
    for(const table of ['entries','assets','progress','history','positions','preferences']){check();tableCounts[table]=await read(original,table,'count')}
    entries=(await read(original,'entries','getAll')).sort((a,b)=>a.id.localeCompare(b.id))
    // Bounded one original Blob at a time, no getAll asset payload or copying
    // the complete archive. Compare exact stored bytes by independent SHA.
    for(const id of expectedIds){
     check()
     const a=await read(original,'assets','get',id)
     if(!a){assets.push({id,missing:true});continue}
     assets.push({id:a.id,name:a.name,size:a.blob.size,mime:a.blob.type,hash:hex(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer()))})
    }
   }finally{original.close()}
   // Count and status only. Do not activate, seal, dispose, clear or delete
   // a staging database; it may be evidence of an interrupted transaction.
   for(const name of names.filter(n=>n.startsWith('study-desktop-library-')&&!priorDbNames.includes(n))){
    check();let db
    try{
     db=await openExisting(name)
     const stores=Array.from(db.objectStoreNames),meta=stores.includes('workspaceMeta')?await read(db,'workspaceMeta','get','activation'):null
     const counts={}
     for(const table of ['entries','assets','assetMeta','marks'])if(stores.includes(table))counts[table]=await read(db,table,'count')
     staging.push({name,status:meta?.status||'unknown',counts,verified:meta?.report?.verified===true})
    }catch(e){staging.push({name,error:String(e.message||e).slice(0,220)})}finally{db?.close()}
   }
   return {pointerRaw,active,names,entries,assets,tableCounts,staging}
  },{expectedIds:expectedFixture.assets.map(a=>a.id),originalName:originalBeforeImport.active,priorDbNames:originalBeforeImport.names,seconds:Math.max(1,Math.floor((deadline-performance.now())/1000)-2)}))
  recovery.pointerUnchanged=audit.pointerRaw===originalBeforeImport.pointerRaw
  recovery.activeLibraryUnchanged=audit.active===originalBeforeImport.active
  recovery.originalDatabaseExists=audit.names.includes(originalBeforeImport.active)
  recovery.stagingResidue=audit.staging
  recovery.newDatabaseNames=audit.names.filter(x=>!originalBeforeImport.names.includes(x))
  recovery.originalTableCounts=audit.tableCounts
  recovery.expectedOriginalTableCounts=originalBeforeImport.tableCounts
  recovery.originalEntryCount=audit.entries.length
  recovery.originalAssetCount=audit.assets.length
  const entryById=new Map(expectedFixture.entries.map(e=>[e.id,e])),assetById=new Map(expectedFixture.assets.map(a=>[a.id,a]))
  function equalRecord(actual,expected){return !!expected&&Object.keys(actual).length===Object.keys(expected).length&&Object.keys(expected).every(k=>actual[k]===expected[k])}
  const actualEntryIds=new Set(audit.entries.map(e=>e.id)),actualAssetIds=new Set(audit.assets.map(a=>a.id))
  const entryDiff=[...audit.entries.filter(e=>!equalRecord(e,entryById.get(e.id))).map(e=>e.id),...expectedFixture.entries.filter(e=>!actualEntryIds.has(e.id)).map(e=>e.id)]
  const assetDiff=[...audit.assets.filter(a=>!equalRecord(a,assetById.get(a.id))).map(a=>a.id),...expectedFixture.assets.filter(a=>!actualAssetIds.has(a.id)).map(a=>a.id)]
  recovery.exactOriginalEntries=entryDiff.length===0&&audit.entries.length===expectedFixture.entries.length
  recovery.exactOriginalStoredImageHashes=assetDiff.length===0&&audit.assets.length===expectedFixture.assets.length
  recovery.entryMismatchCount=entryDiff.length;recovery.assetMismatchCount=assetDiff.length
  recovery.entryMismatchSample=entryDiff.slice(0,10);recovery.assetMismatchSample=assetDiff.slice(0,10)
  recovery.exactOriginalTableCounts=Object.keys(originalBeforeImport.tableCounts).every(k=>audit.tableCounts[k]===originalBeforeImport.tableCounts[k])
  recovery.originalStoredDataVerified=recovery.pointerUnchanged&&recovery.activeLibraryUnchanged&&recovery.originalDatabaseExists&&recovery.exactOriginalEntries&&recovery.exactOriginalStoredImageHashes&&recovery.exactOriginalTableCounts
  recovery.status=recovery.originalStoredDataVerified?(recovery.desktopReady?'original-library-and-offline-desktop-verified':'original-data-verified-desktop-needs-attention'):'original-data-integrity-not-verified'
 }catch(e){recovery.status='audit-incomplete';recovery.error=String(e.stack||e).slice(0,3000)}
 finally{recovery.elapsedMs=ms(started);console.log('CRASH_RECOVERY_AUDIT '+JSON.stringify(recovery))}
}

const ms=t=>Math.round((performance.now()-t)*100)/100,hashFile=async path=>{const h=createHash('sha256');for await(const c of createReadStream(path))h.update(c);return h.digest('hex')}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
const click=async(scope,name)=>button(scope,name).click({timeout:30000})
const active=p=>p.locator('.window.active:not([hidden])')
async function snapshotStorage(){return page.evaluate(async()=>({estimate:await navigator.storage.estimate(),heap:performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize,limit:performance.memory.jsHeapSizeLimit}:null}))}
async function openBackup(){await click(page,'Create or manage desktop');await page.getByRole('menuitem',{name:'Backup & Restore',exact:true}).click();const dlg=page.locator('dialog[open]').last();await dlg.getByRole('heading',{name:'Portable Study Desktop backup (.sdesk)',exact:true}).waitFor();return dlg}
async function usableNote(){
 await button(page,'QA Study Workspace — Folder').dblclick()
 await button(active(page),'QA Topic group 000 — Folder').dblclick()
 await button(active(page),'QA Topic 000 — Folder').dblclick()
 await button(active(page),'QA Note 0000 தமிழ் — Note').dblclick()
 const win=active(page)
 await win.locator('.editor.tiptap').getByText('தமிழ் குறிப்புகள் 0',{exact:false}).waitFor({state:'visible',timeout:60000})
 const image=win.locator('img[alt="qa-image-0000.png"]');await image.waitFor({state:'visible',timeout:60000});await image.evaluate(img=>img.decode());assert.equal(await image.evaluate(img=>img.naturalWidth),1280)
}
try{
 if(report.availableFreeDiskBytes<required)throw Error('Insufficient free disk for safe fixture, backup and staged import (need '+required+' bytes)')
 const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.webmanifest':'application/manifest+json'}
 server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;if(req.method!=='GET'||!path.startsWith(prefix)){res.writeHead(404);res.end();return}const leaf=decodeURIComponent(path.slice(prefix.length))||'index.html';if(leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);res.end();return}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':types[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch(e){res.writeHead(e.code==='ENOENT'?404:500);res.end()}})
 await stat(join(dist,'index.html'));await stat(join(dist,'image-optimizer-worker.js'));
 const appRoot=resolve(dist,'..'),encoderSource=await readFile(join(appRoot,'src/image-codecs.ts'),'utf8'),packageSource=JSON.parse(await readFile(join(appRoot,'package.json'),'utf8'))
 assert.ok(/lossless\s*:\s*1/.test(encoderSource)&&/exact\s*:\s*1/.test(encoderSource)&&/quality\s*:\s*60/.test(encoderSource)&&/method\s*:\s*1/.test(encoderSource),'Benchmark requires selected pinned lossless method1 quality60 in build source')
 report.environment.imageEncoder={sourceSha256:createHash('sha256').update(encoderSource).digest('hex'),webpDependency:packageSource.dependencies?.['@jsquash/webp'],lossless:true,exact:true,method:1,qualityEffort:60};
 await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).once('error',j))
 const url='http://127.0.0.1:'+server.address().port+prefix;benchmarkUrl=url
 const errors=[],workers=[]
 async function launchProfile(){
  context=await chromium.launchPersistentContext(profilePath,{headless:true,viewport:{width:1280,height:800},acceptDownloads:true,serviceWorkers:'allow',args:['--enable-precise-memory-info']})
  page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(45000)
  // Capture the exact owner at launch, before any possible renderer crash.
  // If capture is unavailable, ordinary benchmark may continue but controlled
  // injection/recovery refuses unsafe process signalling.
  try{ownedBrowser=await captureOwnedBrowser(scratch,profilePath);diagnostics.ownedBrowserLaunches??=[];diagnostics.ownedBrowserLaunches.push({pid:ownedBrowser.root.pid,startTicks:ownedBrowser.root.startTicks})}
  catch(e){ownedBrowser=null;diagnostics.ownedBrowserCaptureError=String(e.message||e).slice(0,500)}
  page.on('pageerror',e=>errors.push(e.message));page.on('worker',w=>workers.push(w.url()))
  page.on('request',r=>{const u=new URL(r.url());if(/^https?:/.test(u.protocol)&&!r.url().startsWith(url))errors.push('Unexpected asset path '+r.url())})
  page.on('crash',()=>{diagnostics.crashes.push({phase:diagnosticPhase,epochMs:Date.now()});stopSampling();void sampleMemory('renderer-crash',false)})
  heapTimedOut=false;cdp=await context.newCDPSession(page).catch(()=>null)
  await page.exposeBinding('__studyMemoryMilestone',async(_source,label)=>sampleMemory(String(label))).catch(()=>{})
  await page.exposeBinding('__studyPhaseEvent',(_source,phase)=>{if(diagnostics.visiblePhaseEvents.length<120)diagnostics.visiblePhaseEvents.push(phase)}).catch(()=>{})
 }
 launchProfileFn=launchProfile
 await launchProfile()
 await page.goto(url,{waitUntil:'domcontentloaded'});await button(page,'Create or manage desktop').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 report.environment.userAgent=await page.evaluate(()=>navigator.userAgent)
 report.storageBefore=await snapshotStorage()
 await sampleMemory('before-seed')
 assert.ok((report.storageBefore.estimate.quota-report.storageBefore.estimate.usage)>=estimatedMedia*5+256*1024**2,'Insufficient origin storage quota for safe staged benchmark')
 // Guard: only seed a newly initialized empty, isolated synthetic profile. Never modify existing user records.
 diagnosticPhase='seed-ingestion'
 await context.setOffline(true) // Actual image optimizer and backup must work using verified offline shell.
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
  const originalStats=[],decisionGroups={},pixelSamples=[]
  const seedDeadline=performance.now()+15*60_000
  let optimizer=null,serial=0,workerElapsedMs=0,generationElapsedMs=0,sampleVerifyElapsedMs=0
  const stop=()=>{if(optimizer){optimizer.onmessage=null;optimizer.onerror=null;optimizer.onmessageerror=null;optimizer.terminate()}optimizer=null}
  function optimize(blob){
   if(!optimizer)optimizer=new Worker(new URL('image-optimizer-worker.js',location.href),{type:'module',name:'study-representative-image-benchmark'})
   const id=++serial,worker=optimizer
   return new Promise(resolve=>{
    let done=false
    const finish=(result,terminate=false)=>{if(done)return;done=true;clearTimeout(timer);worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;if(terminate)stop();resolve(result)}
    const timer=setTimeout(()=>finish({kind:'keep',reason:'timeout'},true),15000)
    worker.onmessage=e=>{if(e.data?.id===id)finish(e.data.result)}
    worker.onerror=()=>finish({kind:'keep',reason:'codec-unavailable'},true)
    worker.onmessageerror=()=>finish({kind:'keep',reason:'codec-unavailable'},true)
    try{worker.postMessage({id,blob,mime:blob.type})}catch{finish({kind:'keep',reason:'codec-unavailable'},true)}
   })
  }
  const nativePixels=async blob=>{
   const bm=await createImageBitmap(blob,{imageOrientation:'none',premultiplyAlpha:'none',colorSpaceConversion:'none'})
   try{
    const canvas=new OffscreenCanvas(bm.width,bm.height),ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'})
    if(!ctx)throw Error('Canvas unavailable')
    try{ctx.drawImage(bm,0,0);const p=ctx.getImageData(0,0,bm.width,bm.height).data;return {w:bm.width,h:bm.height,rgbaSha:await digest(p)}}finally{canvas.width=1;canvas.height=1}
   }finally{bm.close()}
  }
  // Representative layout mix: 40% screenshot, 30% diagram, 20% textured
  // scanned note, 10% JPEG whiteboard. Note identifiers and geometry vary.
  const makeImage=async n=>{
   const cat=n%10<4?'screenshot':n%10<7?'diagram':n%10<9?'scanned-png':'jpeg-whiteboard'
   const width=cat==='screenshot'||cat==='diagram'?1280:768,height=cat==='screenshot'||cat==='diagram'?800:640
   const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'})
   if(!ctx)throw Error('Canvas unavailable')
   try{
   const topic=['ARP and Ethernet','TCP flow control','Linux permissions','Subnetting','Python functions','SQL transactions','Cryptography basics','Incident response','HTTP headers','Access control'][Math.floor(n/10)%10]
   const fill=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)}
   const text=(str,x,y,size=20,color='#203348',bold=false)=>{ctx.fillStyle=color;ctx.font=(bold?'bold ':'')+size+'px sans-serif';ctx.fillText(str,x,y)}
   const line=(x1,y1,x2,y2,c='#3c668c',w=3)=>{ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()}
   if(cat==='screenshot'){
    fill(0,0,width,height,'#f5f7fb');fill(0,0,width,76,'#14283e');text('Study Workspace',30,46,28,'white',true)
    fill(0,76,238,height-76,'#e6edf5')
    for(let j=0;j<6;j++){if(j===n%6)fill(12,102+j*58,210,42,'#cdddff');text(['Desktop','Notes','Concepts','Flashcards','Diagrams','Review'][j],24,129+j*58,20)}
    text(topic+' · note '+n,278,144,34,'#132638',true);text('Synthetic lesson '+String(n).padStart(4,'0')+' · 2026-12-22',280,185,19)
    for(let j=0;j<5;j++)text(['Definition and purpose','Observe the input, process and response.','Explain the cause using a concrete example.','Practical exercise: compare two outcomes.','Review in your own words.'][j],280,235+j*38,24)
    fill(280,438,930,230,'#172d45');for(let j=0;j<6;j++)text(String(j+1).padStart(2,'0')+'   demo_'+n+'('+j+')   # verify sample output',305,470+j*30,19,j%2?'#b5d8fb':'#a8e6c4')
    text('Next review · sample '+n,280,720,23)
   }else if(cat==='diagram'){
    fill(0,0,width,height,'#fbfdff');text(topic+' — flow '+n,48,80,38,'#142d4b',true)
    const boxes=[[70,310,270,130],[480,155,280,130],[480,455,280,130],[920,310,290,130]],labels=['Input / event','Validate data','Review result','Save / output'],col=['#dcecfb','#d6f3e7','#fff0c9','#f1e0fe']
    boxes.forEach((b,j)=>{fill(...b,col[(j+n)%4]);ctx.strokeStyle='#345675';ctx.lineWidth=3;ctx.strokeRect(...b);text(labels[j],b[0]+17,b[1]+72,23,'#243a52',true);text('Step '+(j+1)+' · '+n,b[0]+17,b[1]+102,17)})
    for(const a of [[340,375,480,220],[340,375,480,520],[760,220,920,375],[760,520,920,375]]){line(...a);line(a[2],a[3],a[2]-13,a[3]-8);line(a[2],a[3],a[2]-13,a[3]+8)}
    text('Explain each relationship · unique exercise '+n,70,710,26)
   }else{
    // Low-amplitude correlated paper texture + actual text/lines, not a random
    // image benchmark in disguise. Near-camera JPEG variant from same layout.
    const p=ctx.createImageData(width,height);let x=(0x9e3779b9^Math.imul(n+1,0x85ebca6b))>>>0
    for(let y=0;y<height;y++)for(let i=0;i<width;i++){x^=x<<13;x^=x>>>17;x^=x<<5;const base=237-Math.floor(19*i/width+7*y/height)+((x>>>0)%15)-7,pos=4*(y*width+i);p.data[pos]=base+5;p.data[pos+1]=base+2;p.data[pos+2]=base-4;p.data[pos+3]=255}
    ctx.putImageData(p,0,0);ctx.strokeStyle='#8c8c86';ctx.strokeRect(24,25,width-48,height-50);text(topic+' · whiteboard '+n,38,74,28,'#263a55',true)
    for(let j=0;j<7;j++){text((j+1)+'. Explain example '+n+'-'+j+' in your own words.',38,142+j*62,19,'#324862');line(38,161+j*62,width-38,161+j*62,'#b8b6af',1)}
   }
   if(cat==='jpeg-whiteboard'){
    const blob=await canvas.convertToBlob({type:'image/jpeg',quality:0.87});canvas.width=1;canvas.height=1;return {blob,cat,width,height}
   }
   // Standard RGB PNG without incidental canvas metadata (pHYs/etc) so that
   // actual conservative optimizer policy can decide on pixel/size eligibility.
   const pixels=ctx.getImageData(0,0,width,height).data,raw=new Uint8Array(height*(1+width*3))
   for(let y=0;y<height;y++)for(let x=0;x<width;x++){const src=4*(y*width+x),dst=y*(1+width*3)+1+x*3;raw[dst]=pixels[src];raw[dst+1]=pixels[src+1];raw[dst+2]=pixels[src+2]}
   canvas.width=1;canvas.height=1
   const hdr=new Uint8Array(13),v=new DataView(hdr.buffer);v.setUint32(0,width);v.setUint32(4,height);hdr[8]=8;hdr[9]=2
   const packed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
   return {blob:new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',packed),chunk('IEND',new Uint8Array())],{type:'image/png'}),cat,width,height}
   }finally{canvas.width=1;canvas.height=1}
  }
  async function chooseImage(n){
   if(performance.now()>seedDeadline)throw Error('Representative fixture seed/optimizer exceeded bounded 15-minute deadline')
   let t=performance.now(),original=await makeImage(n);generationElapsedMs+=performance.now()-t
   const source=original.blob
   if(source.size>1050000||source.size<1000)throw Error('Representative source outside documented 1KB–1.05MB range: '+source.size)
   const originalHash=await digest(await source.arrayBuffer())
   t=performance.now();const result=await optimize(source);workerElapsedMs+=performance.now()-t
   let chosen=source,decision=result.reason||'unknown'
   if(result.kind==='optimized'){
    if(!(result.bytes instanceof ArrayBuffer)||result.bytes.byteLength>=source.size||result.width!==original.width||result.height!==original.height)throw Error('Optimizer returned invalid selected image')
    const candidate=new Blob([result.bytes],{type:'image/webp'})
    // Actual client verifies native renderability when worker lacks native
    // cross-check; Chromium worker normally performs it. Never silently accept
    // a candidate that cannot be decoded/rendered.
    if(result.needsRenderCheck){const m=await createImageBitmap(candidate);const ok=m.width===original.width&&m.height===original.height;m.close();if(!ok)throw Error('Optimizer chose non-renderable WebP')}
    chosen=candidate;decision='optimized'
   }else if(result.kind!=='keep')throw Error('Invalid optimizer result')
   const selectedHash=await digest(await chosen.arrayBuffer())
   const group=decisionGroups[original.cat]??={count:0,originalBytes:0,storedBytes:0,optimized:0,kept:0,keepReasons:{}}
   group.count++;group.originalBytes+=source.size;group.storedBytes+=chosen.size
   if(decision==='optimized')group.optimized++;else{group.kept++;group.keepReasons[decision]=(group.keepReasons[decision]||0)+1;if(selectedHash!==originalHash)throw Error('Keep decision modified original bytes')}
   // Independent rendered pixel SHA cross-check of first 12 fixture images
   // (at least one from each source category in 1000-image mode). The
   // production optimizer itself performs raw/native pixel verification
   // before each optimized outcome.
   if(n<12){t=performance.now();const a=await nativePixels(source),b=await nativePixels(chosen);if(a.w!==b.w||a.h!==b.h||a.rgbaSha!==b.rgbaSha)throw Error('Independent RGBA sample mismatch '+n);sampleVerifyElapsedMs+=performance.now()-t;pixelSamples.push({index:n,category:original.cat,decision,sourceRGBAHash:a.rgbaSha,storedRGBAHash:b.rgbaSha})}
   const name='qa-image-'+pad(n)+(source.type==='image/jpeg'?'.jpg':'.png')
   originalStats.push({id:'qa-asset-'+pad(n),name,mime:source.type,size:source.size,sha256:originalHash,category:original.cat,decision})
   return {blob:chosen,name,hash:selectedHash}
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
     const i=pad(n),g=Math.floor(n/50),folder='qa-topic-'+pad(g,3),deck='qa-deck-'+pad(g,3),aid='qa-asset-'+i,theme=topics[n%topics.length]
     const selected=await chooseImage(n),{blob,name,hash}=selected
     mediaBytes+=blob.size;hashes.push({id:aid,name,size:blob.size,mime:blob.type,hash})
     assets.push({id:aid,name,blob})
     const body='<h2>'+theme+' · '+n+'</h2><p>தமிழ் குறிப்புகள் '+n+' — Understand the purpose first. Why does the protocol matter?</p><ul><li>Example: observe a request and response.</li><li>பயிற்சி: explain it in your own words.</li></ul><p><strong>Memory trick:</strong> use spaced recall, distinguish cause versus effect.</p><pre><code>example_'+n+' = True</code></pre><figure data-asset="'+aid+'" data-media="image" data-caption="'+name+'"></figure>'
     batch.push(track(entry('qa-note-'+i,folder,'note','QA Note '+i+' தமிழ்',{html:body})))
     for(let k=0;k<perImage;k++)batch.push(track(entry('qa-card-'+i+'-'+k,deck,'card',theme+' கேள்வி '+n+'/'+k,{answer:'Meaning '+k+': '+theme+' · பொருள் சொல்லுங்கள்',trick:'Recall '+n+' and connect one example',html:'<p><strong>Extra:</strong> practice '+k+'; verify explanation.</p>'})))
    }
    await write(batch,assets)
    // Drop transient Blob refs as soon as the durable 4-image batch commits.
    assets.length=0;batch.length=0
    const done=Math.min(start+4,count)
    if(done%100===0||done===count)await window.__studyMemoryMilestone?.('seed-'+done+'-images')
   }
   // One read-only sample decode confirms the generated PNG is a real raster; restore gate decodes again.
   const sample=(await read('assets','get','qa-asset-0000')).blob,bitmap=await createImageBitmap(sample);if(bitmap.width!==1280||bitmap.height!==800)throw Error('Invalid PNG fixture');bitmap.close()
   const sorted=entries.sort((a,b)=>a.id.localeCompare(b.id))
   if(new Set(hashes.map(h=>h.hash)).size!==count||new Set(originalStats.map(h=>h.sha256)).size!==count)throw Error('Duplicate fixture image hash')
   const totalOptimized=Object.values(decisionGroups).reduce((n,g)=>n+g.optimized,0)
   if(totalOptimized===0)throw Error('Actual production optimizer did not choose any verified smaller image; cannot claim optimized dataset')
   return {entries:sorted,assets:hashes,mediaBytes,originalStats,decisionGroups,pixelSamples,ingestion:{actualProductionWorker:true,workerElapsedMs:Math.round(workerElapsedMs*100)/100,generationElapsedMs:Math.round(generationElapsedMs*100)/100,independentSampleVerifyMs:Math.round(sampleVerifyElapsedMs*100)/100,totalOptimized,totalKept:count-totalOptimized},counts:{entries:sorted.length,assets:hashes.length,cards:sorted.filter(e=>e.type==='card').length,folders:sorted.filter(e=>e.type==='folder').length,concepts:sorted.filter(e=>e.type==='concept').length,flowcharts:sorted.filter(e=>e.type==='flowchart').length,stickyNotes:sorted.filter(e=>e.label==='Study Desktop Sticky Note v1').length}}
  }finally{stop();db.close()}
 },{count,perImage})
 report.measurements.seedMs=ms(seedStart);report.fixture={...report.fixture,...expected.counts,mediaBytes:expected.mediaBytes,minImageBytes:Math.min(...expected.assets.map(a=>a.size)),maxImageBytes:Math.max(...expected.assets.map(a=>a.size)),uniqueHashes:expected.assets.length}
 expectedFixture=expected
 assert.equal(expected.assets.length,count)
 assert.ok(workers.some(u=>u.endsWith('/image-optimizer-worker.js')),'Actual browser image optimizer worker not observed')
 const originalMediaBytes=expected.originalStats.reduce((n,a)=>n+a.size,0)
 report.ingestion={...expected.ingestion,originalMediaBytes,storedMediaBytes:expected.mediaBytes,mediaSavingsBytes:originalMediaBytes-expected.mediaBytes,mediaSavingsPercent:Math.round((1-expected.mediaBytes/originalMediaBytes)*1e6)/1e4,originalMinImageBytes:Math.min(...expected.originalStats.map(a=>a.size)),originalMaxImageBytes:Math.max(...expected.originalStats.map(a=>a.size)),categories:expected.decisionGroups, independentRenderedRGBAVerificationSamples:expected.pixelSamples}
 console.log('REPRESENTATIVE_INGESTION '+JSON.stringify(report.ingestion))

 if(await disk()<estimatedMedia*5+2*1024**3)throw Error('Disk guard after fixture seed: insufficient capacity for backup and restore')
 await sampleMemory('after-seed-worker-terminated')
 diagnosticPhase='pre-export-reopen'
 if(restartAfterIngest){
  const reopenStart=performance.now()
  // Close entire browser process, no force-GC. Reuse only the persisted synthetic
  // profile. This is a separate explicit mode, not auto recovery after a crash.
  await cdp?.detach().catch(()=>{});cdp=null
  await context.close();context=null;page=null
  await sampleMemory('after-ingest-browser-process-closed',false)
  await launchProfile()
  await context.setOffline(true)
  const rsp=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(rsp.status(),200);assert.equal(rsp.fromServiceWorker(),true,'Restart must reopen from verified offline shell')
  await button(page,'Create or manage desktop').waitFor()
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  report.measurements.restartAfterIngestMs=ms(reopenStart)
 }else{
  await page.reload({waitUntil:'domcontentloaded'});await button(page,'Create or manage desktop').waitFor()
 }
 await sampleMemory('after-ingest-reopen-before-timed-export')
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
 report.rawBaseline={definition:'Raw selected STORED media bytes (after smart ingestion) plus canonical UTF-8 JSON of record tables and stored asset metadata; logical payload, not IDB disk usage',structuredBytes:structured,mediaBytes:expected.mediaBytes,totalBytes:structured+expected.mediaBytes,tableCounts:Object.fromEntries(Object.entries(rawTables).map(([k,v])=>[k,v.length])),assetMetadataCount:rawAssetMeta.length}
 const originalMeta=expected.originalStats.map(({id,name,mime,size})=>({id,name,mime,size}))
 const originalStructure=Buffer.byteLength(JSON.stringify({schema:'study-desktop-v2',tables:rawTables,assets:originalMeta}),'utf8')
 report.originalInputBaseline={definition:'Original upload source media plus canonical UTF-8 JSON with original asset metadata; before smart ingestion, not original-byte restore target after explicit pixel-lossless conversion',mediaBytes:originalMediaBytes,structuredBytes:originalStructure,totalBytes:originalMediaBytes+originalStructure}


 await page.evaluate(({enabled})=>{
  Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true})
  let active='',last=''
  const clock=()=>Math.round(performance.now()*100)/100
  const state={traceEnabled:enabled,operations:{},fallbacks:[],markerObservationIntervalMs:200}
  window.__studyBenchTrace=state
  window.__benchFallback=state.fallbacks
  const stamp=(event,more={})=>{
   const trace=state.operations[active];if(!trace||!enabled)return
   if(trace.events.length<80){const record={event,elapsedMs:Math.round((clock()-trace.start)*100)/100,...more};trace.events.push(record);void window.__studyPhaseEvent?.({operation:active,...record}).catch(()=>{})}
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
 startSampling('timed-export')
 const workerStart=workers.length,exportStart=performance.now(),downloadWait=page.waitForEvent('download',{timeout:15*60_000}).then(download=>{report.measurements.downloadEventMs=ms(exportStart);return download})
 await click(dlg,'Export Study Desktop backup')
 const download=await downloadWait;assert.equal(await download.failure(),null)
 report.measurements.downloadCompletedMs=ms(exportStart)
 const downloadPath=await download.path()
 report.measurements.downloadPathAvailableMs=ms(exportStart)
 await dlg.getByText(/Temporary backup prepared\. Download offered/).waitFor({state:'visible',timeout:15*60_000})
 report.measurements.exportMs=ms(exportStart)
 stopSampling();diagnosticPhase='post-export';await sampleMemory('export-complete') // unchanged click-to-completed download + success UI gate
 report.measurements.downloadTransferAfterEventMs=Math.round((report.measurements.downloadCompletedMs-report.measurements.downloadEventMs)*100)/100
 const archive=await stat(downloadPath);report.archive={bytes:archive.size,sha256:await hashFile(downloadPath)}
 report.archive.rawBaselineSavingsBytes=report.rawBaseline.totalBytes-archive.size
 report.archive.rawBaselineSavingsPercent=Math.round((1-archive.size/report.rawBaseline.totalBytes)*1e6)/1e4
 report.archive.originalInputToBackupSavingsBytes=report.originalInputBaseline.totalBytes-archive.size
 report.archive.originalInputToBackupSavingsPercent=Math.round((1-archive.size/report.originalInputBaseline.totalBytes)*1e6)/1e4

 assert.ok(workers.slice(workerStart).some(u=>u.endsWith('/backup-worker.js')),'No browser backup worker observed during export')
 const opfs=await page.evaluate(async()=>{const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('study-desktop-portable-downloads-v1'),matches=[];for await(const [n,h]of dir.entries())if(n.endsWith('.ready.json')){const marker=JSON.parse(await(await h.getFile()).text());if(!/^backup-[0-9a-f-]{36}$/.test(marker.id)||n!==marker.id+'.ready.json')throw Error('Unexpected OPFS marker identity');const f=await(await dir.getFileHandle(marker.id+'.sdesk')).getFile();matches.push({marker,bytes:f.size,observedFromExportClickMs:Math.round((performance.now()-window.__studyBenchTrace.operations.export.start)*100)/100})}return matches})
 assert.equal(opfs.length,1);assert.equal(opfs[0].marker.status,'complete');assert.equal(opfs[0].bytes,archive.size)
 report.phases=await page.evaluate(()=>window.__studyBenchTrace)
 assert.ok(report.phases.operations.export,'Export trusted click instrumentation missing')
 report.phases.exportMarker={appCreatedAtEpochMs:opfs[0].marker.createdAt,appCreatedAtFromClickMs:opfs[0].marker.createdAt-report.phases.operations.export.clickEpochMs,markerBytes:opfs[0].bytes,postGateReadElapsedMs:opfs[0].observedFromExportClickMs,firstPolledObservation:report.phases.operations.export.events.find(e=>e.event==='opfs-ready-marker-observed')||null,observation:'Marker timestamp is taken before final marker write/close; poll observes complete marker later, not exact application completion; post-gate read is always recorded and may occur after download/checksum verification.'}
 await page.evaluate(()=>window.__studyBenchStopMarker())
 report.storageAfterExport=await snapshotStorage()
 if(await disk()<estimatedMedia*3+2*1024**3)throw Error('Disk guard before import: insufficient capacity for named download copy and staged library')
 const namedPath=join(scratch,'benchmark.sdesk'),copyStart=performance.now()
 await download.saveAs(namedPath);report.measurements.namedDownloadCopyMs=ms(copyStart) // test harness only; not part of export/import timing.
 assert.equal((await stat(namedPath)).size,archive.size)
 if(await disk()<estimatedMedia*2+2*1024**3)throw Error('Disk guard after named download copy')
 // Actual file picker, worker decode, staged verification, explicit user confirmation and activation.
 originalBeforeImport=await page.evaluate(async()=>{
  const pointerRaw=localStorage.getItem('study.desktop.active-library.v1'),active=JSON.parse(pointerRaw||'null')?.active.name||'study-desktop',names=(await indexedDB.databases()).map(d=>d.name).filter(Boolean).sort()
  if(!names.includes(active))throw Error('Original active library missing before import')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(active);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Snapshot refuses database creation'))}})
  const tableCounts={}
  try{for(const table of ['entries','assets','progress','history','positions','preferences'])tableCounts[table]=await new Promise((resolve,reject)=>{const t=db.transaction(table,'readonly'),r=t.objectStore(table).count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
  finally{db.close()}
  return {pointerRaw,active,names,tableCounts}
 })
 report.preImportOriginal={activeLibrary:originalBeforeImport.active,tableCounts:originalBeforeImport.tableCounts}
 startSampling('timed-import-verification')
 const importStart=performance.now(),importWorkerStart=workers.length,picker=page.waitForEvent('filechooser').then(chooser=>{report.measurements.importFileChooserEventMs=ms(importStart);return chooser})
 await click(dlg,'Import Study Desktop backup');await(await picker).setFiles(namedPath)
 report.measurements.importFileSelectedMs=ms(importStart)
 if(intentionalCrashMode){
  // Never activate the staged library in this controlled failure test. Request
  // an actual Chromium renderer crash, not a graceful tab close or fake error.
  assert.ok(!activationStarted&&originalBeforeImport&&cdp&&ownedBrowser?.root,'Controlled crash prerequisites or verified disposable browser identity missing')
  const before=await page.evaluate(()=>({verifiedVisible:[...document.querySelectorAll('dialog[open] strong')].some(e=>e.textContent==='Backup verified.'),visibleStatuses:[...document.querySelectorAll('dialog[open] [role=status]')].map(e=>e.textContent?.slice(0,300)).filter(Boolean),pointerRaw:localStorage.getItem('study.desktop.active-library.v1')}))
  assert.equal(before.pointerRaw,originalBeforeImport.pointerRaw,'Activation pointer changed before controlled crash')
  const injection={mode:'CDP Page.crash',requested:true,observedRendererCrash:false,afterFileSelectedMs:report.measurements.importFileSelectedMs,verifiedVisibleBeforeInjection:before.verifiedVisible,visibleStatusesBeforeInjection:before.visibleStatuses,activationStarted:false,importRetry:false}
  report.intentionalCrash=injection
  const crashEvent=page.waitForEvent('crash',{timeout:10000})
  // Page.crash can reject its request because the target really did crash.
  // Only the independent actual page crash event, not this rejection, counts.
  void cdp.send('Page.crash').then(()=>{injection.cdpRequestResolved=true}).catch(e=>{injection.cdpRequestError=String(e.message||e).slice(0,250)})
  await crashEvent
  injection.observedRendererCrash=true
  injection.rendererCrashObservedMs=ms(importStart)
  throw Error('INTENTIONAL_RENDERER_CRASH_AFTER_IMPORT_SELECTION (not a completed import)')
 }
 await dlg.getByText('Backup verified.',{exact:true}).waitFor({state:'visible',timeout:15*60_000})
 report.measurements.importVerifyMs=ms(importStart)
 stopSampling();diagnosticPhase='verified-staging';await sampleMemory('import-verified')
 const importTrace=await page.evaluate(()=>window.__studyBenchTrace)
 assert.ok(importTrace.operations.import,'Import trusted click instrumentation missing')
 report.phases.operations.import=importTrace.operations.import;report.phases.fallbacks=importTrace.fallbacks
 assert.ok(workers.slice(importWorkerStart).some(u=>u.endsWith('/backup-worker.js')),'No browser backup worker observed during import')
 assert.deepEqual(await page.evaluate(()=>window.__benchFallback),[],'Backup worker switched to compatibility compression')
 const confirmation=dlg.getByRole('textbox',{name:'Confirm verified backup replacement',exact:true})
 assert.equal(await button(dlg,'Replace with verified backup').isEnabled(),false);await confirmation.fill('REPLACE')
 activationStarted=true
 startSampling('timed-activation-and-first-usable')
 const activationStart=performance.now(),navigation=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame(),timeout:15*60_000}).then(frame=>{report.measurements.activationNavigationCommitMs=ms(activationStart);return frame})
 await click(dlg,'Replace with verified backup');await navigation;await button(page,'Create or manage desktop').waitFor()
 report.measurements.activateAndReloadMs=ms(activationStart)
 report.phases.activation={navigationCommitMs:report.measurements.activationNavigationCommitMs,firstDesktopVisibleMs:report.measurements.activateAndReloadMs,clock:'Node monotonic elapsed from verified activation click'}
 report.measurements.importVerifyPlusReloadMs=Math.round((report.measurements.importVerifyMs+report.measurements.activateAndReloadMs)*100)/100
 await usableNote()
 report.measurements.firstRestoredNoteUsableMs=ms(activationStart)
 stopSampling();diagnosticPhase='post-restore';await sampleMemory('first-restored-image-usable')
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
 report.integrity={allRecordFieldsExact:true,allStoredImageHashesExact:true,allImageHashesExact:true,independentOriginalVsStoredDecodedRenderSHAExact:true,allOriginalFileHashesNotClaimed:true,allRelationshipsExact:true,previousLibraryRetained:true,firstRestoredNoteAndImageUsable:true}
 report.budget={export10s:report.measurements.exportMs<=10000,import30s:report.measurements.importVerifyPlusFirstUsableMs<=30000,full1000ImageTarget:count===1000,claim:'Only observed runner and representative stored-image dataset (ingestion separately timed), not phone guarantee'}
 report.measurements.exportMBps=Math.round(expected.mediaBytes/(report.measurements.exportMs/1000)/1e6*100)/100
 report.measurements.importMBps=Math.round(expected.mediaBytes/(report.measurements.importVerifyPlusFirstUsableMs/1000)/1e6*100)/100
 assert.ok(!intentionalCrashMode,'Controlled crash mode unexpectedly reached ordinary import completion')
 report.status='completed';console.log('PRACTICAL_BENCH_RESULT '+JSON.stringify(report))
 if(count===1000&&(!report.budget.export10s||!report.budget.import30s))console.log('USER TARGET NOT MET in this run; do not claim pass')
}catch(e){
 stopSampling();const failurePhase=diagnosticPhase,failedBeforeActivation=!activationStarted,rendererCrashed=diagnostics.crashes.some(c=>c.phase==='timed-import-verification'||c.phase==='verified-staging')||/Target crashed|Renderer process crashed/i.test(String(e.message||e))
 diagnostics.failureCgroup=await cgroupSnapshot();diagnostics.failureChromiumProcesses=await procSnapshot();await sampleMemory('caught-failure',false)
 if(page&&!page.isClosed())try{const trace=await page.evaluate(()=>window.__studyBenchTrace);if(trace)report.partialPhaseTrace=trace}catch{}
 report.status='failed';report.error=e.stack||String(e);report.failurePhase=failurePhase;console.error(report.error);process.exitCode=1
 if(rendererCrashed&&failedBeforeActivation&&['timed-import-verification','verified-staging'].includes(failurePhase)&&expectedFixture&&originalBeforeImport)await auditOriginalAfterImportCrash()
 if(intentionalCrashMode){
  const recovery=report.crashRecoveryAudit,injection=report.intentionalCrash
  const pass=!!(injection?.requested&&injection?.observedRendererCrash&&!activationStarted&&recovery?.noImportRetry&&recovery.originalStoredDataVerified&&recovery.pointerUnchanged&&recovery.activeLibraryUnchanged&&recovery.exactOriginalEntries&&recovery.exactOriginalStoredImageHashes&&recovery.exactOriginalTableCounts&&recovery.desktopReady&&recovery.offlineNavigationVerified)
  report.intentionalCrash={...injection,outcome:pass?'passed':'failed',originalImportCompleted:false,performanceTargetEvaluated:false}
  if(pass){report.status='intentional-crash-recovery-passed';report.recoveryTestPassed=true;process.exitCode=0;console.log('CONTROLLED_CRASH_RECOVERY_PASS (original library protected; interrupted import did not complete)')}
  else{report.recoveryTestPassed=false;console.error('CONTROLLED_CRASH_RECOVERY_FAILED (no pass without actual observed renderer crash and complete offline original-data audit)')}
 }
}

finally{
 stopSampling();await sampleMemory('before-cleanup',false)
 report.diskBeforeCleanup=await disk().catch(()=>null);report.memoryEnd=memory()
 let safeToRemoveProfile=true
 if(context){
  const status=await Promise.race([context.close().then(()=>({ok:true})).catch(e=>({ok:false,error:String(e.message||e)})),new Promise(resolve=>setTimeout(()=>resolve({ok:false,error:'context close timeout'}),5000))])
  if(!status.ok){safeToRemoveProfile=false;report.finalCleanupError=status.error;report.scratchRemovalSkipped='Process shutdown uncertain; disposable runner will clean isolated files'}
 }
 if(server?.listening)await new Promise(r=>server.close(r))
 if(safeToRemoveProfile)await rm(scratch,{recursive:true,force:true});await writeFile(reportPath,JSON.stringify(report,null,2)+'\n')
 console.log('Report '+reportPath+(safeToRemoveProfile?'; synthetic profile and downloads removed':'; profile removal skipped because process shutdown uncertain'))
}

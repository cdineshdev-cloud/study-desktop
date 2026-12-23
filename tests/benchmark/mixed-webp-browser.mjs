import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Opt-in mixed WebP-only ingestion + practical backup benchmark; never run on a real profile. */
import assert from 'node:assert/strict'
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
assert.ok(Number.isSafeInteger(count)&&count>=1&&(count<=1000||count===3200),'Invalid image count: normal maximum 1000 or explicit 3200 stress')
const stress3200=count===3200
if(stress3200&&process.env.STUDY_BENCH_ALLOW_3200!=='YES')throw Error('3200-image stress explicitly disabled; dedicated disposable runner opt-in required')
assert.ok(Number.isSafeInteger(perImage)&&perImage>=1&&perImage<=20,'Invalid cards per image')
if(count>32&&process.env.STUDY_BENCH_ALLOW_LARGE!=='YES')throw Error('Large benchmark explicitly disabled. Set STUDY_BENCH_ALLOW_LARGE=YES only on disposable runner.')
const dist=resolve(process.argv[2]||'dist'),reportPath=resolve(process.env.STUDY_BENCH_REPORT||'mixed-webp-report.json')
const prefix='/study-desktop/',scratch=await mkdtemp(join(tmpdir(),'study-practical-bench-'))
const pngSizeEstimate=1_050_000,estimatedMedia=count*pngSizeEstimate
const memory=()=>({processRss:process.memoryUsage().rss,totalRam:totalmem(),freeRam:freemem()})
const disk=async()=>{const s=await statfs(scratch);return s.bavail*s.bsize}
const required=estimatedMedia*7+3*1024**3 // unchanged worst-case source upper-bound disk guard
const seedWatchdogMs=(stress3200?25:15)*60_000
// Original blobs are generated and read one at a time, not persisted. For
// stress3200 the mandatory stored hard cap bounds the true origin requirement:
// reserve five full max-stored-media copies plus 1GiB for structured records,
// caches, metadata, verification and staging. Keep prior <=1000 guard exactly.
const maxStoredMedia=count*300000,originReserve=stress3200?5*maxStoredMedia+1024**3:estimatedMedia*5+256*1024**2
const traceEnabled=process.env.STUDY_BENCH_PHASE_TRACE!=='0'
const restartAfterIngest=process.env.STUDY_BENCH_RESTART_AFTER_INGEST==='YES'
const report={schemaVersion:3,runMode:restartAfterIngest?'cold-process-restart-after-ingest':'continuous-ingest-and-backup',status:'started',phaseTraceEnabled:traceEnabled,environment:{platform:process.platform,arch:process.arch,node:process.version,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,runner:process.env.RUNNER_OS||'local',memory:memory()},fixture:{requestedImages:count,cardsPerImage:perImage,dataset:'Deterministic standard browser-encoded PNG/JPEG mix: 3 screenshots, 2 diagrams, 1 scanned note, 2 photo-like PNG, 2 photo-like JPEG per ten. Accepted original input vs stored WebP vs portable archive; synthetic patterns, not actual user photography.',sourceNormalization:{photoPNG:{width:768,height:576,previousWidth:896,previousHeight:672,reason:'The previous 896×672 synthetic photo-PNG source could exceed the existing 1.05MB source limit before ingestion (observed 1,150,955 bytes). Apply the same fixed dimensions to every photo PNG before original-source encoding and measurement; no selective retries or removed images.'},photoJPEG:{width:896,height:672,unchanged:true},sourceMinBytes:1000,sourceMaxBytes:1050000,categoryMixUnchanged:true}},requiredFreeDiskBytes:required,availableFreeDiskBytes:await disk(),measurements:{},limitations:['Disposable desktop Chromium profile, not a physical Android/iOS device','Seed bypasses CRUD to isolate bulk backup timing; actual production build UI/worker used for timed backup and restore','Timing excludes separate original generation, actual ingestion optimization and independent verification; stage + activation includes app verification and reload, not human typing delay','Single sample, not universal reduction or speed; all eligible fixture images must succeed, failures abort instead of reducing denominator; browser PNG pHYs only removed before original baseline, no unfiltered inflation; negative metadata/animation tested separately in upload gate']}
if(stress3200)report.stressSafety={explicitOptIn:true,mode:'representative-3200',requestedSourceUpperBoundBytes:estimatedMedia,mandatoryStoredMediaUpperBoundBytes:maxStoredMedia,requiredFreeDiskBytes:required,requiredOriginFreeBeforeSeedBytes:originReserve,seedWatchdogMs,originReserveDescription:'Five copies of hard maximum stored media plus 1GiB overhead; originals generated sequentially, never persisted. Existing upper-bound disk checks unchanged. Recheck remaining actual origin usage plus structured bytes before export and import.'}
let server,context,page,cdp,timer,diagnosticPhase='initial',sampling=false,heapTimedOut=false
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
const ms=t=>Math.round((performance.now()-t)*100)/100,hashFile=async path=>{const h=createHash('sha256');for await(const c of createReadStream(path))h.update(c);return h.digest('hex')}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
const click=async(scope,name)=>button(scope,name).click({timeout:30000})
const active=p=>p.locator('.window.active:not([hidden])')
async function snapshotStorage(){return page.evaluate(async()=>({estimate:await navigator.storage.estimate(),heap:performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize,limit:performance.memory.jsHeapSizeLimit}:null}))}
async function openBackup(){
 // The clean Home has no persistent control. Minimize any windows,
 // focus the actual named workspace, and open its keyboard context menu.
 if(await active(page).count()){
  await click(page.locator('#dock-shell'),'Show desktop')
  await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'))
 }
 const root=page.locator('#desktop .finder-desktop[role="region"]');await root.waitFor();await root.focus()
 assert.ok(await root.evaluate(el=>document.activeElement===el),'Desktop workspace not keyboard reachable')
 await root.press('Shift+F10')
 const menu=page.getByRole('menu',{name:'File actions'});await menu.waitFor({state:'visible'})
 const backup=menu.getByRole('menuitem',{name:'Backup & Restore',exact:true});await backup.waitFor({state:'visible'});await backup.scrollIntoViewIfNeeded()
 const evidence=await backup.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {width:r.width,height:r.height,reachable:!!hit&&el.contains(hit),activeWindows:document.querySelectorAll('.window.active:not([hidden])').length,minHeight:matchMedia('(pointer:coarse)').matches?44:38}})
 assert.ok(evidence.reachable&&evidence.width>=44&&evidence.height>=evidence.minHeight&&evidence.activeWindows===0,'Desktop context backup action not reachable')
 await backup.focus();assert.ok(await backup.evaluate(el=>document.activeElement===el));await backup.press('Enter')
 const dlg=page.locator('dialog[open]').last();await dlg.getByRole('heading',{name:'Portable Study Desktop backup (.dc)',exact:true}).waitFor()
 report.desktopBackupAccess={...evidence,method:'actual workspace Shift+F10, focused menu Enter; reachable target and visible menu verified'}
 console.log('BACKUP_ACCESS '+JSON.stringify(report.desktopBackupAccess))
 return dlg
}
async function usableNote(){
 await button(page,'QA Study Workspace — Folder').dblclick()
 await button(active(page),'QA Topic group 000 — Folder').dblclick()
 await button(active(page),'QA Topic 000 — Folder').dblclick()
 await button(active(page),'QA Note 0000 தமிழ் — Note').dblclick()
 const win=active(page)
 await win.locator('.editor.tiptap').getByText('தமிழ் குறிப்புகள் 0',{exact:false}).waitFor({state:'visible',timeout:60000})
 const image=win.locator('img[alt="qa-image-0000.webp"]');await image.waitFor({state:'visible',timeout:60000});await image.evaluate(img=>img.decode());assert.equal(await image.evaluate(img=>img.naturalWidth),1280)
 // PR15 legacy notes are explicit-save/recovery-gated. A restored saved file
 // must actually become editable, but viewing it must NOT create a draft.
 await page.waitForFunction(()=>{const win=document.querySelector('.window.active:not([hidden])'),title=win?.querySelector('input[aria-label="Note title"]'),editor=win?.querySelector('.editor.tiptap');return !!title&&!title.disabled&&!!editor&&!editor.closest('[inert]')},undefined,{timeout:60000})
 const actions=win.locator('[aria-label="Manual file editing"]');await actions.waitFor({state:'visible'});assert.equal(await actions.getByRole('button',{name:'Save',exact:true}).isEnabled(),false);assert.equal(await actions.getByRole('button',{name:'Cancel',exact:true}).isEnabled(),false)
}
try{
 if(report.availableFreeDiskBytes<required)throw Error('Insufficient free disk for safe fixture, backup and staged import (need '+required+' bytes)')
 const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.webmanifest':'application/manifest+json'}
 server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;if(req.method!=='GET'||!path.startsWith(prefix)){res.writeHead(404);res.end();return}const leaf=decodeURIComponent(path.slice(prefix.length))||'index.html';if(leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);res.end();return}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':types[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch(e){res.writeHead(e.code==='ENOENT'?404:500);res.end()}})
 await stat(join(dist,'index.html'));await stat(join(dist,'image-optimizer-worker.js'));
 const appRoot=resolve(dist,'..'),encoderSource=await readFile(join(appRoot,'src/features/media/image-codecs.ts'),'utf8'),adaptiveSource=await readFile(join(appRoot,'src/features/media/image-adaptive.ts'),'utf8'),packageSource=JSON.parse(await readFile(join(appRoot,'package.json'),'utf8'))
 assert.ok(/lossless\s*:\s*1/.test(encoderSource)&&/exact\s*:\s*1/.test(encoderSource)&&/quality\s*:\s*60/.test(encoderSource)&&/method\s*:\s*1/.test(encoderSource),'Benchmark requires selected pinned lossless method1 quality60 in build source')
 report.environment.imageEncoder={sourceSha256:createHash('sha256').update(encoderSource).digest('hex'),webpDependency:packageSource.dependencies?.['@jsquash/webp'],studyContentRoute:{lossless:true,exact:true,method:1,qualityEffort:60},paperRoute:{only:'over-cap opaque textured PNG scan',maxRGBDelta:2,protectedInkColorEdgeHalo:2,sameDimensions:true},photoRoute:{quality:Number(adaptiveSource.match(/PHOTO_QUALITY=(\d+)/)?.[1]||0),qualityFallback:Number(adaptiveSource.match(/\[PHOTO_QUALITY,(\d+)\]/)?.[1]||0),method:2,maxLongSide:Number(adaptiveSource.match(/PHOTO_LONG_SIDE=(\d+)/)?.[1]||0),adaptiveSourceSha256:createHash('sha256').update(adaptiveSource).digest('hex'),note:'Only photo-like category may use verified lossy photo WebP; fallback quality is used only after verified initial quality fails'}};
 await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).once('error',j))
 const url='http://127.0.0.1:'+server.address().port+prefix
 const errors=[],workers=[]
 async function launchProfile(){
  context=await chromium.launchPersistentContext(profilePath,{headless:true,viewport:{width:1280,height:800},acceptDownloads:true,serviceWorkers:'allow',args:['--enable-precise-memory-info']})
  page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(45000)
  page.on('pageerror',e=>errors.push(e.message));page.on('worker',w=>workers.push(w.url()))
  page.on('request',r=>{const u=new URL(r.url());if(/^https?:/.test(u.protocol)&&!r.url().startsWith(url))errors.push('Unexpected asset path '+r.url())})
  page.on('crash',()=>{diagnostics.crashes.push({phase:diagnosticPhase,epochMs:Date.now()});stopSampling();void sampleMemory('renderer-crash',false)})
  heapTimedOut=false;cdp=await context.newCDPSession(page).catch(()=>null)
  await page.exposeBinding('__studyMemoryMilestone',async(_source,label)=>sampleMemory(String(label))).catch(()=>{})
  await page.exposeBinding('__studyPhaseEvent',(_source,phase)=>{if(diagnostics.visiblePhaseEvents.length<120)diagnostics.visiblePhaseEvents.push(phase)}).catch(()=>{})
  await page.exposeBinding('__studyBenchmarkImageEvent',(_source,event)=>console.log('MIXED_IMAGE '+JSON.stringify(event)))
 }
 await launchProfile()
 await page.goto(url,{waitUntil:'domcontentloaded'});await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 report.environment.userAgent=await page.evaluate(()=>navigator.userAgent)
 report.storageBefore=await snapshotStorage()
 await sampleMemory('before-seed')
 assert.ok((report.storageBefore.estimate.quota-report.storageBefore.estimate.usage)>=originReserve,'Insufficient origin storage quota for safe staged benchmark')
 if(stress3200){
  const cgroup=await cgroupSnapshot(),host=memory(),limit=Number(cgroup?.limit)
  assert.ok(host.totalRam>=12*1024**3&&host.freeRam>=8*1024**3,'Insufficient host RAM for 3200-image stress; no ingestion started')
  if(Number.isFinite(limit)&&limit>0)assert.ok(limit-Number(cgroup?.currentBytes)>=6*1024**3,'Insufficient cgroup RAM reserve for 3200-image stress')
  Object.assign(report.stressSafety,{host,cgroup,originFreeBeforeSeedBytes:report.storageBefore.estimate.quota-report.storageBefore.estimate.usage})
 }
 // Guard: only seed a newly initialized empty, isolated synthetic profile. Never modify existing user records.
 diagnosticPhase='seed-ingestion'
 await context.setOffline(true) // Actual image optimizer and backup must work using verified offline shell.
 const seedStart=performance.now()
 const expected=await page.evaluate(async({count,perImage,seedWatchdogMs})=>{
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
  const seedDeadline=performance.now()+seedWatchdogMs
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
    try{worker.postMessage({id,blob,mime:blob.type,quality:'compressed'})}catch{finish({kind:'keep',reason:'codec-unavailable'},true)}
   })
  }
  const nativePixels=async(blob,targetWidth,targetHeight,colorSpaceConversion='none')=>{
   const bm=await createImageBitmap(blob,{imageOrientation:'none',premultiplyAlpha:'none',colorSpaceConversion})
   try{
    const w=targetWidth??bm.width,h=targetHeight??bm.height,canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'})
    if(!ctx)throw Error('Canvas unavailable')
    try{ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(bm,0,0,w,h);const data=ctx.getImageData(0,0,w,h).data;return {w,h,data,rgbaSha:await digest(data)}}finally{canvas.width=1;canvas.height=1}
   }finally{bm.close()}
  }
  // Representative layout mix: 40% screenshot, 30% diagram, 20% textured
  // scanned note, 10% JPEG whiteboard. Note identifiers and geometry vary.
  const makeImage=async n=>{
   const cat=n%10<3?'screenshot':n%10<5?'diagram':n%10<6?'scanned-png':n%10<8?'photo-png':'photo-jpeg'
   const width=cat==='screenshot'||cat==='diagram'?1280:cat==='photo-jpeg'?896:768,height=cat==='screenshot'||cat==='diagram'?800:cat==='photo-jpeg'?672:cat==='photo-png'?576:640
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
    text('Next review · sample '+n+' · தமிழ் குறிப்புகள்',280,720,23);text('குறிப்புகள் · சிறிய எழுத்துகள் '+n,280,752,15)
   }else if(cat==='diagram'){
    fill(0,0,width,height,'#fbfdff');text(topic+' — flow '+n,48,80,38,'#142d4b',true)
    const boxes=[[70,310,270,130],[480,155,280,130],[480,455,280,130],[920,310,290,130]],labels=['Input / event','Validate data','Review result','Save / output'],col=['#dcecfb','#d6f3e7','#fff0c9','#f1e0fe']
    boxes.forEach((b,j)=>{fill(...b,col[(j+n)%4]);ctx.strokeStyle='#345675';ctx.lineWidth=3;ctx.strokeRect(...b);text(labels[j],b[0]+17,b[1]+72,23,'#243a52',true);text('Step '+(j+1)+' · '+n,b[0]+17,b[1]+102,17)})
    for(const a of [[340,375,480,220],[340,375,480,520],[760,220,920,375],[760,520,920,375]]){line(...a);line(a[2],a[3],a[2]-13,a[3]-8);line(a[2],a[3],a[2]-13,a[3]+8)}
    text('Explain each relationship · unique exercise '+n,70,710,26)
   }else if(cat.startsWith('photo')){
    // Synthetic smooth photo-like gradients and mild deterministic texture (no text).
    const p=ctx.createImageData(width,height);let s=(Math.imul(n+1,0x85ebca6b)^0x9e3779b9)>>>0;const clamp=v=>Math.max(0,Math.min(255,v));
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){s=(Math.imul(s,1664525)+1013904223)>>>0;const j=((s>>>24)%17)-8,i=4*(y*width+x);p.data[i]=clamp(30+x/width*180+j+n%11);p.data[i+1]=clamp(30+y/height*180+j);p.data[i+2]=clamp(120+Math.sin((x+y+n)/60)*80+j);p.data[i+3]=255}ctx.putImageData(p,0,0);
   }else{
    // Low-amplitude correlated paper texture + actual text/lines, not a random
    // image benchmark in disguise. Near-camera JPEG variant from same layout.
    const p=ctx.createImageData(width,height);let x=(0x9e3779b9^Math.imul(n+1,0x85ebca6b))>>>0
    for(let y=0;y<height;y++)for(let i=0;i<width;i++){x^=x<<13;x^=x>>>17;x^=x<<5;const base=237-Math.floor(19*i/width+7*y/height)+((x>>>0)%15)-7,pos=4*(y*width+i);p.data[pos]=base+5;p.data[pos+1]=base+2;p.data[pos+2]=base-4;p.data[pos+3]=255}
    ctx.putImageData(p,0,0);ctx.strokeStyle='#8c8c86';ctx.strokeRect(24,25,width-48,height-50);text(topic+' · whiteboard '+n,38,74,28,'#263a55',true)
    for(let j=0;j<7;j++){text((j+1)+'. Explain example '+n+'-'+j+' in your own words.',38,142+j*62,19,'#324862');line(38,161+j*62,width-38,161+j*62,'#b8b6af',1)}
   }
   // Use normal browser encoding, not a deliberately unfiltered PNG.
   // Physical-resolution metadata is nonvisual and only the exact pHYs chunk
   // is stripped from the synthetic benchmark input, if present. Other
   // metadata is retained, and a strict upload rejection fails the fixture.
   let blob=await canvas.convertToBlob({type:cat==='photo-jpeg'?'image/jpeg':'image/png',quality:.87})
   if(blob.type==='image/png'){
    const b=new Uint8Array(await blob.arrayBuffer()),v=new DataView(b.buffer),parts=[b.slice(0,8)];let p=8
    while(p+12<=b.length){const len=v.getUint32(p),end=p+12+len;if(end>b.length)throw Error('Invalid synthetic PNG chunk');const kind=String.fromCharCode(...b.subarray(p+4,p+8));if(kind==='pHYs'){if(len!==9||b[p+16]>1)throw Error('Invalid synthetic PNG physical dimensions')}else parts.push(b.slice(p,end));p=end}if(p!==b.length)throw Error('Invalid synthetic PNG tail');blob=new Blob(parts,{type:'image/png'})
   }
   return {blob,cat,width,height}
   }finally{canvas.width=1;canvas.height=1}
  }
  // Synthetic source diagnostics only: record JPEG header metadata, never
  // user data or image content. This does not alter input or encoder policy.
  async function jpegMetadata(blob){
   const b=new Uint8Array(await blob.arrayBuffer()),v=new DataView(b.buffer),out=[],profiles=[]
   if(b[0]!==255||b[1]!==216)return {invalid:'SOI'}
   let p=2
   while(p+4<b.length){
    if(b[p]!==255)return {invalid:'marker',markers:out}
    const markerStart=p
    while(b[p]===255)p++
    const marker=b[p++];if(marker===0xda||marker===0xd9)break
    const len=v.getUint16(p,false),start=p+2,end=p+len
    if(len<2||end>b.length)return {invalid:'segment length',markers:out}
    if(marker>=0xe0&&marker<=0xef||marker===0xfe){
     const item={marker:'0x'+marker.toString(16),length:len,identifier:String.fromCharCode(...b.slice(start,Math.min(start+12,end))).replace(/[^ -~]/g,'.')}
     if(marker===0xe0&&len===16&&String.fromCharCode(...b.slice(start,start+5))==='JFIF\0')Object.assign(item,{version:[b[start+5],b[start+6]],unit:b[start+7],density:[v.getUint16(start+8,false),v.getUint16(start+10,false)],thumbnail:[b[start+12],b[start+13]]})
     if(marker===0xe2&&len>=16&&String.fromCharCode(...b.slice(start,start+12))==='ICC_PROFILE\0'){
      const profile=b.slice(start+14,end),sequence=b[start+12],count=b[start+13],header=profile.length>=132?new DataView(profile.buffer,profile.byteOffset,profile.byteLength):null
      const ascii=(offset,length)=>String.fromCharCode(...profile.slice(offset,offset+length))
      let signature=null,tags=[]
      if(header){signature={declaredSize:header.getUint32(0,false),version:hex(profile.slice(8,12)),deviceClass:ascii(12,4),colorSpace:ascii(16,4),PCS:ascii(20,4),magic:ascii(36,4),manufacturer:ascii(48,4),creator:ascii(80,4),profileID:hex(profile.slice(84,100))};const count=header.getUint32(128,false);if(count<=64&&132+12*count<=profile.length)for(let i=0;i<count;i++){const p=132+12*i,offset=header.getUint32(p+4,false),size=header.getUint32(p+8,false);tags.push({signature:ascii(p,4),offset,size,type:offset+4<=profile.length?ascii(offset,4):null,valid:offset+size<=profile.length})}}
      Object.assign(item,{sequence,count,payloadBytes:profile.length,payloadSHA256:await digest(profile),payloadHex:hex(profile),header:signature,tags})
      profiles.push({markerStart,end,sequence,count,profile})
     }
     out.push(item)
    }
    p=end
   }
   let strippingProof=null
   if(profiles.length===1&&profiles[0].sequence===1&&profiles[0].count===1){
    const {markerStart,end}=profiles[0]
    // Diagnostic comparison ONLY. Preserve the original blob as actual
    // application-worker input and original-size/denominator source.
    const stripped=new Blob([b.subarray(0,markerStart),b.subarray(end)],{type:'image/jpeg'})
    const originalDefault=await nativePixels(blob,undefined,undefined,'default'),strippedDefault=await nativePixels(stripped,undefined,undefined,'default')
    const originalNone=await nativePixels(blob),strippedNone=await nativePixels(stripped)
    const eq=(a,b)=>a.w===b.w&&a.h===b.h&&a.data.length===b.data.length&&a.data.every((v,i)=>v===b.data[i])
    strippingProof={originalBytes:blob.size,strippedBytes:stripped.size,removedBytes:end-markerStart,sourceSHA256:await digest(b),strippedSHA256:await digest(await stripped.arrayBuffer()),originalDefaultRGBA:originalDefault.rgbaSha,strippedDefaultRGBA:strippedDefault.rgbaSha,originalNoneRGBA:originalNone.rgbaSha,strippedNoneRGBA:strippedNone.rgbaSha,dimensions:[originalDefault.w,originalDefault.h],defaultRGBAEqual:eq(originalDefault,strippedDefault),noneRGBAEqual:eq(originalNone,strippedNone),originalDefaultVsNoneEqual:eq(originalDefault,originalNone),actualInputUnchanged:true}
   }
   return {markers:out,strippingProof}
  }
  async function chooseImage(n){
   if(performance.now()>seedDeadline)throw Error('Representative fixture seed/optimizer exceeded bounded '+seedWatchdogMs/60000+'-minute deadline')
   let t=performance.now(),original=await makeImage(n);generationElapsedMs+=performance.now()-t
   const source=original.blob
   await window.__studyBenchmarkImageEvent({phase:'source',index:n,category:original.cat,sourceBytes:source.size,dimensions:[original.width,original.height]})
   if(source.type==='image/jpeg')await window.__studyBenchmarkImageEvent({phase:'jpeg-metadata',index:n,category:original.cat,sourceBytes:source.size,metadata:await jpegMetadata(source)})
   if(source.size>1050000||source.size<1000)throw Error('Representative source outside documented 1KB–1.05MB range at index '+n+' category '+original.cat+': '+source.size)
   const originalHash=await digest(await source.arrayBuffer())
   t=performance.now();const result=await optimize(source);workerElapsedMs+=performance.now()-t
   await window.__studyBenchmarkImageEvent({phase:'worker',index:n,category:original.cat,sourceBytes:source.size,kind:result.kind,decision:result.mode??(result.kind==='optimized'?'lossless':'rejected'),storedBytes:result.bytes?.byteLength??null,reason:result.reason??null})
   if(result.kind!=='optimized'||!(result.bytes instanceof ArrayBuffer)||!result.bytes.byteLength)throw Error('Eligible synthetic '+original.cat+' upload rejected '+n+': '+(result.reason||'invalid result'))
   const photo=result.mode==='photo';if(photo&&!original.cat.startsWith('photo'))throw Error('Study image was destructively classified as photo: '+n)
   const paper=result.mode==='paper';if(paper&&original.cat!=='scanned-png')throw Error('Paper optimization escaped scanned PNG class '+n)
   const chosen=new Blob([result.bytes],{type:'image/webp'}),decision=photo?'photo':paper?'paper':'lossless'
   if(chosen.size>300000)throw Error('Eligible synthetic fixture exceeds mandatory 300 KB cap '+n+': '+chosen.size+' bytes; benchmark fails, rejected input not counted as savings')
   // Mandatory WebP output is independently decoded for the sample set.
   // All ordinary nonphoto outcomes must preserve original dimensions;
   // photo route may use verified single bounded downsample.
   if(!photo&&(result.width!==original.width||result.height!==original.height))throw Error('Study image geometry changed '+n)
   if(result.width>original.width||result.height>original.height||result.width<=0||result.height<=0)throw Error('Invalid optimized dimensions '+n)
   const selectedHash=await digest(await chosen.arrayBuffer())
   const group=decisionGroups[original.cat]??={count:0,originalBytes:0,storedBytes:0,optimized:0,photo:0,paper:0,lossless:0,perAssetSavings:[]}
   group.count++;group.originalBytes+=source.size;group.storedBytes+=chosen.size;group.optimized++;group[decision]++;group.perAssetSavings.push(100*(1-chosen.size/source.size))
   if(n<12||paper){t=performance.now();const b=await nativePixels(chosen),a=await nativePixels(source,b.w,b.h);if(b.w!==result.width||b.h!==result.height)throw Error('Independent WebP decode dimensions differ '+n)
    if(source.type==='image/jpeg'){const defaultSource=await nativePixels(source,b.w,b.h,'default'),defaultOutput=await nativePixels(chosen,undefined,undefined,'default');if(defaultSource.rgbaSha!==a.rgbaSha||defaultOutput.rgbaSha!==b.rgbaSha)throw Error('Independent default/no-conversion color mismatch for JPEG source or WebP output '+n);await window.__studyBenchmarkImageEvent({phase:'independent-default-color-verified',index:n,category:original.cat,sourceDefaultRGBA:defaultSource.rgbaSha,outputDefaultRGBA:defaultOutput.rgbaSha,sourceDefaultEqualsNone:true,outputDefaultEqualsNone:true})}
    if(!photo&&!paper){if(a.w!==original.width||a.h!==original.height||a.rgbaSha!==b.rgbaSha)throw Error('Independent exact study RGBA mismatch '+n)}
    let metrics=null
    if(paper){
     // Independent verification: construct a summed-area mask of all
     // nonpaper pixels and strong edges, then verify every changed pixel
     // is outside a 2px halo, has the same alpha, and a shared RGB delta <=2.
     const w=a.w,h=a.h,mask=new Uint8Array(w*h),prefix=new Uint32Array((w+1)*(h+1)),src=a.data,dst=b.data
     const edge=(i,j)=>Math.max(...[0,1,2].map(k=>Math.abs(src[4*i+k]-src[4*j+k])))>=18
     for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,rgb=[src[4*i],src[4*i+1],src[4*i+2]];if(src[4*i+3]!==255||Math.min(...rgb)<205||Math.max(...rgb)-Math.min(...rgb)>20)mask[i]=1;if(x+1<w&&edge(i,i+1))mask[i]=mask[i+1]=1;if(y+1<h&&edge(i,i+w))mask[i]=mask[i+w]=1}
     for(let y=1;y<=h;y++)for(let x=1;x<=w;x++){const i=y*(w+1)+x;prefix[i]=mask[(y-1)*w+x-1]+prefix[i-1]+prefix[i-w-1]-prefix[i-w-2]}
     let changed=0,protectedCount=0,sum=0,sq=0,max=0
     for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=4*(y*w+x),x0=Math.max(0,x-2),x1=Math.min(w,x+3),y0=Math.max(0,y-2),y1=Math.min(h,y+3),protectedArea=prefix[y1*(w+1)+x1]-prefix[y0*(w+1)+x1]-prefix[y1*(w+1)+x0]+prefix[y0*(w+1)+x0],delta=dst[i]-src[i];if(protectedArea)protectedCount++;if(src[i+3]!==dst[i+3]||dst[i+1]-src[i+1]!==delta||dst[i+2]-src[i+2]!==delta||Math.abs(delta)>2||(protectedArea&&delta))throw Error('Paper scan pixel guard failed '+n+' '+x+','+y);if(delta)changed++;max=Math.max(max,Math.abs(delta));sum+=Math.abs(delta);sq+=delta*delta}
     metrics={mae:sum/(w*h),psnr:sq===0?99:10*Math.log10(255*255*w*h/sq),maxChannelDelta:max,protectedCount,changed,protectedExact:true};if(!changed||!protectedCount||metrics.psnr<45||metrics.mae>1.2)throw Error('Independent paper quality gate failed '+JSON.stringify({n,metrics}))
    }
    if(photo){let sum=0,sq=0,count=0;const hist=new Uint32Array(256);for(let i=0;i<a.data.length;i+=4){if(a.data[i+3]!==255||b.data[i+3]!==255)throw Error('Photo alpha changed');for(let k=0;k<3;k++){const d=Math.abs(a.data[i+k]-b.data[i+k]);sum+=d;sq+=d*d;hist[d]++;count++}}let h=0,p95=0;for(;p95<255;p95++){h+=hist[p95];if(h>=count*.95)break}metrics={mae:sum/count,psnr:sq===0?99:10*Math.log10(255*255/(sq/count)),p95};if(metrics.mae>6||metrics.psnr<32||metrics.p95>16)throw Error('Independent visual quality gate failed '+JSON.stringify({n,metrics}))}
    sampleVerifyElapsedMs+=performance.now()-t;const proof={index:n,category:original.cat,decision,sourceRGBAHash:a.rgbaSha,storedRGBAHash:b.rgbaSha,metrics,sourceDimensions:[original.width,original.height],storedDimensions:[b.w,b.h]};pixelSamples.push(proof);await window.__studyBenchmarkImageEvent({phase:'independent-verified',...proof})}
   const name='qa-image-'+pad(n)+'.webp'
   originalStats.push({id:'qa-asset-'+pad(n),name:'qa-image-'+pad(n)+(source.type==='image/jpeg'?'.jpg':'.png'),mime:source.type,size:source.size,sha256:originalHash,category:original.cat,decision})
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
   const sample=(await read('assets','get','qa-asset-0000')).blob,bitmap=await createImageBitmap(sample);if(bitmap.width!==1280||bitmap.height!==800)throw Error('Invalid WebP fixture');bitmap.close()
   const sorted=entries.sort((a,b)=>a.id.localeCompare(b.id))
   if(new Set(hashes.map(h=>h.hash)).size!==count||new Set(originalStats.map(h=>h.sha256)).size!==count)throw Error('Duplicate fixture image hash')
   const totalOptimized=Object.values(decisionGroups).reduce((n,g)=>n+g.optimized,0)
   if(totalOptimized===0)throw Error('Actual production optimizer did not choose any verified smaller image; cannot claim optimized dataset')
   return {entries:sorted,assets:hashes,mediaBytes,originalStats,decisionGroups,pixelSamples,ingestion:{actualProductionWorker:true,studyFixturePhotoOptimized:0,paperOptimized:Object.values(decisionGroups).reduce((n,g)=>n+g.paper,0),photoOptimized:Object.values(decisionGroups).reduce((n,g)=>n+g.photo,0),acceptedCount:count,rejectedCount:0,workerElapsedMs:Math.round(workerElapsedMs*100)/100,generationElapsedMs:Math.round(generationElapsedMs*100)/100,independentSampleVerifyMs:Math.round(sampleVerifyElapsedMs*100)/100,totalOptimized,totalKept:count-totalOptimized},counts:{entries:sorted.length,assets:hashes.length,cards:sorted.filter(e=>e.type==='card').length,folders:sorted.filter(e=>e.type==='folder').length,concepts:sorted.filter(e=>e.type==='concept').length,flowcharts:sorted.filter(e=>e.type==='flowchart').length,stickyNotes:sorted.filter(e=>e.label==='Study Desktop Sticky Note v1').length}}
  }finally{stop();db.close()}
 },{count,perImage,seedWatchdogMs})
 report.measurements.seedMs=ms(seedStart);report.fixture={...report.fixture,...expected.counts,mediaBytes:expected.mediaBytes,minImageBytes:Math.min(...expected.assets.map(a=>a.size)),maxImageBytes:Math.max(...expected.assets.map(a=>a.size)),uniqueHashes:expected.assets.length}
 assert.equal(expected.assets.length,count)
 assert.ok(workers.some(u=>u.endsWith('/image-optimizer-worker.js')),'Actual browser image optimizer worker not observed')
 const originalMediaBytes=expected.originalStats.reduce((n,a)=>n+a.size,0)
 const manifestHash=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex')
 report.fixture.originalUniqueHashes=new Set(expected.originalStats.map(a=>a.sha256)).size;report.fixture.storedUniqueHashes=new Set(expected.assets.map(a=>a.hash)).size
 assert.equal(report.fixture.originalUniqueHashes,count);assert.equal(report.fixture.storedUniqueHashes,count)
 report.fixture.originalManifestSha256=manifestHash(expected.originalStats.map(({id,name,mime,size,sha256,category})=>({id,name,mime,size,sha256,category})))
 report.fixture.storedManifestSha256=manifestHash(expected.assets.map(({id,name,mime,size,hash})=>({id,name,mime,size,hash})))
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
  await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  report.measurements.restartAfterIngestMs=ms(reopenStart)
 }else{
  await page.reload({waitUntil:'domcontentloaded'});await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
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
 report.originalInputBaseline={definition:'Original upload source media plus canonical UTF-8 JSON with original asset metadata; before smart ingestion, not original-byte restore target after approved image conversion',mediaBytes:originalMediaBytes,structuredBytes:originalStructure,totalBytes:originalMediaBytes+originalStructure}
 if(stress3200){const required=4*report.rawBaseline.totalBytes+1024**3,available=report.storageAfterSeed.estimate.quota-report.storageAfterSeed.estimate.usage;Object.assign(report.stressSafety,{originRequiredBeforeExportBytes:required,originFreeBeforeExportBytes:available});assert.ok(available>=required,'Insufficient remaining origin quota for four actual stored payload copies and reserve before export')}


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
 await page.evaluate(async()=>{window.__studyBenchPerfEnd('export');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));window.__studyBenchPerfEnd('export')})
 stopSampling();diagnosticPhase='post-export';await sampleMemory('export-complete') // unchanged click-to-completed download + success UI gate
 report.measurements.downloadTransferAfterEventMs=Math.round((report.measurements.downloadCompletedMs-report.measurements.downloadEventMs)*100)/100
 const archive=await stat(downloadPath);report.archive={bytes:archive.size,sha256:await hashFile(downloadPath)}
 report.archive.rawBaselineSavingsBytes=report.rawBaseline.totalBytes-archive.size
 report.archive.rawBaselineSavingsPercent=Math.round((1-archive.size/report.rawBaseline.totalBytes)*1e6)/1e4
 report.archive.originalInputToBackupSavingsBytes=report.originalInputBaseline.totalBytes-archive.size
 report.archive.originalInputToBackupSavingsPercent=Math.round((1-archive.size/report.originalInputBaseline.totalBytes)*1e6)/1e4
 report.archive.target60PercentMet=report.archive.originalInputToBackupSavingsPercent>=60;report.archive.target70PercentMet=report.archive.originalInputToBackupSavingsPercent>=70

 assert.ok(workers.slice(workerStart).some(u=>u.endsWith('/backup-worker.js')),'No browser backup worker observed during export')
 const opfs=await page.evaluate(async()=>{const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('study-desktop-portable-downloads-v1'),matches=[];for await(const [n,h]of dir.entries())if(n.endsWith('.ready.json')){const marker=JSON.parse(await(await h.getFile()).text());if(!/^backup-[0-9a-f-]{36}$/.test(marker.id)||n!==marker.id+'.ready.json')throw Error('Unexpected OPFS marker identity');const f=await(await dir.getFileHandle(marker.id+'.sdesk')).getFile();matches.push({marker,bytes:f.size,observedFromExportClickMs:Math.round((performance.now()-window.__studyBenchTrace.operations.export.start)*100)/100})}return matches})
 assert.equal(opfs.length,1);assert.equal(opfs[0].marker.status,'complete');assert.equal(opfs[0].bytes,archive.size)
 report.phases=await page.evaluate(()=>window.__studyBenchTrace)
 assert.ok(report.phases.operations.export,'Export trusted click instrumentation missing')
 report.phases.exportMarker={appCreatedAtEpochMs:opfs[0].marker.createdAt,appCreatedAtFromClickMs:opfs[0].marker.createdAt-report.phases.operations.export.clickEpochMs,markerBytes:opfs[0].bytes,postGateReadElapsedMs:opfs[0].observedFromExportClickMs,firstPolledObservation:report.phases.operations.export.events.find(e=>e.event==='opfs-ready-marker-observed')||null,observation:'Marker timestamp is taken before final marker write/close; poll observes complete marker later, not exact application completion; post-gate read is always recorded and may occur after download/checksum verification.'}
 await page.evaluate(()=>window.__studyBenchStopMarker())
 report.storageAfterExport=await snapshotStorage()
 if(stress3200){const required=2*report.rawBaseline.totalBytes+1024**3,available=report.storageAfterExport.estimate.quota-report.storageAfterExport.estimate.usage;Object.assign(report.stressSafety,{originRequiredBeforeImportBytes:required,originFreeBeforeImportBytes:available});assert.ok(available>=required,'Insufficient remaining origin quota for two actual stored payload copies and reserve before import')}
 if(await disk()<estimatedMedia*3+2*1024**3)throw Error('Disk guard before import: insufficient capacity for named download copy and staged library')
 const namedPath=join(scratch,'benchmark.dc'),copyStart=performance.now()
 await download.saveAs(namedPath);report.measurements.namedDownloadCopyMs=ms(copyStart) // test harness only; not part of export/import timing.
 assert.equal((await stat(namedPath)).size,archive.size)
 if(await disk()<estimatedMedia*2+2*1024**3)throw Error('Disk guard after named download copy')
 // Actual file picker, worker decode, staged verification, explicit user confirmation and activation.
 startSampling('timed-import-verification')
 const importStart=performance.now(),importWorkerStart=workers.length,picker=page.waitForEvent('filechooser').then(chooser=>{report.measurements.importFileChooserEventMs=ms(importStart);return chooser})
 await click(dlg,'Import Study Desktop backup');await(await picker).setFiles(namedPath)
 report.measurements.importFileSelectedMs=ms(importStart)
 await dlg.getByText('Backup verified.',{exact:true}).waitFor({state:'visible',timeout:15*60_000})
 report.measurements.importVerifyMs=ms(importStart)
 await page.evaluate(async()=>{window.__studyBenchPerfEnd('import');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));window.__studyBenchPerfEnd('import')})
 stopSampling();diagnosticPhase='verified-staging';await sampleMemory('import-verified')
 const importTrace=await page.evaluate(()=>window.__studyBenchTrace)
 assert.ok(importTrace.operations.import,'Import trusted click instrumentation missing')
 report.phases.operations.import=importTrace.operations.import;report.phases.fallbacks=importTrace.fallbacks
 report.responsiveness={...importTrace.responsiveness,scope:'Observed timed export/download and import verification document; activation new-document interval reported separately, no physical device or universal smoothness guarantee'}
 assert.ok(workers.slice(importWorkerStart).some(u=>u.endsWith('/backup-worker.js')),'No browser backup worker observed during import')
 assert.deepEqual(await page.evaluate(()=>window.__benchFallback),[],'Backup worker switched to compatibility compression')
 // New-document responsiveness after verified activation is separate from
 // the old-page export/import intervals. No synchronous geometry reads.
 await context.addInitScript(()=>{const perf={supported:PerformanceObserver.supportedEntryTypes??[],longTasks:[],loafs:[],overflow:false};window.__studyActivationPerf=perf;const observers=[];const record=(type,entries)=>{const list=type==='longtask'?perf.longTasks:perf.loafs;for(const e of entries){if(list.length>=500){perf.overflow=true;break}list.push({startMs:e.startTime,durationMs:e.duration,blockingMs:e.blockingDuration??null})}};for(const type of ['longtask','long-animation-frame'])if(perf.supported.includes(type)){const observer=new PerformanceObserver(list=>record(type,list.getEntries()));observer.observe({type,buffered:true});observers.push({type,observer})}window.__studyActivationPerfEnd=()=>{for(const {type,observer} of observers){record(type,observer.takeRecords());observer.disconnect()}return perf}})
 const confirmation=dlg.getByRole('textbox',{name:'Confirm verified backup replacement',exact:true})
 assert.equal(await button(dlg,'Replace with verified backup').isEnabled(),false);await confirmation.fill('REPLACE')
 startSampling('timed-activation-and-first-usable')
 const activationStart=performance.now(),navigation=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame(),timeout:15*60_000}).then(frame=>{report.measurements.activationNavigationCommitMs=ms(activationStart);return frame})
 await click(dlg,'Replace with verified backup');await navigation;await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 report.measurements.activateAndReloadMs=ms(activationStart)
 report.phases.activation={navigationCommitMs:report.measurements.activationNavigationCommitMs,firstDesktopVisibleMs:report.measurements.activateAndReloadMs,clock:'Node monotonic elapsed from verified activation click'}
 report.measurements.importVerifyPlusReloadMs=Math.round((report.measurements.importVerifyMs+report.measurements.activateAndReloadMs)*100)/100
 await usableNote()
 report.measurements.firstRestoredNoteUsableMs=ms(activationStart)
 report.responsiveness.activationNewDocument=await page.evaluate(async()=>{const end=performance.now();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const perf=window.__studyActivationPerfEnd?.();if(!perf)return {supported:[],scope:'unavailable'};return {...perf,longTasks:perf.longTasks.filter(e=>e.startMs<end),loafs:perf.loafs.filter(e=>e.startMs<end),firstUsableDocumentMs:end,scope:'New document navigation through first restored usable note; excludes old document before navigation'}})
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
 report.integrity={allRecordFieldsExact:true,allStoredImageHashesExact:true,allImageHashesExact:true,independentOriginalVsStoredSamples:{losslessRGBAExact:expected.pixelSamples.filter(x=>x.decision==='lossless'&&x.sourceRGBAHash===x.storedRGBAHash).length,paperProtectedPixelsExact:expected.pixelSamples.filter(x=>x.decision==='paper'&&x.metrics?.protectedExact).length,photoQualityVerified:expected.pixelSamples.filter(x=>x.decision==='photo'&&x.metrics&&x.metrics.psnr>=32&&x.metrics.mae<=6&&x.metrics.p95<=16).length,totalSamples:expected.pixelSamples.length},allOriginalFileHashesNotClaimed:true,allRelationshipsExact:true,previousLibraryRetained:true,firstRestoredNoteAndImageUsable:true}
 report.budget={export10s:report.measurements.exportMs<=10000,import30s:report.measurements.importVerifyPlusFirstUsableMs<=30000,full1000ImageTarget:count===1000,claim:'Only observed runner and representative stored-image dataset (ingestion separately timed), not phone guarantee'}
 if(stress3200)report.budget.stress3200={requestedImages:3200,actualOriginalMediaBytes:originalMediaBytes,actualOriginalTotalBytes:report.originalInputBaseline.totalBytes,actualArchiveBytes:archive.size,atLeast1GBOriginalMedia:originalMediaBytes>=1_000_000_000,archiveAtMost300MB:archive.size<=300_000_000,all3200StoredImagesVerified:actual.assets.length===3200,allRecordFieldsExact:true}
 report.measurements.exportMBps=Math.round(expected.mediaBytes/(report.measurements.exportMs/1000)/1e6*100)/100
 report.measurements.importMBps=Math.round(expected.mediaBytes/(report.measurements.importVerifyPlusFirstUsableMs/1000)/1e6*100)/100
 if(stress3200)report.budget.strictTargetMet=report.budget.export10s&&report.budget.import30s&&report.budget.stress3200.atLeast1GBOriginalMedia&&report.budget.stress3200.archiveAtMost300MB&&report.budget.stress3200.all3200StoredImagesVerified&&report.budget.stress3200.allRecordFieldsExact
 report.status='completed';console.log('PRACTICAL_BENCH_RESULT '+JSON.stringify(report))
 if(stress3200&&!report.budget.strictTargetMet)process.exitCode=1
 if(count>=1000&&(!report.budget.export10s||!report.budget.import30s))console.log('USER TIME TARGET NOT MET in this run; do not claim pass')
 if(stress3200&&(!report.budget.stress3200.atLeast1GBOriginalMedia||!report.budget.stress3200.archiveAtMost300MB))console.log('USER 1GB→300MB SIZE TARGET NOT MET in this run; report actual bytes')
}catch(e){stopSampling();diagnostics.failureCgroup=await cgroupSnapshot();diagnostics.failureChromiumProcesses=await procSnapshot();await sampleMemory('caught-failure',false);if(page&&!page.isClosed())try{const trace=await page.evaluate(()=>window.__studyBenchTrace);if(trace)report.partialPhaseTrace=trace}catch{};report.status='failed';report.error=e.stack||String(e);console.error(report.error);process.exitCode=1}
finally{
 stopSampling();await sampleMemory('before-cleanup',false)
 report.diskBeforeCleanup=await disk().catch(()=>null);report.memoryEnd=memory()
 if(context)await context.close().catch(()=>{})
 if(server?.listening)await new Promise(r=>server.close(r))
 await rm(scratch,{recursive:true,force:true});await writeFile(reportPath,JSON.stringify(report,null,2)+'\n')
 console.log('Report '+reportPath+'; synthetic profile and downloads removed')
}

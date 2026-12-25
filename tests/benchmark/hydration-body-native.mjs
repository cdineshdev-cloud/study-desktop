/** Actual built-app cold hydration benchmark (one body size per isolated run).
 * Exactly 1,000 committed synthetic entries; 993 notes and 7 support rows.
 * No real profiles, schema changes, backup operations, or forced GC.
 * STUDY_HYDRATION_BENCH_ALLOW=YES STUDY_HYDRATION_BODY=short|medium|rich
 * STUDY_HYDRATION_REPORT=path.json (optional), dist is first positional arg.
 * STUDY_HYDRATION_FRESH_PROCESS=YES: medium only, three actual persistent-profile process restarts.
 * No default CI invocation. Never run concurrently with heavyweight jobs.
 */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,statfs,mkdtemp,rm,stat} from 'node:fs/promises'
import {resolve,join,dirname,extname} from 'node:path'
import {tmpdir,totalmem,freemem} from 'node:os'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders} from '../browser/vercel-header-fixture.mjs'
const mode=process.env.STUDY_HYDRATION_BODY??'short',sizes={short:512,medium:8192,rich:32768},units=sizes[mode]
assert.ok(Object.hasOwn(sizes,mode),'Choose one body class: short, medium, rich')
assert.equal(process.env.STUDY_HYDRATION_BENCH_ALLOW,'YES','Explicit disposable test opt-in required')
const fresh=process.env.STUDY_HYDRATION_FRESH_PROCESS==='YES'
assert.ok(!fresh||mode==='medium','Fresh-process benchmark is medium only')
const MiB=1024*1024,noteCount=993,total=1000,repeats=fresh?3:5,dist=resolve(process.argv[2]||'dist'),reportPath=process.env.STUDY_HYDRATION_REPORT
const available=async()=>{try{const m=(await readFile('/proc/meminfo','utf8')).match(/^MemAvailable:\s+(\d+) kB$/m);return m?Number(m[1])*1024:freemem()}catch{return freemem()}}
const startRam=await available(),fs=await statfs(tmpdir()),disk=Number(fs.bavail)*Number(fs.bsize),ramMinimum=3072*MiB,runtimeMinimum=2560*MiB,diskMinimum=1536*MiB
const sw=await readFile(join(dist,'sw.js'),'utf8'),version=sw.match(/const version='([^']+)'/)[1],assets=JSON.parse(sw.match(/const assets=(\[[^\n]+?\])\.map/)[1]),packs=JSON.parse(sw.match(/const packs=(\[[^\n]+\]);/)[1])
const continuousGuard=fresh||process.env.STUDY_HYDRATION_MONITOR==='YES'
const report={status:'started',dist,version,swSha:createHash('sha256').update(sw).digest('hex'),mode,processMode:fresh?'fresh-persistent-process':'document-reload',fixture:{total,notes:noteCount,supportRows:7,htmlUnitsPerNote:units,relationship:'Two nested Notes collections, one linked Sticky, hidden trashed-folder note; same IDs, parent IDs, order and search tokens for all body classes'},host:{total:totalmem(),availableBefore:startRam,ramMinimum,runtimeMinimum,temporaryFree:disk,diskMinimum,continuousGuardMs:continuousGuard?500:null},samples:[],limitations:[fresh?'Three local Chromium cold process restarts of a seeded disposable persistent profile with physically stopped origin; no physical-device/network claim':'Five local Chromium cold document reloads with a previously prepared verified service worker and a seeded disposable library; no physical-device/network claim','IDB seeding bypasses CRUD and is timed separately; no real app data or images','All full canonical entry rows remain resident in production synchronous maps; a future batch optimization can reduce transient allocation only','Renderer V8 heap/backing-storage observations sampled at ~100ms; no process RSS, exact peak, worker heap or forced-GC/leak claim','Long Task observations only where supported; nearest-rank p95 with three or five samples is observed maximum','IDB read-response instrumentation is an additional separate reload, not included in primary latency aggregates; string-unit estimates are not byte-accurate native allocations']}
const publish=async()=>{if(reportPath){const p=resolve(reportPath);await mkdir(dirname(p),{recursive:true});await writeFile(p,JSON.stringify(report,null,2)+'\n')}console.log(JSON.stringify(report,null,2))}
if(startRam<ramMinimum||disk<diskMinimum){report.status='guarded';report.reason='Host RAM/temporary disk reserve';await publish();process.exit(0)}
const required=new Set(['sw.js',...assets.map(a=>a.path.slice(2)),...packs.map(p=>p.path.slice(2))]),prefix='/study-desktop/',requests=[]
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.webmanifest':'application/manifest+json','.bin':'application/octet-stream'}
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||!required.has(leaf)||leaf.includes('/')||leaf.includes('\\'))throw Error('outside build');const b=await readFile(join(dist,leaf));requests.push(leaf);res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(b)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).once('error',j));const url='http://127.0.0.1:'+server.address().port+prefix
const req=createRequire(import.meta.url),{chromium}=req(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
let browser,context,page,cdp,guardTimer,guardBusy=false,guardTripped=false,profile,launches=0,closedContexts=0;const errors=[],offOrigin=[],rare=[0,127,128,255,256,noteCount-1],hidden=517
const id=i=>'n-'+String(i).padStart(5,'0'),label=i=>'Fixture '+String(i).padStart(5,'0')
const heap=async()=>{try{const h=await cdp.send('Runtime.getHeapUsage');return {usedSize:h.usedSize,totalSize:h.totalSize,backingStorageSize:h.backingStorageSize??null}}catch{return null}}
const stats=a=>{const s=[...a].sort((x,y)=>x-y);return {n:s.length,median:s[Math.floor(s.length/2)],p95:s[Math.ceil(s.length*.95)-1],min:s[0],max:s.at(-1)}}
const maxKnown=(a,key)=>{const x=a.filter(Boolean).map(h=>h[key]).filter(Number.isFinite);return x.length?Math.max(...x):null}
const guard=async()=>{const avail=await available();if(avail<runtimeMinimum)throw Object.assign(new Error('Runtime RAM reserve reached'),{guarded:true});return avail}
async function seed(){
 return page.evaluate(async({noteCount,total,units,rare,hidden})=>{
  const open=()=>new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected initialized schema'))}})
  if(localStorage.getItem('study.desktop.active-library.v1'))throw Error('Unexpected existing active library selector')
  const db=await open(),readCount=()=>new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').count();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
  const put=rows=>new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');for(const row of rows)tx.objectStore('entries').add(row);tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})
  const enc=new TextEncoder(),hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('')
  const hash=async x=>hex(await crypto.subtle.digest('SHA-256',enc.encode(x)))
  const canonical=x=>JSON.stringify(Object.keys(x).sort().map(k=>[k,x[k]]))
  const manifest=[],rowsMeta=[],started=performance.now()
  const commit=async rows=>{for(const r of rows){const digest=await hash(canonical(r));manifest.push({id:r.id,digest});rowsMeta.push({id:r.id,parentId:r.parentId,type:r.type,order:r.order,trash:r.trash??null,link:r.trick??null})}await put(rows)}
  const row=(id,parentId,type,name,order,extra={})=>({id,parentId,type,name,order,updated:1700000000000+order,...extra})
  const support=[
    row('f-root','','folder','Benchmark Root',1),
    row('f-hidden','','folder','Hidden',2,{trash:1700000000000}),
    row('f-nested','f-root','folder','Benchmark Nested',10),
    row('notes-a','f-root','notes','Alpha',20),
    row('stickies','f-root','stickies','Attention',30),
    row('notes-b','f-nested','notes','Beta',40),
    row('s-00000','stickies','note','Synthetic linked reminder',50,{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>Exact linked synthetic reminder தமிழ்</p>',trick:'study-note-link:v1:n-00000'}),
  ]
  let unitsTotal=0
  try{
   if(await readCount()!==0)throw Error('Disposable profile not empty')
   await commit(support)
   for(let at=0;at<noteCount;at+=32){
    const batch=[];for(let i=at;i<Math.min(noteCount,at+32);i++){
     const suffix=String(i).padStart(5,'0'),name='Fixture '+suffix
     const start='<p>Canonical synthetic note '+suffix+' தமிழ் English Café.</p>'+(rare.includes(i)||i===hidden?'<p>boundary hydration anchor</p>':'')
     const para='<p>Regular study example: தமிழ் குறிப்பு <strong>important</strong> and <em>practice</em> with &amp; a list of facts.</p>'
     let html=start+para.repeat(Math.max(0,Math.floor((units-start.length-7)/para.length)))
     const tail=units-html.length;if(tail>=7)html+='<p>'+'x'.repeat(tail-7)+'</p>';else html=html.replace(/<\/p>$/, 'x'.repeat(tail)+'</p>')
     if(html.length!==units)throw Error('Fixture body unit mismatch')
     unitsTotal+=html.length
     batch.push(row('n-'+suffix,i===hidden?'f-hidden':i%2===0?'notes-a':'notes-b','note',name,100+i,{updated:1700001000000+noteCount-i,html}))
    }
    await commit(batch);if(performance.now()-started>60000)throw Error('Synthetic seed/expected digest time cap')
   }
   if(await readCount()!==total)throw Error('Fixture record count mismatch')
   const sort=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;manifest.sort(sort);rowsMeta.sort(sort)
   return {records:manifest.length,ms:performance.now()-started,bodyUtf16Units:unitsTotal,canonicalSha:await hash(JSON.stringify(manifest)),relationshipSha:await hash(JSON.stringify(rowsMeta))}
  }finally{db.close()}
 },{noteCount,total,units,rare,hidden})
}
async function snapshot(){
 return page.evaluate(async()=>{
  const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected initialized schema'))}})
  const enc=new TextEncoder(),hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(x))),v=>v.toString(16).padStart(2,'0')).join('')
  const read=after=>new Promise((ok,bad)=>{const tx=db.transaction('entries','readonly'),rq=tx.objectStore('entries').getAll(after===null?null:IDBKeyRange.lowerBound(after,true),32);rq.onsuccess=()=>ok(rq.result);rq.onerror=()=>bad(rq.error)})
  const manifest=[],meta=[];let after=null,bodyUtf16Units=0,started=performance.now(),prefsSelection=localStorage.getItem('study.desktop.active-library.v1')
  try{
   for(;;){const page=await read(after);if(!page.length)break;for(const r of page){if(after!==null&&r.id<=after)throw Error('Nonmonotonic durable ID');after=r.id;manifest.push({id:r.id,digest:await hash(JSON.stringify(Object.keys(r).sort().map(k=>[k,r[k]])))});meta.push({id:r.id,parentId:r.parentId,type:r.type,order:r.order,trash:r.trash??null,link:r.trick??null});if(r.id.startsWith('n-'))bodyUtf16Units+=(r.html??'').length}if(manifest.length>1000||performance.now()-started>60000)throw Error('Unexpected snapshot size/time')}
   return {records:manifest.length,bodyUtf16Units,canonicalSha:await hash(JSON.stringify(manifest)),relationshipSha:await hash(JSON.stringify(meta)),selection:prefsSelection}
  }finally{db.close()}
 })
}
async function closeCurrent(){
 const c=context,b=browser;context=undefined;browser=undefined;page=undefined;cdp=undefined
 try{if(c){await c.close();closedContexts++}}finally{await b?.close()}
}
async function stopServer(){
 if(server.listening)await new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections?.()})
 assert.equal(server.listening,false)
}
async function launchContext(instrumented=false){
 if(guardTripped)throw Object.assign(Error('Continuous RAM guard'),{guarded:true})
 if(fresh){const ram=await available(),space=await statfs(profile);if(ram<ramMinimum||Number(space.bavail)*Number(space.bsize)<diskMinimum)throw Object.assign(Error('Fresh-process launch RAM/disk guard'),{guarded:true})}
 const opts={headless:true,executablePath:process.env.STUDY_CHROMIUM}
 if(fresh){assert.ok(!context&&!browser,'Previous process not closed');context=await chromium.launchPersistentContext(profile,{...opts,viewport:{width:1280,height:800},serviceWorkers:'allow'});page=context.pages()[0]||await context.newPage()}
 else{browser=await chromium.launch(opts);context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'allow'});page=await context.newPage()}
 launches++
 if(guardTripped){await closeCurrent();throw Object.assign(Error('Continuous RAM guard'),{guarded:true})}
 page.setDefaultTimeout(90000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())})
 await installTimingProbe();if(instrumented)await installReadProbe()
 cdp=await context.newCDPSession(page)
}
async function cold(instrumented=false){
 let processStarted=null,launchMs=null
 if(fresh){await closeCurrent();assert.equal(server.listening,false);processStarted=performance.now();await launchContext(instrumented);await context.setOffline(true);launchMs=performance.now()-processStarted}
 const ramBefore=await guard(),networkBefore=requests.length,pre=await heap(),started=performance.now(),samples=[]
 let pending=null;const take=()=>{if(!pending)pending=heap().then(x=>{samples.push({atMs:performance.now()-started,heap:x})}).finally(()=>{pending=null})}
 const timer=setInterval(take,100)
 try{
  const response=await (fresh?page.goto(url,{waitUntil:'domcontentloaded'}):page.reload({waitUntil:'domcontentloaded'}));assert.equal(response.status(),200);assert.equal(response.fromServiceWorker(),true)
  await page.locator('#desktop .finder-desktop[role="region"]').waitFor({timeout:90000});const desktopObservedMs=performance.now()-started
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:90000})
  const readyObservedMs=performance.now()-started,processReadyObservedMs=fresh?performance.now()-processStarted:null
  await page.waitForFunction(()=>Number.isFinite(window.__hydrationTiming?.desktop)&&Number.isFinite(window.__hydrationTiming?.shellReady))
  // Let already queued Long Task entries arrive; not part of readiness latency.
  await page.waitForTimeout(100)
  clearInterval(timer);await pending?.catch(()=>{});const timing=await page.evaluate(()=>({...window.__hydrationTiming,readProbe:window.__hydrationReadProbe??null})),after=await heap()
  if(instrumented){assert.ok(timing.readProbe);assert.ok(timing.readProbe.calls.getAll+timing.readProbe.calls.openCursor>0,'No native entry hydration reads observed')}
  assert.ok(fresh?(!server.listening&&requests.length===networkBefore):requests.slice(networkBefore).every(x=>x==='sw.js'),'Unexpected offline network asset request')
  return {instrumented,processLaunch:launches,launchMs,processReadyObservedMs,desktopObservedMs,readyObservedMs,documentTiming:timing,ramBefore,ramAfter:await guard(),rendererBefore:pre,rendererAfter:after,rendererSamples:samples,peakSampledUsedSize:maxKnown([...samples.map(s=>s.heap),after],'usedSize'),peakSampledBackingStorageSize:maxKnown([...samples.map(s=>s.heap),after],'backingStorageSize'),browserServiceWorkerChecks:requests.slice(networkBefore)}
 }finally{clearInterval(timer);await pending?.catch(()=>{})}
}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
async function verifyUi(){
 const desktop=page.getByRole('region',{name:'Desktop',exact:true})
 await btn(desktop,'Benchmark Root — Folder').dblclick();const folder=page.locator('.finder[data-finder-id="f-root"]');await folder.waitFor()
 const folderOrder=await folder.locator('.finder-item[data-file-id]').evaluateAll(a=>a.map(e=>e.getAttribute('data-file-id')))
 assert.deepEqual(folderOrder,['f-nested','notes-a','stickies'])
 await btn(folder,'Benchmark Nested — Folder').dblclick();const nested=page.locator('.finder[data-finder-id="f-nested"]');await nested.waitFor();assert.deepEqual(await nested.locator('.finder-item[data-file-id]').evaluateAll(a=>a.map(e=>e.getAttribute('data-file-id'))),['notes-b'])
 const active=page.locator('.window.active:not([hidden])');for(let i=0;i<3&&await active.count();i++)await btn(active,'Close window').click();assert.equal(await active.count(),0,'Unexpected extra folder windows')
 await desktop.focus();await desktop.press('Control+k');const spot=page.getByRole('dialog',{name:'Spotlight'}),input=spot.getByRole('searchbox',{name:'Search Study Desktop'});await input.waitFor()
 const query=async(q,expected)=>{await input.fill(q);await page.waitForFunction(q=>document.querySelector('dialog[open] #results')?.dataset.searchQuery===q&&document.querySelector('dialog[open] #results')?.dataset.searchComplete==='true',q,{timeout:120000});assert.equal(await spot.locator('#results [role="alert"]').count(),0);const labels=await spot.locator('#results .match strong').allTextContents();assert.deepEqual(labels.slice().sort(),expected.slice().sort());return labels}
 const bodyResults=await query('boundary hydration anchor',rare.map(label)),titleResults=await query('fixture 00000',[label(0)])
 await btn(spot,'Close dialog').click();await spot.waitFor({state:'hidden'})
 await btn(desktop,'Benchmark Root — Folder').dblclick();const root=page.locator('.finder[data-finder-id="f-root"]');await root.waitFor();await btn(root,'Alpha.notes — Notes File').dblclick()
 const notes=page.locator('.window.active:not([hidden])[data-entry-id="notes-a"]');await btn(notes,'Open note '+label(0)).click()
 await notes.getByRole('heading',{name:label(0),exact:true}).waitFor();await notes.locator('.notes-reader-body').getByText('Canonical synthetic note 00000 தமிழ் English Café.',{exact:true}).waitFor()
 const paper=notes.locator('.notes-linked-paper');await paper.getByText('Exact linked synthetic reminder தமிழ்',{exact:true}).waitFor();assert.equal(await paper.count(),1)
 return {folderOrder,nested:['notes-b'],bodyResultIds:bodyResults.map(x=>'n-'+x.split(' ').at(-1)),titleResultIds:titleResults.map(x=>'n-'+x.split(' ').at(-1)),openedNote:id(0),linkedSticky:'s-00000',linkedText:true,hiddenExcluded:true}
}
async function installTimingProbe(){
 await page.addInitScript(()=>{
  const state=window.__hydrationTiming={desktop:null,shellReady:null,longSupported:PerformanceObserver.supportedEntryTypes?.includes('longtask')===true,long:[]}
  if(state.longSupported)new PerformanceObserver(list=>{for(const e of list.getEntries())if(state.long.length<256)state.long.push({at:e.startTime,ms:e.duration})}).observe({type:'longtask',buffered:true})
  const update=()=>{if(state.desktop===null&&document.querySelector('#desktop .finder-desktop[role="region"]'))state.desktop=performance.now();if(state.shellReady===null&&document.documentElement?.dataset.studyOffline==='ready')state.shellReady=performance.now();if(state.desktop!==null&&state.shellReady!==null)observer.disconnect()}
  const observer=new MutationObserver(update);observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-study-offline']});update()
 })
}
async function installReadProbe(){
 await page.addInitScript(()=>{
  const probe=window.__hydrationReadProbe={calls:{getAll:0,getAllKeys:0,openCursor:0},pages:[],cursorRows:0,cursorStringUnits:0}
  const units=r=>Object.values(r??{}).reduce((n,v)=>n+(typeof v==='string'?v.length:0),0)
  for(const name of Object.keys(probe.calls)){const original=IDBObjectStore.prototype[name];if(!original)continue;IDBObjectStore.prototype[name]=function(...args){const request=Reflect.apply(original,this,args);if(this.name!=='entries')return request;probe.calls[name]++;if(name==='getAll')request.addEventListener('success',()=>{if(probe.pages.length<256){const rows=request.result;probe.pages.push({rows:rows.length,stringUnits:rows.reduce((n,r)=>n+units(r),0)})}});else if(name==='openCursor')request.addEventListener('success',()=>{if(request.result){probe.cursorRows++;probe.cursorStringUnits+=units(request.result.value)}});return request}}
 })
}
try{
 if(fresh)profile=await mkdtemp(join(tmpdir(),'study-hydration-fresh-'))
 if(continuousGuard)guardTimer=setInterval(async()=>{if(guardBusy||guardTripped)return;guardBusy=true;try{const ram=await available();if(ram<runtimeMinimum){guardTripped=true;report.guardTripAvailable=ram;clearInterval(guardTimer);await closeCurrent().catch(()=>{})}}finally{guardBusy=false}},500)
 await launchContext()
 await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller)
 report.capabilities=await page.evaluate(async()=>({memory:navigator.deviceMemory??null,cores:navigator.hardwareConcurrency,quota:await navigator.storage.estimate(),userAgent:navigator.userAgent}))
 assert.ok(report.capabilities.quota.quota-report.capabilities.quota.usage>=128*MiB,'Origin free quota reserve unavailable')
 await context.setOffline(true);await guard();report.fixture.seed=await seed();assert.equal(report.fixture.seed.records,total);assert.equal(report.fixture.seed.bodyUtf16Units,noteCount*units);await guard()
 const initial=await snapshot();for(const k of ['records','bodyUtf16Units','canonicalSha','relationshipSha'])assert.equal(initial[k],report.fixture.seed[k]);assert.equal(initial.selection,null);report.initialSnapshot=initial
 if(fresh){await closeCurrent();await stopServer();report.offlineSourceStopped=true}
 for(let i=0;i<repeats;i++)report.samples.push(await cold())
 // Separate native-read diagnostic reload. Avoid adding request result scan
 // overhead to primary readiness timing; only scalar string lengths read.
 if(!fresh)await installReadProbe()
 report.instrumented=await cold(true)
 await guard();report.ui=await verifyUi();await guard()
 const final=await snapshot();assert.deepEqual(final,initial,'Committed records, relationships, or active selection changed');report.finalSnapshot=final
 assert.deepEqual(errors,[]);assert.deepEqual(offOrigin,[]);report.errors=errors;report.offOrigin=offOrigin
 report.summary={...(fresh?{freshProcessLaunchMs:stats(report.samples.map(s=>s.launchMs)),freshProcessToReadyMs:stats(report.samples.map(s=>s.processReadyObservedMs))}:{}),desktopObservedMs:stats(report.samples.map(s=>s.desktopObservedMs)),shellReadyObservedMs:stats(report.samples.map(s=>s.readyObservedMs)),documentDesktopMs:stats(report.samples.map(s=>s.documentTiming.desktop)),documentShellReadyMs:stats(report.samples.map(s=>s.documentTiming.shellReady)),peakSampledUsedSize:maxKnown(report.samples.map(s=>({bytes:s.peakSampledUsedSize})),'bytes'),peakSampledBackingStorageSize:maxKnown(report.samples.map(s=>({bytes:s.peakSampledBackingStorageSize})),'bytes'),longTasks:report.samples.map(s=>({supported:s.documentTiming.longSupported,count:s.documentTiming.long.length,maxMs:Math.max(0,...s.documentTiming.long.map(e=>e.ms))})),instrumentedCalls:report.instrumented.documentTiming.readProbe.calls,exactIntegrity:true}
 report.status='complete'
}catch(e){report.status=e.guarded||guardTripped?'guarded':'failed';report.error=guardTripped?'Continuous RAM safety monitor closed disposable browser':String(e.stack||e);if(!e.guarded&&!guardTripped)process.exitCode=1}
finally{
 clearInterval(guardTimer)
 try{await closeCurrent();await stopServer()}catch(e){report.status='failed';report.cleanupError=String(e);process.exitCode=1}
 if(fresh){report.processes={launches,closedContexts};try{if(report.status==='complete')assert.equal(closedContexts,launches);if(profile){await rm(profile,{recursive:true,force:true});report.profileCleanup=await stat(profile).then(()=>false,e=>e.code==='ENOENT');if(!report.profileCleanup)throw Error('Disposable profile still exists')}}catch(e){report.status='failed';report.cleanupError=String(e);process.exitCode=1}}
 await publish()
}

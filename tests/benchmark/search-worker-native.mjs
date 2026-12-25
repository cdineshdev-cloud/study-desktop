/** Actual built-app Spotlight benchmark. Disposable local origin and profile.
 * No source/codec changes, real data, forced worker capability, or persistent index.
 * Opt-in one size per run; compare independent reports (avoid parallel runs).
 * STUDY_SEARCH_BENCH_ROWS=5100|10000 STUDY_SEARCH_BENCH_ALLOW=YES
 * STUDY_SEARCH_BENCH_REPORT=/path/result.json (optional)
 */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,statfs} from 'node:fs/promises'
import {resolve,join,dirname,extname} from 'node:path'
import {tmpdir,totalmem,freemem} from 'node:os'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders} from '../browser/vercel-header-fixture.mjs'
const count=Number(process.env.STUDY_SEARCH_BENCH_ROWS??5100),samples=5
assert.ok([5100,10000].includes(count),'Only bounded 5100/10000 note sizes are allowed')
assert.equal(process.env.STUDY_SEARCH_BENCH_ALLOW,'YES','Explicit disposable runner opt-in required')
const reportPath=process.env.STUDY_SEARCH_BENCH_REPORT,dist=resolve(process.argv[2]||'dist')
const sw=await readFile(join(dist,'sw.js'),'utf8'),version=sw.match(/const version='([^']+)'/)[1],assets=JSON.parse(sw.match(/const assets=(\[[^\n]+?\])\.map/)[1]),packs=JSON.parse(sw.match(/const packs=(\[[^\n]+\]);/)[1])
const available=async()=>{try{const m=(await readFile('/proc/meminfo','utf8')).match(/^MemAvailable:\s+(\d+) kB$/m);return m?Number(m[1])*1024:freemem()}catch{return freemem()}}
const MiB=1024*1024,initialRam=await available(),fs=await statfs(tmpdir()),disk=Number(fs.bavail)*Number(fs.bsize)
const guardRam=(count===10000?5120:3072)*MiB,guardDisk=1536*MiB
const report={status:'started',dist,swSha:createHash('sha256').update(sw).digest('hex'),version,fixture:{notes:count,folders:2,total:count+2,bodyLengths:'mixed short/medium/2.4KiB equivalent repeated HTML; 1/101 rows with entity/unsupported projection; deterministic IDs and Unicode',visibleRarePerQuery:6,hiddenRareExcluded:true},host:{total:totalmem(),availableBefore:initialRam,requiredRam:guardRam,availableDisk:disk,requiredDisk:guardDisk},samples,cold:[],warm:[],controls:{},limitations:['Actual disposable Chromium UI, loopback only, not real phone or network timings','Seeded synthetic IDB records bypass CRUD; no real user data or images','Cold = reload and no observed body worker query before completion; warm = observed non-null worker result and no durable getAllKeys scan','Five samples each; nearest-rank p95 equals maximum, not a population estimate','Renderer V8 backing/heap samples exclude worker heap, process RSS and exact peaks; worker retainedBytes is app estimate','Long Task observer only where supported; no hidden tab or forced capabilities']}
const publish=async()=>{if(reportPath){const p=resolve(reportPath);await mkdir(dirname(p),{recursive:true});await writeFile(p,JSON.stringify(report,null,2)+'\n')}console.log(JSON.stringify(report,null,2))}
if(initialRam<guardRam||disk<guardDisk){report.status='guarded';report.reason='Host RAM or temporary disk reserve';await publish();process.exit(0)}
const required=new Set(['sw.js',...assets.map(a=>a.path.slice(2)),...packs.map(p=>p.path.slice(2))]),prefix='/study-desktop/',requests=[]
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.webmanifest':'application/manifest+json','.bin':'application/octet-stream'}
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||!required.has(leaf)||leaf.includes('/')||leaf.includes('\\'))throw Error('outside build');const bytes=await readFile(join(dist,leaf));requests.push(leaf);res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).once('error',j));const url='http://127.0.0.1:'+server.address().port+prefix
const req=createRequire(import.meta.url),{chromium}=req(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
let browser,context,page,cdp;const errors=[],offOrigin=[],hidden=517
const rareA=[0,255,256,511,512,count-1],rareB=[1,254,257,510,513,count-2],queries=['boundary needle alpha','boundary needle beta']
const id=i=>'n-'+String(i).padStart(5,'0'),label=i=>'Fixture '+String(i).padStart(5,'0'),labelId=x=>'n-'+x.replace(/\.notes$/,'').split(' ').at(-1)
const expected=i=>(i===0?rareA:rareB).map(label).sort()
const heap=async()=>{try{const h=await cdp.send('Runtime.getHeapUsage');return {usedSize:h.usedSize,totalSize:h.totalSize,backingStorageSize:h.backingStorageSize??null}}catch{return null}}
async function metrics(){return page.evaluate(()=>({events:window.__studyPerf.events.length,keys:window.__studyPerf.keys,cursors:window.__studyPerf.cursors,long:window.__studyPerf.long.slice(),longSupported:window.__studyPerf.longSupported,clock:performance.now()}))}
async function openSpotlight(){const desktop=page.getByRole('region',{name:'Desktop',exact:true});await desktop.focus();await desktop.press('Control+k');const dialog=page.getByRole('dialog',{name:'Spotlight'}),input=dialog.getByRole('searchbox',{name:'Search Study Desktop'});await input.waitFor();return {dialog,input}}
const stats=a=>{const sorted=[...a].sort((x,y)=>x-y);return {n:sorted.length,median:sorted[Math.floor(sorted.length/2)],p95:sorted[Math.ceil(sorted.length*.95)-1],min:sorted[0],max:sorted.at(-1)}}
function verifyLabels(labels,expectedLabels){assert.deepEqual(labels.slice().sort(),expectedLabels.slice().sort());assert.equal(new Set(labels).size,labels.length)}
async function runQuery(spot,q,expectedLabels){
 await spot.input.fill('');await page.waitForFunction(()=>!document.querySelector('dialog[open] #results')?.dataset.searchQuery)
 const before=await metrics(),heapBefore=await heap()
 // Observe actual UI publication and genuine Worker/IDB requests. No forced
 // timestamps, content flags, capability overrides, scheduler or source edits.
 await page.evaluate(q=>{const input=document.querySelector('dialog[open] input[aria-label="Search Study Desktop"]'),box=document.querySelector('dialog[open] #results');window.__searchObserver?.disconnect();const m=window.__queryTime={q,start:null,first:null,complete:null};const tick=()=>{if(m.start===null||box.dataset.searchQuery!==q)return;if(m.first===null&&box.querySelector('button.match'))m.first=performance.now()-m.start;if(m.complete===null&&box.dataset.searchComplete==='true')m.complete=performance.now()-m.start};input.addEventListener('input',()=>{m.start=performance.now()},{once:true});window.__searchObserver=new MutationObserver(tick);window.__searchObserver.observe(box,{subtree:true,childList:true,attributes:true,attributeFilter:['data-search-query','data-search-complete']})},q)
 await spot.input.fill(q)
 await page.waitForFunction(q=>window.__queryTime?.q===q&&window.__queryTime.complete!==null,q,{timeout:120000})
 const timing=await page.evaluate(()=>window.__queryTime),labels=await spot.dialog.locator('#results .match strong').allTextContents()
 assert.equal(await spot.dialog.locator('#results [role="alert"]').count(),0)
 verifyLabels(labels.map(x=>x.replace(/\.notes$/,'')),expectedLabels)
 const after=await metrics(),heapAfter=await heap(),events=await page.evaluate(i=>window.__studyPerf.events.slice(i),before.events)
 const queryEvents=events.filter(e=>e.kind==='query'),long=after.long.filter(t=>t.at>=before.clock)
 return {q,firstMs:timing.first,completeMs:timing.complete,labels,ids:labels.map(labelId),keys:after.keys-before.keys,cursors:after.cursors-before.cursors,queryEvents,workerEvents:events,heapBefore,heapAfter,longTasks:long,longSupported:after.longSupported}
}
async function reloadOffline(){const t=performance.now(),before=requests.length,r=await page.reload();assert.equal(r.status(),200);assert.equal(r.fromServiceWorker(),true);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForTimeout(100);assert.ok(requests.slice(before).every(x=>x==='sw.js'),'Unexpected offline server hit');return performance.now()-t}
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.STUDY_CHROMIUM})
 context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'allow'})
 page=await context.newPage();page.setDefaultTimeout(120000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())})
 await page.addInitScript(()=>{
  const state=window.__studyPerf={events:[],keys:0,cursors:0,long:[],longSupported:PerformanceObserver.supportedEntryTypes?.includes('longtask')===true}
  if(state.longSupported)new PerformanceObserver(list=>{for(const e of list.getEntries())if(state.long.length<256)state.long.push({at:e.startTime,ms:e.duration})}).observe({type:'longtask',buffered:true})
  for(const [method,field] of [['getAllKeys','keys'],['openCursor','cursors']]){const original=IDBObjectStore.prototype[method];if(original)IDBObjectStore.prototype[method]=function(...args){if(this.name==='entries')state[field]++;return Reflect.apply(original,this,args)}}
  const OriginalWorker=window.Worker;window.Worker=new Proxy(OriginalWorker,{construct(target,args){const worker=Reflect.construct(target,args);if(!String(args[0]).includes('body-index-worker.js'))return worker
   const inFlight=new Map(),post=worker.postMessage.bind(worker),push=e=>{if(state.events.length<4096)state.events.push(e)}
   worker.postMessage=function(message,...rest){inFlight.set(message.id,{kind:message.kind,query:message.query});push({phase:'send',kind:message.kind,query:message.query,id:message.id,at:performance.now()});return post(message,...rest)}
   worker.addEventListener('message',e=>{const m=e.data,job=inFlight.get(m?.id);if(!job)return;inFlight.delete(m.id);push({phase:'reply',...job,id:m.id,error:m.error??null,result:job.kind==='build'?m.result:Array.isArray(m.result)?{count:m.result.length,ids:m.result}:null,at:performance.now()})});return worker
  }})
 })
 cdp=await context.newCDPSession(page)
 await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 report.capabilities=await page.evaluate(()=>({memory:navigator.deviceMemory??null,cores:navigator.hardwareConcurrency,visible:document.visibilityState==='visible',worker:typeof Worker==='function',getAllKeys:typeof IDBObjectStore.prototype.getAllKeys==='function',estimate:null}))
 report.capabilities.estimate=await page.evaluate(()=>navigator.storage.estimate());assert.ok(report.capabilities.estimate.quota-report.capabilities.estimate.usage>=96*MiB,'Disposable origin quota reserve unavailable')
 await context.setOffline(true)
 const seeding=await page.evaluate(async({count,rareA,rareB,hidden})=>{
  const open=name=>new Promise((ok,bad)=>{const r=indexedDB.open(name);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected initialized schema'))}})
  if(localStorage.getItem('study.desktop.active-library.v1'))throw Error('Unexpected existing library')
  const db=await open('study-desktop'),readCount=()=>new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').count();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
  const put=rows=>new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');for(const row of rows)tx.objectStore('entries').add(row);tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})
  const start=performance.now();let logicalUnits=0
  try{
   if(await readCount()!==0)throw Error('Synthetic profile not empty')
   await put([{id:'root',parentId:'',type:'folder',name:'Synthetic Study',updated:1,order:1},{id:'hidden',parentId:'',type:'folder',name:'Hidden',trash:1,updated:1,order:2}])
   for(let at=0;at<count;at+=128){const rows=[];for(let i=at;i<Math.min(count,at+128);i++){
    const text='ordinary committed networking தமிழ் குறிப்பு Café '+(['short','medium','long'][i%3])+' '+i
    const repeats=[1,14,31][i%3],html='<p>'+text+'</p>'+('<p>Canonical example paragraph with normal study words, a sentence and Tamil தமிழ்.</p>').repeat(repeats)+(i%101===0?'<p>A &amp; B</p>':'')+(rareA.includes(i)||i===hidden?'<p>boundary needle alpha</p>':'')+(rareB.includes(i)||i===hidden?'<p>boundary needle beta</p>':'')
    logicalUnits+=html.length;rows.push({id:'n-'+String(i).padStart(5,'0'),parentId:i===hidden?'hidden':'root',type:'note',name:'Fixture '+String(i).padStart(5,'0'),updated:i+1,order:i+1,html})
   }await put(rows);if(performance.now()-start>60000)throw Error('Synthetic seed time cap')}
   return {ms:performance.now()-start,records:await readCount(),logicalBodyUtf16Units:logicalUnits}
  }finally{db.close()}
 },{count,rareA,rareB,hidden});assert.equal(seeding.records,count+2);report.fixture.seeding=seeding
 for(let i=0;i<samples;i++){
  if(await available()<guardRam-512*MiB)throw Error('Runtime RAM reserve fell below safe continuation guard')
  const startupMs=await reloadOffline(),spot=await openSpotlight(),q=i%2,result=await runQuery(spot,queries[q],expected(q))
  result.startupMs=startupMs;result.path=result.queryEvents.length===0&&result.keys>0?'durable':'mixed-or-undetermined';report.cold.push(result)
 }
 const cap=report.capabilities,positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0
 const eligible=cap.worker&&cap.visible&&(!positive(cap.cores)||cap.cores>2)&&(!positive(cap.memory)||cap.memory>2)
 report.workerEligibility=eligible
 if(eligible){
  // Search schedules normal delayed build; no private worker API invocation.
  const ready=await page.waitForFunction(()=>window.__studyPerf.events.some(e=>e.phase==='reply'&&e.kind==='build'),undefined,{timeout:190000}).then(()=>true,()=>false)
  report.build=await page.evaluate(()=>window.__studyPerf.events.filter(e=>e.kind==='build'))
  const built=ready&&report.build.find(e=>e.phase==='reply'&&e.result?.docs===count+2&&!e.error)
  if(built){
   assert.ok(built.result.retainedBytes<=32*MiB&&built.result.records<=150000&&built.result.uncovered<=1024)
   const spot={dialog:page.getByRole('dialog',{name:'Spotlight'}),input:page.getByRole('dialog',{name:'Spotlight'}).getByRole('searchbox',{name:'Search Study Desktop'})}
   for(let i=0;i<samples;i++){const q=(i+1)%2,result=await runQuery(spot,queries[q],expected(q));const reply=result.queryEvents.find(e=>e.phase==='reply'&&e.result?.count>=6&&!e.error);if(reply){const ids=reply.result.ids;assert.ok(ids.length<=2048&&ids.every((v,i)=>i===0||ids[i-1]<v));assert.ok((q===0?rareA:rareB).map(id).every(v=>ids.includes(v)),'Worker omitted an exact candidate ID')}result.path=reply&&result.keys===0?'worker':'fallback-or-undetermined';report.warm.push(result)}
   // Every visible note matches this >2048 term. Worker must return null,
   // actual committed pager must supply exactly the first 100 visible IDs.
   const broad=await runQuery(spot,'networking',Array.from({length:100},(_,i)=>label(i)));assert.ok(broad.keys>0);assert.ok(broad.queryEvents.some(e=>e.phase==='reply'&&e.result===null&&!e.error),'Broad result did not demonstrate worker refusal')
   assert.equal(await spot.dialog.getByRole('button',{name:'More search results',exact:true}).count(),1)
   await spot.dialog.getByRole('button',{name:'More search results',exact:true}).click();await page.waitForFunction(()=>document.querySelector('dialog[open] #results')?.dataset.searchComplete==='true'&&document.querySelector('dialog[open] button[aria-label="First search results"]'))
   const next=await spot.dialog.locator('#results .match strong').allTextContents();verifyLabels(next.map(x=>x.replace(/\.notes$/,'')),Array.from({length:100},(_,i)=>label(i+100)));report.controls.broad={...broad,nextLabels:next}
   // Two-character search bypasses optional worker. Choose two chars absent
   // from fixture; verify exhaustive no-match and durable requests.
   const short=await runQuery(spot,'zx',[]);assert.equal(short.queryEvents.length,0);assert.ok(short.keys>0);report.controls.short=short
   await spot.input.fill('');await page.waitForFunction(()=>!document.querySelector('dialog[open] #results')?.dataset.searchQuery)
   const beforeCancel=await metrics();await spot.input.fill('zx')
   await page.waitForFunction(keys=>window.__studyPerf.keys>keys&&document.querySelector('dialog[open] #results')?.dataset.searchComplete!=='true',beforeCancel.keys,{timeout:12000})
   await spot.input.fill(queries[0]);await page.waitForFunction(q=>document.querySelector('dialog[open] #results')?.dataset.searchQuery===q&&document.querySelector('dialog[open] #results')?.dataset.searchComplete==='true',queries[0])
   await page.waitForTimeout(180);const cancelled=await spot.dialog.locator('#results .match strong').allTextContents();verifyLabels(cancelled.map(x=>x.replace(/\.notes$/,'')),expected(0));report.controls.cancellation={supersededQuery:'zx',activeDurableRequestObserved:true,finalQuery:queries[0],labels:cancelled,ids:cancelled.map(labelId)}
  }else report.controls.warmUnavailable='No verified build of exact fixture; do not claim warm speed'
 }
 const resultCount=await page.evaluate(async()=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').count();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})}finally{db.close()}})
 assert.equal(resultCount,count+2);assert.deepEqual(errors,[]);assert.deepEqual(offOrigin,[])
 report.dataUnchangedCount=resultCount;report.errors=errors;report.offOrigin=offOrigin
 const cold=report.cold.filter(x=>x.path==='durable'),warm=report.warm.filter(x=>x.path==='worker')
 report.summary={coldClassified:cold.length,warmClassified:warm.length,cold:cold.length?{first:stats(cold.map(x=>x.firstMs)),complete:stats(cold.map(x=>x.completeMs))}:null,warm:warm.length?{first:stats(warm.map(x=>x.firstMs)),complete:stats(warm.map(x=>x.completeMs))}:null}
 report.status=cold.length===samples&&warm.length===samples?'complete':'partial'
}catch(e){report.status='failed';report.error=String(e.stack||e);process.exitCode=1}
finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(r=>server.close(r));await publish()}

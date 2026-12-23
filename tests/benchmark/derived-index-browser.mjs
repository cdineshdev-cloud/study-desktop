/** Diagnostic-only native Worker + real IndexedDB feasibility; no app runtime imports. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,writeFile,statfs} from 'node:fs/promises'
import {resolve,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
assert.equal(process.env.STUDY_DERIVED_NATIVE,'YES','Explicit disposable diagnostic opt-in required')
const n=Number(process.env.STUDY_DERIVED_RECORDS??5000);assert.ok([5000,25000,100000].includes(n))
const free=await statfs(tmpdir(),{bigint:true});assert.ok(free.bavail*free.bsize>1024n*1024n*1024n,'Disposable disk guard')
const here=dirname(fileURLToPath(import.meta.url)),checkout=resolve(here,'../..'),workerSource=await readFile(join(here,'derived-index-worker.mjs'))
// Fail closed if the canonical PR15 parser changes; this test's browser oracle
// must match existing app NFC/lowercase/textarea semantics, not a new tokenizer.
const store=await readFile(join(checkout,'src/storage/store.ts'),'utf8'),entry=await readFile(join(checkout,'src/storage/entry-model.ts'),'utf8')
assert.ok(store.includes("norm=(s:string)=>s.normalize().trim().toLowerCase()"))
assert.ok(store.includes("function plain(html:string){if(!html)return '';const stripped=html.replace(/<[^>]*>/g,' ');if(!/[&<\\r\\n\\0]/.test(stripped))return stripped;decoder.innerHTML=stripped;return decoder.value}"))
assert.ok(store.includes("function content(x:Entry){return norm([x.name,collectionFilename(x.name,x.type),x.label,x.answer,x.trick,plain(x.html||'')].join(' '))}"))
assert.ok(entry.includes("deck:'.terms',notes:'.notes',concepts:'.concept',flowcharts:'.flowchart',stickies:'.sticky'"))
const server=createServer((req,res)=>{if(req.method!=='GET'){res.writeHead(405);return res.end()}if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; worker-src 'self'; connect-src 'self'"});return res.end('<!doctype html><html><head><title>Disposable derived index diagnostic</title></head><body>Diagnostic fixture only</body></html>')}if(req.url==='/derived-index-worker.mjs'){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});return res.end(workerSource)}res.writeHead(404);res.end()})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const origin='http://127.0.0.1:'+server.address().port
let browser,context,cdp,timer,watchdog,sessionId,activeTarget,sampling=false,pendingHeapId=100,startPending,stopping=false
const report={records:n,synthetic:true,physicalDevice:false,diagnosticOnly:true,sameCorpusAsNode:true,workerHeapSamples:[],workerHeapErrors:[],errors:[]}
async function sampleHeap(label){
 if(stopping||sampling||!cdp)return;sampling=true
 try{
  const t=await cdp.send('Target.getTargets'),target=t.targetInfos.find(x=>x.type==='worker'&&x.url===origin+'/derived-index-worker.mjs');if(!target)return;
  if(target.targetId!==activeTarget){if(sessionId)await cdp.send('Target.detachFromTarget',{sessionId}).catch(()=>{});sessionId=(await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false})).sessionId;activeTarget=target.targetId}
  const id=++pendingHeapId,heap=await new Promise((ok,bad)=>{const event=e=>{if(e.sessionId!==sessionId)return;let msg;try{msg=JSON.parse(e.message)}catch{return}if(msg.id!==id)return;cleanup();if(msg.error)bad(Error(msg.error.message));else ok(msg.result)};const timeout=setTimeout(()=>{cleanup();bad(Error('worker heap sample timeout'))},1000);const cleanup=()=>{clearTimeout(timeout);cdp.off('Target.receivedMessageFromTarget',event)};cdp.on('Target.receivedMessageFromTarget',event);cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method:'Runtime.getHeapUsage'})}).catch(e=>{cleanup();bad(e)})})
  if(report.workerHeapSamples.length<300)report.workerHeapSamples.push({label,epochMs:Date.now(),...heap});else report.workerHeapOverflow=true
 }catch(e){if(report.workerHeapErrors.length<8)report.workerHeapErrors.push(String(e.message??e));sessionId=undefined;activeTarget=undefined}finally{sampling=false}
}
try{
 browser=await chromium.launch({headless:true});report.browser=browser.version();context=await browser.newContext({viewport:{width:1280,height:800}})
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
 const page=await context.newPage();page.on('pageerror',e=>report.errors.push(String(e.message)));await page.goto(origin+'/');try{cdp=await browser.newBrowserCDPSession()}catch(e){report.workerHeapErrors.push(String(e.message))}
 await page.exposeFunction('__derivedHeapSample',label=>sampleHeap(label));timer=setInterval(()=>void sampleHeap('periodic'),1000)
 const operation=page.evaluate(async n=>{
  const B=16384,SHARD=1024,enc=new TextEncoder(),norm=s=>s.normalize().trim().toLowerCase(),decoder=document.createElement('textarea'),extensions={deck:'.terms',notes:'.notes',concepts:'.concept',flowcharts:'.flowchart',stickies:'.sticky'};
  function collectionFilename(name,kind){const ext=extensions[kind];return !ext||name.toLowerCase().endsWith(ext)?name:name+ext}
  function plain(html){if(!html)return '';const stripped=html.replace(/<[^>]*>/g,' ');if(!/[&<\r\n\0]/.test(stripped))return stripped;decoder.innerHTML=stripped;return decoder.value}
  function content(x){return norm([x.name,collectionFilename(x.name,x.type),x.label,x.answer,x.trick,plain(x.html||'')].join(' '))}
  const assert=(v,msg)=>{if(!v)throw Error(msg)},same=(a,b,msg)=>assert(a.length===b.length&&a.every((x,i)=>x===b[i]),msg),pad=i=>String(i).padStart(6,'0'),topics=['networking','linux','security','database','compiler','protocol','subnet','storage','memory','routing'];
  const root={id:'p-root',name:'Root',type:'folder',parentId:''},hidden={id:'p-hidden',name:'Hidden',type:'folder',parentId:'p-root',trash:1},nested={id:'p-hidden-child',name:'Nested',type:'folder',parentId:'p-hidden'},parents=new Map([root,hidden,nested].map(x=>[x.id,x]));
  const visible=x=>{if(x.trash)return false;let p=parents.get(x.parentId),depth=0;while(p&&depth++<8){if(p.trash)return false;p=parents.get(p.parentId)}return true};
  function row(i){const p=pad(i),topic=topics[i%topics.length],card=i%10<7;return {id:'d-'+p,parentId:i%47===0?'p-hidden-child':'p-root',type:card?'card':i%10<9?'note':'concept',name:'Study தமிழ் '+p,html:'<p>'+topic+' bodytoken-'+p+' குறிப்பு-'+p+' '+('தமிழ் learning networking practice memory review '+topic+' ').repeat(5)+(i===Math.floor(n/2)?' Café &amp; selective phrase':'')+'</p>'+(i===5?'<p>oversized marker '+('x'.repeat(7000))+'</p>':''),...(card?{answer:'Answer '+p,trick:'Recall '+p}:{}),...(i%53===0?{trash:2}:{})}}
  const req=r=>new Promise((ok,bad)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)}),done=t=>new Promise((ok,bad)=>{t.oncomplete=ok;t.onabort=()=>bad(t.error??Error('abort'));t.onerror=()=>{}});
  const read=(db,tab,method,...a)=>req(db.transaction(tab,'readonly').objectStore(tab)[method](...a));
  const put=async(db,rows)=>{const tx=db.transaction('entries','readwrite'),finished=done(tx);for(const x of rows)tx.objectStore('entries').put(x);await finished};
  const cName='qa-canonical-'+n,dName='qa-derived-'+n,scope0='fixture-'+n+'-'+crypto.randomUUID();let scope=scope0,revision=0,dirty=new Set,worker,serial=0,workerError,requests=new Map;
  const estimate=async()=>{await new Promise(r=>setTimeout(r,100));const e=await navigator.storage.estimate();return {usage:e.usage??null,quota:e.quota??null,indexedDB:e.usageDetails?.indexedDB??null}};
  const beforeStorage=await estimate();const db=await new Promise((ok,bad)=>{const r=indexedDB.open(cName,1);r.onupgradeneeded=()=>r.result.createObjectStore('entries',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
  const perf={supported:PerformanceObserver.supportedEntryTypes??[],events:[],overflow:false,heartbeat:[]},observers=[];
  const record=(type,entries)=>{for(const e of entries){if(perf.events.length>=10000){perf.overflow=true;break}perf.events.push({type,start:e.startTime,duration:e.duration,blocking:e.blockingDuration??null})}};
  for(const type of ['longtask','long-animation-frame'])if(perf.supported.includes(type)){const o=new PerformanceObserver(l=>record(type,l.getEntries()));o.observe({type,buffered:false});observers.push({type,o})}
  let lastBeat=performance.now();const heartbeat=setInterval(()=>{const now=performance.now();if(perf.heartbeat.length<50000)perf.heartbeat.push({start:lastBeat,duration:now-lastBeat});else perf.overflow=true;lastBeat=now},20);
  const phase=async(label,fn)=>{const start=performance.now(),value=await fn(),end=performance.now();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));for(const {type,o}of observers)record(type,o.takeRecords());const events=perf.events.filter(e=>e.start<end&&e.start+e.duration>start),beats=perf.heartbeat.filter(e=>e.start<end&&e.start+e.duration>start);return {label,ms:end-start,value,longTasks:events.filter(e=>e.type==='longtask').length,loafs:events.filter(e=>e.type==='long-animation-frame').length,maxLoaf:Math.max(0,...events.filter(e=>e.type==='long-animation-frame').map(e=>e.duration)),maxHeartbeatGapMs:Math.max(0,...beats.map(e=>e.duration))}}
  function connect(){worker=new Worker('/derived-index-worker.mjs',{type:'module',name:'derived-index-diagnostic'});worker.onmessage=e=>{const q=requests.get(e.data?.id);if(!q)return;requests.delete(e.data.id);clearTimeout(q.timer);if(e.data.error){const error=new Error(e.data.error);error.name=e.data.name??'Error';q.reject(error)}else q.resolve(e.data.result)};worker.onerror=e=>{workerError=e.message;for(const q of requests.values()){clearTimeout(q.timer);q.reject(Error(workerError))}requests.clear()}}
  function ask(type,args={}){const id=++serial,promise=new Promise((resolve,reject)=>{const timer=setTimeout(()=>{requests.delete(id);reject(Error('worker operation timeout '+type))},200000);requests.set(id,{resolve,reject,timer});worker.postMessage({id,type,scope,revision,...args})});return {id,promise}}
  const request=(type,args)=>ask(type,args).promise;
  function stopWorker(){worker?.terminate();for(const q of requests.values()){clearTimeout(q.timer);q.reject(Error('worker stopped'))}requests.clear()}
  async function scan(q){const out=[];let last;for(;;){const rows=await read(db,'entries','getAll',last===undefined?null:IDBKeyRange.lowerBound(last,true),128);for(const x of rows)if(visible(x)&&content(x).includes(q))out.push(x.id);if(rows.length<128)break;last=rows.at(-1).id}return out}
  async function query(raw){const q=norm(raw),rev=revision,expectedScope=scope;const check=()=>assert(revision===rev&&scope===expectedScope,'stale query refused');const r=await request('query',{query:q,dirty:[...dirty]});check();let ids=[];
   if(r.mode!=='candidates')ids=await scan(q);else{assert(r.ids.length<=2048,'candidate cap');for(let at=0;at<r.ids.length;at+=32){const tx=db.transaction('entries','readonly'),object=tx.objectStore('entries'),rows=await Promise.all(r.ids.slice(at,at+32).map(id=>req(object.get(id))));check();for(const x of rows)if(x&&visible(x)&&content(x).includes(q))ids.push(x.id)}}
   check();return {ids,mode:r.mode,candidates:r.ids?.length??null,rarePostingCount:r.rarePostingCount??null,workerMs:r.workerMs}
  }
  const editId='d-'+pad(Math.floor(n/2)),deleted='d-'+pad(Math.floor(n/2)+1);let sourceUnits=0,sourceBytes=0;
  const report={beforeStorage,phases:[],queries:[],faults:{},supported:perf.supported};
  try{
   const seed=await phase('canonical seed',async()=>{await put(db,[root,hidden,nested]);for(let at=0;at<n;at+=256){const rows=[];for(let i=at;i<Math.min(n,at+256);i++){const x=row(i),c=content(x);sourceUnits+=c.length;sourceBytes+=enc.encode(c).length;rows.push(x)}await put(db,rows)}return await read(db,'entries','count')});assert(seed.value===n+3,'seed count');report.phases.push(seed);report.sourceUnits=sourceUnits;report.sourceBytes=sourceBytes;report.afterSeedStorage=await estimate();
   connect();await request('init',{canonical:cName,derived:dName});await window.__derivedHeapSample('worker before build');const build=await phase('derived build',()=>request('build'));await window.__derivedHeapSample('worker after build');assert(build.value.docs===n+3&&build.value.uncovered>=2,'coverage including oversized and entity');assert(build.value.logicalBytes<=32*1024*1024&&build.value.records<=150000,'packed cap');report.phases.push(build);report.index=build.value;report.afterIndexStorage=await estimate();
   const mid=Math.floor(n/2),selectMid=mid+11,targets=[['selective-en','bodytoken-'+pad(selectMid)],['selective-ta','குறிப்பு-'+pad(selectMid)],['common-en','networking'],['common-ta','தமிழ்'],['short-en','ab'],['short-ta','க'],['missing','absent-zz-xy'],['entity','Café & selective'],['oversized','oversized marker']];
   for(const [label,q]of targets){const oracle=await phase('oracle '+label,()=>scan(norm(q)));const samples=[];let result;for(let i=0;i<(label.startsWith('selective')?3:1);i++){const measured=await phase('query '+label,()=>query(q));result=measured.value;same(result.ids,oracle.value,label+' differs');samples.push({ms:measured.ms,mode:result.mode,candidates:result.candidates,rarePostingCount:result.rarePostingCount,workerMs:result.workerMs,longTasks:measured.longTasks,loafs:measured.loafs,maxLoaf:measured.maxLoaf,maxHeartbeatGapMs:measured.maxHeartbeatGapMs})}report.queries.push({label,q,resultCount:oracle.value.length,oracleMs:oracle.ms,oracleLongTasks:oracle.longTasks,oracleLoafs:oracle.loafs,samples,p95:Math.max(...samples.map(x=>x.ms))})}
   const edit=await read(db,'entries','get',editId),editStart=performance.now();await put(db,[{...edit,html:'<p>brandnew exact தமிழ்சோதனை marker</p>',trash:undefined,parentId:'p-root'}]);dirty.add(editId);revision++;report.editMs=performance.now()-editStart;same((await query('brandnew exact')).ids,await scan(norm('brandnew exact')),'edit overlay');
   const tx=db.transaction('entries','readwrite'),finished=done(tx);tx.objectStore('entries').delete(deleted);await finished;dirty.add(deleted);revision++;same((await query('bodytoken-'+pad(mid+1))).ids,await scan(norm('bodytoken-'+pad(mid+1))),'delete overlay');
   await put(db,[{id:'z-new',type:'note',name:'Fresh',parentId:'p-root',html:'<p>new exact created marker</p>'}]);dirty.add('z-new');revision++;same((await query('created marker')).ids,await scan(norm('created marker')),'add overlay');report.faults.editDeleteAdd=true;
   let stale=query('bodytoken-'+pad(mid));revision++;try{await stale;throw Error('stale revision accepted')}catch(e){assert(e.message==='stale query refused','wrong stale revision error')}stale=query('bodytoken-'+pad(mid));scope='changed';try{await stale;throw Error('stale scope accepted')}catch(e){assert(e.message==='stale query refused','wrong stale scope error')}scope=scope0;report.faults.staleRevisionAndScope=true;
   assert((await request('reopen')).trusted,'same live generation lost');same((await query('brandnew exact')).ids,[editId],'same-session reopen');report.faults.sameSessionReopen=true;
   const corruptQuery='bodytoken-'+pad(mid+11);await request('corrupt',{query:corruptQuery});const corrupt=await query(corruptQuery);assert(corrupt.mode==='fallback:posting-count','corrupt posting not refused');same(corrupt.ids,await scan(norm(corruptQuery)),'corrupt fallback');report.faults.corruptPosting=true;
   stopWorker();connect();await request('init',{canonical:cName,derived:dName});dirty.clear();const cold=await query('brandnew exact');assert(cold.mode==='fallback:untrusted','cold index trusted');same(cold.ids,[editId],'cold fallback');report.faults.coldUntrusted=true;
   const count=await read(db,'entries','count');await request('clear');assert(await read(db,'entries','count')===count,'derived clear changed canonical');report.afterClearStorage=await estimate();report.faults.derivedClear=true;
   try{await request('build',{testCapBytes:1024});throw Error('capacity guard not triggered')}catch(e){assert(e.message==='index capacity guard','unexpected cap error')}assert((await query('brandnew exact')).mode==='fallback:untrusted','cap failure index trusted');report.faults.cap=true;
   try{await request('build',{testQuota:true});throw Error('quota fault not triggered')}catch(e){assert(e.name==='QuotaExceededError','unexpected quota error')}assert((await query('brandnew exact')).mode==='fallback:untrusted','quota failure index trusted');report.faults.injectedQuota=true;
   const cancel=ask('build');worker.postMessage({type:'cancel',id:cancel.id});try{await cancel.promise;throw Error('cancel accepted')}catch(e){assert(e.name==='AbortError','unexpected cancel error')}assert((await query('brandnew exact')).mode==='fallback:untrusted','cancelled index trusted');assert(await read(db,'entries','count')===count,'faults changed canonical');report.faults.abort=true;
   report.integrity=true;report.observerOverflow=perf.overflow;report.logicalVsNormalizedBytes=report.index.logicalBytes/sourceBytes;report.originUsageDelta=report.afterIndexStorage.usage!==null&&report.afterSeedStorage.usage!==null?report.afterIndexStorage.usage-report.afterSeedStorage.usage:null;report.indexedDbUsageDelta=report.afterIndexStorage.indexedDB!==null&&report.afterSeedStorage.indexedDB!==null?report.afterIndexStorage.indexedDB-report.afterSeedStorage.indexedDB:null;
   return report
  }finally{stopWorker();db.close();clearInterval(heartbeat);for(const {o}of observers)o.disconnect();await new Promise(r=>{const a=indexedDB.deleteDatabase(dName);a.onsuccess=a.onerror=a.onblocked=()=>r()});await new Promise(r=>{const a=indexedDB.deleteDatabase(cName);a.onsuccess=a.onerror=a.onblocked=()=>r()})}
 },n)
 const watchdogPromise=new Promise((_,reject)=>{watchdog=setTimeout(()=>reject(Error('Native diagnostic total time guard')),20*60_000)})
 report.result=await Promise.race([operation,watchdogPromise]);assert.equal(report.result.integrity,true);assert.deepEqual(report.errors,[]);report.status='completed'
}catch(e){report.status='failed';report.error=String(e?.stack??e);process.exitCode=1}
finally{
 stopping=true;clearInterval(timer);clearTimeout(watchdog);if(sessionId)await cdp?.send('Target.detachFromTarget',{sessionId}).catch(()=>{});await cdp?.detach().catch(()=>{});await context?.close().catch(()=>{});await browser?.close().catch(()=>{});server.closeAllConnections?.();await new Promise(ok=>server.close(ok))
 report.workerHeapSampled=report.workerHeapSamples.length>0;report.workerHeapPeakBytes=report.workerHeapSampled?Math.max(...report.workerHeapSamples.map(x=>x.usedSize??0)):null;
 console.log('DERIVED_INDEX_NATIVE '+JSON.stringify(report));if(process.env.STUDY_DERIVED_REPORT)await writeFile(resolve(process.env.STUDY_DERIVED_REPORT),JSON.stringify(report,null,2)+'\n')
}

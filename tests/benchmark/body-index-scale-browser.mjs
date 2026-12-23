/** Opt-in actual Chromium interaction benchmark, synthetic isolated workspace only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,writeFile,statfs} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
assert.equal(process.env.STUDY_BODY_SCALE_RUN,'YES','Explicit disposable benchmark opt-in required')
const n=Number(process.env.STUDY_BODY_SCALE_RECORDS??25000),samples=Number(process.env.STUDY_BODY_SCALE_SAMPLES??3)
assert.ok([25000,98500].includes(n));assert.ok(Number.isInteger(samples)&&samples>=3&&samples<=10)
const free=await statfs(process.cwd(),{bigint:true});assert.ok(free.bavail*free.bsize>2n*1024n*1024n*1024n,'Insufficient disposable fixture free disk')
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'body-index-worker.js'));await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(req.method==='GET'&&u.pathname==='/__fixture'){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});return res.end('<!doctype html><title>Disposable fixture</title>')}const leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const origin='http://127.0.0.1:'+server.address().port,url=origin+prefix
const pct=(a,p)=>[...a].sort((x,y)=>x-y)[Math.ceil(p*a.length)-1]??null
const report={studyRows:n,samples,synthetic:true,physicalDevice:false,diagnosticOnly:true,fixture:'70% cards, 30% notes, deterministic Tamil/English rich text, containers included in actual total',cold:{},warm:{},startups:[],fullOracle:{},workerHeapSamples:[],workerHeapErrors:[],scope:'trusted final input to two animation frames after correct first result DOM insertion; ASCII key timestamp also reported. Complete page duration and full oracle traversal separate.',failures:[],targetFailures:[]}
let browser,context;const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),pad=i=>String(i).padStart(6,'0'),name=i=>'Study தமிழ்-'+pad(i)
try{
 browser=await chromium.launch({headless:true});report.browser=browser.version();context=await browser.newContext({viewport:{width:1280,height:800}})
 await context.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()})

 await context.addInitScript(()=>{
  const perf=window.__perf={loaf:[],longtask:[],supported:PerformanceObserver.supportedEntryTypes??[],overflow:false,peakHeap:0};
  for(const type of ['long-animation-frame','longtask'])if(perf.supported.includes(type)){const o=new PerformanceObserver(list=>{const target=type==='longtask'?perf.longtask:perf.loaf;for(const e of list.getEntries()){if(target.length>=10000){perf.overflow=true;break}target.push({start:e.startTime,duration:e.duration,blocking:e.blockingDuration??null})}});o.observe({type,buffered:true})}
  setInterval(()=>{perf.peakHeap=Math.max(perf.peakHeap,performance.memory?.usedJSHeapSize??0)},500)
  const index=window.__index={build:null,ready:false,queries:0,candidateReplies:0,fallbackReplies:0,errors:[],pending:0};
  const Native=window.Worker;
  window.Worker=class extends Native{
   constructor(url,opts){super(url,opts);this.body=new URL(String(url),location.href).pathname.endsWith('/body-index-worker.js');this.kinds=new Map();
    if(this.body){this.addEventListener('message',e=>{const kind=this.kinds.get(e.data?.id);this.kinds.delete(e.data?.id);if(e.data?.error&&index.errors.length<10)index.errors.push(e.data.error);
     if(kind==='build'){index.build={...index.build,end:performance.now(),result:e.data?.result,error:e.data?.error};index.ready=!!e.data?.result?.docs}
     if(kind==='query'){index.pending=Math.max(0,index.pending-1);if(Array.isArray(e.data?.result))index.candidateReplies++;else index.fallbackReplies++}
    });this.addEventListener('error',e=>{if(index.errors.length<10)index.errors.push(e.message)})}}
   postMessage(data,...rest){if(this.body){this.kinds.set(data.id,data.kind);if(data.kind==='build'){index.ready=false;index.build={start:performance.now()}}else if(data.kind==='query'){index.queries++;index.pending++}}return super.postMessage(data,...rest)}
   terminate(){if(this.body){index.ready=false;index.pending=0}return super.terminate()}
  }
  window.__armSearch=({query,label,last})=>{
   window.__searchProbe?.cleanup?.();const box=document.querySelector('input[aria-label="Search Study Desktop"]'),results=document.querySelector('#results');if(!box||!results)throw Error('Missing Spotlight');
   const s={query,label,keyAt:null,inputAt:null,domAt:null,paintAt:null,completeAt:null,invalid:null,indexAtInput:null};let raf=0;
   const matching=()=>[...results.querySelectorAll('button.match')].find(e=>e.isConnected&&e.getAttribute('aria-label')===label);
   if(matching())s.invalid='prefix already rendered target before final input';
   const key=e=>{if(e.target===box&&e.key===last&&e.isTrusted)s.keyAt=e.timeStamp};
   const input=e=>{if(e.target!==box||box.value!==query||!e.isTrusted)return;if(matching())s.invalid='target already mounted at final input';s.inputAt=e.timeStamp;s.indexAtInput={ready:index.ready,queries:index.queries,candidateReplies:index.candidateReplies}};
   const check=()=>{if(s.invalid||s.inputAt===null||box.value!==query)return;
    if(s.completeAt===null&&results.dataset.searchComplete==='true')s.completeAt=performance.now();
    if(s.domAt!==null||!matching())return;s.domAt=performance.now();
    raf=requestAnimationFrame(()=>{raf=requestAnimationFrame(()=>{const hit=matching();if(box.value!==query||!hit){s.invalid='target disappeared before paint opportunity';return}if(![...hit.getClientRects()].some(r=>r.width>0&&r.height>0)||getComputedStyle(hit).visibility==='hidden'){s.geometryFailure=true;return}s.paintAt=performance.now()})});
   };
   const obs=new MutationObserver(check);obs.observe(results,{subtree:true,childList:true,attributes:true});document.addEventListener('keydown',key,true);document.addEventListener('input',input,true);
   window.__searchProbe={state:s,cleanup:()=>{obs.disconnect();cancelAnimationFrame(raf);document.removeEventListener('keydown',key,true);document.removeEventListener('input',input,true)}};
  }
 })
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));page.setDefaultTimeout(180000)
 const desktop=page.locator('#desktop .finder-desktop[role="region"]');
 await page.goto(url);await desktop.waitFor();await page.goto(origin+'/__fixture')
 report.seed=await page.evaluate(async n=>{
  const unlocked=await navigator.locks.request('study-desktop-writer',{ifAvailable:true},lock=>!!lock);if(!unlocked)throw Error('Fixture overlapped active writer');
  const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Missing app-created DB'))};r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
  const commit=rows=>new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');for(const row of rows)tx.objectStore('entries').add(row);tx.oncomplete=ok;tx.onabort=()=>bad(tx.error);tx.onerror=()=>{}});
  const pad=i=>String(i).padStart(6,'0'),now=1700000000000,base=(id,parentId,type,name)=>({id,parentId,type,name,updated:now,order:0});const start=performance.now();
  try{
   const groupCount=Math.ceil(n/200),containers=[];for(let g=0;g<groupCount;g++){const id='qa-group-'+String(g).padStart(4,'0');containers.push(base(id,'','folder','Group '+g),base(id+'-terms',id,'deck','Terms'),base(id+'-notes',id,'notes','Notes'))}
   await commit(containers);const paging=new Set(Array.from({length:123},(_,i)=>Math.floor(i*n/123)));
   for(let at=0;at<n;at+=256){const rows=[];for(let i=at;i<Math.min(n,at+256);i++){const group='qa-group-'+String(Math.floor(i/200)).padStart(4,'0'),card=i%10<7,p=pad(i);rows.push({...base('qa-row-'+p,group+(card?'-terms':'-notes'),card?'card':'note','Study தமிழ்-'+p),order:i,html:'<p>bodytoken-'+p+' குறிப்பு-'+p+' '+(paging.has(i)?'pageprobe ':'')+(i%10===0?'ab ':'')+('Tamil learning தமிழ் networking memory practice '.repeat(8))+'</p>',...(card?{answer:'Answer '+p,trick:'Recall '+p}:{})})}await commit(rows)}
   await commit([{...base('qa-trash','','folder','Hidden QA'),trash:now},{...base('qa-trash-child','qa-trash','note','Hidden child'),html:'<p>pageprobe hidden-only networking தமிழ் bodytoken-000000 குறிப்பு-000000 ab</p>'},{...base('qa-entity','','note','Entity QA'),html:'<p>Caf&eacute; &amp; selected</p>'},{...base('qa-oversized','','note','Oversized QA'),html:'<p>oversize-only '+('x'.repeat(35000))+'</p>'}])
   const count=await new Promise((ok,bad)=>{const q=db.transaction('entries').objectStore('entries').count();q.onsuccess=()=>ok(q.result);q.onerror=()=>bad(q.error)});
   if(count!==n+groupCount*3+4||count>100100)throw Error('Fixture count mismatch or beyond production index cap');return {count,groupCount,seedMs:performance.now()-start}
  }finally{db.close()}
 },n);
 // Independently compute full expected ordered labels for every measured query.
 const configs=['selective-en','selective-ta','common-en','common-ta','short-en','short-ta'];
 const queryFor=(kind,j)=>kind==='selective-en'?'bodytoken-'+pad(Math.floor(n/2)+j*11):kind==='selective-ta'?'குறிப்பு-'+pad(Math.floor(n/2)+j*11):kind==='common-en'?'networking':kind==='common-ta'?'தமிழ்':kind==='short-en'?'ab':'க';
 const expectedFor=(kind,j)=>kind.startsWith('selective')?['Open '+name(Math.floor(n/2)+j*11)]:kind==='short-en'?Array.from({length:Math.ceil(n/10)},(_,i)=>'Open '+name(i*10)):Array.from({length:n},(_,i)=>'Open '+name(i));
 const complete=async()=>{await page.waitForFunction(()=>document.querySelector('#results')?.dataset.searchComplete==='true',undefined,{timeout:180000});assert.equal(await page.locator('#results [role=alert]').count(),0)}
 const labels=()=>page.locator('#results button.match').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')));
 const openSearch=async()=>{await desktop.focus();await desktop.press('Control+k');const d=page.getByRole('dialog',{name:'Spotlight'});await d.waitFor();return d.getByRole('searchbox',{name:'Search Study Desktop'})}
 const startApp=async()=>{await page.goto(url);await desktop.waitFor();const startup=await page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return {paintOpportunityMs:performance.now(),loafs:window.__perf.loaf.slice(),longTasks:window.__perf.longtask.slice(),supports:window.__perf.supported,overflow:window.__perf.overflow}});report.startups.push(startup);assert.equal(await page.evaluate(()=>window.__index.ready),false,'Unexpected trusted index after full navigation');return openSearch()}
 const sample=async(input,kind,j,phase)=>{
  const query=queryFor(kind,j),expected=expectedFor(kind,j).slice(0,100),last=[...query].at(-1);
  for(let attempt=0;attempt<3;attempt++){
   await input.fill('');await page.waitForFunction(()=>!document.querySelector('#results button.match'));await input.fill(query.slice(0,-last.length));await page.evaluate(v=>window.__armSearch(v),{query,label:expected[0],last});
   if(/^[\x20-\x7e]$/.test(last))await input.press(last);else await page.keyboard.insertText(last);
   await page.waitForFunction(()=>{const s=window.__searchProbe.state;return s.invalid||s.geometryFailure||s.paintAt!==null&&s.completeAt!==null},undefined,{timeout:180000});
   await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));
   const r=await page.evaluate(()=>{const s=window.__searchProbe.state,end=Math.max(s.paintAt??0,s.completeAt??0),start=s.inputAt;const overlap=e=>start!==null&&e.start<end&&e.start+e.duration>start;return {...s,indexAfter:{ready:window.__index.ready,queries:window.__index.queries,candidateReplies:window.__index.candidateReplies},inputToPaint:s.paintAt-start,inputToComplete:s.completeAt-start,keyToPaint:s.keyAt===null?null:s.paintAt-s.keyAt,loafs:window.__perf.loaf.filter(overlap),longTasks:window.__perf.longtask.filter(overlap),supports:window.__perf.supported,overflow:window.__perf.overflow}});
   await page.evaluate(()=>window.__searchProbe.cleanup());
   if(r.invalid){report.invalidSamples=(report.invalidSamples??0)+1;continue}
   assert.ok(!r.geometryFailure&&r.inputAt!==null&&r.paintAt!==null&&r.completeAt!==null&&r.inputToPaint>=0);
   // Verify actual first page exactly; no merely matching-one-result proof.
   assert.deepEqual(await labels(),expected);assert.equal(await btn(page,'More search results').count(),expectedFor(kind,j).length>100?1:0);
   if(phase==='cold')assert.equal(r.indexAtInput?.ready,false,'Cold sample began with ready index');else assert.equal(r.indexAtInput?.ready,true,'Warm sample had no index');
   if(phase==='warm'&&kind.startsWith('selective'))assert.ok(r.indexAfter.candidateReplies>r.indexAtInput.candidateReplies,'Selective result not accelerated by actual worker');
   console.log('BODY_SCALE_SAMPLE '+JSON.stringify({phase,kind,j,inputToPaint:r.inputToPaint,keyToPaint:r.keyToPaint,inputToComplete:r.inputToComplete,loafs:r.loafs.length,longTasks:r.longTasks.length,indexAtInput:r.indexAtInput,indexAfter:r.indexAfter}));
   return r;
  }throw Error('Three invalid final-input samples '+phase+' '+kind)
 }
 // Cold-at-input samples: each genuinely reopens the canonical library.
 for(let j=0;j<samples;j++)for(const kind of configs){const input=await startApp();(report.cold[kind]??=[]).push(await sample(input,kind,j,'cold'));await btn(page.getByRole('dialog',{name:'Spotlight'}),'Close dialog').click()}
 // Dedicated cold rebuild, with CDP heap only during this phase, not timings.
 let cdp,sessionId,targetId,pendingHeapId=0,sampling=false;
 try{cdp=await browser.newBrowserCDPSession()}catch(e){report.workerHeapErrors.push(String(e))}
 const sampleHeap=async label=>{if(!cdp||sampling)return;sampling=true;try{
  const t=await cdp.send('Target.getTargets'),target=t.targetInfos.find(x=>x.type==='worker'&&x.url===origin+prefix+'body-index-worker.js');if(!target)return;
  if(target.targetId!==targetId){if(sessionId)await cdp.send('Target.detachFromTarget',{sessionId}).catch(()=>{});sessionId=(await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false})).sessionId;targetId=target.targetId}
  const id=++pendingHeapId,heap=await new Promise((ok,bad)=>{const event=e=>{if(e.sessionId!==sessionId)return;let msg;try{msg=JSON.parse(e.message)}catch{return}if(msg.id!==id)return;cleanup();if(msg.error)bad(Error(msg.error.message));else ok(msg.result)};const timeout=setTimeout(()=>{cleanup();bad(Error('worker heap sample timeout'))},1000);const cleanup=()=>{clearTimeout(timeout);cdp.off('Target.receivedMessageFromTarget',event)};cdp.on('Target.receivedMessageFromTarget',event);cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method:'Runtime.getHeapUsage'})}).catch(e=>{cleanup();bad(e)})});
  if(report.workerHeapSamples.length<300)report.workerHeapSamples.push({label,epochMs:Date.now(),...heap});else report.workerHeapOverflow=true
 }catch(e){if(report.workerHeapErrors.length<8)report.workerHeapErrors.push(String(e));sessionId=undefined;targetId=undefined}finally{sampling=false}}
 let input=await startApp();const timer=setInterval(()=>void sampleHeap('build-periodic'),500)
 try{await input.fill(queryFor('selective-en',0));await complete();assert.deepEqual(await labels(),expectedFor('selective-en',0));await page.waitForFunction(()=>window.__index.ready||window.__index.errors.length>0,undefined,{timeout:185000});await sampleHeap('build-complete');
  report.build=await page.evaluate(()=>{const b=window.__index.build;if(!window.__index.ready||!b?.result)throw Error('Worker build failed: '+window.__index.errors.join('; '));const overlap=e=>e.start<b.end&&e.start+e.duration>b.start;return {...b,wallMs:b.end-b.start,loafs:window.__perf.loaf.filter(overlap),longTasks:window.__perf.longtask.filter(overlap),supports:window.__perf.supported,overflow:window.__perf.overflow}});
  assert.equal(report.build.result.docs,report.seed.count);assert.ok(report.build.result.records<=150000&&report.build.result.retainedBytes<=32*1024*1024)
 }finally{clearInterval(timer);while(sampling)await new Promise(r=>setTimeout(r,20));if(sessionId)await cdp?.send('Target.detachFromTarget',{sessionId}).catch(()=>{});await cdp?.detach().catch(()=>{})}
 console.log('BODY_SCALE_BUILD '+JSON.stringify(report.build));
 report.workerHeapSampled=report.workerHeapSamples.length>0;report.workerHeapPeakBytes=report.workerHeapSampled?Math.max(...report.workerHeapSamples.map(x=>x.usedSize??0)):null;report.workerBackingPeakBytes=report.workerHeapSampled?Math.max(...report.workerHeapSamples.map(x=>x.backingStorageSize??0)):null;
 for(let j=0;j<samples;j++)for(const kind of configs){await page.waitForFunction(()=>window.__index.pending===0);(report.warm[kind]??=[]).push(await sample(input,kind,j,'warm'))}
 // Complete oracle: every visible matching ID in deterministic key order, each once.
 // Deliberately outside timing samples. The broad tests may traverse ~1000 pages.
 const full=async(kind,query,expected)=>{const started=performance.now(),observerStart=await page.evaluate(()=>({loaf:window.__perf.loaf.length,longtask:window.__perf.longtask.length}));let seen=0,pages=0;await input.fill('');await page.waitForFunction(()=>!document.querySelector('#results button.match'));await input.fill(query);
  for(;;){await complete();const actual=await labels();assert.deepEqual(actual,expected.slice(seen,seen+actual.length));seen+=actual.length;pages++;const more=btn(page,'More search results');if(!await more.count())break;assert.ok(pages<=Math.ceil(expected.length/100)+2,'Unexpected extra pages');assert.ok(seen<=expected.length);await more.click();if(pages%100===0)console.log('BODY_SCALE_ORACLE_PROGRESS '+JSON.stringify({kind,seen,pages}))}
  assert.equal(seen,expected.length);const observed=await page.evaluate(start=>({loafs:window.__perf.loaf.slice(start.loaf),longTasks:window.__perf.longtask.slice(start.longtask),overflow:window.__perf.overflow}),observerStart);report.fullOracle[kind]={expected:expected.length,seen,pages,elapsedMs:performance.now()-started,overlappingLoaf:observed.loafs.length,overlappingLongTasks:observed.longTasks.length,observerOverflow:observed.overflow};console.log('BODY_SCALE_ORACLE '+JSON.stringify({kind,...report.fullOracle[kind]}))
 }
 for(const kind of configs)await full(kind,queryFor(kind,0),expectedFor(kind,0));
 await full('ordered-123','pageprobe',Array.from({length:123},(_,i)=>'Open '+name(Math.floor(i*n/123))));
 await full('entity','Cafe\u0301 & selected',['Open Entity QA']);await full('oversized','oversize-only',['Open Oversized QA']);await full('hidden','hidden-only',[]);
 await btn(page.getByRole('dialog',{name:'Spotlight'}),'Close dialog').click();
 const cdpMain=await context.newCDPSession(page);await cdpMain.send('HeapProfiler.collectGarbage');report.mainRetainedHeap=await cdpMain.send('Runtime.getHeapUsage');await cdpMain.detach();
 report.mainSampledHeapPeakBytes=await page.evaluate(()=>window.__perf.peakHeap||null);
 report.integrity=await page.evaluate(async n=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{const count=await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').count();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});const i=Math.floor(n/2),p=String(i).padStart(6,'0'),row=await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').get('qa-row-'+p);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});return {count,exactTitle:row?.name==='Study தமிழ்-'+p,exactBody:row?.html?.includes('bodytoken-'+p)}}finally{db.close()}},n)
 assert.equal(report.integrity.count,report.seed.count);assert.ok(report.integrity.exactTitle&&report.integrity.exactBody);assert.deepEqual(errors,[]);report.correctnessMet=true;
 for(const phase of ['cold','warm']){report[phase+'Summary']=Object.fromEntries(Object.entries(report[phase]).map(([k,v])=>[k,{samples:v.length,p95InputToPaint:pct(v.map(x=>x.inputToPaint),.95),p95KeyToPaint:pct(v.map(x=>x.keyToPaint).filter(x=>x!==null),.95),p95InputToComplete:pct(v.map(x=>x.inputToComplete),.95),overlappingLoaf:v.flatMap(x=>x.loafs).length,overlappingLongTasks:v.flatMap(x=>x.longTasks).length,supportVerified:v.every(x=>x.supports.includes('long-animation-frame')&&x.supports.includes('longtask')&&!x.overflow)}]));
  for(const [kind,s] of Object.entries(report[phase+'Summary']))if(s.p95InputToPaint>150||s.overlappingLoaf||s.overlappingLongTasks||!s.supportVerified)report.targetFailures.push(phase+' '+kind+' strict 150ms/zero-longframe target failed')
 }
 if(report.build.loafs.length||report.build.longTasks.length||report.build.overflow||!report.build.supports.includes('long-animation-frame')||!report.build.supports.includes('longtask'))report.targetFailures.push('Worker build responsiveness target failed/unverified');
 report.startupSummary={samples:report.startups.length,p95PaintOpportunityMs:pct(report.startups.map(x=>x.paintOpportunityMs),.95),loafs:report.startups.flatMap(x=>x.loafs).length,longTasks:report.startups.flatMap(x=>x.longTasks).length,observerOverflow:report.startups.some(x=>x.overflow)};
 report.fullOracleResponsiveness={loafs:Object.values(report.fullOracle).reduce((a,x)=>a+x.overlappingLoaf,0),longTasks:Object.values(report.fullOracle).reduce((a,x)=>a+x.overlappingLongTasks,0),overflow:Object.values(report.fullOracle).some(x=>x.observerOverflow)};
 if(report.startupSummary.loafs||report.startupSummary.longTasks||report.startupSummary.observerOverflow)report.targetFailures.push('Cold startup observed long frame/task');
 if(report.fullOracleResponsiveness.loafs||report.fullOracleResponsiveness.longTasks||report.fullOracleResponsiveness.overflow)report.targetFailures.push('Full traversal observed long frame/task');
 report.strictTargetMet=report.targetFailures.length===0;
}catch(e){report.failures.push(String(e?.stack??e));report.correctnessMet=false}finally{
 console.log('BODY_SCALE_REPORT '+JSON.stringify(report));if(process.env.STUDY_BODY_SCALE_REPORT)await writeFile(process.env.STUDY_BODY_SCALE_REPORT,JSON.stringify(report,null,2)+'\n');
 await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));if(report.failures.length||!report.strictTargetMet)process.exitCode=1
}

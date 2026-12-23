/** Opt-in actual Chromium interaction benchmark, synthetic isolated workspace only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,writeFile,statfs} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
assert.equal(process.env.STUDY_SPOTLIGHT_RUN,'YES','Explicit disposable benchmark opt-in required')
const n=Number(process.env.STUDY_SPOTLIGHT_RECORDS??25000),samples=Number(process.env.STUDY_SPOTLIGHT_SAMPLES??10)
assert.ok([25000,100000].includes(n));assert.ok(Number.isInteger(samples)&&samples>=3&&samples<=10)
const free=await statfs(process.cwd(),{bigint:true});assert.ok(free.bavail*free.bsize>2n*1024n*1024n*1024n,'Insufficient disposable fixture free disk')
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(req.method==='GET'&&u.pathname==='/__fixture'){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});return res.end('<!doctype html><title>Disposable fixture</title>')}const leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const origin='http://127.0.0.1:'+server.address().port,url=origin+prefix
const pct=(a,p)=>[...a].sort((x,y)=>x-y)[Math.ceil(p*a.length)-1]??null
const report={records:n,samples,synthetic:true,physicalDevice:false,fixture:'70% cards; 30% notes; rich text; no images; actual Chromium',timing:{exact:[],partial:[],body:[]},scope:'trusted final-key to two animation frames after DOM-visible exact result; not compositor timing',failures:[]}
let browser,context;const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),pad=i=>String(i).padStart(6,'0'),name=i=>'Study தமிழ்-'+pad(i)
try{
 browser=await chromium.launch({headless:true});report.browser=browser.version();context=await browser.newContext({viewport:{width:1280,height:800}})
 await context.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()})
 await context.addInitScript(()=>{const data={loaf:[],longtask:[],supported:PerformanceObserver.supportedEntryTypes??[],overflow:false,peakHeap:0};window.__perf=data
  for(const type of ['long-animation-frame','longtask'])if(data.supported.includes(type)){const o=new PerformanceObserver(list=>{const target=type==='longtask'?data.longtask:data.loaf;for(const e of list.getEntries()){if(target.length>=10000){data.overflow=true;break}target.push({start:e.startTime,duration:e.duration,blocking:e.blockingDuration??null})}});o.observe({type,buffered:true})}
  setInterval(()=>{data.peakHeap=Math.max(data.peakHeap,performance.memory?.usedJSHeapSize??0)},500)
  window.__armSearch=({query,label,last})=>{window.__searchProbe?.cleanup?.();const box=document.querySelector('input[aria-label="Search Study Desktop"]');if(!box)throw Error('Missing Spotlight');const s={query,label,keyAt:null,inputAt:null,domAt:null,paintAt:null,invalid:null};const visible=()=>[...document.querySelectorAll('#results button.match')].some(e=>e.getAttribute('aria-label')===label&&e.getClientRects().length>0);let raf=0
   const key=e=>{if(e.target===box&&e.key===last&&e.isTrusted){if(visible())s.invalid='prefix already visible before final key';s.keyAt=e.timeStamp}}
   const input=e=>{if(e.target===box&&box.value===query&&e.isTrusted)s.inputAt=e.timeStamp}
   const check=()=>{if(s.invalid||s.inputAt===null||s.domAt!==null||box.value!==query||!visible())return;s.domAt=performance.now();raf=requestAnimationFrame(()=>{raf=requestAnimationFrame(()=>{if(box.value!==query||!visible()){s.invalid='target disappeared before paint opportunity';return}s.paintAt=performance.now()})})}
   const obs=new MutationObserver(check);obs.observe(document.querySelector('#results'),{subtree:true,childList:true,attributes:true});document.addEventListener('keydown',key,true);document.addEventListener('input',input,true);window.__searchProbe={state:s,cleanup:()=>{obs.disconnect();cancelAnimationFrame(raf);document.removeEventListener('keydown',key,true);document.removeEventListener('input',input,true)}}
  }
 })
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));page.setDefaultTimeout(60000)
 await page.goto(url);await btn(page,'Spotlight search').waitFor();await page.goto(origin+'/__fixture')
 const seedStart=performance.now()
 report.seed=await page.evaluate(async n=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Missing app-created DB'))};r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
  const commit=rows=>new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');for(const row of rows)tx.objectStore('entries').add(row);tx.oncomplete=ok;tx.onabort=()=>bad(tx.error);tx.onerror=()=>{}})
  const pad=i=>String(i).padStart(6,'0'),name=i=>'Study தமிழ்-'+pad(i),now=1700000000000,base=(id,parentId,type,name)=>({id,parentId,type,name,updated:now,order:0})
  try{const groupCount=Math.ceil(n/200),containers=[];for(let g=0;g<groupCount;g++){const id='qa-group-'+String(g).padStart(4,'0');containers.push(base(id,'','folder','Group '+g),base(id+'-terms',id,'deck','Terms'),base(id+'-notes',id,'notes','Notes'))}await commit(containers)
   const paging=new Set(Array.from({length:123},(_,i)=>Math.floor(i*n/123)))
   for(let at=0;at<n;at+=256){const rows=[];for(let i=at;i<Math.min(n,at+256);i++){const group='qa-group-'+String(Math.floor(i/200)).padStart(4,'0'),card=i%10<7,p=pad(i);rows.push({...base('qa-row-'+p,group+(card?'-terms':'-notes'),card?'card':'note',name(i)),order:i,html:'<p>bodytoken-'+p+' '+(paging.has(i)?'pageprobe ':'')+('Tamil learning தமிழ் networking memory practice '.repeat(8))+'</p>',...(card?{answer:'Answer '+p,trick:'Recall '+p}:{})})}await commit(rows)}
   await commit([{...base('qa-trash','','folder','Hidden QA'),trash:now},{...base('qa-trash-child','qa-trash','note',name(Math.floor(n/2))),html:'<p>pageprobe bodytoken-'+pad(Math.floor(n/2))+'</p>'}])
   const count=await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').count();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});if(count!==n+groupCount*3+2)throw Error('Fixture count mismatch');return {count,groupCount}
  }finally{db.close()}
 },n);report.seed.ms=performance.now()-seedStart
 await page.goto(url);await btn(page,'Spotlight search').waitFor({timeout:180000})
 report.startup=await page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return {paintOpportunityMs:performance.now(),longTasks:window.__perf.longtask.slice(),loafs:window.__perf.loaf.slice(),supported:window.__perf.supported}})
 await btn(page,'Spotlight search').click();const input=page.getByRole('searchbox',{name:'Search Study Desktop'});await input.waitFor()
 const sample=async(query,label)=>{for(let retry=0;retry<2;retry++){await input.fill('');await page.waitForFunction(()=>!document.querySelector('#results button.match'));await input.fill(query.slice(0,-1));await page.evaluate(v=>window.__armSearch(v),{query,label,last:query.at(-1)});await input.press(query.at(-1))
  await page.waitForFunction(()=>{const s=window.__searchProbe.state;return s.invalid||s.paintAt!==null},undefined,{timeout:120000});await page.evaluate(()=>new Promise(r=>setTimeout(r,0)))
  const r=await page.evaluate(()=>{const s=window.__searchProbe.state,end=s.paintAt,start=s.keyAt??s.inputAt;return {...s,keyToDom:s.domAt-start,keyToPaint:s.paintAt-start,inputToPaint:s.paintAt-s.inputAt,longTasks:window.__perf.longtask.filter(e=>e.start<end&&e.start+e.duration>start),loafs:window.__perf.loaf.filter(e=>e.start<end&&e.start+e.duration>start),supports:window.__perf.supported,overflow:window.__perf.overflow}})
  await page.evaluate(()=>window.__searchProbe.cleanup());if(r.invalid){report.invalidSamples=(report.invalidSamples??0)+1;continue}
  assert.ok(r.keyAt!==null&&r.inputAt!==null&&r.paintAt!==null&&r.keyToPaint>=0);assert.equal(await btn(page,label).count(),1);return r
 }throw Error('Both timing samples invalid due to prefix appearing before final input')}
 // Interleave kinds so warmup/scheduling bias is visible; timing report preserves raw samples.
 for(let j=0;j<samples;j++){const i=Math.floor(n/2)+j*11,p=pad(i),label='Open '+name(i);for(const [kind,q] of [['exact',name(i)],['partial','தமிழ்-'+p],['body','bodytoken-'+p]]){const result=await sample(q,label);report.timing[kind].push(result);if(process.env.STUDY_SPOTLIGHT_REPORT)await writeFile(process.env.STUDY_SPOTLIGHT_REPORT,JSON.stringify({...report,partialReport:true},null,2)+'\n');console.log('SPOTLIGHT_SAMPLE '+JSON.stringify({kind,index:i,ms:result.keyToPaint,loafs:result.loafs.length,longTasks:result.longTasks.length}))}}
 // A cap-overflow exact title still appears through durable fallback.
 await input.fill(name(n-1));await btn(page,'Open '+name(n-1)).waitFor({timeout:180000})
 await page.waitForFunction(()=>document.querySelector('#results')?.dataset.searchComplete==='true',undefined,{timeout:180000});assert.equal(await btn(page,'Open '+name(n-1)).count(),1)
 // Deep pagination must preserve all 123 visible matches exactly once.
 await input.fill('pageprobe');const expected=new Set(Array.from({length:123},(_,i)=>'Open '+name(Math.floor(i*n/123)))),seen=new Set()
 for(let p=0;p<5;p++){await page.waitForFunction(()=>document.querySelector('#results')?.dataset.searchComplete==='true',undefined,{timeout:180000});assert.equal(await page.locator('#results [role=alert]').count(),0);const labels=await page.locator('#results button.match').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')));assert.ok(labels.length<=100);for(const label of labels){assert.ok(expected.has(label));assert.ok(!seen.has(label));seen.add(label)}const more=btn(page,'More search results');if(!(await more.count()))break;await more.click()}
 assert.deepEqual([...seen].sort(),[...expected].sort());report.pagination={expected:123,actual:seen.size}
 await input.fill('bodytoken-'+pad(Math.floor(n/2)));await page.waitForTimeout(20);await input.fill(name(Math.floor(n/2)+1));await btn(page,'Open '+name(Math.floor(n/2)+1)).waitFor();assert.equal(await btn(page,'Open '+name(Math.floor(n/2))).count(),0)
 await input.fill('');await page.waitForFunction(()=>!document.querySelector('#results button.match'));await btn(page,'Close dialog').click()
 const cdp=await context.newCDPSession(page);await cdp.send('HeapProfiler.collectGarbage');report.retainedHeap=await cdp.send('Runtime.getHeapUsage');await cdp.detach()
 report.sampledV8HeapPeakBytes=await page.evaluate(()=>window.__perf.peakHeap||null)
 report.integrity=await page.evaluate(async n=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{const count=await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').count();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});const i=Math.floor(n/2),p=String(i).padStart(6,'0'),row=await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').get('qa-row-'+p);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});return {count,exactTitle:row?.name==='Study தமிழ்-'+p,exactBody:row?.html?.includes('bodytoken-'+p)}}finally{db.close()}},n)
 assert.equal(report.integrity.count,report.seed.count);assert.ok(report.integrity.exactTitle&&report.integrity.exactBody);assert.deepEqual(errors,[])
 report.summary=Object.fromEntries(Object.entries(report.timing).map(([k,v])=>[k,{count:v.length,p95KeyToPaint:pct(v.map(x=>x.keyToPaint),.95),maxKeyToPaint:Math.max(...v.map(x=>x.keyToPaint)),overlappingLoaf:v.flatMap(x=>x.loafs).length,overlappingLongTasks:v.flatMap(x=>x.longTasks).length,supportVerified:v.every(x=>x.supports.includes('long-animation-frame')&&x.supports.includes('longtask')&&!x.overflow)}]))
 const exact=report.summary.exact;if(!exact.supportVerified||exact.p95KeyToPaint>150||exact.overlappingLoaf||exact.overlappingLongTasks)report.failures.push('Exact title target or responsiveness gate not met / unverified')
 for(const k of ['partial','body'])if(report.summary[k].p95KeyToPaint>150||report.summary[k].overlappingLoaf||report.summary[k].overlappingLongTasks)report.failures.push(k+' deep-search target not met')
}catch(e){report.failures.push(String(e?.stack??e))}finally{
 console.log('SPOTLIGHT_BENCHMARK '+JSON.stringify(report));if(process.env.STUDY_SPOTLIGHT_REPORT)await writeFile(process.env.STUDY_SPOTLIGHT_REPORT,JSON.stringify(report,null,2)+'\n')
 await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));if(report.failures.length)process.exitCode=1
}

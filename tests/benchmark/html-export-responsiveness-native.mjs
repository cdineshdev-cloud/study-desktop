/** Opt-in actual Study Desktop HTML export responsiveness probe.
 * Default: 8 synthetic saved bilingual notes (~65k UTF-16 units each).
 * Optional single note (~524k one text node) is a separate guarded run.
 * No user data, schema/.dc changes, audio, media or default CI invocation.
 */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,mkdtemp,rm,statfs,stat} from 'node:fs/promises'
import {resolve,join,dirname,extname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {tmpdir,freemem,totalmem} from 'node:os'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders} from '../browser/vercel-header-fixture.mjs'
assert.equal(process.env.STUDY_HTML_RESP_ALLOW,'YES','Explicit disposable benchmark opt-in required')
const mode=process.env.STUDY_HTML_RESP_CASE??'book';assert.ok(['book','single'].includes(mode))
const count=mode==='book'?8:1,target=mode==='book'?65536:524288,dist=resolve(process.argv[2]||'dist'),reportPath=process.env.STUDY_HTML_RESP_REPORT
const MiB=1024*1024,available=async()=>{try{const m=(await readFile('/proc/meminfo','utf8')).match(/^MemAvailable:\s+(\d+) kB$/m);return m?Number(m[1])*1024:freemem()}catch{return freemem()}}
const initialRam=await available(),fs=await statfs(tmpdir()),disk=Number(fs.bavail)*Number(fs.bsize)
const sw=await readFile(join(dist,'sw.js'),'utf8'),version=sw.match(/const version='([^']+)'/)[1],assets=JSON.parse(sw.match(/const assets=(\[[^\n]+?\])\.map/)[1]),packs=JSON.parse(sw.match(/const packs=(\[[^\n]+\]);/)[1])
const sha=b=>createHash('sha256').update(b).digest('hex'),base='Tamil mixed study note தமிழ் குறிப்பு கற்றல் example 123. ',rows=[{id:'notes',parentId:'',type:'notes',name:'Bilingual responsiveness',order:0,updated:1700000000000}],expected=[]
for(let i=0;i<count;i++){
 const id='n-'+String(i+1).padStart(2,'0'),title='Chapter '+String(i+1).padStart(2,'0')+' தமிழ்',first='Unique chapter '+(i+1)+' தொடக்கம். ',last=' End chapter '+(i+1)+' முடிவு.',text=first+base.repeat(Math.floor((target-first.length-last.length)/base.length))+last
 assert.ok(text.length<=target&&text.length>target-base.length)
 expected.push({id,title,text,sha:sha(text)})
 rows.push({id,parentId:'notes',type:'note',name:title,order:i+1,updated:1700000000100+count-i,html:'<p>'+text+'</p>',label:'Bilingual study'})
}
const report={status:'started',mode,swSha:sha(sw),version,fixture:{records:rows.length,notes:count,targetUnitsPerNote:target,actualUnits:expected.map(x=>x.text.length),totalUnits:expected.reduce((n,x)=>n+x.text.length,0),bodyHashes:expected.map(({id,title,sha})=>({id,title,sha}))},host:{totalRam:totalmem(),availableRam:initialRam,temporaryFree:disk,launchMinimum:3072*MiB,runtimeMinimum:2560*MiB,temporaryMinimum:512*MiB},limitations:['Actual synthetic saved-content browser export; no real data or physical device claim','Long Task samples and heartbeat overlap export interval; duration includes normal UI work and cannot alone attribute every task to serializer','Click-to-anchor is document monotonic and records app download initiation, not disk transfer; Node click-to-file separately measured','Single sample per run; optional actual Cancel attempt is separate, and unavailable/finished-before-click is never labeled successful cancellation','No broad full collection scale or memory guarantee']}
const publish=async()=>{if(reportPath){const p=resolve(reportPath);await mkdir(dirname(p),{recursive:true});await writeFile(p,JSON.stringify(report,null,2)+'\n')}console.log(JSON.stringify(report,null,2))}
if(initialRam<3072*MiB||disk<512*MiB){report.status='guarded';report.reason='Host RAM/temporary disk reserve';await publish();process.exit(0)}
const required=new Set(['sw.js',...assets.map(a=>a.path.slice(2)),...packs.map(p=>p.path.slice(2))]),prefix='/study-desktop/',arrivals=[],pending=new Set()
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.webmanifest':'application/manifest+json','.bin':'application/octet-stream'}
async function serve(req,res){try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||!required.has(leaf)||leaf.includes('/')||leaf.includes('\\'))throw Error('outside build');arrivals.push(leaf);const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(bytes)}catch{if(!res.destroyed){if(!res.headersSent)res.writeHead(404);res.end('not found')}}}
const server=createServer((req,res)=>{const task=serve(req,res).finally(()=>pending.delete(task));pending.add(task)})
await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).once('error',j));const url='http://127.0.0.1:'+server.address().port+prefix
async function stopServer(){if(server.listening)await new Promise((ok,bad)=>{server.close(e=>e?bad(e):ok());server.closeAllConnections?.()});await Promise.allSettled([...pending]);assert.equal(pending.size,0);assert.equal(server.listening,false)}
const req=createRequire(import.meta.url),{chromium}=req(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
let browser,context,readerContext,page,profile,monitor,guardBusy=false,guardTripped=false
const errors=[],offsite=[],readerErrors=[],readerNetwork=[]
const guard=async()=>{if(await available()<2560*MiB)throw Object.assign(Error('Runtime RAM floor'),{guarded:true})}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
async function closeOwn(){await readerContext?.close().catch(()=>{});await context?.close().catch(()=>{});await browser?.close().catch(()=>{})}
async function snapshot(){
 return page.evaluate(async()=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected initialized schema'))}});try{return await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})}finally{db.close()}})
}
async function choose(){
 if(mode==='single'){const button=btn(page.locator('.window.active:not([hidden])[data-entry-id="notes"]'),'Save as HTML');await button.waitFor();return button}
 const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]')
 await btn(win,'Export').click();const dialog=page.getByRole('dialog',{name:'Export Notes',exact:true});await dialog.waitFor();await dialog.getByRole('combobox',{name:'Export scope'}).selectOption('book');await dialog.getByRole('combobox',{name:'Export format'}).selectOption('html')
 return btn(dialog,'Save export')
}
// Observe trusted initiating click, actual blob anchor initiation and host
// scheduling without changing the exporter, its timers, or cancellation.
async function startProbe(button){
 await button.evaluate(el=>{
  window.__htmlProbe?.dispose?.()
  const state={start:null,trusted:null,anchor:null,anchorName:null,cancelAt:null,cancelTrusted:null,longSupported:PerformanceObserver.supportedEntryTypes?.includes('longtask')===true,long:[],beats:[],statuses:[]}
  let last=performance.now()
  const timer=setInterval(()=>{const now=performance.now();if(state.start!==null&&state.beats.length<4096)state.beats.push({from:last,to:now,gap:now-last});last=now},8)
  let observer
  if(state.longSupported){observer=new PerformanceObserver(list=>{for(const e of list.getEntries())if(state.long.length<1024)state.long.push({at:e.startTime,ms:e.duration})});observer.observe({type:'longtask'})}
  const click=e=>{if(state.start===null&&e.composedPath().includes(el)){state.start=performance.now();state.trusted=e.isTrusted;last=state.start}
   const a=e.target.closest?.('a[download]');if(state.start!==null&&a?.href.startsWith('blob:')&&state.anchor===null){state.anchor=performance.now();state.anchorName=a.download}
   if(e.target.closest?.('[aria-label="Cancel export"]')){state.cancelAt=performance.now();state.cancelTrusted=e.isTrusted}}
  document.addEventListener('click',click,true)
  const statusObserver=new MutationObserver(()=>{if(state.start===null||state.statuses.length>=128)return;const text=document.querySelector('.notes-export-status')?.textContent??'';if(text&&state.statuses.at(-1)?.text!==text)state.statuses.push({at:performance.now(),text})})
  statusObserver.observe(document.body,{subtree:true,childList:true,characterData:true})
  window.__htmlProbe={state,dispose(){clearInterval(timer);observer?.disconnect();statusObserver.disconnect();document.removeEventListener('click',click,true)}}
 })
}
async function finishProbe(endMode='download'){
 // Let queued LongTask/heartbeat events crossing the boundary be observed.
 await page.waitForTimeout(120)
 return page.evaluate(endMode=>{const p=window.__htmlProbe,s=p.state,end=endMode==='download'?s.anchor:(s.cancelAt??performance.now())
  const long=s.long.filter(e=>e.at+e.ms>=s.start&&e.at<=end),beats=s.beats.filter(e=>e.to>=s.start&&e.from<=end);p.dispose()
  return {...s,long,beats,intervalEnd:end,clickToAnchorMs:s.anchor===null?null:s.anchor-s.start,maxHeartbeatGapMs:Math.max(0,...beats.map(x=>x.gap)),maxLongTaskMs:Math.max(0,...long.map(x=>x.ms))}
 },endMode)
}
async function maybeCancel(){
 if(process.env.STUDY_HTML_RESP_CANCEL!=='YES')return {status:'not-attempted',reason:'Successful download probe only; separate opt-in trusted cancellation attempt'}
 await guard();const button=await choose();await startProbe(button)
 let downloads=0;const observe=()=>downloads++;page.on('download',observe)
 try{
  await button.click()
  const cancel=btn(page.locator('.window.active:not([hidden])[data-entry-id="notes"]'),'Cancel export')
  let clicked=false
  try{await cancel.waitFor({state:'visible',timeout:1000});await cancel.click({timeout:1000});clicked=true}catch{/* export may already have completed before a real click */}
  if(clicked)await page.waitForFunction(()=>/Export cancelled|HTML download prepared/i.test(document.querySelector('.notes-export-status')?.textContent??''),undefined,{timeout:15000}).catch(()=>{})
  else await page.waitForFunction(()=>!/Preparing/i.test(document.querySelector('.notes-export-status')?.textContent??''),undefined,{timeout:15000}).catch(()=>{})
  const measurement=await finishProbe('cancel'),status=await page.locator('.notes-export-status').innerText().catch(()=>'')
  const success=clicked&&measurement.cancelTrusted===true&&/Export cancelled/i.test(status)&&downloads===0
  return {status:success?'verified-cancelled':clicked?'not-confirmed':'cancel-not-reachable-before-finish',downloads,uiStatus:status,measurement}
 }finally{page.off('download',observe)}
}
try{
 profile=await mkdtemp(join(tmpdir(),'study-html-responsive-'))
 browser=await chromium.launch({headless:true,executablePath:process.env.STUDY_CHROMIUM})
 context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'allow',acceptDownloads:true,reducedMotion:'reduce'})
 monitor=setInterval(async()=>{if(guardBusy||guardTripped)return;guardBusy=true;try{const ram=await available();if(ram<2560*MiB){guardTripped=true;report.guardTripAvailable=ram;clearInterval(monitor);await closeOwn()}}finally{guardBusy=false}},500)
 page=await context.newPage();page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offsite.push(r.url())})
 await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 const quota=await page.evaluate(()=>navigator.storage.estimate());assert.ok(quota.quota-quota.usage>=64*MiB)
 await page.evaluate(async rows=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected initialized schema'))}});try{if(localStorage.getItem('study.desktop.active-library.v1'))throw Error('Unexpected existing library');const n=await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').count();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});if(n)throw Error('Synthetic profile not empty');await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');for(const row of rows)tx.objectStore('entries').add(row);tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})}finally{db.close()}},rows)
 const initial=await snapshot(),sort=a=>[...a].sort((x,y)=>x.id.localeCompare(y.id));assert.deepEqual(sort(initial),sort(rows))
 await stopServer();await context.setOffline(true);const beforeNet=arrivals.length,reload=await page.reload();assert.equal(reload.status(),200);assert.equal(reload.fromServiceWorker(),true);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready');assert.equal(arrivals.length,beforeNet)
 await btn(page,'Bilingual responsiveness.notes — Notes File').dblclick();const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]');await win.waitFor()
 if(mode==='single')await btn(win,'Open note '+expected[0].title).click()
 const action=await choose();await startProbe(action)
 const event=page.waitForEvent('download',{timeout:90000}),t=performance.now();await action.click();const d=await event
 assert.match(d.suggestedFilename(),/\.html$/i);const output=join(profile,'actual-export.html');await d.saveAs(output);const transferMs=performance.now()-t,bytes=await readFile(output);assert.ok(bytes.length>expected.reduce((n,x)=>n+x.text.length,0)&&bytes.length<4*MiB)
 const measurement=await finishProbe();assert.ok(measurement.trusted===true&&Number.isFinite(measurement.anchor)&&measurement.anchorName.endsWith('.html'))
 await page.waitForFunction(()=>/HTML download prepared/i.test(document.querySelector('.notes-export-status')?.textContent??''))
 report.export={bytes:bytes.length,sha256:sha(bytes),filename:d.suggestedFilename(),nodeClickToFileMs:transferMs,...measurement};await guard()
 report.cancellation=await maybeCancel()
 assert.deepEqual(sort(await snapshot()),sort(initial),'Read-only export must not rewrite saved entries');assert.equal(arrivals.length,beforeNet);assert.deepEqual(errors,[]);assert.deepEqual(offsite,[])
 report.savedDataExact=true;report.appErrors=errors;report.appOffsite=offsite;report.offlineSourceStopped=true
 await context.close();context=null;await guard()
 readerContext=await browser.newContext({viewport:{width:1280,height:800},offline:true,serviceWorkers:'block'})
 const reader=await readerContext.newPage();reader.on('pageerror',e=>readerErrors.push(e.message));reader.on('request',r=>{if(/^https?:/.test(r.url()))readerNetwork.push(r.url())})
 await reader.goto(pathToFileURL(output).href);await reader.waitForFunction(()=>document.documentElement.dataset.readerReady==='true');await reader.evaluate(()=>document.fonts.ready)
 const actual=await reader.locator('.read-card').evaluateAll(cards=>cards.map(c=>({id:c.id,title:c.querySelector('.read-heading h2')?.textContent,body:c.querySelector('.read-content p')?.textContent,taRuns:c.querySelectorAll('.read-content [lang=ta]').length,paragraphs:c.querySelectorAll('.read-content p').length})))
 assert.equal(actual.length,count);for(let i=0;i<count;i++){const a=actual[i],e=expected[i];assert.equal(a.id,'study-item-'+i);assert.equal(a.title,e.title);assert.equal(a.body,e.text);assert.equal(sha(a.body),e.sha);assert.equal(a.paragraphs,1);assert.ok(a.taRuns>0)}
 const toc=await reader.locator('.notes-html-toc li a').allTextContents();assert.deepEqual(toc,mode==='book'?expected.map(x=>x.title):[])
 assert.deepEqual(readerErrors,[]);assert.deepEqual(readerNetwork,[])
 report.reader={cards:actual.map(({id,title,body,taRuns,paragraphs})=>({id,title,bodySha:sha(body),exact:true,taRuns,paragraphs})),toc,offline:true,errors:readerErrors,network:readerNetwork,overflow:await reader.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)}
 report.status='complete'
}catch(e){report.status=e.guarded||guardTripped?'guarded':'failed';report.error=guardTripped?'Disposable browser closed at RAM floor':String(e.stack||e);if(report.status==='failed')process.exitCode=1}
finally{clearInterval(monitor);await closeOwn();await stopServer();if(profile){await rm(profile,{recursive:true,force:true});report.tempCleanup=await stat(profile).then(()=>false,e=>e.code==='ENOENT');if(!report.tempCleanup){report.status='failed';process.exitCode=1}}await publish()}

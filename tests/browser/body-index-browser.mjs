import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions} from '../desktop-actions-helper.mjs'
import {legacyCommitted,saveLegacyDraft} from './manual-legacy-save.mjs'
assert.equal(process.env.STUDY_BODY_INDEX_RUN,'YES','Disposable benchmark opt-in required')
const n=Number(process.env.STUDY_BODY_INDEX_RECORDS??5000);assert.ok([5000,25000,98500].includes(n))
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright'),dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'body-index-worker.js'));assert.ok((await readFile(join(dist,'sw.js'),'utf8')).includes('./body-index-worker.js'),'Worker missing offline manifest')
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(req.method==='GET'&&u.pathname==='/__fixture'){res.writeHead(200,{'Content-Type':'text/html'});return res.end('<!doctype html><title>Disposable fixture</title>')}const leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const origin='http://127.0.0.1:'+server.address().port,url=origin+prefix
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),pad=i=>String(i).padStart(6,'0'),name=i=>'Study தமிழ்-'+pad(i),desktop=p=>p.locator('#desktop .finder-desktop[role="region"]')
let browser,context;const errors=[]
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'allow'});await context.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===origin||['data:','blob:','about:'].includes(u.protocol)?r.continue():r.abort()})
 await context.addInitScript(()=>{
  if(!window.__bodyLowMemoryFixture){const realCapability={memory:navigator.deviceMemory??null,cores:navigator.hardwareConcurrency??null};Object.defineProperty(navigator,'deviceMemory',{value:8,configurable:true});Object.defineProperty(navigator,'hardwareConcurrency',{value:8,configurable:true});window.__bodyCapabilityFixture={real:realCapability,simulated:{memory:8,cores:8}};}
  const probe=window.__bodyProbe={events:[],capture:false,gets:0,scans:0,maxTxGets:0,maxGetAll:0,delay:0};const native=window.Worker;let sequence=0
  window.Worker=class extends native{constructor(url,opts){super(url,opts);this.body=new URL(String(url),location.href).pathname.endsWith('/body-index-worker.js');this.seq=++sequence;this.kinds=new Map();if(this.body){probe.events.push({kind:'create',url:String(url),seq:this.seq});this.addEventListener('message',e=>{if(probe.events.length<1000)probe.events.push({kind:'reply',operation:this.kinds.get(e.data?.id),seq:this.seq,result:e.data?.result,error:e.data?.error});this.kinds.delete(e.data?.id)})}}postMessage(data,...args){if(this.body){this.kinds.set(data.id,data.kind);if(probe.events.length<1000)probe.events.push({kind:'request',operation:data.kind,seq:this.seq,query:data.query,dirty:data.dirty});if(data.kind==='query'&&probe.delay){const delay=probe.delay;probe.delay=0;setTimeout(()=>{try{super.postMessage(data,...args)}catch{}},delay);return}}return super.postMessage(data,...args)}terminate(){if(this.body)probe.events.push({kind:'terminate',seq:this.seq});return super.terminate()}}
  const txReads=new WeakMap(),proto=IDBObjectStore.prototype,get=proto.get,all=proto.getAll,cursor=proto.openCursor
  proto.get=function(...args){if(probe.capture&&this.name==='entries'){probe.gets++;const count=(txReads.get(this.transaction)||0)+1;txReads.set(this.transaction,count);probe.maxTxGets=Math.max(probe.maxTxGets,count)}return get.apply(this,args)}
  proto.getAll=function(...args){if(probe.capture&&this.name==='entries'){probe.scans++;probe.maxGetAll=Math.max(probe.maxGetAll,args[1]??Infinity)}return all.apply(this,args)}
  proto.openCursor=function(...args){if(probe.capture&&this.name==='entries')probe.scans++;return cursor.apply(this,args)}
 })
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(180000)
 await page.goto(url);await desktop(page).waitFor();await page.goto(origin+'/__fixture')
 await page.evaluate(async n=>{const lock=await navigator.locks.request('study-desktop-writer',{ifAvailable:true},l=>!!l);if(!lock)throw Error('Fixture would overlap active writer')
  const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('App DB absent'))};r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
  const commit=rows=>new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');for(const row of rows)tx.objectStore('entries').add(row);tx.oncomplete=ok;tx.onabort=()=>bad(tx.error);tx.onerror=()=>{}})
  const pad=i=>String(i).padStart(6,'0'),now=1700000000000,base=(id,parentId,type,name)=>({id,parentId,type,name,updated:now,order:0})
  try{const groupCount=Math.ceil(n/200),containers=[];for(let g=0;g<groupCount;g++){const id='qa-group-'+String(g).padStart(4,'0');containers.push(base(id,'','folder','Group '+g),base(id+'-terms',id,'deck','Terms'),base(id+'-notes',id,'notes','Notes'))}await commit(containers)
   const paging=new Set(Array.from({length:123},(_,i)=>Math.floor(i*n/123)))
   for(let at=0;at<n;at+=256){const rows=[];for(let i=at;i<Math.min(n,at+256);i++){const group='qa-group-'+String(Math.floor(i/200)).padStart(4,'0'),card=i%10<7,p=pad(i);rows.push({...base('qa-row-'+p,group+(card?'-terms':'-notes'),card?'card':'note','Study தமிழ்-'+p),order:i,html:'<p>bodytoken-'+p+' குறிப்பு-'+p+' '+(paging.has(i)?'pageprobe ':'')+('Tamil learning தமிழ் networking memory practice '.repeat(8))+'</p>',...(card?{answer:'Answer '+p,trick:'Recall '+p}:{})})}await commit(rows)}
   if(n===5000)await commit([
    {...base('qa-rich-note-a','qa-group-0000-notes','note','Styled note one'),html:'<p>cyber<strong>security</strong> தமிழ்<strong>மொழி</strong></p>'},
    {...base('qa-rich-note-b','qa-group-0000-notes','note','Styled note two'),html:'<p>cybersecurity தமிழ்மொழி</p>'},
    {...base('qa-rich-term','qa-group-0000-terms','card','Styled term'),trick:'Memory hook',html:'<p>cyber<em>security</em> தமிழ்<strong>மொழி</strong></p>'}])
   await commit([{...base('qa-trash','','folder','Hidden QA'),trash:now},{...base('qa-trash-child','qa-trash','note','Hidden child'),html:'<p>pageprobe hidden-only</p>'},{...base('qa-mutable','','note','Mutable QA'),html:'<p>oldbodyprobe Café &amp; selective</p>'},{...base('qa-oversized','','note','Oversized QA'),html:'<p>oversized-only '+('x'.repeat(35000))+'</p>'},base('qa-ancestor','','folder','Ancestor QA'),{...base('qa-ancestor-note','qa-ancestor','note','Ancestor note'),html:'<p>ancestryprobe</p>'}])
  }finally{db.close()}
 },n)
 await page.goto(url);await desktop(page).waitFor();const openSearch=async()=>{await desktop(page).focus();await desktop(page).press('Control+k');const d=page.getByRole('dialog',{name:'Spotlight'});await d.waitFor();return d.getByRole('searchbox',{name:'Search Study Desktop'})}
 let input=await openSearch();
 // A closed native dialog leaves React's subtree mounted until its asynchronous
 // close event. Ignore that stale DOM. Return the completed query's labels and
 // errors together in the same browser turn, before a revision can clear them.
 const resultSelector='dialog[open][aria-label="Spotlight"] #results'
 const complete=async(q)=>{const snapshot=await page.waitForFunction(({selector,query})=>{const r=document.querySelector(selector);return r?.dataset.searchComplete==='true'&&r.dataset.searchQuery===query?{labels:[...r.querySelectorAll('button.match')].map(e=>e.getAttribute('aria-label')),alerts:[...r.querySelectorAll('[role=alert]')].map(e=>e.textContent)}:false},{selector:resultSelector,query:q.normalize().trim().toLowerCase()});try{const result=await snapshot.jsonValue();assert.deepEqual(result.alerts,[]);return result.labels}finally{await snapshot.dispose()}}
 const labels=()=>page.locator(resultSelector+' button.match').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')))
 const search=async(q,expected)=>{await input.fill(q);assert.deepEqual(await complete(q),expected)}
 const closeSearch=async()=>{const d=page.locator('dialog[aria-label="Spotlight"]');await btn(d,'Close dialog').click();await d.waitFor({state:'detached'})}
 const warm=async()=>{await page.waitForFunction(()=>window.__bodyProbe.events.some(e=>e.kind==='reply'&&e.operation==='build'&&e.result?.docs>0),undefined,{timeout:185000});const e=await page.evaluate(()=>window.__bodyProbe.events.find(e=>e.kind==='reply'&&e.operation==='build'&&e.result?.docs>0));assert.ok(e.result.records<=150000&&e.result.retainedBytes<=32*1024*1024);return e.result}
 const styled=['Open Styled note one','Open Styled note two','Open Styled term']
 let coldStyledQueries
 if(n===5000){const beforeStyledQueries=await page.evaluate(()=>window.__bodyProbe.events.filter(e=>e.kind==='request'&&e.operation==='query').length)
  await search('cybersecurity',styled)
  coldStyledQueries=await page.evaluate(()=>window.__bodyProbe.events.filter(e=>e.kind==='request'&&e.operation==='query').length)-beforeStyledQueries
  assert.equal(coldStyledQueries,0,'Styled first search should be cold durable scan')
 }
 await search('bodytoken-'+pad(Math.floor(n/2)),['Open '+name(Math.floor(n/2))]);const build=await warm();assert.equal(build.projectionVersion,2)
 const beginCapture=()=>page.evaluate(()=>Object.assign(window.__bodyProbe,{capture:true,gets:0,scans:0,maxTxGets:0,maxGetAll:0}))
 const endCapture=()=>page.evaluate(()=>{const p=window.__bodyProbe;p.capture=false;return {gets:p.gets,scans:p.scans,maxTxGets:p.maxTxGets,maxGetAll:p.maxGetAll}})
 if(n===5000){
  await beginCapture();await search('தமிழ்மொழி',styled);const styledReads=await endCapture();assert.equal(styledReads.scans,0);assert.ok(styledReads.gets>=3)
  await beginCapture();await search('cybersecurity',styled);const styledEnglishReads=await endCapture();assert.equal(styledEnglishReads.scans,0);assert.ok(styledEnglishReads.gets>=3)
  console.log('STYLED_SPOTLIGHT_NATIVE '+JSON.stringify({coldStyledQueries,styledReads,styledEnglishReads,build}))
 }
 await beginCapture();await search('குறிப்பு-'+pad(Math.floor(n/2)+11),['Open '+name(Math.floor(n/2)+11)]);const reads=await endCapture();assert.equal(reads.scans,0,'Warm selective query unexpectedly full-scanned');assert.ok(reads.gets>0&&reads.maxTxGets<=32,'Durable candidate reads not bounded');assert.ok(reads.gets<=4,'Intersected rare trigrams should leave only the exact fixture match and uncovered rows')
 const candidateReply=await page.evaluate(()=>window.__bodyProbe.events.findLast(e=>e.kind==='reply'&&e.operation==='query'&&Array.isArray(e.result)));assert.ok(candidateReply?.result.includes('qa-row-'+pad(Math.floor(n/2)+11)))
 await search('Cafe\u0301 & selective',['Open Mutable QA']);await search('oversized-only',['Open Oversized QA']);await search('hidden-only',[])
 await input.fill('pageprobe');const seen=[];for(let i=0;i<5;i++){seen.push(...await complete('pageprobe'));const more=btn(page,'More search results');if(!await more.count())break;await more.click()}
 assert.deepEqual(seen,Array.from({length:123},(_,i)=>'Open '+name(Math.floor(i*n/123))))
 const pagingWorkerRequests=await page.evaluate(()=>window.__bodyProbe.events.filter(e=>e.kind==='request'&&e.operation==='query'&&e.query==='pageprobe').length)
 assert.equal(pagingWorkerRequests,1,'Actual Spotlight automatic page and More results reuse one selective candidate query')
 await page.evaluate(()=>{window.__bodyProbe.delay=500;window.__abortAt=window.__bodyProbe.events.length})
 await input.fill('bodytoken-'+pad(Math.floor(n/2)+22));await page.waitForFunction(()=>window.__bodyProbe.events.slice(window.__abortAt).some(e=>e.kind==='request'&&e.operation==='query'))
 await search('bodytoken-'+pad(Math.floor(n/2)+33),['Open '+name(Math.floor(n/2)+33)]);await page.waitForTimeout(600);assert.deepEqual(await labels(),['Open '+name(Math.floor(n/2)+33)])
 await search('oldbodyprobe',['Open Mutable QA']);await btn(page,'Open Mutable QA').click();const win=page.locator('.window.active:not([hidden])');const editor=win.locator('.editor.tiptap[contenteditable=true]');await editor.waitFor();const before=await legacyCommitted(win);await editor.fill('newbodyprobe தமிழ்');await editor.blur();await saveLegacyDraft(win,before);await win.locator('button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 input=await openSearch();await search('oldbodyprobe',[]);await search('newbodyprobe',['Open Mutable QA']);assert.ok(await page.evaluate(()=>window.__bodyProbe.events.some(e=>e.kind==='request'&&e.operation==='query'&&e.dirty?.includes('qa-mutable'))),'Committed Save missing dirty overlay');await closeSearch()
 // The large fixture has more than 144 root groups, so exact target tiles
 // may be on a later Desktop page. Navigate the actual visible controls;
 // keep the same context-menu operation and durable assertions at every size.
 async function itemMenu(id,label){
  const root=desktop(page),tile=root.locator('[data-file-id='+JSON.stringify(id)+'] .file-tile')
  const status=root.locator('.finder-pagination [role="status"]')
  const previous=btn(root,'Previous page'),next=btn(root,'Next page')
  let steps=0
  const advance=async button=>{
   assert.ok(++steps<=12,'Desktop pagination exceeded fixture safety bound')
   const before=await status.textContent();assert.ok(before)
   await button.click()
   await page.waitForFunction(before=>{const el=document.querySelector('#desktop .finder-desktop .finder-pagination [role="status"]');return !!el&&el.textContent!==before},before,{timeout:5000})
  }
  if(!await tile.count()){
   while(await previous.count()&&await previous.isEnabled())await advance(previous)
   while(!await tile.count()&&await next.count()&&await next.isEnabled())await advance(next)
  }
  assert.equal(await tile.count(),1,'Exact Desktop target absent after bounded pagination: '+id)
  if(steps)console.log('BODY_INDEX_DESKTOP_PAGE_TARGET '+JSON.stringify({id,steps,status:await status.textContent()}))
  await tile.click({button:'right'});const menu=page.getByRole('menu',{name:'File actions'});await menu.getByRole('menuitem',{name:label,exact:true}).click();return label==='Rename'?page.locator('.finder-inline-rename'):page.locator('dialog[open]')
 }
 let d=await itemMenu('qa-mutable','Rename');await d.locator('input[name=name]').fill('Renamed QA');await btn(d,'Rename').click();await d.waitFor({state:'hidden'});input=await openSearch();await search('newbodyprobe',['Open Renamed QA']);await closeSearch()
 d=await itemMenu('qa-mutable','Move to…');await d.getByRole('textbox',{name:'Search destination folders'}).fill('Group 0');await d.getByRole('button',{name:/Group 0 Desktop \/ Group 0/}).click();await btn(d,'Move').click();await d.waitFor({state:'hidden'});input=await openSearch();await search('newbodyprobe',['Open Renamed QA']);assert.ok((await page.locator('#results button.match small').innerText()).includes('Group 0'));await closeSearch()
 d=await itemMenu('qa-ancestor','Move to Trash');await btn(d,'Move to Trash').click();await d.waitFor({state:'hidden'});input=await openSearch();await search('ancestryprobe',[]);await closeSearch()
 await btn(desktop(page),'Trash').click();d=page.locator('.window[data-system-window="Trash"]');await btn(d,'Restore Ancestor QA').click();await btn(d,'Restore Ancestor QA').waitFor({state:'detached'});await btn(d,'Close window').click();await d.waitFor({state:'hidden'});input=await openSearch();await search('ancestryprobe',['Open Ancestor note']);await closeSearch()
 input=await openSearch();await input.fill('networking');assert.equal((await complete('networking')).length,100);await input.fill('க');assert.equal((await complete('க')).length,100);await closeSearch()
 const other=await context.newPage();await other.goto(url);await other.getByText('Study Desktop is already open in another tab. Please close that tab and click Retry.',{exact:true}).waitFor();await other.close()
 await page.evaluate(async()=>{await navigator.serviceWorker.ready});await page.reload();await desktop(page).waitFor();await page.waitForFunction(()=>!!navigator.serviceWorker.controller);await context.setOffline(true);await page.reload();await desktop(page).waitFor();input=await openSearch();await search('newbodyprobe',['Open Renamed QA']);const offlineBuild=await warm();assert.equal(offlineBuild.docs,build.docs);assert.equal(offlineBuild.projectionVersion,2);if(n===5000)await search('தமிழ்மொழி',styled)
 await search('ancestryprobe',['Open Ancestor note']);const capabilityFixture=await page.evaluate(()=>window.__bodyCapabilityFixture);await closeSearch();await context.addInitScript(()=>{window.__bodyLowMemoryFixture=true;Object.defineProperty(navigator,'deviceMemory',{value:2,configurable:true});Object.defineProperty(navigator,'hardwareConcurrency',{value:8,configurable:true})});await page.reload();await desktop(page).waitFor();input=await openSearch();await search('newbodyprobe',['Open Renamed QA']);if(n===5000)await search('cybersecurity',styled);await page.waitForTimeout(2000);const lowMemory=await page.evaluate(()=>({memory:navigator.deviceMemory,cores:navigator.hardwareConcurrency,builds:window.__bodyProbe.events.filter(e=>e.kind==='request'&&e.operation==='build').length}));assert.deepEqual(lowMemory,{memory:2,cores:8,builds:0});assert.equal(errors.length,0,JSON.stringify(errors));console.log('BODY_INDEX_NATIVE_PASS '+JSON.stringify({records:n,build,offlineBuild,reads,pagination:seen.length,pagingWorkerRequests,dirtySave:true,renameMove:true,ancestorTrashRestore:true,abort:true,crossTab:true,offlineWorker:true,capabilityFixture,lowMemoryFallback:true}))
}finally{await context?.close();await browser?.close();await new Promise(ok=>server.close(ok))}

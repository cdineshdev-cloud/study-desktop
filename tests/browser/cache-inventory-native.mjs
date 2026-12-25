/** Native CacheStorage inventory/eviction/repair regression.
 * Disposable Chromium context and loopback build only; no real user library.
 * Unlike update-census and mock shell tests, exercises actual Cache API Vary
 * semantics, eviction and wrong-byte recovery in the active release.
 * Optional report: STUDY_CACHE_REPORT=path.json (or second positional arg).
 */
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFile,writeFile,mkdir} from 'node:fs/promises';import {resolve,join,dirname,extname} from 'node:path';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
import {vercelFixtureHeaders} from './vercel-header-fixture.mjs';
const req=createRequire(import.meta.url),{chromium}=req(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright'),dist=resolve(process.argv[2]||'dist'),out=process.env.STUDY_CACHE_REPORT||process.argv[3];const sw=await readFile(join(dist,'sw.js'),'utf8'),version=sw.match(/const version='([^']+)'/)[1],assets=JSON.parse(sw.match(/const assets=(\[[^\n]+?\])\.map/)[1]),packs=JSON.parse(sw.match(/const packs=(\[[^\n]+\]);/)[1]),swSha=createHash('sha256').update(sw).digest('hex');const allowed=new Set(['sw.js',...assets.map(x=>x.path.slice(2)),...packs.map(x=>x.path.slice(2))]);const requests=[],pending=new Set();let staleLeaf,phase='install';
const MIME={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.webmanifest':'application/manifest+json','.bin':'application/octet-stream'};
const prefix='/study-desktop/'
async function serve(req,res){
 try{
  const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html'
  if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'||!allowed.has(leaf))throw Error()
  // Count arrivals synchronously, not after an asynchronous file read. Keep
  // exact URL and phase so a browser-managed SW check is diagnosable.
  const stale=leaf===staleLeaf,arrival={leaf,phase,method:req.method,serviceWorker:req.headers['service-worker']??null,bytes:null,stale}
  requests.push(arrival)
  const data=stale?Buffer.from('synthetic stale bytes'):await readFile(join(dist,leaf))
  arrival.bytes=data.length
  res.writeHead(200,{'Content-Type':MIME[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)
 }catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}
}
const server=createServer((req,res)=>{const task=serve(req,res).finally(()=>pending.delete(task));pending.add(task)})
async function listen(port){
 await new Promise((resolve,reject)=>{const failed=e=>reject(e);server.once('error',failed);server.listen(port,'127.0.0.1',()=>{server.off('error',failed);resolve()})})
}
async function stopServer(){
 if(server.listening)await new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections?.()})
 await Promise.allSettled([...pending])
 assert.equal(pending.size,0,'Pre-offline server reads did not drain')
 assert.equal(server.listening,false,'Offline test source is still listening')
}
await listen(0)
const port=server.address().port,url='http://127.0.0.1:'+port+prefix
const browserRequests=[],browserByRequest=new WeakMap(),offOrigin=[]
function track(request){
 let event=browserByRequest.get(request)
 if(event)return event
 const requestUrl=request.url();if(!/^https?:/.test(requestUrl))return null
 if(!requestUrl.startsWith(url))offOrigin.push(requestUrl)
 event={url:requestUrl,phase,source:request.serviceWorker()?.url()?'service-worker':request.isNavigationRequest()?'navigation':'page-or-browser',resourceType:request.resourceType(),status:null,fromServiceWorker:null,failure:null}
 browserByRequest.set(request,event);browserRequests.push(event);return event
}
function verifyOfflineBrowser(label,navigationStatus){
 const events=browserRequests.filter(e=>e.phase===label)
 assert.ok(events.some(e=>e.url===url&&e.resourceType==='document'&&e.status===navigationStatus&&e.fromServiceWorker===true),'Missing actual offline service-worker navigation event')
 // Cached client responses are expected, as is a failed attempted repair
 // fetch when an asset is missing. No successful direct network transport.
 const unexpected=events.filter(e=>e.status!==null&&e.status>=200&&e.status<400&&e.fromServiceWorker!==true)
 assert.deepEqual(unexpected,[],'Successful non-service-worker transport while origin stopped')
 assert.deepEqual(offOrigin,[])
 return {events,successfulDirectTransport:unexpected.length}
}
let browser,context;try{
 browser=await chromium.launch({headless:true,executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']});context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'allow'});context.on('request',track);context.on('response',r=>{const e=track(r.request());if(e){e.status=r.status();e.fromServiceWorker=r.fromServiceWorker()}})
 context.on('requestfailed',r=>{const e=track(r);if(e)e.failure=r.failure()?.errorText??'request failed'})
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(45000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.locator('#files').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000});
 const cacheProof=await page.evaluate(async({version,assets})=>{const cache=await caches.open(version),keys=await cache.keys();let bytes=0,bad=[];for(const expected of assets){const r=await cache.match(new URL(expected.path,location.href));if(!r){bad.push('missing:'+expected.path);continue}const b=await r.arrayBuffer();bytes+=b.byteLength;const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');if(sha!==expected.sha256||b.byteLength!==expected.bytes)bad.push(expected.path)}return {keyCount:keys.length,checked:assets.length,bytes,bad}}, {version,assets});
 assert.equal(cacheProof.keyCount,assets.length);assert.deepEqual(cacheProof.bad,[]);

 phase='cache-mutations';const target=assets.find(a=>a.path==='./flow-worker.js')||assets.find(a=>a.path.startsWith('./part-'));assert.ok(target);
 const status=()=>page.evaluate(async()=>{const worker=navigator.serviceWorker.controller;return new Promise((resolve,reject)=>{const ch=new MessageChannel(),timer=setTimeout(()=>reject(Error('status timeout')),6000);ch.port1.onmessage=e=>{clearTimeout(timer);ch.port1.close();resolve(e.data)};worker.postMessage({type:'study-shell-status'},[ch.port2])})});
 const assertStatus=(s,count)=>{assert.equal(s.type,'study-shell-status');assert.equal(s.version,version);assert.equal(s.expected,assets.length);assert.equal(s.cached,count);assert.equal(s.ready,count===assets.length)};
 const readyStatus=await status();assertStatus(readyStatus,assets.length);
 const mutations=await page.evaluate(async({version,target})=>{
  const cache=await caches.open(version),url=new URL(target.path,location.href).href,original=await cache.match(url);
  const status=async()=>new Promise((resolve,reject)=>{const ch=new MessageChannel(),timer=setTimeout(()=>{ch.port1.close();reject(Error('status timeout'))},6000);ch.port1.onmessage=e=>{clearTimeout(timer);ch.port1.close();resolve(e.data)};navigator.serviceWorker.controller.postMessage({type:'study-shell-status'},[ch.port2])});
  const user=await caches.open('synthetic-unrelated-user-cache');await user.put(new URL('./synthetic-user-marker',location.href),new Response('exact preserved synthetic cache marker'));
  const results={};try{await cache.put(new Request(url,{method:'HEAD'}),new Response('HEAD'));results.headRejected=false}catch(e){results.headRejected=e instanceof TypeError}
  await cache.put(url+'?extra=1',original.clone());await cache.delete(url);results.queryVariant=await status();
  results.putVariants=[];for(const v of ['one','two']){await cache.put(new Request(url,{headers:{'X-Synthetic':v}}),new Response(v,{headers:{Vary:'X-Synthetic'}}));results.putVariants.push((await cache.keys()).filter(k=>k.url===url).map(k=>k.headers.get('X-Synthetic')))}
  results.qualifiedVariants=(await cache.keys()).filter(k=>k.url===url).map(k=>k.headers.get('X-Synthetic'));
  results.qualifiedStatus=await status();results.qualifiedPlainMatch=!!await cache.match(url);
  await cache.put(url,new Response(await original.clone().arrayBuffer(),{headers:original.headers}));
  results.restored=await status();
  // Actual reload with a missing entry, then reachable wrong bytes and exact repair.
  await cache.delete(url,{ignoreVary:true});if((await cache.keys()).some(k=>k.url===url))throw Error('Cache variant deletion did not clear exact URL');
  await cache.delete(url+'?extra=1');results.evicted=await status();return results;
 },{version,target});
 assert.equal(mutations.headRejected,true);assertStatus(mutations.queryVariant,assets.length-1);assert.deepEqual(mutations.putVariants[0],['one']);assert.ok(mutations.qualifiedVariants.includes('two'));assert.deepEqual(mutations.qualifiedVariants,mutations.putVariants[1]);assert.equal(mutations.qualifiedPlainMatch,false);assertStatus(mutations.qualifiedStatus,assets.length-1);assertStatus(mutations.restored,assets.length);assertStatus(mutations.evicted,assets.length-1);
 // Browser offline emulation can still allow a browser-managed update
 // request or a pre-boundary response to arrive. Stop the actual source
 // and drain accepted reads first, instead of relying on a timed sleep.
 await stopServer();await context.setOffline(true);phase='offline-missing';const requestCount=requests.length;
 const missing=await page.reload();assert.equal(missing.status(),503);assert.equal(missing.fromServiceWorker(),true);assert.match(await page.locator('body').innerText(),/Offline app files are incomplete/);
 const offlineRequestCount=requests.length-requestCount;assert.equal(server.listening,false);assert.equal(offlineRequestCount,0,JSON.stringify(requests.slice(requestCount)));
 const missingAfter=await page.evaluate(async({version,target})=>!await(await caches.open(version)).match(new URL(target.path,location.href)),{version,target});assert.ok(missingAfter);const missingBrowser=verifyOfflineBrowser('offline-missing',503);
 phase='online-stale';staleLeaf=target.path.slice(2);const staleBoundary=requests.length;await listen(port);assert.equal(server.listening,true);await context.setOffline(false)
 const rejected=await page.reload();assert.equal(rejected.status(),503);assert.equal(rejected.fromServiceWorker(),true)
 const staleTransport=requests.slice(staleBoundary).filter(r=>r.leaf===target.path.slice(2));assert.ok(staleTransport.some(r=>r.stale&&r.bytes===Buffer.byteLength('synthetic stale bytes')),'Actual stale target bytes were not requested')
 const staleAfter=await page.evaluate(async({version,target})=>!await(await caches.open(version)).match(new URL(target.path,location.href)),{version,target});assert.ok(staleAfter);
 phase='online-repair';staleLeaf=undefined;const repairBoundary=requests.length;const repaired=await page.reload();assert.equal(repaired.status(),200);assert.equal(repaired.fromServiceWorker(),true);await page.locator('#files').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready');const repairStatus=await status();assertStatus(repairStatus,assets.length);const repairTransport=requests.slice(repairBoundary).filter(r=>r.leaf===target.path.slice(2));assert.ok(repairTransport.some(r=>!r.stale&&r.bytes===target.bytes),'Actual exact target bytes were not requested');
 const final=await page.evaluate(async({version,assets})=>{const cache=await caches.open(version),keys=await cache.keys();let bytes=0,bad=[];for(const expected of assets){const r=await cache.match(new URL(expected.path,location.href));if(!r){bad.push('missing:'+expected.path);continue}const b=await r.arrayBuffer();bytes+=b.byteLength;const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');if(sha!==expected.sha256||b.byteLength!==expected.bytes)bad.push(expected.path)}const user=await caches.open('synthetic-unrelated-user-cache'),marker=await(await user.match(new URL('./synthetic-user-marker',location.href))).text();return {keyCount:keys.length,checked:assets.length,bytes,bad,marker}}, {version,assets});
 assert.equal(final.keyCount,assets.length);assert.deepEqual(final.bad,[]);assert.equal(final.marker,'exact preserved synthetic cache marker');
 await stopServer();await context.setOffline(true);phase='offline-complete';const coldStart=performance.now(),before=requests.length;
 const cold=await page.reload();assert.equal(cold.status(),200);assert.equal(cold.fromServiceWorker(),true);await page.locator('#files').waitFor();const coldMs=performance.now()-coldStart;await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready');assertStatus(await status(),assets.length);assert.equal(server.listening,false);const completeBrowser=verifyOfflineBrowser('offline-complete',200);
 const report={dist,swSha,version,cacheProof,readyStatus,mutations,missingStatus:missing.status(),offlineRequestCount,missingBrowser,staleStatus:rejected.status(),staleTransport,repairStatus,repairTransport,final,offlineSourceStopped:true,completeBrowser,cold:{status:cold.status(),ms:coldMs,networkRequests:requests.length-before},offOrigin,errors};assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[]);assert.equal(report.cold.networkRequests,0,JSON.stringify(requests.slice(before)));
 if(out){const file=resolve(out);await mkdir(dirname(file),{recursive:true});await writeFile(file,JSON.stringify(report,null,2)+'\n')}console.log(JSON.stringify(report));
}catch(error){console.error('CACHE_INVENTORY_FAILURE '+JSON.stringify({phase,requests:requests.slice(-12),browserRequests:browserRequests.slice(-15),listening:server.listening}));throw error}finally{await context?.close();await browser?.close();await stopServer()}

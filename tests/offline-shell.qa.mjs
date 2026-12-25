import assert from 'node:assert/strict'
import {parseOfflinePacks,verifyPackBytes} from '../scripts/offline-packs.mjs'
import {createHash,webcrypto} from 'node:crypto'
import fs from 'node:fs/promises'
import vm from 'node:vm'
import path from 'node:path'
import {test} from 'node:test'
import {assertVercelFrameHeaders,vercelFixtureHeaders} from './browser/vercel-header-fixture.mjs'

const dist=process.env.STUDY_TEST_DIST||'dist'
const worker=await fs.readFile(path.join(dist,'sw.js'),'utf8')
const template=await fs.readFile('src/pwa/service.txt','utf8')
const manifest=JSON.parse(await fs.readFile(path.join(dist,'manifest.webmanifest'),'utf8'))
const assets=JSON.parse(worker.match(/const assets=(\[.*?\])\.map\(entry/s)[1])
const transport=parseOfflinePacks(worker,assets),packs=transport.packs
const version=worker.match(/const version='([^']+)'/)[1]
const origin='https://study.example.invalid',root=origin+'/study/',index=root+'index.html'
const lookup=new Map()
for(const entry of assets)lookup.set(new URL(entry.path,root).href,await fs.readFile(path.join(dist,entry.path)))

const packLookup=new Map();for(const p of packs){const bytes=await fs.readFile(path.join(dist,p.path));verifyPackBytes(p,bytes,transport.byName);packLookup.set(new URL(p.path,root).href,bytes)}
function harness({streams=true,securityHeaders=()=>({'Content-Security-Policy':"default-src 'self'"})}={}){
 const events={},maps=new Map(),network=[],removed=[],state={online:true,claimed:false,windowClients:[],clientQuery:undefined,navigatorOnline:undefined,hintAfterRequests:undefined,hang:false,aborts:0,timers:[],keyScans:0,matchScans:0,unavailableKeys:false,qualifiedKeys:new Set()},stale=new Set()
 const key=req=>new URL(typeof req==='string'?req:req.url,root).href
 const caches={
  keys:async()=>[...maps.keys()],
  delete:async name=>{removed.push(name);return maps.delete(name)},
  open:async name=>{
   if(!maps.has(name))maps.set(name,new Map())
   const data=maps.get(name)
   return {keys:async()=>{state.keyScans++;if(state.unavailableKeys)throw Error('Inventory unavailable');return [...data.keys()].map(url=>new Request(url,state.qualifiedKeys.has(url)?{headers:{'X-Proof':'synthetic'}}:{}))},match:async req=>{state.matchScans++;return state.qualifiedKeys.has(key(req))?undefined:data.get(key(req))?.clone()},put:async(req,response)=>{data.set(key(req),response.clone());state.qualifiedKeys.delete(key(req))}}
  }
 }
 const fetcher=async req=>{
  const url=key(req);network.push({url,cache:req.cache})
  if(state.hang)return new Promise((resolve,reject)=>{const onAbort=()=>{state.aborts++;reject(Error('Fetch aborted'))};if(req.signal.aborted)onAbort();else req.signal.addEventListener('abort',onAbort,{once:true})})
  if(!state.online)throw Error('Offline')
  const bytes=lookup.get(url)??packLookup.get(url);if(!bytes)return new Response('Missing',{status:404})
  return new Response(stale.has(url)?Buffer.from('stale release bytes'):bytes,{headers:{...(packLookup.has(url)?{'Referrer-Policy':'no-referrer'}:{}),'Content-Type':url.endsWith('.html')?'text/html':url.endsWith('.js')?'application/javascript':'application/octet-stream',...securityHeaders(new URL(url).pathname.split('/').pop())}})
 }
 const self={location:{href:root+'sw.js',origin},navigator:{get onLine(){return state.navigatorOnline??(state.hintAfterRequests!==undefined&&network.length>=state.hintAfterRequests?false:state.online)}},addEventListener:(event,fn)=>events[event]=fn,clients:{claim:async()=>{state.claimed=true},matchAll:async options=>{state.clientQuery=options;return state.windowClients}}}
 vm.runInNewContext(worker,{URL,Request,Response,Headers,DecompressionStream:streams?DecompressionStream:undefined,AbortController,setTimeout:(callback,ms)=>{state.timers.push(ms);return setTimeout(callback,state.hang&&ms===15000?1:ms)},clearTimeout,crypto:webcrypto,self,caches,fetch:fetcher,Uint8Array,Promise,Map,Error})
 const lifecycle=async name=>{let task;events[name]({waitUntil:p=>task=p});await task}
 const handle=(url,mode='navigate',method='GET',headers={})=>{
  let response;events.fetch({request:{url:key(url),mode,method,headers:new Headers(headers)},respondWith:p=>response=p});return response
 }
 const status=async()=>{let task,result;events.message({data:{type:'study-shell-status'},ports:[{postMessage:r=>result=r}],waitUntil:p=>task=p});await task;return result}
 const audit=async(source,expectedVersion)=>{let task,result;events.message({data:{type:'study-update-safety',expectedVersion},source,ports:[{postMessage:r=>result=r}],waitUntil:p=>task=p});await task;return result}
 const seed=async(name,url,body)=>{await(await caches.open(name)).put(url,new Response(body))}
 return {maps,network,removed,state,stale,lifecycle,handle,status,seed,audit}
}

test('PWA manifest and actual built runtime assets use deterministic versioned content hashes',async()=>{
 assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./')
 for(const icon of manifest.icons)assert.ok(lookup.has(new URL(icon.src,root).href))
 const expected='study-desktop-shell-'+createHash('sha256').update(template).update('\0').update(JSON.stringify(assets)).update('\0').update(JSON.stringify(packs)).digest('hex').slice(0,24)
 assert.equal(version,expected)
 assert.ok(assets.some(x=>x.path==='./index.html'));assert.ok(assets.some(x=>x.path==='./app.js'))
 assert.ok(assets.some(x=>x.path==='./style.css'));assert.ok(assets.filter(x=>/part-.*\.js$/.test(x.path)).length>0)
 for(const asset of assets){const bytes=lookup.get(new URL(asset.path,root).href);assert.equal(bytes.length,asset.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256)}
})
test('verified installation and cold offline shell + all built lazy chunks restore byte-exact, no network',async()=>{
 const h=harness();await h.lifecycle('install');await h.lifecycle('activate');assert.equal(h.state.claimed,true)
 assert.ok(h.network.every(x=>x.cache==='reload'));assert.equal((await h.status()).ready,true)
 assert.equal(h.network.length,transport.installRequests);assert.ok(h.network.length<=25)
 assert.deepEqual([...h.maps.get(version).keys()].sort(),[...lookup.keys()].sort())
 const packed=[...h.maps.get(version)].filter(([,r])=>r.headers.get('Referrer-Policy')==='no-referrer').map(([u])=>u).sort();assert.deepEqual(packed,[...transport.covered].map(x=>new URL(x,root).href).sort())
 h.state.online=false;const network=h.network.length
 for(const url of [root,root+'?installed=1',index]){const result=await h.handle(url);assert.deepEqual(Buffer.from(await result.arrayBuffer()),lookup.get(index));assert.equal(result.headers.get('Content-Security-Policy'),"default-src 'self'")}
 for(const [url,bytes] of lookup){const result=await h.handle(url,'cors');assert.deepEqual(Buffer.from(await result.arrayBuffer()),bytes,url)}
 assert.equal(h.network.length,network)
})
test('install refuses stale mixed-release bytes and preserves previous shell/user cache',async()=>{
 const h=harness();await h.seed('study-desktop-shell-old',index,'previous');await h.seed('user-attachment-cache',root+'synthetic','asset')
 h.stale.add(root+'app.js');await assert.rejects(h.lifecycle('install'),/Offline asset changed/)
 assert.equal(h.maps.has(version),false);assert.equal(h.maps.has('study-desktop-shell-old'),true);assert.equal(h.maps.has('user-attachment-cache'),true)
})
test('activation clears only prior shell caches after completeness and keeps unrelated entries',async()=>{
 const h=harness();await h.seed('study-desktop-shell-old',index,'previous');await h.seed('user-attachment-cache',root+'synthetic','asset')
 await h.lifecycle('install');await h.lifecycle('activate')
 assert.deepEqual(h.removed,['study-desktop-shell-old']);assert.equal(h.maps.has('user-attachment-cache'),true)
})
test('missing asset prevents misleading blank offline launch; online repair is hash verified',async()=>{
 const h=harness();await h.lifecycle('install');const asset=root+'app.js';h.maps.get(version).delete(asset)
 assert.equal((await h.status()).ready,false);h.state.online=false
 let response=await h.handle(root);assert.equal(response.status,503);assert.match(await response.text(),/Offline app files are incomplete/);assert.equal(h.maps.get(version).has(asset),false)
 h.state.online=true;h.stale.add(asset)
 response=await h.handle(root);assert.equal(response.status,503);assert.equal(h.maps.get(version).has(asset),false)
 h.stale.clear();response=await h.handle(root);assert.deepEqual(Buffer.from(await response.arrayBuffer()),lookup.get(index));assert.equal((await h.status()).ready,true)
})
test('no interception for unknown paths, data APIs, cross-origin links, POST, or Range',async()=>{
 const h=harness();await h.lifecycle('install');const network=h.network.length
 for(const request of [()=>h.handle(root+'api/private'),()=>h.handle(root+'notes.json','cors'),()=>h.handle('https://external.invalid/image.png','cors'),()=>h.handle(root,'navigate','POST'),()=>h.handle(root+'app.js','cors','GET',{Range:'bytes=0-5'})])assert.equal(request(),undefined)
 assert.equal(h.network.length,network)
})

test('unsupported gzip stream falls back to every verified original URL',async()=>{
 const h=harness({streams:false});await h.lifecycle('install');assert.equal((await h.status()).ready,true)
 assert.deepEqual(h.network.map(r=>r.url).sort(),[...lookup.keys()].sort())
 assert.deepEqual([...h.maps.get(version).keys()].sort(),[...lookup.keys()].sort())
})
test('corrupt pack falls back to verified original assets and does not remove active old cache',async()=>{
 const h=harness();await h.seed('study-desktop-shell-old',index,'previous');h.stale.add(new URL(packs[0].path,root).href)
 await h.lifecycle('install');assert.equal((await h.status()).ready,true);assert.ok(h.maps.has('study-desktop-shell-old'))
 for(const [url,bytes] of lookup)assert.deepEqual(Buffer.from(await h.maps.get(version).get(url).arrayBuffer()),bytes)
})
test('corrupt pack and corrupt original fallback refuse candidate, preserve active cache',async()=>{
 const h=harness();await h.seed('study-desktop-shell-old',index,'previous');h.stale.add(new URL(packs[0].path,root).href);h.stale.add(new URL(packs[0].entries[0],root).href)
 await assert.rejects(h.lifecycle('install'),/Offline asset changed/);assert.equal(h.maps.has(version),false);assert.ok(h.maps.has('study-desktop-shell-old'))
})

test('Vercel HTTP frame-denial and original security headers survive verified cold offline root/query/index and lazy assets',async()=>{
 for(const streams of [true,false]){
  const h=harness({streams,securityHeaders:vercelFixtureHeaders});await h.lifecycle('install');await h.lifecycle('activate')
  assert.equal((await h.status()).ready,true);assert.equal(h.network.length,streams?transport.installRequests:assets.length);h.state.online=false;const before=h.network.length
  for(const url of [root,root+'?installed=1',index]){const response=await h.handle(url);assert.deepEqual(Buffer.from(await response.arrayBuffer()),lookup.get(index));assertVercelFrameHeaders(Object.fromEntries(response.headers))}
  for(const [url,bytes] of lookup){const response=await h.handle(url,'cors');assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes,url);assertVercelFrameHeaders(Object.fromEntries(response.headers))}
  assert.equal(h.network.length,before)
 }
})

test('False navigator offline hint cannot prevent reachable verified install, including packs and security headers',async()=>{
 for(const streams of [true,false]){
  const h=harness({streams,securityHeaders:vercelFixtureHeaders});await h.seed('study-desktop-shell-old',index,'previous');h.state.navigatorOnline=false
  await h.lifecycle('install');assert.equal((await h.status()).ready,true);assert.ok(h.maps.has('study-desktop-shell-old'))
  assert.equal(h.network.length,streams?transport.installRequests:assets.length);assert.ok(h.network.every(x=>x.cache==='reload'))
  for(const [url,bytes] of lookup){const response=await h.maps.get(version).get(url);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes,url);assertVercelFrameHeaders(Object.fromEntries(response.headers))}
 }
})
test('False offline hint specifically during packed transport does not block valid gzip pack fetch',async()=>{
 const h=harness();await h.seed('study-desktop-shell-old',index,'previous')
 h.state.hintAfterRequests=assets.length-transport.covered.size
 await h.lifecycle('install');assert.equal((await h.status()).ready,true);assert.equal(h.network.length,transport.installRequests);assert.ok(h.network.some(x=>packLookup.has(x.url)));assert.ok(h.maps.has('study-desktop-shell-old'))
})
test('False offline hint repairs missing cache only by exact reachable bytes, stale bytes remain rejected',async()=>{
 const h=harness({securityHeaders:vercelFixtureHeaders});await h.lifecycle('install');const app=root+'app.js';h.maps.get(version).delete(app);h.state.navigatorOnline=false;h.stale.add(app)
 const first=await h.handle(root);assert.equal(first.status,503);assert.equal(h.maps.get(version).has(app),false)
 h.stale.clear();const second=await h.handle(root)
 assert.deepEqual(Buffer.from(await second.arrayBuffer()),lookup.get(index));assertVercelFrameHeaders(Object.fromEntries(second.headers));assert.equal((await h.status()).ready,true)
})
test('Actual offline install refuses candidate, old/user cache stays; partial repair fails visibly',async()=>{
 const h=harness();await h.seed('study-desktop-shell-old',index,'previous');await h.seed('user-cache',root+'synthetic','user');h.state.online=false
 await assert.rejects(h.lifecycle('install'));assert.equal(h.maps.has(version),false);assert.ok(h.maps.has('study-desktop-shell-old'));assert.ok(h.maps.has('user-cache'));assert.equal(h.state.claimed,false)
 assert.ok(h.network.length>0&&h.network.length<=6)
 const r=harness();await r.lifecycle('install');r.maps.get(version).delete(root+'app.js');r.state.online=false
 const old=r.network.length,res=await r.handle(root);assert.equal(res.status,503);assert.match(await res.text(),/Offline app files are incomplete/);assert.equal(r.maps.get(version).has(root+'app.js'),false)
 assert.equal(r.network.length-old,1)
})
test('Unreachable hanging request obeys original 15-second abort deadline and preserves old shell',async()=>{
 const h=harness();await h.seed('study-desktop-shell-old',index,'previous');h.state.navigatorOnline=false;h.state.hang=true
 await assert.rejects(h.lifecycle('install'));assert.equal(h.maps.has(version),false);assert.ok(h.maps.has('study-desktop-shell-old'));assert.equal(h.state.claimed,false)
 assert.ok(h.network.length>0&&h.network.length<=6);assert.equal(h.state.aborts,h.network.length);assert.equal(h.state.timers.length,h.network.length);assert.ok(h.state.timers.every(ms=>ms===15000))
})


test('Read-only update census requires exact release and matching scoped source, includes uncontrolled windows, never activates',async()=>{
 const h=harness();await h.lifecycle('install')
 const source={id:'qa-source',type:'window',url:root},second={id:'qa-second',type:'window',url:root+'index.html'},outside={id:'outside',type:'window',url:origin+'/other/'}
 h.state.windowClients=[source,outside]
 const valid=await h.audit(source,version)
 assert.equal(valid.ready,true);assert.equal(valid.sourcePresent,true);assert.equal(valid.clients,1);assert.equal(h.state.clientQuery.type,'window');assert.equal(h.state.clientQuery.includeUncontrolled,true)
 h.state.windowClients=[source,second,outside];assert.equal((await h.audit(source,version)).clients,2)
 assert.equal((await h.audit(source,'wrong-version')).sourcePresent,false)
 assert.equal((await h.audit(outside,version)).sourcePresent,false)
 assert.equal((await h.audit({...source,id:'not-sender'},version)).sourcePresent,false)
 assert.equal((await h.audit(null,version)).ready,false)
 assert.equal(h.state.claimed,false);assert.deepEqual(h.removed,[])
})

test('Inventory avoids per-response matches, counts exact plain GET keys and falls back for Vary-qualified or unavailable keys',async()=>{
 const h=harness();await h.lifecycle('install');const asset=root+'app.js',cache=h.maps.get(version);
 const keyBefore=h.state.keyScans,matchBefore=h.state.matchScans;
 assert.equal((await h.status()).ready,true);assert.equal(h.state.keyScans,keyBefore+1);assert.equal(h.state.matchScans,matchBefore);
 const original=cache.get(asset);cache.delete(asset);cache.set(asset+'?extra=1',original);
 assert.equal((await h.status()).cached,assets.length-1,'query variant cannot satisfy exact asset');
 cache.set(asset,original);h.state.qualifiedKeys.add(asset);
 const qualifiedBefore=h.state.matchScans;assert.equal((await h.status()).cached,assets.length-1,'Vary-qualified key must not be counted');assert.equal(h.state.matchScans,qualifiedBefore+assets.length);
 h.state.qualifiedKeys.delete(asset);h.state.unavailableKeys=true;const unavailableBefore=h.state.matchScans;
 assert.equal((await h.status()).ready,true);assert.equal(h.state.matchScans,unavailableBefore+assets.length);
 h.state.unavailableKeys=false;cache.delete(asset);h.state.online=false;
 assert.equal((await h.status()).ready,false,'fresh inventory detects later eviction');assert.equal((await h.handle(root)).status,503);
 h.state.online=true;assert.equal((await h.handle(root)).status,200);assert.equal((await h.status()).ready,true);
})

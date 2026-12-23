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
 const events={},maps=new Map(),network=[],removed=[],state={online:true,claimed:false},stale=new Set()
 const key=req=>new URL(typeof req==='string'?req:req.url,root).href
 const caches={
  keys:async()=>[...maps.keys()],
  delete:async name=>{removed.push(name);return maps.delete(name)},
  open:async name=>{
   if(!maps.has(name))maps.set(name,new Map())
   const data=maps.get(name)
   return {match:async req=>data.get(key(req))?.clone(),put:async(req,response)=>{data.set(key(req),response.clone())}}
  }
 }
 const fetcher=async req=>{
  const url=key(req);network.push({url,cache:req.cache})
  if(!state.online)throw Error('Offline')
  const bytes=lookup.get(url)??packLookup.get(url);if(!bytes)return new Response('Missing',{status:404})
  return new Response(stale.has(url)?Buffer.from('stale release bytes'):bytes,{headers:{...(packLookup.has(url)?{'Referrer-Policy':'no-referrer'}:{}),'Content-Type':url.endsWith('.html')?'text/html':url.endsWith('.js')?'application/javascript':'application/octet-stream',...securityHeaders(new URL(url).pathname.split('/').pop())}})
 }
 const self={location:{href:root+'sw.js',origin},navigator:{get onLine(){return state.online}},addEventListener:(event,fn)=>events[event]=fn,clients:{claim:async()=>{state.claimed=true}}}
 vm.runInNewContext(worker,{URL,Request,Response,Headers,DecompressionStream:streams?DecompressionStream:undefined,AbortController,setTimeout,clearTimeout,crypto:webcrypto,self,caches,fetch:fetcher,Uint8Array,Promise,Map,Error})
 const lifecycle=async name=>{let task;events[name]({waitUntil:p=>task=p});await task}
 const handle=(url,mode='navigate',method='GET',headers={})=>{
  let response;events.fetch({request:{url:key(url),mode,method,headers:new Headers(headers)},respondWith:p=>response=p});return response
 }
 const status=async()=>{let task,result;events.message({data:{type:'study-shell-status'},ports:[{postMessage:r=>result=r}],waitUntil:p=>task=p});await task;return result}
 const seed=async(name,url,body)=>{await(await caches.open(name)).put(url,new Response(body))}
 return {maps,network,removed,state,stale,lifecycle,handle,status,seed}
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

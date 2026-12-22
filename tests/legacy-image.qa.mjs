/**
 * Synthetic storage regression suite for Study Desktop V2.
 *
 * Run from checkout:
 *   node tests/storage.qa.mjs /absolute/path/to/qa-deps/node_modules
 * Test-only dependencies (installed outside checkout): jsdom, fake-indexeddb.
 * esbuild and application dependencies come from checkout's locked npm install.
 * No browser/user data or Site credentials are accessed.
 */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const qaDeps=process.argv[2]
if(!qaDeps)throw Error('Pass the absolute path of QA-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
console.log('Loading QA dependencies');const {JSDOM}=req('jsdom')
const fake=req('fake-indexeddb')
console.log('Preparing synthetic DOM');const dom=new JSDOM('<!DOCTYPE html><html><body><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',virtualConsole:new (req('jsdom').VirtualConsole)()})
// Node-native Blob/File for fake IndexedDB structured clones.
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
set('window',dom.window);set('document',dom.window.document);set('localStorage',dom.window.localStorage);set('location',dom.window.location)
set('CustomEvent',dom.window.CustomEvent);set('Event',dom.window.Event)
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
// Transparent deterministic Web Locks shim: no real cross-tab browser process tested.
const locks=new Set()
set('navigator',{locks:{request(name,opts,cb){
 if(locks.has(name))return Promise.resolve(cb(null))
 locks.add(name)
 return Promise.resolve(cb({name})).finally(()=>locks.delete(name))
}}})
class NodeFileReader {
 result=null
 async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}
}
set('FileReader',NodeFileReader)
const legacy={version:1,theme:'dark',view:'list',items:[
 {id:'legacy-sub',type:'subject',parent:null,name:'QA Networking',updated:1,slot:4},
 {id:'legacy-ch',type:'chapter',parent:'legacy-sub',name:'Chapter',updated:2},
 {id:'legacy-md',type:'module',parent:'legacy-ch',name:'Module',updated:3},
 {id:'legacy-con',type:'concept',parent:'legacy-md',name:'TCP',updated:4},
 {id:'legacy-note',type:'note',parent:'legacy-con',name:'தமிழ்',updated:5,html:'<h2>நினைவில் கொள்ள</h2><pre>one\n  two</pre><script>bad()</script><a href="javascript:alert(1)">bad</a>'},
 {id:'legacy-card',type:'card',parent:'legacy-con',name:'ACK',updated:6,answer:'Acknowledge',state:'known'},
 {id:'legacy-card2',type:'card',parent:'legacy-con',name:'SYN',updated:7,answer:'Synchronize',state:'again'},
]}
localStorage.setItem('study.desktop.1',JSON.stringify(legacy))
const bundleDir=await mkdtemp(join(tmpdir(),'study-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const bundled=join(bundleDir,'store.mjs')
let store
const results=[]
let failures=0
async function test(name,fn){
 console.log('RUN',name);const started=performance.now()
 try{await fn();results.push({name,status:'PASS',ms:+(performance.now()-started).toFixed(1)})}
 catch(e){failures++;results.push({name,status:'FAIL',ms:+(performance.now()-started).toFixed(1),error:e.stack||e.message})}
}
const wait=ms=>new Promise(res=>setTimeout(res,ms))
async function reject(fn){await assert.rejects(async()=>{await fn()})}
try{
 console.log('Bundling store');await build({entryPoints:[join(checkout,'src/storage/store.ts')],bundle:true,platform:'node',format:'esm',outfile:bundled,logLevel:'error'})
 console.log('Importing bundled store');store=await import(pathToFileURL(bundled).href)
 const {db,items,progress,get,kids,chain,path,tree,topIds,fresh,put,transfer,find,rate,purge,readBackup,makeBackup,clean,link}=store
 const getBackup=async()=>{const data=await makeBackup();return typeof data==='string'?JSON.parse(data):data}
 const toFile=x=>new File([JSON.stringify(x)],'fixture.json',{type:'application/json'})
 const trash=async(x,on=true)=>put({...get(x.id),trash:on?Date.now():undefined})

 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHmQAAAAASUVORK5CYII='
 const imageHtml='<p>தமிழ் படம்</p><img alt="Synthetic PNG" src="data:image/png;base64,'+png+'"><p>பின்னர்</p>'
 legacy.items.find(x=>x.id==='legacy-note').html=imageHtml
 const original=JSON.stringify(legacy);localStorage.setItem('study.desktop.1',original)
 let assetId
 await test('Automatic legacy inline image migration preserves exact original PNG bytes and original V1 storage',async()=>{
  await store.init()
  assert.equal(localStorage.getItem('study.desktop.1'),original)
  const migrated=get('legacy-note')
  const t=document.createElement('template');t.innerHTML=migrated.html
  const figure=t.content.querySelector('figure[data-asset]')
  assert.ok(figure);assetId=figure.dataset.asset
  assert.equal(figure.dataset.caption,'Synthetic PNG')
  assert.equal(t.content.querySelectorAll('p').length,2)
  const asset=await db.assets.get(assetId)
  assert.equal(asset.blob.type,'image/png')
  assert.equal(Buffer.from(await asset.blob.arrayBuffer()).toString('base64'),png)
  const data=await makeBackup()
  assert.equal(data.assets.find(x=>x.id===assetId).data,png)
  assert.equal((await readBackup(toFile(data))).count,data.entries.length)
 })
 await test('Unsupported unresolved legacy image and malformed embedded bytes reject without modifying current data',async()=>{
  const stable=await makeBackup(),mutate=html=>{const d=structuredClone(legacy);d.items.find(x=>x.id==='legacy-note').html=html;return d}
  await reject(()=>readBackup(toFile(mutate('<img src="blob:old-origin">'))))
  await reject(()=>readBackup(toFile(mutate('<img src="https://example.test/remote.png">'))))
  await reject(()=>readBackup(toFile(mutate('<img src="data:image/png;base64,%%%invalid">'))))
  assert.deepEqual(await makeBackup(),stable)
  assert.equal(localStorage.getItem('study.desktop.1'),original)
 })
 await test('V1 import stages and actually restores inline image into distinct binary asset while preserving exact original bytes',async()=>{
  const data=await readBackup(toFile(legacy))
  assert.equal(data.count,8)
  await store.patch('legacy-note',{html:'<p>temporary edit</p>'})
  await data.restore()
  const restored=await db.entries.get('legacy-note')
  const t=document.createElement('template');t.innerHTML=restored.html
  const id=t.content.querySelector('figure').dataset.asset
  const asset=await db.assets.get(id)
  assert.equal(Buffer.from(await asset.blob.arrayBuffer()).toString('base64'),png)
  assert.equal(await db.assets.count(),1)
  assert.equal(localStorage.getItem('study.desktop.1'),original)
 })
}finally{
 console.log(JSON.stringify({environment:'Node + jsdom + fake-indexeddb; synthetic origin, no real browser',results,passed:results.length-failures,failed:failures},null,2))
 store?.db.close();dom.window.close()
 await rm(bundleDir,{recursive:true,force:true})
 // Web Locks modeled as unresolved Promise; no live browser tab or real lock.
 if(failures)process.exitCode=1
}

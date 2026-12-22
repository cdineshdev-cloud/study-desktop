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
 console.log('Bundling store');await build({stdin:{contents:"export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:bundled,logLevel:'error'})
 console.log('Importing bundled store');store=await import(pathToFileURL(bundled).href)
 const {db,items,progress,get,kids,chain,path,tree,topIds,fresh,put,transfer,find,rate,purge,readBackup,makeBackup,clean,link}=store
 const getBackup=async()=>{const data=await makeBackup();return typeof data==='string'?JSON.parse(data):data}
 const toFile=x=>new File([JSON.stringify(x)],'fixture.json',{type:'application/json'})
 const trash=async(x,on=true)=>put({...get(x.id),trash:on?Date.now():undefined})

 const note=fresh('note','','Audit note')
 const folder=fresh('folder','','Audit folder')
 const asset='audit-good-attachment'
 await test('Single-flight init, V1 negative slot normalized, original legacy intact',async()=>{
  legacy.items[0].slot=-1
  const old=JSON.stringify(legacy);localStorage.setItem('study.desktop.1',old)
  await Promise.all([store.init(),store.init(),store.lockWorkspace()])
  assert.equal(await db.entries.count(),8)
  assert.equal(localStorage.getItem('study.desktop.1'),old)
  assert.equal(get('legacy-sub').slot,undefined)
  await put(note,folder)
 })
 await test('Queued stale full-record write cannot overwrite committed newer field patch; retry works',async()=>{
  const stale={...get(note.id),star:true}
  const [p,q]=await Promise.allSettled([store.patch(note.id,{html:'<p>புதிய தமிழ்</p>'}),put(stale)])
  assert.equal(p.status,'fulfilled');assert.equal(q.status,'rejected')
  assert.match(q.reason.message,/changed while saving/)
  assert.equal(get(note.id).html,'<p>புதிய தமிழ்</p>')
  assert.equal(get(note.id).star,undefined)
  await put({...get(note.id),star:true})
  assert.equal((await db.entries.get(note.id)).html,'<p>புதிய தமிழ்</p>')
  assert.equal((await db.entries.get(note.id)).star,true)
  await store.flushWrites()
 })
 await test('Two concurrent creations with duplicate ID reject second write without overwriting first',async()=>{
  const first=fresh('note','','Duplicate check')
  const second={...first,name:'unexpected overwrite'}
  const [p,q]=await Promise.allSettled([put(first),put(second)])
  assert.equal(p.status,'fulfilled');assert.equal(q.status,'rejected')
  assert.equal((await db.entries.get(first.id)).name,'Duplicate check')
  await store.flushWrites()
 })
 await test('Failed full-record quota write survives later successful patch, including backup and structural guard',async()=>{
  const old=db.entries.bulkPut
  db.entries.bulkPut=()=>{throw new DOMException('Synthetic quota failure','QuotaExceededError')}
  try{await reject(()=>put({...get(note.id),name:'Recovered whole note'}))}
  finally{db.entries.bulkPut=old}
  assert.notEqual(get(note.id).name,'Recovered whole note')
  await reject(()=>store.flushWrites())
  assert.equal((await makeBackup()).entries.find(e=>e.id===note.id).name,'Recovered whole note')
  await reject(()=>transfer([note.id],folder.id))
  await store.patch(note.id,{star:false})
  await store.flushWrites()
  assert.equal((await db.entries.get(note.id)).name,'Recovered whole note')
  assert.equal(get(note.id).star,false)
  assert.equal(get(note.id).parentId,'')
 })
 await test('Failed field quota write survives subsequent full-record update; no stranded recovery flag',async()=>{
  const old=db.entries.put
  db.entries.put=()=>{throw new DOMException('Synthetic quota failure','QuotaExceededError')}
  try{await reject(()=>store.patch(note.id,{html:'<p>draft survives</p>'}))}
  finally{db.entries.put=old}
  await reject(()=>store.flushWrites())
  await put({...get(note.id),star:true})
  await store.flushWrites()
  assert.equal((await db.entries.get(note.id)).html,'<p>draft survives</p>')
  assert.equal(get(note.id).star,true)
 })
 await test('Live writes reject dangling attachment references transactionally and keep valid backup',async()=>{
  const invalid={...fresh('note','','Invalid attachment'),html:'<figure data-asset="missing-file"></figure>'}
  const original=get(note.id).html
  await reject(()=>put(invalid))
  assert.equal(await db.entries.get(invalid.id),undefined)
  await reject(()=>store.patch(note.id,{html:'<figure data-asset="missing-file"></figure>'}))
  assert.equal(get(note.id).html,original)
  await store.flushWrites()
  await store.saveAsset({id:asset,name:'Synthetic binary',blob:new Blob([new Uint8Array([7,8,9])])})
  await reject(()=>store.saveAsset({id:asset,name:'Overwrite',blob:new Blob(['not original'])}))
  await reject(()=>store.saveAsset({id:'bad id',name:'Bad',blob:new Blob(['invalid'])}))
  await store.patch(note.id,{html:'<p>Has media</p><figure data-asset="'+asset+'"></figure>'})
  const data=await makeBackup()
  assert.equal(data.assets.find(x=>x.id===asset).data,'BwgJ')
  assert.equal((await readBackup(toFile(data))).count,data.entries.length)
 })
 await test('Permanent purge cannot reclaim a shared attachment while a delayed editor draft references it',async()=>{
  const source=fresh('note','','Source attachment'),target=fresh('note',folder.id,'Draft destination'),shared='audit-draft-shared'
  await store.saveAsset({id:shared,name:'Synthetic shared bytes',blob:new Blob(['shared'])})
  await put({...source,html:'<figure data-asset="'+shared+'"></figure>'},target)
  store.schedule(target.id,{html:'<figure data-asset="'+shared+'"></figure>'})
  await reject(()=>store.patch(target.id,{trash:Date.now()}))
  await reject(()=>store.patch(folder.id,{trash:Date.now()}))
  await store.patch(source.id,{trash:Date.now()})
  await reject(()=>purge(source.id))
  assert.ok(await db.assets.get(shared))
  await store.flushAll()
  await purge(source.id)
  assert.equal(await db.entries.get(source.id),undefined)
  assert.equal((await db.entries.get(target.id)).html,'<figure data-asset="'+shared+'"></figure>')
  assert.ok(await db.assets.get(shared))
 })
 await test('Malformed live entry shapes, invalid position and cycles do not create unrestorable backup',async()=>{
  await reject(()=>put({...fresh('note','','Bad parent'),parentId:undefined}))
  await reject(()=>store.patch(note.id,{slot:-1}))
  await reject(()=>store.patch(note.id,{star:'bad'}))
  await reject(()=>store.patch(note.id,{html:12}))
  assert.throws(()=>store.pos({id:'desktop',x:0,y:0,w:-1,h:10,max:false}))
  const sub=fresh('folder',folder.id,'Nested')
  await put(sub)
  await reject(()=>transfer([folder.id],sub.id))
  await reject(()=>put({...get(folder.id),parentId:sub.id}))
  const data=await makeBackup()
  assert.equal((await readBackup(toFile(data))).count,data.entries.length)
 })
 await test('Failed preferences or window position remain recovery blockers; restore refusal preserves entries',async()=>{
  const prior=get(note.id).name
  const data=await makeBackup(),candidate=await readBackup(toFile(data))
  const setPosition={id:'desktop',x:0,y:0,w:800,h:600,max:false},oldPos=db.positions.put
  db.positions.put=()=>{throw new DOMException('Synthetic quota failure','QuotaExceededError')}
  try{store.pos(setPosition);await reject(()=>store.flushWrites());await reject(()=>candidate.restore())}
  finally{db.positions.put=oldPos}
  assert.equal((await db.entries.get(note.id)).name,prior)
  store.pos(setPosition);await store.flushWrites()
  assert.equal((await db.positions.get('desktop')).w,800)
  const oldPrefs=db.preferences.put
  db.preferences.put=()=>{throw new DOMException('Synthetic quota failure','QuotaExceededError')}
  try{store.prefs.size=85;await reject(()=>store.setPrefs());await reject(()=>store.flushWrites());await reject(()=>candidate.restore())}
  finally{db.preferences.put=oldPrefs}
  assert.equal((await db.entries.get(note.id)).name,prior)
  await store.setPrefs();await store.flushWrites()
  assert.equal((await db.preferences.get('prefs')).size,85)
 })
 await test('Failed entry save blocks direct restore; transaction failure rolls back every original table',async()=>{
  const before=await makeBackup(),candidate=await readBackup(toFile(before))
  const original=db.entries.put
  db.entries.put=()=>{throw new DOMException('Synthetic quota failure','QuotaExceededError')}
  try{await reject(()=>store.patch(note.id,{name:'Pending replacement test'}));await reject(()=>candidate.restore())}
  finally{db.entries.put=original}
  assert.equal((await makeBackup()).entries.find(e=>e.id===note.id).name,'Pending replacement test')
  await store.patch(note.id,{star:false});await store.flushWrites()
  const stable=await makeBackup()
  const stableJson=JSON.stringify(stable),bulk=db.entries.bulkAdd
  db.entries.bulkAdd=()=>{throw new DOMException('Synthetic restore quota failure','QuotaExceededError')}
  try{await reject(()=>candidate.restore())}
  finally{db.entries.bulkAdd=bulk}
  assert.equal(JSON.stringify(await makeBackup()),stableJson)
  assert.equal((await db.entries.get(note.id)).name,'Pending replacement test')
  assert.deepEqual([...new Uint8Array(await (await db.assets.get(asset)).blob.arrayBuffer())],[7,8,9])
  // Failed restore unblocks the writer; a subsequent valid restore still works.
  await store.patch(note.id,{name:'Post-failure edit'})
  await candidate.restore()
  assert.equal((await db.entries.get(note.id)).name,before.entries.find(e=>e.id===note.id).name)
  assert.deepEqual([...new Uint8Array(await (await db.assets.get(asset)).blob.arrayBuffer())],[7,8,9])
 })
}finally{
 console.log(JSON.stringify({environment:'Node + jsdom + fake-indexeddb; synthetic origin, no real browser',results,passed:results.length-failures,failed:failures},null,2))
 store?.db.close();dom.window.close()
 await rm(bundleDir,{recursive:true,force:true})
 // Web Locks modeled as unresolved Promise; no live browser tab or real lock.
 if(failures)process.exitCode=1
}

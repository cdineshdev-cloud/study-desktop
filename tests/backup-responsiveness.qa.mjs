/** Wave 5 backup responsiveness & memory regression test.
 * Verifies bounded sub-batching in IdbSdeskStage.addRecords (<=256 rows per
 * strict write/readback transaction), exact corruption rejection in later
 * sub-batches, mid-record abort cleanup, and portableHtmlRefs fast-path parity. */
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {Zstd} from '@hpcc-js/wasm-zstd'

const qaDeps=process.argv[2]??resolve(dirname(fileURLToPath(import.meta.url)),'../qa/node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const fake=req('fake-indexeddb'),{JSDOM}=req('jsdom')
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://example.test/study-desktop/'})
for(const k of ['window','document','Node','Element','HTMLElement','DOMParser','NodeFilter'])Object.defineProperty(globalThis,k,{value:dom.window[k],configurable:true})
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])Object.defineProperty(globalThis,k,{value:fake[k],configurable:true})
Object.defineProperty(globalThis,'navigator',{value:{},configurable:true})
Object.defineProperty(globalThis,'localStorage',{value:dom.window.localStorage,configurable:true})

const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const temp=await mkdtemp(join(tmpdir(),'study-wave5-resp-'))
const bundle=join(temp,'bundle.mjs')
await build({
 stdin:{
  contents:"export * from './src/backup/sdesk';export * from './src/backup/idb-stage';export {portableHtmlRefs} from './src/backup/portable-backup';",
  resolveDir:checkout,
  loader:'ts',
  sourcefile:'wave5-resp-entry.ts',
 },
 platform:'browser',
 format:'esm',
 bundle:true,
 outfile:bundle,
 logLevel:'error',
})
const m=await import(pathToFileURL(bundle).href)
const zstd=await Zstd.load()

const prefs={id:'prefs',theme:'System',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:false,view:'grid',sort:'Manual',migrated:true}
function makeRows(count){
 const rows=[{id:'deck-0000',parentId:'',type:'deck',name:'Deck',updated:1,order:1}]
 for(let i=0;i<count;i++){
  rows.push({
   id:'card-'+String(i).padStart(5,'0'),
   parentId:'deck-0000',
   type:'card',
   name:'Term '+i+' தமிழ்',
   answer:'Meaning '+i,
   trick:'Trick '+i,
   html:'<p>Clean rich body '+i+'</p>',
   updated:10+i,
   order:i,
  })
 }
 rows.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
 return rows
}

test('addRecords splits large record chunks into <=256-row strict write/readback sub-batches with exact roundtrip',async()=>{
 const entries=makeRows(1024) // 1025 total entries => 5 sub-batches (256*4 + 1)
 const source={
  manifest:{schema:'study-desktop-v2',counts:{entries:entries.length,progress:0,history:0,positions:0,preferences:1,assets:0},mediaBytes:0},
  records(table){return table==='entries'?entries:table==='preferences'?[prefs]:[]},
  assets(){return []},
 }
 const chunks=[]
 const exported=await m.exportSdesk(source,{write(c){chunks.push(new Uint8Array(c))}},{codec:zstd})
 const archive=new Blob(chunks)

 const origAdd=fake.IDBObjectStore.prototype.add
 const txCounts=new Map()
 const s=new m.IdbSdeskStage({htmlRefs:m.portableHtmlRefs,enforceQuota:false})
 fake.IDBObjectStore.prototype.add=function(value,...args){
  if(this.transaction.db.name===s.name&&this.name==='entries')txCounts.set(this.transaction,(txCounts.get(this.transaction)||0)+1)
  return origAdd.call(this,value,...args)
 }
 try{
  const report=await m.importSdesk(archive,s,{codec:zstd})
  assert.equal(report.verified,true)
  assert.equal(report.transcript,exported.transcript)
  assert.equal(s.sealed,true)
  const batchSizes=[...txCounts.values()]
  assert.equal(batchSizes.reduce((a,b)=>a+b,0),entries.length)
  assert.ok(batchSizes.length>=5,`Expected >=5 sub-batches for 1025 rows, got ${batchSizes.length}`)
  assert.ok(batchSizes.every(n=>n<=256),`Sub-batch exceeded 256 rows: ${JSON.stringify(batchSizes)}`)
  const restored=[]
  for await(const r of s.rows('entries'))restored.push(r)
  assert.deepEqual(restored,entries)
  console.log(JSON.stringify({rows:entries.length,subBatches:batchSizes.length,maxRowsPerBatch:Math.max(...batchSizes)}))
 }finally{
  fake.IDBObjectStore.prototype.add=origAdd
  await s.dispose()
 }
})

test('strict readback rejects corruption in a later sub-batch and cleans staging DB on abort',async()=>{
 const entries=makeRows(600)
 const s=new m.IdbSdeskStage({htmlRefs:m.portableHtmlRefs,enforceQuota:false})
 await s.begin({schema:'study-desktop-v2',counts:{entries:entries.length,progress:0,history:0,positions:0,preferences:1,assets:0},mediaBytes:0})
 const origGetAll=fake.IDBObjectStore.prototype.getAll
 let calls=0
 fake.IDBObjectStore.prototype.getAll=function(...args){
  const req=origGetAll.apply(this,args)
  if(this.transaction.db.name===s.name&&this.name==='entries'){
   calls++
   if(calls===2){
    let storedResult
    Object.defineProperty(req,'result',{
     get(){return Array.isArray(storedResult)?storedResult.map((r,i)=>i===0?{...r,name:'TAMPERED'}:r):storedResult},
     set(v){storedResult=v},
     configurable:true,
    })
   }
  }
  return req
 }
 try{
  await assert.rejects(()=>s.addRecords('entries',entries),/Stored record readback differs/)
 }finally{
  fake.IDBObjectStore.prototype.getAll=origGetAll
  await s.dispose()
 }
 assert.equal(s.sealed,false)
 const dbs=(await indexedDB.databases()).map(d=>d.name)
 assert.ok(!dbs.includes(s.name),'Aborted staging DB was not cleaned')
})

test('strict record readback accepts property reordering but preserves historical values',async()=>{
 const entries=makeRows(5)
 const s=new m.IdbSdeskStage({htmlRefs:m.portableHtmlRefs,enforceQuota:false})
 await s.begin({schema:'study-desktop-v2',counts:{entries:entries.length,progress:0,history:0,positions:0,preferences:1,assets:0},mediaBytes:0})
 const origGetAll=fake.IDBObjectStore.prototype.getAll
 fake.IDBObjectStore.prototype.getAll=function(...args){
  const req=origGetAll.apply(this,args)
  if(this.transaction.db.name===s.name&&this.name==='entries'){
   let storedResult
   Object.defineProperty(req,'result',{
    get(){return Array.isArray(storedResult)?storedResult.map(r=>Object.fromEntries(Object.entries(r).reverse())):storedResult},
    set(v){storedResult=v},configurable:true,
   })
  }
  return req
 }
 try{await s.addRecords('entries',entries)}finally{fake.IDBObjectStore.prototype.getAll=origGetAll}
 try{
  const restored=[];for await(const row of s.rows('entries'))restored.push(row)
  assert.deepEqual(restored,entries)
 }finally{await s.dispose()}
})

test('portableHtmlRefs fast path preserves exact figure extraction and rejects unsafe markup',()=>{
 assert.deepEqual(m.portableHtmlRefs('<p>Plain <strong>Tamil</strong> தமிழ் text</p>'),[])
 assert.deepEqual(m.portableHtmlRefs('<p>Note</p><figure data-asset="ast_1" data-media="image"></figure>'),['ast_1'])
 assert.deepEqual(m.portableHtmlRefs('<FIGURE data-asset="ast_2"></FIGURE>'),['ast_2'])
 assert.throws(()=>m.portableHtmlRefs('<p onclick="alert(1)">bad</p>'),/unsafe or unsupported rich text/)
 assert.throws(()=>m.portableHtmlRefs('<script>alert(1)</script>'),/unsafe or unsupported rich text/)
 assert.throws(()=>m.portableHtmlRefs('<figure data-src="javascript:alert(1)"></figure>'),/unsafe attachment URL|unsafe or unsupported rich text/)
})

test.after(async()=>{dom.window.close();await rm(temp,{recursive:true,force:true})})

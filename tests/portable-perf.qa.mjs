/** Performance-mechanism regression, not a real-device timing benchmark.
 * Synthetic data only. Checks wire bytes, bounded transaction/write/read paths,
 * strict staged readback and cancellation/error safety.
 */
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {Zstd} from '@hpcc-js/wasm-zstd'
import {fixture} from './portable-perf-fixture.mjs'
const qaDeps=process.argv[2]??resolve(dirname(fileURLToPath(import.meta.url)),'../qa/node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json')),fake=req('fake-indexeddb')
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])Object.defineProperty(globalThis,k,{value:fake[k],configurable:true})
Object.defineProperty(globalThis,'navigator',{value:{},configurable:true})
Object.defineProperty(globalThis,'localStorage',{value:{getItem(){return null}},configurable:true})
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=await mkdtemp(join(tmpdir(),'study-portable-perf-')),bundle=join(temp,'bundle.mjs')
await build({stdin:{contents:"export * from './src/backup/sdesk';export * from './src/backup/idb-stage';export * from './src/backup/idb-source';",resolveDir:checkout,loader:'ts',sourcefile:'qa-perf-entry.ts'},platform:'node',format:'esm',bundle:true,outfile:bundle,logLevel:'error'})
const m=await import(pathToFileURL(bundle).href),zstd=await Zstd.load(),original=fixture()
const baseline={archiveHash:'173fd7e77c206b5add2a5b054c8949c3f0a911baa8ebf460a936e88c8d3f43dc',bytes:4234994,transcript:'213bc6b6ab623e147755cdbedf0eab5751a7d5005c47783571f39aca936f5976',writes:155,zstd:'1.5.7'}
const writer=()=>({chunks:[],closed:false,aborted:false,write(c){this.chunks.push(new Uint8Array(c))},close(){this.closed=true},abort(){this.aborted=true;this.chunks=[]},blob(){return new Blob(this.chunks)}})
const w=writer(),exported=await m.exportSdesk(original.source,w,{codec:zstd}),archive=w.blob()
const hash=async blob=>createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex')
const htmlRefs=html=>[...html.matchAll(/<figure data-asset="([\w-]+)"/g)].map(m=>m[1]) // controlled fixture only
const stage=()=>new m.IdbSdeskStage({htmlRefs,enforceQuota:false})
const names=async()=>(await indexedDB.databases()).map(d=>d.name)
test('coalesced export is byte-identical to original Stage3 v1 archive, same transcript/length, fewer bounded writes',async()=>{
 assert.equal(zstd.version(),baseline.zstd)
 assert.equal(await hash(archive),baseline.archiveHash)
 assert.equal(exported.transcript,baseline.transcript)
 assert.equal(archive.size,baseline.bytes)
 assert.ok(w.closed);assert.equal(w.aborted,false)
 assert.ok(w.chunks.length<baseline.writes/4,{before:baseline.writes,after:w.chunks.length})
 assert.ok(Math.max(...w.chunks.map(c=>c.length))<=m.CHUNK+48)
 console.log(JSON.stringify({wireHash:await hash(archive),archiveBytes:archive.size,writerCallsBefore:baseline.writes,writerCallsAfter:w.chunks.length}))
})
test('buffered reader crosses chunk boundaries, retains strict hash and limits, fewer file slices',async()=>{
 let slices=0
 class CountedBlob extends Blob {slice(...args){slices++;return super.slice(...args)}}
 const file=new CountedBlob([archive]),s=stage()
 try{
  const report=await m.importSdesk(file,s,{codec:zstd})
  assert.equal(report.transcript,exported.transcript);assert.equal(report.verified,true);assert.ok(s.sealed);assert.ok(slices<=8,{slices})
  for(const t of m.TABLES){const got=[];for await(const row of s.rows(t))got.push(row);assert.deepEqual(got,original.rows[t])}
  for(const a of original.assets){const b=await s.getAsset(a.id);assert.equal(b.name,a.name);assert.equal(b.blob.type,a.blob.type);assert.equal(await hash(b.blob),await hash(a.blob))}
  console.log(JSON.stringify({bufferedFileSlices:slices,mediaBytes:report.mediaBytes}))
 }finally{await s.dispose()}
 const pos=Math.min(archive.size-2,m.CHUNK),byte=new Uint8Array(await archive.slice(pos,pos+1).arrayBuffer());byte[0]^=255
 const damaged=new Blob([archive.slice(0,pos),byte,archive.slice(pos+1)])
 const bad=stage();await assert.rejects(()=>m.importSdesk(damaged,bad,{codec:zstd}));assert.ok(!bad.sealed);assert.ok(!(await names()).includes(bad.name))
})
test('strict staging uses at most four BLOBs and one active readback, every byte and MIME preserved',async()=>{
 const orig=fake.IDBDatabase.prototype.transaction
 let commits=0,readbacks=0,activeReads=0,peakReads=0
 const counts=new Map(),origAdd=fake.IDBObjectStore.prototype.add,origArrayBuffer=Blob.prototype.arrayBuffer
 const s=stage()
 fake.IDBObjectStore.prototype.add=function(value,...args){
  if(this.transaction.db.name===s.name&&this.name==='assets')counts.set(this.transaction,(counts.get(this.transaction)||0)+1)
  return origAdd.call(this,value,...args)
 }
 Blob.prototype.arrayBuffer=async function(...args){
  activeReads++;peakReads=Math.max(peakReads,activeReads)
  try{await new Promise(r=>setTimeout(r,0));return await origArrayBuffer.apply(this,args)}finally{activeReads--}
 }
 fake.IDBDatabase.prototype.transaction=function(tables,mode,...args){
  const list=typeof tables==='string'?[tables]:tables
  if(this.name===s.name&&list.includes('assets')){if(mode==='readwrite')commits++;else if(list.includes('assetMeta'))readbacks++}
  return orig.call(this,tables,mode,...args)
 }
 try{
  const r=await m.importSdesk(archive,s,{codec:zstd});assert.ok(r.verified)
  assert.equal(commits,9);assert.equal(readbacks,commits)
  assert.equal(counts.size,commits);assert.ok([...counts.values()].every(n=>n<=4));assert.equal([...counts.values()].reduce((a,b)=>a+b,0),original.assets.length)
  assert.equal(peakReads,1,'Serial staged readback; never launch simultaneous native Blob reads')
  for(const a of original.assets){const b=await s.getAsset(a.id);assert.equal(b.blob.type,a.blob.type);assert.equal(b.name,a.name);assert.equal(b.blob.size,a.blob.size);assert.equal(await hash(b.blob),await hash(a.blob))}
  console.log(JSON.stringify({assets:original.assets.length,strictAssetCommits:commits,readbackTransactions:readbacks,maxAssetsPerBatch:Math.max(...counts.values()),peakActiveBlobReads:peakReads}))
 }finally{Blob.prototype.arrayBuffer=origArrayBuffer;fake.IDBObjectStore.prototype.add=origAdd;fake.IDBDatabase.prototype.transaction=orig;await s.dispose()}
})
test('wrong stored readback digest fails before seal; batch insertion error and cancellation clean only isolated stage',async()=>{
 const s=stage(),manifest={schema:'study-desktop-v2',counts:{entries:0,progress:0,history:0,positions:0,preferences:1,assets:1},mediaBytes:3}
 await s.begin(manifest);await s.beginAsset({id:'bad',name:'Bad',mime:'application/octet-stream',size:3})
 await s.writeAsset(Uint8Array.of(1,2,3),new Uint8Array(32));await s.endAsset()
 await assert.rejects(()=>s.validate(manifest),/Stored asset readback hash differs/);assert.equal(s.sealed,false);await s.dispose()
 assert.ok(!(await names()).includes(s.name))
 const add=fake.IDBObjectStore.prototype.add,bad=stage()
 fake.IDBObjectStore.prototype.add=function(value,...args){if(this.name==='assets'&&value.id==='asset-005')throw Error('Injected batch write failure');return add.call(this,value,...args)}
 try{await assert.rejects(()=>m.importSdesk(archive,bad,{codec:zstd}),/Injected batch write failure/);assert.equal(bad.sealed,false);assert.ok(!(await names()).includes(bad.name))}finally{fake.IDBObjectStore.prototype.add=add}
 const ctrl=new AbortController(),cancelled=stage()
 await assert.rejects(()=>m.importSdesk(archive,cancelled,{codec:zstd,signal:ctrl.signal,onProgress:p=>{if(p.counts.assets===4)ctrl.abort()}}))
 assert.ok(!(await names()).includes(cancelled.name));assert.equal(cancelled.sealed,false)
})
test('source scans Blob handles in bounded keyset pages, exact source counts/bytes and no write mutation',async()=>{
 const dbName='synthetic-perf-source-'+crypto.randomUUID(),open=indexedDB.open(dbName,1)
 open.onupgradeneeded=()=>{for(const t of [...m.TABLES,'assets'])open.result.createObjectStore(t,{keyPath:'id'})}
 const db=await new Promise((res,rej)=>{open.onsuccess=()=>res(open.result);open.onerror=()=>rej(open.error)})
 const tx=db.transaction([...m.TABLES,'assets'],'readwrite')
 const done=new Promise((res,rej)=>{tx.oncomplete=res;tx.onabort=()=>rej(tx.error)})
 tx.objectStore('preferences').add(original.rows.preferences[0])
 for(let i=0;i<65;i++)tx.objectStore('assets').add({id:'asset-'+String(i).padStart(3,'0'),name:'Asset '+i,blob:new Blob([new Uint8Array(1024).fill(i)])})
 await done
 const old=fake.IDBDatabase.prototype.transaction;let reads=0
 fake.IDBDatabase.prototype.transaction=function(tables,mode,...args){if(this.name===dbName&&(typeof tables==='string'?tables==='assets':tables.includes('assets'))&&mode==='readonly')reads++;return old.call(this,tables,mode,...args)}
 try{
  const source=await m.sourceFromFrozenIdb(db,()=>{})
  assert.equal(source.manifest.counts.assets,65);assert.equal(source.manifest.mediaBytes,65*1024)
  let count=0;for await(const a of source.assets()){assert.equal(a.blob.size,1024);count++}assert.equal(count,65)
  // one count + 3 nonempty + one empty page per scan
  assert.equal(reads,9)
  console.log(JSON.stringify({assetCount:65,assetReadTransactions:reads,oldPerAssetScanMinimum:131}))
 }finally{fake.IDBDatabase.prototype.transaction=old;db.close();await new Promise((res,rej)=>{const r=indexedDB.deleteDatabase(dbName);r.onsuccess=res;r.onerror=()=>rej(r.error)})}
})
const prefs=original.rows.preferences[0]
function stagedLookup(rows,assetIDs=[]){
 const map=new Map(rows.map(r=>[r.id,r])),known=new Set(assetIDs),marks=new Set()
 const stats={markWrites:0,maxMark:0,markReads:0,assetReads:0,gets:0}
 return {stats,marks,rows(t){return t==='entries'?rows:t==='preferences'?[prefs]:[]},
  async get(t,id){stats.gets++;return t==='entries'?map.get(id):undefined},
  async hasAsset(id){stats.assetReads++;return known.has(id)},
  async hasAssets(ids){stats.assetReads++;return new Set(ids.filter(id=>known.has(id)))},
  async assetSummary(){return {count:known.size,bytes:known.size}},
  async clearMarks(){marks.clear()},
  async isMarked(id){stats.markReads++;return marks.has(id)},
  async markedMany(ids){stats.markReads++;return new Set(ids.filter(id=>marks.has(id)))},
  async markMany(ids){stats.markWrites++;stats.maxMark=Math.max(stats.maxMark,ids.length);for(const id of ids){assert.ok(!marks.has(id),'duplicate strict validation mark');marks.add(id)}},
  htmlRefs
 }
}
const validationManifest=(entries,assets=0)=>({schema:'study-desktop-v2',counts:{entries,progress:0,history:0,positions:0,preferences:1,assets},mediaBytes:assets})
const row=(id,parentId,type,html)=>({id,parentId,type,name:id,order:1,updated:1,...(html?{html}:{})})
test('large relationship validation uses bounded mark batches/asset-key batches and caches, no skipped strict checks',async()=>{
 const rows=[row('root','','folder')],assetIDs=[]
 for(let group=0;group<20;group++){
  const folder='folder-'+String(group).padStart(3,'0'),deck='deck-'+String(group).padStart(3,'0')
  rows.push(row(folder,'root','folder'),row(deck,folder,'deck'))
  for(let i=0;i<250;i++)rows.push(row('card-'+group+'-'+i,deck,'card'))
  for(let i=0;i<50;i++){const id='img-'+group+'-'+i;assetIDs.push(id);rows.push(row('note-'+group+'-'+i,folder,'note','<figure data-asset="'+id+'"></figure>'))}
 }
 rows.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
 const store=stagedLookup(rows,assetIDs);await m.validateStagedWorkspace(validationManifest(rows.length,assetIDs.length),store)
 assert.ok(store.stats.markWrites<=7,store.stats);assert.ok(store.stats.maxMark<=1024);assert.ok(store.stats.assetReads<=4,store.stats);assert.ok(store.stats.markReads<100,store.stats);assert.ok(store.stats.gets<100,store.stats);assert.equal(store.marks.size,0)
 console.log(JSON.stringify({rows:rows.length,assets:assetIDs.length,...store.stats}))
 const missing=stagedLookup(rows,assetIDs.filter(x=>x!=='img-1-1'));await assert.rejects(()=>m.validateStagedWorkspace(validationManifest(rows.length,assetIDs.length-1),missing),/Broken attachment relationship/)
})
test('deep chains exceed bounded cache without duplicate strict marks; deep cycle still rejected',async()=>{
 const size=8500,ids=Array.from({length:size},(_,i)=>'folder-'+String(i).padStart(5,'0'))
 const rows=ids.map((id,i)=>row(id,i+1<size?ids[i+1]:'','folder'))
 const store=stagedLookup(rows);await m.validateStagedWorkspace(validationManifest(rows.length),store)
 assert.ok(store.stats.maxMark<=1024);assert.ok(store.stats.markWrites<=9);assert.equal(store.marks.size,0)
 const cycle=rows.map(r=>({...r}));cycle[cycle.length-1].parentId=ids[0]
 await assert.rejects(()=>m.validateStagedWorkspace(validationManifest(cycle.length),stagedLookup(cycle)),/Circular folder relationship/)
})
test.after(async()=>{await rm(temp,{recursive:true,force:true})})

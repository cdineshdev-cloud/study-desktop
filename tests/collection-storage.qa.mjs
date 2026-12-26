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
import {Zstd} from '@hpcc-js/wasm-zstd'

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
const d=await mkdtemp(join(tmpdir(),'study-collection-storage-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),bundle=join(d,'store.mjs')
try{
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/backup/sdesk';export {IdbSdeskStage} from './src/backup/idb-stage';export {sourceFromFrozenIdb} from './src/backup/idb-source';export {encodeParquet,decodeParquet} from './src/backup/parquet'",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'error'})
 const s=await import(pathToFileURL(bundle).href)

 const {db,get,kids,fresh,put,patch,saveCollectionItemManual:save,markDraftPending,markDraftSaved,makeBackup,readBackup,restoreTrash,transfer,STICKY_LABEL}=s
 await s.init()
 const folder=fresh('folder','','தமிழ்'),legacy=fresh('concept',folder.id,'Legacy concept')
 legacy.html='<p>பழையது</p>'
 const collections=['deck','notes','concepts','flowcharts','stickies'].map(k=>fresh(k,folder.id,k))
 await put(folder,legacy,...collections)
 const [terms,notes,concepts,flows,stickies]=collections
 const drafts=collections.map((c,i)=>({...fresh(s.collectionItemKind(c.type),c.id,'தமிழ் '+i),html:'<p>new '+i+'</p>',...(c===stickies?{label:STICKY_LABEL}:{})}))
 const asset={id:'staged-original',name:'sample.png',blob:new Blob([Uint8Array.of(1,3,5,7)],{type:'image/png'})}
 const unused={id:'unused-staged',name:'unused.png',blob:new Blob(['unused'])}
 drafts[1].html+='<figure data-asset="staged-original"></figure>'
 markDraftPending(notes.id)
 assert.equal(await db.entries.count(),7)
 assert.equal(await db.assets.count(),0)
 await assert.rejects(makeBackup(),/Save or cancel/)
 await assert.rejects(s.freezePortableSnapshot(),/unsaved/)
 const saved=await save(drafts[1],[asset,unused]);assert.equal(get(saved.id),saved)
 assert.equal(await db.assets.count(),1);assert.equal(await db.assets.get(unused.id),undefined)
 assert.deepEqual(new Uint8Array(await (await db.assets.get(asset.id)).blob.arrayBuffer()),Uint8Array.of(1,3,5,7))
 markDraftSaved(notes.id)
 for(const x of drafts.filter((_,i)=>i!==1))await save(x)
 assert.equal(await db.entries.count(),12)
 for(let i=0;i<5;i++)assert.deepEqual(kids(collections[i].id).map(x=>x.id),[drafts[i].id])
 console.log('PASS five collection types, explicit new Save, memory-only staged assets, pending backup refusal and exact committed BLOB')
 const invalid=fresh('concept',notes.id,'wrong')
 await assert.rejects(save(invalid),/incompatible/)
 await assert.rejects(put(invalid),/Invalid destination/)
 await assert.rejects(put(fresh('folder',concepts.id,'nested')),/Invalid destination/)
 await assert.rejects(save({...fresh('note',notes.id,'sticky'),label:STICKY_LABEL}),/incompatible/)
 await assert.rejects(save(fresh('note',stickies.id,'not sticky')),/incompatible/)
 await assert.rejects(put({...fresh('card','','orphan')}),/Invalid destination/)
 await assert.rejects(put({...folder,parentId:notes.id}),/Invalid destination/)
 await assert.rejects(save({...saved,html:'<p>stale</p>'},[],{...saved}),/changed/)
 await assert.rejects(save({...saved,html:'<figure data-asset="missing"></figure>'},[],saved),/Attachment unavailable/)
 await assert.rejects(save({...saved,html:'<figure data-asset="staged-original"></figure>'},[asset],saved),/already exists/)
 assert.deepEqual(await db.entries.get(saved.id),saved)
 const injected={id:'rollback-asset',name:'rollback.png',blob:new Blob(['rollback'])}
 const add=fake.IDBObjectStore.prototype.put
 fake.IDBObjectStore.prototype.put=function(value,...args){if(this.name==='entries'&&value.id===saved.id)throw Error('Injected entry failure');return add.call(this,value,...args)}
 try{await assert.rejects(save({...saved,html:'<figure data-asset="rollback-asset"></figure>'},[injected],saved))}finally{fake.IDBObjectStore.prototype.put=add}
 assert.equal(await db.assets.get(injected.id),undefined);assert.deepEqual(await db.entries.get(saved.id),saved)
 // A second writer can change only the path while leaving the opened row
 // byte-for-byte intact. An explicit Save must not commit into that path.
 const stagedEdit={...saved,html:'<p>தமிழ்</p><figure data-asset="rollback-asset"></figure>'}
 const newNote={...fresh('note',notes.id,'New draft'),html:stagedEdit.html}
 for(const [original,changed] of [
  [notes,{...notes,trash:42}], [notes,{...notes,parentId:''}],
  [notes,{...notes,type:'concepts'}], [folder,{...folder,trash:42}], [folder,null]
 ]){
  if(changed)await db.entries.put(changed)
  else await db.entries.delete(original.id)
  try{
   await assert.rejects(save(stagedEdit,[injected],saved),/changed while saving/)
   await assert.rejects(save(newNote,[injected]),/changed while saving/)
   if(original===folder)await assert.rejects(s.saveLegacyItemManual({...legacy,name:'edited'},[],get(legacy.id)),/changed while saving/)
   assert.equal(get(saved.id),saved)
   assert.deepEqual(await db.entries.get(saved.id),saved)
   assert.equal(await db.entries.get(newNote.id),undefined)
   assert.equal(await db.assets.get(injected.id),undefined)
   assert.deepEqual(await db.entries.get(original.id),changed??undefined)
  }finally{await db.entries.put(original)}
 }
 console.log('PASS explicit saves reject changed collection and ancestor paths without writing staged assets')
 const next=await save({...saved,name:'Updated Tamil'},[],saved);assert.equal(next.name,'Updated Tamil')
 await assert.rejects(save({...saved,name:'old edit'},[],saved),/changed/)
 console.log('PASS invalid kind/relationship, stale edit, missing/staged collision and injected atomic rollback preserve data')
 const duplicated=await transfer([notes.id],folder.id,true)
 assert.equal(duplicated.length,2);assert.notEqual(duplicated[1].id,saved.id);assert.equal(duplicated[1].html,next.html)
 await patch(notes.id,{trash:Date.now()});assert.equal(kids(notes.id).length,0);await restoreTrash(notes.id);assert.equal(kids(notes.id).length,1)
 assert.equal(get(legacy.id).html,legacy.html)
 const backup=await makeBackup()
 assert.equal((await readBackup(new File([JSON.stringify(backup)],'legacy.json'))).count,14)
 for(const bad of [structuredClone(backup),structuredClone(backup)]){
  const x=bad.entries.find(e=>e.id===drafts[4].id);x.label='wrong'
  await assert.rejects(readBackup(new File([JSON.stringify(bad)],'bad.json')),/Invalid/)
 }
 console.log('PASS copy, trash/restore and legacy standalone JSON compatibility')
 const parquet=await s.decodeParquet(new Blob([s.encodeParquet(backup)]))
 assert.equal((await readBackup(new File([JSON.stringify(parquet)],'legacy.json'))).count,14)
 assert.deepEqual(parquet.entries,JSON.parse(JSON.stringify(backup.entries)))
 const codec=await Zstd.load(),frozen=await s.freezePortableSnapshot()
 const source=await s.sourceFromFrozenIdb(frozen.connection,frozen.check)
 const write=()=>({chunks:[],write(chunk){this.chunks.push(new Uint8Array(chunk))},close(){},abort(){this.chunks=[]}})
 const archive=write();try{await s.exportSdesk(source,archive,{codec})}finally{frozen.release()}
 const bytes=new Blob(archive.chunks)
 assert.equal(await bytes.slice(0,8).text(),'SDESK01\n')
 const stage=new s.IdbSdeskStage({htmlRefs:html=>[...html.matchAll(/<figure data-asset="([\w-]+)"/g)].map(m=>m[1]),enforceQuota:false})
 try{
  await s.importSdesk(bytes,stage,{codec})
  assert.ok(stage.sealed)
  const rows=[];for await(const row of stage.rows('entries'))rows.push(row)
  const sortById=xs=>xs.slice().sort((a,b)=>a.id.localeCompare(b.id))
  assert.deepEqual(sortById(rows),sortById(backup.entries.map(x=>JSON.parse(JSON.stringify(x)))))
  assert.deepEqual(new Uint8Array(await (await stage.getAsset(asset.id)).blob.arrayBuffer()),Uint8Array.of(1,3,5,7))
 }finally{await stage.dispose()}
 const frozen2=await s.freezePortableSnapshot()
 const source2=await s.sourceFromFrozenIdb(frozen2.connection,frozen2.check)
 const originalRows=source2.records.bind(source2)
 const invalidSource={...source2,async *records(table){for await(const row of originalRows(table)){yield table==='entries'&&row.id===drafts[4].id?{...row,label:'wrong'}:row}}}
 const invalidArchive=write()
 try{await s.exportSdesk(invalidSource,invalidArchive,{codec})}finally{frozen2.release()}
 const badStage=new s.IdbSdeskStage({htmlRefs:html=>[...html.matchAll(/<figure data-asset="([\w-]+)"/g)].map(m=>m[1]),enforceQuota:false})
 await assert.rejects(()=>s.importSdesk(new Blob(invalidArchive.chunks),badStage,{codec}),/Broken parent relationship/)
 assert.equal(badStage.sealed,false)
 assert.equal(await db.entries.count(),14)
 console.log('PASS Parquet legacy round trip; exact v1 collection archive staged restore, strict mismatched sticky refusal')
 const suffix=fresh('deck',folder.id,'English.terms'),other=fresh('notes',folder.id,'English')
 await put(suffix,other)
 assert.equal(s.collectionFilename(suffix.name,suffix.type),'English.terms')
 assert.equal(s.nameTaken('english',folder.id,'','deck'),true)
 assert.equal(s.nameTaken('English',folder.id,'','notes'),true)
 assert.equal(s.nameTaken('English',folder.id,'','concepts'),false)
 assert.equal(s.nameTaken('English.terms',folder.id,'','folder'),true)
 assert.equal(s.uniqueName('English',folder.id,'','deck'),'English 2')
 assert.ok(s.match(suffix,'.terms'))
 console.log('PASS extension-aware names, legacy suffix and search')


 console.log('PASS collection-storage')
}finally{await rm(d,{recursive:true,force:true});dom.window.close()}
process.exit(0)

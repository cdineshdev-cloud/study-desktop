import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {mockStorage} from './opfs-mock.mjs'
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=await mkdtemp(join(tmpdir(),'study-opfs-qa-')),bundle=join(temp,'opfs.mjs')
await build({stdin:{contents:"export * from './src/backup/opfs-download';export * from './src/backup/sdesk';",resolveDir:checkout,loader:'ts',sourcefile:'qa-opfs-entry.ts'},bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'error'})
const m=await import(pathToFileURL(bundle).href)
const urls=new Map(),downloads=[],revoked=[]
const create=URL.createObjectURL,revoke=URL.revokeObjectURL
URL.createObjectURL=blob=>{const id='blob:synthetic-'+crypto.randomUUID();urls.set(id,blob);return id}
URL.revokeObjectURL=url=>{revoked.push(url);urls.delete(url)}
Object.defineProperty(globalThis,'document',{configurable:true,value:{body:{append(){}},createElement(tag){assert.equal(tag,'a');return {href:'',download:'',click(){downloads.push({name:this.download,url:this.href})},remove(){}}}}})
const setStorage=mock=>Object.defineProperty(globalThis,'navigator',{configurable:true,value:{storage:mock.manager}})
const name='StudyDesktop-synthetic.dc',report=n=>({archiveBytes:n,transcript:'a'.repeat(64),verified:false})
async function output(mock,media=0,signal=new AbortController().signal){setStorage(mock);const result=await m.tryOpfsOutput(name,media,signal);assert.ok(result);return result}
async function smallReady(mock){const o=await output(mock);await o.writer.write(Uint8Array.of(1,2));await o.writer.write(Uint8Array.of(3,4,5));await o.writer.close();return o.finish(report(5))}
test('OPFS writes exact bytes, marker only after close, re-download survives module reload and explicit cleanup only',async()=>{
 const mock=mockStorage(),o=await output(mock)
 await o.writer.write(Uint8Array.of(0,127,255));assert.equal((await m.listTemporaryBackups())[0].ready,false)
 await o.writer.write(Uint8Array.of(4,5));await o.writer.close()
 assert.equal((await m.listTemporaryBackups())[0].ready,false)
 const item=await o.finish(report(5));assert.equal(item.ready,true)
 const list=await m.listTemporaryBackups();assert.deepEqual(list,[item])
 await m.offerTemporaryDownload(item.id)
 const first=downloads.at(-1);assert.equal(first.name,name);assert.deepEqual([...new Uint8Array(await urls.get(first.url).arrayBuffer())],[0,127,255,4,5])
 assert.equal(revoked.includes(first.url),false);assert.equal((await m.listTemporaryBackups()).length,1)
 const reopened=await import(pathToFileURL(bundle).href+'?reload')
 assert.deepEqual(await reopened.listTemporaryBackups(),[item])
 await reopened.offerTemporaryDownload(item.id);assert.notEqual(downloads.at(-1).url,first.url)
 assert.equal((await reopened.listTemporaryBackups()).length,1)
 await reopened.removeTemporaryBackup(item.id);assert.deepEqual(await reopened.listTemporaryBackups(),[])
 assert.ok(mock.log.removed.includes(item.id+'.sdesk'));assert.ok(mock.log.removed.includes(item.id+'.ready.json'))
})
test('old retained display .sdesk filenames remain downloadable with original bytes and internal UUID name',async()=>{
 const mock=mockStorage();setStorage(mock)
 const legacy=await m.tryOpfsOutput('StudyDesktop-previous.sdesk',3,new AbortController().signal)
 assert.ok(legacy);await legacy.writer.write(Uint8Array.of(11,22,33));await legacy.writer.close()
 const item=await legacy.finish(report(3));assert.equal(item.displayName,'StudyDesktop-previous.sdesk')
 const dir=await mock.directory();assert.ok(dir.children.has(item.id+'.sdesk'))
 assert.equal((await m.listTemporaryBackups())[0].displayName,item.displayName)
 await m.offerTemporaryDownload(item.id)
 const download=downloads.at(-1);assert.equal(download.name,item.displayName)
 assert.deepEqual([...new Uint8Array(await urls.get(download.url).arrayBuffer())],[11,22,33])
 await m.removeTemporaryBackup(item.id)
})
test('large compatibility path accepts 68 MiB in bounded writes without whole-file arrayBuffer/text or memory download',async()=>{
 const mock=mockStorage({sparse:true,quota:1024**3}),o=await output(mock,68*1024**2)
 const chunk=new Uint8Array(4*1024**2)
 for(let i=0;i<17;i++)await o.writer.write(chunk)
 await o.writer.close();const item=await o.finish(report(68*1024**2))
 assert.equal(item.bytes,68*1024**2);assert.equal(item.ready,true)
 assert.equal(mock.log.maxChunk,4*1024**2);assert.ok(mock.log.bytesWritten>=68*1024**2)
 assert.equal((await m.listTemporaryBackups())[0].bytes,68*1024**2)
 // Sparse mock never reads or allocates the archive body. This checks the
 // control flow and bounded writes, not physical OPFS/browser memory.
 await m.removeTemporaryBackup(item.id)
})
test('unsupported writer falls back explicitly and leaves no partial own file',async()=>{
 const noApi=mockStorage({noOpfs:true});setStorage(noApi);assert.equal(await m.tryOpfsOutput(name,1,new AbortController().signal),null)
 const noWriter=mockStorage({noWriter:true});setStorage(noWriter)
 assert.equal(await m.tryOpfsOutput(name,1,new AbortController().signal),null)
 assert.deepEqual(await m.listTemporaryBackups(),[])
 assert.equal((await noWriter.directory()).children.size,0)
})
test('quota preflight and partial writer failure clean only own temporary file',async()=>{
 const small=mockStorage({quota:100,baseUsage:90});setStorage(small)
 await assert.rejects(()=>m.tryOpfsOutput(name,1000,new AbortController().signal),/Not enough estimated/)
 assert.deepEqual(await m.listTemporaryBackups(),[])
 const mock=mockStorage({failWriteAt:4}),o=await output(mock)
 await o.writer.write(Uint8Array.of(1,2,3,4))
 const error=await o.writer.write(Uint8Array.of(5)).catch(e=>e);assert.equal(error.name,'QuotaExceededError')
 await o.writer.abort(error);assert.deepEqual(await m.listTemporaryBackups(),[]);assert.ok(mock.log.aborted.length)
})
test('cancel and failed ready marker never remove earlier complete copy or unrelated files',async()=>{
 const mock=mockStorage(),existing=await smallReady(mock),dir=await mock.directory(),other=await dir.getFileHandle('unrelated.txt',{create:true}),writer=await other.createWritable()
 await writer.write('keep me');await writer.close()
 const c=new AbortController(),o=await output(mock,0,c.signal)
 await o.writer.write(Uint8Array.of(9));c.abort()
 await assert.rejects(()=>o.writer.close());await o.discard(c.signal.reason)
 assert.deepEqual(await m.listTemporaryBackups(),[existing]);assert.equal(await(await dir.getFileHandle('unrelated.txt')).getFile().then(f=>f.text()),'keep me')
 mock.settings.failMarker=true
 const bad=await output(mock);await bad.writer.write(Uint8Array.of(4,5,6));await bad.writer.close()
 await assert.rejects(()=>bad.finish(report(3)),/quota/);await bad.discard()
 assert.deepEqual(await m.listTemporaryBackups(),[existing]);assert.ok(dir.children.has('unrelated.txt'))
 await assert.rejects(()=>m.removeTemporaryBackup('../unrelated'),/Unknown/)
 assert.ok(dir.children.has('unrelated.txt'))
})
test('invalid marker, missing archive and changed size are never offered as complete',async()=>{
 const mock=mockStorage(),item=await smallReady(mock),dir=await mock.directory()
 const file=await dir.getFileHandle(item.id+'.sdesk'),w=await file.createWritable();await w.write(Uint8Array.of(1));await w.close()
 assert.equal((await m.listTemporaryBackups())[0].ready,false)
 await assert.rejects(()=>m.offerTemporaryDownload(item.id),/incomplete or changed/)
 await m.removeTemporaryBackup(item.id);assert.deepEqual(await m.listTemporaryBackups(),[])
 const second=await smallReady(mock),marker=await dir.getFileHandle(second.id+'.ready.json'),mw=await marker.createWritable();await mw.write('invalid json');await mw.close()
 assert.equal((await m.listTemporaryBackups())[0].ready,false);await assert.rejects(()=>m.offerTemporaryDownload(second.id),/incomplete/)
 await m.removeTemporaryBackup(second.id)
})
test('storage estimate and persistence report actual API response; no fabricated values',async()=>{
 const mock=mockStorage({quota:10000,baseUsage:1000,persistent:false});setStorage(mock)
 const before=await m.storageOverview();assert.equal(before.quota,10000);assert.equal(before.usage,1000);assert.equal(before.persistent,false)
 assert.equal(await m.requestPersistentStorage(),true);assert.equal((await m.storageOverview()).persistent,true)
 const absent=mockStorage({noOpfs:true});delete absent.manager.estimate;delete absent.manager.persist;delete absent.manager.persisted;setStorage(absent)
 assert.deepEqual(await m.storageOverview(),{opfsAvailable:false})
})
test('portable positions.snap optional field passes exact archive roundtrip; invalid side or conflicting max rejected',async()=>{
 const positions=[{id:'desktop',x:1,y:2,w:100,h:200,max:false},{id:'note',x:3,y:4,w:300,h:400,max:false,snap:'right'}]
 const prefs={id:'prefs',theme:'System',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:false,view:'grid',sort:'Manual',migrated:true}
 const source={manifest:{schema:'study-desktop-v2',counts:{entries:1,progress:0,history:0,positions:2,preferences:1,assets:0},mediaBytes:0},records(t){return t==='entries'?[{id:'note',parentId:'',type:'note',name:'Tamil',updated:1,order:1}]:t==='positions'?positions:t==='preferences'?[prefs]:[]},assets(){return []}}
 const chunks=[];await m.exportSdesk(source,{write(c){chunks.push(c)}})
 const restored=[]
 const stage={async begin(){},async addRecords(t,rows){if(t==='positions')restored.push(...rows)},async beginAsset(){},async writeAsset(){},async endAsset(){},async validate(){},async seal(){},async abort(){}}
 const result=await m.importSdesk(new Blob(chunks),stage);assert.equal(result.verified,true);assert.deepEqual(restored,positions)
 assert.throws(()=>m.validateRow('positions',{...positions[1],snap:'top'}),/Invalid window position/)
 assert.throws(()=>m.validateRow('positions',{...positions[1],max:true}),/Invalid window position/)
})
test('dedicated OPFS sync worker handler loops short writes, flushes and closes exact file',async()=>{
 const workerBundle=join(temp,'writer-worker.mjs')
 await build({entryPoints:[join(checkout,'src/workers/opfs-writer-worker.ts')],bundle:true,platform:'node',format:'esm',outfile:workerBundle,logLevel:'error'})
 const replies=[];Object.defineProperty(globalThis,'postMessage',{configurable:true,value:r=>replies.push(r)})
 await import(pathToFileURL(workerBundle).href)
 const mock=mockStorage({noWriter:true,syncWriter:true,shortWrite:2}),dir=await mock.directory(),handle=await dir.getFileHandle('worker-test.sdesk',{create:true})
 const call=async req=>{globalThis.onmessage({data:req});for(let i=0;i<100&&!replies.some(r=>r.id===req.id);i++)await new Promise(r=>setTimeout(r,2));const result=replies.find(r=>r.id===req.id);assert.ok(result?.ok,JSON.stringify(result))}
 await call({id:1,kind:'open',file:handle});await call({id:2,kind:'write',bytes:Uint8Array.of(0,1,2,3,4)});await call({id:3,kind:'write',bytes:Uint8Array.of(5,6)});await call({id:4,kind:'close'})
 assert.deepEqual([...new Uint8Array(await(await handle.getFile()).arrayBuffer())],[0,1,2,3,4,5,6]);assert.ok(mock.log.closed.includes('flush:worker-test.sdesk'))
})
test('missing main-thread createWritable uses worker fallback for archive and completion marker',async()=>{
 const previous=globalThis.Worker
 const mock=mockStorage({noWriter:true,syncWriter:true,shortWrite:2})
 class SyntheticWorker{
  constructor(){this.handle=null;this.offset=0;this.dead=false}
  postMessage(req){void(async()=>{try{
   if(this.dead)throw Error('worker terminated')
   if(req.kind==='open'){this.handle=await req.file.createSyncAccessHandle();this.handle.truncate(0)}
   else if(req.kind==='write'){let n=0;while(n<req.bytes.length){const wrote=this.handle.write(req.bytes.subarray(n),{at:this.offset});n+=wrote;this.offset+=wrote}}
   else if(req.kind==='close'){this.handle.flush();this.handle.close();this.handle=null}
   else if(req.kind==='abort'){this.handle?.close();this.handle=null}
   this.onmessage?.({data:{id:req.id,ok:true}})
  }catch(e){this.onmessage?.({data:{id:req.id,ok:false,error:e.message,code:e.name}})}})()}
  terminate(){this.dead=true}
 }
 Object.defineProperty(globalThis,'Worker',{configurable:true,value:SyntheticWorker})
 try{
  const item=await smallReady(mock)
  assert.equal(item.ready,true);assert.equal((await m.listTemporaryBackups())[0].ready,true)
  await m.offerTemporaryDownload(item.id);assert.deepEqual([...new Uint8Array(await urls.get(downloads.at(-1).url).arrayBuffer())],[1,2,3,4,5])
  assert.ok(mock.log.closed.some(s=>s==='flush:'+item.id+'.sdesk'));assert.ok(mock.log.closed.some(s=>s==='flush:'+item.id+'.ready.json'))
  await m.removeTemporaryBackup(item.id);assert.deepEqual(await m.listTemporaryBackups(),[])
 }finally{Object.defineProperty(globalThis,'Worker',{configurable:true,value:previous})}
})
test.after(async()=>{URL.createObjectURL=create;URL.revokeObjectURL=revoke;await rm(temp,{recursive:true,force:true})})

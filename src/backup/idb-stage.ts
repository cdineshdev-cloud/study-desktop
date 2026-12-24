/** Temporary IndexedDB implementation of sdesk staging contract.
 * This proof never opens the live "study-desktop" database.
 */
import {TABLES, validateStagedWorkspace, validateRow, type Table,type Row,type Manifest,type AssetHeader,type Report,type Stage,type StagedLookup} from './sdesk'
import {LIBRARY_PREFIX,PORTABLE_SCHEMA,isPortableName,currentSelection,type LibraryRef} from '../storage/library-pointer'
import {portablePreferences,withDestinationUi,type WorkspacePreferences} from '../storage/workspace-preferences'
const PREFIX=LIBRARY_PREFIX
// Bound the number of native Blob transports as well as bytes. Chromium
// representative 1000-image verification crashed during parallel readback
// at batch limits 16 and 8. Four assets with one reader and single-chunk
// Blob construction passed the same exact browser fixture. Keep the
// conservative verified policy; a >8 MiB attachment owns its transaction.
const ASSET_BATCH_BYTES=8*1024*1024,ASSET_BATCH_COUNT=4,READBACK_PARALLEL=1,RECORD_BATCH_COUNT=256
type CheckedChunk={blob:Blob;digest:Uint8Array<ArrayBuffer>}
type PendingAsset={meta:AssetHeader;blob:Blob;chunks:CheckedChunk[]}
const sameBytes=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((v,i)=>v===b[i])
const assert=(ok:unknown,msg:string)=>{if(!ok)throw Error(msg)}
const idbRequest=<T>(r:IDBRequest<T>):Promise<T>=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error('IndexedDB request failed'))})
const completion=(tx:IDBTransaction):Promise<void>=>new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('IndexedDB transaction aborted'));tx.onerror=()=>{/* onabort supplies final error */}})
function open(name:string):Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
 const r=indexedDB.open(name,10);let created=false // Dexie version(1) maps to native version 10.
 r.onupgradeneeded=event=>{
  if(event.oldVersion!==0){r.transaction?.abort();return}created=true
  for(const [table,description] of Object.entries(PORTABLE_SCHEMA)){
   const [keyPath,...indexes]=description.split(',');const store=r.result.createObjectStore(table,{keyPath})
   for(const index of indexes)store.createIndex(index,index)
  }
 }
 r.onerror=()=>reject(r.error??Error('Could not open staging database'))
 r.onblocked=()=>reject(Error('Staging database is blocked'))
 r.onsuccess=()=>{if(!created){r.result.close();reject(Error('Staging name already exists. No existing database was changed.'))}else resolve(r.result)}
 })
}
/** Retry a previously retained sealed stage without creating a replacement
 * database if it was removed. The verified marker is checked before writes. */
function openExistingStage(name:string):Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  assert(isPortableName(name),'Unrecognized activation stage')
  const r=indexedDB.open(name);let settled=false
  const fail=(e:unknown)=>{if(!settled){settled=true;reject(e)}}
  r.onupgradeneeded=()=>{r.transaction?.abort();fail(Error('Verified stage is missing. No empty library was created.'))}
  r.onerror=()=>fail(r.error??Error('Verified stage could not be reopened.'))
  r.onblocked=()=>fail(Error('Verified stage is blocked by another browser tab.'))
  r.onsuccess=()=>{if(settled){r.result.close();return}settled=true;resolve(r.result)}
 })
}
function drop(name:string):Promise<void>{
 // Only delete the uniquely generated staging DB owned by this instance.
 return new Promise((resolve,reject)=>{
  assert(isPortableName(name),'Refusing unsafe database deletion')
  const r=indexedDB.deleteDatabase(name)
  r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error??Error('Could not remove staging database'));r.onblocked=()=>reject(Error('Staging cleanup blocked'))
 })
}
export type IdbStageOptions = {
  /** Parse the application's safe HTML subset and return local asset IDs.
   * Reject unsafe markup instead of silently changing it. */
  htmlRefs:StagedLookup['htmlRefs'];
  signal?:AbortSignal;
  maxAssetBytes?:number;
  enforceQuota?:boolean;
  onPhase?:(phase:'validating'|'sealing')=>void;
  validateAsset?:(meta:AssetHeader,blob:Blob)=>Promise<void>
}
export class IdbSdeskStage implements Stage,StagedLookup {
 readonly name=PREFIX+crypto.randomUUID()
 private db:IDBDatabase|null=null
 private created=false
 private retained=false
 private transcript:string|null=null
 private active:{meta:AssetHeader;chunks:CheckedChunk[];received:number}|null=null
 private pendingAssets:PendingAsset[]=[]
 private pendingBytes=0
 private state:'new'|'receiving'|'sealed'|'aborted'='new'
 private mediaCount=0
 private mediaBytes=0
 constructor(private readonly options:IdbStageOptions){}
 get sealed(){return this.state==='sealed'}
 get retainedForRecovery(){return this.retained}
 private database(){if(!this.db)throw Error('Staging database is not open');return this.db}
 private durable(table:string|string[]){const db=this.database();try{return db.transaction(table,'readwrite',{durability:'strict'})}catch(e){if(!(e instanceof TypeError))throw e;return db.transaction(table,'readwrite')}}
 private async write(table:string,fn:(s:IDBObjectStore)=>void){const tx=this.durable(table),done=completion(tx);try{fn(tx.objectStore(table));await done}catch(error){try{tx.abort()}catch{/* may already be aborted */}await done.catch(()=>{});throw error}}
 private async read<T>(table:string,fn:(s:IDBObjectStore)=>IDBRequest<T>){const tx=this.database().transaction(table,'readonly'),done=completion(tx);try{const result=await idbRequest(fn(tx.objectStore(table)));await done;return result}catch(error){await done.catch(()=>{});throw error}}
 async begin(manifest:Manifest){
  assert(this.state==='new','Staging already started')
  if(this.options.enforceQuota!==false&&navigator.storage?.estimate){
   const est=await navigator.storage.estimate()
   if(Number.isFinite(est.quota)&&Number.isFinite(est.usage))assert((est.quota!-est.usage!)>=manifest.mediaBytes,'Insufficient estimated space for an isolated restore; existing data was not changed')
  }
  this.options.signal?.throwIfAborted()
  this.db=await open(this.name);this.created=true
  this.db.onversionchange=()=>this.db?.close()
  this.state='receiving'
  await this.write('workspaceMeta',s=>{s.add({id:'activation',status:'receiving',manifest})})
 }
 async addRecords(table:Table,rows:Row[]){
  assert(this.state==='receiving','Stage is not receiving')
  let sliceStart=performance.now()
  for(let i=0;i<rows.length;i+=RECORD_BATCH_COUNT){
   this.options.signal?.throwIfAborted()
   const chunk=rows.length<=RECORD_BATCH_COUNT?rows:rows.slice(i,i+RECORD_BATCH_COUNT)
   await this.write(table,s=>{for(const row of chunk)s.add(row)})
   const saved=await this.read<Row[]>(table,s=>s.getAll(IDBKeyRange.bound(chunk[0].id,chunk[chunk.length-1].id),chunk.length+1))
   const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v as Record<string,unknown>).sort().filter(k=>(v as Record<string,unknown>)[k]!==undefined).map(k=>[k,canonical((v as Record<string,unknown>)[k])])):v
   assert(JSON.stringify(canonical(saved))===JSON.stringify(canonical(chunk)),'Stored record readback differs from verified archive')
   if(i+RECORD_BATCH_COUNT<rows.length&&performance.now()-sliceStart>=8){
    await new Promise(resolve=>setTimeout(resolve,0))
    sliceStart=performance.now()
   }
  }
 }
 async beginAsset(meta:AssetHeader){
  assert(this.state==='receiving'&&!this.active,'Stage is not ready for asset')
  assert(meta.size<=(this.options.maxAssetBytes??50*1024*1024),'Single attachment exceeds this IndexedDB staging adapter limit')
  this.active={meta,chunks:[],received:0}
 }
 async writeAsset(chunk:Uint8Array<ArrayBuffer>,verifiedDigest?:Uint8Array<ArrayBuffer>){
  const a=this.active;if(!a)throw Error('No staged attachment')
  assert(a.received+chunk.length<=a.meta.size,'Attachment exceeds declared size')
  // The archive codec already verified this exact immutable frame digest
  // before passing the chunk. Other adapter callers must compute it here.
  const digest=verifiedDigest?new Uint8Array(verifiedDigest):new Uint8Array(await crypto.subtle.digest('SHA-256',chunk))
  assert(digest.length===32,'Invalid stored attachment verification digest')
  // A single complete frame can own the final MIME directly. Avoid native
  // nested Blob transport for the common case, preserving exactly the same
  // bytes and digest; multi-frame attachments are assembled below.
  const single=!a.received&&chunk.length===a.meta.size
  a.chunks.push({blob:new Blob([chunk],single?{type:a.meta.mime}:undefined),digest});a.received+=chunk.length
 }
 async endAsset(){
  const a=this.active;if(!a)throw Error('No staged attachment')
  assert(a.received===a.meta.size,'Staged attachment incomplete')
  const blob=a.chunks.length===1?a.chunks[0].blob:new Blob(a.chunks.map(c=>c.blob),{type:a.meta.mime})
  this.options.signal?.throwIfAborted()
  if(this.pendingAssets.length&&(this.pendingAssets.length>=ASSET_BATCH_COUNT||this.pendingBytes+blob.size>ASSET_BATCH_BYTES))await this.flushAssets()
  this.pendingAssets.push({meta:a.meta,blob,chunks:a.chunks});this.pendingBytes+=blob.size;this.active=null
  if(this.pendingBytes>=ASSET_BATCH_BYTES||this.pendingAssets.length>=ASSET_BATCH_COUNT)await this.flushAssets()
 }
 private async flushAssets(){
  if(!this.pendingAssets.length)return
  this.options.signal?.throwIfAborted()
  const batch=this.pendingAssets
  for(let i=0;i<batch.length;i+=READBACK_PARALLEL){
   this.options.signal?.throwIfAborted()
   const settled=await Promise.allSettled(batch.slice(i,i+READBACK_PARALLEL).map(a=>this.options.validateAsset?.(a.meta,a.blob)))
   for(const check of settled)if(check.status==='rejected')throw check.reason
  }
  const tx=this.durable(['assets','assetMeta']),done=completion(tx)
  try{
   const assets=tx.objectStore('assets'),meta=tx.objectStore('assetMeta')
   for(const a of batch){assets.add({id:a.meta.id,name:a.meta.name,blob:a.blob});meta.add(a.meta)}
   await done
  }catch(error){try{tx.abort()}catch{}await done.catch(()=>{});throw error}
  this.options.signal?.throwIfAborted()
  // Read back durable Blob handles and metadata in one indexed transaction.
  // Materialize one bounded chunk at a time and verify its exact SHA;
  // never issue simultaneous native Blob readbacks for a batch.
  const range=IDBKeyRange.bound(batch[0].meta.id,batch[batch.length-1].meta.id)
  const reading=this.database().transaction(['assets','assetMeta'],'readonly'),readDone=completion(reading)
  let saved:{id:string;name:string;blob:Blob}[],metadata:AssetHeader[]
  try{
   [saved,metadata]=await Promise.all([
    idbRequest(reading.objectStore('assets').getAll(range,batch.length+1)),
    idbRequest(reading.objectStore('assetMeta').getAll(range,batch.length+1))
   ]) as [{id:string;name:string;blob:Blob}[],AssetHeader[]]
   await readDone
  }catch(e){await readDone.catch(()=>{});throw e}
  assert(saved.length===batch.length&&metadata.length===batch.length,'Stored asset batch count differs')
  async function verify(a:PendingAsset,stored:{id:string;name:string;blob:Blob},meta:AssetHeader,signal?:AbortSignal){
   assert(JSON.stringify(meta)===JSON.stringify(a.meta)&&stored.id===a.meta.id&&stored.name===a.meta.name&&stored.blob.type===a.meta.mime&&stored.blob.size===a.meta.size,'Stored asset metadata differs')
   let offset=0
   for(const part of a.chunks){
    signal?.throwIfAborted()
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',await stored.blob.slice(offset,offset+part.blob.size).arrayBuffer()))
    assert(sameBytes(digest,part.digest),'Stored asset readback hash differs');offset+=part.blob.size
   }
   assert(offset===a.meta.size,'Stored asset chunk count differs')
  }
  for(let i=0;i<batch.length;i+=READBACK_PARALLEL){
   this.options.signal?.throwIfAborted()
   // READBACK_PARALLEL=1: await this read before beginning another or cleanup.
   const settled=await Promise.allSettled(batch.slice(i,i+READBACK_PARALLEL).map((a,j)=>verify(a,saved[i+j],metadata[i+j],this.options.signal)))
   for(const check of settled)if(check.status==='rejected')throw check.reason
  }
  this.mediaCount+=batch.length;this.mediaBytes+=this.pendingBytes
  this.pendingAssets=[];this.pendingBytes=0
 }
 async validate(manifest:Manifest){
  assert(this.state==='receiving'&&!this.active,'Stage not ready to validate')
  await this.flushAssets()
  this.options.onPhase?.('validating');await validateStagedWorkspace(manifest,this,this.options.signal)
  // Wallpaper references were validated against staged asset IDs above.
  // Preserve legacy bytes and the original preference even if preview is
  // unavailable; appearance() obtains a safe fallback from wallpaper().
 }
 async seal(report:Report){
  assert(this.state==='receiving'&&report.verified,'Only verified staging can be sealed')
  this.options.onPhase?.('sealing')
  const tx=this.durable(['workspaceMeta','assetMeta','marks']),done=completion(tx)
  try{tx.objectStore('assetMeta').clear();tx.objectStore('marks').clear();tx.objectStore('workspaceMeta').put({id:'activation',status:'verified',report,createdAt:Date.now()});await done}catch(e){try{tx.abort()}catch{}await done.catch(()=>{});throw e}
  this.state='sealed';this.transcript=report.transcript
  // Activation deliberately separate. No live workspace opened by this class.
 }
 /** Run only after the complete archive was verified and the old active
  * workspace is frozen. The activation marker records the verified archive
  * transcript, not the subsequent device-local UI policy. No study row,
  * asset, relationship or old active library is modified. Historic window
  * geometry parses/verifies first, then is omitted from the new workspace. */
 async applyDestinationUi(device:WorkspacePreferences,check:()=>void,signal?:AbortSignal){
  assert(this.state==='sealed'&&this.transcript,'Only a verified stage can apply destination settings')
  check();signal?.throwIfAborted()
  assert(currentSelection().active.name!==this.name,'Active library cannot be modified as a staging candidate')
  const owned=!this.db,connection=this.db??await openExistingStage(this.name)
  try{
   check();signal?.throwIfAborted()
   assert(currentSelection().active.name!==this.name,'Active library cannot be modified as a staging candidate')
   const tx=connection.transaction(['preferences','positions','workspaceMeta'],'readwrite'),done=completion(tx)
   const cancel=()=>{try{tx.abort()}catch{/* transaction already settled */}}
   signal?.addEventListener('abort',cancel,{once:true})
   try{
    signal?.throwIfAborted()
    const prefs=tx.objectStore('preferences'),positions=tx.objectStore('positions')
    const [saved,marker]=await Promise.all([idbRequest(prefs.get('prefs')),idbRequest(tx.objectStore('workspaceMeta').get('activation'))])
    assert(marker?.status==='verified'&&marker.report?.verified===true&&marker.report?.transcript===this.transcript,'Activation verification marker changed')
    validateRow('preferences',saved)
    const next=withDestinationUi(portablePreferences(saved),device)
    validateRow('preferences',next);check();signal?.throwIfAborted()
    await Promise.all([idbRequest(prefs.put(next)),idbRequest(positions.clear())])
    const [actual,count]=await Promise.all([idbRequest(prefs.get('prefs')),idbRequest(positions.count())])
    const verified=validateRow('preferences',actual)
    assert(Object.entries(next).every(([key,value])=>verified[key]===value)&&count===0,'Destination settings readback differs')
    check();signal?.throwIfAborted();await done
   }catch(e){cancel();await done.catch(()=>{});throw e}finally{signal?.removeEventListener('abort',cancel)}
   check();signal?.throwIfAborted()
  }finally{if(owned)connection.close()}
 }
 /** Retention is irreversible here: once pointer commit may occur, don't
  * allow this staging object to delete the candidate database. */
 retainForActivation():LibraryRef{
  assert(this.state==='sealed'&&this.transcript,'Only a fully verified library may be retained')
  this.retained=true;this.db?.close();this.db=null
  return {name:this.name,transcript:this.transcript}
 }
 verifiedRef():LibraryRef{assert(this.state==='sealed'&&this.transcript,'Only a sealed stage can be activated');return {name:this.name,transcript:this.transcript}}
 async abort(_reason:unknown){
  if(this.retained||this.state==='aborted')return
  this.db?.close();this.db=null;this.active=null;this.pendingAssets=[];this.pendingBytes=0
  if(this.created){const selection=currentSelection();if(selection.active.name===this.name||selection.retained.some(r=>r.name===this.name))throw Error('Staging is referenced by a library selection; kept for recovery.');await drop(this.name);this.created=false}
  this.state='aborted'
 }
 async dispose(){await this.abort(Error('Staging disposed'))}
 async *rows(table:Table):AsyncIterable<Row>{
  let last:IDBValidKey|undefined
  while(true){
   const page=await this.read<Row[]>(table,s=>s.getAll(last===undefined?undefined:IDBKeyRange.lowerBound(last,true),16))
   if(!page.length)return
   for(const row of page)yield row
   last=page[page.length-1].id
  }
 }
 async get(table:Table,id:string){return this.read<Row|undefined>(table,s=>s.get(id))}
 async getAsset(id:string){return this.read<{id:string;name:string;blob:Blob}|undefined>('assets',s=>s.get(id))}
 private async presentKeys(table:string,ids:readonly string[]):Promise<Set<string>>{
  if(!ids.length)return new Set()
  assert(ids.length<=1024,'Validation key lookup batch exceeds safety limit')
  const tx=this.database().transaction(table,'readonly'),done=completion(tx)
  try{
   const object=tx.objectStore(table)
   const found=await Promise.all(ids.map(id=>idbRequest(object.getKey(id))))
   await done;return new Set(ids.filter((_,i)=>found[i]!==undefined))
  }catch(e){await done.catch(()=>{});throw e}
 }
 async hasAssets(ids:readonly string[]){return this.presentKeys('assetMeta',ids)}
 async markedMany(ids:readonly string[]){return this.presentKeys('marks',ids)}
 async hasAsset(id:string){return (await this.read<IDBValidKey|undefined>('assetMeta',s=>s.getKey(id)))!==undefined}
 async assetSummary(){
  // Count and byte totals come from successful writes; check stored key count
  // independently, and ensure both object stores remain in agreement.
  const a=await this.read<number>('assets',s=>s.count()),m=await this.read<number>('assetMeta',s=>s.count())
  assert(a===m&&a===this.mediaCount,'Staged asset counts differ')
  return {count:a,bytes:this.mediaBytes}
 }
 async clearMarks(){await this.write('marks',s=>{s.clear()})}
 async isMarked(id:string){return (await this.read<IDBValidKey|undefined>('marks',s=>s.getKey(id)))!==undefined}
 async markMany(ids:string[]){await this.write('marks',s=>{ids.forEach(id=>s.add({id}))})}
 htmlRefs(html:string){return this.options.htmlRefs(html)}
}

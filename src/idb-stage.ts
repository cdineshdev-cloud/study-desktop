/** Temporary IndexedDB implementation of sdesk staging contract.
 * This proof never opens the live "study-desktop" database.
 */
import {TABLES, validateStagedWorkspace, type Table,type Row,type Manifest,type AssetHeader,type Report,type Stage,type StagedLookup} from './sdesk'
import {LIBRARY_PREFIX,PORTABLE_SCHEMA,isPortableName,currentSelection,type LibraryRef} from './library-pointer'
const PREFIX=LIBRARY_PREFIX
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
 private active:{meta:AssetHeader;parts:Blob[];received:number}|null=null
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
  await this.write(table,s=>{for(const row of rows)s.add(row)})
  const saved=await this.read<Row[]>(table,s=>s.getAll(IDBKeyRange.bound(rows[0].id,rows[rows.length-1].id),rows.length+1))
  assert(JSON.stringify(saved)===JSON.stringify(rows),'Stored record readback differs from verified archive')
 }
 async beginAsset(meta:AssetHeader){
  assert(this.state==='receiving'&&!this.active,'Stage is not ready for asset')
  assert(meta.size<=(this.options.maxAssetBytes??50*1024*1024),'Single attachment exceeds this IndexedDB staging adapter limit')
  this.active={meta,parts:[],received:0}
 }
 async writeAsset(chunk:Uint8Array<ArrayBuffer>){
  const a=this.active;if(!a)throw Error('No staged attachment')
  assert(a.received+chunk.length<=a.meta.size,'Attachment exceeds declared size')
  // Retain at most one asset's Blob parts (default 50 MiB matching current UI).
  // BLOB parts are not a base64 or full-library array.
  a.parts.push(new Blob([chunk]));a.received+=chunk.length
 }
 async endAsset(){
  const a=this.active;if(!a)throw Error('No staged attachment')
  assert(a.received===a.meta.size,'Staged attachment incomplete')
  const blob=new Blob(a.parts,{type:a.meta.mime})
  await this.options.validateAsset?.(a.meta,blob)
  const tx=this.durable(['assets','assetMeta']),done=completion(tx)
  try{
   tx.objectStore('assets').add({id:a.meta.id,name:a.meta.name,blob});
   tx.objectStore('assetMeta').add(a.meta);await done
  }catch(error){try{tx.abort()}catch{}await done.catch(()=>{});throw error}
  const stored=await this.getAsset(a.meta.id)
  assert(stored&&stored.name===a.meta.name&&stored.blob.type===a.meta.mime&&stored.blob.size===a.meta.size,'Stored asset metadata differs')
  let offset=0
  for(const part of a.parts){
   this.options.signal?.throwIfAborted()
   const [expected,actual]=await Promise.all([crypto.subtle.digest('SHA-256',await part.arrayBuffer()),crypto.subtle.digest('SHA-256',await stored!.blob.slice(offset,offset+part.size).arrayBuffer())])
   assert(new Uint8Array(expected).every((v,i)=>v===new Uint8Array(actual)[i]),'Stored asset readback hash differs');offset+=part.size
  }
  this.mediaCount++;this.mediaBytes+=blob.size;this.active=null
 }
 async validate(manifest:Manifest){
  assert(this.state==='receiving'&&!this.active,'Stage not ready to validate')
  this.options.onPhase?.('validating');await validateStagedWorkspace(manifest,this,this.options.signal)
  const prefs=await this.get('preferences','prefs')
  if(prefs?.custom){const asset=await this.getAsset(String(prefs.custom));assert(asset&&/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(asset.blob.type),'Wallpapers must reference a supported raster image')}
 }
 async seal(report:Report){
  assert(this.state==='receiving'&&report.verified,'Only verified staging can be sealed')
  this.options.onPhase?.('sealing')
  const tx=this.durable(['workspaceMeta','assetMeta','marks']),done=completion(tx)
  try{tx.objectStore('assetMeta').clear();tx.objectStore('marks').clear();tx.objectStore('workspaceMeta').put({id:'activation',status:'verified',report,createdAt:Date.now()});await done}catch(e){try{tx.abort()}catch{}await done.catch(()=>{});throw e}
  this.state='sealed';this.transcript=report.transcript
  // Activation deliberately separate. No live workspace opened by this class.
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
  this.db?.close();this.db=null;this.active=null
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

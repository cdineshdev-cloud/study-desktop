import {TABLES,validateRow,type Table,type Row,type Asset,type Source,type Counts} from './sdesk'
import {portablePreferences} from '../storage/workspace-preferences'
const req=<T>(r:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error('Unable to read snapshot'))})
const completed=(tx:IDBTransaction)=>new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('Snapshot transaction aborted'));tx.onerror=()=>{/* final abort */}})
async function read<T>(db:IDBDatabase,table:string,fn:(store:IDBObjectStore)=>IDBRequest<T>){
 const tx=db.transaction(table,'readonly'),done=completed(tx)
 try{const value=await req(fn(tx.objectStore(table)));await done;return value}catch(e){await done.catch(()=>{});throw e}
}
async function* pageRows<T extends {id:string}>(db:IDBDatabase,table:string,pageSize:number,assertFrozen:()=>void):AsyncIterable<T>{
 let last:string|undefined
 while(true){
  assertFrozen()
  const page=await read<T[]>(db,table,s=>s.getAll(last===undefined?undefined:IDBKeyRange.lowerBound(last,true),pageSize))
  assertFrozen()
  if(!page.length)return
  for(const row of page)yield row
  last=page[page.length-1].id
 }
}
/** Build an export source from an already-open, explicitly frozen IndexedDB.
 * The application must keep its exclusive writer/queue locked from BEFORE this
 * call through the writer close/abort, flush editor drafts, and reject unsaved
 * changes. This function does NOT acquire locks or mix committed/uncommitted
 * state, and does NOT open or mutate any database.
 */
export async function sourceFromFrozenIdb(db:IDBDatabase,assertFrozen:()=>void):Promise<Source>{
 const counts={} as Counts
 for(const table of [...TABLES,'assets'] as const){
  assertFrozen();counts[table]=table==='positions'?0:await read<number>(db,table,s=>s.count())
 }
 let mediaBytes=0,assetCount=0
 // IndexedDB yields bounded pages of Blob handles; the bytes stay file-backed.
 // Only the codec materializes one chunk at a time, never the page's media.
 const assetPage=32
 for await(const a of pageRows<Asset>(db,'assets',assetPage,assertFrozen)){
  if(!(a.blob instanceof Blob))throw Error('Stored asset is not a Blob')
  mediaBytes+=a.blob.size;assetCount++
  if(!Number.isSafeInteger(mediaBytes))throw Error('Media bytes exceed supported size')
 }
 assertFrozen()
 if(assetCount!==counts.assets)throw Error('Asset snapshot changed')
 return{
  manifest:{schema:'study-desktop-v2',counts,mediaBytes},
  async *records(table:Table){
   // Window geometry is transient device UI, not the persistent Entry.slot
   // or Entry.order that determines the user's actual folder/file arrangement.
   if(table==='positions')return
   if(table==='preferences'){
    assertFrozen();const p=await read<unknown>(db,table,s=>s.get('prefs'));assertFrozen()
    yield validateRow('preferences',portablePreferences(p));return
   }
   yield* pageRows<Row>(db,table,16,assertFrozen)
  },
  assets(){return pageRows<Asset>(db,'assets',assetPage,assertFrozen)}
 }
}

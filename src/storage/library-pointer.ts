/** The active library is a small atomic pointer, not a destructive rename/clear.
 * Only this app's strictly named local IndexedDB libraries may be selected.
 */
export const DEFAULT_LIBRARY='study-desktop'
export const LIBRARY_PREFIX='study-desktop-library-'
export const SELECTION_KEY='study.desktop.active-library.v1'
export const CONTENT_SCHEMA={entries:'id,parentId,type,updated',assets:'id',progress:'id,due',history:'id,card,time',preferences:'id',positions:'id'} as const
export const PORTABLE_SCHEMA={...CONTENT_SCHEMA,assetMeta:'id',marks:'id',workspaceMeta:'id'} as const
export type LibraryRef=Readonly<{name:string;transcript:string|null}>
export type LibrarySelection=Readonly<{version:1;generation:number;active:LibraryRef;retained:LibraryRef[]}>
const standard=():LibraryRef=>({name:DEFAULT_LIBRARY,transcript:null})
const plain=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
export const isPortableName=(name:unknown):name is string=>typeof name==='string'&&/^study-desktop-library-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(name)
const validTranscript=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
function ref(x:unknown):LibraryRef{
 if(!plain(x)||!exact(x,['name','transcript'])||!((x.name===DEFAULT_LIBRARY&&x.transcript===null)||(isPortableName(x.name)&&validTranscript(x.transcript))))throw Error('The local library selection is invalid. Existing databases were not changed.')
 return {name:x.name as string,transcript:x.transcript as string|null}
}
export function parseSelection(raw:string|null):LibrarySelection{
 if(raw===null)return {version:1,generation:0,active:standard(),retained:[]}
 try{
  const value=JSON.parse(raw) as unknown
  if(!plain(value)||!exact(value,['version','generation','active','retained'])||value.version!==1||!Number.isSafeInteger(value.generation)||Number(value.generation)<1||!Array.isArray(value.retained)||value.retained.length>1000)throw Error()
  const active=ref(value.active),retained=value.retained.map(ref),names=[active.name,...retained.map(r=>r.name)]
  if(new Set(names).size!==names.length)throw Error()
  return {version:1,generation:value.generation as number,active,retained}
 }catch{throw Error('The local library selection is unreadable. Choose a retained library to recover; no database was cleared.')}
}
export function selectionRaw(){return localStorage.getItem(SELECTION_KEY)}
export function currentSelection(){return parseSelection(selectionRaw())}
function uniqueRefs(active:LibraryRef,refs:LibraryRef[]){
 const seen=new Set([active.name]);return refs.filter(x=>!seen.has(x.name)&&(seen.add(x.name),true))
}
/** Assumes caller holds app writer lock and has verified all candidate DB facts.
 * Compare raw storage to the exact observed selection immediately before the
 * single, synchronous atomic setItem. A failed storage write leaves the old
 * selection untouched. No database clear/delete occurs here.
 */
export function switchSelection(expectedRaw:string|null,target:LibraryRef,recovered?:LibraryRef[],definitelyMissing?:ReadonlySet<string>):LibrarySelection{
 const targetRef=ref(target)
 if(selectionRaw()!==expectedRaw)throw Error('The active library selection changed. Reload before switching libraries.')
 let previous:LibrarySelection,validPrevious=true
 try{previous=parseSelection(expectedRaw)}catch(e){if(!recovered)throw e;validPrevious=false;previous={version:1,generation:0,active:standard(),retained:[]}}
 // Only a normal selection change may omit an independently verified missing
 // prior ref. Always keep the previous active and any discovered verified ref.
 const prior=validPrevious?[previous.active,...previous.retained.filter(r=>!definitelyMissing?.has(r.name))]:[]
 const available=recovered?[...recovered.map(ref),...prior]:prior
 const retained=uniqueRefs(targetRef,available)
 if(retained.length>1000||previous.generation>=Number.MAX_SAFE_INTEGER)throw Error('Too many retained library selections; export and review them before switching.')
 const next:LibrarySelection={version:1,generation:previous.generation+1,active:targetRef,retained}
 localStorage.setItem(SELECTION_KEY,JSON.stringify(next))
 if(typeof window!=='undefined')window.dispatchEvent(new Event('study-library-replaced'))
 return next
}
const request=<T>(r:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error('Local database read failed'))})
const completion=(tx:IDBTransaction)=>new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('Local database transaction aborted'));tx.onerror=()=>{}})
class MissingLibraryError extends Error{}
async function openExisting(name:string):Promise<IDBDatabase>{
 if(name!==DEFAULT_LIBRARY&&!isPortableName(name))throw Error('Unrecognized library name')
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open(name);let missing=false
  r.onupgradeneeded=()=>{missing=true;r.transaction?.abort()} // never create an empty replacement
  r.onerror=()=>reject(missing?new MissingLibraryError('The selected local library is missing. No empty workspace was created.'):Error('Could not open the selected local library.'))
  r.onblocked=()=>reject(Error('The selected library is blocked by another browser tab.'))
  r.onsuccess=()=>{if(missing){r.result.close();reject(new MissingLibraryError('The selected library is missing.'))}else resolve(r.result)}
 })
}
/** Confirm absence without allowing an empty replacement DB to be created.
 * A blocked, timed-out, unexpected-version or failed probe is uncertain, so
 * retain the pointer. Even a late upgrade event is unconditionally aborted. */
function definitelyAbsentLibrary(name:string,signal?:AbortSignal):Promise<boolean>{
 return new Promise(resolve=>{
  let absent=false,settled=false
  const abort=()=>finish(false)
  const finish=(value:boolean)=>{if(!settled){settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);resolve(value)}}
  const timer=setTimeout(()=>finish(false),1000)
  signal?.addEventListener('abort',abort,{once:true})
  if(signal?.aborted){finish(false);return}
  try{
   const request=indexedDB.open(name)
   request.onupgradeneeded=e=>{absent=e.oldVersion===0;try{request.transaction?.abort()}catch{absent=false;finish(false)}}
   request.onerror=()=>finish(absent&&request.error?.name==='AbortError')
   request.onblocked=()=>finish(false)
   request.onsuccess=()=>{request.result.close();finish(false)}
  }catch{finish(false)}
 })
}
/** Optional metadata compaction preflight, called only under the existing
 * writer freeze during a normal import/switch. Require reliable enumeration
 * with both known-existing DBs, then independently confirm every absent ref.
 * Lack of support or any ambiguity keeps the existing metadata intact. */
export async function definitelyMissingRetainedRefs(expectedRaw:string|null,target:LibraryRef,check:()=>void,signal?:AbortSignal):Promise<Set<string>>{
 try{
  const previous=parseSelection(expectedRaw)
  if(!previous.retained.length||typeof indexedDB.databases!=='function')return new Set()
  check();signal?.throwIfAborted()
  // Enumeration cannot itself be cancelled; discard late results without
  // starting probes. The optional caller bounds its entire preflight.
  const listing=indexedDB.databases(),listed=await new Promise<IDBDatabaseInfo[]>((resolve,reject)=>{
   const clean=()=>signal?.removeEventListener('abort',abort)
   const abort=()=>{clean();reject(signal?.reason??new DOMException('Compaction cancelled','AbortError'))}
   signal?.addEventListener('abort',abort,{once:true})
   listing.then(value=>{clean();resolve(value)},error=>{clean();reject(error)})
   if(signal?.aborted)abort()
  })
  check();signal?.throwIfAborted()
  if(!Array.isArray(listed)||listed.some(x=>!x||typeof x.name!=='string'||!Number.isSafeInteger(x.version)||Number(x.version)<=0))return new Set()
  const names=new Set(listed.map(x=>x.name))
  if(names.size!==listed.length||!names.has(previous.active.name)||!names.has(target.name))return new Set()
  const absent=previous.retained.filter(r=>r.name!==target.name&&!names.has(r.name)),missing=new Set<string>(),deadline=performance.now()+1500
  // Compaction is optional. Bound the extra probe work even for a historical
  // pointer with hundreds of missing names; any unexamined refs are retained.
  for(let i=0;i<absent.length&&performance.now()<deadline;i+=8){
   check();const batch=absent.slice(i,i+8),results=await Promise.all(batch.map(r=>definitelyAbsentLibrary(r.name,signal)));check();signal?.throwIfAborted()
   for(let j=0;j<batch.length;j++)if(results[j])missing.add(batch[j].name)
  }
  return missing
 }catch{return new Set()}
}
/** Verify marker, schema, and preferences in the existing database without a
 * schema upgrade or write. Marker is not a continuous content hash: later
 * legitimate user edits do not update the initial import transcript.
 */
export async function inspectExistingLibrary(name:string,expected?:LibraryRef,strictForDeletion=false):Promise<LibraryRef>{
 const connection=await openExisting(name)
 try{
  const portable=isPortableName(name),schema=portable?PORTABLE_SCHEMA:CONTENT_SCHEMA
  for(const table of Object.keys(schema))if(!connection.objectStoreNames.contains(table))throw Error('Selected library has an incompatible database schema.')
  if(strictForDeletion&&connection.objectStoreNames.length!==Object.keys(schema).length)throw Error('Retained library has unknown database tables. It was not deleted.')
  const tx=connection.transaction(Object.keys(schema),'readonly'),done=completion(tx)
  try{
   for(const [table,description] of Object.entries(schema)){const [keyPath,...indexes]=description.split(','),store=tx.objectStore(table);if(store.keyPath!==keyPath||indexes.some(index=>!store.indexNames.contains(index)||store.index(index).keyPath!==index)||strictForDeletion&&(store.autoIncrement||store.indexNames.length!==indexes.length||indexes.some(index=>{const actual=store.index(index);return actual.unique||actual.multiEntry})))throw Error('Selected library has incompatible database indexes.')}
   const prefsRequest=request(tx.objectStore('preferences').get('prefs'))
   const markerRequest=portable?request(tx.objectStore('workspaceMeta').get('activation')):Promise.resolve(undefined)
   const [prefs,marker]=await Promise.all([prefsRequest,markerRequest]);await done
   if(!prefs||prefs.id!=='prefs'||typeof prefs.theme!=='string'||prefs.migrated!==true)throw Error('Selected library preferences are missing or incompatible.')
   const result=portable?ref({name,transcript:marker?.status==='verified'&&marker?.report?.verified===true?marker.report.transcript:null}):standard()
   if(expected&&(result.name!==expected.name||result.transcript!==expected.transcript))throw Error('Selected library verification marker does not match the committed pointer.')
   return result
  }catch(e){await done.catch(()=>{});throw e}
 }finally{connection.close()}
}
export async function discoverRetainedLibraries(onUnavailable?:(name:string)=>void):Promise<LibraryRef[]>{
 // Only inspect this app's exact names. No unrelated origins or IDB names.
 const names=new Set<string>([DEFAULT_LIBRARY]),remembered=new Set<string>()
 try{const selection=currentSelection();remembered.add(selection.active.name);for(const prior of selection.retained)remembered.add(prior.name);for(const name of remembered)names.add(name)}catch{/* malformed pointer: discover by strict name */}
 if(typeof indexedDB.databases==='function')for(const info of await indexedDB.databases())if(isPortableName(info.name))names.add(info.name)
 const found:LibraryRef[]=[]
 for(const name of names)try{found.push(await inspectExistingLibrary(name))}catch(error){
  // A deleted/missing name must not be recreated or presented as available.
  // But a remembered library that cannot be verified for another reason is
  // uncertain, not proof of absence. Surface that diagnostic to the UI only.
  // Unknown/incomplete import stages remain intentionally unselectable.
  if(remembered.has(name)&&!(error instanceof MissingLibraryError))onUnavailable?.(name)
 }
 return found
}
export async function hasVerifiedPortableLibrary(){
 if(typeof indexedDB.databases!=='function')return false
 for(const info of await indexedDB.databases())if(isPortableName(info.name))try{await inspectExistingLibrary(info.name);return true}catch{/* unverified stage */}
 return false
}

export type LibraryPreviewItem={id:string;name:string;type:string}
export type LibraryDescription={
 ref:LibraryRef
 entries:number
 createdAt:number|null
 folderCount:number
 noteCount:number
 cardCount:number
 folderNames:string[]
 sampleTitles:string[]
 previewItems:LibraryPreviewItem[]
 lastUpdatedAt:number|null
}
export async function describeLibrary(library:LibraryRef):Promise<LibraryDescription>{
 await inspectExistingLibrary(library.name,library)
 const db=await openExisting(library.name)
 try{
  const portable=isPortableName(library.name),tx=db.transaction(portable?['entries','workspaceMeta']:['entries'],'readonly'),done=completion(tx)
  try{
   const store=tx.objectStore('entries')
   const countReq=request(store.count())
   const markerReq=portable?request(tx.objectStore('workspaceMeta').get('activation')):Promise.resolve(undefined)
   const summaryReq=new Promise<{
    folderCount:number;noteCount:number;cardCount:number
    topFolders:string[];allFolders:string[];sampleTitles:string[]
    previewItems:LibraryPreviewItem[];lastUpdatedAt:number|null
   }>((resolve,reject)=>{
    let folderCount=0,noteCount=0,cardCount=0,seen=0
    let lastUpdatedAt:number|null=null
    const topFolders:string[]=[],allFolders:string[]=[],sampleTitles:string[]=[],previewItems:LibraryPreviewItem[]=[]
    const curReq=store.openCursor()
    curReq.onerror=()=>reject(curReq.error??Error('Could not read workspace items.'))
    curReq.onsuccess=()=>{
     const cursor=curReq.result
     if(!cursor||seen>=5000){
      resolve({folderCount,noteCount,cardCount,topFolders,allFolders,sampleTitles,previewItems,lastUpdatedAt})
      return
     }
     seen+=1
     const row=cursor.value as Record<string,unknown>|null
     if(row&&typeof row==='object'){
      const type=typeof row.type==='string'?row.type:''
      const name=typeof row.name==='string'?row.name.trim():''
      const id=typeof row.id==='string'?row.id:String(cursor.key??seen)
      const parentId=typeof row.parentId==='string'?row.parentId:''
      const trashed=Boolean(row.trashed)
      const updated=typeof row.updated==='number'&&Number.isFinite(row.updated)?row.updated:null
      if(updated!==null&&(lastUpdatedAt===null||updated>lastUpdatedAt))lastUpdatedAt=updated
      if(!trashed){
       if(type==='folder'){
        folderCount+=1
        if(name){
         if(!parentId&&topFolders.length<8&&!topFolders.includes(name))topFolders.push(name)
         if(allFolders.length<8&&!allFolders.includes(name))allFolders.push(name)
         if(!parentId&&previewItems.length<12)previewItems.push({id,name,type:'folder'})
        }
       }else if(type==='note'||type==='doc'){
        noteCount+=1
        if(name&&sampleTitles.length<8&&!sampleTitles.includes(name))sampleTitles.push(name)
        if(name&&!parentId&&previewItems.length<12)previewItems.push({id,name,type:'note'})
       }else if(type==='card'){
        cardCount+=1
        if(name&&sampleTitles.length<8&&!sampleTitles.includes(name))sampleTitles.push(name)
       }else if(name&&sampleTitles.length<8&&!sampleTitles.includes(name)){
        sampleTitles.push(name)
       }
      }
     }
     cursor.continue()
    }
   })
   const [entries,meta,summary]=await Promise.all([countReq,markerReq,summaryReq]);await done
   const folderNames=summary.topFolders.length?summary.topFolders:summary.allFolders
   const previewItems=summary.previewItems.length
    ?summary.previewItems
    :[...folderNames.slice(0,6).map((name,i)=>({id:'f-'+i,name,type:'folder'})),...summary.sampleTitles.slice(0,6).map((name,i)=>({id:'i-'+i,name,type:'note'}))]
   return {
    ref:library,
    entries,
    createdAt:Number.isFinite(meta?.createdAt)?meta.createdAt:null,
    folderCount:summary.folderCount,
    noteCount:summary.noteCount,
    cardCount:summary.cardCount,
    folderNames,
    sampleTitles:summary.sampleTitles,
    previewItems,
    lastUpdatedAt:summary.lastUpdatedAt,
   }
  }catch(e){await done.catch(()=>{});throw e}
 }finally{db.close()}
}

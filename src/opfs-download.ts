/** Large-file compatibility export for browsers without the user-visible file
 * save picker. Only this app-owned OPFS directory and strict UUID filenames
 * are touched. Completed temporary files stay until explicit user cleanup.
 */
import type {Writer,Report} from './sdesk'
import {syncWorkerWritable,type TemporaryWritable} from './opfs-worker-client'
const DIRECTORY='study-desktop-portable-downloads-v1'
const MAX_BYTES=34*1024**3
const MARKER_LIMIT=4096
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const idPattern=/^backup-([0-9a-f-]{36})$/
type Directory=FileSystemDirectoryHandle&{entries?:()=>AsyncIterableIterator<[string,FileSystemHandle]>}
type NativeWritable=TemporaryWritable
type NativeFile=FileSystemFileHandle&{createWritable?:(options?:{keepExistingData?:boolean})=>Promise<NativeWritable>}
export type TemporaryBackup=Readonly<{id:string;displayName:string;bytes:number;createdAt:number;ready:boolean}>
type Marker={version:1;id:string;displayName:string;bytes:number;createdAt:number;transcript:string;status:'complete'}
export type StorageOverview={usage?:number;quota?:number;persistent?:boolean;opfsAvailable:boolean}
const assert=(ok:unknown,msg:string)=>{if(!ok)throw Error(msg)}
const validId=(s:unknown):s is string=>typeof s==='string'&&idPattern.test(s)&&uuid.test(s.slice(7))
const validName=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=200&&!/[\\/\x00-\x1f\x7f]/.test(s)&&s.endsWith('.sdesk')
const validBytes=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=MAX_BYTES
const validDate=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0
const archiveName=(id:string)=>id+'.sdesk'
const markerName=(id:string)=>id+'.ready.json'
const missing=(e:unknown)=>e instanceof DOMException&&e.name==='NotFoundError'
const unsupported=(e:unknown)=>e instanceof DOMException&&['NotSupportedError','SecurityError','NotAllowedError'].includes(e.name)
const storage=()=>typeof navigator!=='undefined'?navigator.storage:undefined
export function opfsPotentiallyAvailable(){return typeof storage()?.getDirectory==='function'}
export async function storageOverview():Promise<StorageOverview>{
 const manager=storage(),result:StorageOverview={opfsAvailable:opfsPotentiallyAvailable()}
 try{const estimate=await manager?.estimate?.();if(estimate){if(Number.isFinite(estimate.usage))result.usage=estimate.usage;if(Number.isFinite(estimate.quota))result.quota=estimate.quota}}catch{/* expose unknown estimate rather than fabricate */}
 try{if(typeof manager?.persisted==='function')result.persistent=await manager.persisted()}catch{/* unavailable */}
 return result
}
export function persistentRequestAvailable(){return typeof storage()?.persist==='function'}
export async function requestPersistentStorage(){const manager=storage();if(typeof manager?.persist!=='function')return undefined;return manager.persist()}
async function writableFor(handle:NativeFile):Promise<NativeWritable>{
 if(typeof handle.createWritable==='function'){
  try{return await handle.createWritable({keepExistingData:false})}
  catch(e){if(!(e instanceof DOMException&&e.name==='NotSupportedError'))throw e}
 }
 return syncWorkerWritable(handle)
}
async function directory(create:boolean):Promise<Directory|null>{
 const manager=storage()
 if(typeof manager?.getDirectory!=='function')return null
 try{
  const root=await manager.getDirectory()
  if(typeof root.getDirectoryHandle!=='function')return null
  const dir=await root.getDirectoryHandle(DIRECTORY,{create}) as Directory
  // Enumeration is needed to recover a completed export after a reload.
  if(typeof dir.entries!=='function'||typeof dir.getFileHandle!=='function'||typeof dir.removeEntry!=='function')return null
  return dir
 }catch(e){if(unsupported(e)||(!create&&missing(e)))return null;throw e}
}
async function removeIfPresent(dir:Directory,name:string){try{await dir.removeEntry(name)}catch(e){if(!missing(e))throw e}}
async function exists(dir:Directory,name:string){try{await dir.getFileHandle(name);return true}catch(e){if(missing(e))return false;throw e}}
function markerValid(value:unknown,id:string):value is Marker{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const m=value as Partial<Marker>
 return Object.keys(m).length===7&&m.version===1&&m.id===id&&m.status==='complete'&&validName(m.displayName)&&validBytes(m.bytes)&&m.bytes>0&&validDate(m.createdAt)&&typeof m.transcript==='string'&&/^[0-9a-f]{64}$/.test(m.transcript)
}
async function readMarker(dir:Directory,id:string):Promise<Marker|null>{
 try{const file=await(await dir.getFileHandle(markerName(id))).getFile()
  if(file.size>MARKER_LIMIT)return null
  const value=JSON.parse(await file.text()) as unknown
  return markerValid(value,id)?value:null
 }catch(e){if(missing(e)||e instanceof SyntaxError)return null;throw e}
}
async function archiveFile(dir:Directory,id:string){try{return await(await dir.getFileHandle(archiveName(id))).getFile()}catch(e){if(missing(e))return null;throw e}}
export async function listTemporaryBackups():Promise<TemporaryBackup[]>{
 const dir=await directory(false);if(!dir)return []
 const ids=new Set<string>()
 for await(const [name,handle] of dir.entries!()){
  if(handle.kind!=='file')continue
  const id=name.endsWith('.sdesk')?name.slice(0,-6):name.endsWith('.ready.json')?name.slice(0,-11):''
  if(validId(id))ids.add(id)
 }
 const result:TemporaryBackup[]=[]
 for(const id of ids){
  const [marker,file]=await Promise.all([readMarker(dir,id),archiveFile(dir,id)])
  const ready=!!marker&&!!file&&file.size===marker.bytes
  result.push({id,displayName:marker?.displayName??'Incomplete temporary backup',bytes:file?.size??0,createdAt:marker?.createdAt??file?.lastModified??0,ready})
 }
 return result.sort((a,b)=>b.createdAt-a.createdAt||a.id.localeCompare(b.id))
}
const urls=new Map<string,string>()
/** Keep file-backed URLs until explicit cleanup or browser document unload.
 * Never revoke a large active download on a short fixed timer. */
export async function offerTemporaryDownload(id:string):Promise<TemporaryBackup>{
 assert(validId(id),'Unknown temporary backup')
 const dir=await directory(false);if(!dir)throw Error('Temporary backup storage is unavailable.')
 const [marker,file]=await Promise.all([readMarker(dir,id),archiveFile(dir,id)])
 if(!marker||!file||file.size!==marker.bytes)throw Error('This temporary backup is incomplete or changed. It cannot be offered as a complete backup.')
 let url=urls.get(id)
 if(!url){url=URL.createObjectURL(file);urls.set(id,url)}
 const anchor=document.createElement('a');anchor.href=url;anchor.download=marker.displayName;document.body.append(anchor)
 try{anchor.click()}finally{anchor.remove()}
 return {id,displayName:marker.displayName,bytes:marker.bytes,createdAt:marker.createdAt,ready:true}
}
/** Call only after explicit user confirmation. No arbitrary paths or other
 * OPFS directories can be passed, and ready files are never aged out. */
export async function removeTemporaryBackup(id:string):Promise<void>{
 assert(validId(id),'Unknown temporary backup')
 const dir=await directory(false);if(!dir)return
 // Remove the marker last, so a partially failed cleanup is listed as
 // incomplete rather than falsely presenting a nonexistent archive.
 await removeIfPresent(dir,archiveName(id));await removeIfPresent(dir,markerName(id))
 const url=urls.get(id);if(url){URL.revokeObjectURL(url);urls.delete(id)}
}
export type OpfsOutput={writer:Writer;finish(report:Report):Promise<TemporaryBackup>;discard(reason?:unknown):Promise<void>}
/** Return null only when OPFS writing is unsupported/unavailable. Quota and
 * actual storage faults are surfaced rather than retrying with large RAM use.
 */
export async function tryOpfsOutput(displayName:string,mediaBytes:number,signal:AbortSignal):Promise<OpfsOutput|null>{
 assert(validName(displayName),'Invalid temporary backup filename')
 assert(validBytes(mediaBytes),'Invalid backup size')
 signal.throwIfAborted()
 const dir=await directory(true);if(!dir)return null
 let id=''
 for(let attempt=0;attempt<3;attempt++){
  const next='backup-'+crypto.randomUUID()
  if(!await exists(dir,archiveName(next))&&!await exists(dir,markerName(next))){id=next;break}
 }
 if(!id)throw Error('Could not reserve a unique temporary backup file.')
 const name=archiveName(id)
 let handle:NativeFile|undefined,stream:NativeWritable|undefined,closed=false,ready=false,removed=false,bytes=0,abortPromise:Promise<void>|undefined
 let available:number|undefined
 const cleanup=async(reason?:unknown)=>{
  if(ready||removed)return
  let failure:unknown
  if(stream&&!closed)try{await stream.abort(reason)}catch(e){failure=e}
  try{await removeIfPresent(dir,name);await removeIfPresent(dir,markerName(id));removed=true}catch(e){failure=failure?new AggregateError([failure,e],'Temporary backup cleanup failed'):e}
  if(failure)throw failure
 }
 const discard=(reason?:unknown)=>{if(ready||removed)return Promise.resolve();if(!abortPromise)abortPromise=cleanup(reason).catch(e=>{abortPromise=undefined;throw e});return abortPromise}
 try{
  handle=await dir.getFileHandle(name,{create:true}) as NativeFile
  const info=await storageOverview()
  if(info.quota!==undefined&&info.usage!==undefined){
   available=Math.max(0,info.quota-info.usage)
   // Media is a conservative preflight lower bound for common already-
   // compressed image libraries. Real write errors remain authoritative.
   if(mediaBytes>available)throw Error('Not enough estimated device storage for a temporary backup. Existing data was not changed. Save/remove a temporary backup or use a browser with direct file save.')
  }
  signal.throwIfAborted()
  try{stream=await writableFor(handle)}catch(e){if(unsupported(e)){await discard();return null}throw e}
  signal.throwIfAborted()
 }catch(e){
  try{await discard(e)}catch(cleanup){throw new AggregateError([e,cleanup],'Temporary backup could not be prepared or cleaned. Existing library is unchanged.')}
  if(unsupported(e))return null
  throw e
 }
 const writer:Writer={
  async write(data){
   signal.throwIfAborted();assert(!closed&&!ready&&!removed,'Temporary backup writer is closed')
   const next=bytes+data.length
   if(!validBytes(next)||(available!==undefined&&next>available))throw Error('Temporary backup exceeds the available storage estimate or supported size. Existing data was not changed.')
   await stream!.write(data);bytes=next
  },
  async close(){signal.throwIfAborted();assert(!closed&&!ready&&!removed,'Temporary backup writer is closed');await stream!.close();closed=true},
  abort:discard
 }
 return {writer,discard,async finish(report){
  signal.throwIfAborted();assert(closed&&!ready&&!removed&&bytes===report.archiveBytes,'Temporary archive was not completed exactly')
  const file=await handle!.getFile();assert(file.size===bytes,'Temporary archive readback size differs')
  const marker:Marker={version:1,id,displayName,bytes,createdAt:Date.now(),transcript:report.transcript,status:'complete'}
  assert(markerValid(marker,id),'Invalid completion marker')
  const markerHandle=await dir.getFileHandle(markerName(id),{create:true}) as NativeFile
  const markerStream=await writableFor(markerHandle)
  try{await markerStream.write(JSON.stringify(marker));signal.throwIfAborted();await markerStream.close()}catch(e){try{await markerStream.abort(e)}catch(cleanup){throw new AggregateError([e,cleanup],'Temporary backup marker write failed')}throw e}
  ready=true
  return {id,displayName,bytes,createdAt:marker.createdAt,ready:true}
 }}
}

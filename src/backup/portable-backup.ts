import {PORTABLE_EXTENSION,portableNameForExport,isPortableBackupName,isNewPortableBackupName} from './portable-name'
import {clean,link,freezePortableSnapshot,activatePortableStage,clearPortableExportSnapshot} from '../storage/store'
import {flushAll} from '../shared/editor/drafts'
import {exportSdesk,importSdesk,inspectSdesk,type Progress,type Report,type Writer} from './sdesk'
import {sourceFromFrozenIdb} from './idb-source'
import {IdbSdeskStage} from './idb-stage'
import {createBackupCodec} from './backup-codec'
import {tryOpfsOutput,offerTemporaryDownload,type OpfsOutput} from './opfs-download'
export const MEMORY_DOWNLOAD_LIMIT=64*1024*1024
const LAST_BACKUP_KEY='study.desktop.last-portable-backup.v1'
export type LastPortableBackup={version:1;preparedAt:number;name:string;bytes:number;mode:'direct'|'opfs'|'memory';downloadOffered:boolean;rawBytes?:number}
export function readLastPortableBackup():LastPortableBackup|null{
 try{const raw=localStorage.getItem(LAST_BACKUP_KEY);if(!raw)return null;const r=JSON.parse(raw) as LastPortableBackup
  if(!(r.version===1&&Number.isSafeInteger(r.preparedAt)&&r.preparedAt>=0&&Number.isSafeInteger(r.bytes)&&r.bytes>0&&isPortableBackupName(r.name)&&['direct','opfs','memory'].includes(r.mode)&&typeof r.downloadOffered==='boolean'))return null
  const {rawBytes,...base}=r
  return typeof rawBytes==='number'&&Number.isSafeInteger(rawBytes)&&rawBytes>0?{...base,rawBytes}:base
 }catch{return null}
}
function recordPreparation(value:Omit<LastPortableBackup,'version'|'preparedAt'>):LastPortableBackup{
 const receipt:LastPortableBackup={version:1,preparedAt:Date.now(),...value}
 try{localStorage.setItem(LAST_BACKUP_KEY,JSON.stringify(receipt))}catch{/* backup itself succeeded; status persistence is optional */}
 return receipt
}
type NativeWritable={write(data:Uint8Array<ArrayBuffer>):Promise<void>;close():Promise<void>;abort(reason?:unknown):Promise<void>}
type SaveHandle={createWritable(options?:{keepExistingData?:boolean}):Promise<NativeWritable>;name:string}
type PickerWindow=Window&{showSaveFilePicker?:(options:{suggestedName:string;excludeAcceptAllOption?:boolean;types:{description:string;accept:Record<string,string[]>}[]})=>Promise<SaveHandle>}
type Destination={kind:'direct';handle:SaveHandle;name:string}|{kind:'download';name:string}
export type BackupProgress={phase:string;stats?:Progress;totalBytes?:number;totalMediaBytes?:number;totalRecords?:number}
export function supportsDirectSave(){return typeof (window as PickerWindow).showSaveFilePicker==='function'}
/** Invoke synchronously in the user's click handler, before any awaited work;
 * browsers require transient activation for their save picker. */
export async function choosePortableDestination():Promise<Destination>{
 const name=portableNameForExport(),picker=(window as PickerWindow).showSaveFilePicker
 if(!picker)return {kind:'download',name}
 const handle=await picker.call(window,{suggestedName:name,excludeAcceptAllOption:true,types:[{description:'Study Desktop backup (.dc)',accept:{'application/octet-stream':[PORTABLE_EXTENSION]}}]})
 if(!isNewPortableBackupName(handle.name))throw Error('Choose a backup filename ending in .dc. Existing data was not changed.')
 return {kind:'direct',handle,name:handle.name}
}
function memoryWriter():Writer&{blob():Blob}{
 let parts:BlobPart[]=[],size=0,done=false
 return {
  write(data){if(done)throw Error('Backup writer is closed.');if(size+data.length>MEMORY_DOWNLOAD_LIMIT)throw Error('This browser requires a direct file writer for backups larger than 64 MiB. No partial download was created.');parts.push(new Blob([data]));size+=data.length},
  close(){done=true},
  abort(){parts=[];size=0;done=false},
  blob(){if(!done)throw Error('Backup is incomplete.');const result=new Blob(parts,{type:'application/octet-stream'});parts=[];return result}
 }
}
function download(blob:Blob,name:string){
 const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=name;document.body.append(anchor)
 try{anchor.click()}finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
function recordCount(progress:Progress['counts']){return progress.entries+progress.history+progress.positions+progress.preferences+progress.progress+progress.assets}
export type PortableClearReceipt=Readonly<{name:string;bytes:number;transcript:string;selection:string|null}>
export type VerifiedPortableClear=Readonly<{name:string;entries:number;assets:number}>
const portableClearReceipts=new WeakSet<PortableClearReceipt>(),verifiedPortableClear=new WeakMap<VerifiedPortableClear,PortableClearReceipt>()
export function invalidatePortableClearReceipt(receipt:PortableClearReceipt|undefined){if(receipt)portableClearReceipts.delete(receipt)}
export async function exportPortable(destination:Destination,signal:AbortSignal,notify:(p:BackupProgress)=>void,offerClear=false){
 signal.throwIfAborted()
 await flushAll();signal.throwIfAborted()
 const frozen=await freezePortableSnapshot()
 let session:Awaited<ReturnType<typeof createBackupCodec>>|undefined,opfs:OpfsOutput|null=null
 try{
  notify({phase:'Reading frozen library'})
  const source=await sourceFromFrozenIdb(frozen.connection,frozen.check);signal.throwIfAborted()
  const totalRecords=recordCount(source.manifest.counts),totalMediaBytes=source.manifest.mediaBytes
  notify({phase:'Preparing offline compression',totalRecords,totalMediaBytes})
  session=await createBackupCodec(signal,()=>notify({phase:'Compatibility compression (may be slower)',totalRecords,totalMediaBytes}))
  frozen.check();signal.throwIfAborted()
  const direct=destination.kind==='direct'?await destination.handle.createWritable({keepExistingData:false}):undefined
  if(!direct){
   notify({phase:'Checking temporary device storage',totalRecords,totalMediaBytes})
   opfs=await tryOpfsOutput(destination.name,totalMediaBytes,signal)
  }
  if(!direct&&!opfs&&totalMediaBytes>MEMORY_DOWNLOAD_LIMIT)throw Error('Your media alone exceeds the 64 MiB memory-download limit. This browser has no supported direct or temporary file writer. Existing data was not changed.')
  const memory=direct||opfs?undefined:memoryWriter()
  const writer:Writer=direct??opfs?.writer??memory!
  const mode=direct?'direct':opfs?'opfs':'memory'
  const modeLabel=mode==='direct'?'direct file':mode==='opfs'?'temporary device storage':'memory-download mode'
  // Cancellation starts aborting the actual writer promptly, including when
  // an IndexedDB/worker/stream operation is currently awaited. Cleanup is
  // idempotent even if the codec also invokes abort in its error path.
  let aborting:Promise<void>|undefined,finished=false
  const abortOnce=(reason:unknown)=>aborting??=Promise.resolve().then(()=>writer.abort?.(reason))
  const cancel=()=>{if(!finished)void abortOnce(signal.reason).catch(()=>{})}
  signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel()
  const guarded:Writer={async write(bytes){frozen.check();signal.throwIfAborted();await writer.write(bytes);signal.throwIfAborted()},async close(){frozen.check();signal.throwIfAborted();await writer.close?.();finished=true},abort:abortOnce}
  let report:Report
  try{report=await exportSdesk(source,guarded,{codec:session.codec,signal,onProgress:stats=>notify({phase:'Writing backup to '+modeLabel+(session!.worker?'':' (compatibility compression)'),stats,totalRecords,totalMediaBytes})})}
  finally{signal.removeEventListener('abort',cancel)}
  let downloadOffered=false,offerError:string|undefined
  if(opfs){
   notify({phase:'Finishing temporary backup',totalRecords,totalMediaBytes})
   const temp=await opfs.finish(report)
   // The completed marker now owns the retained copy; even a failed/cancelled
   // browser download does not remove it. The user can retry without re-export.
   try{if(!signal.aborted){notify({phase:'Offering file-backed download',totalRecords,totalMediaBytes});await offerTemporaryDownload(temp.id);downloadOffered=true}}catch(e){offerError=e instanceof Error?e.message:'Browser could not open the download.'}
  }else if(memory){signal.throwIfAborted();download(memory.blob(),destination.name);downloadOffered=true}
  const last=recordPreparation({name:destination.name,bytes:report.archiveBytes,rawBytes:report.rawBytes,mode,downloadOffered})
  let clearReceipt:PortableClearReceipt|undefined
  if(offerClear&&!signal.aborted){clearReceipt=Object.freeze({name:destination.name,bytes:report.archiveBytes,transcript:report.transcript,selection:frozen.expected});portableClearReceipts.add(clearReceipt)}
  return {report,name:destination.name,direct:mode==='direct',mode,downloadOffered,offerError,last,clearReceipt}
 }catch(e){if(opfs)try{await opfs.discard(e)}catch(cleanup){throw new AggregateError([e,cleanup],'Export failed and temporary storage cleanup also failed. Existing data was not changed.')}throw e}
 finally{session?.close();frozen.release()}
}
/** Use the application's real sanitizer, not regex-only HTML parsing. Compare
 * DOM structure and attributes after sanitization; if anything meaningful
 * would change, refuse the portable import instead of silently altering it. */
export function portableHtmlRefs(html:string):string[]{
 const safe=clean(html)
 if(safe===html&&!/<figure/i.test(safe))return []
 const sanitized=document.createElement('template')
 sanitized.innerHTML=safe
 if(safe!==html){
  const original=document.createElement('template')
  original.innerHTML=html
  if(!original.content.isEqualNode(sanitized.content))throw Error('The archive contains unsafe or unsupported rich text. No existing data was changed.')
 }
 const refs:string[]=[]
 for(const f of sanitized.content.querySelectorAll('figure')){
  const asset=f.getAttribute('data-asset'),src=f.getAttribute('data-src')
  if(asset)refs.push(asset)
  if(src&&!link(src))throw Error('The archive contains an unsafe attachment URL.')
 }
 return refs
}
export type PreparedPortable={stage:IdbSdeskStage;report:Report}
export async function preparePortableImport(file:Blob,signal:AbortSignal,notify:(p:BackupProgress)=>void):Promise<PreparedPortable>{
 signal.throwIfAborted()
 const {manifest}=await inspectSdesk(file,{signal})
 const totalBytes=file.size,totalMediaBytes=manifest.mediaBytes,totalRecords=recordCount(manifest.counts)
 const stage=new IdbSdeskStage({htmlRefs:portableHtmlRefs,signal,onPhase:phase=>notify({phase:phase==='validating'?'Checking stored relationships':'Sealing verified local library',totalBytes,totalMediaBytes,totalRecords})})
 let session:Awaited<ReturnType<typeof createBackupCodec>>|undefined
 try{
  notify({phase:'Preparing offline decompression',totalBytes,totalMediaBytes,totalRecords})
  session=await createBackupCodec(signal,()=>notify({phase:'Compatibility decompression (may be slower)',totalBytes,totalMediaBytes,totalRecords}))
  const report=await importSdesk(file,stage,{codec:session.codec,signal,onProgress:stats=>notify({phase:session!.worker?'Verifying and staging backup':'Verifying and staging (compatibility mode)',stats,totalBytes,totalMediaBytes,totalRecords})})
  // Legacy JSON accepted arbitrary attachment MIME. Keep the exact archived
  // bytes, names, MIME and preferences for recoverability. Rendering independently
  // checks whether an asset is a supported raster; unsupported data stays a download.
  signal.throwIfAborted();return {stage,report}
 }catch(e){try{await stage.dispose()}catch(cleanup){throw new AggregateError([e,cleanup],'Import failed and temporary storage could not be cleaned. Existing data was not changed.')}throw e}
 finally{session?.close()}
}
export async function confirmPortableReplace(candidate:PreparedPortable,signal:AbortSignal){
 if(!candidate.report.verified||!candidate.stage.sealed)throw Error('This backup has not been verified.')
 await flushAll();signal.throwIfAborted()
 return activatePortableStage(candidate.stage,signal)
}

/** Receipt and verification objects are valid only in the current JS session. */
export async function verifyPortableClearFile(file:Blob,receipt:PortableClearReceipt,signal:AbortSignal,notify:(p:BackupProgress)=>void):Promise<VerifiedPortableClear>{
 if(!portableClearReceipts.has(receipt))throw Error('Export a new backup before clearing local data.')
 if(file.size!==receipt.bytes)throw Error('This is not the backup that was just exported. Nothing was cleared.')
 const candidate=await preparePortableImport(file,signal,notify)
 try{
  if(!candidate.report.verified||!candidate.stage.sealed||candidate.report.transcript!==receipt.transcript||candidate.report.archiveBytes!==receipt.bytes)throw Error('This is not the backup that was just exported. Nothing was cleared.')
  signal.throwIfAborted()
 }finally{await candidate.stage.dispose()}
 signal.throwIfAborted()
 if(!portableClearReceipts.has(receipt))throw Error('Export a new backup before clearing local data.')
 const proof=Object.freeze({name:receipt.name,entries:candidate.report.counts.entries,assets:candidate.report.counts.assets})
 verifiedPortableClear.set(proof,receipt);return proof
}
export async function clearAfterPortableExport(proof:VerifiedPortableClear,confirmation:string,signal:AbortSignal,notify:(p:BackupProgress)=>void){
 const receipt=verifiedPortableClear.get(proof)
 if(confirmation!=='CLEAR'||!receipt||!portableClearReceipts.has(receipt))throw Error('Reselect and verify the saved backup, then type CLEAR to confirm.')
 verifiedPortableClear.delete(proof)
 await flushAll();signal.throwIfAborted()
 await clearPortableExportSnapshot(receipt.selection,async frozen=>{
  const source=await sourceFromFrozenIdb(frozen.connection,frozen.check)
  const session=await createBackupCodec(signal)
  try{
   const report=await exportSdesk(source,{write(){frozen.check();signal.throwIfAborted()}},{codec:session.codec,signal,onProgress:stats=>notify({phase:'Checking current library against verified export',stats})})
   return portableClearReceipts.has(receipt)&&report.transcript===receipt.transcript&&report.archiveBytes===receipt.bytes
  }finally{session.close()}
 },signal)
 portableClearReceipts.delete(receipt)
}

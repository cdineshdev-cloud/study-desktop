import {projectSearchTexts,searchProjectionIncludes,searchProjectionSize,visibleSearchQuery,type SearchProjections} from './search-projection'
import {buildBodyWorker,queryBodyWorker,dropBodyWorker,bodyWorkerVersion,bodyIndexCapabilityAllows} from './body-index-client'
import {rasterIdentity,exactStoredRaster} from './asset-dedup'
import {DEFAULT_WORKSPACE_PREFERENCES,withDestinationUi} from './workspace-preferences'
import {DESKTOP_SLOT_LIMIT} from '../desktop/desktop-grid'
import Dexie,{type Table} from 'dexie'
import DOMPurify from 'dompurify'
import {DEFAULT_LIBRARY,CONTENT_SCHEMA,PORTABLE_SCHEMA,parseSelection,selectionRaw,switchSelection,inspectExistingLibrary,hasVerifiedPortableLibrary,discoverRetainedLibraries,isPortableName,definitelyMissingRetainedRefs,type LibraryRef} from './library-pointer'
import type {IdbSdeskStage} from '../backup/idb-stage'
import {types,names,allowedParent,isCollection,collectionFilename,STICKY_LABEL,type Kind} from './entry-model'
import {recordFileVersion,recordTombstone,listFileVersions,type VersionChangeType} from './version-history'
export * from './entry-model'
export type Entry={id:string,parentId:string,type:Kind,name:string,updated:number,order:number,slot?:number,trash?:number,star?:boolean,color?:string,symbol?:string,label?:string,html?:string,answer?:string,trick?:string,session?:string,mode?:string,sort?:string,view?:string}
export const states=['New','Learning','Difficult','Remembered','Mastered'] as const
export type Level=typeof states[number]
export type Progress={id:string,level:Level,due:number,wrong:boolean}
export type Review={id:string,card:string,level:Level,time:number,wrong:boolean}
export type Asset={id:string,name:string,blob:Blob}
export type Position={id:string,x:number,y:number,w:number,h:number,max:boolean,snap?:'left'|'right'}
const defaults={...DEFAULT_WORKSPACE_PREFERENCES}
function allowedPrefs(imported:Partial<typeof defaults>){const valid={...defaults};for(const k of Object.keys(defaults) as (keyof typeof defaults)[])if(Object.hasOwn(imported,k)&&typeof imported[k]===typeof defaults[k])Object.assign(valid,{[k]:imported[k]});return valid}
type WorkspaceDb=Dexie & {entries:Table<Entry,string>,assets:Table<Asset,string>,progress:Table<Progress,string>,history:Table<Review,string>,preferences:Table<typeof defaults,string>,positions:Table<Position,string>}
function createWorkspaceDb(name:string):WorkspaceDb{const opened=new Dexie(name) as WorkspaceDb;opened.version(1).stores(name===DEFAULT_LIBRARY?CONTENT_SCHEMA:PORTABLE_SCHEMA);return opened}
export const prefs={...defaults}
export let db=createWorkspaceDb(DEFAULT_LIBRARY)
const contentTables=()=>[db.entries,db.assets,db.progress,db.history,db.preferences,db.positions]
let activeSelectionRaw:string|null=null
function trackVersionAsync(row:Entry,changeType:VersionChangeType,opts?:{copiedFrom?:string;restoredAt?:number}){
 void recordFileVersion({
  workspaceId:db.name,
  entry:{...row,title:row.name,updatedAt:row.updated,createdAt:row.updated},
  changeType,
  source:'browser',
  copiedFrom:opts?.copiedFrom,
  restoredAt:opts?.restoredAt,
 }).catch(()=>{})
}
let portableFreeze:symbol|null=null
export const items=new Map<string,Entry>(),groups=new Map<string,Set<string>>(),progress=new Map<string,Progress>(),positions=new Map<string,Position>()
export const uid=()=>crypto.randomUUID(),root='',get=(id:string)=>items.get(id),title=(x:Entry)=>x.name.trim()||('Untitled '+names[x.type].toLowerCase()),norm=(s:string)=>s.normalize().trim().toLowerCase()
// Bounded title-only keys, incrementally kept with committed metadata; no rich body index.
const titleExact=new Map<string,Set<string>>(),titleIndexed=new Map<string,string[]>()
const titleTokenExact=new Map<string,Set<string>>(),titleTokenIndexed=new Map<string,string[]>()
let titleUnits=0,titleTokenUnits=0
const titleRows=100000,titleUnitLimit=2*1024*1024,tokenUnitLimit=1024*1024
const titleKeys=(x:Entry)=>{
 if(x.name.length>4096)return []
 const plain=norm(x.name),filename=collectionFilename(x.name,x.type)
 // Most entries do not add an extension. Avoid normalizing identical text twice.
 if(filename===x.name)return plain?[plain]:[]
 return [...new Set([plain,norm(filename)])].filter(Boolean)
}
const titleTokenKeys=(x:Entry,whole=titleKeys(x))=>{const full=new Set(whole);return [...new Set(whole.flatMap(k=>k.split(/\s+/u)))].filter(k=>k.length>=3&&k.length<=128&&!full.has(k))}
function removeFromIndex(id:string,byId:Map<string,string[]>,byKey:Map<string,Set<string>>){const old=byId.get(id);if(!old)return 0;let removed=0;for(const k of old){removed+=k.length;const ids=byKey.get(k)!;ids.delete(id);if(!ids.size)byKey.delete(k)}byId.delete(id);return removed}
function appendToIndex(id:string,keys:string[],byId:Map<string,string[]>,byKey:Map<string,Set<string>>,used:number,max:number){const n=keys.reduce((a,k)=>a+k.length,0);if(!keys.length||byId.size>=titleRows||used+n>max)return 0;byId.set(id,keys);for(const k of keys){const ids=byKey.get(k)??new Set<string>();ids.add(id);byKey.set(k,ids)}return n}
function removeTitle(id:string){titleUnits-=removeFromIndex(id,titleIndexed,titleExact);titleTokenUnits-=removeFromIndex(id,titleTokenIndexed,titleTokenExact)}
function addTitle(x:Entry){
 removeTitle(x.id)
 const whole=titleKeys(x)
 titleUnits+=appendToIndex(x.id,whole,titleIndexed,titleExact,titleUnits,titleUnitLimit)
 titleTokenUnits+=appendToIndex(x.id,titleTokenKeys(x,whole),titleTokenIndexed,titleTokenExact,titleTokenUnits,tokenUnitLimit)
}
function clearTitles(){titleExact.clear();titleIndexed.clear();titleTokenExact.clear();titleTokenIndexed.clear();titleUnits=0;titleTokenUnits=0}
/** Optional relation metadata uses an existing string field on sticky notes
 * only. Unknown legacy trick text is not interpreted or silently rewritten. */
const stickyLinkPrefix='study-note-link:v1:',stickyNoteIndex=new Map<string,Set<string>>()
export function stickyLinkedNoteId(x:Entry|undefined){if(x?.type!=='note'||x.label!==STICKY_LABEL)return undefined;return /^study-note-link:v1:([\w-]{1,100})$/.exec(x.trick??'')?.[1]}
export const isLinkableNote=(x:Entry|undefined):x is Entry=>!!x&&x.type==='note'&&x.label!==STICKY_LABEL
export function stickyNoteMarker(id:string){if(!/^[\w-]{1,100}$/.test(id))throw Error('Choose a valid saved note.');return stickyLinkPrefix+id}
export function linkedNote(x:Entry){const id=stickyLinkedNoteId(x),note=id?get(id):undefined;return id&&isLinkableNote(note)&&!trashed(id)?note:undefined}
export function linkedStickyRows(noteId:string){return Array.from(stickyNoteIndex.get(noteId)??[],get).filter((x):x is Entry=>!!x&&!trashed(x.id)&&stickyLinkedNoteId(x)===noteId).sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id))}
function removeStickyIndex(x:Entry|undefined){const id=stickyLinkedNoteId(x);if(!id||!x)return;const ids=stickyNoteIndex.get(id);ids?.delete(x.id);if(!ids?.size)stickyNoteIndex.delete(id)}
function addStickyIndex(x:Entry){const id=stickyLinkedNoteId(x);if(!id)return;const ids=stickyNoteIndex.get(id)??new Set<string>();ids.add(x.id);stickyNoteIndex.set(id,ids)}

export const kids=(id:string)=>trashed(id)?[]:Array.from(groups.get(id)||[],k=>get(k)!).filter(x=>x&&!x.trash)
export function chain(id:string){const a:Entry[]=[];let e=get(id);const seen=new Set<string>();while(e&&!seen.has(e.id)){seen.add(e.id);a.push(e);e=get(e.parentId)}return a.reverse()}
export function path(id:string){return ['Desktop',...chain(id).map(title)].join(' / ')}
export function trashed(id:string){let x=get(id);const seen=new Set<string>();while(x&&!seen.has(x.id)){seen.add(x.id);if(x.trash)return true;x=get(x.parentId)}return false}
export function tree(ids:string[]){const all=new Set(ids);for(const id of all)groups.get(id)?.forEach(k=>all.add(k));return Array.from(all)}
export function topIds(ids:string[]){const set=new Set(ids);return [...set].filter(id=>get(id)&&!chain(get(id)!.parentId).some(x=>set.has(x.id)))}
export function link(s:string){try{let u=new URL(s);return ['http:','https:','mailto:'].includes(u.protocol)?u.href:''}catch{return ''}}
DOMPurify.addHook('uponSanitizeAttribute',(node,data)=>{
 if(data.attrName==='style'){
 data.attrValue=data.attrValue.split(';').filter(s=>/^\s*(color|background-color|text-align|font-size|margin-left|white-space)\s*:\s*([#\w.%-]+|(?:rgb|rgba|hsl|hsla)\([\d\s.,%deg/+-]+\))\s*$/i.test(s)).join(';')
 }else if(data.attrName==='href'&&!link(data.attrValue))data.keepAttr=false
 else if(data.attrName==='class'&&!/^(?:language-|hljs-)[\w-]+$/.test(data.attrValue))data.keepAttr=false
})
DOMPurify.addHook('afterSanitizeAttributes',n=>{if(n.tagName==='A'){n.setAttribute('rel','noopener noreferrer');n.setAttribute('target','_blank')}if(n.tagName==='INPUT'){n.setAttribute('type','checkbox');n.setAttribute('disabled','')}})
export function clean(html:string){return DOMPurify.sanitize(html,{ALLOWED_TAGS:'a b i strong em u s strike h1 h2 h3 h4 h5 h6 p div br ul ol li pre code blockquote hr span mark table thead tbody tr td th label input figure'.split(' '),ALLOWED_ATTR:'style class href start colspan rowspan colwidth type checked disabled'.split(' '),ALLOW_DATA_ATTR:true})}
let toastTimer=0
export function toast(s:string){const box=document.getElementById('toast');if(!box)return;box.textContent=s;box.hidden=false;clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>box.hidden=true,2450)}
export function warning(s:string){const b=document.getElementById('warning');if(b){b.hidden=false;b.textContent=s}}
let pending=0,queued=0,prefsDirty=false,attachmentIngestions=0
const failedPreferenceFields=new Set<keyof typeof prefs>()
/** Prevent a backup/restore operation from overtaking an image still being
 * verified in the local optimizer worker. Editor drafts remain writable. */
export function beginAttachmentIngestion(){
 assertWrite();attachmentIngestions++;document.body?.setAttribute('data-attachment-busy','');let ended=false
 return ()=>{if(ended)return;ended=true;attachmentIngestions--;if(!attachmentIngestions)document.body?.removeAttribute('data-attachment-busy')}
}
const dirtyPositions=new Set<string>(),pendingDraftIds=new Set<string>(),manualLegacyDraftIds=new Set<string>()
export function markDraftPending(id:string){pendingDraftIds.add(id)}
export function markManualDraftPending(id:string){manualLegacyDraftIds.add(id);markDraftPending(id)}
export function markDraftSaved(id:string){pendingDraftIds.delete(id);manualLegacyDraftIds.delete(id);if(!unsaved()){const w=document.getElementById('warning');if(w)w.hidden=true}}
const recoverableEntries=new Map<string,Entry>(),recoverablePatches=new Map<string,Partial<Entry>>()
let queue:Promise<void>=Promise.resolve(),bodyWriteSerial=0
/** Surface persistence errors; callers may await or independently catch their operation. */
export const safe=(p:PromiseLike<unknown>)=>{pending++;return Promise.resolve(p).catch(e=>{warning('Local save failed. Keep this tab open and export a backup.');throw e}).finally(()=>pending--)}
function enqueue<T>(op:()=>Promise<T>):Promise<T>{
 bodyWriteSerial++;if(bodyBuilding||bodyBuildTimer)stopBodyIndex();queued++;const result=queue.then(op).finally(()=>{queued--;if(!unsaved()){const w=document.getElementById('warning');if(w)w.hidden=true}});queue=result.then(()=>{},()=>{});return result
}
function assertNoFailedWrites(){if(attachmentIngestions)throw Error('Wait for attachments to finish saving.');if(recoverableEntries.size||recoverablePatches.size||prefsDirty||failedPreferenceFields.size||dirtyPositions.size||pendingDraftIds.size)throw Error('A local edit is unsaved. Retry saving it or export a backup before changing files.')}
export async function flushWrites(){await queue;assertNoFailedWrites()}
export function unsaved(){return attachmentIngestions>0||pending>0||queued>0||prefsDirty||failedPreferenceFields.size||dirtyPositions.size>0||recoverableEntries.size>0||recoverablePatches.size>0||pendingDraftIds.size>0}
let locked=false,restoring=false
let releaseWorkspace:()=>void=()=>{},locking:Promise<void>|undefined
/** One pending acquisition per context; a second init must not release the first lock. */
export async function lockWorkspace(){
 if(locked)return
 if(locking)return locking
 if(!navigator.locks)throw Error('This browser cannot safely coordinate local writes. Please use a current browser.')
 locking=new Promise<void>((resolve,reject)=>{void navigator.locks.request('study-desktop-writer',{ifAvailable:true},async lock=>{
  if(!lock){reject(Error('Study Desktop is already open in another tab. Please close that tab and click Retry.'));return}
  locked=true;resolve();await new Promise<void>(done=>releaseWorkspace=done);locked=false
 }).catch(reject)})
 try{await locking}finally{locking=undefined}
}
/** Syncs the in-memory store DB handle and activeSelectionRaw with localStorage
 * before a lock-screen .dc restore or Drive pull invokes preparePortableImport. */
export function syncSelectionForRestore():void{
 const raw=selectionRaw(),selection=parseSelection(raw)
 if(db.name!==selection.active.name){db.close();db=createWorkspaceDb(selection.active.name)}
 activeSelectionRaw=raw
}
export function assertWrite(){
 if(!locked||restoring)throw Error('Workspace is not writable. Reload to open the selected data.')
 if(portableFreeze)throw Error('Backup is running right now. Please wait a moment before saving changes.')
 if(selectionRaw()!==activeSelectionRaw)throw Error('The active local library changed. Reload before saving.')
}
/** Freeze committed writers after the UI flushes editor drafts. All current
 * application mutations pass assertWrite and the exclusive workspace lock. */
export async function freezePortableSnapshot(){
 assertWrite();await flushWrites();assertWrite()
 if(unsaved()||document.querySelector('[data-attachment-busy]'))throw Error('Wait for all edits and attachments to finish before backing up.')
 const token=Symbol('portable snapshot'),expected=activeSelectionRaw,connection=db.backendDB()
 if(bodyBuilding||bodyBuildTimer)stopBodyIndex();portableFreeze=token
 const check=()=>{if(!locked||restoring||portableFreeze!==token||selectionRaw()!==expected||unsaved()||document.querySelector('[data-attachment-busy]'))throw Error('Workspace changed during backup. Existing data was not changed.')}
 const release=()=>{if(portableFreeze===token)portableFreeze=null}
 return {connection,expected,check,release}
}
 /** Hold the same exclusive freeze through comparison and atomic clear. */
export async function clearPortableExportSnapshot(expected:string|null,verify:(frozen:Awaited<ReturnType<typeof freezePortableSnapshot>>)=>Promise<boolean>,signal:AbortSignal){
 const frozen=await freezePortableSnapshot()
 try{
  if(frozen.expected!==expected||!await verify(frozen))throw Error('The workspace changed after export. Nothing was cleared; export a new backup.')
  signal.throwIfAborted();frozen.check()
  await (await import('../recovery/notes-recovery')).prepareRecoveryReplacement(frozen.expected,true);signal.throwIfAborted();frozen.check();restoring=true
  const emptyPreferences=withDestinationUi({...defaults,theme:prefs.theme,wall:prefs.wall==='Custom'?defaults.wall:prefs.wall},prefs)
  try{
   await db.transaction('rw',contentTables(),async()=>{for(const table of contentTables())await table.clear();await db.preferences.put(emptyPreferences)})
   items.clear();groups.clear();stickyNoteIndex.clear();clearTitles();progress.clear();positions.clear();textCache.clear();textUnits=0
   recoverableEntries.clear();recoverablePatches.clear();dirtyPositions.clear();pendingDraftIds.clear();manualLegacyDraftIds.clear();prefsDirty=false;failedPreferenceFields.clear();Object.assign(prefs,emptyPreferences)
  }catch(e){restoring=false;throw e}
  changed();window.dispatchEvent(new Event('study-library-replaced'))
 }finally{frozen.release()}
}
/** Optional cleanup only at a normal, already-authorized pointer commit.
 * Never prune a library with recovery data, nor guess when metadata is unreadable. */
async function missingRefsForSelection(frozen:Awaited<ReturnType<typeof freezePortableSnapshot>>,target:LibraryRef,signal?:AbortSignal){
 // Optional metadata cleanup must never keep the normal selection switch
 // frozen behind a slow enumeration, open, journal scan or absence probe.
 const budget=new AbortController()
 const cancel=()=>budget.abort(signal?.reason)
 const timer=setTimeout(()=>budget.abort(new DOMException('Compaction budget expired','AbortError')),1500)
 signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel()
 const check=()=>{signal?.throwIfAborted();frozen.check();budget.signal.throwIfAborted()}
 let stopRace:()=>void=()=>{}
 const expired=new Promise<never>((_,reject)=>{
  const abort=()=>reject(budget.signal.reason??new DOMException('Compaction cancelled','AbortError'))
  stopRace=()=>budget.signal.removeEventListener('abort',abort)
  budget.signal.addEventListener('abort',abort,{once:true});if(budget.signal.aborted)abort()
 })
 try{
  // Even a browser API that never settles cannot extend the optional budget.
  // The late work is read-only and its signal/check prevents continuation.
  const work=async()=>{
   const missing=await definitelyMissingRetainedRefs(frozen.expected,target,check,budget.signal)
   check();if(!missing.size)return undefined
   const protectedNames=await (await import('../recovery/notes-recovery')).recoveryProtectedLibraryNames(check,budget.signal)
   check();for(const name of protectedNames)missing.delete(name)
   return missing
  }
  return await Promise.race([work(),expired])
 }catch{return undefined}
 finally{clearTimeout(timer);stopRace();signal?.removeEventListener('abort',cancel);budget.abort()}
}

/** Stage has already verified every frame/schema/relationship and read back
 * stored bytes. Atomic single-pointer commit; never clear the old active DB. */
export async function activatePortableStage(stage:IdbSdeskStage,signal?:AbortSignal){
 const frozen=await freezePortableSnapshot()
 try{
  const target=stage.verifiedRef()
  await inspectExistingLibrary(target.name,target)
  signal?.throwIfAborted();frozen.check()
  await (await import('../recovery/notes-recovery')).prepareRecoveryReplacement(frozen.expected,false);signal?.throwIfAborted();frozen.check()
  // Retain before pointer write, so a navigation/exception cannot trigger stage
  // cleanup that deletes a library that may already be selected.
  const missing=await missingRefsForSelection(frozen,target,signal)
  frozen.check();signal?.throwIfAborted()
  const device=await db.preferences.get('prefs')
  if(!device)throw Error('Current device settings are unavailable. Existing data was not changed.')
  frozen.check();signal?.throwIfAborted()
  await stage.applyDestinationUi(allowedPrefs(device),frozen.check,signal)
  frozen.check();signal?.throwIfAborted()
  const retained=stage.retainForActivation()
  frozen.check();signal?.throwIfAborted()
  const selected=switchSelection(frozen.expected,retained,undefined,missing)
  restoring=true
  return selected
 }finally{frozen.release()}
}
/** Switch back to an explicit, verified retained library. The current library
 * is retained as well, giving the user a reversible selection change. */
export async function openRetainedLibrary(name:string,signal?:AbortSignal){
 const frozen=await freezePortableSnapshot()
 try{
  const candidates=await discoverRetainedLibraries(),target=candidates.find(r=>r.name===name)
  if(!target)throw Error('This retained library could not be verified.')
  await inspectExistingLibrary(name,target)
  signal?.throwIfAborted();frozen.check()
  await (await import('../recovery/notes-recovery')).prepareRecoveryReplacement(frozen.expected,false);signal?.throwIfAborted();frozen.check()
  const missing=await missingRefsForSelection(frozen,target,signal)
  frozen.check();signal?.throwIfAborted()
  const selected=switchSelection(frozen.expected,target,candidates,missing)
  restoring=true;return selected
 }finally{frozen.release()}
}
/** Explicitly confirmed removal of one verified inactive library. The caller
 * supplies the exact selection observed at confirmation, not a newly resolved
 * name. Preserve the active pointer byte-for-byte: a retained metadata ref for
 * a missing DB is harmless and discovery never recreates it. */
export async function deleteRetainedLibrary(target:LibraryRef,expectedSelectionRaw:string|null,onBlocked?:()=>void){
 const name=target?.name,transcript=target?.transcript
 if(!((name===DEFAULT_LIBRARY&&transcript===null)||(isPortableName(name)&&typeof transcript==='string'&&/^[0-9a-f]{64}$/.test(transcript))))throw Error('Invalid retained library identity. Nothing was deleted.')
 if(selectionRaw()!==expectedSelectionRaw||activeSelectionRaw!==expectedSelectionRaw)throw Error('Library selection changed. Review the retained library again.')
 const frozen=await freezePortableSnapshot()
 try{
  const selected=parseSelection(frozen.expected),expected=selected.retained.find(r=>r.name===name)
  const check=()=>{
   frozen.check()
   if(frozen.expected!==expectedSelectionRaw||selected.active.name!==frozen.connection.name||name===selected.active.name||name===db.name)throw Error('The active library cannot be deleted. Nothing was deleted.')
   if(expected&&expected.transcript!==transcript)throw Error('Retained library identity changed. Review it again.')
  }
  check()
  await inspectExistingLibrary(name,{name,transcript},true)
  check()
  await (await import('../recovery/notes-recovery')).guardRetainedLibraryDeletion(name,check,async()=>{
   // Reverify after the asynchronous recovery fence, immediately before
   // issuance. IDB deleteDatabase cannot be cancelled once queued; onblocked
   // must not reject/release the writer lock while deletion remains pending.
   await inspectExistingLibrary(name,{name,transcript},true)
   check()
   await new Promise<void>((resolve,reject)=>{
    const request=indexedDB.deleteDatabase(name)
    request.onsuccess=()=>resolve()
    request.onerror=()=>reject(request.error??Error('Retained library deletion failed.'))
    request.onblocked=()=>{try{onBlocked?.()}catch{/* UI feedback cannot cancel the native request */}}
   })
  })
 }finally{frozen.release()}
}
/** Startup recovery is explicit, including malformed pointer repair. When
 * startup could not select data, do not silently switch or create empty DBs. */
export async function deleteRetainedLibraryAtStartup(target:LibraryRef,onBlocked?:()=>void){
 const name=target?.name,transcript=target?.transcript
 if(!((name===DEFAULT_LIBRARY&&transcript===null)||(isPortableName(name)&&typeof transcript==='string'&&/^[0-9a-f]{64}$/.test(transcript))))throw Error('Invalid workspace identity. Nothing was deleted.')
 if(portableFreeze||restoring||db.isOpen())throw Error('Startup delete is unavailable while an active workspace is open.')
 await lockWorkspace()
 try{
  const expected=selectionRaw()
  let activeName:string|null=null
  try{activeName=parseSelection(expected).active.name}catch{activeName=null}
  if(activeName&&name===activeName)throw Error('Your active workspace cannot be deleted. Nothing was deleted.')
  const check=()=>{
   if(selectionRaw()!==expected||db.isOpen())throw Error('Workspace state changed. Please retry.')
   if(activeName&&name===activeName)throw Error('Your active workspace cannot be deleted. Nothing was deleted.')
  }
  check()
  await inspectExistingLibrary(name,{name,transcript},true)
  check()
  await (await import('../recovery/notes-recovery')).guardRetainedLibraryDeletion(name,check,async()=>{
   await inspectExistingLibrary(name,{name,transcript},true)
   check()
   await new Promise<void>((resolve,reject)=>{
    const request=indexedDB.deleteDatabase(name)
    request.onsuccess=()=>resolve()
    request.onerror=()=>reject(request.error??Error('Could not delete the saved workspace.'))
    request.onblocked=()=>{try{onBlocked?.()}catch{}}
   })
  })
 }finally{releaseWorkspace?.()}
}
export async function recoverLibraryAtStartup(name:string){
 if(portableFreeze||restoring||db.isOpen())throw Error('Startup recovery is not available while an active workspace is open.')
 await lockWorkspace()
 if(portableFreeze||restoring||db.isOpen())throw Error('Startup recovery is not available while an active workspace is open.')
 try{
  const expected=selectionRaw(),candidates=await discoverRetainedLibraries(),target=candidates.find(r=>r.name===name)
  if(!target)throw Error('This retained library could not be verified.')
  await inspectExistingLibrary(name,target)
  await (await import('../recovery/notes-recovery')).prepareRecoveryReplacement(expected,false)
  const selected=switchSelection(expected,target,candidates)
  restoring=true;return selected
 }catch(e){releaseWorkspace();throw e}
}
export type StudyChange={kind:'entries'|'progress',parents:string[],ids:string[],structure:boolean,linkedNotes?:string[]}
let queryRevision=0
export const changed=(detail?:StudyChange)=>{if(!detail||detail.kind==='entries'){queryRevision++;if(!detail)stopBodyIndex();else if(bodyReady){for(const id of detail.ids)bodyDirty.add(id);if(bodyDirty.size>256)stopBodyIndex()}}return window.dispatchEvent(detail?new CustomEvent('study-change',{detail}):new Event('study-change'))}
function affectedLinkNotes(x:Entry|undefined,out:Set<string>){if(!x)return;const target=stickyLinkedNoteId(x);if(target)out.add(target);if(stickyNoteIndex.has(x.id))out.add(x.id)}
function entryChange(entries:readonly Entry[]):StudyChange{
 const parents=new Set<string>(),related=new Set<string>();let structure=false
 for(const x of entries){const old=get(x.id);parents.add(x.parentId);if(old)parents.add(old.parentId)
  affectedLinkNotes(old,related);affectedLinkNotes(x,related)
  // A folder/collection Trash or restore changes visibility of descendant
  // notes and sticky cards even though their own rows are unchanged.
  if(stickyNoteIndex.size&&old&&old.trash!==x.trash)for(const id of tree([x.id]))affectedLinkNotes(get(id),related)
  if(!old||old.parentId!==x.parentId||old.type!==x.type||old.order!==x.order||old.trash!==x.trash)structure=true}
 return {kind:'entries',parents:[...parents],ids:entries.map(x=>x.id),structure,...(related.size?{linkedNotes:[...related]}:{})}
}
export async function saveAsset(asset:Asset){assertWrite();if(!asset||!validId(asset.id)||typeof asset.name!=='string'||!(asset.blob instanceof Blob))throw Error('Invalid attachment.');const snapshot={...asset};await enqueue(async()=>{await safe(db.assets.add(snapshot))})}
/** New uploads only. The exclusive workspace lock and mutation queue serialize
 * candidate lookup + add; no transaction is held across async crypto reads.
 * Existing/malicious imported IDs are never overwritten or merged by hash alone.
 */
export async function saveUploadedAsset(name:string,blob:Blob,deduplicateRaster=false):Promise<string>{
 assertWrite()
 if(typeof name!=='string'||!(blob instanceof Blob))throw Error('Invalid attachment.')
 return enqueue(async()=>{
  assertWrite()
  const candidate=deduplicateRaster?await rasterIdentity(name,blob):null
  assertWrite()
  if(candidate){
   const existing=await db.assets.get(candidate)
   if(existing){
    if(await exactStoredRaster(name,blob,existing)){assertWrite();return existing.id}
    // Imported/malicious ID or a genuine collision: retain both originals.
   }else{assertWrite();await safe(db.assets.add({id:candidate,name,blob}));return candidate}
  }
  // Existing user/library content is never overwritten. UUID fallback keeps
  // separate filenames, oversized inputs, unsupported crypto and collisions.
  let id=uid()
  while(await db.assets.get(id))id=uid()
  assertWrite();await safe(db.assets.add({id,name,blob}));return id
 })
}


// Bounded on-demand text cache only. Never build a global trigram index at startup.
const decoder=document.createElement('textarea')
function decodeSearchText(text:string){if(!/[&<\r\n\0]/.test(text))return text;decoder.innerHTML=text;return decoder.value}
function content(x:Entry){return projectSearchTexts(x,decodeSearchText)}
const textCache=new Map<string,{entry:Entry,text:SearchProjections,units:number}>()
let textUnits=0
const textLimit=512*1024
function index(x:Entry,_remove=false){const prior=textCache.get(x.id);if(prior){textUnits-=prior.units;textCache.delete(x.id)}}
export function match(x:Entry,q:string){
 const query=norm(q),visibleQuery=visibleSearchQuery(query),prior=textCache.get(x.id)
 if(prior?.entry===x){textCache.delete(x.id);textCache.set(x.id,prior);return searchProjectionIncludes(prior.text,query,visibleQuery)}
 index(x);const text=content(x),units=searchProjectionSize(text)
 if(units<=64*1024){
  while(textCache.size>=128||textUnits+units>textLimit){const first=textCache.keys().next().value as string|undefined;if(first===undefined)break;const old=textCache.get(first)!;textUnits-=old.units;textCache.delete(first)}
  textCache.set(x.id,{entry:x,text,units});textUnits+=units
 }
 return searchProjectionIncludes(text,query,visibleQuery)
}
/** Compatibility helper for existing callers/tests; interactive Spotlight uses a bounded async cursor. */
/** Per-search bounded parent visibility memo. Never decode hidden content ahead
 * of Trash checks; one invocation cannot reuse stale ancestry from another. */
function searchVisibleMemo(){const parents=new Map<string,boolean>();return (entry:Entry)=>{if(entry.trash)return false;let hidden=parents.get(entry.parentId);if(hidden===undefined){hidden=trashed(entry.parentId);if(parents.size>=128)parents.delete(parents.keys().next().value!);parents.set(entry.parentId,hidden)}return !hidden}}
export function find(query:string,limit=100){const q=norm(query),out:Entry[]=[],visible=searchVisibleMemo();for(const x of items.values()){if(visible(x)&&match(x,q)){out.push(x);if(out.length>=limit)break}}return out}
export type SearchCursor={query:string,last:string,revision:number}
export type SearchPage={rows:Entry[],next:SearchCursor|null,scanned:number}
/** Show bounded exact-title hits before the full durable cursor scan finishes.
 * Verify candidate metadata against durable storage; no draft or body data in the preview. */
export async function searchTitlePreview(query:string,signal?:AbortSignal):Promise<Entry[]>{
 const q=norm(query),revision=queryRevision,selected=db,expected=activeSelectionRaw
 const aborted=()=>new DOMException('Search cancelled','AbortError')
 const check=()=>{if(signal?.aborted||restoring||db!==selected||selectionRaw()!==expected||queryRevision!==revision)throw aborted()}
 check();if(!q)return []
 const ids:string[]=[],seen=new Set<string>()
 for(const pool of [titleExact.get(q),titleTokenExact.get(q)]){if(!pool)continue;let scanned=0,start=performance.now()
  for(const id of pool){if(++scanned>256||ids.length===20)break;if(!seen.has(id)&&!trashed(id)&&get(id)){seen.add(id);ids.push(id)}if(scanned%32===0||performance.now()-start>=4){await new Promise(r=>setTimeout(r,0));check();start=performance.now()}}
  if(ids.length===20)break
 }
 if(!ids.length)return []
 const durable=await selected.entries.bulkGet(ids);check()
 const out:Entry[]=[]
 for(const x of durable){if(!x)continue;const current=get(x.id);if(!current||current.name!==x.name||current.type!==x.type||current.parentId!==x.parentId||current.trash!==x.trash||x.trash||trashed(x.id)||!(titleKeys(x).includes(q)||titleTokenKeys(x).includes(q)))continue;const {html:_,answer:__,trick:___,...summary}=x;out.push(summary)}
 return out
}
async function searchCommittedPageCursor(query:string,after:SearchCursor|null,limit=50,budget=96,signal?:AbortSignal):Promise<SearchPage>{
 const q=norm(query),visibleQuery=visibleSearchQuery(q)
 if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(budget)||budget<1||budget>256)throw Error('Invalid search page')
 const revision=queryRevision,visible=searchVisibleMemo()
 if(after&&(after.query!==q||after.revision!==revision||typeof after.last!=='string'))throw Error('Search continuation changed')
 const aborted=()=>new DOMException('Search cancelled','AbortError')
 if(signal?.aborted||restoring)throw aborted()
 if(!q)return {rows:[],next:null,scanned:0}
 const selected=db,connection=selected.backendDB(),expected=activeSelectionRaw
 const selectionMatches=()=>{try{return selectionRaw()===expected}catch{return false}}
 if(!selectionMatches())throw aborted()
 return new Promise((resolve,reject)=>{
  const tx=connection.transaction('entries','readonly'),rows:Entry[]=[];let last=after?.last??'',scanned=0,next:SearchCursor|null=null,failure:unknown
  const clean=()=>signal?.removeEventListener('abort',cancel)
  const cancel=()=>{failure=aborted();try{tx.abort()}catch{clean();reject(failure)}}
  tx.onabort=()=>{clean();reject(failure??tx.error??aborted())}
  tx.onerror=()=>{failure??=tx.error}
  tx.oncomplete=()=>{clean();if(failure||signal?.aborted||db!==selected||!selectionMatches()||restoring||queryRevision!==revision)reject(failure??aborted());else resolve({rows,next,scanned})}
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted){cancel();return}
  const request=tx.objectStore('entries').openCursor(after?IDBKeyRange.lowerBound(after.last,true):null)
  request.onerror=()=>{failure=request.error}
  request.onsuccess=()=>{
   if(signal?.aborted||db!==selected||!selectionMatches()||restoring||queryRevision!==revision){cancel();return}
   const cursor=request.result;if(!cursor)return
   if(rows.length===limit||scanned===budget){next={query:q,last,revision};return}
   const entry=cursor.value as Entry;scanned++;last=entry.id
   // The compatibility bridge still fully hydrates current-generation metadata.
   // Refuse inconsistent/unloaded data; never treat absent metadata as visible.
   const committed=get(entry.id)
   if(!committed){failure=Error('Workspace changed during search. Try again.');try{tx.abort()}catch{reject(failure)}return}
   try{if(!entry.trash&&visible(committed)&&searchProjectionIncludes(content(entry),q,visibleQuery)){
    const {html:_,answer:__,trick:___,...summary}=entry;rows.push(summary)
   }
   cursor.continue()}catch(e){failure=e;try{tx.abort()}catch{reject(e)}}
  }
 })
}
/** Native bounded getAll pages: two IDB requests per small batch rather than
 * one cursor callback per row, preserve strict continuation and durable values. */
export async function searchCommittedPage(query:string,after:SearchCursor|null,limit=50,budget=96,signal?:AbortSignal):Promise<SearchPage>{
 if(typeof IDBObjectStore==='undefined'||typeof IDBObjectStore.prototype.getAllKeys!=='function'||typeof IDBObjectStore.prototype.getAll!=='function')return searchCommittedPageCursor(query,after,limit,budget,signal)
 const q=norm(query),visibleQuery=visibleSearchQuery(q)
 if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(budget)||budget<1||budget>256)throw Error('Invalid search page')
 const revision=queryRevision
 if(after&&(after.query!==q||after.revision!==revision||typeof after.last!=='string'))throw Error('Search continuation changed')
 const aborted=()=>new DOMException('Search cancelled','AbortError')
 if(signal?.aborted||restoring)throw aborted()
 if(!q)return {rows:[],next:null,scanned:0}
 const selected=db,connection=selected.backendDB(),expected=activeSelectionRaw
 const selectionMatches=()=>{try{return selectionRaw()===expected}catch{return false}}
 // Active-library selection is a synchronous localStorage read. Retain the
 // durable scope fence at every asynchronous boundary and before returning,
 // but check only in-memory cancellation/revision state within a row slice.
 // Every legitimate library switch increments its persistent generation.
 const check=(verifySelection=true)=>{if(signal?.aborted||db!==selected||restoring||queryRevision!==revision||(verifySelection&&!selectionMatches()))throw aborted()}
 check()
 const rows:Entry[]=[],visible=searchVisibleMemo()
 const units=(x:Entry)=>{let sum=128;for(const k in x){const v=x[k as keyof Entry];if(typeof v==='string')sum+=v.length;else if(v!==null&&typeof v==='object')return Infinity}return sum}
 let last=after?.last,scanned=0,more=false
 const batch=(from:string|undefined,max:number)=>new Promise<{values:Entry[],more:boolean}>((resolve,reject)=>{
  const tx=connection.transaction('entries','readonly'),object=tx.objectStore('entries'),range=from===undefined?null:IDBKeyRange.lowerBound(from,true)
  let result:{values:Entry[],more:boolean}|undefined,failure:unknown
  const clean=()=>signal?.removeEventListener('abort',cancel)
  const fail=(e:unknown)=>{failure=e;try{tx.abort()}catch{clean();reject(e)}}
  const cancel=()=>fail(aborted())
  tx.onabort=()=>{clean();reject(failure??tx.error??aborted())};tx.onerror=()=>{failure??=tx.error}
  tx.oncomplete=()=>{clean();try{check();if(failure||!result)throw failure??Error('Search read failed');resolve(result)}catch(e){reject(e)}}
  signal?.addEventListener('abort',cancel,{once:true})
  try{check();const keyRequest=object.getAllKeys(range,max+1);keyRequest.onerror=()=>{failure=keyRequest.error}
   keyRequest.onsuccess=()=>{try{check();const keys=keyRequest.result;if(!keys.length){result={values:[],more:false};return}
    let count=0,total=0
    for(let i=0;i<Math.min(max,keys.length);i++){const key=keys[i],known=typeof key==='string'?get(key):undefined,u=known?units(known):Infinity;if(count&&total+u>128*1024)break;total+=u;count++;if(total>128*1024)break}
    const request=object.getAll(range,count);request.onerror=()=>{failure=request.error}
    request.onsuccess=()=>{try{check();const values=request.result as Entry[];if(values.length!==count||values.some((x,i)=>x.id!==keys[i]))throw Error('Workspace changed during search. Try again.');result={values,more:keys.length>count}}catch(e){fail(e)}}
   }catch(e){fail(e)}}
  }catch(e){fail(e)}
 })
 while(scanned<budget&&rows.length<limit){check();const page=await batch(last,Math.min(256,budget-scanned));check();if(!page.values.length){more=false;break}
  let processed=0,start=performance.now()
  for(const entry of page.values){check(false);const committed=get(entry.id);if(!committed)throw Error('Workspace changed during search. Try again.')
   scanned++;processed++;last=entry.id
   if(!entry.trash&&visible(committed)&&searchProjectionIncludes(content(entry),q,visibleQuery)){const {html:_,answer:__,trick:___,...summary}=entry;rows.push(summary)}
   if(scanned===budget||rows.length===limit)break
   if(processed<page.values.length&&performance.now()-start>=4){await new Promise(r=>setTimeout(r,0));check();start=performance.now()}
  }
  more=processed<page.values.length||page.more;if(!more)break
 }
 check();return {rows,next:more&&last!==undefined?{query:q,last,revision}:null,scanned}
}
/** Session-only optional body accelerator. The existing cursor is always the fallback; no derived bytes are stored in library or backup. */
type BodyReady={workspace:WorkspaceDb,scope:string|null,version:number}
// One bounded continuation list (<=2048 IDs); never reuse it for a new
// search or after a revision, write, worker, or library change.
type BodyContinuation={ready:BodyReady,query:string,revision:number,serial:number,cursor:SearchCursor,last:string,ids:string[]}
let bodyContinuation:BodyContinuation|undefined
let bodyReady:BodyReady|undefined,bodyBuildTimer=0,bodyBuilding:symbol|undefined,bodyFailedRevision=-1
const bodyDirty=new Set<string>()
function stopBodyIndex(){clearTimeout(bodyBuildTimer);bodyBuildTimer=0;bodyReady=undefined;bodyContinuation=undefined;bodyBuilding=undefined;bodyDirty.clear();dropBodyWorker()}
function bodyIdle(){try{return locked&&!restoring&&!portableFreeze&&!queued&&!pending&&selectionRaw()===activeSelectionRaw}catch{return false}}
function bodyBuildAllowed(){try{return typeof Worker==='function'&&bodyIndexCapabilityAllows(items.size,(navigator as Navigator & {deviceMemory?:number}).deviceMemory,navigator.hardwareConcurrency,document.visibilityState==='visible')}catch{return false}}
function scheduleBodyIndex(){
 if(bodyBuildTimer||bodyBuilding||bodyFailedRevision===queryRevision||!bodyBuildAllowed()||!bodyIdle())return
 bodyBuildTimer=window.setTimeout(async()=>{
  bodyBuildTimer=0;if(!bodyIdle()||!bodyBuildAllowed())return
  const workspace=db,scope=activeSelectionRaw,revision=queryRevision,serial=bodyWriteSerial,version=bodyWorkerVersion()
  const job=Symbol('body build');bodyBuilding=job
  const result=await buildBodyWorker(workspace.name,items.size)
  if(bodyBuilding!==job)return
  bodyBuilding=undefined
  if(bodyWorkerVersion()!==version||!result||!bodyIdle()||db!==workspace||activeSelectionRaw!==scope||queryRevision!==revision||bodyWriteSerial!==serial||!bodyBuildAllowed()){bodyFailedRevision=revision;stopBodyIndex();return}
  bodyDirty.clear();bodyReady={workspace,scope,version}
 },1800)
}
window.addEventListener('pagehide',stopBodyIndex)
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible'&&(bodyBuilding||bodyBuildTimer))stopBodyIndex()})
window.addEventListener('study-library-replaced',stopBodyIndex)
window.addEventListener('storage',()=>{try{if(selectionRaw()!==activeSelectionRaw)stopBodyIndex()}catch{stopBodyIndex()}})
/** Same durable ID-key order and exact search predicate as normal pager. */
export async function searchSelectiveCommittedPage(query:string,after:SearchCursor|null,limit=50,budget=96,signal?:AbortSignal,beforeFallback?:()=>Promise<void>,fallbackBudget=budget):Promise<SearchPage>{
 // Spotlight may preflight a ready selective index immediately after title
 // preview. Keep its existing debounce before any full durable cursor scan.
 const fallback=async()=>{if(!signal?.aborted&&beforeFallback)await beforeFallback();return searchCommittedPage(query,after,limit,Number.isSafeInteger(budget)&&budget>=1&&budget<=256?fallbackBudget:budget,signal)}
 const q=norm(query),visibleQuery=visibleSearchQuery(q)
 if(q.length<3||q.length>4096||!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(budget)||budget<1||budget>256)return fallback()
 if(!bodyReady||bodyReady.version!==bodyWorkerVersion()){if(bodyReady)stopBodyIndex();scheduleBodyIndex();return fallback()}
 if(!bodyIdle()||signal?.aborted)return fallback()
 const ready=bodyReady,revision=queryRevision,serial=bodyWriteSerial
 if(after&&(after.query!==q||after.revision!==revision||typeof after.last!=='string'))return fallback()
 const valid=()=>!signal?.aborted&&bodyIdle()&&bodyReady===ready&&ready.version===bodyWorkerVersion()&&db===ready.workspace&&activeSelectionRaw===ready.scope&&queryRevision===revision&&serial===bodyWriteSerial
 try{
  // Consume a preceding selective page's bounded candidate IDs only on
  // its exact cursor. Avoid decoding/sorting/IPC of the same candidate set
  // for every page, while preserving all durable per-row verification.
  const cached=bodyContinuation;bodyContinuation=undefined
  const reuse=after&&cached&&cached.ready===ready&&cached.query===q&&cached.revision===revision&&cached.serial===serial&&cached.cursor===after&&cached.last===after.last
  const ids=reuse?cached.ids:await queryBodyWorker(q,[...bodyDirty],signal);if(!ids||!valid())return fallback()
  const candidates=ids.filter(id=>after===null||id>after.last)
  const rows:Entry[]=[],visible=searchVisibleMemo();let scanned=0,last=after?.last
  const units=(x:Entry)=>{let sum=128;for(const k in x){const v=x[k as keyof Entry];if(typeof v==='string')sum+=v.length;else if(v!==null&&typeof v==='object')return Infinity}return sum}
  while(scanned<candidates.length&&scanned<budget&&rows.length<limit){
   if(!valid())return fallback()
   let total=0,end=scanned
   while(end<Math.min(candidates.length,scanned+32,budget)){const known=get(candidates[end]),u=known?units(known):0;if(end>scanned&&total+u>128*1024)break;total+=u;end++;if(total>128*1024)break}
   const ids=candidates.slice(scanned,end),values=await ready.workspace.entries.bulkGet(ids);if(!valid())return fallback()
   let start=performance.now()
   for(let i=0;i<ids.length;i++){
    const id=ids[i],entry=values[i],committed=get(id)
    if(!valid())return fallback()
    if(!entry){if(committed||!bodyDirty.has(id))return fallback()}
    else{if(!committed||entry.id!==id||entry.parentId!==committed.parentId||entry.trash!==committed.trash)return fallback()
     if(!entry.trash&&visible(committed)&&searchProjectionIncludes(content(entry),q,visibleQuery)){const {html:_,answer:__,trick:___,...summary}=entry;rows.push(summary)}
    }
    scanned++;last=id;if(rows.length===limit||scanned===budget)break
    if(performance.now()-start>=4){await new Promise(r=>setTimeout(r,0));if(!valid())return fallback();start=performance.now()}
   }
  }
  if(!valid())return fallback()
  const next=scanned<candidates.length&&last!==undefined?{query:q,last,revision}:null
  if(next)bodyContinuation={ready,query:q,revision,serial,cursor:next,last:next.last,ids}
  return {rows,next,scanned}
 }catch{return fallback()}
}

/** Preserve complete synchronous maps until all UI callers are migrated, but
 * avoid the additional full-array allocation of entries/progress/positions. */
async function hydratePages<T extends {id:string}>(table:Table<T,string>,accept:(value:T)=>void){
 let after:string|undefined,sliceStart=performance.now()
 for(;;){
  const page:T[]=await (after===undefined?table.orderBy('id'):table.where('id').above(after)).limit(128).toArray()
  for(const value of page)accept(value)
  if(page.length<128)return
  after=page[page.length-1].id
  if(performance.now()-sliceStart>=8){await new Promise(resolve=>setTimeout(resolve,0));sliceStart=performance.now()}
 }
}
function add(x:Entry){const old=get(x.id);if(!old||old.name!==x.name||old.type!==x.type)addTitle(x);if(stickyLinkedNoteId(old)!==stickyLinkedNoteId(x)){removeStickyIndex(old);addStickyIndex(x)}if(old&&old.parentId!==x.parentId)groups.get(old.parentId)?.delete(x.id)
 items.set(x.id,x);if(!groups.has(x.parentId))groups.set(x.parentId,new Set());groups.get(x.parentId)!.add(x.id)}
const validId=(value:unknown):value is string=>typeof value==='string'&&/^[\w-]{1,100}$/.test(value)
const stringFields=['answer','html','trick','label','symbol','color','view','sort','session','mode'] as const
function validEntryShape(x:Entry){
 return !!x&&validId(x.id)&&typeof x.parentId==='string'&&typeof x.name==='string'&&types.includes(x.type)&&Number.isFinite(x.updated)&&Number.isFinite(x.order)&&
  stringFields.every(k=>x[k]===undefined||typeof x[k]==='string')&&
  (x.slot===undefined||Number.isSafeInteger(x.slot)&&x.slot>=0)&&(x.trash===undefined||Number.isFinite(x.trash)&&x.trash>0)&&(x.star===undefined||typeof x.star==='boolean')
}
function sanitizeEntry(x:Entry):Entry{
 if(!validEntryShape(x))throw Error('Invalid study entry.')
 // An equal value in the hydrated map is not sanitizer provenance. Old local
 // libraries may contain HTML from a previous sanitizer policy. Preserve the
 // whole-record write boundary even for metadata-only saves.
 const y={...x};if(y.html!==undefined)y.html=clean(y.html);return y
}
function validateUpdates(a:Entry[]){
 const next=new Map(a.map(x=>[x.id,x]))
 if(a.length!==next.size)throw Error('Duplicate entry in this update.')
 const lookup=(id:string)=>next.get(id)||get(id),visited=new Set<string>()
 for(const x of a){
  if(!validEntryShape(x))throw Error('Invalid study entry.')
  if(x.trash&&!get(x.id)?.trash&&(pendingDraftIds.has(x.id)||(pendingDraftIds.size>0&&tree([x.id]).some(id=>pendingDraftIds.has(id)))))throw Error('Save the open draft before moving this note to Trash.')
  const parent=lookup(x.parentId)
  if(!allowedParent(x,parent,x.parentId===''))throw Error('Invalid destination.')
  if(get(x.id)&&get(x.id)!.type!==x.type)throw Error('An entry type cannot be changed.')
  const seen=new Set<string>();let id=x.id
  while(id&&!visited.has(id)){const y=lookup(id);if(seen.has(id)||!y)throw Error('A folder cannot contain itself.');seen.add(id);id=y.parentId}for(const k of seen)visited.add(k)
 }
}
class MissingAssetError extends Error {}
class DurableMetadataConflict extends Error {}
const durableConflict=()=>new DurableMetadataConflict('This item or destination changed while saving. Nothing was changed. Save other drafts and reopen Study Desktop before retrying.')
function sameDurableEntry(a:Entry|undefined,b:Entry|undefined){return !a||!b?a===b:[...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>Object.is(a[k as keyof Entry],b[k as keyof Entry]))}
/** A queued in-memory snapshot is not proof of the durable record. Check every
 * affected row in bounded batches in the same transaction as the write. */
async function assertDurableRows(expected:ReadonlyMap<string,Entry|undefined>){
 const ids=[...expected.keys()]
 for(let offset=0;offset<ids.length;offset+=128){const batch=ids.slice(offset,offset+128),rows=await db.entries.bulkGet(batch);if(batch.some((id,i)=>!sameDurableEntry(rows[i],expected.get(id))))throw durableConflict()}
}
/** Hierarchy decisions depend on live parent identity, type, and Trash
 * markers. A historical orphan may be explicitly restored elsewhere only
 * when the missing ancestor is missing both durably and locally. */
async function assertDurableAncestorPath(start:string,allowMissing=false){
 let at=start;const seen=new Set<string>()
 while(at){if(seen.has(at))throw durableConflict();seen.add(at)
  const saved=await db.entries.get(at),known=get(at)
  if(!saved&&!known&&allowMissing)return
  if(!saved||!known||saved.parentId!==known.parentId||saved.type!==known.type||saved.trash!==known.trash)throw durableConflict()
  at=saved.parentId
 }
}
/** Compare the live destination name namespace, not unrelated content. */
async function assertDurableSiblingNames(parent:string){
 const cached=new Map(kids(parent).map(x=>[x.id,x]));let count=0
 await db.entries.where('parentId').equals(parent).filter(x=>!x.trash).each(x=>{count++;const old=cached.get(x.id);if(!old||old.name!==x.name||old.type!==x.type||old.parentId!==x.parentId)throw durableConflict()})
 if(count!==cached.size)throw durableConflict()
}
/** Validate newly referenced BLOBs in the same transaction as the entry write.
 * Existing broken historical refs may be removed/repaired; a new ref may never be dangling. */
async function validateNewAssetRefs(a:Entry[]){
 const ids=new Set<string>()
 for(const x of a){const prior=get(x.id);if(prior?.html===x.html)continue;const existing=new Set(assetRefs(prior?.html||''));for(const id of assetRefs(x.html||''))if(!existing.has(id))ids.add(id)}
 if(!ids.size)return
 const keys=[...ids],found=await db.assets.bulkGet(keys)
 if(found.some(a=>!a))throw new MissingAssetError('Attachment unavailable. Remove the missing attachment or insert its file again. Nothing was saved.')
}
/** A whole-record retry must preserve prior failed fields, applying only the new
 * caller's deliberate differences against the committed record. */
function mergeFullRetry(snapshot:Entry,base:Entry|undefined):Entry{
 const failed=recoverableEntries.get(snapshot.id),fields=recoverablePatches.get(snapshot.id)
 if(!failed&&!fields)return snapshot
 const next={...(failed||base||snapshot),...fields} as Entry
 for(const key of new Set([...Object.keys(base||{}),...Object.keys(snapshot)]) as Set<keyof Entry>){
  if(!base||!Object.is(snapshot[key],base[key]))Object.assign(next,{[key]:snapshot[key]})
 }
 return next
}
/** A Finder creation must never replace an existing row or commit beneath a
 * stale parent. The dialog stays open on conflict, with its proposed name. */
export function createFinderEntry(entry:Entry){
 assertWrite()
 const row=sanitizeEntry(entry)
 if(row.type!=='folder'&&row.type!=='tracker'&&!isCollection(row.type)||row.trash||row.html)throw Error('Choose a new folder or collection.')
 return enqueue(async()=>{
  assertWrite()
  if(get(row.id)||trashed(row.parentId))throw durableConflict()
  validateUpdates([row])
  await safe(db.transaction('rw',db.entries,async()=>{
   await assertDurableAncestorPath(row.parentId)
   const conflict=await db.entries.where('parentId').equals(row.parentId)
    .filter(other=>!other.trash&&collectionNamesConflict(row,other)).first()
   if(conflict)throw Error('This name is already used here. Choose another name.')
   assertWrite()
   await db.entries.add(row)
  }))
  const detail=entryChange([row]);add(row);index(row);changed(detail);trackVersionAsync(row,'created')
  return row
 })
}
export function put(...a:Entry[]){
 assertWrite();const snapshots=a.map(sanitizeEntry),base=new Map(snapshots.map(x=>[x.id,get(x.id)]))
 return enqueue(async()=>{
  // Bulk writes are whole-record snapshots. Reject if an earlier queued write
  // changed an item; callers can retry from the newest committed entry.
  for(const x of snapshots)if(get(x.id)!==base.get(x.id))throw Error('This item changed while saving. Retry using the latest item.')
  const merged=snapshots.map(x=>mergeFullRetry(x,base.get(x.id)))
  validateUpdates(merged)
  try{await safe(db.transaction('rw',[db.entries,db.assets],async()=>{await assertDurableRows(base);await validateNewAssetRefs(merged);await db.entries.bulkPut(merged)}))}
  catch(e){if(!(e instanceof MissingAssetError)&&!(e instanceof DurableMetadataConflict))for(const x of merged){recoverableEntries.set(x.id,x);recoverablePatches.delete(x.id)}throw e}
  const detail=entryChange(merged);for(const x of merged){add(x);index(x);recoverableEntries.delete(x.id);recoverablePatches.delete(x.id);trackVersionAsync(x,base.get(x.id)?'updated':'created')}
  changed(detail)
 })
}
/** Explicit-save collection item API. Staged assets are memory-only until this
 * transaction; discard unreferenced ones by releasing caller-owned references.
 * The caller must retain its draft on errors and clear draft state only on save
 * success or deliberate cancel. Existing assets are never overwritten. */
export type LinkedStickySaveGuard={note:Entry;destination?:Entry}
export function saveCollectionItemManual(entry:Entry,assets:readonly Asset[]=[],expected?:Entry,queuedStickies:readonly Entry[]=[],linkedGuard?:LinkedStickySaveGuard):Promise<Entry>{
 return saveManualItem(entry,assets,expected,false,queuedStickies,linkedGuard)
}
export function saveLegacyItemManual(entry:Entry,assets:readonly Asset[],expected:Entry):Promise<Entry>{
 if(!expected||expected.id!==entry.id)throw Error('An existing standalone item is required.')
 return saveManualItem(entry,assets,expected,true,[])
}
/** Find the Note collection's companion Sticky file only at explicit Save.
 * The parent index lookup and any new companion file share the entry transaction.
 * Existing links survive folder moves/renames. Never guess among duplicate names. */
async function automaticStickyDestination(note:Entry):Promise<{id:string;created?:Entry}>{
 const owner=get(note.parentId),durableOwner=await db.entries.get(note.parentId)
 if(!owner||owner.type!=='notes'||!durableOwner||durableOwner.type!=='notes'||durableOwner.trash||durableOwner.parentId!==owner.parentId||durableOwner.name!==owner.name)throw Error('The Notes file changed. Reopen it before saving.')
 const validatePath=async(start:string,kind:Kind)=>{
  let at=start;const seen=new Set<string>()
  while(at){const saved=await db.entries.get(at),known=get(at);if(!saved||!known||saved.trash||saved.parentId!==known.parentId||saved.type!==known.type||saved.name!==known.name||seen.has(at)||at===start&&saved.type!==kind)throw Error('The linked file or folder is unavailable. Nothing was saved.');seen.add(at);at=saved.parentId}
 }
 await validatePath(owner.id,'notes')
 const base=durableOwner.name.replace(/\.notes$/i,'').trim()||title(durableOwner).replace(/\.notes$/i,'')
 const name=collectionFilename(base,'stickies'),folder=durableOwner.parentId
 const matches=await db.entries.where('parentId').equals(folder).filter(x=>x.type==='stickies'&&!x.trash&&norm(collectionFilename(x.name,x.type))===norm(name)).limit(2).toArray()
 const stable=new Set<string>()
 for(const linked of linkedStickyRows(note.id)){
  const row=await db.entries.get(linked.id),dest=await db.entries.get(linked.parentId)
  if(row&&!row.trash&&stickyLinkedNoteId(row)===note.id&&row.parentId===linked.parentId&&dest?.type==='stickies'&&!dest.trash&&get(dest.id)&&!trashed(dest.id))stable.add(dest.id)
 }
 let chosen:string|undefined
 if(stable.size===1)chosen=stable.values().next().value
 else if(matches.length===1&&(stable.size===0||stable.has(matches[0].id)))chosen=matches[0].id
 else if(stable.size||matches.length>1)throw Error('Multiple linked or same-name Sticky files exist. Resolve the duplicate files in Finder first. Nothing was saved.')
 if(chosen){await validatePath(chosen,'stickies');return {id:chosen}}
 const created=fresh('stickies',folder,name)
 return {id:created.id,created}
}
function saveManualItem(entry:Entry,assets:readonly Asset[],expected:Entry|undefined,legacy:boolean,queuedStickies:readonly Entry[],linkedGuard?:LinkedStickySaveGuard):Promise<Entry>{
 assertWrite()
 const snapshot=sanitizeEntry(entry),queued=queuedStickies.map(sanitizeEntry)
 const autoLinked=!!linkedGuard&&!linkedGuard.destination,autoQueued=queued.some(row=>!row.parentId)
 let committed=snapshot,committedQueued=queued,newDestination:Entry|undefined
 const sameEntry=(a:Entry|undefined,b:Entry)=>!!a&&[...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>Object.is(a[k as keyof Entry],b[k as keyof Entry]))
 if(linkedGuard&&(legacy||expected||queued.length||assets.length||snapshot.trash||stickyLinkedNoteId(snapshot)!==linkedGuard.note.id||(linkedGuard.destination?snapshot.parentId!==linkedGuard.destination.id||linkedGuard.destination.type!=='stickies':snapshot.parentId!==''||assetRefs(snapshot.html||'').length>0)||!isLinkableNote(linkedGuard.note)))throw Error('Invalid linked sticky save guard.')
 const staged=new Map<string,Asset>()
 for(const a of assets){
  if(!a||!validId(a.id)||typeof a.name!=='string'||!(a.blob instanceof Blob)||staged.has(a.id))throw Error('Invalid staged attachment.')
  staged.set(a.id,{...a})
 }
 return enqueue(async()=>{
  assertWrite()
  if(get(snapshot.id)!==expected)throw Error('This item changed while editing. Reopen it before saving.')
  if(expected&&(expected.parentId!==snapshot.parentId||expected.type!==snapshot.type||snapshot.trash!==expected.trash))throw Error('A manual edit cannot move or delete an item.')
  const parent=get(snapshot.parentId)
  if(legacy){
   if(!expected||!['note','concept','flowchart'].includes(snapshot.type)||snapshot.trash||trashed(snapshot.id)||
      snapshot.parentId!==''&&(!parent||parent.type!=='folder')||!allowedParent(snapshot,parent,snapshot.parentId===''))
    throw Error('The original standalone item is unavailable or incompatible.')
  }else if(!autoLinked&&(!parent||!isCollection(parent.type)||trashed(parent.id)||snapshot.trash||!allowedParent(snapshot,parent,false)))throw Error('The original collection is unavailable or incompatible.')
  // Disallow unknown persistent fields rather than creating an unreadable backup.
  const supported=new Set(['id','parentId','type','name','updated','order','slot','trash','star',...stringFields])
  if(Object.keys(snapshot).some(k=>!supported.has(k)))throw Error('Unsupported collection item field.')
  if(recoverableEntries.has(snapshot.id)||recoverablePatches.has(snapshot.id))throw Error('Retry the existing unsaved edit before saving this item.')
  if(queued.length&&(!isLinkableNote(snapshot)||parent?.type!=='notes'))throw Error('Queued stickies require a Notes collection item.')
  for(const sticky of queued){
   if(Object.keys(sticky).some(k=>!supported.has(k))||stickyLinkedNoteId(sticky)!==snapshot.id||sticky.trash||get(sticky.id)||recoverableEntries.has(sticky.id)||recoverablePatches.has(sticky.id))throw Error('Invalid or already saved queued sticky.')
   const destination=get(sticky.parentId)
   if(sticky.parentId&&(!destination||destination.type!=='stickies'||trashed(destination.id))||assetRefs(sticky.html||'').length)throw Error('Choose an available sticky file for each queued sticky.')
  }
  if(!autoLinked&&!autoQueued)validateUpdates([snapshot,...queued])
  else validateUpdates([...(autoLinked?[]:[snapshot]),...queued.filter(row=>row.parentId)])
  const nextLink=stickyLinkedNoteId(snapshot),previousLink=stickyLinkedNoteId(expected)
  if(expected?.type==='note'&&expected.label===STICKY_LABEL&&expected.trick&&!previousLink&&expected.trick!==snapshot.trick)throw Error('This sticky has existing legacy metadata. It cannot be replaced by a note link.')
  const newLinkedNote=nextLink!==previousLink&&nextLink?linkedNote(snapshot):undefined
  if(nextLink&&nextLink!==previousLink&&!newLinkedNote)throw Error('Choose an existing saved note outside Trash.')
  const refs=[...new Set(assetRefs(snapshot.html||''))]
  await safe(db.transaction('rw',[db.entries,db.assets],async()=>{
   // Check database existence as well as committed map (e.g. imported collision).
   if(linkedGuard&&(!sameEntry(get(linkedGuard.note.id),linkedGuard.note)||!sameEntry(await db.entries.get(linkedGuard.note.id),linkedGuard.note)||linkedGuard.destination&&(!sameEntry(get(linkedGuard.destination.id),linkedGuard.destination)||!sameEntry(await db.entries.get(linkedGuard.destination.id),linkedGuard.destination))))throw Error('The saved note or sticky destination changed. Nothing was saved.')
   const current=await db.entries.get(snapshot.id)
   if(Boolean(current)!==Boolean(expected)||current&&expected&&[...new Set([...Object.keys(current),...Object.keys(expected)])].some(key=>!Object.is(current[key as keyof Entry],expected[key as keyof Entry])))throw Error('This item changed while saving. Reopen it before saving.')
   if(newLinkedNote){
    let at=newLinkedNote.id;const seen=new Set<string>()
    while(at){const durable=await db.entries.get(at),known=get(at);if(!durable||!known||durable.trash||durable.parentId!==known.parentId||durable.type!==known.type||seen.has(at)||at===newLinkedNote.id&&!isLinkableNote(durable))throw Error('The linked note is no longer available. Nothing was saved.');seen.add(at);at=durable.parentId}
   }
   for(const sticky of queued){
    if(await db.entries.get(sticky.id))throw Error('A queued sticky ID already exists. Nothing was saved.')
    // Verify the destination and its ancestry from the durable transaction.
    let at=sticky.parentId;const seen=new Set<string>()
    while(at){const durable=await db.entries.get(at),known=get(at);if(!durable||!known||durable.trash||durable.parentId!==known.parentId||durable.type!==known.type||seen.has(at))throw Error('A sticky destination changed. Nothing was saved.');seen.add(at);at=durable.parentId}
   }
   if(autoLinked||autoQueued){
    const result=await automaticStickyDestination(autoLinked?linkedGuard!.note:snapshot)
    newDestination=result.created
    if(autoLinked)committed={...snapshot,parentId:result.id}
    if(autoQueued)committedQueued=queued.map(row=>row.parentId?row:{...row,parentId:result.id})
    validateUpdates([...(newDestination?[newDestination]:[]),committed,...committedQueued])
   }
   // An unchanged item may now be under a different or trashed folder.
   // Read its complete path before committing the item or staged assets.
   await assertDurableAncestorPath(snapshot.parentId)
   const found=await db.assets.bulkGet(refs),additions:Asset[]=[]
   for(let i=0;i<refs.length;i++){
    const candidate=staged.get(refs[i])
    if(candidate){
     if(found[i]){
      const existing=found[i]
      const matched=legacy&&await Dexie.waitFor((async()=>await rasterIdentity(candidate.name,candidate.blob)===candidate.id&&await exactStoredRaster(candidate.name,candidate.blob,existing))())
      if(!matched)throw Error('Attachment ID already exists. Insert its file again. Nothing was saved.')
     }else additions.push(candidate)
    }
    else if(!found[i])throw new MissingAssetError('Attachment unavailable. Remove the missing attachment or insert its file again. Nothing was saved.')
   }
   if(additions.length)await db.assets.bulkAdd(additions)
   if(newDestination)await db.entries.add(newDestination)
   if(expected)await db.entries.put(committed);else await db.entries.add(committed)
   if(committedQueued.length)await db.entries.bulkAdd(committedQueued)
  }))
  const rows=[...(newDestination?[newDestination]:[]),committed,...committedQueued],detail=entryChange(rows);for(const row of rows){add(row);index(row);trackVersionAsync(row,row===committed&&expected?'updated':'created')}changed(detail)
  return committed
 })
}
export function patch(id:string,fields:Partial<Entry>){
 assertWrite();const changes={...fields};if(changes.id!==undefined&&changes.id!==id)throw Error('Entry ID cannot be changed.')
 if(changes.html!==undefined){if(typeof changes.html!=='string')throw Error('Invalid study entry.');changes.html=clean(changes.html)}
 return enqueue(async()=>{
  const x=get(id);if(!x)throw Error('This item no longer exists.')
  // Merge unsaved whole-record or field edits before applying the newer patch.
  const merged={...recoverablePatches.get(id),...changes},next={...x,...recoverableEntries.get(id),...merged,id}
  validateUpdates([next])
  try{await safe(db.transaction('rw',[db.entries,db.assets],async()=>{await assertDurableRows(new Map([[id,x]]));await validateNewAssetRefs([next]);await db.entries.put(next)}))}
  catch(e){if(!(e instanceof MissingAssetError)&&(!(e instanceof DurableMetadataConflict)||pendingDraftIds.has(id)))recoverablePatches.set(id,merged);throw e}
  const detail=entryChange([next]);add(next);index(next);recoverablePatches.delete(id);recoverableEntries.delete(id);changed(detail);trackVersionAsync(next,'updated')
 })
}
/** Atomically apply explicit Finder placement and Manual sort without
 * replacing durable records that are newer than the mounted Finder. */
export function arrangeFinderEntriesManual(expected:readonly Entry[],parent:string,desktop:boolean){
 assertWrite()
 const entries=[...expected],folder=parent?get(parent):undefined,oldSort=prefs.sort,initial={...prefs}
 const conflict=()=>Error('This folder or an item changed while arranging. Nothing was arranged. Save other drafts and reopen Study Desktop before retrying.')
 const same=(a:Entry|undefined,b:Entry)=>!!a&&[...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>Object.is(a[k as keyof Entry],b[k as keyof Entry]))
 const next=entries.map((x,order)=>({...x,order,...(desktop?{slot:order}:{})}))
 const nextFolder=folder?{...folder,sort:'Manual'}:undefined
 return enqueue(async()=>{
  assertWrite();assertNoFailedWrites()
  if(desktop&&!!parent||!entries.length||entries.some(x=>x.parentId!==parent||x.type==='card'||get(x.id)!==x||trashed(x.id)))throw conflict()
  if(parent&&(!folder||folder.type!=='folder'||get(parent)!==folder||trashed(parent)))throw conflict()
  validateUpdates(nextFolder?[...next,nextFolder]:next)
  await safe(db.transaction('rw',[db.entries,db.preferences],async()=>{
   let missingPrefs=false
   if(folder){
    if(!same(await db.entries.get(folder.id),folder))throw conflict()
    let at=folder.parentId;const seen=new Set([folder.id])
    while(at){const saved=await db.entries.get(at),known=get(at);if(!saved||!known||saved.trash||saved.type!==known.type||saved.parentId!==known.parentId||seen.has(at))throw conflict();seen.add(at);at=saved.parentId}
   }else {const durable=await db.preferences.get('prefs');missingPrefs=!durable;if(durable?allowedPrefs(durable).sort!==oldSort:activeSelectionRaw!==null||Object.keys(defaults).some(k=>initial[k as keyof typeof prefs]!==defaults[k as keyof typeof prefs]))throw conflict()}
   const durable=await db.entries.where('parentId').equals(parent).filter(x=>x.type!=='card'&&!x.trash).toArray()
   const byId=new Map(durable.map(x=>[x.id,x]))
   if(durable.length!==entries.length||entries.some(x=>!same(byId.get(x.id),x)))throw conflict()
   // Compare every row before writing any fields, in the same IDB transaction.
   assertWrite()
   for(const [order,x] of entries.entries())if(await db.entries.update(x.id,{order,...(desktop?{slot:order}:{})})!==1)throw conflict()
   if(folder){if(await db.entries.update(folder.id,{sort:'Manual'})!==1)throw conflict()}
   else if(missingPrefs)await db.preferences.add({...defaults,sort:'Manual'})
   else if(await db.preferences.update('prefs',{sort:'Manual'})!==1)throw conflict()
  }))
  const rows=nextFolder?[...next,nextFolder]:next,detail=entryChange(rows)
  for(const row of rows){add(row);index(row)}
  if(!folder)prefs.sort='Manual'
  changed(detail)
 })
}
/** Apply a manual Desktop slot plan without replaying stale whole records.
 * Compare the complete live sibling set before moving or swapping any cell. */
export function positionDesktopSlotsManual(expected:readonly Entry[],plan:ReadonlyMap<string,number>){
 assertWrite()
 const entries=[...expected],slots=new Map(plan),oldSort=prefs.sort
 const conflict=()=>Error('Desktop icons changed while moving. Nothing was moved. Save other drafts and reopen Study Desktop before retrying.')
 const eligible=(x:Entry)=>x.parentId===''&&x.type!=='card'&&!(x.type==='note'&&x.label===STICKY_LABEL)&&!x.trash
 const same=(a:Entry|undefined,b:Entry)=>!!a&&[...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>Object.is(a[k as keyof Entry],b[k as keyof Entry]))
 if(!entries.length||slots.size!==entries.length||new Set(slots.values()).size!==slots.size||entries.some(x=>!eligible(x)||!Number.isInteger(slots.get(x.id))||slots.get(x.id)!<0||slots.get(x.id)!>=DESKTOP_SLOT_LIMIT))throw conflict()
 const next=entries.filter(x=>x.slot!==slots.get(x.id)).map(x=>({...x,slot:slots.get(x.id)!}))
 return enqueue(async()=>{
  assertWrite();assertNoFailedWrites()
  if(prefs.sort!==oldSort||['Name','Kind','Date modified'].includes(oldSort)||entries.some(x=>get(x.id)!==x))throw conflict()
  validateUpdates(next)
  await safe(db.transaction('rw',[db.entries,db.preferences],async()=>{
   const pref=await db.preferences.get('prefs')
   if(pref?allowedPrefs(pref).sort!==oldSort:activeSelectionRaw!==null||oldSort!==defaults.sort)throw conflict()
   const durable=await db.entries.where('parentId').equals('').filter(eligible).toArray(),byId=new Map(durable.map(x=>[x.id,x]))
   if(durable.length!==entries.length||entries.some(x=>!same(byId.get(x.id),x)))throw conflict()
   assertWrite()
   for(const row of next)if(await db.entries.update(row.id,{slot:row.slot})!==1)throw conflict()
  }))
  const detail=entryChange(next);for(const row of next){add(row);index(row)}changed(detail)
 })
}
/** A Finder display preference is one field, not a whole stale preference
 * snapshot. Refuse an inconsistent durable view rather than replacing it. */
export function setFinderRootSettingManual(key:'sort'|'view',value:string){
 assertWrite()
 if(key==='sort'?!['Manual','Name','Kind','Date modified'].includes(value):!['grid','list'].includes(value))throw Error('Invalid Finder setting.')
 const expected={...prefs},same=(current:typeof prefs)=>Object.keys(expected).every(k=>current[k as keyof typeof prefs]===expected[k as keyof typeof prefs])
 const conflict=()=>Error('Finder preferences changed. Nothing was changed. Save other drafts and reopen Study Desktop before retrying.')
 return enqueue(async()=>{
  assertWrite();assertNoFailedWrites();if(prefs[key]!==expected[key])throw conflict()
  await safe(db.transaction('rw',db.preferences,async()=>{
   const durable=await db.preferences.get('prefs')
   if(prefs[key]!==expected[key]||(durable?!same(allowedPrefs(durable)):activeSelectionRaw!==null||!same(defaults)))throw conflict()
   if(!durable)await db.preferences.add({...defaults,[key]:value})
   else if(await db.preferences.update('prefs',{[key]:value})!==1)throw conflict()
  }))
  prefs[key]=value;changed()
 })
}
/** Explicit Finder metadata edits. A concurrent committed change must not be
 * overwritten by a stale Rename, Properties or Folder appearance form. */
export function editEntryMetadataManual(expected:Entry,fields:Partial<Pick<Entry,'name'|'star'|'color'|'symbol'|'sort'|'view'>>,updated:number):Promise<Entry>{
 assertWrite()
 const changes={...fields}
 if(Object.keys(changes).some(k=>!['name','star','color','symbol','sort','view'].includes(k))||((changes.color!==undefined||changes.symbol!==undefined||changes.sort!==undefined||changes.view!==undefined)&&expected.type!=='folder'))throw Error('Invalid file metadata.')
 const name=changes.name
 if(name!==undefined&&(!name.trim()||name!==name.trim()||name.length>160))throw Error('Enter a valid name.')
 const next={...expected,...changes,updated}
 return enqueue(async()=>{
  assertWrite()
  if(get(expected.id)!==expected||trashed(expected.id)||recoverableEntries.has(expected.id)||recoverablePatches.has(expected.id))throw Error('This item changed. Cancel and reopen the current item before editing.')
  if(name!==undefined&&nameTaken(name,expected.parentId,expected.id,expected.type))throw Error('This name is already used here.')
  validateUpdates([next])
  await safe(db.transaction('rw',db.entries,async()=>{
   const durable=await db.entries.get(expected.id)
   const same=!!durable&&[...new Set([...Object.keys(durable),...Object.keys(expected)])].every(k=>Object.is(durable[k as keyof Entry],expected[k as keyof Entry]))
   if(!same)throw Error('This item changed while saving. Cancel and reopen it; save other drafts and restart safely if needed.')
   let at=expected.parentId
   const seen=new Set<string>([expected.id])
   while(at){
    const saved=await db.entries.get(at),known=get(at)
    if(!saved||!known||saved.trash||saved.type!==known.type||saved.parentId!==known.parentId||seen.has(at))throw Error('The containing folder changed. Nothing was renamed.')
    seen.add(at);at=saved.parentId
   }
   if(name!==undefined&&await db.entries.where('parentId').equals(expected.parentId).filter(x=>x.id!==expected.id&&!x.trash&&collectionNamesConflict({name,type:expected.type},x)).first())throw Error('This name is already used here.')
   // Only deliberately edited fields are written. All stored rich
   // HTML, links, images, placement, and unrelated metadata remain exact.
   assertWrite()
   if(await db.entries.update(expected.id,{...changes,updated})!==1)throw Error('This item changed while saving. Nothing was updated.')
  }))
  const detail=entryChange([next]);add(next);index(next);changed(detail);trackVersionAsync(next,name!==undefined&&name!==expected.name?'renamed':'updated');return next
 })
}
export function renameEntryManual(expected:Entry,name:string,updated:number):Promise<Entry>{
 return editEntryMetadataManual(expected,{name},updated)
}
/** Actual settings controls name the fields they changed. Queued theme or
 * wallpaper edits must not replay a captured older Finder sort preference. */
export function setPrefs(fields?:readonly (keyof typeof prefs)[]){
 assertWrite();const snapshot={...prefs}
 if(!fields){prefsDirty=true;return enqueue(async()=>{await safe(db.preferences.put(snapshot));for(const k of failedPreferenceFields)if(snapshot[k]===prefs[k])failedPreferenceFields.delete(k);if(Object.keys(snapshot).every(k=>snapshot[k as keyof typeof snapshot]===prefs[k as keyof typeof prefs]))prefsDirty=false})}
 const keys=[...new Set(fields)].filter(k=>k!=='id')
 const changes=Object.fromEntries(keys.map(k=>[k,snapshot[k]])) as Partial<typeof prefs>
 return enqueue(async()=>{
  try{await safe(db.transaction('rw',db.preferences,async()=>{
   const durable=await db.preferences.get('prefs')
   if(durable)await db.preferences.update('prefs',changes)
   else if(activeSelectionRaw===null)await db.preferences.add({...defaults,...changes})
   else throw Error('The selected library preferences are unavailable. Nothing was changed.')
  }));for(const k of keys)failedPreferenceFields.delete(k)}
  catch(error){for(const k of keys)failedPreferenceFields.add(k);throw error}
 })
}
export function pos(p:Position){assertWrite();if(p.id!=='desktop'&&!get(p.id))return;if(![p.x,p.y,p.w,p.h].every(Number.isFinite)||p.w<=0||p.h<=0||typeof p.max!=='boolean'||(p.snap!==undefined&&(p.max||!['left','right'].includes(p.snap))))throw Error('Invalid window position.');const snapshot={...p};positions.set(p.id,snapshot);dirtyPositions.add(p.id);void enqueue(async()=>{if(p.id!=='desktop'&&!get(p.id)){positions.delete(p.id);dirtyPositions.delete(p.id);return}await safe(db.positions.put(snapshot));if(positions.get(p.id)===snapshot)dirtyPositions.delete(p.id)}).catch(()=>{})}
export function fresh(type:Kind,parentId:string,name:string):Entry{return {id:uid(),name,type,parentId,order:Date.now(),updated:Date.now()}}
/** Only two distinct explicit collection extensions can share the same raw
 * base name. All legacy/noncollection naming behavior remains conservative. */
function collectionNamesConflict(a:{name:string;type?:Kind},b:{name:string;type?:Kind}){
 if(isCollection(a.type)&&isCollection(b.type))return a.type===b.type&&norm(collectionFilename(a.name,a.type))===norm(collectionFilename(b.name,b.type))
 return norm(a.name)===norm(b.name)||norm(collectionFilename(a.name,a.type))===norm(collectionFilename(b.name,b.type))
}
export function nameTaken(name:string,parent:string,skip='',kind?:Kind){
 return kids(parent).some(x=>x.id!==skip&&collectionNamesConflict({name,type:kind},x))
}
function indexedNames(rows:readonly Entry[]){
 const allRaw=new Set<string>(),legacyRaw=new Set<string>(),legacyDisplay=new Set<string>(),allDisplay=new Set<string>(),collectionDisplays=new Map<Kind,Set<string>>()
 const add=(name:string,kind:Kind)=>{
  const raw=norm(name),display=norm(collectionFilename(name,kind))
  allRaw.add(raw);allDisplay.add(display)
  if(isCollection(kind)){let names=collectionDisplays.get(kind);if(!names){names=new Set();collectionDisplays.set(kind,names)}names.add(display)}
  else{legacyRaw.add(raw);legacyDisplay.add(display)}
 }
 rows.forEach(x=>add(x.name,x.type))
 return {add,taken(name:string,kind?:Kind){
  const raw=norm(name),display=norm(collectionFilename(name,kind))
  return isCollection(kind)?legacyRaw.has(raw)||legacyDisplay.has(display)||!!collectionDisplays.get(kind)?.has(display):allRaw.has(raw)||allDisplay.has(display)
 }}
}
export function uniqueName(name:string,parent:string,skip='',kind?:Kind){
 const siblings=indexedNames(kids(parent).filter(x=>x.id!==skip))
 let n=name,i=2;while(siblings.taken(n,kind))n=name+' '+i++;return n
}
export function validParent(x:Entry,id:string){return allowedParent(x,get(id),id==='')&&!trashed(id)&&!chain(id).some(y=>y.id===x.id)}
/** Inspect the entire destination ancestry, not just its immediate parent.
 * A damaged or hidden hierarchy must not silently lose an item from Trash. */
export function restoreLocation(x:Entry,to=x.parentId):'available'|'trashed'|'missing'{
 if(!to)return allowedParent(x,undefined,true)?'available':'missing'
 let id=to,child=x,seen=new Set([x.id])
 while(id){
  if(seen.has(id))return 'missing';seen.add(id)
  const parent=get(id);if(!parent||!allowedParent(child,parent,false))return 'missing'
  if(parent.trash)return 'trashed'
  child=parent;id=parent.parentId
 }
 return allowedParent(child,undefined,true)?'available':'missing'
}
export function restoreNameTaken(x:Entry,parent=x.parentId,name=x.name){
 return kids(parent).some(y=>y.id!==x.id&&collectionNamesConflict({name:name.trim()||title({...x,name}),type:x.type},{...y,name:title(y)}))
}
export function restoreSuggestedName(x:Entry,parent=x.parentId){
 const base=title(x).slice(0,145);let name=base,i=2
 while(restoreNameTaken(x,parent,name))name=base+' '+i++
 return name
}
/** Restore only the selected Trash root. Never replace the conflicting live
 * file or rewrite a descendant, attachment, history or progress record. */
export function restoreTrash(id:string,choice:{name?:string;destination?:string}={}){
 assertWrite();const wanted={...choice}
 return enqueue(async()=>{
  assertWrite();assertNoFailedWrites()
  const x=get(id);if(!x?.trash)throw Error('This item is no longer in Trash.')
  const original=restoreLocation(x)
  if(original==='trashed')throw Error('Restore the original parent folder or flashcard file from Trash first.')
  const parent=wanted.destination??x.parentId
  if(restoreLocation(x,parent)!=='available')throw Error(x.type==='card'?'Choose an available flashcard file to restore this card.':'The original folder is unavailable. Choose an available folder or Desktop.')
  // Preserve the precise original name (including an untitled draft) unless
  // the user explicitly supplies a replacement.
  const name=wanted.name===undefined?x.name:wanted.name.trim()
  if(wanted.name!==undefined&&(!name||name.length>160))throw Error('Enter a name between 1 and 160 characters.')
  if(restoreNameTaken(x,parent,name))throw Error('This name is already used here. Choose another name to keep both items.')
  const next={...x,name,parentId:parent,trash:undefined,...(parent!==x.parentId?{slot:undefined}:{})}
  validateUpdates([next])
  // An atomic one-record restore is retryable; a failed write leaves the
  // original trash marker and every related record unchanged.
  await safe(db.transaction('rw',db.entries,async()=>{
   await assertDurableRows(new Map([[id,x]]));await assertDurableAncestorPath(x.parentId,true);if(parent!==x.parentId)await assertDurableAncestorPath(parent)
   await assertDurableSiblingNames(parent);await db.entries.put(next)
  }))
  const detail=entryChange([next]);add(next);index(next);changed(detail)
  return next
 })
}
/** Generated names respect the editable name budget without breaking a Tamil
 * grapheme or surrogate pair. A nonconflicting historical name is never cut. */
function generatedTransferName(stem:string,suffix:string){
 const limit=Math.max(0,160-suffix.length)
 if(stem.length<=limit)return stem+suffix
 let head=''
 if(typeof Intl.Segmenter==='function'){
  for(const {segment} of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(stem)){
   if(head.length+segment.length>limit)break;head+=segment
  }
 }
 // Older browsers, or one unusually long grapheme, still retain complete
 // Unicode code points rather than emitting an isolated surrogate.
 if(!head)for(const point of stem){if(head.length+point.length>limit)break;head+=point}
 return head+suffix
}
export async function transfer(ids:string[],to:string,copy=false,guard?:()=>void){
 assertWrite();return enqueue(async()=>{
 assertWrite();assertNoFailedWrites();guard?.();const roots=topIds([...ids]);if(!roots.length||roots.some(id=>trashed(id)||!validParent(get(id)!,to)))throw Error('Choose another destination outside the selection.')
 const out:Entry[]=[],copiedIds=new Map<string,string>(),source=new Map<string,Entry>(),used=indexedNames(kids(to).filter(x=>copy||!roots.includes(x.id)))
 for(const id of roots){
  const x=get(id)!,map=copy?copiedIds:new Map<string,string>()
  for(const k of copy?tree([id]):[id]){
   const old=get(k)!;if(k!==id&&(old.trash||!map.has(old.parentId)))continue
   source.set(k,old)
   const y={...old,id:copy?uid():k,parentId:k===id?to:map.get(old.parentId)!,trash:undefined,slot:undefined}
   if(copy)y.session=undefined
   map.set(k,y.id)
   if(k===id){y.updated=Date.now();y.order=y.updated+out.length/1000;if(y.type!=='card'||copy){
    const suffix=copy&&to===x.parentId?' copy':'',rawBase=title(x);let n=suffix?generatedTransferName(rawBase,suffix):x.name,i=2;while(used.taken(n,y.type))n=generatedTransferName(rawBase,suffix+' '+i++);used.add(n,y.type);y.name=n}}
   out.push(y)
  }
 }
 // A copy may include the linked target in a different selected root.
 // Remap recognized internal associations to their new IDs, without
 // changing saved external references (including references in prose).
 if(copy){
  const flowIds=new Map<string,string>()
  for(const [oldId,newId] of copiedIds){
   const old=get(oldId)
   if(old?.type==='flowchart'&&get(old.parentId)?.type==='flowcharts'&&!trashed(oldId))flowIds.set(oldId,newId)
  }
  for(const row of out){
   const target=stickyLinkedNoteId(row),mapped=target?copiedIds.get(target):undefined;if(target&&mapped&&isLinkableNote(get(target)))row.trick=stickyNoteMarker(mapped)
   if(!flowIds.size||!row.html||!/data-flowchart/i.test(row.html))continue
   const doc=document.createElement('template');doc.innerHTML=row.html
   let remapped=false
   for(const marker of doc.content.querySelectorAll('figure[data-flowchart]:not([data-asset]):not([data-src])')){
    const id=flowIds.get(marker.getAttribute('data-flowchart')||'')
    if(id){marker.setAttribute('data-flowchart',id);remapped=true}
   }
   // Re-serialize only intentionally changed copies through the existing
   // rich HTML sanitizer; original records and untouched markup stay exact.
   if(remapped)row.html=clean(doc.innerHTML)
  }
 }
 validateUpdates(out);await safe(db.transaction('rw',[db.entries,db.assets],async()=>{
  await assertDurableRows(source)
  await assertDurableAncestorPath(to)
  for(const parent of new Set(roots.map(id=>source.get(id)!.parentId)))if(parent!==to)await assertDurableAncestorPath(parent,true)
  await assertDurableSiblingNames(to)
  if(copy){
   // Copying creates fresh IDs, but must not omit a new durable live child
   // or copy a stale body from the selected subtree.
   const sourceIds=[...source.keys()]
   for(let offset=0;offset<sourceIds.length;offset+=128){const children=await db.entries.where('parentId').anyOf(sourceIds.slice(offset,offset+128)).filter(x=>!x.trash).primaryKeys();if(children.some(id=>!source.has(id)))throw durableConflict()}
   await assertDurableRows(new Map(out.map(x=>[x.id,undefined])))
  }
  await validateNewAssetRefs(out);guard?.();await db.entries.bulkPut(out)
 }))
 const reverseCopy=new Map<string,string>();if(copy)for(const [oldId,newId] of copiedIds)reverseCopy.set(newId,oldId)
 const detail=entryChange(out);for(const x of out){add(x);index(x);recoverableEntries.delete(x.id);trackVersionAsync(x,copy?'copied':'updated',copy?{copiedFrom:reverseCopy.get(x.id)}:undefined)}changed(detail);return out
 })
}
export async function rate(id:string,level:Level,wrong=false){
 assertWrite();return enqueue(async()=>{
 if(get(id)?.type!=='card'||trashed(id)||!states.includes(level)||typeof wrong!=='boolean')throw Error('Cannot review this card.')
 const time=Date.now(),due=time+[0,600000,86400000,4*86400000,14*86400000][states.indexOf(level)]
 const p={id,level,wrong,due}
 await safe(db.transaction('rw',[db.history,db.progress],async()=>{await db.progress.put(p);await db.history.add({id:uid(),card:id,level,time,wrong})}))
 progress.set(id,p);changed({kind:'progress',parents:[get(id)!.parentId],ids:[id],structure:false})
 })
}
// Portable archives preserve exact DOM-equivalent HTML, whose attribute
// spelling may be upper/mixed case. Keep the cheap prefilter aligned with
// the HTML parser so a surviving reference can never be overlooked.
function assetRefs(html:string){if(!/data-asset/i.test(html))return [];const doc=document.createElement('template');doc.innerHTML=html;return Array.from(doc.content.querySelectorAll('figure[data-asset]'),f=>f.getAttribute('data-asset')!).filter(Boolean)}
export async function purge(id:string){return purgeTrash([id])}
/** Delete only the confirmed items, in one atomic transaction. */
export async function purgeTrash(roots:string[]){assertWrite();const confirmed=[...new Set(roots)];return enqueue(async()=>{
 assertNoFailedWrites();if(!confirmed.length)return;if(confirmed.some(id=>!get(id)||!trashed(id)))throw Error('Trash changed. Review its current contents before permanently deleting.')
 // Only attachments in the deleted subtree can become orphaned here.
 // Subtract exact retained references from that candidate set, not a
 // library-wide set of unrelated IDs. Text-only/shared deletions can stop
 // without parsing every other saved document.
 const ids=tree(confirmed),dead=new Set<string>(),gone=new Set(ids),expected=new Map(ids.map(id=>[id,get(id)!]))
 for(const k of ids)for(const a of assetRefs(expected.get(k)?.html||''))dead.add(a)
 dead.delete(prefs.custom)
 if(dead.size){
  const retain=(id:string,html:string|undefined)=>{if(!gone.has(id))for(const a of assetRefs(html||''))dead.delete(a)}
  for(const x of items.values()){retain(x.id,x.html);if(!dead.size)break}
  if(dead.size)for(const x of recoverableEntries.values()){retain(x.id,x.html);if(!dead.size)break}
  if(dead.size)for(const [id,x] of recoverablePatches){retain(id,x.html);if(!dead.size)break}
 }
 // The recovery queue must stay fenced through the atomic content delete.
 // A checkpoint can contain a shared saved-image reference without a staged
 // copy; never let it arrive between a clean journal check and asset removal.
 const deleteRows=()=>safe(db.transaction('rw',[db.entries,db.assets,db.history,db.progress,db.positions,db.preferences],async()=>{
  assertWrite();assertNoFailedWrites()
  const conflict=()=>Error('Trash changed while deleting. Review current Trash and reopen Study Desktop. No files or attachments were deleted.')
  const same=(a:Entry|undefined,b:Entry|undefined)=>!!a&&!!b&&[...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>Object.is(a[k as keyof Entry],b[k as keyof Entry]))
  // The previously confirmed subtree and its durable Trash ancestry must still
  // be exact. Recheck before any deletion, in the same content transaction.
  // Fetch bounded batches to avoid duplicating a large library in memory.
  for(let offset=0;offset<ids.length;offset+=128){
   const batch=ids.slice(offset,offset+128),durable=await db.entries.bulkGet(batch)
   if(batch.some((id,i)=>!same(durable[i],expected.get(id))))throw conflict()
   const children=await db.entries.where('parentId').anyOf(batch).primaryKeys()
   if(children.some(id=>!gone.has(id)))throw conflict()
  }
  for(const root of confirmed){
   let at=root,inTrash=false;const seen=new Set<string>()
   while(at){if(seen.has(at))throw conflict();seen.add(at)
    const saved=await db.entries.get(at),known=get(at)
    // A historical orphan whose ancestor is missing on both sides may still
    // be purged if this confirmed path already has a durable Trash marker.
    if(!saved&&!known&&inTrash)break
    if(!saved||!known||saved.parentId!==known.parentId||saved.type!==known.type||saved.trash!==known.trash)throw conflict()
    if(saved.trash)inTrash=true;at=saved.parentId
   }
   if(!inTrash)throw conflict()
  }
  // A durable-only new/edited survivor (or newly selected wallpaper) may
  // have acquired this asset since the materialized cache was read. Keep it.
  // No extra scan for text-only/shared deletes; parse only changed/new HTML.
  if(dead.size){
   const durablePrefs=await db.preferences.get('prefs');if(durablePrefs?.custom)dead.delete(durablePrefs.custom)
   if(dead.size)await db.entries.toCollection().each(row=>{if(dead.size&&!gone.has(row.id)&&row.html!==get(row.id)?.html)for(const asset of assetRefs(row.html||''))dead.delete(asset)})
  }
  assertWrite();assertNoFailedWrites();await db.entries.bulkDelete(ids);await db.progress.bulkDelete(ids);await db.positions.bulkDelete(ids);await db.history.where('card').anyOf(ids).delete();await db.assets.bulkDelete([...dead])
 }))
 if(dead.size){
  let checked=false
  try{await (await import('../recovery/notes-recovery')).prepareRecoveryReplacement(activeSelectionRaw,false,async()=>{checked=true;assertWrite();assertNoFailedWrites();await deleteRows()})}
  catch(e){if(checked)throw e;throw Error('Restore or explicitly discard Recovery drafts before permanently deleting saved attachments. No files or attachments were deleted.',{cause:e})}
 }else await deleteRows()
 const parents=[...new Set(ids.map(k=>get(k)?.parentId).filter((x):x is string=>x!==undefined))],related=new Set<string>();for(const k of ids)affectedLinkNotes(get(k),related)
 for(const k of ids){pendingDraftIds.delete(k);manualLegacyDraftIds.delete(k);const x=get(k);if(!x)continue;removeStickyIndex(x);index(x,true);groups.get(x.parentId)?.delete(k);removeTitle(k);items.delete(k);groups.delete(k);progress.delete(k);positions.delete(k);recoverableEntries.delete(k);recoverablePatches.delete(k);dirtyPositions.delete(k)}changed({kind:'entries',parents,ids,structure:true,...(related.size?{linkedNotes:[...related]}:{})})
 for(const k of ids){void recordTombstone(db.name,k,'browser').catch(()=>{})}
 })}
type LegacyAsset={id:string,name:string,mime:string,data:string}
/** V1 notes may contain embedded raster data URLs. Convert supported image
 * payloads to exact binary-backed media; refuse unresolved URLs instead of
 * reporting success after silently dropping the image. */
function convertLegacyHtml(html:string,assets:LegacyAsset[]){
 const t=document.createElement('template');t.innerHTML=html
 for(const img of t.content.querySelectorAll('img')){
  const source=img.getAttribute('src')||'',m=/^data:(image\/(?:png|jpeg|webp|gif|avif|bmp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(source.trim())
  if(!m)throw Error('A previous backup contains an image whose original bytes are unavailable. Existing data was not changed.')
  const mime=m[1].toLowerCase(),data=m[2].replace(/\s/g,'')
  // Match the previous attachment admission limit; no decode of unbounded data.
  if(data.length>Math.ceil(50*1024*1024/3)*4)throw Error('A previous image is too large to migrate safely. Existing data was not changed.')
  let binary:string
  try{binary=atob(data)}catch{throw Error('A previous image is invalid. Existing data was not changed.')}
  if(!binary.length)throw Error('A previous image is empty. Existing data was not changed.')
  const id=uid(),caption=img.getAttribute('alt')||img.getAttribute('title')||''
  const extension=mime==='image/jpeg'?'jpg':mime.slice(6),name=caption||'Legacy image.'+extension
  assets.push({id,name,mime,data:btoa(binary)})
  const figure=document.createElement('figure');figure.dataset.asset=id;figure.dataset.media='image';if(caption)figure.dataset.caption=caption
  img.replaceWith(figure)
 }
 return clean(t.innerHTML)
}
function convertV1(old:any){
 if(old?.version!==1||!Array.isArray(old.items))throw Error('Invalid previous backup.')
 const types1=['subject','chapter','module','concept','note','card'],seen=new Map<string,any>(),data:Entry[]=[],ps:Progress[]=[],assets:LegacyAsset[]=[]
 for(const o of old.items){
  if(!o||typeof o.id!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(o.id)||seen.has(o.id)||typeof o.name!=='string'||!types1.includes(o.type)||!Number.isFinite(o.updated))throw Error('Invalid previous data. Nothing was changed.')
  seen.set(o.id,o)
 }
 const decks=new Map<string,string>(),siblingNames=new Map<string,Set<string>>()
 for(const o of old.items)if(o.type!=='card'){const key=o.parent||'';if(!siblingNames.has(key))siblingNames.set(key,new Set());siblingNames.get(key)!.add(norm(o.name))}
 for(const o of old.items){
  const t=types1.indexOf(o.type),parentType=seen.get(o.parent)?.type
  if(t===0?o.parent!==null:parentType!==(t<=3?types1[t-1]:'concept'))throw Error('Invalid hierarchy in previous backup.')
  const type:Kind=o.type==='note'?'note':o.type==='card'?'card':'folder'
  let parent=o.parent||''
  if(type==='card'){
   if(!decks.has(parent)){const used=siblingNames.get(parent)||new Set<string>();let name='Flashcards',n=2;while(used.has(norm(name)))name='Flashcards '+n++;const deck=fresh('deck',parent,name);decks.set(parent,deck.id);data.push(deck)}
   parent=decks.get(parent)!;ps.push({id:o.id,level:o.state==='known'?'Remembered':o.state==='again'?'Difficult':'New',wrong:o.state==='again',due:0})
  }
  data.push({...fresh(type,parent,o.name),id:o.id,updated:o.updated,order:o.updated,html:typeof o.html==='string'?convertLegacyHtml(o.html,assets):'',label:type==='folder'?o.type:undefined,answer:typeof o.answer==='string'?o.answer:undefined,slot:Number.isSafeInteger(o.slot)&&o.slot>=0?o.slot:undefined})
 }
 return {version:2,entries:data,prefs:{...defaults,view:old.view==='list'?'list':'grid',theme:old.theme==='dark'?'Dark':old.theme==='light'?'Light':'System'},progress:ps,assets,history:[],positions:[]}
}
let initializing:Promise<void>|undefined
export async function init(){
 if(!initializing)initializing=initialize().catch(e=>{initializing=undefined;throw e})
 return initializing
}
async function initialize(){
 await lockWorkspace();try{
 const raw=selectionRaw(),selection=parseSelection(raw)
 if(raw===null&&await hasVerifiedPortableLibrary())throw Error('A verified local library exists but its selection is missing. Choose a retained library to recover. No empty workspace was created.')
 if(raw!==null)await inspectExistingLibrary(selection.active.name,selection.active)
 if(db.name!==selection.active.name){db.close();db=createWorkspaceDb(selection.active.name)}
 await db.open()
 if(selectionRaw()!==raw)throw Error('The local library selection changed while opening.')
 const prev=await db.preferences.get('prefs')
 if(raw!==null&&!prev)throw Error('Selected library preferences are unavailable. No empty workspace was created.')
 activeSelectionRaw=raw;if(prev)Object.assign(prefs,allowedPrefs(prev))
 const count=await db.entries.count()
 if(!prev&&!count){
  let data:Entry[]=[]
  const raw=localStorage.getItem('study.desktop.1'),converted=raw?convertV1(JSON.parse(raw)):null
  const migratedAssets:Asset[]=(converted?.assets??[]).map(a=>({id:a.id,name:a.name,blob:new Blob([Uint8Array.from(atob(a.data),c=>c.charCodeAt(0))],{type:a.mime})}))
  if(converted){data=converted.entries;validateUpdates(data);const ids=new Set(migratedAssets.map(a=>a.id));if(ids.size!==migratedAssets.length||data.some(x=>assetRefs(x.html||'').some(id=>!ids.has(id))))throw Error('The old backup contains unavailable attachments. Existing data was not changed.');Object.assign(prefs,converted.prefs)}
  await db.transaction('rw',[db.entries,db.progress,db.preferences,db.assets],async()=>{await db.entries.bulkAdd(data);await db.progress.bulkAdd(converted?.progress??[]);await db.assets.bulkAdd(migratedAssets);await db.preferences.put({...prefs})})
 }
 items.clear();groups.clear();stickyNoteIndex.clear();clearTitles();progress.clear();positions.clear();textCache.clear();textUnits=0
 await hydratePages(db.entries,add);await hydratePages(db.progress,p=>progress.set(p.id,p));await hydratePages(db.positions,p=>positions.set(p.id,p));if(selectionRaw()!==raw)throw Error('The local library selection changed while opening.')}catch(e){items.clear();groups.clear();stickyNoteIndex.clear();clearTitles();progress.clear();positions.clear();textCache.clear();textUnits=0;db.close();releaseWorkspace();throw e}
}
export function encode(blob:Blob):Promise<string>{return new Promise((res,rej)=>{const r=new FileReader();r.onerror=rej;r.onload=()=>res(String(r.result).split(',')[1]);r.readAsDataURL(blob)})}
async function snapshotRecords(){
 const records=await db.transaction('r',[db.assets,db.history],async()=>({assets:await db.assets.toArray(),history:await db.history.toArray()}))
 const entries=new Map(items);for(const x of recoverableEntries.values())entries.set(x.id,x);for(const [id,fields] of recoverablePatches){const x=entries.get(id);if(x)entries.set(id,{...x,...fields,id})}
 return {...records,entries:[...entries.values()].map(x=>({...x})),preferences:{...prefs},progress:[...progress.values()].map(x=>({...x})),positions:[...positions.values()].map(x=>({...x}))}
}
async function encodeSnapshot(snapshot:Awaited<ReturnType<typeof snapshotRecords>>){
 const data={version:2,entries:snapshot.entries,prefs:snapshot.preferences,progress:snapshot.progress,positions:snapshot.positions,history:snapshot.history,assets:[] as {id:string,name:string,mime:string,data:string}[]}
 for(const a of snapshot.assets)data.assets.push({id:a.id,name:a.name,mime:a.blob.type,data:await encode(a.blob)})
 return data
}
function assertNoManualCollectionDrafts(){
 if(manualLegacyDraftIds.size)throw Error('Save or cancel the open standalone item before exporting a backup.')
 for(const id of pendingDraftIds)if(isCollection(get(id)?.type)||isCollection(get(get(id)?.parentId||'')?.type))throw Error('Save or cancel the open collection item before exporting a backup.')
}
export async function makeBackup(){if(attachmentIngestions)throw Error('Wait for attachments to finish saving.');assertNoManualCollectionDrafts();return encodeSnapshot(await enqueue(()=>{if(attachmentIngestions)throw Error('Wait for attachments to finish saving.');assertNoManualCollectionDrafts();return snapshotRecords()}))}
function download(blob:Blob,filename:string){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
export async function backup(){
 const data=await makeBackup()
 download(new Blob([JSON.stringify(data)],{type:'application/json'}),'Study-Desktop-'+new Date().toISOString().slice(0,10)+'.json')
}

export type BackupReceipt=Readonly<{format:'json'|'parquet',filename:string,hash:string,revision:string,bytes:number}>
export type VerifiedBackupReceipt=Readonly<{count:number,revision:string}>
const receipts=new WeakSet<BackupReceipt>()
const verifiedReceipts=new WeakMap<VerifiedBackupReceipt,BackupReceipt>()
async function sha256(bytes:ArrayBuffer|Uint8Array<ArrayBuffer>){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')}
async function revisionOf(data:Awaited<ReturnType<typeof makeBackup>>){return sha256(new TextEncoder().encode(JSON.stringify(data)))}
/** Export one exact snapshot, with a receipt kept only for this page session. */
export async function exportBackupReceipt(format:'json'|'parquet'):Promise<BackupReceipt>{
 const snapshot=await makeBackup(),revision=await revisionOf(snapshot)
 const content=format==='parquet'?await (await import('../backup/parquet')).encodeParquet(snapshot):new TextEncoder().encode(JSON.stringify(snapshot))
 const filename='Study-Desktop-'+new Date().toISOString().replace(/[:.]/g,'-')+'.'+format
 const blob=new Blob([content],{type:format==='parquet'?'application/vnd.apache.parquet':'application/json'})
 const receipt=Object.freeze({format,filename,hash:format==='json'?revision:await sha256(content),revision,bytes:blob.size})
 receipts.add(receipt);download(blob,filename);return receipt
}
/** Reselect the actual downloaded file. Hash equality alone is not enough: parse and validate it. */
export async function verifyBackupReceipt(file:File,receipt:BackupReceipt):Promise<VerifiedBackupReceipt>{
 if(!receipts.has(receipt))throw Error('Export a new backup before clearing local data.')
 if(file.size!==receipt.bytes||await sha256(await file.arrayBuffer())!==receipt.hash)throw Error('This is not the exact backup that was just exported. Nothing was cleared.')
 const parsed=receipt.format==='parquet'?await (await import('../backup/parquet')).readParquet(file):await readBackup(file)
 const verified=Object.freeze({count:parsed.count,revision:receipt.revision})
 verifiedReceipts.set(verified,receipt);return verified
}
/** No automatic clearing: called only after explicit UI confirmation and a verified export. */
export async function clearWorkspace(verified:VerifiedBackupReceipt){
 assertWrite();const receipt=verifiedReceipts.get(verified)
 if(!receipt)throw Error('Reselect and verify your backup first.')
 verifiedReceipts.delete(verified)
 restoring=true
 try{
  await enqueue(async()=>{
   if(attachmentIngestions||recoverableEntries.size||recoverablePatches.size||prefsDirty||failedPreferenceFields.size||dirtyPositions.size||pendingDraftIds.size)throw Error('Some edits have not been saved. Export a new backup before clearing.')
   const current=await encodeSnapshot(await snapshotRecords())
   if(await revisionOf(current)!==receipt.revision)throw Error('The workspace changed after export. Nothing was cleared; export a new backup.')
   await (await import('../recovery/notes-recovery')).prepareRecoveryReplacement(activeSelectionRaw,true)
   await db.transaction('rw',contentTables(),async()=>{
    for(const table of contentTables())await table.clear()
    // Keep migration marker. The older V1 localStorage is deliberately untouched.
    await db.preferences.put({...defaults,migrated:true})
   })
   items.clear();groups.clear();stickyNoteIndex.clear();clearTitles();progress.clear();positions.clear();textCache.clear();textUnits=0
   recoverableEntries.clear();recoverablePatches.clear();dirtyPositions.clear();pendingDraftIds.clear();manualLegacyDraftIds.clear();prefsDirty=false;failedPreferenceFields.clear();Object.assign(prefs,defaults)
   receipts.delete(receipt)
  })
 }catch(e){restoring=false;throw e}
 changed();window.dispatchEvent(new Event('study-library-replaced'));location.reload()
}
export async function readBackup(file:File){
 const raw=JSON.parse(await file.text()),d=raw?.version===1?convertV1(raw):raw,bad=()=>{throw Error('Invalid or incomplete Study Desktop backup.')}
 if(!d||d.version!==2||![d.entries,d.assets,d.history,d.positions,d.progress].every(Array.isArray)||!d.prefs)bad()
 const ok=(s:unknown)=>typeof s==='string'&&/^[\w-]{1,100}$/.test(s),map=new Map<string,Entry>(),assets:Asset[]=[],assetIds=new Set<string>()
 for(const a of d.assets){
  if(!a||!ok(a.id)||assetIds.has(a.id)||typeof a.name!=='string'||typeof a.mime!=='string'||typeof a.data!=='string')bad()
  assetIds.add(a.id);assets.push({id:a.id,name:a.name,blob:new Blob([Uint8Array.from(atob(a.data),c=>c.charCodeAt(0))],{type:a.mime})})
 }
 const cleanEntries:Entry[]=[];for(const x of d.entries as Entry[]){
  if(!x||!ok(x.id)||map.has(x.id)||typeof x.parentId!=='string'||typeof x.name!=='string'||!types.includes(x.type)||!Number.isFinite(x.order)||!Number.isFinite(x.updated))bad()
  for(const v of [x.answer,x.html,x.trick,x.label,x.symbol,x.color,x.view,x.sort,x.session,x.mode])if(v!==undefined&&typeof v!=='string')bad()
  if(x.slot!==undefined&&(!Number.isSafeInteger(x.slot)||x.slot<0))bad();if(x.trash!==undefined&&(!Number.isFinite(x.trash)||x.trash<=0))bad();if(x.star!==undefined&&typeof x.star!=='boolean')bad()
  if(x.html){x.html=clean(x.html);for(const id of assetRefs(x.html))if(!assetIds.has(id))bad()}
  const y:Entry={id:x.id,parentId:x.parentId,type:x.type,name:x.name,updated:x.updated,order:x.order};for(const k of ['slot','trash','star','color','symbol','label','html','answer','trick','session','mode','sort','view'] as const)if(x[k]!==undefined)Object.assign(y,{[k]:x[k]});cleanEntries.push(y);map.set(y.id,y)
 }
 const visited=new Set<string>()
 for(const x of map.values()){
  if(!allowedParent(x,map.get(x.parentId),x.parentId===''))bad()
  const seen=new Set<string>();let k=x.id;while(k&&!visited.has(k)){if(seen.has(k)||!map.has(k))bad();seen.add(k);k=map.get(k)!.parentId}for(const s of seen)visited.add(s)
 }
 for(const k of Object.keys(defaults) as (keyof typeof defaults)[])if(!Object.hasOwn(d.prefs,k)||typeof d.prefs[k]!==typeof defaults[k])bad()
 if(d.prefs.id!=='prefs'||d.prefs.custom&&!assetIds.has(d.prefs.custom)||![d.prefs.gap,d.prefs.size,d.prefs.opacity].every(Number.isFinite)||d.prefs.gap<0||d.prefs.gap>60||d.prefs.size<36||d.prefs.size>130||d.prefs.opacity<0||d.prefs.opacity>100)bad()
 const positionIds=new Set<string>(),progressIds=new Set<string>(),historyIds=new Set<string>();for(const p of d.positions){if(!p||positionIds.has(p.id)||(!map.has(p.id)&&p.id!=='desktop')||![p.x,p.y,p.w,p.h].every(Number.isFinite)||p.w<=0||p.h<=0||typeof p.max!=='boolean'||(p.snap!==undefined&&(p.max||!['left','right'].includes(p.snap))))bad();positionIds.add(p.id)}
 for(const p of d.progress){if(!p||progressIds.has(p.id)||map.get(p.id)?.type!=='card'||!states.includes(p.level)||!Number.isFinite(p.due)||typeof p.wrong!=='boolean')bad();progressIds.add(p.id)}
 for(const h of d.history){if(!h||!ok(h.id)||historyIds.has(h.id)||map.get(h.card)?.type!=='card'||!states.includes(h.level)||!Number.isFinite(h.time)||typeof h.wrong!=='boolean')bad();historyIds.add(h.id)}
 return {count:map.size,restore:async()=>{assertWrite();restoring=true;try{await enqueue(async()=>{assertNoFailedWrites();await (await import('../recovery/notes-recovery')).prepareRecoveryReplacement(activeSelectionRaw,true);return db.transaction('rw',contentTables(),async()=>{for(const t of contentTables())await t.clear();await db.entries.bulkAdd(cleanEntries);await db.assets.bulkAdd(assets);await db.positions.bulkAdd(d.positions);await db.preferences.put(allowedPrefs(d.prefs));await db.progress.bulkAdd(d.progress);await db.history.bulkAdd(d.history)})})}catch(e){restoring=false;throw e}recoverableEntries.clear();recoverablePatches.clear();dirtyPositions.clear();pendingDraftIds.clear();manualLegacyDraftIds.clear();prefsDirty=false;failedPreferenceFields.clear();window.dispatchEvent(new Event('study-library-replaced'));location.reload()}}
}

/**
 * Point-in-time version restore: restores a historical MVCC snapshot of `fileId`
 * into the active workspace without losing current history, preserving original
 * creation time and recording `restoredAt`.
 */
export async function restoreEntryFromVersion(fileId:string,versionId:string):Promise<Entry>{
 assertWrite()
 const versions=await listFileVersions(db.name,fileId)
 const target=versions.find(v=>v.versionId===versionId)
 if(!target)throw Error('Requested version was not found.')
 const snap=target.snapshot as Partial<Entry>
 const existing=get(fileId)
 const now=Date.now()
 const restored:Entry=sanitizeEntry({
  ...(existing ?? {}),
  ...snap,
  id:fileId,
  parentId:typeof snap.parentId==='string'?snap.parentId:(existing?.parentId ?? root),
  type:(snap.type ?? existing?.type ?? 'note') as Kind,
  name:typeof snap.name==='string'?snap.name:(typeof (snap as Record<string,unknown>).title==='string'?String((snap as Record<string,unknown>).title):(existing?.name ?? 'Restored Item')),
  updated:now,
  order:existing?.order ?? now,
 } as Entry)
 await put(restored)
 await recordFileVersion({
  workspaceId:db.name,
  entry:{...restored,title:restored.name,createdAt:target.createdAt,updatedAt:now},
  changeType:'restored',
  source:'browser',
  restoredAt:now,
 }).catch(()=>{})
 return restored
}

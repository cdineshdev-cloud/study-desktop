import {derivedTitle} from '../features/sticky/sticky-text'
import {isStickyColour} from '../features/sticky/sticky-palette'
import {rasterIdentity,exactStoredRaster} from '../storage/asset-dedup'
/** A bounded recovery journal, NOT committed library data and never exported.
 * This module uses the existing verified single-writer lock and current
 * selection. It never writes entries, assets, preferences or archive tables. */
import Dexie,{type Table} from 'dexie'
import {type Entry,type Asset,assertWrite,db,get,trashed,isCollection,stickyLinkedNoteId,STICKY_LABEL} from '../storage/store'
import {inspectRaster} from '../features/media/raster-inspect'
import {DEFAULT_LIBRARY,isPortableName,parseSelection,selectionRaw} from '../storage/library-pointer'
const MAX_DRAFT=16*1024*1024,MAX_TOTAL=64*1024*1024,MAX_COUNT=32
export const RECOVERY_DB='study-desktop-recovery-v1'
type Reservation=Readonly<{slot:string;token:symbol;revision:number}>
export type NestedStickyRecovery={destination:string;destinationBase?:string;name:string;colour:string;html:string}
export type RecoveryEdit={reservation?:Reservation;base?:Entry;row:Entry;html:string;assets:Map<string,Asset>;queued:Entry[];queueOpen?:boolean;nestedSticky?:NestedStickyRecovery;linkedOnly?:boolean;stickyId?:string}
type Identity={raw:string|null;key:string}
type RecoveryScope=Identity&{epoch:number;scope:string}
export type RecoverySummary={key:string;scope:string;ownerId:string;childId:string;title:string;bytes:number;revision:number;updated:number}
type Record=RecoverySummary&{version:1;ownerBase:string;childBase?:string;row:Entry;html:string;assets:Asset[];queued:Entry[];nestedSticky?:NestedStickyRecovery;linkedOnly?:boolean;stickyId?:string}
type RecoveryDb=Dexie&{drafts:Table<Record,string>;summaries:Table<RecoverySummary,string>;epochs:Table<{id:string;value:number},string>}
let recovery:RecoveryDb|undefined
function journalDb(){if(!recovery){recovery=new Dexie(RECOVERY_DB) as RecoveryDb;recovery.version(1).stores({drafts:'key,scope',summaries:'key,scope',epochs:'id'})}return recovery}
function identity(raw=selectionRaw()):Identity{const s=parseSelection(raw);return {raw,key:JSON.stringify([s.active.name,s.active.transcript,s.generation])}}
function checkIdentity(i:Identity){if(selectionRaw()!==i.raw)throw Error('The selected library changed. Recovery was not altered.')}
async function scopeOf(i:Identity):Promise<RecoveryScope>{
 const value=(await journalDb().epochs.get(i.key))?.value??0
 if(!Number.isSafeInteger(value)||value<0)throw Error('Recovery epoch is invalid.')
 checkIdentity(i);return {...i,epoch:value,scope:JSON.stringify([i.key,value])}
}
const keyFor=(scope:string,owner:string)=>JSON.stringify([scope,owner])
async function assertScope(s:RecoveryScope){assertWrite();checkIdentity(s);if(((await journalDb().epochs.get(s.key))?.value??0)!==s.epoch)throw Error('Recovery scope was replaced.');assertWrite()}
export const canonicalRecoveryEntry=(row:Entry)=>JSON.stringify(Object.keys(row).sort().map(k=>row[k as keyof Entry]===undefined?[k]:[k,row[k as keyof Entry]]))
const equal=(row:Entry|undefined,base:string|undefined)=>row?canonicalRecoveryEntry(row)===base:base===undefined
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[\w-]{1,100}$/.test(id)
/** Existing standalone legacy rows use ownerId === childId in the same
 * v1 recovery journal. Valid collection children cannot use this sentinel. */
function legacyStandalone(owner:Entry|undefined,row:Entry|undefined){
 return !!owner&&!!row&&owner.id===row.id&&owner.parentId===row.parentId&&owner.type===row.type&&
  ['note','concept','flowchart'].includes(owner.type)&&!owner.trash&&!row.trash&&
  (owner.label===STICKY_LABEL)===(row.label===STICKY_LABEL)&&
  (owner.parentId===''||get(owner.parentId)?.type==='folder'&&!trashed(owner.parentId))
}
function legacyCanonical(row:Entry){
 if(row.type!=='note'||row.label!==STICKY_LABEL)return canonicalRecoveryEntry(row)
 const {color,symbol,updated,...rest}=row
 return canonicalRecoveryEntry(rest as Entry)
}
function legacyEqual(row:Entry|undefined,base:string|undefined){return !!row&&legacyCanonical(row)===base}
function legacyLayout(row:Entry,base:Entry):Entry{
 if(base.type!=='note'||base.label!==STICKY_LABEL)return {...row}
 const merged={...row,updated:base.updated}
 for(const key of ['color','symbol'] as const){if(base[key]===undefined)delete merged[key];else merged[key]=base[key]}
 return merged
}
function compatible(owner:Entry|undefined,row:Entry|undefined){
 if(!owner||!row||row.parentId!==owner.id||row.trash)return false
 switch(owner.type){case 'notes':return row.type==='note'&&row.label!==STICKY_LABEL;case 'deck':return row.type==='card';case 'concepts':return row.type==='concept';case 'flowcharts':return row.type==='flowchart';case 'stickies':return row.type==='note'&&row.label===STICKY_LABEL;default:return false}
}

function snapshotBytes(r:Pick<Record,'ownerBase'|'childBase'|'row'|'html'|'assets'|'queued'|'nestedSticky'|'linkedOnly'|'stickyId'>){
 if(typeof r.html!=='string'||r.html.length>MAX_DRAFT/2||!Array.isArray(r.assets)||r.assets.length>128||!Array.isArray(r.queued)||r.queued.length>128)throw Error('Recovery draft exceeds safe limits.')
 let bytes=(r.ownerBase.length+(r.childBase?.length??0)+JSON.stringify(r.row).length+r.html.length+JSON.stringify(r.queued).length)*2
 if(r.nestedSticky!==undefined){
  const n=r.nestedSticky
  if(!n||typeof n.destination!=='string'||n.destination!==''&&!validId(n.destination)||typeof n.name!=='string'||n.name.length>160||typeof n.colour!=='string'||!isStickyColour(n.colour)||typeof n.html!=='string'||n.html.length>MAX_DRAFT/2||n.destination!==''&&typeof n.destinationBase!=='string'||n.destination===''&&n.destinationBase!==undefined)throw Error('Invalid nested sticky recovery.')
  bytes+=JSON.stringify(n).length*2
 }
 if(r.linkedOnly!==undefined&&(r.linkedOnly!==true||!validId(r.stickyId)||!r.nestedSticky))throw Error('Invalid linked sticky recovery mode.')
 if(r.stickyId!==undefined&&!r.linkedOnly)throw Error('Unexpected linked sticky recovery identity.')
 if(r.linkedOnly)bytes+=r.stickyId!.length*2+32
 const ids=new Set<string>()
 for(const a of r.assets){if(!a||!validId(a.id)||ids.has(a.id)||typeof a.name!=='string'||a.name.length>1000||!(a.blob instanceof Blob)||a.blob.size<=0||!/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(a.blob.type))throw Error('Invalid staged recovery attachment.');ids.add(a.id);bytes+=a.blob.size+(a.name.length+a.id.length)*2}
 if(bytes>MAX_DRAFT)throw Error('Recovery is limited to 16 MiB per draft. Save the file explicitly.')
 return bytes
}
function captured(ownerId:string,ownerBase:string,edit:RecoveryEdit){
 if(edit.queueOpen&&!edit.nestedSticky)throw Error('Recovery paused while the nested sticky editor is open. Finish or cancel it; the last checkpoint is retained.')
 const legacy=legacyStandalone(get(ownerId),edit.row)
 const data={ownerBase,childBase:edit.base&&(legacy?legacyCanonical(edit.base):canonicalRecoveryEntry(edit.base)),row:{...edit.row},html:edit.html,assets:[...edit.assets.values()].map(a=>({...a})),queued:edit.queued.map(x=>({...x})),...(edit.nestedSticky?{nestedSticky:{...edit.nestedSticky}}:{}),...(edit.linkedOnly?{linkedOnly:true,stickyId:edit.stickyId}:{})}
 if(!validId(ownerId)||!validId(data.row.id)||(!legacy&&!compatible(get(ownerId),data.row))||(data.queued.length>0&&get(ownerId)?.type!=='notes')||legacy&&(!edit.base||data.childBase!==ownerBase||edit.queueOpen||edit.nestedSticky!==undefined||edit.linkedOnly!==undefined||edit.stickyId!==undefined))throw Error('Invalid study recovery identity.')
 if((get(ownerId)?.type==='flowcharts'||legacy&&data.row.type==='flowchart')&&data.assets.length)throw Error('This editor does not support new attachments in recovery.')
 if(get(ownerId)?.type==='stickies'&&data.assets.some(a=>a.blob.type!=='image/webp'))throw Error('Unsupported staged recovery attachment for Sticky. Only verified WebP images are supported.')
 return {...data,bytes:snapshotBytes(data)}
}
function activeBase(r:Pick<Record,'ownerId'|'childId'|'ownerBase'|'childBase'|'row'|'queued'|'nestedSticky'|'linkedOnly'|'stickyId'>){
 const owner=get(r.ownerId),child=get(r.childId)
 if(r.ownerId===r.childId){
  if(!validId(r.childId)||!owner||!child||!legacyStandalone(owner,r.row)||trashed(owner.id)||r.queued.length||r.nestedSticky!==undefined||r.linkedOnly!==undefined||r.stickyId!==undefined||!r.childBase||r.ownerBase!==r.childBase||!legacyEqual(owner,r.ownerBase)||!legacyEqual(child,r.childBase))throw Error('The original standalone file changed or is unavailable. This recovery cannot overwrite it.')
  return child
 }
 if(!owner||trashed(owner.id)||!equal(owner,r.ownerBase)||!compatible(owner,r.row))throw Error('The original study file changed or is unavailable.')
 if(!validId(r.childId)||r.row.id!==r.childId||!compatible(owner,r.row)||!equal(child,r.childBase)||child&&(!compatible(owner,child)||trashed(child.id)))throw Error('The original study item changed or its ID is already used. This recovery cannot overwrite it.')
 if(r.linkedOnly&&(!child||r.childBase!==canonicalRecoveryEntry(r.row)||!validId(r.stickyId)||get(r.stickyId)||r.stickyId===r.childId||r.queued.length))throw Error('The linked sticky source changed or its recovery ID is already committed.')
 if(r.nestedSticky){const n=r.nestedSticky,dest=get(n.destination);if(owner.type!=='notes'||n.destination&&(!dest||dest.type!=='stickies'||trashed(dest.id)||!equal(dest,n.destinationBase)))throw Error('The open sticky destination changed or is unavailable.') }
 if(r.queued.length&&owner.type!=='notes')throw Error('Queued sticky drafts require the original Notes file.')
 const used=new Set([r.childId])
 for(const row of r.queued){const dest=get(row.parentId);if(!validId(row.id)||used.has(row.id)||row.type!=='note'||row.label!==STICKY_LABEL||row.trash||stickyLinkedNoteId(row)!==r.childId||get(row.id)||row.parentId&&(dest?.type!=='stickies'||trashed(dest.id)))throw Error('A queued sticky destination changed or its ID is already used.');used.add(row.id)}
 return child
}
async function validateSavedAttachmentRefs(html:string,assets:readonly Asset[]){
 if(!/data-asset/i.test(html))return
 const template=document.createElement('template');template.innerHTML=html
 const staged=new Set(assets.map(a=>a.id)),refs=[...new Set(Array.from(template.content.querySelectorAll<HTMLElement>('figure[data-asset]'),f=>f.dataset.asset??'').filter(a=>!staged.has(a)))]
 if(refs.length&&(await db.assets.bulkGet(refs)).some(x=>!x))throw Error('A referenced saved attachment is missing.')
}
async function validateRecord(r:Record,s:RecoveryScope){
 if(!r||r.version!==1||r.scope!==s.scope||r.key!==keyFor(s.scope,r.ownerId)||!validId(r.ownerId)||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.ownerBase!=='string'||r.childBase!==undefined&&typeof r.childBase!=='string'||snapshotBytes(r)!==r.bytes)throw Error('Recovery record is invalid or outside this library.')
 activeBase(r)
 const legacy=r.ownerId===r.childId
 if((get(r.ownerId)?.type==='flowcharts'||legacy&&r.row.type==='flowchart')&&r.assets.length)throw Error('Unsupported staged recovery attachment for this editor.')
 const [durableOwner,durableChild,...durableQueued]=await db.entries.bulkGet([r.ownerId,r.childId,...r.queued.map(x=>x.id)])
 if(r.linkedOnly&&(r.assets.length||r.html!==(get(r.childId)?.html??'')||await db.entries.get(r.stickyId!)))throw Error('The linked sticky recovery changed or is already committed.')
 if(r.nestedSticky?.destination&&!equal(await db.entries.get(r.nestedSticky.destination),r.nestedSticky.destinationBase))throw Error('The open sticky destination changed in saved storage.')
 const matches=legacy?legacyEqual:equal
 if(!matches(durableOwner,r.ownerBase)||!matches(durableChild,r.childBase)||durableQueued.some(Boolean))throw Error('Committed data changed. Recovery was not restored.')
 if(r.assets.length){
  const committed=await db.assets.bulkGet(r.assets.map(a=>a.id))
  for(let i=0;i<committed.length;i++)if(committed[i]){
   const a=r.assets[i]
   if(!legacy||await rasterIdentity(a.name,a.blob)!==a.id||!await exactStoredRaster(a.name,a.blob,committed[i]))throw Error('A staged attachment ID is already committed. Recovery cannot overwrite it.')
  }
 }
 // HD is a user-confirmed WebP choice, with no new journal wire fields.
 // Enforce the same staging envelope during recovery, plus the existing
 // whole-record budget and raster integrity checks.
 if(legacy&&r.assets.some(a=>a.blob.size>300000)&&r.assets.reduce((n,a)=>n+a.blob.size,0)>12*1024*1024)throw Error('HD recovery attachments exceed the safe draft budget.')
 for(const asset of r.assets){if((legacy||get(r.ownerId)?.type==='stickies')&&asset.blob.type!=='image/webp'||!inspectRaster(new Uint8Array(await asset.blob.arrayBuffer()),asset.blob.type,true).eligible)throw Error('A recovery attachment is damaged or unsupported. No partial restore was made.')}
 await validateSavedAttachmentRefs(r.html,r.assets)
 await assertScope(s);return activeBase(r)
}
let tail=Promise.resolve()
function serialize<T>(run:()=>Promise<T>){const result=tail.then(run);tail=result.then(()=>{},()=>{});return result}
const owners=new Map<string,symbol>()
const ownerSlot=(i:Identity,ownerId:string)=>JSON.stringify([i.key,ownerId])
export function releaseRecoveryReservation(edit:RecoveryEdit){const r=edit.reservation;if(r&&owners.get(r.slot)===r.token)owners.delete(r.slot)}

/** Pure UI scheduling calls only schedule(); blob/HTML snapshots happen at
 * checkpoint time, not on keystrokes. One recovery operation at a time. */
export function createNotesRecoveryJournal(ownerId:string,owner:Entry,read:()=>RecoveryEdit|null,onStatus:(status:string)=>void,expectedRevision?:number,reservation?:Reservation){
 const capturedIdentity=identity(),ownerBase=legacyStandalone(owner,owner)?legacyCanonical(owner):canonicalRecoveryEntry(owner),token=Symbol(ownerId)
 const slot=ownerSlot(capturedIdentity,ownerId)
 if(reservation){if(reservation.slot!==slot||reservation.revision!==expectedRevision||owners.get(slot)!==reservation.token)throw Error('Recovery reservation changed. Review it again.')}
 else if(expectedRevision!==undefined)throw Error('Explicit Restore reservation is required.')
 else if(owners.has(slot))throw Error('This recovery is already open in an editor.')
 owners.set(slot,token)
 // Capture the epoch once per edit, not anew on each async checkpoint.
 const scopeResult=scopeOf(capturedIdentity).then(value=>({value,error:undefined}),error=>({value:undefined,error}))
 const capturedScope=async()=>{const result=await scopeResult;if(!result.value)throw result.error;return result.value}
 let savedRevision=expectedRevision
 let timer:ReturnType<typeof setTimeout>|undefined,maxTimer:ReturnType<typeof setTimeout>|undefined,stopped=false,attempted=expectedRevision!==undefined
 const stopTimers=()=>{clearTimeout(timer);clearTimeout(maxTimer);timer=maxTimer=undefined}
 let finishing:Promise<void>|undefined
 const current=()=>!stopped&&!finishing&&owners.get(slot)===token
 const write=()=>{
  stopTimers();if(!current())return Promise.resolve(false)
  const edit=read()
  if(!edit){
   return serialize(async()=>{if(!current()||savedRevision===undefined)return false;assertWrite();const s=await capturedScope();await assertScope(s);const database=journalDb(),key=keyFor(s.scope,ownerId)
    await database.transaction('rw',[database.drafts,database.summaries],async()=>{if(!current())return;checkIdentity(s);const row=await database.summaries.get(key);if(row?.revision!==savedRevision)throw Error('Recovery changed.');if(!current())return;await database.drafts.delete(key);await database.summaries.delete(key)})
    savedRevision=undefined;if(current())onStatus('No unsaved changes.');return true
   }).catch(e=>{if(current())onStatus('Recovery could not be cleared: '+(e as Error).message);return false})
  }
  if(edit.queueOpen&&!edit.nestedSticky){onStatus('Recovery paused while the sticky draft is open; the last checkpoint is retained.');return Promise.resolve(false)}
  let data:ReturnType<typeof captured>
  try{data=captured(ownerId,ownerBase,edit)}catch(e){onStatus((e as Error).message);return Promise.resolve(false)}
  attempted=true
  return serialize(async()=>{
   if(!current())return false
   assertWrite();const s=await capturedScope();await assertScope(s);if(!current())return false
   const database=journalDb(),key=keyFor(s.scope,ownerId)
   activeBase({...data,ownerId,childId:data.row.id})
   // The recovery queue is also the saved-asset purge fence. If a checkpoint
   // was queued after deletion, refuse a missing saved ref rather than replace
   // the previous valid checkpoint with an unrestorable one.
   await validateSavedAttachmentRefs(data.html,data.assets);await assertScope(s);if(!current())return false
   let committedRevision:number|undefined
   await database.transaction('rw',[database.drafts,database.summaries,database.epochs],async()=>{
    if(!current())return
    checkIdentity(s);const epoch=(await database.epochs.get(s.key))?.value??0;if(epoch!==s.epoch)throw Error('Recovery library was replaced.')
    const rows=await database.summaries.toArray(),previous=rows.find(r=>r.key===key)
    if(rows.length>MAX_COUNT||rows.some(r=>!Number.isSafeInteger(r.bytes)||r.bytes<0||r.bytes>MAX_DRAFT))throw Error('Recovery index is invalid. No draft was overwritten.')
    if(previous?.revision!==savedRevision)throw Error('A different recovery draft already exists. Restore or discard it first.')
    if(rows.filter(r=>r.key!==key).length>=MAX_COUNT||rows.filter(r=>r.key!==key).reduce((n,r)=>n+r.bytes,0)+data.bytes>MAX_TOTAL)throw Error('Recovery space is full. Save your file or explicitly discard older recovery drafts.')
    if(!current())return
    const summary:RecoverySummary={key,scope:s.scope,ownerId,childId:data.row.id,title:(data.row.name|| (data.row.label===STICKY_LABEL?derivedTitle(data.html):'')).slice(0,180),bytes:data.bytes,revision:(previous?.revision??0)+1,updated:Date.now()}
    await database.drafts.put({...summary,...data,version:1});await database.summaries.put(summary);committedRevision=summary.revision
   })
   if(committedRevision!==undefined)savedRevision=committedRevision
   if(current()&&!timer&&!maxTimer)onStatus('Recovery checkpoint kept locally. Save is still required.');return current()
  }).catch(e=>{if(current())onStatus('Recovery unavailable: '+(e instanceof Error?e.message:'Local storage error')+'. Keep this tab open and Save.');return false})
 }
 const schedule=()=>{if(!current())return;if(!timer&&!maxTimer)onStatus('Recovery checkpoint pending. Save is still required.');clearTimeout(timer);timer=setTimeout(()=>void write(),500);maxTimer??=setTimeout(()=>void write(),2000)}
 const finish=()=>{
  if(finishing)return finishing
  if(stopped)return Promise.resolve()
  stopTimers()
  // Keep the owner token reserved throughout cleanup, including failure.
  // While finishing, scheduled/in-flight writes cannot begin a new checkpoint.
  const result=serialize(async()=>{assertWrite();const s=await capturedScope();await assertScope(s);const key=keyFor(s.scope,ownerId),database=journalDb()
   await database.transaction('rw',[database.drafts,database.summaries],async()=>{
    if(owners.get(slot)!==token)throw Error('A newer draft is open.')
    checkIdentity(s);const existing=await database.summaries.get(key),record=await database.drafts.get(key)
    if(owners.get(slot)!==token)throw Error('A newer draft is open.')
    // An already-completed cleanup is idempotent. Never erase mismatched
    // existing revisions or an incomplete/orphan record.
    if(!existing&&!record)return
    if(!existing||!record||existing.revision!==savedRevision||record.revision!==savedRevision)throw Error('A newer or incomplete recovery draft exists. Review it before discarding.')
    await database.drafts.delete(key);await database.summaries.delete(key)
   })
   stopped=true;savedRevision=undefined;if(owners.get(slot)===token)owners.delete(slot);window.dispatchEvent(new Event('study-recovery-resolved'))
  })
  const pending=result.finally(()=>{if(finishing===pending)finishing=undefined}).catch(error=>{if(current())schedule();throw error})
  finishing=pending
  // Failure deliberately leaves the original owner token live; callers can
  // retry explicit cleanup or keep editing and checkpoint normally.
  return pending
 }

 return {schedule,checkpoint:write,finish,abandon:()=>{stopTimers();stopped=true;if(owners.get(slot)===token)owners.delete(slot)},hasAttempted:()=>attempted}
}
export type RecoveryOffer={summary:RecoverySummary;restorable:boolean;reason?:string}
export async function noteRecoveryOffer(ownerId:string):Promise<RecoveryOffer|undefined>{
 return serialize(async()=>{
  assertWrite();const s=await scopeOf(identity()),database=journalDb(),key=keyFor(s.scope,ownerId),summary=await database.summaries.get(key)
  if(!summary)return
  const r=await database.drafts.get(key)
  try{if(!r||r.revision!==summary.revision)throw Error('Incomplete recovery record.');await validateRecord(r,s);return {summary,restorable:true}}
  catch(e){return {summary,restorable:false,reason:e instanceof Error?e.message:'Recovery is unavailable.'}}
 })
}
export async function restoreNotesRecovery(offer:RecoveryOffer):Promise<RecoveryEdit>{
 return serialize(async()=>{
  assertWrite();const s=await scopeOf(identity()),database=journalDb(),slot=ownerSlot(s,offer.summary.ownerId),key=keyFor(s.scope,offer.summary.ownerId)
  if(offer.summary.scope!==s.scope||offer.summary.key!==key||owners.has(slot))throw Error('Recovery is outside this library or already open in an editor.')
  const [summary,r]=await Promise.all([database.summaries.get(key),database.drafts.get(key)])
  if(!summary||!r||summary.revision!==offer.summary.revision||r.revision!==summary.revision)throw Error('Recovery changed. Reopen the recovery choices.')
  await validateRecord(r,s)
  const [latestSummary,latest]=await Promise.all([database.summaries.get(key),database.drafts.get(key)])
  await assertScope(s)
  if(!latestSummary||!latest||latestSummary.revision!==summary.revision||latest.revision!==r.revision||owners.has(slot))throw Error('Recovery changed. Review it again.')
  // Resolve the latest immutable map reference, not the one taken before IO.
  const base=activeBase(r),token=Symbol(r.ownerId)
  const edit:RecoveryEdit={base,row:r.ownerId===r.childId&&base?legacyLayout(r.row,base):{...r.row},html:r.html,assets:new Map(r.assets.map(a=>[a.id,{...a}])),queued:r.queued.map(x=>({...x})),...(r.nestedSticky?{nestedSticky:{...r.nestedSticky},queueOpen:true}:{}),...(r.linkedOnly?{linkedOnly:true,stickyId:r.stickyId}:{}),reservation:{slot,token,revision:r.revision}}
  owners.set(slot,token);return edit
 })
}
export async function discardNotesRecovery(summary:RecoverySummary){
 return serialize(async()=>{
  assertWrite();const s=await scopeOf(identity());if(summary.scope!==s.scope||summary.key!==keyFor(s.scope,summary.ownerId))throw Error('Recovery belongs to another library.')
  const slot=ownerSlot(s,summary.ownerId);if(owners.has(slot))throw Error('This recovery draft is open in an editor. Save or Cancel it there first.')
  const database=journalDb();await database.transaction('rw',[database.drafts,database.summaries],async()=>{checkIdentity(s);const row=await database.summaries.get(summary.key);if(!row||row.revision!==summary.revision)throw Error('Recovery changed. Review it again.');if(owners.has(slot))throw Error('This recovery draft is open in an editor. Save or Cancel it there first.');await database.drafts.delete(summary.key);await database.summaries.delete(summary.key)});window.dispatchEvent(new Event('study-recovery-resolved'))
 })
}
/** Resolve a review route without loading any draft attachment bytes.
 * Standalone legacy files use the existing owner==child journal sentinel;
 * collection recovery keeps its independent existing owner route. */
export function recoveryReviewOwner(summary:RecoverySummary):Entry|undefined{
 if(!validId(summary.ownerId)||!validId(summary.childId)||summary.key!==keyFor(summary.scope,summary.ownerId))return
 try{const [library,epoch]=JSON.parse(summary.scope);if(library!==identity().key||!Number.isSafeInteger(epoch)||epoch<0)return}catch{return}
 const owner=get(summary.ownerId)
 if(!owner||trashed(owner.id))return
 if(summary.ownerId===summary.childId)return legacyStandalone(owner,owner)?owner:undefined
 return isCollection(owner.type)?owner:undefined
}
/** Recheck the exact current library/epoch and durable summary before opening
 * any editor. Restore itself still performs full base/bytes validation. */
export async function confirmRecoveryReviewOwner(summary:RecoverySummary):Promise<string>{
 assertWrite();const s=await scopeOf(identity())
 if(summary.scope!==s.scope||summary.key!==keyFor(s.scope,summary.ownerId))throw Error('Recovery belongs to another library.')
 const current=await journalDb().summaries.get(summary.key)
 await assertScope(s)
 if(!current||current.revision!==summary.revision||current.scope!==s.scope||current.ownerId!==summary.ownerId||current.childId!==summary.childId||!recoveryReviewOwner(current))throw Error('The recovery owner changed or is unavailable. Saved content was not changed.')
 return current.ownerId
}
export async function currentRecoverySummaries(){assertWrite();const s=await scopeOf(identity());return journalDb().summaries.where('scope').equals(s.scope).toArray()}
/** Store calls only after the user-approved replacement has been verified
 * and its own exclusive/frozen guard is held. Refuse unresolved drafts.
 * Same-DB clear/legacy restore increments this recovery-only epoch before
 * touching content; a failed content transaction leaves no recovery removed. */
export async function prepareRecoveryReplacement(expectedRaw:string|null,bumpEpoch:boolean,guardedAssetDelete?:()=>Promise<void>){
 if(bumpEpoch&&guardedAssetDelete)throw Error('An asset deletion cannot replace a recovery scope.')
 return serialize(async()=>{
  if(selectionRaw()!==expectedRaw)throw Error('The active library changed before replacement.')
  const database=journalDb();let i:Identity
  try{i=identity(expectedRaw)}catch(e){if(await database.summaries.count()||await database.drafts.count())throw Error('Unresolved recovery drafts exist; the library identity is unreadable. Preserve them before recovery.');if(bumpEpoch||guardedAssetDelete)throw e;return}
  await database.transaction('rw',[database.epochs,database.summaries,database.drafts],async()=>{
   checkIdentity(i);const epoch=(await database.epochs.get(i.key))?.value??0,scope=JSON.stringify([i.key,epoch])
   if(!Number.isSafeInteger(epoch)||epoch<0)throw Error('Recovery epoch is invalid.')
   if(await database.summaries.where('scope').equals(scope).count()||await database.drafts.where('scope').equals(scope).count())throw Error('Restore or explicitly discard unresolved Recovery drafts before replacing or clearing the library.')
   if(bumpEpoch){if(epoch>=Number.MAX_SAFE_INTEGER)throw Error('Recovery epoch is exhausted.');await database.epochs.put({id:i.key,value:epoch+1})}
  })
  // Hold the serialized recovery fence until the separate content transaction
  // commits. Journal checkpoint/restore/discard cannot interleave.
  if(guardedAssetDelete){checkIdentity(i);await guardedAssetDelete()}
 })
}


/** Inactive library deletion must never erase (or orphan) a recovery draft
 * from any generation. Read only bounded primary/index keys, not draft bodies
 * or image bytes. Opening an absent journal aborts creation. */
async function existingRecoveryConnection(signal?:AbortSignal):Promise<IDBDatabase|null>{
 signal?.throwIfAborted()
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open(RECOVERY_DB);let absent=false,settled=false
  const clean=()=>signal?.removeEventListener('abort',abort)
  const finish=(value:IDBDatabase|null)=>{if(settled){value?.close();return}settled=true;clean();resolve(value)}
  const fail=(error:unknown)=>{if(settled)return;settled=true;clean();reject(error)}
  const abort=()=>fail(signal?.reason??new DOMException('Compaction cancelled','AbortError'))
  // IDB open is non-cancellable while queued. Still abort any late creation
  // and close any late success, including after an optional budget expires.
  r.onupgradeneeded=()=>{absent=true;r.transaction?.abort()}
  r.onblocked=()=>fail(Error('Recovery storage is blocked; the retained library was not deleted.'))
  r.onerror=()=>{if(absent)finish(null);else fail(Error('Recovery storage could not be verified; the retained library was not deleted.'))}
  r.onsuccess=()=>{if(absent){r.result.close();finish(null)}else finish(r.result)}
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort()
 })
}
function recoveryKeyLibrary(key:IDBValidKey,indexScope?:IDBValidKey){
 const bad=()=>Error('Recovery journal identity is unreadable; the retained library was not deleted.')
 try{
  if(typeof key!=='string'||key.length>2048)throw bad()
  const outer=JSON.parse(key)
  if(!Array.isArray(outer)||outer.length!==2||typeof outer[0]!=='string'||!validId(outer[1])||indexScope!==undefined&&indexScope!==outer[0])throw bad()
  const scope=JSON.parse(outer[0])
  if(!Array.isArray(scope)||scope.length!==2||typeof scope[0]!=='string'||!Number.isSafeInteger(scope[1])||scope[1]<0)throw bad()
  const identity=JSON.parse(scope[0])
  if(!Array.isArray(identity)||identity.length!==3||!Number.isSafeInteger(identity[2])||identity[2]<0||!((identity[0]===DEFAULT_LIBRARY&&identity[1]===null)||(isPortableName(identity[0])&&typeof identity[1]==='string'&&/^[0-9a-f]{64}$/.test(identity[1])&&identity[2]>=1)))throw bad()
  return identity[0] as string
 }catch{throw bad()}
}
function recoveryKeyPairs(source:IDBObjectStore|IDBIndex,indexed=false):Promise<{key:IDBValidKey;indexScope?:IDBValidKey}[]>{
 return new Promise((resolve,reject)=>{
  const rows:{key:IDBValidKey;indexScope?:IDBValidKey}[]=[],request=source.openKeyCursor()
  request.onerror=()=>reject(request.error??Error('Recovery journal key read failed.'))
  request.onsuccess=()=>{
   const cursor=request.result;if(!cursor){resolve(rows);return}
   if(rows.length>=MAX_COUNT){reject(Error('Recovery journal exceeds safe bounds; the retained library was not deleted.'));return}
   try{rows.push({key:cursor.primaryKey,...(indexed?{indexScope:cursor.key}:{})});cursor.continue()}catch(e){reject(e)}
  }
 })
}
/** Read only bounded primary/index keys and identify every library with any
 * unresolved draft, including orphan records and old generations. */
async function protectedRecoveryLibraries(signal?:AbortSignal){
 const protectedNames=new Set<string>(),connection=await existingRecoveryConnection(signal)
 try{
  signal?.throwIfAborted()
  if(connection){
   if(connection.objectStoreNames.length!==3||!['drafts','summaries','epochs'].every(t=>connection.objectStoreNames.contains(t)))throw Error('Recovery storage schema is unreadable; the retained library was not deleted.')
   const tx=connection.transaction(['drafts','summaries','epochs'],'readonly')
   const done=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('Recovery journal read failed.'));tx.onerror=()=>{}})
   const abort=()=>{try{tx.abort()}catch{/* transaction may already be complete */}}
   signal?.addEventListener('abort',abort,{once:true})
   try{
    if(signal?.aborted){abort();signal.throwIfAborted()}
    const epochs=tx.objectStore('epochs'),stores=['drafts','summaries'].map(table=>tx.objectStore(table))
    if(epochs.keyPath!=='id'||epochs.autoIncrement||epochs.indexNames.length!==0)throw Error('Recovery storage schema is unreadable; the retained library was not deleted.')
    for(const store of stores)if(store.keyPath!=='key'||store.autoIncrement||store.indexNames.length!==1||!store.indexNames.contains('scope')||store.index('scope').keyPath!=='scope'||store.index('scope').unique||store.index('scope').multiEntry)throw Error('Recovery storage schema is unreadable; the retained library was not deleted.')
    const reads=stores.map(store=>Promise.all([recoveryKeyPairs(store),recoveryKeyPairs(store.index('scope'),true)]))
    const pairs=await Promise.all(reads);await done;signal?.throwIfAborted()
    for(const [primary,indexed] of pairs){
     const seen=new Set(primary.map(x=>x.key))
     if(primary.length!==indexed.length||indexed.some(x=>!seen.delete(x.key)))throw Error('Recovery journal index is inconsistent; the retained library was not deleted.')
     for(const row of indexed)protectedNames.add(recoveryKeyLibrary(row.key,row.indexScope))
    }
   }catch(e){await done.catch(()=>{});throw e}finally{signal?.removeEventListener('abort',abort)}
  }
 }finally{connection?.close()}
 return protectedNames
}
/** A normal selection switch may compact only confirmed-missing metadata refs
 * without unresolved recovery. Any unreadable/uncertain journal throws so the
 * caller preserves every prior ref. No journal/selection writes. */
export async function recoveryProtectedLibraryNames(check:()=>void,signal?:AbortSignal){
 // Optional only: the normal switch already passed the serialized active
 // recovery check, and its exclusive writer freeze excludes new app writes.
 // This readonly abortable scan must not extend the recovery writer queue.
 check();signal?.throwIfAborted()
 const names=await protectedRecoveryLibraries(signal)
 check();signal?.throwIfAborted();return names
}
/** Called only with the existing exclusive workspace lock plus committed
 * writers frozen. Keep the recovery queue fenced until the IDB deletion
 * fully settles; do not touch any recovery tables or the selection pointer. */
export async function guardRetainedLibraryDeletion(name:string,check:()=>void,remove:()=>Promise<void>){
 return serialize(async()=>{
  check()
  if((await protectedRecoveryLibraries()).has(name))throw Error('This retained library has unresolved Recovery drafts. Preserve or resolve them before deleting it.')
  check();await remove()
 })
}

export const createStudyRecoveryJournal=createNotesRecoveryJournal
export const studyRecoveryOffer=noteRecoveryOffer
export const restoreStudyRecovery=restoreNotesRecovery
export const discardStudyRecovery=discardNotesRecovery

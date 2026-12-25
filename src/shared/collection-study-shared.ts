import {createStudyRecoveryJournal,releaseRecoveryReservation} from '../recovery/notes-recovery'
import type {RestoredCollectionDraft} from '../recovery/collection-recovery'
import {saveCollectionItemWithProgress} from './manual-save-progress'
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {get,kids,match,norm,put,markDraftPending,markDraftSaved,toast,type Asset,type Entry,type Kind,type StudyChange} from '../storage/store'
import {COLLECTION_NEW_ITEM,displayFileName,notifyCollectionDraftActions,registerCollectionDraftActions,registerCollectionGuard} from '../desktop/collection-routing'
export type StudyCollectionProps={id:string;childId?:string;onOpenChild:(id?:string)=>void;active?:boolean}
export function useStudyCollectionRows(id:string,kind:Kind,query:string){
 const [rev,setRev]=useState(0)
 useEffect(()=>{const changed=(e:Event)=>{const d=(e as CustomEvent<StudyChange>).detail;if(!d||d.kind==='entries'&&(d.parents.includes(id)||d.ids.includes(id)))setRev(n=>n+1)};window.addEventListener('study-change',changed);return()=>window.removeEventListener('study-change',changed)},[id])
 const all=useMemo(()=>kids(id).filter(x=>x.type===kind).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id)),[id,kind,rev])
 const q=norm(query),[result,setResult]=useState<{all:Entry[];q:string;rows:Entry[]}|null>(null)
 useEffect(()=>{if(!q){setResult(null);return}let stopped=false,i=0,timer=0;const rows:Entry[]=[];const step=()=>{if(stopped)return;const until=performance.now()+6,limit=Math.min(all.length,i+128);if(i<limit){do{const x=all[i++];if(match(x,q))rows.push(x)}while(i<limit&&performance.now()<until)}if(i>=all.length)setResult({all,q,rows});else timer=window.setTimeout(step,0)};timer=window.setTimeout(step,75);return()=>{stopped=true;clearTimeout(timer)}},[q,all])
 const searching=!!q&&!(result?.all===all&&result.q===q)
 return {all,rows:q?(searching?[]:result!.rows):all,searching}
}
export function useCollectionPager<T>(rows:T[],query:string,size=48){
 const [page,setPage]=useState(0);useLayoutEffect(()=>setPage(0),[query])
 const last=Math.max(0,Math.ceil(rows.length/size)-1),index=Math.min(page,last)
 const visible=useMemo(()=>rows.slice(index*size,(index+1)*size),[rows,index,size])
 return {page:index,last,visible,previous:()=>setPage(p=>Math.max(0,p-1)),next:()=>setPage(p=>Math.min(last,p+1))}
}
/** Explicit-save only. Owner marker protects a new unsaved ID from backup or
 * collection deletion; item marker protects an existing child from mutation. */
export function useManualStudyDraft(owner:string,initial:Entry,expected:Entry|undefined,onBack:()=>void,recovered?:RestoredCollectionDraft,onEditorOpened?:()=>void,onEditorClosed?:()=>void){
 // Capture the immutable expected record once; parent subscriptions can
 // replace the child prop while this draft is open. Never bless stale data.
 const expectedRef=useRef(recovered?.edit.base??expected)
 // Keep the current editor route separate from a base advanced by a partial
 // Save: a newly created child can remain in its original @new draft route.
 const originalRoute=useRef(expectedRef.current?.id??COLLECTION_NEW_ITEM).current
 const [value,setValue]=useState(initial),current=useRef(value),[dirty,setDirty]=useState(!!recovered),dirtyRef=useRef(!!recovered)
 const [busy,setBusy]=useState(false),busyRef=useRef(false),savingWrite=useRef(false),[attachmentBusy,setAttachmentBusy]=useState(false),attachmentRef=useRef(false),[error,setError]=useState('')
 const staged=useRef(new Map<string,Asset>(recovered?.edit.assets)),back=useRef(onBack);back.current=onBack
 const saveAction=useRef<()=>Promise<boolean>>(async()=>false)
 const journal=useRef<ReturnType<typeof createStudyRecoveryJournal>|null>(null),[recoveryStatus,setRecoveryStatus]=useState(recovered?'Recovery restored into an unsaved draft. Save to commit.':'')
 const closeRecoveryRef=useRef(onEditorClosed);closeRecoveryRef.current=onEditorClosed
 const recoveryLive=useRef(false)
 const beginJournal=(restored?:RestoredCollectionDraft)=>{
  if(journal.current)return true;const file=get(owner);if(!file)return false
  try{journal.current=createStudyRecoveryJournal(owner,file,()=>dirtyRef.current?{base:expectedRef.current,row:current.current,html:current.current.html??'',assets:staged.current,queued:[]}:null,status=>{if(recoveryLive.current)setRecoveryStatus(status)},restored?.revision,restored?.edit.reservation);return true}
  catch{if(restored)releaseRecoveryReservation(restored.edit);setRecoveryStatus('Recovery unavailable. Keep this tab open and Save.');return false}
 }
 useEffect(()=>{
  onEditorOpened?.();recoveryLive.current=true
  if(recovered){markDraftPending(owner);markDraftPending(initial.id);notifyCollectionDraftActions(owner)}
  beginJournal(recovered)
  const checkpoint=()=>{if(journal.current)void journal.current.checkpoint()},hidden=()=>{if(document.hidden)checkpoint()}
  window.addEventListener('pagehide',checkpoint);document.addEventListener('visibilitychange',hidden)
  return()=>{recoveryLive.current=false;window.removeEventListener('pagehide',checkpoint);document.removeEventListener('visibilitychange',hidden);journal.current?.abandon();closeRecoveryRef.current?.()}
 },[owner,initial.id])
 async function finishRecovery(){const current=journal.current;if(!current)return;if(current.hasAttempted())await current.finish();else current.abandon();if(journal.current===current)journal.current=null}
 const mark=()=>{if(!dirtyRef.current){dirtyRef.current=true;markDraftPending(owner);markDraftPending(initial.id);setDirty(true)}}
 const clear=()=>{dirtyRef.current=false;markDraftSaved(owner);markDraftSaved(initial.id);staged.current.clear();setDirty(false);notifyCollectionDraftActions(owner)}
 // Inert/disabled UI prevents fresh typing, but a rich editor may still
 // deliver a final queued transaction while the durable Save is in flight.
 const change=(fields:Partial<Entry>)=>{if(busyRef.current&&!savingWrite.current)return;const next={...current.current,...fields};if(Object.entries(fields).every(([k,v])=>Object.is(current.current[k as keyof Entry],v)))return;const publish=!dirtyRef.current||next.name!==current.current.name;current.current=next;mark();setValue(next);setError('');if(publish)notifyCollectionDraftActions(owner);journal.current?.schedule()}
 // Queue ownership begins before image decoding/optimization, not at
 // insertion into the rich body. A clean editor must not lose pending
 // media when another Finder window tries to Trash the owning file.
 const setAttBusy=(v:boolean)=>{attachmentRef.current=v;setAttachmentBusy(v)
  if(v){markDraftPending(owner);markDraftPending(initial.id)}
  else if(!dirtyRef.current){markDraftSaved(owner);markDraftSaved(initial.id)}
  else journal.current?.schedule()
 }
 const canLeave=async(confirmDiscard=true)=>{if(busyRef.current||attachmentRef.current){toast('Wait for the current save or attachment to finish.');return false}if(confirmDiscard&&dirtyRef.current&&!window.confirm('Discard unsaved changes to this item?'))return false
  busyRef.current=true;setBusy(true)
  try{await finishRecovery();clear();return true}catch{setError('Recovery could not be discarded. Keep editing or retry.');return false}finally{busyRef.current=false;setBusy(false)}
 }
 const cancel=async()=>{if(await canLeave())back.current()}
 useEffect(()=>{const unregister=registerCollectionGuard(owner,{canLeave:()=>canLeave(),handleBack:async()=>{await cancel();return true}});const unregisterActions=registerCollectionDraftActions(owner,{getDraft:()=>{const file=get(owner);return dirtyRef.current&&file?{name:displayFileName(file),childId:originalRoute,childName:current.current.name.trim()||('Untitled '+initial.type)}:undefined},save:()=>saveAction.current(),discard:async()=>{if(!await canLeave(false))return false;back.current();return true}});return()=>{unregisterActions();unregister();markDraftSaved(owner);markDraftSaved(initial.id);staged.current.clear()}},[owner,initial.id])
 const commit=async(fields:Partial<Entry>={},after?:(saved:Entry)=>void)=>{
  if(busyRef.current||attachmentRef.current){setError('Wait for the current save or attachment to finish.');return false}busyRef.current=true;savingWrite.current=true;setBusy(true);setError('')
  const captured=current.current,expected=expectedRef.current
  const unlock=()=>{savingWrite.current=false;busyRef.current=false;setBusy(false)}
  try{
   const snapshot={...captured,...fields,updated:Date.now()}
   if(!snapshot.name.trim())throw Error('Enter a title.')
   // A clean existing edit is only a close, not a gratuitous rewrite.
   const shouldWrite=!expected||dirtyRef.current;const saved=shouldWrite?await saveCollectionItemWithProgress(snapshot,[...staged.current.values()],expected):expected!
   let recoveryCleared=true
   try{await finishRecovery()}catch{journal.current?.abandon();journal.current=null;recoveryCleared=false;toast('Item saved. Old recovery cleanup failed; it cannot overwrite saved data.')}
   if(current.current!==captured){
    // Only the captured snapshot was committed. Keep the same editor route,
    // and use the newly committed immutable row as the next expected base.
    expectedRef.current=saved
    // Referenced staged assets are now durable; don't add those IDs again.
    if(staged.current.size&&saved.html?.includes('data-asset')){const t=document.createElement('template');t.innerHTML=saved.html;for(const figure of t.content.querySelectorAll('figure[data-asset]'))staged.current.delete(figure.getAttribute('data-asset')!)}
    mark()
    if(recoveryCleared){if(beginJournal())void journal.current?.checkpoint()}
    else setRecoveryStatus('Recovery paused after saved checkpoint cleanup failed. Keep this tab open and Save newer changes explicitly.')
    setError('Earlier version saved. Newer changes are still unsaved. Choose Save again.')
    notifyCollectionDraftActions(owner);unlock();return false
   }
   if(shouldWrite&&initial.type==='concept')toast('Saved locally.')
   clear();unlock();after?.(saved);return shouldWrite
  }catch(e){setError(e instanceof Error?e.message:'Could not save. Your draft is still open.');unlock();return false}
 }
 const remove=async(after:()=>void)=>{
  const originalExpected=expectedRef.current
  if(!originalExpected||dirtyRef.current||busyRef.current||attachmentRef.current)return
  if(!window.confirm('Move this item to Trash?'))return
  busyRef.current=true;setBusy(true);setError('')
  try{if(get(originalExpected.id)!==originalExpected)throw Error('This item changed. Reopen it before deleting.');await put({...originalExpected,trash:Date.now()});try{await finishRecovery()}catch{journal.current?.abandon();journal.current=null}clear();busyRef.current=false;setBusy(false);after()}
  catch(e){setError(e instanceof Error?e.message:'Could not move this item to Trash.');busyRef.current=false;setBusy(false)}
 }
 return {value,dirty,busy,attachmentBusy,error,recoveryStatus,staged,change,setAttBusy,cancel,commit,remove,saveAction,currentValue:()=>current.current,showError:setError}
}

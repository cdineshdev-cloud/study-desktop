import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react'
import {modal} from '../shared/common'
import {unsaved,get,title,trashed,toast} from '../storage/store'
import {draft,draftStatus,saveDraft} from '../shared/editor/drafts'
import {getCollectionDraftActionsSnapshot,subscribeCollectionDraftActions,saveCollectionDraft,discardCollectionDraft,canDiscardCollectionDraft,collectionDraftRevision,displayFileName,type CollectionDraftAction} from '../desktop/collection-routing'
import {hasActiveOperations} from '../shared/operation-progress'
import {requestSafeOfflineReload,offlinePreparation,checkOfflineUpdate} from './pwa'

type LegacyReview={ownerId:string,name:string,saving:boolean}
const EMPTY_LEGACY:readonly LegacyReview[]=[]
let legacyCache:readonly LegacyReview[]=EMPTY_LEGACY
function getLegacyRows(){
 const next:LegacyReview[]=[]
 for(const [ownerId,fields] of draft){const x=get(ownerId);if(x&&!trashed(ownerId))next.push({ownerId,name:displayFileName({...x,name:fields.name?.trim()||title(x)}),saving:draftStatus(ownerId)==='saving'})}
 if(legacyCache.length!==next.length||next.some((x,i)=>{const old=legacyCache[i];return !old||x.ownerId!==old.ownerId||x.name!==old.name||x.saving!==old.saving}))legacyCache=next
 return legacyCache
}
function subscribeLegacy(notify:()=>void){window.addEventListener('study-draft-change',notify);window.addEventListener('study-change',notify);return()=>{window.removeEventListener('study-draft-change',notify);window.removeEventListener('study-change',notify)}}
const focusOwner=(ownerId:string)=>window.dispatchEvent(new CustomEvent('study-focus-collection-draft',{detail:{ownerId}}))
const nextFrame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
const afterFrame=async()=>{await nextFrame();await nextFrame()}
const rowTitle=(row:CollectionDraftAction|LegacyReview)=>row.name+('childName' in row&&row.childName?' · '+row.childName:'')
function hasReviewRows(){return !!(getCollectionDraftActionsSnapshot().length||getLegacyRows().length)}
function openLater(fn:()=>void){setTimeout(fn,0)}
function reviewStillCurrent(row:CollectionDraftAction){return getCollectionDraftActionsSnapshot().includes(row)}
function localBlocker(){
 if(unsaved()||draft.size||getCollectionDraftActionsSnapshot().length)return 'Finish unsaved work before restarting.'
 if(document.querySelector('[data-attachment-busy]')||hasActiveOperations())return 'Wait for the current operation to finish.'
 if(document.querySelectorAll('dialog[open]').length!==1)return 'Close other dialogs first.'
}
async function verifySavedState(){
 try{const {currentRecoverySummaries}=await import('../recovery/notes-recovery')
  if((await currentRecoverySummaries()).length)return 'Finish reviewing your unsaved work before restarting.'
 }catch{return 'Could not verify your saved work. Keep Study Desktop open and try again.'}
}

const subscribeOffline=(notify:()=>void)=>{window.addEventListener('study-offline-status',notify);return()=>window.removeEventListener('study-offline-status',notify)}
function RestartPrompt({close,closeOnly}:{close:()=>void;closeOnly:boolean}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[safeToClose,setSafeToClose]=useState(false),run=useRef(false),panel=useRef<HTMLDivElement>(null),live=useRef(true)
 const state=useSyncExternalStore(subscribeOffline,offlinePreparation,offlinePreparation)
 const waiting=state==='update-waiting',resolved=closeOnly&&state==='ready',reviewPending=closeOnly&&!waiting&&!resolved
 const compact=matchMedia('(pointer: coarse)').matches||matchMedia('(display-mode: standalone)').matches
 const attempt=waiting&&safeToClose
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 // Never show a stale approval after a foreground or controller transition.
 useEffect(()=>{setSafeToClose(false);setMessage('')},[state])
 useEffect(()=>{const invalidate=()=>{setSafeToClose(false);setMessage('')};window.addEventListener('pageshow',invalidate);return()=>window.removeEventListener('pageshow',invalidate)},[])
 const confirmAction=async()=>{
  if(run.current)return
  if(hasReviewRows()){close();openLater(openUnsavedReview);return}
  run.current=true;setBusy(true);setSafeToClose(false);setMessage('Checking…')
  try{if(reviewPending){const result=await checkOfflineUpdate();if(live.current)setMessage(result);return}
   const result=await requestSafeOfflineReload({blocked:localBlocker,recovery:verifySavedState,isCurrent:()=>live.current&&!!panel.current?.closest('dialog[open].restart-review-dialog'),mode:waiting?(attempt?'close-window':'close-only'):reviewPending?'close-only':'reload',onSafeToClose:()=>{if(live.current)setSafeToClose(true)}})
   if(live.current)setMessage(result)
  }catch{if(live.current)setMessage('Could not verify a safe operation. Your saved work is unchanged.')}
  finally{run.current=false;if(live.current)setBusy(false)}
 }
 return <div ref={panel} className="restart-review-prompt">
  {waiting?<>
   <p><strong>Update ready. Close Study Desktop completely, then reopen online.</strong></p>
   <ol className="update-close-steps"><li>Save or discard unsaved files.</li><li>{compact?'Close all Study Desktop tabs using the browser tab switcher. If installed, swipe Study Desktop out of Recent apps / the app switcher.':'Close every Study Desktop browser tab and installed app window.'}</li><li>Open Study Desktop again online.</li></ol>
   <p className="muted">Reloading does not activate a waiting update. Do not clear browser data or uninstall the app.</p>
  </>:resolved?<><p><strong>No waiting update remains.</strong></p><p>Restart the verified active version, or close this dialog to continue. This does not confirm that a newer version was installed.</p></>:reviewPending?<><p><strong>Checking update status.</strong></p><p>Keep Study Desktop open and online until the browser verifies its current version.</p></>:<><p>Restart the currently verified Study Desktop version?</p><p className="muted">This reloads the active app only after checking for unsaved work and other open tabs.</p></>}
  <div className="actions"><button type="button" disabled={busy} onClick={close}>Cancel</button><button type="button" className="primary" disabled={busy} onClick={()=>void confirmAction()}>{waiting?(attempt?'Close Study Desktop':'Check if safe to close'):resolved?'Restart active version':reviewPending?'Check update status':'Restart now'}</button></div>
  {message&&<p role="status" className="muted">{message}</p>}
 </div>
}

type ReviewRow={record:CollectionDraftAction|LegacyReview,manual:boolean}
function UnsavedReview({close,onDiscardBusy}:{close:()=>void,onDiscardBusy:(busy:boolean)=>void}){
 const waiting=useSyncExternalStore(subscribeOffline,offlinePreparation,offlinePreparation)==='update-waiting'
 const manual=useSyncExternalStore(subscribeCollectionDraftActions,getCollectionDraftActionsSnapshot,getCollectionDraftActionsSnapshot)
 const legacy=useSyncExternalStore(subscribeLegacy,getLegacyRows,()=>EMPTY_LEGACY)
 const [message,setMessage]=useState(''),[discarding,setDiscarding]=useState(false),running=useRef(false)
 const rows:ReviewRow[]=[...manual.map(record=>({record,manual:true})),...legacy.filter(record=>!manual.some(m=>m.ownerId===record.ownerId)).map(record=>({record,manual:false}))]
 const open=(row:ReviewRow)=>{if(running.current)return;close();openLater(()=>focusOwner(row.record.ownerId))}
 const act=async(row:ReviewRow,kind:'save'|'discard')=>{
  if(running.current||row.record.saving)return
  const record=row.record as CollectionDraftAction
  if(row.manual&&!reviewStillCurrent(record)){setMessage('This item changed. Review the current file again.');return}
  if(kind==='discard'){
   if(!row.manual||!canDiscardCollectionDraft(record))return
   if(document.querySelector('[data-attachment-busy]')||hasActiveOperations()){setMessage('Wait for the current operation to finish.');return}
   const revision=collectionDraftRevision(record)
   if(!revision||!window.confirm('Discard unsaved changes to “'+rowTitle(record)+'”?'))return
   if(!reviewStillCurrent(record)||!canDiscardCollectionDraft(record)||collectionDraftRevision(record)!==revision){setMessage('This item changed. Review the current file again.');return}
   // Do not expose the editor for three frames between confirmation and
   // discard. Keep the native modal open/inert until the owning cleanup
   // finishes; also reject a body-only revision queued after confirmation.
   running.current=true;onDiscardBusy(true);setDiscarding(true);setMessage('Discarding…')
   try{const ok=await discardCollectionDraft(record,revision);setMessage(ok?'Unsaved changes discarded.':'This item changed or could not be discarded. Open it and review again.')}
   catch{setMessage('Could not discard this item. Your draft is still pending.')}
   finally{running.current=false;onDiscardBusy(false);setDiscarding(false)}
   return
  }
  running.current=true
  // Saving still focuses the exact owning editor so its normal manual Save
  // can capture the last live field/blur transaction. Open is unchanged.
  close();await nextFrame();focusOwner(row.record.ownerId);await afterFrame()
  try{
   const ok=row.manual?await saveCollectionDraft(record.ownerId,record):
      (await saveDraft(row.record.ownerId),draftStatus(row.record.ownerId)==='saved')
   await afterFrame()
   if(ok&&!document.querySelector('dialog[open]'))openUnsavedReview()
   else if(!ok)toast('Not saved. Review the open file and try again.')
  }catch{toast('Could not finish this item. Your draft is still pending.')}
 }
 return <div className="restart-review-list">
  {rows.length?<><p>Save or discard each file before {waiting?'closing to update':'restarting'}.</p><ul aria-label="Unsaved files list">{rows.map(row=>{
   const name=rowTitle(row.record),canDiscard=row.manual&&canDiscardCollectionDraft(row.record as CollectionDraftAction)
   return <li key={(row.manual?'manual:':'legacy:')+row.record.ownerId}><strong>{row.record.name}</strong>{'childName' in row.record&&row.record.childName&&<small>{row.record.childName}</small>}
    <div className="row restart-review-actions"><button type="button" aria-label={'Open '+name} disabled={discarding} onClick={()=>open(row)}>Open</button><button type="button" className="primary" aria-label={'Save '+name} disabled={discarding||row.record.saving} onClick={()=>void act(row,'save')}>{row.record.saving?'Saving…':'Save'}</button><button type="button" className="delete" aria-label={'Discard '+name} disabled={discarding||!canDiscard||row.record.saving} title={!canDiscard?'Open or save this pending write first':undefined} onClick={()=>void act(row,'discard')}>Discard</button></div>
   </li>
  })}</ul></>:<p>No unsaved files.</p>}
  {message&&<p role="status" className="muted">{message}</p>}
  <div className="actions"><button type="button" disabled={discarding} onClick={()=>{if(!running.current)close()}}>Cancel</button><button type="button" className="primary" disabled={discarding||rows.length>0} onClick={()=>{if(!running.current){close();openLater(openRestartPrompt)}}}>Continue</button></div>
 </div>
}
export function openRestartPrompt(){
 if(document.querySelector('dialog[open][aria-label="Restart Study Desktop"],dialog[open][aria-label="Finish Study Desktop update"]'))return
 const waiting=offlinePreparation()==='update-waiting'
 modal(waiting?'Finish Study Desktop update':'Restart Study Desktop',close=><RestartPrompt close={close} closeOnly={waiting}/>,undefined,undefined,false,'restart-review-dialog')
}
export function openUnsavedReview(){
 if(document.querySelector('dialog[open][aria-label="Unsaved files"]'))return
 let discardBusy=false
 modal('Unsaved files',close=><UnsavedReview close={close} onDiscardBusy={busy=>{discardBusy=busy}}/>,undefined,undefined,false,'restart-review-dialog',()=>!discardBusy)
}

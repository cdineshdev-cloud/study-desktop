import React,{useCallback,useEffect,useRef,useState} from 'react'
import {B} from '../shared/common'
import {studyRecoveryOffer,restoreStudyRecovery,discardStudyRecovery,releaseRecoveryReservation,type RecoveryOffer,type RecoveryEdit} from './notes-recovery'
export type RestoredCollectionDraft={edit:RecoveryEdit;revision:number}
/** A collection owns one possible unresolved recovery checkpoint; no editor
 * is mounted until it has been explicitly reviewed, restored or discarded. */
export function useCollectionRecovery(ownerId:string){
 const [offer,setOffer]=useState<RecoveryOffer>(),[ready,setReady]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const live=useRef(true),activeDraft=useRef(false),running=useRef(false),generation=useRef(0),reserved=useRef<RecoveryEdit|undefined>(undefined)
 const refresh=useCallback(()=>{
  if(activeDraft.current)return
  const ticket=++generation.current
  void studyRecoveryOffer(ownerId).then(value=>{if(live.current&&generation.current===ticket&&!activeDraft.current)setOffer(value)},()=>{if(live.current&&generation.current===ticket)setMessage('Recovery unavailable. Save explicitly.')}).finally(()=>{if(live.current&&generation.current===ticket)setReady(true)})
 },[ownerId])
 useEffect(()=>{live.current=true;refresh();window.addEventListener('study-recovery-resolved',refresh);return()=>{live.current=false;generation.current++;if(reserved.current)releaseRecoveryReservation(reserved.current);reserved.current=undefined;window.removeEventListener('study-recovery-resolved',refresh)}},[refresh])
 const editorOpened=()=>{activeDraft.current=true}
 const editorClosed=()=>{if(reserved.current)releaseRecoveryReservation(reserved.current);reserved.current=undefined;activeDraft.current=false;refresh()}
 const restore=async():Promise<RestoredCollectionDraft|undefined>=>{
  if(!offer?.restorable||running.current||activeDraft.current)return
  running.current=true;setBusy(true);setMessage('')
  try{const edit=await restoreStudyRecovery(offer);if(!live.current||activeDraft.current){releaseRecoveryReservation(edit);return}reserved.current=edit;activeDraft.current=true;return {edit,revision:offer.summary.revision}}
  catch(e){if(live.current){setMessage((e as Error).message);refresh()}}
  finally{running.current=false;if(live.current)setBusy(false)}
 }
 const discard=async()=>{
  if(!offer||running.current||activeDraft.current||!window.confirm('Discard this local recovery draft? Saved items will not change.'))return
  running.current=true;setBusy(true)
  try{await discardStudyRecovery(offer.summary);if(live.current){setOffer(undefined);setMessage('Recovery discarded. Saved items were not changed.')}}catch(e){if(live.current)setMessage((e as Error).message)}
  finally{running.current=false;if(live.current)setBusy(false)}
 }
 return {offer,ready,busy,message,restore,discard,editorOpened,editorClosed,acknowledgeRestore:()=>setOffer(undefined)}
}
export function CollectionRecoveryBanner({recovery,onRestore}:{recovery:ReturnType<typeof useCollectionRecovery>;onRestore:(draft:RestoredCollectionDraft)=>void}){
 return <>{recovery.offer&&<section className="notes-recovery" aria-label="Recovery draft"><strong>Recovery draft · {recovery.offer.summary.title||'Untitled item'}</strong><p>{recovery.offer.restorable?'Restore opens an unsaved draft. Recent changes made just before closing may be missing.':recovery.offer.reason}</p><div className="row flex-wrap">{recovery.offer.restorable&&<B label="Restore recovery draft" cls="primary" disabled={recovery.busy} on={()=>void recovery.restore().then(value=>{if(value)onRestore(value)})}>Restore</B>}<B label="Discard recovery draft" disabled={recovery.busy} on={()=>void recovery.discard()}>Discard</B></div></section>}{recovery.message&&<p role="status" className="notes-meta">{recovery.message}</p>}</>
}

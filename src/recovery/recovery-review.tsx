import React,{useState} from 'react'
import {B,modal} from '../shared/common'
import {get,trashed,toast,isCollection} from '../storage/store'
import {displayFileName} from '../desktop/collection-routing'
import {currentRecoverySummaries,discardNotesRecovery,type RecoverySummary} from './notes-recovery'
function RecoveryList({initial,close,onOpen}:{initial:RecoverySummary[];close:()=>void;onOpen?:(id:string)=>void}){
 const [rows,setRows]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState('')
 async function discard(summary:RecoverySummary){if(busy||!window.confirm('Discard this recovery draft? Saved files will not change.'))return;setBusy(true);setError('')
  try{await discardNotesRecovery(summary);setRows(previous=>previous.filter(x=>x.key!==summary.key))}catch(e){setError(e instanceof Error?e.message:'Recovery could not be discarded.')}finally{setBusy(false)}
 }
 return <><p>Local recovery checkpoints are not saved notes and are not included in backups. Recent edits made just before closing may be missing.</p>
 {rows.length?rows.map(row=>{const owner=get(row.ownerId),available=!!owner&&isCollection(owner.type)&&!trashed(owner.id)
  return <section key={row.key} className="notes-recovery"><strong>{row.title||'Untitled note'}</strong><p>{available?displayFileName(owner):'Original study file unavailable'}</p><div className="row flex-wrap">{available&&onOpen?<B label={'Review recovery '+(row.title||'Untitled note')} cls="primary" disabled={busy} on={()=>{close();onOpen(row.ownerId)}}>Review & restore</B>:available?<small>Open this study file to review or restore the draft.</small>:null}<B label={'Discard recovery '+(row.title||'Untitled note')} disabled={busy} on={()=>void discard(row)}>Discard</B></div></section>
 }):<p>No unresolved recovery drafts in this library.</p>}
 {error&&<p role="alert">{error}</p>}<B label="Close recovery review" on={close}>Close</B></>
}
export async function showRecoveryReview(onOpen?:(id:string)=>void,onlyIfPending=false){
 try{const rows=await currentRecoverySummaries();if(rows.length||!onlyIfPending)modal('Recovery drafts',close=><RecoveryList initial={rows} close={close} onOpen={onOpen}/>)}
 catch(e){if(!onlyIfPending)toast(e instanceof Error?e.message:'Recovery could not be checked.')}
}
